"""The promo video's soundtrack, made from scratch so there's nothing to license.

    python3 dev/video/sound.py events.json out.wav

make.js writes events.json: how long each scene is, and every click and drag
on screen, so each sound lands on the frame it belongs to.
"""
import json
import sys
import wave

import numpy as np

RATE = 48000
BEAT = 0.5  # 120 a minute, felt as a slow pulse
rng = np.random.default_rng(4)

with open(sys.argv[1]) as f:
    plan = json.load(f)
LENGTH = plan["length"]
size = int((LENGTH + 0.5) * RATE)
music, effects, room = (np.zeros((size, 2)) for _ in range(3))


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def span(seconds):
    return np.arange(int(seconds * RATE)) / RATE


def put(track, at, sound, volume=1.0, pan=0.0, wet=0.0):
    first = int(at * RATE)
    sound = sound[: max(0, size - first)] * volume
    stereo = np.stack([sound * np.sqrt((1 - pan) / 2), sound * np.sqrt((1 + pan) / 2)], 1)
    track[first : first + len(sound)] += stereo
    if wet:
        room[first : first + len(sound)] += stereo * wet


def smooth(x, cutoff):
    """A gentle low-pass filter, done on the whole sound at once."""
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(x) / (1 + (f / cutoff) ** 4), len(x))


def soft(note, seconds=1.6, bright=0.45):
    """A muted electric-piano note."""
    t = span(seconds)
    tone = sum(bright ** (k - 1) * np.sin(2 * np.pi * hz(note) * k * t) * np.exp(-t * (2.2 + 2.4 * k)) for k in (1, 2, 3))
    return tone * np.minimum(1, t / 0.008) * np.clip((seconds - t) / 0.2, 0, 1)


def pad(notes, seconds):
    t = span(seconds + 1.2)
    tone = sum(v * (np.sin(2 * np.pi * hz(n) * d * t + p) + 0.3 * np.sin(4 * np.pi * hz(n) * d * t)) for n in notes for d, p, v in ((1, 0, 1), (0.9991, 2, 0.25), (1.0012, 4, 0.25)))
    return tone * np.minimum(1, t / 0.9) * np.clip((seconds + 1.2 - t) / 1.2, 0, 1) / len(notes)


def noise(seconds, low, high):
    x = rng.standard_normal(int(seconds * RATE))
    return smooth(x, high) - smooth(x, low)


# --- Music: a warm chord under each step, and a quiet pulse. No drums. --------
CHORDS = [
    (0, [41, 57, 60, 64, 67]),  # the headline
    (4, [45, 57, 60, 64, 67]),  # it opens
    (8, [41, 57, 60, 64, 65]),  # the drag
    (12.5, [36, 55, 60, 62, 64]),  # keeping some
    (17, [43, 55, 59, 62, 64]),  # the backup
    (22.5, [45, 57, 60, 64, 67]),  # deleting
    (25, [41, 57, 60, 64, 67]),  # done
    (27.5, [43, 55, 59, 62, 64]),  # three sites
    (31, [36, 55, 60, 64, 67]),  # the name
]
for index, (start, chord) in enumerate(CHORDS):
    last = index == len(CHORDS) - 1
    end = LENGTH if last else CHORDS[index + 1][0]
    put(music, start, pad([n + (12 if n < 60 else 0) for n in chord[1:]], end - start), 0.1, wet=0.6)
    put(music, start, pad([chord[0]], end - start), 0.035)
    if last:
        for i, note in enumerate(chord[1:]):
            put(music, start + i * 0.09, soft(note + 12, 3), 0.07, (i - 1.5) / 4, wet=0.8)
        continue
    for beat in range(int(round((end - start) / BEAT))):
        if start + beat * BEAT < 2:
            continue
        note = chord[1 + (0, 2, 1, 3)[beat % 4]] + (24 if beat % 8 in (3, 6) else 12)
        put(music, start + beat * BEAT, soft(note), 0.11, 0.3 if beat % 2 else -0.3, wet=0.7)

# --- What happens on screen ---------------------------------------------------
for event in plan["events"]:
    at, kind, value = event["t"], event["kind"], event.get("value") or 0
    if kind == "click":
        put(effects, at, noise(0.014, 1200, 6000) * np.exp(-span(0.014) * 300), 0.3)
    elif kind == "tick":
        put(effects, at, noise(0.008, 1500, 5000) * np.exp(-span(0.008) * 500), 0.12, value - 0.6)
    elif kind == "done":
        for i, note in enumerate((72, 79)):
            put(effects, at + i * 0.11, soft(note, 1.8), 0.13, wet=0.8)

# --- A small room, then an even level -----------------------------------------
t = span(1.3)
for side in (0, 1):
    echo = smooth(rng.standard_normal(len(t)), 5200) * np.exp(-t * 5.2)
    echo /= np.sqrt(np.sum(echo**2))
    n = size + len(echo)
    room[:, side] = np.fft.irfft(np.fft.rfft(room[:, side], n) * np.fft.rfft(echo, n), n)[:size]
mix = music + effects + 0.55 * room
f = np.fft.rfftfreq(size, 1 / RATE)  # nothing below what speakers can play
mix = np.fft.irfft(np.fft.rfft(mix, axis=0) * (f / 38)[:, None] ** 4 / (1 + (f / 38)[:, None] ** 4), size, axis=0)
mix *= np.minimum(1, np.clip((LENGTH - np.arange(size) / RATE) / 1.6, 0, 1))[:, None]
mix = mix[: int(LENGTH * RATE)]
mix = np.tanh(mix / np.sqrt(np.mean(mix**2)) * 0.105)  # a comfortable level under a demo
with wave.open(sys.argv[2], "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes((mix * 32767).astype("<i2").tobytes())
