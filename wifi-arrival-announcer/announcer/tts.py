"""ローカルで動く日本語音声合成。

優先順位（tts.engine: auto のとき）:
  1. VOICEVOX Engine (HTTP API, 既定 127.0.0.1:50021)
  2. Open JTalk（pyopenjtalk / pyopenjtalk-plus、または open_jtalk コマンド）
  3. Windows 標準の音声合成（SAPI。最後の保険。日本語音声 Haruka 等が入っていれば読める）
どれかが失敗したら次のエンジンで合成し直す。
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from .audio import SAMPLE_RATE, Samples, read_wav, resample, to_wav_bytes

log = logging.getLogger(__name__)
IS_WINDOWS = sys.platform == "win32"
NO_WINDOW = 0x08000000 if IS_WINDOWS else 0

# localhost への通信がプロキシ設定に吸い込まれないようにする
_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class TTSError(Exception):
    pass


class Engine:
    name = "base"

    def available(self) -> bool:  # pragma: no cover - interface
        raise NotImplementedError

    def synthesize(self, text: str) -> tuple[Samples, int]:  # pragma: no cover - interface
        raise NotImplementedError


# ---------------------------------------------------------------- VOICEVOX


class VoicevoxEngine(Engine):
    name = "voicevox"

    def __init__(self, cfg: dict[str, Any]):
        self.url = str(cfg.get("url") or "http://127.0.0.1:50021").rstrip("/")
        self.speaker = int(cfg.get("speaker", 8))
        self.params = {
            "speedScale": float(cfg.get("speed_scale", 1.0)),
            "pitchScale": float(cfg.get("pitch_scale", 0.0)),
            "intonationScale": float(cfg.get("intonation_scale", 1.0)),
            "volumeScale": float(cfg.get("volume_scale", 1.0)),
        }
        self.engine_path = cfg.get("engine_path")
        self.engine_args = [str(a) for a in (cfg.get("engine_args") or [])]
        self._proc: subprocess.Popen | None = None
        self._last_launch = 0.0

    def _request(self, path: str, data: bytes | None = None, timeout: float = 30.0, json_body: bool = False) -> bytes:
        req = urllib.request.Request(self.url + path, data=data, method="POST" if data is not None else "GET")
        if json_body:
            req.add_header("Content-Type", "application/json")
        with _HTTP.open(req, timeout=timeout) as r:
            return r.read()

    def _ping(self) -> bool:
        try:
            self._request("/version", timeout=2)
            return True
        except Exception:
            return False

    def available(self) -> bool:
        if self._ping():
            return True
        return self._launch()

    def _launch(self) -> bool:
        """engine_path が設定されていれば VOICEVOX Engine を起動して待つ。"""
        if not self.engine_path:
            return False
        if self._proc and self._proc.poll() is None:
            wait = 60
        else:
            if time.time() - self._last_launch < 300:  # 起動失敗を連打しない
                return False
            exe = Path(os.path.expandvars(str(self.engine_path))).expanduser()
            if not exe.exists():
                log.warning("tts.voicevox.engine_path が見つかりません: %s", exe)
                return False
            log.info("VOICEVOX Engine を起動します: %s", exe)
            self._last_launch = time.time()
            try:
                self._proc = subprocess.Popen(
                    [str(exe), *self.engine_args],
                    cwd=str(exe.parent),
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=NO_WINDOW,
                )
            except OSError as e:
                log.warning("VOICEVOX Engine を起動できません: %s", e)
                return False
            wait = 90
        deadline = time.time() + wait
        while time.time() < deadline:
            if self._ping():
                log.info("VOICEVOX Engine が応答しました")
                return True
            if self._proc.poll() is not None:
                log.warning("VOICEVOX Engine が終了してしまいました (code=%s)", self._proc.returncode)
                return False
            time.sleep(1)
        return False

    def synthesize(self, text: str) -> tuple[Samples, int]:
        q = urllib.parse.urlencode({"text": text, "speaker": self.speaker})
        try:
            query = json.loads(self._request(f"/audio_query?{q}", data=b""))
            query.update(self.params)
            query["outputSamplingRate"] = SAMPLE_RATE
            query["outputStereo"] = False
            body = json.dumps(query).encode("utf-8")
            wav = self._request(f"/synthesis?speaker={self.speaker}", data=body, timeout=60, json_body=True)
        except (urllib.error.URLError, OSError, ValueError) as e:
            raise TTSError(f"VOICEVOX での合成に失敗: {e}") from e
        return read_wav(wav)

    def speakers(self) -> list[tuple[int, str]]:
        data = json.loads(self._request("/speakers", timeout=10))
        return [(s["id"], f"{sp['name']}（{s['name']}）") for sp in data for s in sp["styles"]]


# ---------------------------------------------------------------- Open JTalk


class OpenJTalkEngine(Engine):
    name = "openjtalk"

    def __init__(self, cfg: dict[str, Any]):
        self.speed = float(cfg.get("speed", 1.0))
        self.binary = cfg.get("binary") or shutil.which("open_jtalk")
        self.dictionary = cfg.get("dictionary") or self._guess_dictionary()
        self.voice = cfg.get("voice") or self._guess_voice()
        self._py = None
        try:
            import pyopenjtalk  # pyopenjtalk / pyopenjtalk-plus のどちらでもこの名前

            self._py = pyopenjtalk
        except Exception as e:
            log.debug("pyopenjtalk は使えません: %s", e)

    @staticmethod
    def _guess_dictionary() -> str | None:
        for p in ("/var/lib/mecab/dic/open-jtalk/naist-jdic", "/usr/share/open_jtalk/dic"):
            if Path(p).is_dir():
                return p
        return None

    @staticmethod
    def _guess_voice() -> str | None:
        for p in (
            "/usr/share/hts-voice/nitech-jp-atr503-m001/nitech_jp_atr503_m001.htsvoice",
            "/usr/share/hts-voice/mei/mei_normal.htsvoice",
        ):
            if Path(p).is_file():
                return p
        return None

    def available(self) -> bool:
        return self._py is not None or bool(self.binary and self.dictionary and self.voice)

    def synthesize(self, text: str) -> tuple[Samples, int]:
        if self._py is not None:
            try:
                wav, sr = self._py.tts(text, speed=self.speed)
            except Exception as e:
                raise TTSError(f"pyopenjtalk での合成に失敗: {e}") from e
            return [float(v) / 32768.0 for v in wav], int(sr)
        if not self.available():
            raise TTSError("Open JTalk が見つかりません（pip install pyopenjtalk-plus）")
        with tempfile.TemporaryDirectory() as d:
            src, out = Path(d, "in.txt"), Path(d, "out.wav")
            src.write_text(text, encoding="utf-8")
            cmd = [
                str(self.binary), "-x", str(self.dictionary), "-m", str(self.voice),
                "-r", str(self.speed), "-s", str(SAMPLE_RATE), "-ow", str(out), str(src),
            ]
            p = subprocess.run(cmd, capture_output=True, timeout=60, creationflags=NO_WINDOW)
            if p.returncode != 0 or not out.exists():
                raise TTSError(f"open_jtalk が失敗しました: {p.stderr.decode(errors='replace').strip()}")
            return read_wav(out)


# ---------------------------------------------------------------- Windows SAPI

_SAPI_PS = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'ja-JP' } | Select-Object -First 1
if (-not $v) { Write-Error 'no ja-JP voice'; exit 3 }
$s.SelectVoice($v.VoiceInfo.Name)
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($env:ANNOUNCER_OUT, $fmt)
$s.Speak([IO.File]::ReadAllText($env:ANNOUNCER_IN, [Text.Encoding]::UTF8))
$s.Dispose()
"""


