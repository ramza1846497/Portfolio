"""コマンドライン入口と常駐ループ。"""

from __future__ import annotations

import argparse
import logging
import logging.handlers
import signal
import sys
import threading
import time
from pathlib import Path

from .config import Config, ConfigError, is_randomized_mac, load_config
from .presence import ARRIVE, DEPART, PresenceTracker
from .scanner import ScanError, create_scanner

log = logging.getLogger("announcer")


def setup_logging(cfg: Config | None, verbose: bool = False) -> None:
    root = logging.getLogger()
    root.handlers.clear()
    level_name = "DEBUG" if verbose else (cfg.section("logging").get("level", "INFO") if cfg else "INFO")
    root.setLevel(getattr(logging, str(level_name).upper(), logging.INFO))
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s", "%Y-%m-%d %H:%M:%S")
    # pythonw.exe で起動すると stderr が無いので、そのときは画面出力を付けない
    if sys.stderr is not None:
        h = logging.StreamHandler(sys.stderr)
        h.setFormatter(fmt)
        root.addHandler(h)
    if cfg:
        path = cfg.path(cfg.section("logging").get("file"))
        if path:
            path.parent.mkdir(parents=True, exist_ok=True)
            fh = logging.handlers.RotatingFileHandler(path, maxBytes=1_000_000, backupCount=5, encoding="utf-8")
            fh.setFormatter(fmt)
            root.addHandler(fh)


