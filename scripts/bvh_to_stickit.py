#!/usr/bin/env python3
"""Convert 3D BVH motion-capture files (CMU MoCap, Mixamo, etc.) into stick-it 2D clips.

Usage:
  python scripts/bvh_to_stickit.py input.bvh --out clip.json --yaw 90
  python scripts/bvh_to_stickit.py --generate-sample sample_walk.bvh --out clip.json
"""

from __future__ import annotations

import argparse
import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

# Fuzzy joint name aliases covering CMU MoCap, Mixamo, and standard BVH skeletons
STICKIT_JOINT_MAP = {
    "pelvis": ["hips", "hip", "pelvis", "root"],
    "spine": ["lowerback", "spine", "abdomen"],
    "chest": ["spine1", "spine2", "chest", "upperback", "torso"],
    "neck": ["neck", "neck1"],
    "head": ["head"],
    "shoulder_l": ["leftarm", "leftshoulder", "l_shoulder", "larm", "shldrl"],
    "elbow_l": ["leftforearm", "l_elbow", "lelbow", "leftlowerarm"],
    "hand_l": ["lefthand", "l_hand", "lhand", "leftwrist"],
    "shoulder_r": ["rightarm", "rightshoulder", "r_shoulder", "rarm", "shldrr"],
    "elbow_r": ["rightforearm", "r_elbow", "relbow", "rightlowerarm"],
    "hand_r": ["righthand", "r_hand", "rhand", "rightwrist"],
    "hip_l": ["leftupleg", "l_hip", "lefthip", "lthigh", "leftthigh"],
    "knee_l": ["leftleg", "l_knee", "lknee", "leftshin", "leftcalf"],
    "foot_l": ["leftfoot", "l_foot", "lfoot", "leftankle"],
    "hip_r": ["rightupleg", "r_hip", "righthip", "rthigh", "rightthigh"],
    "knee_r": ["rightleg", "r_knee", "rknee", "rightshin", "rightcalf"],
    "foot_r": ["rightfoot", "r_foot", "rfoot", "rightankle"],
}


@dataclass
class BvhJoint:
    name: str
    parent: int | None
    offset: np.ndarray = field(default_factory=lambda: np.zeros(3))
    channels: list[str] = field(default_factory=list)
    channel_start: int = 0
    is_end_site: bool = False


def parse_bvh(text: str) -> tuple[list[BvhJoint], float, np.ndarray]:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    joints: list[BvhJoint] = []
    stack: list[int] = []
    channel_cursor = 0
    i = 0
    frame_time = 1.0 / 30.0
    frames: list[list[float]] = []

    while i < len(lines):
        ln = lines[i]
        parts = ln.split()
        tok = parts[0]

        if tok in ("ROOT", "JOINT"):
            parent = stack[-1] if stack else None
            joints.append(BvhJoint(name=parts[1], parent=parent))
            idx = len(joints) - 1
            stack.append(idx)
        elif tok == "End" and len(parts) > 1 and parts[1] == "Site":
            parent = stack[-1]
            joints.append(BvhJoint(name=f"{joints[parent].name}_End", parent=parent, is_end_site=True))
            stack.append(len(joints) - 1)
        elif tok == "OFFSET" and stack:
            joints[stack[-1]].offset = np.array([float(parts[1]), float(parts[2]), float(parts[3])], dtype=float)
        elif tok == "CHANNELS" and stack:
            count = int(parts[1])
            chans = parts[2 : 2 + count]
            joints[stack[-1]].channels = chans
            joints[stack[-1]].channel_start = channel_cursor
            channel_cursor += count
        elif tok == "}":
            if stack:
                stack.pop()
        elif tok == "MOTION":
            i += 1
            while i < len(lines):
                ml = lines[i]
                mp = ml.split()
                if mp[0].startswith("Frames:"):
                    pass
                elif mp[0] == "Frame" and len(mp) >= 3:
                    frame_time = float(mp[2])
                else:
                    vals = [float(x) for x in mp]
                    if len(vals) >= channel_cursor:
                        frames.append(vals[:channel_cursor])
                i += 1
            break
        i += 1

    return joints, frame_time, np.array(frames, dtype=float)