class SapiEngine(Engine):
    name = "sapi"

    def available(self) -> bool:
        return IS_WINDOWS and shutil.which("powershell") is not None

    def synthesize(self, text: str) -> tuple[Samples, int]:
        with tempfile.TemporaryDirectory() as d:
            src, out = Path(d, "in.txt"), Path(d, "out.wav")
            src.write_text(text, encoding="utf-8")
            env = dict(os.environ, ANNOUNCER_IN=str(src), ANNOUNCER_OUT=str(out))
            p = subprocess.run(
                ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", _SAPI_PS],
                capture_output=True, timeout=60, env=env, creationflags=NO_WINDOW,
            )
            if p.returncode != 0 or not out.exists():
                raise TTSError(f"Windows音声合成に失敗: {p.stderr.decode('mbcs' if IS_WINDOWS else 'utf-8', errors='replace').strip()}")
            return read_wav(out)


# ---------------------------------------------------------------- 束ねる


class TTS:
    def __init__(self, cfg: dict[str, Any], cache_dir: Path | None):
        choice = str(cfg.get("engine") or "auto").lower()
        all_engines: dict[str, Engine] = {
            "voicevox": VoicevoxEngine(cfg.get("voicevox") or {}),
            "openjtalk": OpenJTalkEngine(cfg.get("openjtalk") or {}),
            "sapi": SapiEngine(),
        }
        if choice == "auto":
            self.engines = list(all_engines.values())
        elif choice in all_engines:
            self.engines = [all_engines[choice]]
        else:
            raise TTSError(f"未知の tts.engine です: {choice}")
        self.cache_dir = cache_dir if cfg.get("cache", True) else None
        self._cache_salt = json.dumps(cfg, sort_keys=True, ensure_ascii=False, default=str)

    @property
    def voicevox(self) -> VoicevoxEngine | None:
        return next((e for e in self.engines if isinstance(e, VoicevoxEngine)), None)

    def status(self) -> list[tuple[str, bool]]:
        return [(e.name, e.available()) for e in self.engines]

    def _cache_path(self, text: str) -> Path | None:
        if not self.cache_dir:
            return None
        h = hashlib.sha1((self._cache_salt + "\n" + text).encode("utf-8")).hexdigest()[:20]
        return self.cache_dir / f"{h}.wav"

    def synthesize(self, text: str) -> tuple[Samples, str]:
        """(48kHzモノラル音声, 使ったエンジン名) を返す。"""
        cache = self._cache_path(text)
        if cache and cache.exists():
            try:
                samples, sr = read_wav(cache)
                return resample(samples, sr), "cache"
            except Exception as e:
                log.warning("キャッシュ %s が壊れているため作り直します: %s", cache.name, e)
        errors = []
        for eng in self.engines:
            try:
                if not eng.available():
                    errors.append(f"{eng.name}: 利用不可")
                    continue
                samples, sr = eng.synthesize(text)
            except Exception as e:
                log.warning("%s", e)
                errors.append(f"{eng.name}: {e}")
                continue
            samples = resample(samples, sr)
            # 代替エンジンの声はキャッシュしない（本命のエンジンが復旧したらそちらの声に戻すため）
            if cache and eng is self.engines[0]:
                try:
                    cache.parent.mkdir(parents=True, exist_ok=True)
                    cache.write_bytes(to_wav_bytes(samples))
                except OSError as e:
                    log.debug("キャッシュ保存失敗: %s", e)
            return samples, eng.name
        raise TTSError("使える音声合成エンジンがありません: " + " / ".join(errors))
