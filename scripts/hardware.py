#!/usr/bin/env python3
"""stick-it v3.3 — Cross-platform hardware probe & Dual-GPU DXGI LUID execution planner.

Detects CPU cores, RAM, discrete/integrated GPUs (VRAM + Windows DXGI Adapter LUIDs),
WebGL hardware flags, FFmpeg hardware encoders (NVENC/QSV/AMF/VideoToolbox), optional
3D/physics toolkits, and builds a multi-GPU worker schedule so discrete NVIDIA/AMD and
integrated Intel GPUs render simultaneously in parallel!

Usage:
  python scripts/hardware.py
  python scripts/hardware.py --json
"""

from __future__ import annotations

import argparse
import ctypes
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


def detect_dxgi_adapters() -> list[dict]:
    """Enumerate Windows hardware DXGI adapters and their exact HighPart,LowPart LUIDs for ANGLE multi-GPU routing."""
    if platform.system() != "Windows":
        return []
    try:
        class LUID(ctypes.Structure):
            _fields_ = [("LowPart", ctypes.c_ulong), ("HighPart", ctypes.c_long)]

        class DXGI_ADAPTER_DESC(ctypes.Structure):
            _fields_ = [
                ("Description", ctypes.c_wchar * 128),
                ("VendorId", ctypes.c_uint),
                ("DeviceId", ctypes.c_uint),
                ("SubSysId", ctypes.c_uint),
                ("Revision", ctypes.c_uint),
                ("DedicatedVideoMemory", ctypes.c_size_t),
                ("DedicatedSystemMemory", ctypes.c_size_t),
                ("SharedSystemMemory", ctypes.c_size_t),
                ("AdapterLuid", LUID),
            ]

        class GUID(ctypes.Structure):
            _fields_ = [("Data1", ctypes.c_ulong), ("Data2", ctypes.c_ushort), ("Data3", ctypes.c_ushort), ("Data4", ctypes.c_ubyte * 8)]

        dxgi = ctypes.windll.dxgi
        iid1 = GUID(0x770AAE78, 0xF26F, 0x4DBA, (ctypes.c_ubyte * 8)(0xA8, 0x29, 0x25, 0x3C, 0x83, 0xD1, 0xB3, 0x87))
        factory = ctypes.c_void_p()
        if dxgi.CreateDXGIFactory1(ctypes.byref(iid1), ctypes.byref(factory)) != 0 or not factory.value:
            return []

        vtbl = ctypes.cast(ctypes.cast(factory, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        enum_fn = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_uint, ctypes.POINTER(ctypes.c_void_p))(vtbl[12])
        out: list[dict] = []
        idx = 0
        while True:
            adapter = ctypes.c_void_p()
            if enum_fn(factory, idx, ctypes.byref(adapter)) != 0:
                break
            avtbl = ctypes.cast(ctypes.cast(adapter, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
            get_desc = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(DXGI_ADAPTER_DESC))(avtbl[8])
            desc = DXGI_ADAPTER_DESC()
            get_desc(adapter, ctypes.byref(desc))
            name = (desc.Description or "").strip()
            idx += 1
            if not name or "microsoft basic render" in name.lower():
                continue
            low_n = name.lower()
            vendor = "nvidia" if ("nvidia" in low_n or desc.VendorId == 0x10DE) else (
                "amd" if ("amd" in low_n or "radeon" in low_n or desc.VendorId == 0x1002) else (
                    "intel" if ("intel" in low_n or desc.VendorId == 0x8086) else "other"
                )
            )
            out.append({
                "name": name,
                "vendor": vendor,
                "vramGb": round(float(desc.DedicatedVideoMemory) / (1024.0 ** 3), 2),
                "luid": f"{desc.AdapterLuid.HighPart},{desc.AdapterLuid.LowPart}",
                "driver": "",
            })
        return out
    except Exception:
        return []


def detect_gpus() -> list[dict]:
    dxgi_list = detect_dxgi_adapters()
    if dxgi_list:
        # Enrich NVIDIA driver telemetry if nvidia-smi is available
        if shutil.which("nvidia-smi"):
            out = _run_text(["nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader,nounits"])
            for ln in out.splitlines():
                parts = [p.strip() for p in ln.split(",")]
                if len(parts) >= 2:
                    for g in dxgi_list:
                        if g["vendor"] == "nvidia" and not g["driver"]:
                            g["driver"] = parts[1]
        return dxgi_list

    gpus: list[dict] = []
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
        candidates.append(("h264_qsv", ["-c:v", "h264_qsv", "-global_quality", "19", "-pix_fmt", "yuv420p"]))
    if "amd" in vendors and "h264_amf" in encoders:
        candidates.append(("h264_amf", ["-c:v", "h264_amf", "-quality", "balanced", "-pix_fmt", "yuv420p"]))
    if platform.system() == "Darwin" and "h264_videotoolbox" in encoders:
        candidates.append(("h264_videotoolbox", ["-c:v", "h264_videotoolbox", "-q:v", "65", "-pix_fmt", "yuv420p"]))
    for name, args in candidates:
        if _test_encoder_works(ffmpeg_exe, name):
            return name, args
    return "libx264", ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p"]


def get_chromium_gpu_args(mode: str = "auto", gpus: list[dict] | None = None, luid: str | None = None) -> tuple[str, list[str]]:
    """Select optimal headless Chromium WebGL launch flags (optionally pinned to a specific DXGI adapter LUID!)."""
    base = ["--ignore-gpu-blocklist", "--force-color-profile=srgb", "--disable-dev-shm-usage", "--no-sandbox"]
    has_hw_gpu = bool(gpus)
    use_hw = (mode == "hardware") or (mode == "auto" and has_hw_gpu)
    if use_hw:
        sys_name = platform.system()
        if sys_name == "Windows":
            args = base + ["--use-gl=angle", "--use-angle=d3d11", "--enable-webgl", "--enable-unsafe-swiftshader"]
            if luid:
                args.append(f"--use-adapter-luid={luid}")
            return "hardware-d3d11", args
        if sys_name == "Darwin":
            return "hardware-metal", base + ["--use-gl=angle", "--use-angle=metal", "--enable-webgl"]
        return "hardware-vulkan-gl", base + ["--use-gl=angle", "--use-angle=vulkan", "--enable-features=Vulkan", "--enable-webgl"]
    return "software-swiftshader", base + ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]


def build_worker_gpu_plans(cpu_logical: int, ram_gb: float, gpus: list[dict], webgl_mode: str, gpu_mode: str = "auto") -> list[dict]:
    """Build per-worker Chromium GPU bindings — harnesses BOTH discrete NVIDIA/AMD and integrated Intel GPUs simultaneously!"""
    ram_cap = max(1, int((ram_gb - 2.4) // 1.45))
    cpu_cap = max(1, cpu_logical // 2)
    luids = [g for g in gpus if g.get("luid")]

    if webgl_mode.startswith("hardware") and len(luids) >= 2:
        discrete = [g for g in luids if g["vendor"] in ("nvidia", "amd")]
        integrated = [g for g in luids if g["vendor"] == "intel"]
        if discrete and integrated and ram_cap >= 3 and cpu_cap >= 3:
            d_gpu = discrete[0]
            i_gpu = integrated[0]
            d_workers = 3 if (d_gpu.get("vramGb", 0) >= 3.5 and ram_cap >= 4) else 2
            plans = []
            for k in range(d_workers):
                _, c_args = get_chromium_gpu_args(gpu_mode, gpus, d_gpu["luid"])
                plans.append({"workerId": len(plans), "gpuName": d_gpu["name"], "vendor": d_gpu["vendor"], "luid": d_gpu["luid"], "chromiumArgs": c_args})
            _, i_args = get_chromium_gpu_args(gpu_mode, gpus, i_gpu["luid"])
            plans.append({"workerId": len(plans), "gpuName": i_gpu["name"], "vendor": i_gpu["vendor"], "luid": i_gpu["luid"], "chromiumArgs": i_args})
            return plans[: max(2, min(5, ram_cap, cpu_cap))]

    vram_max = max((g.get("vramGb", 0.0) for g in gpus), default=0.0)
    vram_cap = max(1, min(4, int(vram_max // 0.9))) if (webgl_mode.startswith("hardware") and vram_max > 0) else 2
    count = max(1, min(4, ram_cap, cpu_cap, vram_cap))
    primary = luids[0] if luids else (gpus[0] if gpus else {"name": "default", "vendor": "other", "luid": None})
    _, c_args = get_chromium_gpu_args(gpu_mode, gpus, primary.get("luid"))
    return [
        {"workerId": idx, "gpuName": primary.get("name", "default"), "vendor": primary.get("vendor", "other"), "luid": primary.get("luid"), "chromiumArgs": c_args}
        for idx in range(count)
    ]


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
    primary_luid = next((g.get("luid") for g in gpus if g.get("luid")), None)
    webgl_mode, chromium_args = get_chromium_gpu_args(gpu_mode, gpus, primary_luid)
    worker_plans = build_worker_gpu_plans(cpu_logical, ram_gb, gpus, webgl_mode, gpu_mode)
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
        "recommendedWorkers": len(worker_plans),
        "workerGpuPlans": worker_plans,
        "optionalToolkits": detect_optional_toolkits(),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Probe host GPU, CPU, RAM, FFmpeg hardware encoders & multi-GPU LUID worker plans.")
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
            luid = f" [LUID {g['luid']}]" if g.get("luid") else ""
            print(f"GPU: {g['name']}{v} [{g['vendor']}]{luid}")
        plan_desc = ", ".join(f"w{p['workerId']}:{p['gpuName']}" for p in info["workerGpuPlans"])
        print(f"WebGL mode: {info['webglMode']} | Workers ({info['recommendedWorkers']}): {plan_desc}")
        print(f"FFmpeg encoder: {info['recommendedEncoder']} (available: {', '.join(info['availableEncoders'])})")
        opt_yes = [k for k, v in info["optionalToolkits"].items() if v]
        print(f"Installed toolkits: {', '.join(opt_yes)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