def _rot_axis(axis: str, deg: float) -> np.ndarray:
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    if axis == "X":
        return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=float)
    if axis == "Y":
        return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=float)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=float)


def fk_positions(joints: list[BvhJoint], frame_vals: np.ndarray) -> dict[str, np.ndarray]:
    world_pos: list[np.ndarray] = []
    world_rot: list[np.ndarray] = []
    out: dict[str, np.ndarray] = {}

    for j in joints:
        pos = j.offset.copy()
        rot = np.eye(3, dtype=float)
        if j.channels:
            for c_idx, ch in enumerate(j.channels):
                val = frame_vals[j.channel_start + c_idx]
                if ch == "Xposition":
                    pos[0] += val
                elif ch == "Yposition":
                    pos[1] += val
                elif ch == "Zposition":
                    pos[2] += val
                elif ch.endswith("rotation"):
                    rot = rot @ _rot_axis(ch[0], val)
        if j.parent is None:
            wp, wr = pos, rot
        else:
            wp = world_pos[j.parent] + world_rot[j.parent] @ pos
            wr = world_rot[j.parent] @ rot
        world_pos.append(wp)
        world_rot.append(wr)
        out[j.name] = wp

    return out


def _match_joint(names: list[str], aliases: list[str]) -> str | None:
    lower = {n.lower().replace("mixamorig:", "").replace(" ", ""): n for n in names}
    for al in aliases:
        if al in lower:
            return lower[al]
    for al in aliases:
        for k, orig in lower.items():
            if al in k and not k.endswith("_end"):
                return orig
    return None


def convert_bvh_to_stickit(bvh_path: Path, yaw_deg: float = 0.0, center_x: bool = True) -> dict:
    joints, frame_time, frames = parse_bvh(bvh_path.read_text(encoding="utf-8"))
    if len(frames) == 0:
        raise ValueError(f"No motion frames found in {bvh_path}")

    bvh_names = [j.name for j in joints if not j.is_end_site]
    mapping = {sk: _match_joint(bvh_names, aliases) for sk, aliases in STICKIT_JOINT_MAP.items()}
    mapping = {k: v for k, v in mapping.items() if v is not None}

    yaw = _rot_axis("Y", yaw_deg)
    raw_frames: list[dict[str, np.ndarray]] = []
    min_y, max_y = float("inf"), float("-inf")

    for fv in frames:
        wp = fk_positions(joints, fv)
        projected = {}
        for sk, bvh_name in mapping.items():
            p3 = yaw @ wp[bvh_name]
            # BVH is +Y up -> stick-it canvas is +Y down
            projected[sk] = np.array([p3[0], -p3[1]], dtype=float)
            min_y = min(min_y, projected[sk][1])
            max_y = max(max_y, projected[sk][1])
        raw_frames.append(projected)

    # Normalize scale so full standing height ≈ 0.90 H (plus head radius margin)
    span_y = max(1e-5, max_y - min_y)
    scale = 0.88 / span_y
    floor_y = max_y

    out_frames: list[dict[str, list[float]]] = []
    for rf in raw_frames:
        anchor_x = rf["pelvis"][0] if (center_x and "pelvis" in rf) else 0.0
        frame_obj: dict[str, list[float]] = {}
        for sk, pt in rf.items():
            frame_obj[sk] = [
                round(float((pt[0] - anchor_x) * scale), 4),
                round(float((pt[1] - floor_y) * scale), 4),
            ]
        out_frames.append(frame_obj)

    fps = round(1.0 / max(frame_time, 1e-4), 2)
    return {
        "schemaVersion": "0.1.0",
        "source": bvh_path.name,
        "fps": fps,
        "frameCount": len(out_frames),
        "mappedJoints": list(mapping.keys()),
        "frames": out_frames,
    }


