"""WAVの読み書き・加工と再生。numpy なしで動くよう標準ライブラリだけで処理する。

音声データは「-1.0〜1.0 の float の list（モノラル）」とサンプリングレートの組で扱う。
"""

from __future__ import annotations

import io
import logging
import shutil
import subprocess
import sys
import wave
from array import array
from pathlib import Path

log = logging.getLogger(__name__)

SAMPLE_RATE = 48000  # HDMI機器が素直に受け付けるレートに揃える
IS_WINDOWS = sys.platform == "win32"
NO_WINDOW = 0x08000000 if IS_WINDOWS else 0

Samples = list  # list[float]


class AudioError(Exception):
    pass


# ---------------------------------------------------------------- 加工


def silence(seconds: float, sr: int = SAMPLE_RATE) -> Samples:
    return [0.0] * max(0, int(seconds * sr))


def resample(samples: Samples, src_sr: int, dst_sr: int = SAMPLE_RATE) -> Samples:
    """線形補間による簡易リサンプル（読み上げ音声には十分）。"""
    if src_sr == dst_sr or not samples:
        return list(samples)
    n_out = int(len(samples) * dst_sr / src_sr)
    ratio = src_sr / dst_sr
    last = len(samples) - 1
    out = []
    for i in range(n_out):
        pos = i * ratio
        j = int(pos)
        if j >= last:
            out.append(samples[last])
        else:
            frac = pos - j
            out.append(samples[j] * (1 - frac) + samples[j + 1] * frac)
    return out


def scale(samples: Samples, gain: float) -> Samples:
    if gain == 1.0:
        return list(samples)
    return [s * gain for s in samples]


def normalize_peak(samples: Samples, peak: float = 0.9) -> Samples:
    m = max((abs(s) for s in samples), default=0.0)
    if m <= 0:
        return list(samples)
    return [s * peak / m for s in samples]


# ---------------------------------------------------------------- WAV入出力


def read_wav(data: bytes | str | Path) -> tuple[Samples, int]:
    """PCM WAV を読み込み、モノラル float にして返す。"""
    src = io.BytesIO(data) if isinstance(data, (bytes, bytearray)) else str(data)
    try:
        with wave.open(src, "rb") as w:
            ch, width, sr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
            raw = w.readframes(n)
    except (wave.Error, EOFError) as e:
        raise AudioError(f"WAVを読めません: {e}") from e

    if width == 2:
        a = array("h")
        a.frombytes(raw)
        if sys.byteorder == "big":
            a.byteswap()
        full = 32768.0
        vals = a
    elif width == 4:
        a = array("i")
        a.frombytes(raw)
        if sys.byteorder == "big":
            a.byteswap()
        full = 2147483648.0
        vals = a
    elif width == 1:
        vals = [b - 128 for b in raw]
        full = 128.0
    else:
        raise AudioError(f"未対応のビット深度です: {width * 8}bit")

    if ch == 1:
        return [v / full for v in vals], sr
    mono = []
    for i in range(0, len(vals) - ch + 1, ch):
        mono.append(sum(vals[i : i + ch]) / (ch * full))
    return mono, sr


def to_wav_bytes(samples: Samples, sr: int = SAMPLE_RATE) -> bytes:
    a = array("h", (int(max(-1.0, min(1.0, s)) * 32767) for s in samples))
    if sys.byteorder == "big":
        a.byteswap()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(a.tobytes())
    return buf.getvalue()


def write_wav(path: str | Path, samples: Samples, sr: int = SAMPLE_RATE) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(to_wav_bytes(samples, sr))
    return path


# ---------------------------------------------------------------- 再生


class Player:
    """WAVファイルを再生して、鳴り終わるまで待つ。"""

    def __init__(self, device: str | None = None):
        self.device = device
        self._sd_index: int | None = None
        if device:
            self._sd_index = self._find_sounddevice(device)

    @staticmethod
    def _find_sounddevice(name: str) -> int:
        try:
            import sounddevice as sd
        except Exception as e:
            raise AudioError(
                "audio.device を使うには sounddevice が必要です（pip install sounddevice numpy）: " f"{e}"
            ) from e
        default_api = sd.default.hostapi
        candidates = [
            (0 if d["hostapi"] == default_api else 1, i)
            for i, d in enumerate(sd.query_devices())
            if d["max_output_channels"] > 0 and name.lower() in d["name"].lower()
        ]
        if not candidates:
            names = [d["name"] for d in sd.query_devices() if d["max_output_channels"] > 0]
            raise AudioError(f"出力デバイス '{name}' が見つかりません。候補: {names}")
        return sorted(candidates)[0][1]

    def describe(self) -> str:
        if self._sd_index is not None:
            import sounddevice as sd

            return f"sounddevice: {sd.query_devices(self._sd_index)['name']}"
        if IS_WINDOWS:
            return "winsound (Windowsの既定の出力デバイス)"
        return f"{self._linux_cmd(Path('x.wav'))[0]} (既定の出力デバイス)"

    @staticmethod
    def list_devices() -> list[str]:
        try:
            import sounddevice as sd
        except Exception:
            return []
        return [f"[{i}] {d['name']}" for i, d in enumerate(sd.query_devices()) if d["max_output_channels"] > 0]

    def play(self, path: Path) -> None:
        if self._sd_index is not None:
            self._play_sounddevice(path)
        elif IS_WINDOWS:
            import winsound

            winsound.PlaySound(str(path), winsound.SND_FILENAME | winsound.SND_NODEFAULT)
        else:
            cmd = self._linux_cmd(path)
            p = subprocess.run(cmd, capture_output=True, timeout=120)
            if p.returncode != 0:
                raise AudioError(f"{cmd[0]} での再生に失敗: {p.stderr.decode(errors='replace').strip()}")

    def _play_sounddevice(self, path: Path) -> None:
        import numpy as np
        import sounddevice as sd

        samples, sr = read_wav(path)
        sd.play(np.asarray(samples, dtype=np.float32), sr, device=self._sd_index)
        sd.wait()

    @staticmethod
    def _linux_cmd(path: Path) -> list[str]:
        for cmd in (
            ["paplay", str(path)],
            ["pw-play", str(path)],
            ["aplay", "-q", str(path)],
            ["ffplay", "-nodisp", "-autoexit", "-loglevel", "error", str(path)],
        ):
            if shutil.which(cmd[0]):
                return cmd
        raise AudioError("再生コマンド(paplay/pw-play/aplay/ffplay)が見つかりません")
