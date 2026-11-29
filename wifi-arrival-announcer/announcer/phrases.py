"""アナウンス文言の選択と差し込み。"""

from __future__ import annotations

import random
import re
from dataclasses import dataclass
from datetime import datetime

from .config import Member

_PLACEHOLDER = re.compile(r"\{(\w+)\}")


@dataclass
class Phrase:
    display: str  # ログ用（name をそのまま使う）
    speech: str  # 読み上げ用（reading を使う）


class PhraseBook:
    def __init__(self, announcements: dict, rng: random.Random | None = None):
        self.templates = {k: [str(t) for t in announcements[k]] for k in ("arrive", "depart")}
        self.next_stations = [str(s) for s in announcements.get("next_stations") or ["どこか"]]
        self.rng = rng or random.Random()
        self._last: dict[tuple[str, str], str] = {}

    def _pick(self, items: list[str], key: tuple[str, str]) -> str:
        """前回と同じものはなるべく避けてランダムに選ぶ。"""
        choices = [t for t in items if t != self._last.get(key)] or items
        t = self.rng.choice(choices)
        self._last[key] = t
        return t

    def make(self, kind: str, member: Member, now: datetime | None = None) -> Phrase:
        now = now or datetime.now()
        template = self._pick(self.templates[kind], (kind, member.name))
        values = {
            "line": str(member.line),
            "next": self._pick(member.next_stations or self.next_stations, ("next", member.name)),
            "time": f"{now.hour}時{now.minute}分",
        }

        def render(name: str) -> str:
            ctx = dict(values, name=name)
            # 未知の {xxx} はそのまま残す（設定ミスで落ちないように）
            return _PLACEHOLDER.sub(lambda m: ctx.get(m.group(1), m.group(0)), template)

        return Phrase(display=render(member.name), speech=render(member.reading))
