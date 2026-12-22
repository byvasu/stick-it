#!/usr/bin/env python3
"""Procedural CC0 foley & ambience synthesizer for stick-it.

Generates crisp, frame-locked stereo WAV audio directly from the Event Log
exported by stick-it's deterministic pre-bake pass. Zero external assets needed.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100


def _rng(seed: int = 42) -> np.random.Generator:
    return np.random.default_rng(seed)


def _butter(data: np.ndarray, kind: str, freq, order: int = 4) -> np.ndarray:
    nyq = SR * 0.5
    if isinstance(freq, (list, tuple)):
        wn = [max(20.0, freq[0]) / nyq, min(nyq * 0.96, freq[1]) / nyq]
    else:
        wn = min(nyq * 0.96, max(20.0, float(freq))) / nyq
    b, a = signal.butter(order, wn, btype=kind)
    return signal.lfilter(b, a, data)


def _pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    white = rng.normal(0, 1, n)
    # Paul Kellet-style light 1/f shaping via biquad
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1.0, -2.494956002, 2.017265875, -0.522189400]
    y = signal.lfilter(b, a, white)
    return y / (np.max(np.abs(y)) + 1e-8)


def _brown_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    y = np.cumsum(rng.normal(0, 1, n))
    y = signal.detrend(y)
    return y / (np.max(np.abs(y)) + 1e-8)


def _sweep_sine(f0: float, f1: float, t: np.ndarray) -> np.ndarray:
    dur = max(t[-1], 1e-6)
    freqs = f0 * ((f1 / max(f0, 1.0)) ** (t / dur))
    return np.sin(2.0 * np.pi * np.cumsum(freqs) / SR)


def synth_sfx(kind: str, rng: np.random.Generator, pitch_jitter: float = 0.08) -> np.ndarray:
    """Synthesize a single mono float32 SFX array normalized around peak ~0.85."""
    pj = 1.0 + rng.uniform(-pitch_jitter, pitch_jitter)

    if kind == "footstep_concrete":
        dur = 0.11
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        noise = _butter(rng.normal(0, 1, n), "band", (550 * pj, 2400 * pj))
        thump = _sweep_sine(145 * pj, 54 * pj, t)
        env = np.exp(-t * 32)
        out = (0.55 * noise + 0.48 * thump) * env
    elif kind == "footstep_puddle":
        dur = 0.22
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        splash = _butter(rng.normal(0, 1, n), "high", 1700 * pj)
        mid = _butter(rng.normal(0, 1, n), "band", (800 * pj, 4000 * pj))
        thump = _sweep_sine(125 * pj, 48 * pj, t)
        out = splash * np.exp(-t * 16) * 0.46 + mid * np.exp(-t * 11) * 0.34 + thump * np.exp(-t * 34) * 0.38
    elif kind == "whoosh_fast":
        dur = 0.22
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        env = np.sin(np.pi * (t / dur)) ** 1.4
        low = _butter(_pink_noise(n, rng), "band", (280 * pj, 950 * pj))
        hi = _butter(_pink_noise(n, rng), "band", (900 * pj, 2600 * pj))
        out = (low * (1 - t / dur) + hi * (t / dur)) * env * 1.3
    elif kind == "blade_whoosh":
        dur = 0.28
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.1
        air = _butter(rng.normal(0, 1, n), "band", (1100 * pj, 5400 * pj))
        whistle = _sweep_sine(2100 * pj, 520 * pj, t) * 0.22
        out = (air * 0.72 + whistle) * env
    elif kind == "metal_clang":
        dur = 0.48
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        modes = sum(np.sin(2 * np.pi * f * pj * t) * a for f, a in [(920, 0.4), (1485, 0.32), (2240, 0.24), (3190, 0.16)])
        hit = _butter(rng.normal(0, 1, n), "high", 2600) * np.exp(-t * 58) * 0.55
        out = modes * np.exp(-t * 7.8) + hit
    elif kind == "punch_heavy":
        dur = 0.25
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        boom = _sweep_sine(190 * pj, 38 * pj, t) * np.exp(-t * 17)
        body = _butter(_brown_noise(n, rng), "low", 680) * np.exp(-t * 21)
        crack = _butter(rng.normal(0, 1, n), "band", (1400, 3800)) * np.exp(-t * 48)
        out = 0.85 * boom + 0.62 * body + 0.34 * crack
    elif kind == "land_thud":
        dur = 0.20
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        thump = _sweep_sine(130 * pj, 40 * pj, t) * np.exp(-t * 19)
        grit = _butter(_brown_noise(n, rng), "low", 520) * np.exp(-t * 25)
        out = 0.82 * thump + 0.55 * grit
    elif kind == "jump_launch":
        dur = 0.15
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        air = _butter(_pink_noise(n, rng), "band", (260 * pj, 1300 * pj)) * np.exp(-t * 15)
        lift = _sweep_sine(150 * pj, 340 * pj, t) * np.exp(-t * 22) * 0.32
        out = air * 0.72 + lift
    elif kind == "chime_bright":
        dur = 0.85
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        tones = sum(np.sin(2 * np.pi * f * t) * a for f, a in [(880, 0.5), (1318.5, 0.28), (1760, 0.22), (2637, 0.12)])
        attack = np.minimum(1.0, t / 0.008)
        out = tones * attack * np.exp(-t * 4.2)
    elif kind == "key_tap":
        dur = 0.048
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        click = _butter(rng.normal(0, 1, n), "band", (1600 * pj, 5400 * pj)) * np.exp(-t * 95)
        body = _sweep_sine(480 * pj, 180 * pj, t) * np.exp(-t * 115) * 0.28
        out = click * 0.7 + body
    else:
        return np.zeros(1, dtype=np.float32)

    peak = np.max(np.abs(out))
    if peak > 1e-8:
        out = (out / peak) * 0.85
    return out.astype(np.float32)


def synth_ambience(kind: str, duration_sec: float, seed: int = 123) -> np.ndarray:
    n = int(SR * duration_sec)
    if n <= 0:
        return np.zeros((0, 2), dtype=np.float32)
    rng_l = _rng(seed)
    rng_r = _rng(seed + 1)

    if kind == "ambient_rain":
        left = _butter(_pink_noise(n, rng_l), "band", (450, 5600)) * 0.22
        right = _butter(_pink_noise(n, rng_r), "band", (450, 5600)) * 0.22
        # Soft low city rumble
        rumble = _butter(_brown_noise(n, _rng(seed + 9)), "low", 180) * 0.14
        left += rumble
        right += rumble
        # Subtle rain droplets
        for ch, r in ((left, rng_l), (right, rng_r)):
            drops = int(duration_sec * 18)
            for _ in range(drops):
                pos = int(r.integers(0, max(1, n - 1800)))
                d = np.linspace(0, 0.035, 1500, endpoint=False)
                drop = np.sin(2 * np.pi * r.uniform(2200, 5600) * d) * np.exp(-d * 140) * r.uniform(0.03, 0.08)
                end = min(n, pos + len(drop))
                ch[pos:end] += drop[: end - pos]
        return np.stack([left, right], axis=1).astype(np.float32)

    if kind == "ambient_wind":
        t = np.linspace(0, duration_sec, n, endpoint=False)
        swirl = 0.55 + 0.45 * np.sin(2 * np.pi * 0.22 * t)
        left = _butter(_brown_noise(n, rng_l), "band", (180, 740)) * swirl * 0.24
        right = _butter(_brown_noise(n, rng_r), "band", (180, 740)) * (1.1 - 0.5 * swirl) * 0.24
        return np.stack([left, right], axis=1).astype(np.float32)

    return np.zeros((n, 2), dtype=np.float32)


def eval_audio_patch(patch: dict, rng: np.random.Generator) -> np.ndarray:
    """Evaluate a composable v0.3 procedural audio patch graph from dump/primitives/audio-atoms.json."""
    dur = max(0.02, float(patch.get("durationSec", 0.25)))
    pj_pct = float(patch.get("pitchJitterPct", 8.0)) / 100.0
    pj = 1.0 + rng.uniform(-pj_pct, pj_pct)
    n = max(1, int(SR * dur))
    t = np.linspace(0, dur, n, endpoint=False)
    acc = np.zeros(n, dtype=np.float32)

    for layer in patch.get("layers", []):
        src = layer.get("source", "white_noise")
        if src == "white_noise":
            w = rng.normal(0, 1, n)
        elif src == "pink_noise":
            w = _pink_noise(n, rng)
        elif src == "brown_noise":
            w = _brown_noise(n, rng)
        elif src == "sine":
            w = np.sin(2 * np.pi * float(layer.get("freqHz", 440)) * pj * t)
        elif src == "sine_sweep":
            w = _sweep_sine(float(layer.get("f0", 180)) * pj, float(layer.get("f1", 45)) * pj, t)
        elif src == "triangle":
            w = signal.sawtooth(2 * np.pi * float(layer.get("freqHz", 220)) * pj * t, 0.5)
        elif src == "saw":
            w = signal.sawtooth(2 * np.pi * float(layer.get("freqHz", 110)) * pj * t)
        elif src == "square":
            w = signal.square(2 * np.pi * float(layer.get("freqHz", 220)) * pj * t)
        elif src == "inharmonic_bank":
            freqs = layer.get("freqsHz", [920, 1485, 2240, 3190])
            w = sum(np.sin(2 * np.pi * float(f) * pj * t) / len(freqs) for f in freqs)
        else:
            w = rng.normal(0, 1, n)

        flt = layer.get("filter")
        if isinstance(flt, dict):
            fk = flt.get("kind")
            order = int(flt.get("order", 4))
            if fk == "lowpass":
                w = _butter(w, "low", float(flt.get("cutoffHz", 900)) * pj, order)
            elif fk == "highpass":
                w = _butter(w, "high", float(flt.get("cutoffHz", 1200)) * pj, order)
            elif fk == "bandpass":
                lo = float(flt.get("lowHz", 400)) * pj
                hi = max(lo + 40.0, float(flt.get("highHz", 2400)) * pj)
                w = _butter(w, "band", (lo, hi), order)

        env_spec = layer.get("env", {"kind": "exp_decay", "decay": 18})
        ek = env_spec.get("kind", "exp_decay") if isinstance(env_spec, dict) else "exp_decay"
        if ek == "exp_decay":
            atk = max(0.001, float(env_spec.get("attackSec", 0.004)))
            env = np.minimum(1.0, t / atk) * np.exp(-t * float(env_spec.get("decay", 18)))
        elif ek == "bell":
            env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** float(env_spec.get("power", 1.3))
        else:
            env = np.ones(n, dtype=np.float32)

        acc += (w * env * float(layer.get("gain", 0.6))).astype(np.float32)

    peak = np.max(np.abs(acc))
    if peak > 1e-8:
        acc = (acc / peak) * float(patch.get("gain", 0.8))
    return acc


def render_mix(
    events: list[dict],
    duration_sec: float,
    out_wav: Path,
    ambience: str | None = None,
    seed: int = 42,
    patches: dict | None = None,
) -> Path:
    n = max(1, int(round(duration_sec * SR)))
    mix = np.zeros((n, 2), dtype=np.float32)
    patches = patches or {}

    if ambience:
        if ambience in patches:
            amb = eval_audio_patch({**patches[ambience], "durationSec": duration_sec}, _rng(seed + 500))
            mix[:, 0] += amb * 0.45
            mix[:, 1] += amb * 0.45
        else:
            mix += synth_ambience(ambience, duration_sec, seed=seed + 500)

    rng = _rng(seed)
    for ev in events:
        t0 = float(ev.get("time", 0.0))
        kind = ev.get("type", "")
        if not kind or kind == "__marker__":
            continue
        gain = float(ev.get("intensity", 0.7)) * 0.72

        if kind in patches:
            patch = patches[kind]
            rep = patch.get("repeat") or {}
            cnt = max(1, int(rep.get("count", 1)))
            spread = float(rep.get("spreadSec", 0.0))
            for k in range(cnt):
                tk = t0 + (spread * (k / max(1, cnt - 1)) if cnt > 1 else 0.0) + rng.uniform(-float(rep.get("jitter", 0.0)), float(rep.get("jitter", 0.0)))
                clip = eval_audio_patch(patch, rng)
                start = int(round(tk * SR))
                if 0 <= start < n:
                    end = min(n, start + len(clip))
                    pan = float(rng.uniform(-0.42, 0.42)) if cnt > 1 else float(rng.uniform(-0.18, 0.18))
                    gl = gain * np.sqrt(0.5 * (1.0 - pan))
                    gr = gain * np.sqrt(0.5 * (1.0 + pan))
                    seg = clip[: end - start]
                    mix[start:end, 0] += seg * gl
                    mix[start:end, 1] += seg * gr
            continue

        clip = synth_sfx(kind, rng)
        if clip.size <= 1:
            continue
        start = int(round(t0 * SR))
        if start >= n or start < 0:
            continue
        end = min(n, start + len(clip))
        pan = float(rng.uniform(-0.18, 0.18))
        gl = gain * np.sqrt(0.5 * (1.0 - pan))
        gr = gain * np.sqrt(0.5 * (1.0 + pan))
        seg = clip[: end - start]
        mix[start:end, 0] += seg * gl
        mix[start:end, 1] += seg * gr

    # Soft tanh limiter + fade out tail cleanly
    mix = np.tanh(mix * 1.1) * 0.88
    fade_len = min(int(SR * 0.18), n // 6)
    if fade_len > 0:
        fade = np.linspace(1.0, 0.0, fade_len, dtype=np.float32)[:, None]
        mix[-fade_len:] *= fade

    pcm = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(str(out_wav), SR, pcm)
    return out_wav


def main() -> None:
    parser = argparse.ArgumentParser(description="Synthesize procedural CC0 foley WAV from stick-it events JSON.")
    parser.add_argument("events_json", type=Path, help="Path to JSON file containing {'durationSec', 'events', 'ambience'}.")
    parser.add_argument("--out", type=Path, required=True, help="Output WAV path.")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    payload = json.loads(args.events_json.read_text(encoding="utf-8"))
    out = render_mix(
        events=payload.get("events", []),
        duration_sec=float(payload.get("durationSec", 6.0)),
        out_wav=args.out,
        ambience=payload.get("ambience"),
        seed=args.seed,
    )
    print(f"Wrote foley mix: {out}")


if __name__ == "__main__":
    main()
