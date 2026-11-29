"""イベントを受けて「チャイム＋読み上げ」の音声を作り、スピーカーで鳴らす。"""

from __future__ import annotations

import logging
import queue
import threading
from datetime import datetime
from pathlib import Path

from . import chime
from .audio import Player, Samples, normalize_peak, scale, silence, write_wav
from .config import Config, Member
from .nightmode import NightMode, NightPolicy
from .phrases import PhraseBook
from .presence import ARRIVE
from .tts import TTS

log = logging.getLogger(__name__)

_KIND_LABEL = {"arrive": "到着", "depart": "発車"}


class Announcer:
    def __init__(self, cfg: Config, player: Player | None = None, tts: TTS | None = None):
        self.cfg = cfg
        a = cfg.section("audio")
        self.volume = float(a.get("volume", 1.0))
        self.lead = float(a.get("lead_silence_seconds", 1.0))
        self.tail = float(a.get("tail_silence_seconds", 0.3))
        self.chime_cfg = cfg.section("chime")
        self.player = player if player is not None else Player(a.get("device"))
        self.tts = tts if tts is not None else TTS(cfg.section("tts"), cfg.path("cache/tts"))
        self.phrases = PhraseBook(cfg.section("announcements"))
        self.night = NightMode(cfg.section("night_mode"))
        self.work_dir = cfg.path("cache")
        self._chimes: dict[str, Samples] = {}
        self._queue: queue.Queue = queue.Queue()
        self._thread: threading.Thread | None = None

    def _chime(self, kind: str) -> Samples:
        if kind not in self._chimes:
            self._chimes[kind] = chime.arrive_chime() if kind == ARRIVE else chime.depart_chime()
        return self._chimes[kind]

    def build(self, kind: str, member: Member, now: datetime | None = None, ignore_night: bool = False) -> tuple[Samples | None, str]:
        """鳴らす音声を作る。夜間ミュート時は (None, 文言)。"""
        now = now or datetime.now()
        phrase = self.phrases.make(kind, member, now)
        policy = self.night.policy(now)
        if ignore_night and policy.reason:
            log.info("%s（--ignore-night 指定のため無視します）", policy.reason)
            policy = NightPolicy(play=True, volume=1.0, chime=True)
        log.info("発話[%s] %s: %s", _KIND_LABEL[kind], member.name, phrase.display)
        if policy.reason:
            log.info("%s", policy.reason)
        if not policy.play:
            return None, phrase.display

        parts: list[Samples] = [silence(self.lead)]
        if policy.chime and self.chime_cfg.get(kind):
            parts += [scale(self._chime(kind), float(self.chime_cfg.get("volume", 0.6))), silence(0.4)]
        try:
            speech, engine = self.tts.synthesize(phrase.speech)
            log.info("音声合成: %s", engine)
            parts.append(normalize_peak(speech, 0.9))
        except Exception as e:
            log.error("音声合成に失敗したためチャイムのみ鳴らします: %s", e)
            if not any(len(p) > 0 for p in parts[1:]):
                parts.append(scale(self._chime(kind), float(self.chime_cfg.get("volume", 0.6))))
        parts.append(silence(self.tail))
        clip = [s for p in parts for s in p]
        return scale(clip, self.volume * policy.volume), phrase.display

    def announce(self, kind: str, member: Member, ignore_night: bool = False, output: Path | None = None) -> bool:
        """同期的にアナウンスする。鳴らした（or 保存した）なら True。"""
        clip, _ = self.build(kind, member, ignore_night=ignore_night)
        if clip is None:
            return False
        if output:
            write_wav(output, clip)
            log.info("音声を保存しました: %s", output)
            return True
        path = write_wav(self.work_dir / "last_announcement.wav", clip)
        self.player.play(path)
        return True

    # ---- 常駐時: 検知ループを止めないよう別スレッドで順番に鳴らす ----

    def start(self) -> None:
        self._thread = threading.Thread(target=self._worker, name="announcer", daemon=True)
        self._thread.start()

    def enqueue(self, kind: str, member: Member) -> None:
        self._queue.put((kind, member))

    def stop(self) -> None:
        if self._thread:
            self._queue.put(None)
            self._thread.join(timeout=30)

    def _worker(self) -> None:
        while True:
            item = self._queue.get()
            if item is None:
                return
            kind, member = item
            try:
                self.announce(kind, member)
            except Exception:
                log.exception("アナウンス中にエラーが発生しました（検知は継続します）")
