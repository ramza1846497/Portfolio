"""config.yaml の読み込みと検証。"""

from __future__ import annotations

import copy
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

DEFAULTS: dict[str, Any] = {
    "members": [],
    "presence": {
        "scan_interval_seconds": 30,
        "grace_minutes": 10,
        "state_file": "state.json",
    },
    "network": {
        "backend": "auto",
        "subnet": "auto",
        "interface": None,
        "workers": 128,
        "flush_arp_cache": True,
    },
    "tts": {
        "engine": "auto",
        "cache": True,
        "voicevox": {
            "url": "http://127.0.0.1:50021",
            "speaker": 8,
            "speed_scale": 1.0,
            "pitch_scale": 0.0,
            "intonation_scale": 1.0,
            "volume_scale": 1.0,
            "engine_path": None,
            "engine_args": [],
        },
        "openjtalk": {
            "speed": 1.0,
            "binary": None,
            "dictionary": None,
            "voice": None,
        },
    },
    "audio": {
        "device": None,
        "volume": 1.0,
        "lead_silence_seconds": 1.0,
        "tail_silence_seconds": 0.3,
    },
    "chime": {"arrive": True, "depart": False, "volume": 0.6},
    "night_mode": {
        "enabled": True,
        "start": "23:00",
        "end": "07:00",
        "action": "quiet",
        "volume": 0.3,
        "chime": False,
    },
    "announcements": {
        "arrive": ["まもなく、{line}番線に、{name}が到着します。お出迎えの方は、玄関までお越しください。"],
        "depart": ["{name}が発車しました。次は、{next}です。"],
        "next_stations": ["どこか"],
    },
    "logging": {"file": "logs/announcer.log", "level": "INFO"},
}


class ConfigError(Exception):
    pass


_MAC_RE = re.compile(r"[^0-9a-fA-F]")


def normalize_mac(value: str) -> str:
    """'AA-BB-CC-DD-EE-FF' や 'aabb.ccdd.eeff' を 'aa:bb:cc:dd:ee:ff' に揃える。"""
    hexdigits = _MAC_RE.sub("", str(value)).lower()
    if len(hexdigits) != 12:
        raise ValueError(f"MACアドレスの形式が正しくありません: {value!r}")
    return ":".join(hexdigits[i : i + 2] for i in range(0, 12, 2))


def is_randomized_mac(mac: str) -> bool:
    """ローカル管理ビットが立っている（=スマホのプライベートアドレス等）か。"""
    return bool(int(mac[:2], 16) & 0x02)


@dataclass
class Member:
    name: str
    reading: str
    macs: list[str]
    line: int | str = 1
    grace_seconds: float = 600.0
    next_stations: list[str] = field(default_factory=list)


@dataclass
class Config:
    raw: dict[str, Any]
    members: list[Member]
    base_dir: Path

    def section(self, name: str) -> dict[str, Any]:
        return self.raw[name]

    def path(self, value: str | None) -> Path | None:
        """設定ファイルからの相対パスを絶対パスに直す。"""
        if not value:
            return None
        p = Path(value).expanduser()
        return p if p.is_absolute() else self.base_dir / p

    def find_member(self, name: str | None) -> Member:
        if name is None:
            return self.members[0]
        for m in self.members:
            if m.name.lower() == name.lower():
                return m
        names = ", ".join(m.name for m in self.members)
        raise ConfigError(f"'{name}' は members にいません（登録済み: {names}）")


def _deep_merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def _parse_hhmm(value: str, key: str) -> None:
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", str(value))
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        raise ConfigError(f"night_mode.{key} は 'HH:MM' 形式で書いてください: {value!r}")


def load_config(path: str | Path) -> Config:
    path = Path(path).expanduser().resolve()
    if not path.exists():
        raise ConfigError(
            f"設定ファイルが見つかりません: {path}\n"
            "config.example.yaml を config.yaml にコピーして編集してください。"
        )
    try:
        with path.open(encoding="utf-8-sig") as f:
            user = yaml.safe_load(f) or {}
    except yaml.YAMLError as e:
        raise ConfigError(f"config.yaml の書式エラー: {e}") from e
    if not isinstance(user, dict):
        raise ConfigError("config.yaml の中身が正しくありません")

    raw = _deep_merge(DEFAULTS, user)
    default_grace = float(raw["presence"]["grace_minutes"]) * 60

    members: list[Member] = []
    seen_names: set[str] = set()
    seen_macs: dict[str, str] = {}
    for i, m in enumerate(raw.get("members") or []):
        if not isinstance(m, dict) or not m.get("name"):
            raise ConfigError(f"members の {i + 1} 人目に name がありません")
        name = str(m["name"])
        if name.lower() in seen_names:
            raise ConfigError(f"members に同じ名前が2回あります: {name}")
        seen_names.add(name.lower())
        macs_raw = m.get("macs") or ([m["mac"]] if m.get("mac") else [])
        if isinstance(macs_raw, str):
            macs_raw = [macs_raw]
        if not macs_raw:
            raise ConfigError(f"{name} の macs が空です")
        macs = []
        for mac in macs_raw:
            try:
                n = normalize_mac(mac)
            except ValueError as e:
                raise ConfigError(f"{name}: {e}") from e
            if n in seen_macs:
                raise ConfigError(f"MAC {n} が {seen_macs[n]} と {name} の両方に登録されています")
            seen_macs[n] = name
            macs.append(n)
        grace = m.get("grace_minutes")
        members.append(
            Member(
                name=name,
                reading=str(m.get("reading") or name),
                macs=macs,
                line=m.get("line", i + 1),
                grace_seconds=float(grace) * 60 if grace is not None else default_grace,
                next_stations=[str(s) for s in (m.get("next_stations") or [])],
            )
        )

    nm = raw["night_mode"]
    _parse_hhmm(nm["start"], "start")
    _parse_hhmm(nm["end"], "end")
    if nm["action"] not in ("mute", "quiet"):
        raise ConfigError("night_mode.action は mute か quiet にしてください")

    ann = raw["announcements"]
    for kind in ("arrive", "depart"):
        if isinstance(ann.get(kind), str):
            ann[kind] = [ann[kind]]
        if not ann.get(kind):
            raise ConfigError(f"announcements.{kind} に文言が1つもありません")
    if not ann.get("next_stations"):
        ann["next_stations"] = ["どこか"]

    if float(raw["presence"]["scan_interval_seconds"]) < 5:
        raise ConfigError("presence.scan_interval_seconds は 5 秒以上にしてください")

    return Config(raw=raw, members=members, base_dir=path.parent)
