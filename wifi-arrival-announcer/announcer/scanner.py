"""LAN上の機器を探して {MACアドレス: IPアドレス} を返すスキャナ群。

- SendArpScanner : Windows標準の iphlpapi.SendARP を使う。追加インストール不要。
- ScapyScanner   : scapy(+Windowsでは Npcap) で生のARPをブロードキャストする。
- ArpScanScanner : Linux の arp-scan コマンドを使う。
"""

from __future__ import annotations

import ipaddress
import logging
import shutil
import socket
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from .config import normalize_mac

log = logging.getLogger(__name__)

IS_WINDOWS = sys.platform == "win32"
# Windowsで pythonw から外部コマンドを呼んだときに黒い窓が一瞬出るのを防ぐ
NO_WINDOW = 0x08000000 if IS_WINDOWS else 0


class ScanError(Exception):
    pass


def detect_local_ip() -> str:
    """既定経路に使われる自分のIPv4アドレス（パケットは送らない）。"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))  # TEST-NET。connect() だけなので通信は発生しない
        return s.getsockname()[0]
    except OSError as e:
        raise ScanError(f"自分のIPアドレスを取得できません（ネットワーク未接続？）: {e}") from e
    finally:
        s.close()


def resolve_subnet(value: str | None) -> ipaddress.IPv4Network:
    if value and str(value).lower() != "auto":
        return ipaddress.IPv4Network(str(value), strict=False)
    ip = detect_local_ip()
    if ip.startswith("127."):
        raise ScanError("LANに接続されていないようです（127.x しか見つかりません）")
    return ipaddress.IPv4Network(f"{ip}/24", strict=False)


def _valid_mac(mac: str) -> bool:
    return mac not in ("00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff")


class Scanner:
    name = "base"

    def scan(self) -> dict[str, str]:  # pragma: no cover - interface
        raise NotImplementedError

    def describe(self) -> str:
        return self.name


class SendArpScanner(Scanner):
    """サブネット内の全IPに SendARP を並列で投げ、返事のあったMACを集める。"""

    name = "sendarp"

    def __init__(self, subnet_spec: str, workers: int = 128, flush_cache: bool = True):
        if not IS_WINDOWS:
            raise ScanError("sendarp は Windows 専用です")
        import ctypes
        from ctypes import wintypes

        self._ctypes = ctypes
        self._send_arp = ctypes.WinDLL("iphlpapi").SendARP
        self._send_arp.argtypes = [
            ctypes.c_uint32,
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.POINTER(wintypes.ULONG),
        ]
        self._send_arp.restype = wintypes.DWORD
        self._ulong = wintypes.ULONG
        self.subnet_spec = subnet_spec
        self.workers = max(1, int(workers))
        self.flush_cache = flush_cache
        self._is_admin = bool(ctypes.windll.shell32.IsUserAnAdmin())
        self._warned_not_admin = False
        self._pool = ThreadPoolExecutor(max_workers=self.workers, thread_name_prefix="arp")

    def describe(self) -> str:
        return f"sendarp ({self.subnet_spec}, 管理者権限={'あり' if self._is_admin else 'なし'})"

    def _probe(self, ip: str) -> tuple[str, str] | None:
        ctypes = self._ctypes
        dest = struct.unpack("=I", socket.inet_aton(ip))[0]
        buf = (ctypes.c_ubyte * 8)()
        length = self._ulong(6)
        if self._send_arp(dest, 0, ctypes.byref(buf), ctypes.byref(length)) != 0:
            return None
        if length.value != 6:
            return None
        mac = ":".join(f"{b:02x}" for b in buf[:6])
        return (mac, ip) if _valid_mac(mac) else None

    def _flush_arp_cache(self) -> None:
        """古いARPキャッシュのせいで「いないのに居る」判定になるのを防ぐ。"""
        if not self.flush_cache:
            return
        if not self._is_admin:
            if not self._warned_not_admin:
                log.warning(
                    "管理者権限がないためARPキャッシュを消去できません。"
                    "外出の検知が数分遅れることがあります（タスクスケジューラで「最上位の特権で実行する」を推奨）"
                )
                self._warned_not_admin = True
            return
        subprocess.run(
            ["netsh", "interface", "ip", "delete", "arpcache"],
            capture_output=True,
            timeout=15,
            creationflags=NO_WINDOW,
        )

    def scan(self) -> dict[str, str]:
        net = resolve_subnet(self.subnet_spec)
        try:
            self._flush_arp_cache()
        except Exception as e:  # キャッシュ消去の失敗はスキャン自体を止めない
            log.debug("ARPキャッシュ消去に失敗: %s", e)
        own_ip = detect_local_ip()
        ips = [str(h) for h in net.hosts() if str(h) != own_ip]
        found: dict[str, str] = {}
        for res in self._pool.map(self._probe, ips):
            if res:
                found[res[0]] = res[1]
        return found


class ScapyScanner(Scanner):
    name = "scapy"

    def __init__(self, subnet_spec: str, interface: str | None = None, timeout: float = 3.0):
        try:
            from scapy.all import ARP, Ether, conf, srp  # noqa: F401
        except Exception as e:
            raise ScanError(
                "scapy を読み込めません。pip install scapy（WindowsはNpcapも必要）を実行してください: " f"{e}"
            ) from e
        self.subnet_spec = subnet_spec
        self.interface = interface
        self.timeout = timeout

    def describe(self) -> str:
        return f"scapy ({self.subnet_spec})"

    def scan(self) -> dict[str, str]:
        from scapy.all import ARP, Ether, srp

        net = resolve_subnet(self.subnet_spec)
        kwargs: dict[str, Any] = {"timeout": self.timeout, "retry": 1, "verbose": 0}
        if self.interface:
            kwargs["iface"] = self.interface
        try:
            answered, _ = srp(Ether(dst="ff:ff:ff:ff:ff:ff") / ARP(pdst=str(net)), **kwargs)
        except Exception as e:
            raise ScanError(f"scapy でのスキャンに失敗: {e}") from e
        found = {}
        for _, reply in answered:
            mac = normalize_mac(reply.hwsrc)
            if _valid_mac(mac):
                found[mac] = reply.psrc
        return found


class ArpScanScanner(Scanner):
    name = "arp-scan"

    def __init__(self, subnet_spec: str, interface: str | None = None):
        self.binary = shutil.which("arp-scan") or "/usr/sbin/arp-scan"
        if not shutil.which(self.binary):
            raise ScanError("arp-scan が見つかりません（sudo apt install arp-scan）")
        self.subnet_spec = subnet_spec
        self.interface = interface

    def describe(self) -> str:
        return f"arp-scan ({self.subnet_spec})"

    def command(self) -> list[str]:
        cmd = [self.binary, "--plain", "--quiet", "--retry=3"]
        if self.interface:
            cmd.append(f"--interface={self.interface}")
        if self.subnet_spec and str(self.subnet_spec).lower() != "auto":
            cmd.append(str(self.subnet_spec))
        else:
            cmd.append("--localnet")
        return cmd

    @staticmethod
    def parse(output: str) -> dict[str, str]:
        found = {}
        for line in output.splitlines():
            parts = line.split("\t")
            if len(parts) < 2:
                continue
            try:
                mac = normalize_mac(parts[1])
                ipaddress.IPv4Address(parts[0].strip())
            except ValueError:
                continue
            if _valid_mac(mac):
                found[mac] = parts[0].strip()
        return found

    def scan(self) -> dict[str, str]:
        try:
            p = subprocess.run(self.command(), capture_output=True, text=True, timeout=60)
        except subprocess.TimeoutExpired as e:
            raise ScanError("arp-scan がタイムアウトしました") from e
        if p.returncode != 0:
            raise ScanError(f"arp-scan が失敗しました: {p.stderr.strip()}")
        return self.parse(p.stdout)


def create_scanner(network_cfg: dict[str, Any]) -> Scanner:
    backend = str(network_cfg.get("backend") or "auto").lower()
    subnet = network_cfg.get("subnet") or "auto"
    iface = network_cfg.get("interface")
    if backend == "auto":
        backend = "sendarp" if IS_WINDOWS else "arp-scan"
    if backend == "sendarp":
        return SendArpScanner(subnet, int(network_cfg.get("workers", 128)), bool(network_cfg.get("flush_arp_cache", True)))
    if backend == "scapy":
        return ScapyScanner(subnet, iface)
    if backend == "arp-scan":
        return ArpScanScanner(subnet, iface)
    raise ScanError(f"未知の network.backend です: {backend}")
