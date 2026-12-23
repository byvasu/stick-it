#!/usr/bin/env python3
"""stick-it v3.0 — Cross-platform hardware probe & optimal GPU/CPU execution planner.

Detects CPU cores, RAM, discrete/integrated GPUs (VRAM), WebGL hardware flags,
FFmpeg hardware encoders (NVENC/QSV/AMF/VideoToolbox), optional native 3D/physics
toolkits (blender, manifold3d, trimesh, mujoco), and recommends a RAM-safe parallel
worker count for batched frame capture.

Usage:
  python scripts/hardware.py
  python scripts/hardware.py --json
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path


def _run_text(cmd: list[str], timeout: int = 6) -> str:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return (proc.stdout or "") + (proc.stderr or "")
    except Exception:
        return ""


def find_ffmpeg() -> str | None:
    ff = shutil.which("ffmpeg")
    if ff:
        return ff
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def detect_ram_gb() -> float:
    sys_name = platform.system()
    if sys_name == "Windows":
        out = _run_text(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory"])
        try:
            return round(int(out.strip().splitlines()[-1]) / (1024 ** 3), 1)
        except Exception:
            pass
    elif sys_name == "Linux":
        try:
            for ln in Path("/proc/meminfo").read_text().splitlines():
                if ln.startswith("MemTotal:"):
                    kb = int(ln.split()[1])
                    return round(kb / (1024 ** 2), 1)
        except Exception:
            pass
    elif sys_name == "Darwin":
        out = _run_text(["sysctl", "-n", "hw.memsize"])
        try:
            return round(int(out.strip()) / (1024 ** 3), 1)
        except Exception:
            pass
    return 8.0


def detect_gpus() -> list[dict]:
    gpus: list[dict] = []
    # NVIDIA (highest priority discrete GPU telemetry)
    if shutil.which("nvidia-smi"):
        out = _run_text(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"])
        for ln in out.splitlines():
            parts = [p.strip() for p in ln.split(",")]
            if len(parts) >= 2 and parts[0]:
                vram = 0.0
                try:
                    vram = round(float(parts[1]) / 1024.0, 2)
                except Exception:
                    pass
                gpus.append({"name": parts[0], "vendor": "nvidia", "vramGb": vram, "driver": parts[2] if len(parts) > 2 else ""})
    # Fallback / supplemental adapter enumeration
    if platform.system() == "Windows":
        out = _run_text(["powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }"])
        seen = {g["name"].lower() for g in gpus}
        for ln in out.splitlines():
            name = ln.strip()
            if name and name.lower() not in seen:
                vendor = "amd" if "amd" in name.lower() or "radeon" in name.lower() else ("intel" if "intel" in name.lower() else ("nvidia" if "nvidia" in name.lower() else "other"))
                gpus.append({"name": name, "vendor": vendor, "vramGb": 0.0, "driver": ""})
    elif platform.system() == "Linux" and not gpus and shutil.which("lspci"):
        out = _run_text(["lspci"])
        for ln in out.splitlines():
            if any(k in ln for k in ("VGA", "3D controller", "Display")):
                name = ln.split(":", 2)[-1].strip()
                vendor = "nvidia" if "nvidia" in name.lower() else ("amd" if "amd" in name.lower() else ("intel" if "intel" in name.lower() else "other"))
                gpus.append({"name": name, "vendor": vendor, "vramGb": 0.0, "driver": ""})
    return gpus


def detect_ffmpeg_encoders(ffmpeg_exe: str | None) -> list[str]:
    if not ffmpeg_exe:
        return []
    out = _run_text([ffmpeg_exe, "-hide_banner", "-encoders"], timeout=8)
    found = []
    for enc in ("h264_nvenc", "h264_qsv", "h264_amf", "h264_videotoolbox", "h264_d3d12va", "libx264"):
        if enc in out:
            found.append(enc)
    return found


def _test_encoder_works(ffmpeg_exe: str | None, enc_name: str) -> bool:
    if not ffmpeg_exe or enc_name == "libx264":
        return True
    try:
        proc = subprocess.run(
            [ffmpeg_exe, "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=128x128:d=0.1", "-frames:v", "1", "-c:v", enc_name, "-f", "null", "-"],
            capture_output=True, timeout=6,
        )
        return proc.returncode == 0
    except Exception:
        return False


def pick_best_encoder(encoders: list[str], gpus: list[dict], ffmpeg_exe: str | None = None) -> tuple[str, list[str]]:
    vendors = {g["vendor"] for g in gpus}
    candidates: list[tuple[str, list[str]]] = []
    if "nvidia" in vendors and "h264_nvenc" in encoders:
        candidates.append(("h264_nvenc", ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19", "-pix_fmt", "yuv420p"]))
    if "intel" in vendors and "h264_qsv" in encoders:
        candidates.append(("h264_qsv", ["-c:v", "h264_qsv", "-global_quality", "20", "-pix_fmt", "yuv420p"]))
    if "amd" in vendors and "h264_amf" in encoders:
        candidates.append(("h264_amf", ["-c:v", "h264_amf", "-quality", "balanced", "-pix_fmt", "yuv420p"]))
    if platform.system() == "Darwin" and "h264_videotoolbox" in encoders:
        candidates.append(("h264_videotoolbox", ["-c:v", "h264_videotoolbox", "-q:v", "65", "-pix_fmt", "yuv420p"]))
    for name, args in candidates:
        if _test_encoder_works(ffmpeg_exe, name):
            return name, args
    return "libx264", ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"]


def get_chromium_gpu_args(mode: str = "auto", gpus: list[dict] | None = None) -> tuple[str, list[str]]:
    """Select optimal headless Chromium WebGL launch flags for the host machine."""
    base = ["--ignore-gpu-blocklist", "--force-color-profile=srgb", "--disable-dev-shm-usage", "--no-sandbox"]
    has_hw_gpu = bool(gpus)
    use_hw = (mode == "hardware") or (mode == "auto" and has_hw_gpu)
    if use_hw:
        sys_name = platform.system()
        if sys_name == "Windows":
            return "hardware-d3d11", base + ["--use-gl=angle", "--use-angle=d3d11", "--enable-webgl", "--enable-unsafe-swiftshader"]
        if sys_name == "Darwin":
            return "hardware-metal", base + ["--use-gl=angle", "--use-angle=metal", "--enable-webgl"]
        return "hardware-vulkan-gl", base + ["--use-gl=angle", "--use-angle=vulkan", "--enable-features=Vulkan", "--enable-webgl"]
    return "software-swiftshader", base + ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]


def recommend_workers(cpu_logical: int, ram_gb: float, gpus: list[dict], webgl_mode: str) -> int:
    """Compute RAM- and VRAM-safe Chromium worker count for parallel chunked rendering."""
    # Each headless Chromium WebGL tab uses ~450-750 MB RAM and ~250-450 MB VRAM.
    ram_cap = max(1, int((ram_gb - 2.5) // 1.4))
    cpu_cap = max(1, cpu_logical // 2)
    vram_max = max((g.get("vramGb", 0.0) for g in gpus), default=0.0)
    if webgl_mode.startswith("hardware") and vram_max > 0:
        vram_cap = max(1, min(4, int(vram_max // 0.9)))
    else:
        vram_cap = 2 if webgl_mode.startswith("hardware") else 3
    return max(1, min(4, ram_cap, cpu_cap, vram_cap))


def detect_optional_toolkits() -> dict[str, bool]:
    pkgs = {}
    for mod in ("numpy", "scipy", "PIL", "playwright", "imageio_ffmpeg", "trimesh", "manifold3d", "mujoco", "pygltflib", "pybullet"):
        try:
            __import__(mod)
            pkgs[mod] = True
        except ImportError:
            pkgs[mod] = False
    for bin_name in ("blender", "cargo", "rustc", "gcc", "g++", "node", "uv"):
        pkgs[f"bin:{bin_name}"] = bool(shutil.which(bin_name))
    return pkgs


def probe_hardware(gpu_mode: str = "auto") -> dict:
    cpu_logical = os.cpu_count() or 2
    ram_gb = detect_ram_gb()
    gpus = detect_gpus()
    ffmpeg_exe = find_ffmpeg()
    encoders = detect_ffmpeg_encoders(ffmpeg_exe)
    best_enc, enc_args = pick_best_encoder(encoders, gpus, ffmpeg_exe)
    webgl_mode, chromium_args = get_chromium_gpu_args(gpu_mode, gpus)
    workers = recommend_workers(cpu_logical, ram_gb, gpus, webgl_mode)
    return {
        "os": platform.system(),
        "osRelease": platform.release(),
        "arch": platform.machine(),
        "cpuLogical": cpu_logical,
        "ramGb": ram_gb,
        "gpus": gpus,
        "ffmpeg": ffmpeg_exe,
        "availableEncoders": encoders,
        "recommendedEncoder": best_enc,
        "encoderArgs": enc_args,
        "webglMode": webgl_mode,
        "chromiumArgs": chromium_args,
        "recommendedWorkers": workers,
        "optionalToolkits": detect_optional_toolkits(),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Probe host GPU, CPU, RAM, FFmpeg hardware encoders & optional 3D toolkits.")
    parser.add_argument("--json", action="store_true", help="Emit JSON output.")
    parser.add_argument("--gpu", choices=["auto", "hardware", "software"], default="auto")
    args = parser.parse_args()
    info = probe_hardware(args.gpu)
    if args.json:
        print(json.dumps(info, indent=2))
    else:
        print(f"OS: {info['os']} {info['osRelease']} ({info['arch']}) | CPU: {info['cpuLogical']} threads | RAM: {info['ramGb']} GB")
        for g in info["gpus"]:
            v = f" ({g['vramGb']} GB VRAM)" if g["vramGb"] else ""
            print(f"GPU: {g['name']}{v} [{g['vendor']}]")
        print(f"WebGL mode: {info['webglMode']} | Recommended workers: {info['recommendedWorkers']}")
        print(f"FFmpeg encoder: {info['recommendedEncoder']} (available: {', '.join(info['availableEncoders'])})")
        opt_yes = [k for k, v in info["optionalToolkits"].items() if v]
        print(f"Installed toolkits: {', '.join(opt_yes)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
