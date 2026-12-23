"""Original background music, generated from scratch with numpy, so there is nothing to license,
no Content ID claim, and nothing to download. A soft evolving pad over a slow chord loop."""
import random, wave
import numpy as np
from . import config

SR = 44100
# minor-ish and major-ish progressions as semitone offsets from the root
PROGRESSIONS = [
    [(0, 3, 7), (-4, 0, 3), (-7, -3, 0), (-2, 2, 5)],
    [(0, 4, 7), (-3, 0, 4), (-5, -1, 2), (-7, -3, 0)],
    [(0, 3, 7), (-5, -2, 2), (-9, -5, -2), (-4, 0, 3)],
]


def make(path, seconds, seed):
    rng = random.Random(seed)
    mood = config.MUSIC_MOOD
    root = 110.0 * 2 ** (rng.choice([0, 2, 3, 5, 7]) / 12)
    if mood == "dark":
        root /= 2
    prog = PROGRESSIONS[1] if mood == "upbeat" else (PROGRESSIONS[2] if mood == "dark" else rng.choice(PROGRESSIONS))
    n = int((seconds + 2) * SR)
    t = np.arange(n) / SR
    chord_len = 2.0 if mood == "upbeat" else 4.0
    out = np.zeros((2, n))
    for ci in range(int(np.ceil((seconds + 2) / chord_len))):
        s0, s1 = int(ci * chord_len * SR), min(n, int((ci + 1) * chord_len * SR + SR))  # 1s overlap
        if s0 >= n:
            break
        seg = t[s0:s1] - t[s0]
        chord = prog[ci % len(prog)]
        env = np.minimum(1, seg / 1.2) * np.minimum(1, (seg[-1] - seg) / 1.2)
        for note in chord:
            f = root * 2 ** (note / 12)
            for ch, det in ((0, 0.998), (1, 1.002)):
                for harm, amp in ((1, 1.0), (2, 0.35), (3, 0.12)):
                    out[ch, s0:s1] += amp * env * np.sin(2 * np.pi * f * det * harm * seg + rng.random() * 6.28)
        # gentle high pluck on the first beat of every chord
        pl = 2 * root * 2 ** (chord[2] / 12)
        pe = np.exp(-seg * 2.2)
        out[:, s0:s1] += 0.5 * pe * np.sin(2 * np.pi * pl * seg)
    out *= 0.5 + 0.1 * np.sin(2 * np.pi * t / 9.0)  # slow swell
    out = out[:, : int(seconds * SR)]
    fade = np.minimum(1, np.minimum(np.arange(out.shape[1]) / SR / 1.5, (out.shape[1] - np.arange(out.shape[1])) / SR / 2.0))
    out *= fade
    out /= max(1e-9, np.abs(out).max())
    pcm = (out.T * 0.6 * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return path
