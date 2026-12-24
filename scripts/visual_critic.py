#!/usr/bin/env python3
"""stick-it v4.0 — Automated Visual-Gap, Empty-Void & Box-Primitive Critic.

Inspects BOTH the declarative scene JSON AND the rendered frames so the agent never ignores:
  1. Barren empty desert/void backgrounds (high fraction of zero-detail lower-frame tiles!)
  2. Giant untextured flat primitive boxes/walls (e.g. naked 190m brown rectangles!)
  3. Black or washed-out opening/closing frames (e.g. dip_black leaving frame 0 pitch black!)
  4. Flat low-contrast lighting or missing midground set dressing

Outputs machine- & LLM-actionable `gapFindings[]` and `prescribedFixes[]` for agile per-scene iteration!
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

RICH_ARCHETYPES = {
    "urban_street_corridor",
    "building_facade",
    "highway_jersey_barrier",
    "motorcycle_cruiser",
    "utility_suv",
    "freight_semi_truck",
    "tactical_charge",
    "wheeled_chassis",
    "framed_opening",
    "tiered_canopy",
    "shelving_rack",
    "bottle_lathe",
    "street_lamp",
    "beveled_box",
    "terrain_ground",
    "water_body",
    "horizon_hills",
    "distant_skyline",
    "road_strip",
    "shrub_cluster",
    "ambient_motes",
}


def audit_scene_json_richness(scene: dict) -> dict:
    """Detect primitive laziness, oversized naked boxes, and missing living-world depth layers in JSON."""
    findings: list[str] = []
    fixes: list[str] = []

    if scene.get("mode") != "3d":
        return {"ok": True, "findings": [], "prescribedFixes": [], "richNodeCount": 0, "rawBoxCount": 0}

    stage = scene.get("stage") or {}
    nodes = stage.get("nodes") or []
    rich_count = 0
    raw_box_count = 0
    oversized_plain_boxes: list[str] = []
    has_ground = False
    has_midground_arch = False

    def walk(n_list: list[dict], depth: int = 0) -> None:
        nonlocal rich_count, raw_box_count, has_ground, has_midground_arch
        for n in n_list:
            ntype = n.get("type", "")
            if ntype in RICH_ARCHETYPES:
                rich_count += 1
            if ntype in ("terrain_ground", "road_strip", "water_body"):
                has_ground = True
            if ntype in ("urban_street_corridor", "building_facade", "tiered_canopy", "shelving_rack", "shrub_cluster"):
                has_midground_arch = True
            if ntype == "distant_skyline":
                rad = float(n.get("radius", 30))
                if rad > 75 and not has_midground_arch:
                    findings.append(
                        f"distant_skyline radius={rad}m leaves a huge empty barren void around the street/stage."
                    )
                    fixes.append(
                        "Add `urban_street_corridor` or `building_facade` rows at offsetZ = 10..18m and bring `distant_skyline` radius to 32..55m."
                    )
            if ntype == "box" and depth == 0:
                raw_box_count += 1
                sz = n.get("size") or [1, 1, 1]
                if max(sz) >= 16.0 and not n.get("surface") and not n.get("texture"):
                    oversized_plain_boxes.append(f"{n.get('id', 'box')}{sz}")
            if ntype == "group" and n.get("children"):
                if len(n["children"]) >= 4:
                    rich_count += 1
                    has_midground_arch = True
                walk(n["children"], depth + 1)

    walk(nodes, 0)

    if not stage.get("skyDome"):
        findings.append("Stage is missing `stage.skyDome` painted atmospheric sky + IBL horizon.")
        fixes.append("Add `stage.skyDome` with top/mid/horizon colors, clouds, and horizon glow.")
    if not has_ground:
        findings.append("Stage is missing a procedural `terrain_ground` / `road_strip` / `water_body` base.")
        fixes.append("Add `terrain_ground` (`asphalt`, `grass`, `cobblestone`, `concrete`, or `sand`) instead of bare voids.")
    if not has_midground_arch:
        findings.append("Stage lacks midground architecture/foliage (`urban_street_corridor`, `building_facade`, `tiered_canopy`, or multi-part groups).")
        fixes.append("Populate midground depth planes (`z = ±8..24m`) with `urban_street_corridor`, `building_facade`, `tiered_canopy`, and `shrub_cluster`.")
    if oversized_plain_boxes:
        findings.append(f"Oversized bare top-level box primitive(s) detected: {', '.join(oversized_plain_boxes[:4])}.")
        fixes.append("Replace giant bare boxes with `building_facade`, `urban_street_corridor`, or `beveled_box` with explicit `surface` (`sandstone`/`brick_wall`/`concrete`).")

    return {
        "ok": len(findings) == 0,
        "richNodeCount": rich_count,
        "rawTopLevelBoxCount": raw_box_count,
        "findings": findings,
        "prescribedFixes": fixes,
    }


def _analyze_single_frame(img_path: Path, letterbox: bool = True) -> dict:
    arr = np.asarray(Image.open(img_path).convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    # Strip top/bottom 8.5% letterbox bars so black cinema bars never skew active picture analysis!
    y0 = int(round(h * 0.09)) if letterbox else 0
    y1 = int(round(h * 0.91)) if letterbox else h
    crop = arr[y0:y1, :, :]
    ch, cw, _ = crop.shape

    luma = 0.299 * crop[:, :, 0] + 0.587 * crop[:, :, 1] + 0.114 * crop[:, :, 2]
    mean_luma = float(np.mean(luma))
    std_luma = float(np.std(luma))

    # Fast Sobel / finite-difference edge energy
    gx = np.abs(luma[:, 2:] - luma[:, :-2])
    gy = np.abs(luma[2:, :] - luma[:-2, :])
    edge_map = 0.5 * (gx[1:-1, :] + gy[:, 1:-1])
    mean_edge = float(np.mean(edge_map))

    # 16 x 9 tile grid over active picture: measure lower-two-thirds (rows 3..8) flat-void ratio!
    rows, cols = 9, 16
    eh, ew = edge_map.shape
    rh, rw = max(1, eh // rows), max(1, ew // cols)
    lower_total = 0
    lower_flat = 0
    for r in range(3, rows):
        for c in range(cols):
            tile_e = edge_map[r * rh : (r + 1) * rh, c * rw : (c + 1) * rw]
            tile_c = crop[r * rh : (r + 1) * rh, c * rw : (c + 1) * rw]
            if tile_e.size == 0:
                continue
            lower_total += 1
            # A tile is "flat/barren/box-slab" if it has near-zero local gradient AND tiny color variance
            t_edge = float(np.mean(tile_e))
            t_std = float(np.mean(np.std(tile_c, axis=(0, 1))))
            if t_edge < 2.3 and t_std < 5.2:
                lower_flat += 1

    flat_lower_ratio = lower_flat / max(1, lower_total)
    hi_pct = float(np.percentile(luma, 98))
    lo_pct = float(np.percentile(luma, 5))

    return {
        "frame": img_path.name,
        "meanLuma": round(mean_luma, 2),
        "contrastStd": round(std_luma, 2),
        "meanEdgeEnergy": round(mean_edge, 2),
        "flatLowerVoidRatio": round(flat_lower_ratio, 3),
        "tonalSpanP98MinusP05": round(hi_pct - lo_pct, 2),
        "isBlackOrBlank": bool(mean_luma < 10.5 or std_luma < 7.5),
    }


def audit_rendered_frames(
    frame_paths: list[Path],
    fps: int = 24,
    letterbox: bool = True,
    sample_count: int = 10,
) -> dict:
    """Analyze sampled rendered frames for black frames, barren desert voids, and flat untextured box walls."""
    if not frame_paths:
        return {"ok": False, "findings": ["No rendered frames found."], "prescribedFixes": ["Render frames first."]}

    n = len(frame_paths)
    idxs = sorted({0, n - 1, *[min(n - 1, int(round(k * (n - 1) / max(1, sample_count - 1)))) for k in range(sample_count)]})
    metrics = []
    for idx in idxs:
        m = _analyze_single_frame(frame_paths[idx], letterbox=letterbox)
        m["frameIndex"] = idx
        m["timeSec"] = round(idx / max(1, fps), 2)
        metrics.append(m)

    findings: list[str] = []
    fixes: list[str] = []

    black_frames = [m for m in metrics if m["isBlackOrBlank"]]
    if black_frames:
        ts_list = ", ".join(f"{m['frame']}(t={m['timeSec']}s)" for m in black_frames[:4])
        findings.append(f"Black or blank frame(s) detected: {ts_list}.")
        fixes.append("Remove `dip_black` on opening/closing frames or ensure camera/lights illuminate t=0 and t=end.")

    high_void = [m for m in metrics if not m["isBlackOrBlank"] and m["flatLowerVoidRatio"] > 0.62]
    if high_void:
        worst = max(high_void, key=lambda x: x["flatLowerVoidRatio"])
        findings.append(
            f"High flat/empty visual void ({worst['flatLowerVoidRatio']*100:.0f}% low-detail lower-frame tiles) at t={worst['timeSec']}s ({worst['frame']})."
        )
        fixes.append(
            f"At t={worst['timeSec']}s: fill empty street/ground/wall space with `urban_street_corridor`, `building_facade`, `shrub_cluster`, `tiered_canopy`, PBR `surface` normal/roughness maps, or tighten camera focalLengthMm so subject & architecture fill the frame!"
        )

    avg_edge = float(np.mean([m["meanEdgeEnergy"] for m in metrics if not m["isBlackOrBlank"]] or [0.0]))
    if avg_edge < 3.4 and not black_frames:
        findings.append(f"Scene has very low visual texture/edge detail (meanEdgeEnergy={avg_edge:.2f} < 3.4).")
        fixes.append("Enable procedural PBR surfaces (`brick_wall`, `sandstone`, `asphalt`, `cobblestone`), SSAO, and compound multi-part props instead of smooth bare primitives.")

    avg_span = float(np.mean([m["tonalSpanP98MinusP05"] for m in metrics if not m["isBlackOrBlank"]] or [0.0]))
    if avg_span < 55.0 and not black_frames:
        findings.append(f"Flat murky tonal dynamic range (P98-P05={avg_span:.1f} < 55). Lighting lacks key-to-fill contrast or specular IBL highlights.")
        fixes.append("Add key directional sun + rim light + HDR emissive accents (`lanterns`/`headlamps`/`windows`) with ACES Filmic exposure ~1.08.")

    return {
        "ok": len(findings) == 0,
        "averageEdgeEnergy": round(avg_edge, 2),
        "averageFlatLowerVoidRatio": round(float(np.mean([m["flatLowerVoidRatio"] for m in metrics])), 3),
        "averageTonalSpan": round(avg_span, 2),
        "sampledFrames": metrics,
        "findings": findings,
        "prescribedFixes": fixes,
    }


def critique_scene_bundle(scene_json_path: Path, frames_dir: Path) -> dict:
    scene = json.loads(scene_json_path.read_text(encoding="utf-8"))
    fps = int(scene.get("meta", {}).get("fps", 24))
    letterbox = scene.get("meta", {}).get("letterbox", True) is not False

    json_audit = audit_scene_json_richness(scene)
    frames = sorted(list(frames_dir.glob("frame_*.jpg")) + list(frames_dir.glob("frame_*.png")))
    frame_audit = audit_rendered_frames(frames, fps=fps, letterbox=letterbox)

    all_findings = json_audit["findings"] + frame_audit["findings"]
    all_fixes = list(dict.fromkeys(json_audit["prescribedFixes"] + frame_audit["prescribedFixes"]))

    return {
        "ok": json_audit["ok"] and frame_audit["ok"],
        "sceneJsonAudit": json_audit,
        "renderedFrameAudit": frame_audit,
        "gapFindings": all_findings,
        "prescribedFixes": all_fixes,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Run visual-gap, empty-void & box-primitive critique on a rendered stick-it scene.")
    ap.add_argument("scene", type=Path, help="Path to scene JSON.")
    ap.add_argument("--frames", type=Path, required=True, help="Directory containing rendered frame_*.jpg / frame_*.png.")
    ap.add_argument("--out", type=Path, default=None, help="Optional output JSON path.")
    args = ap.parse_args()

    rep = critique_scene_bundle(args.scene, args.frames)
    txt = json.dumps(rep, indent=2)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(txt, encoding="utf-8")
        print(f"Visual Critique ({'PASS' if rep['ok'] else 'GAPS FOUND'}) -> {args.out}")
    else:
        print(txt)
    return 0 if rep["ok"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