def generate_sample_walk_bvh(path: Path, frame_count: int = 36, fps: int = 24) -> Path:
    """Generate a clean 15-joint humanoid walk-cycle BVH file for offline pipeline testing."""
    header = """HIERARCHY
ROOT Hips
{
    OFFSET 0.0 95.0 0.0
    CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
    JOINT LowerBack
    {
        OFFSET 0.0 16.0 0.0
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT Spine1
        {
            OFFSET 0.0 18.0 0.0
            CHANNELS 3 Zrotation Xrotation Yrotation
            JOINT Neck
            {
                OFFSET 0.0 16.0 0.0
                CHANNELS 3 Zrotation Xrotation Yrotation
                JOINT Head
                {
                    OFFSET 0.0 12.0 0.0
                    CHANNELS 3 Zrotation Xrotation Yrotation
                    End Site
                    {
                        OFFSET 0.0 14.0 0.0
                    }
                }
            }
            JOINT LeftArm
            {
                OFFSET 0.0 12.0 4.0
                CHANNELS 3 Zrotation Xrotation Yrotation
                JOINT LeftForeArm
                {
                    OFFSET 0.0 -26.0 0.0
                    CHANNELS 3 Zrotation Xrotation Yrotation
                    JOINT LeftHand
                    {
                        OFFSET 0.0 -24.0 0.0
                        CHANNELS 3 Zrotation Xrotation Yrotation
                        End Site
                        {
                            OFFSET 0.0 -6.0 0.0
                        }
                    }
                }
            }
            JOINT RightArm
            {
                OFFSET 0.0 12.0 -4.0
                CHANNELS 3 Zrotation Xrotation Yrotation
                JOINT RightForeArm
                {
                    OFFSET 0.0 -26.0 0.0
                    CHANNELS 3 Zrotation Xrotation Yrotation
                    JOINT RightHand
                    {
                        OFFSET 0.0 -24.0 0.0
                        CHANNELS 3 Zrotation Xrotation Yrotation
                        End Site
                        {
                            OFFSET 0.0 -6.0 0.0
                        }
                    }
                }
            }
        }
    }
    JOINT LeftUpLeg
    {
        OFFSET 0.0 0.0 4.0
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT LeftLeg
        {
            OFFSET 0.0 -42.0 0.0
            CHANNELS 3 Zrotation Xrotation Yrotation
            JOINT LeftFoot
            {
                OFFSET 0.0 -42.0 0.0
                CHANNELS 3 Zrotation Xrotation Yrotation
                End Site
                {
                    OFFSET 10.0 -4.0 0.0
                }
            }
        }
    }
    JOINT RightUpLeg
    {
        OFFSET 0.0 0.0 -4.0
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT RightLeg
        {
            OFFSET 0.0 -42.0 0.0
            CHANNELS 3 Zrotation Xrotation Yrotation
            JOINT RightFoot
            {
                OFFSET 0.0 -42.0 0.0
                CHANNELS 3 Zrotation Xrotation Yrotation
                End Site
                {
                    OFFSET 10.0 -4.0 0.0
                }
            }
        }
    }
}
MOTION
Frames: """ + str(frame_count) + "\nFrame Time: " + f"{1.0/fps:.6f}\n"

    rows = []
    for i in range(frame_count):
        ph = (i / frame_count) * math.tau
        bob = abs(math.sin(ph)) * 5.0
        hip_z = -6.0
        spine_z = -4.0 + math.sin(ph * 2) * 2.0
        l_thigh = math.sin(ph) * 28.0
        l_knee = -max(0.0, math.cos(ph)) * 42.0 - 6.0
        r_thigh = math.sin(ph + math.pi) * 28.0
        r_knee = -max(0.0, math.cos(ph + math.pi)) * 42.0 - 6.0
        l_arm = -math.sin(ph) * 24.0
        l_elbow = 18.0 + max(0.0, -math.sin(ph)) * 18.0
        r_arm = -math.sin(ph + math.pi) * 24.0
        r_elbow = 18.0 + max(0.0, -math.sin(ph + math.pi)) * 18.0

        # Order matches channel declarations above:
        vals = [
            0.0, 92.0 + bob, 0.0, hip_z, 0.0, 0.0,
            spine_z, 0.0, 0.0,
            -2.0, 0.0, 0.0,
            0.0, 0.0, 0.0,
            2.0, 0.0, 0.0,
            l_arm, 0.0, 0.0, l_elbow, 0.0, 0.0, 0.0, 0.0, 0.0,
            r_arm, 0.0, 0.0, r_elbow, 0.0, 0.0, 0.0, 0.0, 0.0,
            l_thigh, 0.0, 0.0, l_knee, 0.0, 0.0, 0.0, 0.0, 0.0,
            r_thigh, 0.0, 0.0, r_knee, 0.0, 0.0, 0.0, 0.0, 0.0,
        ]
        rows.append(" ".join(f"{v:.3f}" for v in vals))

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(header + "\n".join(rows) + "\n", encoding="utf-8")
    return path


