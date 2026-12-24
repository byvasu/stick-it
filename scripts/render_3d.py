#!/usr/bin/env python3
"""stick-it v3.3 — Dual-GPU Work-Stealing Batched Three.js + Rapier3D Renderer with Hard QA Gates.

Harnesses BOTH discrete (NVIDIA/AMD) and integrated (Intel) GPUs simultaneously via Windows DXGI
Adapter LUIDs, eliminates per-frame Playwright IPC bottleneck via in-browser `renderBatch()`,
and encodes via hardware ASIC (NVENC / Intel QuickSync `h264_qsv` / AMF / libx264 fallback).

Usage:
  python scripts/render_3d.py examples/v30-3d-grounded-showcase.json --out stick-it-output/v30 --format mp4
  python scripts/render_3d.py scene.json --out out --gpu auto --workers auto --batch-size 24 --strict-qa
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import http.server
import json
import queue
import shutil
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_mixer  # noqa: E402
import hardware  # noqa: E402
import transcript_parser  # noqa: E402
import visual_critic  # noqa: E402
from render import build_contact_sheet, build_qa_report, find_browser_exe, find_ffmpeg  # noqa: E402


def start_server(root: Path):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        extensions_map = {
            **http.server.SimpleHTTPRequestHandler.extensions_map,
            ".mjs": "application/javascript",
            ".js": "application/javascript",
            ".wasm": "application/wasm",
            ".glb": "model/gltf-binary",
            ".gltf": "model/gltf+json",
        }

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Quiet)
    httpd.daemon_threads = True
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def _load_player(page, url: str) -> list[str]:
    failures: list[str] = []

    def record_console_error(message):
        if message.type == "error" and (
            "THREE.WebGLProgram" in message.text or "THREE.WebGLRenderer" in message.text
        ):
            failures.append(message.text)

    page.on("console", record_console_error)
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.goto(url, wait_until="networkidle")
    page.wait_for_function("() => window.STICK_IT_3D?.ready || window.STICK_IT_3D?.error", timeout=60000)
    player_error = page.evaluate("() => window.STICK_IT_3D.error || null")
    if player_error:
        failures.append(player_error)
    _check_player_errors(failures)
    return failures


def _check_player_errors(failures: list[str]) -> None:
    if failures:
        raise RuntimeError(f"3D player render failed:\n{failures[0]}")


def _worker_steal_loop(
    worker_id: int,
    gpu_label: str,
    batch_queue: "queue.Queue[list[int]]",
    progress_state: dict,
    progress_lock: threading.Lock,
    browser_exe: str,
    chromium_args: list[str],
    url: str,
    width: int,
    height: int,
    frames_dir: Path,
    img_format: str = "jpeg",
    jpeg_quality: int = 92,
) -> dict:
    """Pull 24-frame batches from shared work-stealing queue so fast discrete & helper integrated GPUs stay 100% saturated."""
    from playwright.sync_api import sync_playwright

    t0 = time.perf_counter()
    mime = "image/jpeg" if img_format == "jpeg" else "image/png"
    ext = "jpg" if img_format == "jpeg" else "png"
    q_frac = jpeg_quality / 100.0
    rendered_count = 0
    gpu_renderer = "unknown"

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=browser_exe, headless=True, args=chromium_args)
        page = browser.new_page(viewport={"width": width, "height": height})
        failures = _load_player(page, url)
        gpu_renderer = page.evaluate("""() => {
            try {
                const gl = document.getElementById('glCanvas').getContext('webgl2') || document.getElementById('glCanvas').getContext('webgl');
                const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
                return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : 'none');
            } catch (e) { return 'unknown'; }
        }""")

        while True:
            try:
                batch = batch_queue.get_nowait()
            except queue.Empty:
                break

            data_urls = page.evaluate(
                "([indices, m, q]) => window.STICK_IT_3D.renderBatch ? window.STICK_IT_3D.renderBatch(indices, m, q) : indices.map(i => { window.STICK_IT_3D.renderFrame(i); return window.STICK_IT_3D.captureFrameDataURL(m, q); })",
                [batch, mime, q_frac],
            )
            _check_player_errors(failures)
            for idx, data_url in zip(batch, data_urls):
                fp = frames_dir / f"frame_{idx:05d}.{ext}"
                fp.write_bytes(base64.b64decode(data_url.split(",", 1)[1]))

            rendered_count += len(batch)
            with progress_lock:
                progress_state["done"] += len(batch)
                done = progress_state["done"]
                total = progress_state["total"]
                pct = int((done * 100) // max(1, total))
                if pct >= progress_state["nextMilestone"]:
                    elapsed = time.perf_counter() - progress_state["tStart"]
                    agg_fps = done / max(0.01, elapsed)
                    eta = (total - done) / max(0.1, agg_fps)
                    print(f"  [Progress {pct:3d}%] {done}/{total} frames | {agg_fps:.1f} agg fps | ETA {eta:.1f}s (latest: w{worker_id} {gpu_label})", flush=True)
                    progress_state["nextMilestone"] = ((pct // 10) + 1) * 10

        browser.close()

    secs = time.perf_counter() - t0
    return {
        "workerId": worker_id,
        "gpuLabel": gpu_label,
        "webglRenderer": gpu_renderer,
        "frames": rendered_count,
        "seconds": round(secs, 2),
        "fps": round(rendered_count / max(0.01, secs), 2),
    }


def _encode_with_fallback(ffmpeg_exe: str, base_in: list[str], enc_name: str, enc_args: list[str], tail: list[str]) -> str:
    attempts = [(enc_name, enc_args)]
    if enc_name != "libx264":
        attempts.append(("libx264", ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"]))
    last_err = ""
    for name, args in attempts:
        cmd = [ffmpeg_exe, "-y", *base_in, *args, *tail]
        proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if proc.returncode == 0:
            return name
        last_err = proc.stderr.decode("utf-8", errors="ignore")[-400:]
        print(f"WARN encoder '{name}' failed, falling back... ({last_err.strip().splitlines()[-1] if last_err.strip() else 'unknown'})")
    raise RuntimeError(f"All FFmpeg encoders failed. Last stderr:\n{last_err}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Render a stick-it v3.3 3D scene with Dual-GPU work-stealing batching & hard QA gates.")
    parser.add_argument("scene", type=Path, help="Path to 3D scene JSON.")
    parser.add_argument("--out", type=Path, required=True, help="Output directory.")
    parser.add_argument("--format", choices=["mp4", "gif", "png"], default="mp4")
    parser.add_argument("--poster-sec", type=float, default=None)
    parser.add_argument("--no-bake-poster", dest="bake_poster", action="store_false", help="Keep the opening frame for scene assembly.")
    parser.add_argument("--gpu", choices=["auto", "hardware", "software"], default="auto")
    parser.add_argument("--workers", default="auto", help="Parallel browser workers ('auto' or integer 1-8).")
    parser.add_argument("--batch-size", type=int, default=24, help="Frames rendered per single JS batch call (default: 24).")
    parser.add_argument("--jpeg-quality", type=int, default=92, help="JPEG quality 75-99 for MP4 capture.")
    parser.add_argument("--encoder", choices=["auto", "nvenc", "qsv", "amf", "x264"], default="auto")
    parser.add_argument("--strict-qa", action="store_true", help="Exit non-zero if any hard collision/foot-slide/occlusion QA gate fails.")
    parser.add_argument("--no-audio", action="store_true")
    parser.add_argument("--keep-frames", action="store_true")
    args = parser.parse_args()

    scene_path = args.scene.resolve()
    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    out_dir = args.out.resolve()
    frames_dir = out_dir / "frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir, ignore_errors=True)
    frames_dir.mkdir(parents=True, exist_ok=True)

    browser_exe = find_browser_exe()
    if not browser_exe:
        raise RuntimeError("Chrome or Edge not found.")
    ffmpeg_exe = find_ffmpeg()

    hw = hardware.probe_hardware(args.gpu)
    worker_plans = hw.get("workerGpuPlans") or [{"workerId": 0, "gpuName": "default", "chromiumArgs": hw["chromiumArgs"]}]
    if str(args.workers) != "auto":
        req_w = max(1, min(8, int(args.workers)))
        if req_w <= len(worker_plans):
            worker_plans = worker_plans[:req_w]
        else:
            while len(worker_plans) < req_w:
                base_p = dict(worker_plans[len(worker_plans) % len(hw.get("workerGpuPlans") or worker_plans)])
                base_p["workerId"] = len(worker_plans)
                worker_plans.append(base_p)

    enc_name = hw["recommendedEncoder"]
    enc_args = hw["encoderArgs"]
    if args.encoder == "x264":
        enc_name, enc_args = "libx264", ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"]
    elif args.encoder == "nvenc":
        enc_name, enc_args = "h264_nvenc", ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19", "-pix_fmt", "yuv420p"]
    elif args.encoder == "qsv":
        enc_name, enc_args = "h264_qsv", ["-c:v", "h264_qsv", "-global_quality", "19", "-pix_fmt", "yuv420p"]
    elif args.encoder == "amf":
        enc_name, enc_args = "h264_amf", ["-c:v", "h264_amf", "-quality", "balanced", "-pix_fmt", "yuv420p"]

    plan_str = ", ".join(f"w{p['workerId']}:{p['gpuName']}" for p in worker_plans)
    print(f"HW Probe -> {hw['os']} {hw['cpuLogical']}t/{hw['ramGb']}GB | webgl={hw['webglMode']} | pool=[{plan_str}] | encoder={enc_name}", flush=True)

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
    meta = {}
    events = []
    audit = {}
    active_gpu = "unknown"
    worker_stats = []
    t_start = time.perf_counter()

    try:
        from playwright.sync_api import sync_playwright

        url = f"http://127.0.0.1:{port}/packages/engine-3d/player3d.html?capture=1&scene={scene_url}"

        # Phase A: Single-page metadata + HARD physics/collision/foot-slide/occlusion audit on primary GPU
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=browser_exe, headless=True, args=worker_plans[0]["chromiumArgs"])
            page = browser.new_page(viewport={"width": scene["meta"]["width"], "height": scene["meta"]["height"]})
            failures = _load_player(page, url)
            active_gpu = page.evaluate("""() => {
                try {
                    const gl = document.getElementById('glCanvas').getContext('webgl2') || document.getElementById('glCanvas').getContext('webgl');
                    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
                    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : 'none');
                } catch (e) { return 'unknown'; }
            }""")
            meta = page.evaluate("() => window.STICK_IT_3D.getMeta()")
            events = page.evaluate("() => window.STICK_IT_3D.getEvents()")
            audit = page.evaluate("() => window.STICK_IT_3D.auditScene()")
            render_quality = page.evaluate("() => window.STICK_IT_3D.getRenderQuality()")
            _check_player_errors(failures)

            print(f"Primary Audit WebGL -> {active_gpu}", flush=True)
            print(f"3D render quality -> {json.dumps(render_quality)}", flush=True)
            print(
                f"3D Audit -> rapier={audit.get('rapierStatus')}, "
                f"contacts={audit['contacts']['ok']}, "
                f"180°={audit['axis180']['ok']}, "
                f"frustum={audit.get('frustum', {}).get('ok', True)}, "
                f"footSlide={audit.get('footSlide', {}).get('ok', True)}, "
                f"interpen={audit.get('interpenetration', {}).get('ok', True)}, "
                f"camOcc={audit.get('cameraOcclusion', {}).get('ok', True)}, "
                f"ground={audit.get('groundContact', {}).get('ok', True)}",
                flush=True,
            )
            for cr in audit["contacts"]["results"]:
                print(f"  contact {cr['id']}: gap={cr['gapMeters']}m (tol {cr['tolerance']}m) passed={cr['passed']}")
            for k in ("footSlide", "interpenetration", "cameraOcclusion", "groundContact", "axis180", "frustum"):
                for w in audit.get(k, {}).get("warnings", []):
                    print(f"  WARN {k}: {w.get('message', w)}")

            if args.format == "png":
                total = int(meta["totalFrames"])
                idx = min(total - 1, int(round((args.poster_sec if args.poster_sec is not None else meta["durationSec"] * 0.5) * meta["fps"])))
                data_url = page.evaluate("(i) => { window.STICK_IT_3D.renderFrame(i); return window.STICK_IT_3D.captureFrameDataURL('image/png', 1.0); }", idx)
                _check_player_errors(failures)
                (out_dir / "poster.png").write_bytes(base64.b64decode(data_url.split(",", 1)[1]))
                browser.close()
                if args.strict_qa and not audit.get("ok", True):
                    print("STRICT QA FAILED — inspect warnings above!")
                    return 2
                return 0
            browser.close()

        if args.strict_qa and not audit.get("ok", True):
            print("STRICT QA FAILED in Phase A pre-flight audit — aborting before frame render! Fix warnings above.")
            return 2

        # Phase B: Dynamic Dual-GPU Work-Stealing Batch Capture!
        total = int(meta["totalFrames"])
        img_fmt = "png" if args.format == "gif" else "jpeg"
        ext = "png" if img_fmt == "png" else "jpg"
        batch_sz = max(1, min(64, int(args.batch_size)))

        b_queue: "queue.Queue[list[int]]" = queue.Queue()
        for b0 in range(0, total, batch_sz):
            b_queue.put(list(range(b0, min(total, b0 + batch_sz))))

        eff_plans = worker_plans[: max(1, min(len(worker_plans), b_queue.qsize()))]
        print(
            f"Rendering {total} frames ({meta['width']}x{meta['height']} @ {meta['fps']}fps, batch={batch_sz}) "
            f"across {len(eff_plans)} GPU worker(s) [{img_fmt.upper()}]...",
            flush=True,
        )

        prog_lock = threading.Lock()
        prog_state = {"done": 0, "total": total, "tStart": time.perf_counter(), "nextMilestone": 10}

        with concurrent.futures.ThreadPoolExecutor(max_workers=len(eff_plans)) as pool:
            futs = [
                pool.submit(
                    _worker_steal_loop,
                    p_cfg["workerId"],
                    p_cfg["gpuName"],
                    b_queue,
                    prog_state,
                    prog_lock,
                    browser_exe,
                    p_cfg["chromiumArgs"],
                    url,
                    meta["width"],
                    meta["height"],
                    frames_dir,
                    img_fmt,
                    args.jpeg_quality,
                )
                for p_cfg in eff_plans
            ]
            for f in concurrent.futures.as_completed(futs):
                st = f.result()
                worker_stats.append(st)
                print(f"  worker {st['workerId']} [{st['gpuLabel']}]: {st['frames']} frames in {st['seconds']}s ({st['fps']} fps) -> {st['webglRenderer']}", flush=True)

        worker_stats.sort(key=lambda x: x["workerId"])
        frame_paths = [frames_dir / f"frame_{i:05d}.{ext}" for i in range(total)]
    finally:
        httpd.shutdown()
        httpd.server_close()
        if temp_scene and temp_scene.exists():
            temp_scene.unlink()

    capture_sec = time.perf_counter() - t_start
    print(f"Captured {len(frame_paths)} frames in {capture_sec:.1f}s ({len(frame_paths) / max(0.01, capture_sec):.1f} agg fps)", flush=True)

    qa_sheet = build_contact_sheet(frame_paths, out_dir / "qa_contact_sheet.png")
    qa_report = build_qa_report(frame_paths, out_dir / "qa_report_3d.json")
    vis_critique = visual_critic.critique_scene_bundle(scene_path, frames_dir)
    for gf in vis_critique.get("gapFindings", []):
        print(f"  [VISUAL GAP] {gf}", flush=True)
    for fx in vis_critique.get("prescribedFixes", []):
        print(f"  [FIX]        {fx}", flush=True)

    qa_report["hardware"] = {
        "primaryGpu": active_gpu,
        "webglMode": hw["webglMode"],
        "workers": len(worker_stats),
        "batchSize": batch_sz,
        "workerTelemetry": worker_stats,
        "captureSec": round(capture_sec, 2),
        "aggregateFps": round(len(frame_paths) / max(0.01, capture_sec), 2),
    }
    qa_report["continuityAudit"] = audit
    qa_report["renderQuality"] = render_quality
    qa_report["visualCritic"] = vis_critique
    qa_report["passed"] = bool(qa_report["passed"] and audit.get("ok", True) and vis_critique.get("ok", True))
    (out_dir / "qa_report_3d.json").write_text(json.dumps(qa_report, indent=2), encoding="utf-8")
    print(f"Saved QA contact sheet: {qa_sheet}")
    print(f"Saved 3D QA report (passed={qa_report['passed']}, visualOk={vis_critique['ok']}): {out_dir / 'qa_report_3d.json'}")

    fps = int(meta["fps"])
    if args.format == "mp4":
        raw_mp4 = out_dir / "_raw.mp4"
        final_mp4 = out_dir / "video.mp4"
        poster_jpg = out_dir / "poster.jpg"

        wav_path = None
        if (not args.no_audio) and scene.get("audio", {}).get("enabled", True):
            wav_path = out_dir / "audio.wav"
            _, audio_rep = audio_mixer.build_master_mix(
                scene=scene,
                events=events,
                duration_sec=meta["durationSec"],
                out_wav=wav_path,
                scene_dir=scene_path.parent,
                seed=int(scene["meta"].get("seed", 42)),
                return_report=True,
            )
            qa_report["audioAudit"] = audio_rep
            for aw in audio_rep.get("warnings", []):
                print(f"  [AUDIO GAP]  {aw}", flush=True)
            qa_report["passed"] = bool(qa_report["passed"] and audio_rep.get("ok", True))
            print(f"Synthesized master audio mix (ok={audio_rep['ok']}, RMS={audio_rep['rmsDbfs']}dBFS): {wav_path}", flush=True)
        if scene.get("dialogue"):
            srt_path = out_dir / "subtitles.srt"
            transcript_parser.write_srt(scene["dialogue"], srt_path)
            print(f"Exported subtitles: {srt_path}")

        in_args = ["-framerate", str(fps), "-i", str(frames_dir / f"frame_%05d.{ext}")]
        if wav_path:
            in_args += ["-i", str(wav_path)]
        video_path = raw_mp4 if args.bake_poster else final_mp4
        tail_args = (["-c:a", "aac", "-b:a", "192k", "-shortest"] if wav_path else []) + ["-movflags", "+faststart", str(video_path)]
        used_enc = _encode_with_fallback(ffmpeg_exe, in_args, enc_name, enc_args, tail_args)

        p_sec = args.poster_sec if args.poster_sec is not None else meta["durationSec"] * 0.45
        p_idx = max(0, min(len(frame_paths) - 1, int(round(p_sec * fps))))
        Image.open(frame_paths[p_idx]).convert("RGB").save(poster_jpg, quality=94)

        if args.bake_poster:
            bake_in = ["-i", str(raw_mp4), "-i", str(poster_jpg), "-filter_complex", "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]", "-map", "[v]", "-map", "0:a?"]
            bake_tail = ["-c:a", "copy", "-movflags", "+faststart", str(final_mp4)]
            _encode_with_fallback(ffmpeg_exe, bake_in, used_enc, enc_args if used_enc == enc_name else ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"], bake_tail)
            raw_mp4.unlink(missing_ok=True)
        qa_report["hardware"]["encoderUsed"] = used_enc
        (out_dir / "qa_report_3d.json").write_text(json.dumps(qa_report, indent=2), encoding="utf-8")
        print(f"Saved 3D MP4 ({used_enc}): {final_mp4}", flush=True)

    elif args.format == "gif":
        out_gif = out_dir / "animation.gif"
        vf = f"scale={min(720, int(meta['width']))}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=sierra2_4a"
        subprocess.run([ffmpeg_exe, "-y", "-framerate", str(fps), "-i", str(frames_dir / f"frame_%05d.{ext}"), "-vf", vf, "-loop", "0", str(out_gif)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        print(f"Saved 3D GIF: {out_gif}")

    if not args.keep_frames:
        shutil.rmtree(frames_dir, ignore_errors=True)

    if args.strict_qa and not qa_report["passed"]:
        print("STRICT QA FAILED — inspect qa_report_3d.json warnings above!")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
