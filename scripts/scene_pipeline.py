#!/usr/bin/env python3
"""stick-it v4.0 — Agile Scene-by-Scene Builder, Visual/Audio Critic & Dedicated Merger CLI.

Why Scene-by-Scene Agile Production?
  Instead of cramming a multi-location movie into one giant barren 3km coordinate strip and hoping
  it looks okay at the end, `scene_pipeline.py` enforces an industry-standard agile loop:

  1. `init` / `analyze-audio`: Set up `project.json` + extract exact BPM, beats & drops (`beat_map.json`).
  2. `build-scene`: Author & render ONE self-contained local scene (`scenes/scene_01.json` centered near
     `(0,0,0)` for crisp 2048px shadows, dense street corridors, SSAO & rich hero props!).
     Automatically runs:
       - 7-Gate 3D Physics/Collision/IK/Occlusion QA
       - `visual_critic.py` (catches barren voids, giant bare boxes, black frames, flat lighting)
       - `audio_analyzer.py` (catches clipping, silence gaps, or music drowning out SFX)
     Saves `renders/<scene_id>/scene.mp4`, `contact_sheet.png`, `hero_01..04.jpg`, and `scene_critique.json`!
     If any visual or audio gap is detected (or you spot a flaw inspecting `contact_sheet.png`), fix THAT
     scene in seconds and re-run `build-scene` until `approved: true`!
  3. `status`: Check which scenes are `APPROVED` vs `NEEDS_FIX`.
  4. `merge`: Dedicated Separate Merge Stage! Verifies every scene in `project.json` is `APPROVED`,
     stitches all approved scene streams, synthesizes & sidechain-ducks the continuous master soundtrack
     + combined `.srt` subtitles, and outputs `final/video.mp4`, `final/poster.jpg`, `final/qa_contact_sheet.png`,
     and `final/production_report.json`!
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

import audio_analyzer  # noqa: E402
import audio_mixer  # noqa: E402
import transcript_parser  # noqa: E402
import visual_critic  # noqa: E402
from render import build_contact_sheet, find_ffmpeg  # noqa: E402


def _load_manifest(project_dir: Path) -> dict:
    mp = project_dir / "project.json"
    if not mp.exists():
        raise FileNotFoundError(f"Missing project manifest: {mp}. Run `scene_pipeline.py init` first.")
    return json.loads(mp.read_text(encoding="utf-8"))


def _save_manifest(project_dir: Path, data: dict) -> None:
    (project_dir / "project.json").write_text(json.dumps(data, indent=2), encoding="utf-8")


def cmd_init(args: argparse.Namespace) -> int:
    pdir = args.project_dir.resolve()
    (pdir / "scenes").mkdir(parents=True, exist_ok=True)
    (pdir / "renders").mkdir(parents=True, exist_ok=True)
    (pdir / "final").mkdir(parents=True, exist_ok=True)

    beat_map_rel = None
    if args.music:
        mpath = args.music.resolve()
        print(f"Analyzing input music track: {mpath} ...")
        bmap = audio_analyzer.analyze_music_track(mpath)
        bm_out = pdir / "beat_map.json"
        bm_out.write_text(json.dumps(bmap, indent=2), encoding="utf-8")
        beat_map_rel = "beat_map.json"
        print(f"  BPM={bmap.get('estimatedBpm')} | beats={bmap.get('beatCount')} | drops={len(bmap.get('majorDrops', []))} -> {bm_out}")

    manifest = {
        "schemaVersion": "4.0.0",
        "title": args.title,
        "width": args.width,
        "height": args.height,
        "fps": args.fps,
        "musicFile": str(args.music.resolve()) if args.music else None,
        "musicVolume": args.music_volume,
        "beatMap": beat_map_rel,
        "scenes": [],
    }
    _save_manifest(pdir, manifest)
    print(f"Initialized agile stick-it v4.0 project at: {pdir}")
    return 0


def cmd_build_scene(args: argparse.Namespace) -> int:
    pdir = args.project_dir.resolve()
    manifest = _load_manifest(pdir)

    scene_json = Path(args.scene_file).resolve() if Path(args.scene_file).exists() else (pdir / "scenes" / args.scene_file).resolve()
    if not scene_json.exists():
        raise FileNotFoundError(f"Scene JSON not found: {scene_json}")

    sdata = json.loads(scene_json.read_text(encoding="utf-8"))
    scene_id = args.id or scene_json.stem

    # Enforce project-wide width/height/fps consistency so final merge is 100% seamless!
    sdata.setdefault("meta", {})
    sdata["meta"]["width"] = manifest["width"]
    sdata["meta"]["height"] = manifest["height"]
    sdata["meta"]["fps"] = manifest["fps"]

    # Calculate scene's timeline start offset from prior scenes in manifest if global music is active
    timeline_offset = 0.0
    for entry in manifest["scenes"]:
        if entry["id"] == scene_id:
            break
        timeline_offset += float(entry.get("durationSec", 0.0))

    audio_enabled = sdata.get("audio", {}).get("enabled", True)
    if audio_enabled and manifest.get("musicFile") and not sdata.get("audio", {}).get("musicFile"):
        sdata.setdefault("audio", {})
        sdata["audio"]["enabled"] = True
        sdata["audio"]["musicFile"] = manifest["musicFile"]
        sdata["audio"]["musicStartOffsetSec"] = round(timeline_offset, 4)
        sdata["audio"]["musicVolume"] = manifest.get("musicVolume", 0.52)
        sdata["audio"]["duckMusicUnderSfx"] = True

    scene_json.write_text(json.dumps(sdata, indent=2), encoding="utf-8")

    out_dir = pdir / "renders" / scene_id
    out_dir.mkdir(parents=True, exist_ok=True)

    is_3d = sdata.get("mode") == "3d"
    render_script = SCRIPTS_DIR / ("render_3d.py" if is_3d else "render.py")
    cmd = [sys.executable, str(render_script)]
    if not is_3d:
        cmd.append("render")
    cmd.extend([
        str(scene_json),
        "--out", str(out_dir),
        "--format", "mp4",
        "--keep-frames",
        "--no-bake-poster",
    ])
    if args.strict_qa and is_3d:
        cmd.append("--strict-qa")

    print(f"\n[Agile Scene Build] Rendering '{scene_id}' (timeline offset {timeline_offset:.2f}s)...")
    proc = subprocess.run(cmd)

    frames_dir = out_dir / "frames"
    frames = sorted(list(frames_dir.glob("frame_*.jpg")) + list(frames_dir.glob("frame_*.png")))

    # Export 4 full-resolution hero inspection stills (10%, 38%, 66%, 90%) so agent visually inspects full detail!
    hero_files = []
    if frames:
        for hi, frac in enumerate((0.10, 0.38, 0.66, 0.90), start=1):
            pick = frames[min(len(frames) - 1, int(round(frac * (len(frames) - 1))))]
            dst = out_dir / f"hero_{hi:02d}{pick.suffix}"
            shutil.copy(pick, dst)
            hero_files.append(str(dst))

    # Run Automated Visual-Gap Critic + Audio Mix QA Auditor!
    qa_path = out_dir / ("qa_report_3d.json" if is_3d else "qa_report.json")
    qa_report = json.loads(qa_path.read_text(encoding="utf-8")) if qa_path.exists() else {}
    vis_rep = qa_report.get("visualCritic") or visual_critic.critique_scene_bundle(scene_json, frames_dir)
    aud_rep = qa_report.get("audioAudit") if audio_enabled else None
    if aud_rep is None:
        aud_wav = out_dir / "audio.wav"
        if audio_enabled and aud_wav.exists() and proc.returncode == 0:
            aud_rep = audio_analyzer.audit_master_mix(audio_analyzer.decode_audio_stereo(aud_wav))
        else:
            aud_rep = {"ok": True, "warnings": []}

    continuity = qa_report.get("continuityAudit") if is_3d else qa_report.get("engineQA", {}).get("footSlide2D")
    phys_ok = bool(qa_report and (continuity or {}).get("ok", True))
    approved = bool(proc.returncode == 0 and qa_report.get("passed") and phys_ok and vis_rep["ok"] and aud_rep["ok"])

    # Clean up raw intermediate frame JPEGs once contact_sheet + hero_01..04 + critique are saved (unless --keep-frames)
    if not args.keep_frames and frames_dir.exists():
        shutil.rmtree(frames_dir, ignore_errors=True)

    critique = {
        "sceneId": scene_id,
        "sceneJson": str(scene_json.relative_to(pdir).as_posix()) if scene_json.is_relative_to(pdir) else str(scene_json),
        "durationSec": float(sdata["meta"]["durationSec"]),
        "timelineStartSec": round(timeline_offset, 3),
        "approved": approved,
        "physicsAndContinuityOk": phys_ok,
        "visualCritic": vis_rep,
        "audioAudit": aud_rep,
        "deliverables": {
            "video": str((out_dir / "video.mp4").as_posix()),
            "contactSheet": str((out_dir / "qa_contact_sheet.png").as_posix()),
            "poster": str((out_dir / "poster.jpg").as_posix()),
            "heroFrames": hero_files,
        },
    }
    crit_path = out_dir / "scene_critique.json"
    crit_path.write_text(json.dumps(critique, indent=2), encoding="utf-8")

    # Update manifest entry in-place (preserving scene order)
    rel_json = str(scene_json.relative_to(pdir).as_posix()) if scene_json.is_relative_to(pdir) else str(scene_json)
    entry_obj = {
        "id": scene_id,
        "sceneFile": rel_json,
        "durationSec": float(sdata["meta"]["durationSec"]),
        "approved": approved,
        "gapCount": len(vis_rep["gapFindings"]) + len(aud_rep.get("warnings", [])),
    }
    replaced = False
    for idx, ex in enumerate(manifest["scenes"]):
        if ex["id"] == scene_id:
            manifest["scenes"][idx] = entry_obj
            replaced = True
            break
    if not replaced:
        manifest["scenes"].append(entry_obj)
    _save_manifest(pdir, manifest)

    status_str = "APPROVED" if approved else "NEEDS_FIX (Inspect visual/audio gaps below!)"
    print(f"Scene '{scene_id}' -> {status_str}")
    for g in vis_rep["gapFindings"]:
        print(f"  [VISUAL GAP] {g}")
    for fx in vis_rep["prescribedFixes"]:
        print(f"  [FIX]        {fx}")
    for aw in aud_rep.get("warnings", []):
        print(f"  [AUDIO GAP]  {aw}")

    return 0 if (approved or not args.strict_qa) else 2


def cmd_status(args: argparse.Namespace) -> int:
    pdir = args.project_dir.resolve()
    manifest = _load_manifest(pdir)
    print(f"Project: {manifest['title']} ({manifest['width']}x{manifest['height']} @ {manifest['fps']}fps)")
    t_acc = 0.0
    for idx, sc in enumerate(manifest.get("scenes", []), start=1):
        st = "APPROVED" if sc.get("approved") else f"NEEDS_FIX ({sc.get('gapCount', '?')} gap(s))"
        dur = float(sc.get("durationSec", 0))
        print(f"  {idx:02d}. {sc['id']:<28} [{t_acc:6.2f}s .. {t_acc + dur:6.2f}s]  {st}")
        t_acc += dur
    print(f"Total timeline: {t_acc:.2f}s across {len(manifest.get('scenes', []))} scene(s).")
    return 0


def cmd_merge(args: argparse.Namespace) -> int:
    """Dedicated Separate Merge Step: verifies all scenes are approved, concatenates video streams,
    masters continuous sidechain-ducked soundtrack & merged SRT subtitles, and audits final output!
    """
    pdir = args.project_dir.resolve()
    manifest = _load_manifest(pdir)
    scenes = manifest.get("scenes") or []
    if not scenes:
        raise RuntimeError("No scenes registered in project.json to merge!")

    unapproved = [s["id"] for s in scenes if not s.get("approved")]
    if unapproved and not args.allow_unapproved:
        raise RuntimeError(
            f"Refusing to merge unapproved scenes with unresolved visual/physics/audio gaps: {unapproved}. "
            "Fix and re-run `build-scene` on those scenes first (or pass --allow-unapproved)."
        )

    final_dir = (args.out.resolve() if args.out else (pdir / "final")).resolve()
    final_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg_exe = find_ffmpeg()

    # Collect per-scene MP4s, posters, hero frames, audio events, extraClips & offset dialogue!
    concat_lines = []
    hero_gallery: list[Path] = []
    combined_events: list[dict] = []
    combined_dialogue: list[dict] = []
    combined_extra_clips: list[dict] = []
    combined_patches: dict = {}
    t_offset = 0.0
    any_audio_enabled = False

    for sc in scenes:
        sid = sc["id"]
        sc_render_dir = pdir / "renders" / sid
        sc_mp4 = sc_render_dir / "video.mp4"
        if not sc_mp4.exists():
            raise FileNotFoundError(f"Missing rendered MP4 for scene '{sid}': {sc_mp4}")
        concat_lines.append(f"file '{sc_mp4.as_posix()}'")

        for hf in sorted(sc_render_dir.glob("hero_*.*"))[:2]:
            hero_gallery.append(hf)
        if not hero_gallery and (sc_render_dir / "poster.jpg").exists():
            hero_gallery.append(sc_render_dir / "poster.jpg")

        sc_json_path = Path(sc["sceneFile"])
        if not sc_json_path.is_absolute():
            sc_json_path = (pdir / sc_json_path).resolve()
        sdata = json.loads(sc_json_path.read_text(encoding="utf-8"))
        s_dir = sc_json_path.parent
        dur = float(sdata["meta"]["durationSec"])
        aud_cfg = sdata.get("audio") or {}
        audio_enabled = aud_cfg.get("enabled", True)
        any_audio_enabled |= bool(audio_enabled)

        # Shift syncMarkers, dialogue & extraClips onto global merged timeline!
        for mk in sdata.get("syncMarkers") or []:
            if audio_enabled and mk.get("sfx"):
                combined_events.append({
                    "time": round(t_offset + float(mk["time"]), 4),
                    "type": mk["sfx"],
                    "intensity": mk.get("sfxGain", 0.85),
                })
        for dlg in sdata.get("dialogue") or []:
            d_copy = dict(dlg)
            d_copy["startSec"] = round(t_offset + float(dlg.get("startSec", 0)), 3)
            d_copy["endSec"] = round(t_offset + float(dlg.get("endSec", dur)), 3)
            if not audio_enabled:
                d_copy.pop("audioFile", None)
            elif d_copy.get("audioFile"):
                ap = Path(d_copy["audioFile"])
                if not ap.is_absolute():
                    d_copy["audioFile"] = str((s_dir / ap).resolve())
            combined_dialogue.append(d_copy)
        if audio_enabled:
            combined_patches.update(aud_cfg.get("patches") or {})
        extra_clips = (aud_cfg.get("extraClips") or []) if audio_enabled else []
        for ec in extra_clips:
            ec_copy = dict(ec)
            ep = Path(ec["path"])
            if not ep.is_absolute():
                ec_copy["path"] = str((s_dir / ep).resolve())
            ec_copy["startSec"] = round(t_offset + float(ec.get("startSec", 0.0)), 4)
            combined_extra_clips.append(ec_copy)

        t_offset += dur

    total_dur = round(t_offset, 4)

    # 1. Build continuous master audio mix across full timeline (seamless music + sidechain SFX/dialogue ducking!)
    master_wav = final_dir / "audio.wav"
    merged_scene_audio_spec = {
        "dialogue": combined_dialogue,
        "audio": {
            "enabled": True,
            "musicFile": manifest.get("musicFile"),
            "musicVolume": manifest.get("musicVolume", 0.52),
            "musicFadeInSec": 0.4,
            "musicFadeOutSec": 1.2,
            "duckMusicUnderDialogue": True,
            "duckMusicUnderSfx": True,
            "patches": combined_patches,
            "extraClips": combined_extra_clips,
        },
    }
    master_audio_report = {"ok": True, "skipped": True, "warnings": []}
    if any_audio_enabled:
        _, master_audio_report = audio_mixer.build_master_mix(
            scene=merged_scene_audio_spec,
            events=combined_events,
            duration_sec=total_dur,
            out_wav=master_wav,
            scene_dir=pdir,
            return_report=True,
        )

    if combined_dialogue:
        transcript_parser.write_srt(combined_dialogue, final_dir / "subtitles.srt")

    # 2. Concatenate approved scene video streams & mux continuous master audio!
    concat_list_path = final_dir / "_scenes_concat.txt"
    concat_list_path.write_text("\n".join(concat_lines) + "\n", encoding="utf-8")

    silent_concat = final_dir / "_concat_vid.mp4"
    subprocess.run(
        [ffmpeg_exe, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list_path), "-an", "-c:v", "copy", str(silent_concat)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
    )

    # Hero poster from chosen scene or middle hero still
    poster_jpg = final_dir / "poster.jpg"
    pick_poster = hero_gallery[min(len(hero_gallery) - 1, len(hero_gallery) // 2)] if hero_gallery else None
    if pick_poster and pick_poster.exists():
        Image.open(pick_poster).convert("RGB").save(poster_jpg, quality=95)

    final_mp4 = final_dir / "video.mp4"
    if any_audio_enabled:
        # Re-mux continuous stereo audio without re-encoding the video.
        subprocess.run(
            [
                ffmpeg_exe, "-y",
                "-i", str(silent_concat),
                "-i", str(master_wav),
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-shortest", "-movflags", "+faststart",
                str(final_mp4),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        )
    else:
        silent_concat.replace(final_mp4)
        master_wav.unlink(missing_ok=True)

    silent_concat.unlink(missing_ok=True)
    concat_list_path.unlink(missing_ok=True)

    # 3. Build Master Multi-Scene Contact Sheet & Production Report!
    if hero_gallery:
        build_contact_sheet(hero_gallery, final_dir / "qa_contact_sheet.png", cols=min(4, len(hero_gallery)), tile_w=420)

    prod_report = {
        "schemaVersion": "4.0.0",
        "title": manifest["title"],
        "sceneCount": len(scenes),
        "totalDurationSec": total_dur,
        "allScenesApproved": len(unapproved) == 0,
        "masterAudioAudit": master_audio_report,
        "scenes": scenes,
        "finalVideo": str(final_mp4.as_posix()),
        "poster": str(poster_jpg.as_posix()),
        "contactSheet": str((final_dir / "qa_contact_sheet.png").as_posix()),
    }
    (final_dir / "production_report.json").write_text(json.dumps(prod_report, indent=2), encoding="utf-8")
    print(f"\n[Merged Master Ready] {final_mp4} ({final_mp4.stat().st_size / 1024:.1f} KB, {total_dur:.2f}s across {len(scenes)} approved scenes)")
    if any_audio_enabled:
        print(f"  Audio QA -> ok={master_audio_report['ok']} | RMS={master_audio_report['rmsDbfs']} dBFS | Peak={master_audio_report['peakDbfs']} dBFS | SFX/Music={master_audio_report['sfxToMusicActiveDb']} dB")
        for warning in master_audio_report.get("warnings", []):
            print(f"  [AUDIO GAP]  {warning}")
    return 0 if master_audio_report["ok"] else 2


def main() -> int:
    ap = argparse.ArgumentParser(description="stick-it v4.0 Agile Scene-by-Scene Builder, Visual Critic & Separate Merger.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init", help="Initialize a multi-scene agile stick-it project.")
    p_init.add_argument("project_dir", type=Path)
    p_init.add_argument("--title", default="Stick-It Production")
    p_init.add_argument("--width", type=int, default=1280)
    p_init.add_argument("--height", type=int, default=720)
    p_init.add_argument("--fps", type=int, default=24)
    p_init.add_argument("--music", type=Path, default=None, help="Optional soundtrack MP3/WAV to beat-map automatically.")
    p_init.add_argument("--music-volume", type=float, default=0.52)

    p_aud = sub.add_parser("analyze-audio", help="Extract BPM, beat grid, energy drops & spectral profile from audio.")
    p_aud.add_argument("audio_file", type=Path)
    p_aud.add_argument("--out", type=Path, required=True)

    p_bld = sub.add_parser("build-scene", help="Render ONE scene + run 7-gate physics QA, visual-gap critic & audio QA.")
    p_bld.add_argument("project_dir", type=Path)
    p_bld.add_argument("--scene-file", required=True, help="Scene JSON filename inside scenes/ or path.")
    p_bld.add_argument("--id", default=None, help="Optional scene slug ID.")
    p_bld.add_argument("--strict-qa", action="store_true", help="Exit non-zero if physics, visual critic, or audio QA finds gaps.")
    p_bld.add_argument("--keep-frames", action="store_true")

    p_st = sub.add_parser("status", help="Show approval & visual-gap status across all scenes.")
    p_st.add_argument("project_dir", type=Path)

    p_mrg = sub.add_parser("merge", help="Separate Merge Step: stitch approved scenes + master continuous sidechain-ducked audio.")
    p_mrg.add_argument("project_dir", type=Path)
    p_mrg.add_argument("--out", type=Path, default=None)
    p_mrg.add_argument("--allow-unapproved", action="store_true")

    args = ap.parse_args()
    if args.cmd == "init":
        return cmd_init(args)
    if args.cmd == "analyze-audio":
        rep = audio_analyzer.analyze_music_track(args.audio_file.resolve())
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(rep, indent=2), encoding="utf-8")
        print(f"Saved beat & spectral map -> {args.out}")
        return 0
    if args.cmd == "build-scene":
        return cmd_build_scene(args)
    if args.cmd == "status":
        return cmd_status(args)
    if args.cmd == "merge":
        return cmd_merge(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