def convert_bvh_to_stickit_3d(bvh_path: Path) -> dict:
    """Export native 3D Euler joint rotations (radians) for stick-it packages/engine-3d/ `bvh_3d` playback."""
    joints, frame_time, frames = parse_bvh(bvh_path.read_text(encoding="utf-8"))
    if len(frames) == 0:
        raise ValueError(f"No motion frames found in {bvh_path}")

    bvh_names = [j.name for j in joints if not j.is_end_site]
    by_name = {j.name: j for j in joints}
    mapping = {sk: _match_joint(bvh_names, aliases) for sk, aliases in STICKIT_JOINT_MAP.items()}
    mapping = {k: v for k, v in mapping.items() if v is not None}

    out_frames: list[dict[str, list[float]]] = []
    for fv in frames:
        fo: dict[str, list[float]] = {}
        for sk, jname in mapping.items():
            j = by_name[jname]
            rx = ry = rz = 0.0
            for c_idx, ch in enumerate(j.channels):
                val = float(fv[j.channel_start + c_idx])
                if ch == "Xrotation":
                    rx = math.radians(val)
                elif ch == "Yrotation":
                    ry = math.radians(val)
                elif ch == "Zrotation":
                    rz = math.radians(val)
            fo[sk] = [round(rx, 4), round(ry, 4), round(rz, 4)]
        out_frames.append(fo)

    fps = round(1.0 / max(frame_time, 1e-4), 2)
    return {
        "schemaVersion": "2.1.0",
        "mode": "3d",
        "source": bvh_path.name,
        "fps": fps,
        "frameCount": len(out_frames),
        "mappedJoints": list(mapping.keys()),
        "frames": out_frames,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert BVH motion capture to stick-it 2D or 3D JSON clip.")
    parser.add_argument("bvh", nargs="?", type=Path, help="Input .bvh file path.")
    parser.add_argument("--generate-sample", type=Path, help="Generate a sample walk-cycle .bvh file and convert it.")
    parser.add_argument("--out", type=Path, required=True, help="Output stick-it clip JSON path.")
    parser.add_argument("--yaw", type=float, default=0.0, help="Camera yaw rotation in degrees before projecting to 2D.")
    parser.add_argument("--mode", choices=["2d", "3d"], default="2d", help="Export 2D projected joints or native 3D Euler rotations (`bvh_3d`).")
    args = parser.parse_args()

    src = args.bvh
    if args.generate_sample:
        src = generate_sample_walk_bvh(args.generate_sample)
        print(f"Generated sample BVH: {src}")
    if not src:
        parser.error("Provide an input .bvh file or --generate-sample <path>.")

    clip = convert_bvh_to_stickit_3d(src) if args.mode == "3d" else convert_bvh_to_stickit(src, yaw_deg=args.yaw)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(clip, indent=2), encoding="utf-8")
    print(f"Converted {clip['frameCount']} {args.mode.upper()} frames ({len(clip['mappedJoints'])} joints) -> {args.out}")


if __name__ == "__main__":
    main()
