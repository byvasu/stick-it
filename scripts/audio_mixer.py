#!/usr/bin/env python3
"""Master audio mixer for stick-it v4.0.

Combines:
  1. Procedural CC0 foley & ambience (from foley_synth.py)
  2. Optional user-supplied music file (.mp3/.wav/.ogg/.m4a) with fade-in/out, offset,
     AUTO-DUCKING under dialogue, AND DYNAMIC SIDECHAIN DUCKING under high-energy SFX peaks
     (explosions, engine revs, crashes, sirens — so music NEVER drowns out action foley!)
  3. Optional user-supplied full voice/narration track (.mp3/.wav/.ogg/.m4a)
  4. Optional per-line `dialogue[].audioFile` clips placed at exact `startSec`
  5. Optional `audio.extraClips[]` custom SFX stems with volume & stereo pan
  6. Post-mix loudness, clipping, silence & SFX-audibility QA via `audio_analyzer.py`!
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
from scipy.io import wavfile

import audio_analyzer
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
        r0 = max(0, i0 - ramp)
        if i0 > r0:
            env[r0:i0] = np.minimum(env[r0:i0], np.linspace(1.0, duck_factor, i0 - r0, dtype=np.float32))
        r1 = min(n, i1 + ramp)
        if r1 > i1:
            env[i1:r1] = np.minimum(env[i1:r1], np.linspace(duck_factor, 1.0, r1 - i1, dtype=np.float32))
    return env


def _build_sfx_sidechain_envelope(
    sfx_bus: np.ndarray,
    threshold: float = 0.14,
    min_duck: float = 0.38,
    attack_ms: float = 12.0,
    release_ms: float = 280.0,
) -> np.ndarray:
    """Fast-attack, smooth-release sidechain ducker driven by real SFX transient energy!
    Whenever explosions, crashes, engine revs, or sirens spike on `sfx_bus`, music dips cleanly
    so every action sound cuts through with theatrical clarity.
    """
    n = sfx_bus.shape[0]
    if n == 0:
        return np.ones(0, dtype=np.float32)

    # Block-level envelope follower at 200 Hz (5 ms blocks) for ultra-fast vectorized computation
    blk = max(1, int(0.005 * SR))
    n_blks = (n + blk - 1) // blk
    padded = np.zeros(n_blks * blk, dtype=np.float32)
    mono_abs = 0.5 * (np.abs(sfx_bus[:, 0]) + np.abs(sfx_bus[:, 1]))
    padded[:n] = mono_abs
    blk_rms = np.sqrt(np.mean(padded.reshape(n_blks, blk) ** 2, axis=1))

    att_c = float(np.exp(-1.0 / max(1.0, (attack_ms / 5.0))))
    rel_c = float(np.exp(-1.0 / max(1.0, (release_ms / 5.0))))
    env_blk = np.zeros(n_blks, dtype=np.float32)
    cur = 0.0
    for i in range(n_blks):
        x = float(blk_rms[i])
        if x > cur:
            cur = att_c * cur + (1.0 - att_c) * x
        else:
            cur = rel_c * cur + (1.0 - rel_c) * x
        env_blk[i] = cur

    over = np.maximum(0.0, env_blk - threshold) / max(0.05, 0.55 - threshold)
    gain_blk = np.clip(1.0 - over * (1.0 - min_duck), min_duck, 1.0)

    # Upsample smoothly back to sample rate
    centers = np.minimum(n - 1, np.arange(n_blks) * blk + blk // 2)
    return np.interp(np.arange(n), centers, gain_blk).astype(np.float32)


def _apply_clean_peak_limiter(mix: np.ndarray, ceiling_linear: float = 0.89) -> np.ndarray:
    """Transparent soft-knee lookahead peak limiter preventing harsh clipping & preserving punch."""
    n = mix.shape[0]
    if n == 0:
        return mix
    peak_env = np.max(np.abs(mix), axis=1)
    max_pk = float(np.max(peak_env))
    if max_pk <= ceiling_linear:
        return mix

    # Compute block max over 10ms lookahead windows and smooth gain reduction
    blk = max(1, int(0.010 * SR))
    n_blks = (n + blk - 1) // blk
    pad = np.zeros(n_blks * blk, dtype=np.float32)
    pad[:n] = peak_env
    b_max = np.max(pad.reshape(n_blks, blk), axis=1)
    req_gain = np.where(b_max > ceiling_linear, ceiling_linear / np.maximum(1e-6, b_max), 1.0)

    # Smooth release over ~120ms so limiter never pumps or distorts bass
    rel_c = float(np.exp(-1.0 / 12.0))
    g_smooth = np.ones(n_blks, dtype=np.float32)
    cur_g = 1.0
    for i in range(n_blks):
        rg = float(req_gain[i])
        if rg < cur_g:
            cur_g = rg
        else:
            cur_g = rel_c * cur_g + (1.0 - rel_c) * rg
        g_smooth[i] = cur_g

    centers = np.minimum(n - 1, np.arange(n_blks) * blk + blk // 2)
    g_full = np.interp(np.arange(n), centers, g_smooth).astype(np.float32)
    out = mix * g_full[:, None]
    return np.clip(out, -ceiling_linear, ceiling_linear)


def build_master_mix(
    scene: dict,
    events: list[dict],
    duration_sec: float,
    out_wav: Path,
    scene_dir: Path,
    seed: int = 42,
    return_report: bool = False,
) -> Path | tuple[Path, dict]:
    audio_cfg = scene.get("audio") or {}
    dialogue = scene.get("dialogue") or []
    n = max(1, int(round(duration_sec * SR)))
    sfx_bus = np.zeros((n, 2), dtype=np.float32)
    voice_bus = np.zeros((n, 2), dtype=np.float32)
    music_bus = np.zeros((n, 2), dtype=np.float32)

    # 1. Procedural foley & ambience base stem -> sfx_bus
    tmp_foley = out_wav.parent / "_foley_stem.wav"
    tmp_foley.parent.mkdir(parents=True, exist_ok=True)
    foley_synth.render_mix(
        events=events,
        duration_sec=duration_sec,
        out_wav=tmp_foley,
        ambience=audio_cfg.get("ambience"),
        seed=seed,
        patches=audio_cfg.get("patches"),
    )
    _, foley_pcm = wavfile.read(str(tmp_foley))
    foley_arr = foley_pcm.astype(np.float32) / 32767.0
    if foley_arr.ndim == 1:
        foley_arr = np.stack([foley_arr, foley_arr], axis=1)
    sfx_bus[: min(n, foley_arr.shape[0])] += foley_arr[:n]
    tmp_foley.unlink(missing_ok=True)

    # 2. Optional extra user SFX clips -> sfx_bus (evaluated BEFORE music so SFX sidechain ducks music!)
    for extra in audio_cfg.get("extraClips") or []:
        ep = _resolve_path(extra.get("path"), scene_dir)
        if ep:
            clip = load_audio_stereo(ep)
            _place_clip(sfx_bus, clip, float(extra.get("startSec", 0.0)), float(extra.get("volume", 0.8)), float(extra.get("pan", 0.0)))

    # 3. Optional voice/narration + per-line dialogue voice clips -> voice_bus
    voice_path = _resolve_path(audio_cfg.get("voiceFile"), scene_dir)
    if voice_path:
        vo = load_audio_stereo(voice_path)
        _place_clip(voice_bus, vo, float(audio_cfg.get("voiceStartOffsetSec", 0.0)), float(audio_cfg.get("voiceVolume", 1.0)))

    for d in dialogue:
        lp = _resolve_path(d.get("audioFile"), scene_dir)
        if lp:
            clip = load_audio_stereo(lp)
            _place_clip(voice_bus, clip, float(d.get("startSec", 0.0)), float(d.get("volume", 1.0)))

    # 4. Optional user-supplied music file (with loop, fade-in/out, dialogue ducking AND SFX sidechain ducking!)
    duck_windows: list[tuple[float, float]] = []
    if audio_cfg.get("duckMusicUnderDialogue", True):
        for d in dialogue:
            duck_windows.append((float(d.get("startSec", 0)), float(d.get("endSec", 0))))
        if audio_cfg.get("voiceFile"):
            duck_windows.append((float(audio_cfg.get("voiceStartOffsetSec", 0)), duration_sec))

    music_path = _resolve_path(audio_cfg.get("musicFile"), scene_dir)
    if music_path:
        mus = load_audio_stereo(music_path, float(audio_cfg.get("musicStartOffsetSec", 0)))
        if mus.shape[0] > 0:
            if mus.shape[0] < n:
                reps = (n // mus.shape[0]) + 1
                mus = np.tile(mus, (reps, 1))
            mus = mus[:n] * float(audio_cfg.get("musicVolume", 0.55))
            fi = min(n // 4, int(float(audio_cfg.get("musicFadeInSec", 0.4)) * SR))
            fo = min(n // 4, int(float(audio_cfg.get("musicFadeOutSec", 1.0)) * SR))
            if fi > 0:
                mus[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
            if fo > 0:
                mus[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]

            dlg_env = _build_duck_envelope(n, duck_windows, float(audio_cfg.get("duckFactor", 0.28)))
            if audio_cfg.get("duckMusicUnderSfx", True):
                sfx_env = _build_sfx_sidechain_envelope(
                    sfx_bus,
                    threshold=float(audio_cfg.get("sfxDuckThreshold", 0.13)),
                    min_duck=float(audio_cfg.get("sfxDuckFactor", 0.40)),
                )
                combined_duck = np.minimum(dlg_env, sfx_env)
            else:
                combined_duck = dlg_env
            music_bus += mus * combined_duck[:, None]

    # Sum buses & apply clean lookahead mastering limiter (-1.0 dBFS ceiling)
    mix = _apply_clean_peak_limiter(sfx_bus + voice_bus + music_bus, ceiling_linear=0.891)
    pcm = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(str(out_wav), SR, pcm)

    report = audio_analyzer.audit_master_mix(
        mix,
        sr=SR,
        sfx_bus=sfx_bus,
        music_bus=music_bus,
        allow_silence=not bool(audio_cfg.get("enabled", True)),
    )
    if return_report:
        return out_wav, report
    return out_wav
