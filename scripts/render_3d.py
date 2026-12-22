#!/usr/bin/env python3
"""stick-it v2.0 — Headless Three.js / WebGL (SwiftShader) 3D renderer with continuity & contact QA.

Usage:
  python scripts/render_3d.py examples/v2-3d-cricket-multicam.json --out stick-it-output/v2-cricket-3d --format mp4
"""

from __future__ import annotations

import argparse
import base64
import http.server
import json
import shutil
import socketserver
import subprocess
import sys
import threading
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import foley_synth  # noqa: E402
import audio_mixer  # noqa: E402
import transcript_parser  # noqa: E402
from render import build_contact_sheet, build_qa_report, find_browser_exe, find_ffmpeg  # noqa: E402

SWIFTSHADER_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--force-color-profile=srgb",
    "--disable-dev-shm-usage",
    "--no-sandbox",
]


def start_server(root: Path):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".mjs": "application/javascript", ".js": "application/javascript"}

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), Quiet)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def main() -> int:
    parser = argparse.ArgumentParser(description="Render a stick-it v2.0 3D scene via Three.js + SwiftShader.")
    parser.add_argument("scene", type=Path, help="Path to 3D scene JSON.")
    parser.add_argument("--out", type=Path, required=True, help="Output directory.")
    parser.add_argument("--format", choices=["mp4", "gif", "png"], default="mp4")
    parser.add_argument("--poster-sec", type=float, default=None)
    parser.add_argument("--no-audio", action="store_true")
    parser.add_argument("--keep-frames", action="store_true")
    args = parser.parse_args()

    scene_path = args.scene.resolve()
    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    out_dir = args.out.resolve()
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    browser_exe = find_browser_exe()
    if not browser_exe:
        raise RuntimeError("Chrome or Edge not found.")
    ffmpeg_exe = find_ffmpeg()

    try:
        rel_scene = scene_path.relative_to(REPO_ROOT).as_posix()
        scene_url = f"/{rel_scene}"
        temp_scene = None
    except ValueError:
        temp_scene = REPO_ROOT / "stick-it-output" / "_active_3d_scene.json"
        temp_scene.parent.mkdir(parents=True, exist_ok=True)
        temp_scene.write_text(scene_path.read_text(encoding="utf-8"), encoding="utf-8")
        scene_url = "/stick-it-output/_active_3d_scene.json"

    httpd, port = start_server(REPO_ROOT)
    frame_paths: list[Path] = []
    meta = {}
    events = []
    audit = {}

    try:
        from playwright.sync_api import sync_playwright

        url = f"http://127.0.0.1:{port}/packages/engine-3d/player3d.html?capture=1&scene={scene_url}"
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=browser_exe, headless=True, args=SWIFTSHADER_ARGS)
            page = browser.new_page(viewport={"width": scene["meta"]["width"], "height": scene["meta"]["height"]})
            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => window.STICK_IT_3D && window.STICK_IT_3D.ready === true", timeout=30000)

            meta = page.evaluate("() => window.STICK_IT_3D.getMeta()")
            events = page.evaluate("() => window.STICK_IT_3D.getEvents()")
            audit = page.evaluate("() => window.STICK_IT_3D.auditScene()")
            print(f"3D Audit -> rapier={audit.get('rapierStatus')}, contacts OK={audit['contacts']['ok']}, 180° OK={audit['axis180']['ok']}, frustum OK={audit.get('frustum', {}).get('ok', True)}")
            for cr in audit["contacts"]["results"]:
                print(f"  contact {cr['id']}: gap={cr['gapMeters']}m (tol {cr['tolerance']}m) passed={cr['passed']}")
            for w in audit["axis180"]["warnings"]:
                print(f"  WARN 180°: {w['message']}")
            for fw in audit.get("frustum", {}).get("warnings", []):
                print(f"  WARN frustum: {fw['message']}")

            total = int(meta["totalFrames"])
            print(f"Rendering {total} 3D WebGL frames ({meta['width']}x{meta['height']} @ {meta['fps']}fps) -> {args.format.upper()}...")

            if args.format == "png":
                idx = min(total - 1, int(round((args.poster_sec if args.poster_sec is not None else meta["durationSec"] * 0.5) * meta["fps"])))
                data_url = page.evaluate("(i) => { window.STICK_IT_3D.renderFrame(i); return window.STICK_IT_3D.captureFrameDataURL('image/png'); }", idx)
                (out_dir / "poster.png").write_bytes(base64.b64decode(data_url.split(",", 1)[1]))
                browser.close()
                return 0

            for i in range(total):
                data_url = page.evaluate("(i) => { window.STICK_IT_3D.renderFrame(i); return window.STICK_IT_3D.captureFrameDataURL('image/png'); }", i)
                fp = frames_dir / f"frame_{i:05d}.png"
                fp.write_bytes(base64.b64decode(data_url.split(",", 1)[1]))
                frame_paths.append(fp)

            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
        if temp_scene and temp_scene.exists():
            temp_scene.unlink()

    qa_sheet = build_contact_sheet(frame_paths, out_dir / "qa_contact_sheet.png")
    qa_report = build_qa_report(frame_paths, out_dir / "qa_report_3d.json")
    qa_report["continuityAudit"] = audit
    qa_report["passed"] = bool(qa_report["passed"] and audit["contacts"]["ok"])
    (out_dir / "qa_report_3d.json").write_text(json.dumps(qa_report, indent=2), encoding="utf-8")
    print(f"Saved QA contact sheet: {qa_sheet}")
    print(f"Saved 3D QA report (passed={qa_report['passed']}): {out_dir / 'qa_report_3d.json'}")

    fps = int(meta["fps"])
    if args.format == "mp4":
        raw_mp4 = out_dir / "_raw.mp4"
        final_mp4 = out_dir / "video.mp4"
        poster_jpg = out_dir / "poster.jpg"

        wav_path = None
        if (not args.no_audio) and scene.get("audio", {}).get("enabled", True):
            wav_path = out_dir / "audio.wav"
            audio_mixer.build_master_mix(
                scene=scene,
                events=events,
                duration_sec=meta["durationSec"],
                out_wav=wav_path,
                scene_dir=scene_path.parent,
                seed=int(scene["meta"].get("seed", 42)),
            )
            print(f"Synthesized master audio mix: {wav_path}")
        if scene.get("dialogue"):
            srt_path = out_dir / "subtitles.srt"
            transcript_parser.write_srt(scene["dialogue"], srt_path)
            print(f"Exported subtitles: {srt_path}")

        cmd = [ffmpeg_exe, "-y", "-framerate", str(fps), "-i", str(frames_dir / "frame_%05d.png")]
        if wav_path:
            cmd += ["-i", str(wav_path)]
        cmd += ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"]
        if wav_path:
            cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest"]
        cmd += ["-movflags", "+faststart", str(raw_mp4)]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

        p_sec = args.poster_sec if args.poster_sec is not None else meta["durationSec"] * 0.45
        p_idx = max(0, min(len(frame_paths) - 1, int(round(p_sec * fps))))
        Image.open(frame_paths[p_idx]).convert("RGB").save(poster_jpg, quality=92)

        bake = [
            ffmpeg_exe, "-y", "-i", str(raw_mp4), "-i", str(poster_jpg),
            "-filter_complex", "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]",
            "-map", "[v]", "-map", "0:a?",
            "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
            "-c:a", "copy", "-movflags", "+faststart", str(final_mp4),
        ]
        subprocess.run(bake, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        raw_mp4.unlink(missing_ok=True)
        print(f"Saved 3D MP4: {final_mp4}")

    elif args.format == "gif":
        out_gif = out_dir / "animation.gif"
        vf = f"scale={min(720, int(meta['width']))}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=sierra2_4a"
        subprocess.run([ffmpeg_exe, "-y", "-framerate", str(fps), "-i", str(frames_dir / "frame_%05d.png"), "-vf", vf, "-loop", "0", str(out_gif)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        print(f"Saved 3D GIF: {out_gif}")

    if not args.keep_frames:
        shutil.rmtree(frames_dir, ignore_errors=True)

    return 0


if __name__ == "__main__":
    sys.exit(main())