class SingleInstance:
    """二重起動防止（タスクスケジューラ/手動起動が重なっても1つだけ動く）。"""

    def __init__(self, lock_path: Path):
        self.ok = True
        if sys.platform == "win32":
            import ctypes

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            self._handle = kernel32.CreateMutexW(None, False, "Local\\WifiArrivalAnnouncer")
            self.ok = ctypes.get_last_error() != 183  # ERROR_ALREADY_EXISTS
        else:
            import fcntl

            lock_path.parent.mkdir(parents=True, exist_ok=True)
            self._fh = open(lock_path, "w")
            try:
                fcntl.flock(self._fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                self.ok = False


def run_monitor(cfg: Config) -> int:
    from .speaker import Announcer

    if not cfg.members:
        log.error("config.yaml の members が空です")
        return 2
    lock = SingleInstance(cfg.path("cache/announcer.lock"))
    if not lock.ok:
        log.error("すでに別の announcer が動いています。終了します")
        return 3

    p = cfg.section("presence")
    interval = float(p["scan_interval_seconds"])
    state_file = cfg.path(p.get("state_file") or "state.json")

    scanner = create_scanner(cfg.section("network"))
    announcer = Announcer(cfg)
    tracker = PresenceTracker(cfg.members, interval)
    tracker.load(state_file, time.time())

    log.info("==== Wi-Fi帰宅アナウンス 起動 ====")
    log.info("スキャン: %s / 間隔 %.0f秒", scanner.describe(), interval)
    for m in cfg.members:
        log.info("登録: %s (%s番線) MAC=%s 猶予=%.0f分", m.name, m.line, ", ".join(m.macs), m.grace_seconds / 60)
    log.info("音声出力: %s", announcer.player.describe())
    for name, ok in announcer.tts.status():
        log.info("音声合成 %s: %s", name, "利用可" if ok else "利用不可")
    announcer.start()

    stop = threading.Event()

    def _stop(signum, _frame):
        log.info("終了シグナル(%s)を受け取りました", signum)
        stop.set()

    for sig in (signal.SIGINT, signal.SIGTERM, getattr(signal, "SIGBREAK", None)):
        if sig is not None:
            signal.signal(sig, _stop)

    fail_streak = 0
    try:
        while not stop.is_set():
            started = time.time()
            try:
                seen = scanner.scan()
                if not seen:
                    raise ScanError("応答した機器が0台でした（ネットワーク切断の可能性）")
                if fail_streak:
                    log.info("スキャンが復旧しました")
                fail_streak = 0
                events = tracker.update(seen, time.time())
                log.debug("スキャン: %d台応答 (%.1f秒) %s", len(seen), time.time() - started, tracker.snapshot())
                for ev in events:
                    announcer.enqueue(ev.kind, ev.member)
                tracker.save(state_file, time.time())
            except ScanError as e:
                fail_streak += 1
                # 失敗時は在宅判定を変えない。ログが溢れないよう間引く
                if fail_streak in (1, 5) or fail_streak % 60 == 0:
                    log.warning("スキャン失敗(%d回連続)。判定は据え置きます: %s", fail_streak, e)
            except Exception:
                fail_streak += 1
                log.exception("予期しないエラー（処理は継続します）")
            stop.wait(max(1.0, interval - (time.time() - started)))
    finally:
        announcer.stop()
        log.info("==== 終了 ====")
    return 0


def run_test(cfg: Config, kind: str, name: str | None, ignore_night: bool, output: Path | None) -> int:
    from .speaker import Announcer

    if not cfg.members:
        log.error("config.yaml の members が空です")
        return 2
    member = cfg.find_member(name)
    announcer = Announcer(cfg)
    log.info("テストモード: %s の%sアナウンス（音声出力: %s）", member.name, "到着" if kind == ARRIVE else "発車", announcer.player.describe())
    played = announcer.announce(kind, member, ignore_night=ignore_night, output=output)
    if not played:
        log.info("夜間ミュートのため鳴らしませんでした。--ignore-night を付けると鳴らせます")
    return 0


def run_scan(cfg: Config) -> int:
    scanner = create_scanner(cfg.section("network"))
    print(f"スキャン中… ({scanner.describe()})")
    seen = scanner.scan()
    owners = {mac: m.name for m in cfg.members for mac in m.macs}
    rows = sorted(seen.items(), key=lambda kv: tuple(int(x) for x in kv[1].split(".")))
    print(f"\n{'IPアドレス':<16} {'MACアドレス':<18} 備考")
    for mac, ip in rows:
        notes = []
        if mac in owners:
            notes.append(f"★ {owners[mac]}")
        if is_randomized_mac(mac):
            notes.append("プライベート(ランダム)アドレス")
        print(f"{ip:<16} {mac:<18} {' / '.join(notes)}")
    print(f"\n{len(seen)} 台見つかりました")
    for m in cfg.members:
        if not any(mac in seen for mac in m.macs):
            print(f"※ {m.name} ({', '.join(m.macs)}) は今回見つかりませんでした（画面オフ中は応答しないことがあります）")
    return 0


def run_list_speakers(cfg: Config) -> int:
    from .tts import VoicevoxEngine

    eng = VoicevoxEngine(cfg.section("tts")["voicevox"])
    if not eng.available():
        print(f"VOICEVOX Engine ({eng.url}) に接続できません。VOICEVOXを起動してから実行してください")
        return 1
    for sid, label in eng.speakers():
        print(f"{sid:>4}: {label}")
    return 0


def run_check(cfg: Config) -> int:
    from .audio import Player
    from .tts import TTS

    ok = True
    print("[メンバー]")
    for m in cfg.members:
        flags = [mac + (" (プライベートアドレス)" if is_randomized_mac(mac) else "") for mac in m.macs]
        print(f"  {m.name}（読み: {m.reading}） {m.line}番線  {', '.join(flags)}")
    if not cfg.members:
        print("  ! members が空です"); ok = False
    print("[スキャン]")
    try:
        print("  " + create_scanner(cfg.section("network")).describe())
    except Exception as e:
        print(f"  ! {e}"); ok = False
    print("[音声合成]")
    tts = TTS(cfg.section("tts"), None)
    status = tts.status()
    for name, avail in status:
        print(f"  {name}: {'OK' if avail else '利用不可'}")
    if not any(a for _, a in status):
        ok = False
    print("[音声出力]")
    try:
        print("  " + Player(cfg.section("audio").get("device")).describe())
    except Exception as e:
        print(f"  ! {e}"); ok = False
    devices = Player.list_devices()
    if devices:
        print("  出力デバイス一覧（audio.device に名前の一部を書くと指定できます）:")
        for d in devices:
            print("    " + d)
    print("\n問題なし" if ok else "\n! 上の問題を解決してください")
    return 0 if ok else 1


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m announcer", description="スマホがWi-Fiにつながったら駅のアナウンス風に知らせる")
    p.add_argument("-c", "--config", default="config.yaml", help="設定ファイル (既定: config.yaml)")
    g = p.add_mutually_exclusive_group()
    g.add_argument("--test-arrive", nargs="?", const="", metavar="NAME", help="検知せずに到着アナウンスだけ流す")
    g.add_argument("--test-leave", nargs="?", const="", metavar="NAME", help="検知せずに発車アナウンスだけ流す")
    g.add_argument("--scan", action="store_true", help="LANを1回スキャンして見つかった機器を表示")
    g.add_argument("--list-speakers", action="store_true", help="VOICEVOXの話者ID一覧を表示")
    g.add_argument("--check", action="store_true", help="設定と動作環境をチェック")
    p.add_argument("--ignore-night", action="store_true", help="テスト時に夜間モードを無視する")
    p.add_argument("--output-wav", type=Path, metavar="PATH", help="テスト時、鳴らさずにWAVへ保存する")
    p.add_argument("-v", "--verbose", action="store_true", help="詳細ログ(DEBUG)")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        cfg = load_config(args.config)
    except ConfigError as e:
        setup_logging(None)
        log.error("%s", e)
        return 2
    setup_logging(cfg, args.verbose)
    for m in cfg.members:
        for mac in m.macs:
            if is_randomized_mac(mac):
                log.debug("%s の %s はプライベートアドレスです（家のWi-Fiで固定されているか確認してください）", m.name, mac)
    try:
        if args.test_arrive is not None:
            return run_test(cfg, ARRIVE, args.test_arrive or None, args.ignore_night, args.output_wav)
        if args.test_leave is not None:
            return run_test(cfg, DEPART, args.test_leave or None, args.ignore_night, args.output_wav)
        if args.scan:
            return run_scan(cfg)
        if args.list_speakers:
            return run_list_speakers(cfg)
        if args.check:
            return run_check(cfg)
        return run_monitor(cfg)
    except (ConfigError, ScanError) as e:
        log.error("%s", e)
        return 2
    except KeyboardInterrupt:
        return 130
