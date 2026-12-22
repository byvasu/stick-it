#!/usr/bin/env python3
"""Master audio mixer for stick-it v2.1.

Combines:
  1. Procedural CC0 foley & ambience (from foley_synth.py)
  2. Optional user-supplied music file (.mp3/.wav/.ogg/.m4a) with fade-in/out, offset & AUTO-DUCKING under dialogue!
  3. Optional user-supplied full voice/narration track (.mp3/.wav/.ogg/.m4a)
  4. Optional per-line `dialogue[].audioFile` clips placed at exact `startSec`
  5. Optional `audio.extraClips[]` custom SFX stems with volume & stereo pan

Decodes any audio format cleanly using bundled `imageio-ffmpeg` (no extra deps needed!).
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
from scipy.io import wavfile

import foley_synth

SR = foley_synth.SR


def _find_ffmpeg() -> str:
    import shutil
    ff = shutil.which("ffmpeg")
    if ff:
        return ff
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def load_audio_stereo(path: Path, start_offset_sec: float = 0.0) -> np.ndarray:
    """Decode any audio file via FFmpeg to float32 stereo numpy array (N, 2) at 44.1kHz."""
    ff = _find_ffmpeg()
    cmd = [ff, "-v", "error"]
    if start_offset_sec > 0:
        cmd += ["-ss", str(start_offset_sec)]
    cmd += ["-i", str(path), "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(SR), "pipe:1"]
    proc = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    arr = np.frombuffer(proc.stdout, dtype=np.float32)
    if arr.size == 0:
        return np.zeros((0, 2), dtype=np.float32)
    return arr.reshape(-1, 2).copy()


def _resolve_path(raw: str | None, base_dir: Path) -> Path | None:
    if not raw:
        return None
    p = Path(raw)
    if p.is_absolute() and p.exists():
        return p
    cand = (base_dir / p).resolve()
    if cand.exists():
        return cand
    return None


def _place_clip(mix: np.ndarray, clip: np.ndarray, start_sec: float, gain: float = 1.0, pan: float = 0.0) -> None:
    if clip.size == 0:
        return
    n = mix.shape[0]
    start = int(round(start_sec * SR))
    if start >= n:
        return
    if start < 0:
        clip = clip[-start:]
        start = 0
    end = min(n, start + clip.shape[0])
    seg = clip[: end - start]
    gl = gain * np.sqrt(max(0.0, 1.0 - max(0.0, pan)))
    gr = gain * np.sqrt(max(0.0, 1.0 + min(0.0, pan)))
    mix[start:end, 0] += seg[:, 0] * gl
    mix[start:end, 1] += seg[:, 1] * gr


def _build_duck_envelope(n: int, windows: list[tuple[float, float]], duck_factor: float = 0.28, ramp_sec: float = 0.14) -> np.ndarray:
    env = np.ones(n, dtype=np.float32)
    if not windows:
        return env
    ramp = max(1, int(ramp_sec * SR))
    for t0, t1 in windows:
        i0 = max(0, int(round(t0 * SR)))
        i1 = min(n, int(round(t1 * SR)))
        if i1 <= i0:
            continue
        env[i0:i1] = np.minimum(env[i0:i1], duck_factor)
        # Smooth ramp down before speech
        r0 = max(0, i0 - ramp)
        if i0 > r0:
            env[r0:i0] = np.minimum(env[r0:i0], np.linspace(1.0, duck_factor, i0 - r0, dtype=np.float32))
        # Smooth ramp up after speech
        r1 = min(n, i1 + ramp)
        if r1 > i1:
            env[i1:r1] = np.minimum(env[i1:r1], np.linspace(duck_factor, 1.0, r1 - i1, dtype=np.float32))
    return env


def build_master_mix(
    scene: dict,
    events: list[dict],
    duration_sec: float,
    out_wav: Path,
    scene_dir: Path,
    seed: int = 42,
) -> Path:
    audio_cfg = scene.get("audio") or {}
    dialogue = scene.get("dialogue") or []
    n = max(1, int(round(duration_sec * SR)))
    mix = np.zeros((n, 2), dtype=np.float32)

    # 1. Procedural foley & ambience base stem
    tmp_foley = out_wav.parent / "_foley_stem.wav"
    foley_synth.render_mix(
        events=events,
        duration_sec=duration_sec,
        out_wav=tmp_foley,
        ambience=audio_cfg.get("ambience"),
        seed=seed,
        patches=audio_cfg.get("patches"),
    )
    sr_f, foley_pcm = wavfile.read(str(tmp_foley))
    foley_arr = (foley_pcm.astype(np.float32) / 32767.0)
    if foley_arr.ndim == 1:
        foley_arr = np.stack([foley_arr, foley_arr], axis=1)
    mix[: min(n, foley_arr.shape[0])] += foley_arr[:n]
    tmp_foley.unlink(missing_ok=True)

    # Build auto-duck windows from dialogue[] + voiceFile presence
    duck_windows: list[tuple[float, float]] = []
    if audio_cfg.get("duckMusicUnderDialogue", True):
        for d in dialogue:
            duck_windows.append((float(d.get("startSec", 0)), float(d.get("endSec", 0))))
        if audio_cfg.get("voiceFile"):
            duck_windows.append((float(audio_cfg.get("voiceStartOffsetSec", 0)), duration_sec))

    # 2. Optional user-supplied music file (with loop, fade-in/out & auto-ducking!)
    music_path = _resolve_path(audio_cfg.get("musicFile"), scene_dir)
    if music_path:
        mus = load_audio_stereo(music_path, float(audio_cfg.get("musicStartOffsetSec", 0)))
        if mus.shape[0] > 0:
            # Tile gently if shorter than video duration
            if mus.shape[0] < n:
                reps = (n // mus.shape[0]) + 1
                mus = np.tile(mus, (reps, 1))
            mus = mus[:n] * float(audio_cfg.get("musicVolume", 0.30))
            fi = min(n // 4, int(float(audio_cfg.get("musicFadeInSec", 0.4)) * SR))
            fo = min(n // 4, int(float(audio_cfg.get("musicFadeOutSec", 1.0)) * SR))
            if fi > 0:
                mus[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
            if fo > 0:
                mus[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
            duck_env = _build_duck_envelope(n, duck_windows, float(audio_cfg.get("duckFactor", 0.28)))
            mix += mus * duck_env[:, None]

    # 3. Optional full user voice/narration track
    voice_path = _resolve_path(audio_cfg.get("voiceFile"), scene_dir)
    if voice_path:
        vo = load_audio_stereo(voice_path)
        _place_clip(mix, vo, float(audio_cfg.get("voiceStartOffsetSec", 0.0)), float(audio_cfg.get("voiceVolume", 1.0)))

    # 4. Optional per-line dialogue voice clips
    for d in dialogue:
        lp = _resolve_path(d.get("audioFile"), scene_dir)
        if lp:
            clip = load_audio_stereo(lp)
            _place_clip(mix, clip, float(d.get("startSec", 0.0)), float(d.get("volume", 1.0)))

    # 5. Optional extra user SFX clips
    for extra in audio_cfg.get("extraClips") or []:
        ep = _resolve_path(extra.get("path"), scene_dir)
        if ep:
            clip = load_audio_stereo(ep)
            _place_clip(mix, clip, float(extra.get("startSec", 0.0)), float(extra.get("volume", 0.8)), float(extra.get("pan", 0.0)))

    # Soft tanh limiter so combined user audio + foley never clips
    mix = np.tanh(mix * 1.05) * 0.90
    pcm = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(str(out_wav), SR, pcm)
    return out_wav
