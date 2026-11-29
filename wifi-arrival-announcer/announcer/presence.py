"""在宅/外出の状態管理。

状態:
  UNKNOWN … 起動直後。ここからの変化ではアナウンスしない（起動時の誤アナウンス防止）
  HOME    … 在宅
  AWAY    … 外出

ルール:
  - スキャンでMACが見えた → HOME。直前が AWAY なら「到着」イベント
  - 最後に見えてから猶予時間(grace)以上見えない → AWAY。直前が HOME なら「発車」イベント
  - スキャンが失敗した回は update() を呼ばない（＝在宅判定を変えない）
  - PCのスリープ等でスキャンに長い空白があった場合は、空白明けを起点に猶予を数え直す
    （空白中に見えなかったのは「見ていなかった」だけなので）
"""

from __future__ import annotations

import json
import logging
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

from .config import Member

log = logging.getLogger(__name__)

UNKNOWN, HOME, AWAY = "UNKNOWN", "HOME", "AWAY"
ARRIVE, DEPART = "arrive", "depart"

_LABEL = {UNKNOWN: "不明", HOME: "在宅", AWAY: "外出"}


@dataclass
class Event:
    member: Member
    kind: str  # ARRIVE / DEPART
    at: float


@dataclass
class MemberState:
    state: str = UNKNOWN
    last_seen: float | None = None
    # 猶予時間を数える起点。通常は last_seen と同じ。スキャン空白明けには空白明けの時刻になる
    absence_ref: float | None = None
    ip: str | None = None


class PresenceTracker:
    def __init__(self, members: list[Member], scan_interval: float):
        self.members = members
        self.states: dict[str, MemberState] = {m.name: MemberState() for m in members}
        # この秒数以上スキャンが途切れたら「見ていなかった期間」とみなす
        self.gap_reset_seconds = max(3 * scan_interval, 120.0)
        self.last_update: float | None = None

    def update(self, seen: dict[str, str], now: float) -> list[Event]:
        """1回分の（成功した）スキャン結果を反映し、発生したイベントを返す。"""
        events: list[Event] = []
        gap = self.last_update is not None and now - self.last_update > self.gap_reset_seconds
        if gap:
            log.info("スキャンが %.0f 秒途切れていました。外出判定の猶予を数え直します", now - self.last_update)
        self.last_update = now

        for m in self.members:
            st = self.states[m.name]
            hit = next((mac for mac in m.macs if mac in seen), None)
            if hit:
                st.last_seen = now
                st.absence_ref = now
                st.ip = seen[hit]
                if st.state != HOME:
                    if st.state == AWAY:
                        events.append(Event(m, ARRIVE, now))
                    self._transition(m, st, HOME, f"{hit} ({seen[hit]}) を検出")
                continue

            if st.absence_ref is None or gap:
                st.absence_ref = now
            missing = now - st.absence_ref
            if st.state != AWAY and missing >= m.grace_seconds:
                if st.state == HOME:
                    events.append(Event(m, DEPART, now))
                self._transition(m, st, AWAY, f"{missing / 60:.1f}分間見えません")
            elif st.state == HOME and missing > 0:
                log.debug("%s: %.0f秒見えていません（猶予 %.0f秒）", m.name, missing, m.grace_seconds)
        return events

    def _transition(self, m: Member, st: MemberState, new: str, reason: str) -> None:
        note = "（起動時の判定なのでアナウンスしません）" if st.state == UNKNOWN else ""
        log.info("状態変化: %s %s → %s: %s%s", m.name, _LABEL[st.state], _LABEL[new], reason, note)
        st.state = new

    def snapshot(self) -> str:
        return ", ".join(f"{m.name}={_LABEL[self.states[m.name].state]}" for m in self.members)

    # ---- 再起動をまたいだ状態の保存/復元 ----

    def save(self, path: Path, now: float) -> None:
        data = {
            "saved_at": now,
            "members": {
                name: {"state": st.state, "last_seen": st.last_seen} for name, st in self.states.items()
            },
        }
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".state-", suffix=".json")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def load(self, path: Path, now: float) -> None:
        """保存から猶予時間以内なら前回の状態を引き継ぐ（それより古ければ UNKNOWN から開始）。"""
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            saved_at = float(data["saved_at"])
            saved = data["members"]
        except FileNotFoundError:
            return
        except Exception as e:
            log.warning("状態ファイル %s を読めないため無視します: %s", path, e)
            return
        for m in self.members:
            s = saved.get(m.name)
            if not s or s.get("state") not in (HOME, AWAY):
                continue
            if now - saved_at > m.grace_seconds or now < saved_at:
                continue
            st = self.states[m.name]
            st.state = s["state"]
            st.last_seen = s.get("last_seen")
            # 停止していた間は「見ていなかった」ので、起動時点から猶予を数える
            st.absence_ref = now
            log.info("前回の状態を引き継ぎました: %s=%s", m.name, _LABEL[st.state])
