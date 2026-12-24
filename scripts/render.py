#!/usr/bin/env python3
"""stick-it deterministic capture, QA contact-sheet, foley mix, and FFmpeg export CLI.

Uses system Chrome/Edge via Playwright + bundled imageio-ffmpeg (no giant installs needed).

Commands:
  python scripts/render.py doctor
  python scripts/render.py render examples/neon-rooftop-run.json --out stick-it-output/neon --format mp4
  python scripts/render.py render examples/desk-aha-loop.json --out stick-it-output/desk --format gif
"""

from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import sys
import threading
from pathlib import Path

from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import foley_synth  # noqa: E402
import audio_mixer  # noqa: E402
import transcript_parser  # noqa: E402


def find_browser_exe() -> str | None:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ]
    for p in candidates:
        if Path(p).exists():
            return p
    return shutil.which("google-chrome") or shutil.which("chromium")


def find_ffmpeg() -> str:
    sys_ff = shutil.which("ffmpeg")
    if sys_ff:
        return sys_ff
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def start_static_server(root: Path):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def build_contact_sheet(frame_paths: list[Path], out_path: Path, cols: int = 4, tile_w: int = 480) -> Path:
    n = len(frame_paths)
    pick_count = min(n, 8)
    indices = sorted(set(int(round(i * (n - 1) / max(1, pick_count - 1))) for i in range(pick_count)))
    imgs = [Image.open(frame_paths[idx]).convert("RGB") for idx in indices]
    ratio = imgs[0].height / max(1, imgs[0].width)
    tile_h = int(round(tile_w * ratio))
    rows = (len(imgs) + cols - 1) // cols

    sheet = Image.new("RGB", (cols * tile_w, rows * (tile_h + 26)), (12, 14, 20))
    draw = ImageDraw.Draw(sheet)
    for k, (idx, im) in enumerate(zip(indices, imgs)):
        r, c = divmod(k, cols)
        x, y = c * tile_w, r * (tile_h + 26)
        sheet.paste(im.resize((tile_w, tile_h), Image.Resampling.LANCZOS), (x, y))
        draw.text((x + 10, y + tile_h + 6), f"frame {idx}", fill=(160, 210, 230))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    return out_path


