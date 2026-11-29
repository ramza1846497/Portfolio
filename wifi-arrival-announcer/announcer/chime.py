"""正弦波で合成するオリジナルのチャイム。

実在の発車メロディ・接近メロディは使わず、ベル風の倍音を重ねた音で
短いアルペジオを鳴らす。到着用は上行、発車用は下行。
"""

from __future__ import annotations

import math

from .audio import SAMPLE_RATE, Samples, normalize_peak

# (周波数比, 振幅, 減衰の速さ) …ベルっぽく聞こえるよう少し非整数倍の倍音を混ぜる
_PARTIALS = [
    (1.0, 1.00, 2.2),
    (2.0, 0.45, 3.5),
    (2.76, 0.22, 5.0),
    (4.07, 0.10, 7.0),
]


def _note_hz(semitones_from_a4: float) -> float:
    return 440.0 * 2 ** (semitones_from_a4 / 12)


def bell(freq: float, duration: float, sr: int = SAMPLE_RATE) -> Samples:
    n = int(duration * sr)
    attack = int(0.006 * sr)
    out = [0.0] * n
    for ratio, amp, decay in _PARTIALS:
        f = freq * ratio
        if f >= sr / 2:
            continue
        w = 2 * math.pi * f / sr
        k = decay / sr
        for i in range(n):
            out[i] += amp * math.sin(w * i) * math.exp(-k * i)
    for i in range(min(attack, n)):
        out[i] *= i / attack
    # 末尾をなめらかにフェードアウト（プチノイズ防止）
    fade = int(0.05 * sr)
    for i in range(min(fade, n)):
        out[n - 1 - i] *= i / fade
    return out


def _sequence(notes: list[tuple[float, float]], tail: float, sr: int) -> Samples:
    """notes: (開始秒, A4からの半音数) のリスト"""
    total = max(t for t, _ in notes) + tail
    mix = [0.0] * int(total * sr)
    for start, semi in notes:
        tone = bell(_note_hz(semi), tail, sr)
        off = int(start * sr)
        for i, s in enumerate(tone):
            if off + i < len(mix):
                mix[off + i] += s
    return normalize_peak(mix, 0.95)


# 到着: ミ→ソ#→シ→(1オクターブ上の)ミ に、最後だけ少し溜めを入れたオリジナルの4音
ARRIVE_NOTES = [(0.00, 7), (0.30, 11), (0.60, 14), (1.05, 19)]
# 発車: 下行の3音
DEPART_NOTES = [(0.00, 14), (0.28, 11), (0.56, 7)]


def arrive_chime(sr: int = SAMPLE_RATE) -> Samples:
    return _sequence(ARRIVE_NOTES, 1.6, sr)


def depart_chime(sr: int = SAMPLE_RATE) -> Samples:
    return _sequence(DEPART_NOTES, 1.3, sr)
