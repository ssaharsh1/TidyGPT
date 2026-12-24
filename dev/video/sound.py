"""The promo video's soundtrack, made from scratch so there's nothing to license.

    python3 dev/video/sound.py events.json out.wav

make.js writes events.json: how long each scene is, and every click, drag and
wipe on screen, so each sound lands on the frame it belongs to.
"""
import json
import sys
import wave

import numpy as np

RATE = 48000
BEAT = 0.5  # 120 a minute; every scene is a whole number of beats
rng = np.random.default_rng(4)

with open(sys.argv[1]) as f:
    plan = json.load(f)
LENGTH = plan["length"]
starts = np.concatenate([[0], np.cumsum(plan["scenes"])])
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


def pluck(note, seconds=0.7, bright=1.0):
    t = span(seconds)
    tone = sum(np.sin(2 * np.pi * hz(note) * k * t) * np.exp(-t * (5 + 5 * k)) * bright ** (k - 1) / k for k in (1, 2, 3, 4))
    return tone * np.minimum(1, t / 0.003)


def bell(note, seconds=1.8):
    t = span(seconds)
    return (np.sin(2 * np.pi * hz(note) * t + 1.4 * np.exp(-t * 7) * np.sin(2 * np.pi * hz(note) * 3 * t)) * np.exp(-t * 3)) * np.minimum(1, t / 0.002)


def pad(notes, seconds):
    t = span(seconds + 0.5)
    tone = sum(np.sin(2 * np.pi * hz(n) * d * t + p) + 0.35 * np.sin(4 * np.pi * hz(n) * d * t) for n in notes for d, p in ((0.997, 0), (1.003, 2)))
    return tone * np.minimum(1, t / 0.25) * np.clip((seconds + 0.5 - t) / 0.5, 0, 1) / len(notes)


def kick():
    t = span(0.32)
    return np.sin(2 * np.pi * (48 * t + 95 / 28 * (1 - np.exp(-28 * t)))) * np.exp(-t * 11)


def noise(seconds, low, high):
    x = rng.standard_normal(int(seconds * RATE))
    return smooth(x, high) - smooth(x, low)


def tick(pitch=1800, seconds=0.05):
    t = span(seconds)
    return np.sin(2 * np.pi * pitch * t) * np.exp(-t * 110)


# --- Music: held back while it's one chat at a time, then moving -------------
CHORDS = [[38, 50, 57, 62], [34, 53, 58, 62], [41, 53, 57, 60], [43, 55, 58, 62], [34, 53, 58, 62], [36, 55, 60, 64], [38, 53, 57, 62], [41, 53, 57, 60]]
parts = [(start, chord) for start, chord in zip(starts, CHORDS)]
parts.insert(6, (starts[5] + 5 * BEAT, [41, 53, 57, 60]))  # the last chat goes: from C home to F
parts = [(start, parts[i + 1][0] if i + 1 < len(parts) else LENGTH, chord) for i, (start, chord) in enumerate(parts)]


def chord_at(at):
    return next(chord for start, end, chord in reversed(parts) if at >= start - 0.01)


for index, (start, end, chord) in enumerate(parts):
    put(music, start, pad(chord[1:], end - start), 0.075 if index else 0.05, wet=0.4)
    last = index == len(parts) - 1
    for beat in range(int(round((end - start) / BEAT))):
        at = start + beat * BEAT
        if index == 0:
            if beat % 2 == 0:
                put(music, at, pluck(chord[0] + 12, 0.5, 0.6), 0.16)
            continue
        if last and beat >= 6:
            continue
        put(music, at, kick(), 0.24)
        put(music, at + BEAT / 2, noise(0.05, 6000, 14000) * np.exp(-span(0.05) * 70), 0.12, 0.25)
        t = span(0.42)
        put(music, at, smooth(np.sign(np.sin(2 * np.pi * hz(chord[0] + 12) * t)), 420) * np.exp(-t * 5) * np.minimum(1, t / 0.004), 0.07)
        for step in range(2):
            note = chord[1 + (beat * 2 + step) % 3] + (12 if (beat + step) % 4 else 24)
            put(music, at + step * BEAT / 2, pluck(note, 0.6, 0.7), 0.14, -0.4 if step else 0.4, wet=0.5)

# --- What happens on screen ---------------------------------------------------
fallen = 0
for event in plan["events"]:
    at, kind, value = event["t"], event["kind"], event.get("value") or 0
    if kind == "click":
        put(effects, at, noise(0.018, 1500, 9000) * np.exp(-span(0.018) * 220), 0.42)
        put(effects, at + 0.002, tick(1250, 0.04), 0.22)
    elif kind == "tick":
        put(effects, at, tick(700 + 900 * value), 0.13, value - 0.6)
    elif kind == "keep":
        put(effects, at, bell([70, 74, 77][int(value)], 1.0), 0.17, wet=0.6)
    elif kind == "select":
        for i, note in enumerate([n + 12 for n in chord_at(at)[1:]] + [chord_at(at)[1] + 24]):
            put(effects, at + i * 0.035, pluck(note, 0.5), 0.15, wet=0.4)
    elif kind == "gone":
        t = span(0.35)
        put(effects, at, np.sin(2 * np.pi * (150 * t - 130 * t * t)) * np.exp(-t * 12), 0.36, wet=0.2)
    elif kind == "falling":
        while fallen < value * 60:  # one note for every sixtieth of the pile
            down = fallen // 3  # C, A, G, E, D, and round again an octave lower
            put(effects, at, pluck(96 - 12 * (down // 5) - (0, 3, 5, 8, 10)[down % 5], 0.22, 0.5), 0.12, 0.7 * np.sin(fallen), wet=0.3)
            fallen += 1
    elif kind == "done":
        for i, note in enumerate((65, 69, 72, 77)):
            put(effects, at + i * 0.045, bell(note), 0.13, (i - 1.5) / 3, wet=0.8)
    elif kind == "wipe":
        t = span(0.55)
        put(effects, at, noise(0.55, 300, 3200) * np.sin(np.pi * np.clip(t / 0.5, 0, 1)) ** 2, 0.17, wet=0.2)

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
mix = np.tanh(mix / np.max(np.abs(mix)) * 1.35)
mix = (mix / np.max(np.abs(mix)) * 0.84)[: int(LENGTH * RATE)]
with wave.open(sys.argv[2], "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes((mix * 32767).astype("<i2").tobytes())
