#!/usr/bin/env python3
"""stick-it v4.0 — Audio Beat/Drop Analyzer & Post-Mix Loudness / Masking QA Auditor.

Capabilities:
  1. `analyze_music_track(path)` — Extracts exact duration, integrated dBFS, BPM, beat grid (`beatsSec`),
     high-energy drops/transients (`dropsSec`), and 4-band spectral balance so animations & cuts lock
     to measured audio transients instead of blind guesses.
  2. `audit_master_mix(mix_arr, sr, sfx_bus, music_bus)` — Audits rendered `audio.wav` for clipping,
     dead-silence windows, dynamic crest factor, spectral mud, and SFX-vs-Music masking ratio!
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
from pathlib import Path

import numpy as np
from scipy import signal

SR = 44100


def _find_ffmpeg() -> str:
    ff = shutil.which("ffmpeg")
    if ff:
        return ff
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def decode_audio_stereo(path: Path, sr: int = SR) -> np.ndarray:
    ff = _find_ffmpeg()
    cmd = [
        ff, "-v", "error", "-i", str(path),
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(sr), "pipe:1",
    ]
    proc = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    arr = np.frombuffer(proc.stdout, dtype=np.float32)
    if arr.size == 0:
        return np.zeros((0, 2), dtype=np.float32)
    return arr.reshape(-1, 2).copy()


def _db(val: float) -> float:
    return round(20.0 * math.log10(max(1e-7, float(val))), 2)


def analyze_music_track(path: Path, sr: int = SR) -> dict:
    """Measure BPM, beat timestamps, energy drops, and 4-band spectral profile of an input audio file."""
    stereo = decode_audio_stereo(path, sr=sr)
    if stereo.shape[0] == 0:
        return {"ok": False, "error": "Empty audio stream", "durationSec": 0.0}

    mono = 0.5 * (stereo[:, 0] + stereo[:, 1])
    dur = round(mono.shape[0] / sr, 3)
    rms = float(np.sqrt(np.mean(mono ** 2)) + 1e-9)
    peak = float(np.max(np.abs(mono)) + 1e-9)

    # STFT onset flux for beat & drop detection
    hop = 512
    n_fft = 2048
    f, t_frames, Zxx = signal.stft(mono, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    mag = np.abs(Zxx)

    # Positive spectral flux across bass + mid-high punch
    diff = np.maximum(0.0, mag[:, 1:] - mag[:, :-1])
    flux = np.mean(diff, axis=0)
    if flux.size > 8:
        flux = np.convolve(flux, np.ones(4) / 4.0, mode="same")
    flux_norm = flux / (np.max(flux) + 1e-8)

    # Estimate BPM via onset autocorrelation in [68 .. 185] BPM
    fps_env = sr / hop
    ac = np.correlate(flux_norm - np.mean(flux_norm), flux_norm - np.mean(flux_norm), mode="full")[flux_norm.size - 1:]
    min_lag = max(1, int(round(fps_env * 60.0 / 185.0)))
    max_lag = min(ac.size - 1, int(round(fps_env * 60.0 / 68.0)))
    if max_lag > min_lag:
        best_lag = min_lag + int(np.argmax(ac[min_lag:max_lag + 1]))
        bpm = round(60.0 * fps_env / best_lag, 1)
    else:
        best_lag = max(1, int(round(fps_env * 0.5)))
        bpm = 120.0

    # Peak-pick beat onsets spaced by ~0.7 * beat_period
    min_dist = max(1, int(round(best_lag * 0.72)))
    peaks, _ = signal.find_peaks(flux_norm, height=0.18, distance=min_dist)
    beats_sec = [round(float(t_frames[p + 1]), 3) for p in peaks if p + 1 < t_frames.size]

    # Major energy drops: compare 1.5s post-window RMS vs 1.5s pre-window RMS
    win = max(1, int(round(1.5 * fps_env)))
    frame_rms = np.sqrt(np.mean(mag ** 2, axis=0) + 1e-12)
    drops = []
    last_drop_t = -99.0
    for idx in range(win, frame_rms.size - win):
        pre = float(np.mean(frame_rms[idx - win:idx])) + 1e-7
        post = float(np.mean(frame_rms[idx:idx + win]))
        ratio = post / pre
        ts = float(t_frames[idx])
        if ratio >= 1.55 and post > np.percentile(frame_rms, 65) and (ts - last_drop_t) >= 4.0:
            drops.append({"timeSec": round(ts, 3), "energyJumpDb": round(20 * math.log10(ratio), 2)})
            last_drop_t = ts

    # 4-band spectral energy share
    total_e = float(np.sum(mag ** 2)) + 1e-9
    bands = {
        "subBass_20_120Hz": (20, 120),
        "lowMid_120_500Hz": (120, 500),
        "presence_500_4kHz": (500, 4000),
        "air_4k_16kHz": (4000, 16000),
    }
    band_pct = {}
    for bname, (f0, f1) in bands.items():
        mask = (f >= f0) & (f < f1)
        band_pct[bname] = round(100.0 * float(np.sum(mag[mask] ** 2)) / total_e, 1)

    return {
        "ok": True,
        "file": str(path),
        "durationSec": dur,
        "rmsDbfs": _db(rms),
        "peakDbfs": _db(peak),
        "crestDb": round(_db(peak) - _db(rms), 2),
        "estimatedBpm": bpm,
        "beatCount": len(beats_sec),
        "beatsSec": beats_sec[:300],
        "majorDrops": drops[:24],
        "spectralEnergyPct": band_pct,
    }


def audit_master_mix(
    mix: np.ndarray,
    sr: int = SR,
    sfx_bus: np.ndarray | None = None,
    music_bus: np.ndarray | None = None,
    allow_silence: bool = False,
) -> dict:
    """Audit master stereo mix array (N, 2) in [-1, 1] for loudness, clipping, dead zones & SFX masking."""
    warnings: list[str] = []
    if mix.size == 0:
        return {"ok": False, "warnings": ["Master audio mix is empty (0 samples)."]}

    if mix.ndim == 1:
        mix = np.stack([mix, mix], axis=1)

    mono = 0.5 * (mix[:, 0].astype(np.float64) + mix[:, 1].astype(np.float64))
    dur = mono.shape[0] / sr
    rms = float(np.sqrt(np.mean(mono ** 2)) + 1e-9)
    peak = float(np.max(np.abs(mix)) + 1e-9)
    rms_db = _db(rms)
    peak_db = _db(peak)
    crest_db = round(peak_db - rms_db, 2)
    clip_frac = float(np.mean(np.abs(mix) >= 0.992))

    if rms_db < -34.0 and not allow_silence:
        warnings.append(f"Mix is too quiet ({rms_db} dBFS RMS < -34 dBFS). Increase foley/music gain.")
    if rms_db > -6.5:
        warnings.append(f"Mix is over-compressed/loud ({rms_db} dBFS RMS > -6.5 dBFS).")
    if clip_frac > 0.001:
        warnings.append(f"Audio clipping detected ({clip_frac * 100:.2f}% samples >= 0.992 FS).")
    if crest_db < 4.5 and rms_db > -26.0:
        warnings.append(f"Low dynamic crest factor ({crest_db} dB) — transients are squashed.")

    # Detect unintended dead-silence gaps > 1.6s in middle of video
    win = max(1, int(0.25 * sr))
    n_wins = mono.shape[0] // win
    silent_run = 0
    max_silent_sec = 0.0
    if n_wins > 4:
        trimmed = mono[: n_wins * win].reshape(n_wins, win)
        w_rms = np.sqrt(np.mean(trimmed ** 2, axis=1) + 1e-12)
        # Ignore first 0.5s fade-in and last 0.75s fade-out
        for wi in range(2, max(2, n_wins - 3)):
            if _db(float(w_rms[wi])) < -48.0:
                silent_run += 1
                max_silent_sec = max(max_silent_sec, silent_run * 0.25)
            else:
                silent_run = 0
    if max_silent_sec > 1.75 and not allow_silence and dur > 3.5:
        warnings.append(f"Detected {max_silent_sec:.2f}s dead-silent audio gap mid-scene.")

    # SFX-vs-Music Audibility / Masking Audit!
    sfx_to_music_peak_db = None
    if sfx_bus is not None and music_bus is not None and sfx_bus.shape[0] == music_bus.shape[0] and sfx_bus.shape[0] > 0:
        sfx_m = 0.5 * (np.abs(sfx_bus[:, 0]) + np.abs(sfx_bus[:, 1]))
        mus_m = 0.5 * (np.abs(music_bus[:, 0]) + np.abs(music_bus[:, 1]))
        # Check windows where SFX is actively firing (top 10% of SFX energy, if SFX exists)
        sfx_p95 = float(np.percentile(sfx_m, 95))
        if sfx_p95 > 0.015:
            active_mask = sfx_m >= max(0.015, sfx_p95 * 0.45)
            sfx_act_rms = float(np.sqrt(np.mean(sfx_m[active_mask] ** 2)) + 1e-8)
            mus_act_rms = float(np.sqrt(np.mean(mus_m[active_mask] ** 2)) + 1e-8)
            sfx_to_music_peak_db = round(20.0 * math.log10(sfx_act_rms / mus_act_rms), 2)
            if sfx_to_music_peak_db < -9.5:
                warnings.append(
                    f"SFX stem is masked by music ({sfx_to_music_peak_db} dB below music during action peaks). "
                    "Enable duckMusicUnderSfx or raise SFX/extraClips volume!"
                )

    return {
        "ok": len(warnings) == 0,
        "durationSec": round(dur, 3),
        "rmsDbfs": rms_db,
        "peakDbfs": peak_db,
        "crestDb": crest_db,
        "clippedSamplePct": round(clip_frac * 100.0, 4),
        "maxMidSceneSilenceSec": round(max_silent_sec, 2),
        "sfxToMusicActiveDb": sfx_to_music_peak_db,
        "warnings": warnings,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Analyze music beats/drops or audit a rendered master audio WAV/MP4.")
    ap.add_argument("input", type=Path, help="Input .mp3/.wav/.mp4 file.")
    ap.add_argument("--mode", choices=["beats", "audit"], default="beats")
    ap.add_argument("--out", type=Path, default=None, help="Optional JSON output path.")
    args = ap.parse_args()

    if args.mode == "beats":
        rep = analyze_music_track(args.input)
    else:
        arr = decode_audio_stereo(args.input)
        rep = audit_master_mix(arr, SR)

    txt = json.dumps(rep, indent=2)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(txt, encoding="utf-8")
        print(f"Saved audio report -> {args.out}")
    else:
        print(txt)
    return 0 if rep.get("ok", True) else 2


if __name__ == "__main__":
    raise SystemExit(main())
