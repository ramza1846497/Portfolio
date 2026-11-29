"""夜間モード（指定時間帯は鳴らさない／音量を下げる）。"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time


def _hhmm(value: str) -> time:
    h, m = str(value).split(":")
    return time(int(h), int(m))


def in_window(now: time, start: time, end: time) -> bool:
    """start〜end（end は含まない）に now が入るか。23:00〜07:00 のような日またぎに対応。"""
    if start == end:
        return False
    if start < end:
        return start <= now < end
    return now >= start or now < end


@dataclass
class NightPolicy:
    play: bool
    volume: float
    chime: bool
    reason: str = ""


class NightMode:
    def __init__(self, cfg: dict):
        self.enabled = bool(cfg.get("enabled", False))
        self.start = _hhmm(cfg.get("start", "23:00"))
        self.end = _hhmm(cfg.get("end", "07:00"))
        self.action = cfg.get("action", "quiet")
        self.volume = float(cfg.get("volume", 0.3))
        self.chime = bool(cfg.get("chime", False))

    def active(self, now: datetime | None = None) -> bool:
        now = now or datetime.now()
        return self.enabled and in_window(now.time(), self.start, self.end)

    def policy(self, now: datetime | None = None) -> NightPolicy:
        if not self.active(now):
            return NightPolicy(play=True, volume=1.0, chime=True)
        span = f"{self.start:%H:%M}〜{self.end:%H:%M}"
        if self.action == "mute":
            return NightPolicy(play=False, volume=0.0, chime=False, reason=f"夜間モード({span})のためミュート")
        return NightPolicy(play=True, volume=self.volume, chime=self.chime, reason=f"夜間モード({span})のため音量{self.volume:.0%}")