def build_qa_report(frame_paths: list[Path], out_path: Path) -> dict:
    """Automated visual diagnostics (inspired by blender-procedural-animation-skill)."""
    import numpy as np

    samples = [frame_paths[0], frame_paths[len(frame_paths) // 2], frame_paths[-1]] if len(frame_paths) >= 3 else frame_paths
    stats = []
    prev_arr = None
    motion_deltas = []
    for p in samples:
        arr = np.asarray(Image.open(p).convert("L"), dtype=np.float32)
        mean_luma = float(arr.mean())
        std_contrast = float(arr.std())
        stats.append({"frame": p.name, "meanLuma": round(mean_luma, 2), "contrastStd": round(std_contrast, 2), "isBlank": std_contrast < 2.0})
        if prev_arr is not None:
            motion_deltas.append(round(float(np.abs(arr - prev_arr).mean()), 2))
        prev_arr = arr

    report = {
        "frameCount": len(frame_paths),
        "samples": stats,
        "motionEnergyDeltas": motion_deltas,
        "passed": all(not s["isBlank"] for s in stats) and (len(frame_paths) < 2 or max(motion_deltas or [1]) > 0.15),
    }
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def cmd_doctor() -> int:
    browser = find_browser_exe()
    ff = find_ffmpeg()
    print(f"Python:   {sys.version.split()[0]}")
    print(f"Browser:  {browser or 'NOT FOUND'}")
    print(f"FFmpeg:   {ff}")
    print(f"RepoRoot: {REPO_ROOT}")
    return 0 if browser and ff else 1


def cmd_render(args: argparse.Namespace) -> int:
    scene_path = args.scene.resolve()
    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    out_dir = args.out.resolve()
    frames_dir = out_dir / "frames"
    if frames_dir.exists():
        for stale_frame in frames_dir.glob("frame_*.png"):
            stale_frame.unlink()
    frames_dir.mkdir(parents=True, exist_ok=True)

    fmt = args.format or scene.get("meta", {}).get("format", "mp4")
    browser_exe = find_browser_exe()
    if not browser_exe:
        raise RuntimeError("Chrome or Edge executable not found on this system.")
    ffmpeg_exe = find_ffmpeg()

    # Serve repo root (plus scene if outside repo, copy temporarily)
    try:
        rel_scene = scene_path.relative_to(REPO_ROOT).as_posix()
        scene_url = f"/{rel_scene}"
        cleanup_temp_scene = None
    except ValueError:
        temp_scene = REPO_ROOT / "stick-it-output" / "_active_scene.json"
        temp_scene.parent.mkdir(parents=True, exist_ok=True)
        temp_scene.write_text(scene_path.read_text(encoding="utf-8"), encoding="utf-8")
        scene_url = "/stick-it-output/_active_scene.json"
        cleanup_temp_scene = temp_scene

    httpd, port = start_static_server(REPO_ROOT)
    frame_paths: list[Path] = []
    meta = {}
    events = []

    try:
        from playwright.sync_api import sync_playwright

        url = f"http://127.0.0.1:{port}/packages/engine/player.html?capture=1&scene={scene_url}"
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=browser_exe, headless=True)
            page = browser.new_page(viewport={"width": scene["meta"]["width"], "height": scene["meta"]["height"]})
            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => window.STICK_IT && window.STICK_IT.ready === true", timeout=20000)

            meta = page.evaluate("() => window.STICK_IT.getMeta()")
            events = page.evaluate("() => window.STICK_IT.getEvents()")
            engine_qa = page.evaluate("() => window.STICK_IT.getQA ? window.STICK_IT.getQA() : {}")
            total = int(meta["totalFrames"])
            print(f"Rendering {total} frames ({meta['width']}x{meta['height']} @ {meta['fps']}fps) -> {fmt.upper()}...")

            if fmt == "png":
                # Single hero poster frame
                hero_idx = min(total - 1, int(round((args.poster_sec if args.poster_sec is not None else meta["durationSec"] * 0.72) * meta["fps"])))
                data_url = page.evaluate(f"(i) => {{ window.STICK_IT.renderFrame(i); return window.STICK_IT.captureFrameDataURL('image/png'); }}", hero_idx)
                raw = base64.b64decode(data_url.split(",", 1)[1])
                out_png = out_dir / "poster.png"
                out_png.write_bytes(raw)
                print(f"Saved PNG poster: {out_png}")
                browser.close()
                return 0

            for i in range(total):
                data_url = page.evaluate(
                    "(i) => { window.STICK_IT.renderFrame(i); return window.STICK_IT.captureFrameDataURL('image/png'); }",
                    i,
                )
                raw = base64.b64decode(data_url.split(",", 1)[1])
                fp = frames_dir / f"frame_{i:05d}.png"
                fp.write_bytes(raw)
                frame_paths.append(fp)

            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()
        if cleanup_temp_scene and cleanup_temp_scene.exists():
            cleanup_temp_scene.unlink()

    # Save events log for inspection & reuse
    events_path = out_dir / "events.json"
    ambience = scene.get("audio", {}).get("ambience")
    events_path.write_text(
        json.dumps({"durationSec": meta["durationSec"], "ambience": ambience, "events": events}, indent=2),
        encoding="utf-8",
    )

    # Always generate QA contact sheet + automated diagnostics report
    qa_path = build_contact_sheet(frame_paths, out_dir / "qa_contact_sheet.png")
    qa_report = build_qa_report(frame_paths, out_dir / "qa_report.json")
    if engine_qa:
        qa_report["engineQA"] = engine_qa
        fs2 = engine_qa.get("footSlide2D")
        if fs2 and not fs2.get("ok", True):
            qa_report["passed"] = False
        (out_dir / "qa_report.json").write_text(json.dumps(qa_report, indent=2), encoding="utf-8")
    print(f"Saved QA contact sheet: {qa_path}")
    print(f"QA report passed={qa_report['passed']} -> {out_dir / 'qa_report.json'}")

    fps = int(meta["fps"])
    if fmt == "mp4":
        raw_mp4 = out_dir / "_raw.mp4"
        final_mp4 = out_dir / "video.mp4"
        poster_jpg = out_dir / "poster.jpg"

        audio_enabled = (not args.no_audio) and scene.get("audio", {}).get("enabled", True)
        wav_path = None
        if audio_enabled:
            wav_path = out_dir / "audio.wav"
            _, audio_report = audio_mixer.build_master_mix(
                scene=scene,
                events=events,
                duration_sec=meta["durationSec"],
                out_wav=wav_path,
                scene_dir=scene_path.parent,
                seed=int(scene["meta"].get("seed", 42)),
                return_report=True,
            )
            qa_report["audioAudit"] = audio_report
            (out_dir / "qa_report.json").write_text(json.dumps(qa_report, indent=2), encoding="utf-8")
            print(f"Synthesized master audio mix: {wav_path}")
        if scene.get("dialogue"):
            srt_path = out_dir / "subtitles.srt"
            transcript_parser.write_srt(scene["dialogue"], srt_path)
            print(f"Exported subtitles: {srt_path}")

        cmd = [
            ffmpeg_exe, "-y",
            "-framerate", str(fps),
            "-i", str(frames_dir / "frame_%05d.png"),
        ]
        if wav_path:
            cmd += ["-i", str(wav_path)]
        cmd += [
            "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
        ]
        if wav_path:
            cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest"]
        cmd += ["-movflags", "+faststart", str(raw_mp4 if args.bake_poster else final_mp4)]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

        # Pick strongest settled poster frame & bake it into frame 0 (like brag!)
        poster_sec = args.poster_sec if args.poster_sec is not None else meta["durationSec"] * 0.88
        poster_idx = max(0, min(len(frame_paths) - 1, int(round(poster_sec * fps))))
        Image.open(frame_paths[poster_idx]).convert("RGB").save(poster_jpg, quality=92)

        if args.bake_poster:
            bake_cmd = [
                ffmpeg_exe, "-y",
                "-i", str(raw_mp4),
                "-i", str(poster_jpg),
                "-filter_complex", "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]",
                "-map", "[v]", "-map", "0:a?",
                "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
                "-c:a", "copy", "-movflags", "+faststart",
                str(final_mp4),
            ]
            subprocess.run(bake_cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            raw_mp4.unlink(missing_ok=True)
        print(f"Saved MP4: {final_mp4}")
        print(f"Saved poster: {poster_jpg}")

    elif fmt == "gif":
        out_gif = out_dir / "animation.gif"
        gif_w = min(720, int(meta["width"]))
        vf = f"scale={gif_w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=sierra2_4a"
        cmd = [
            ffmpeg_exe, "-y",
            "-framerate", str(fps),
            "-i", str(frames_dir / "frame_%05d.png"),
            "-vf", vf,
            "-loop", "0",
            str(out_gif),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        print(f"Saved looping GIF: {out_gif}")

    if not args.keep_frames:
        shutil.rmtree(frames_dir, ignore_errors=True)

    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="stick-it deterministic render & export CLI.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("doctor", help="Check browser, FFmpeg, and Python tooling.")

    rp = sub.add_parser("render", help="Render a stick-it scene JSON to MP4, GIF, or PNG.")
    rp.add_argument("scene", type=Path, help="Path to scene.json.")
    rp.add_argument("--out", type=Path, required=True, help="Output directory.")
    rp.add_argument("--format", choices=["mp4", "gif", "png"], help="Override output format.")
    rp.add_argument("--poster-sec", type=float, default=None, help="Timestamp (sec) for poster / frame-0 bake.")
    rp.add_argument("--no-bake-poster", dest="bake_poster", action="store_false", help="Keep the opening frame for scene assembly.")
    rp.add_argument("--no-audio", action="store_true", help="Disable procedural foley synthesis.")
    rp.add_argument("--keep-frames", action="store_true", help="Keep intermediate PNG frames.")

    args = parser.parse_args()
    if args.cmd == "doctor":
        sys.exit(cmd_doctor())
    if args.cmd == "render":
        sys.exit(cmd_render(args))


if __name__ == "__main__":
    main()
