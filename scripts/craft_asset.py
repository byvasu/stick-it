#!/usr/bin/env python3
"""stick-it v3.0 — Parametric 3D Asset Crafter (builds watertight GLB via optional manifold3d/trimesh
or reusable compound JSON recipes, plus prints reference & grounding metadata).

Usage:
  python scripts/craft_asset.py --preset wheeled_chassis --out assets/my_car.json
  python scripts/craft_asset.py --preset beveled_box --size 2 1 1 --out assets/crate.glb
  python scripts/craft_asset.py --list-presets
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

PRESETS = {
    "beveled_box": {"type": "beveled_box", "size": [1.2, 0.8, 1.0], "bevel": 0.08, "color": "#475569", "solid": True},
    "wheeled_chassis": {"type": "wheeled_chassis", "length": 4.2, "width": 1.85, "wheelRadius": 0.34, "color": "#2563eb", "solid": True},
    "framed_opening": {"type": "framed_opening", "width": 1.5, "height": 2.4, "depth": 0.28, "doorMode": "hinge", "openAngleDeg": 88, "solid": True},
    "tiered_canopy": {"type": "tiered_canopy", "height": 3.8, "clusters": 7, "solid": True},
    "shelving_rack": {"type": "shelving_rack", "width": 2.6, "height": 2.2, "depth": 0.65, "shelves": 4, "solid": True},
    "bottle_lathe": {"type": "bottle_lathe", "scale": 1.0, "color": "#38bdf8", "labelColor": "#0ea5e9", "solid": False},
    "street_lamp": {"type": "street_lamp", "height": 4.6, "glowColor": "#fef08a", "solid": True},
}


def try_export_manifold_glb(preset: str, out_path: Path, size: list[float] | None = None) -> bool:
    """Optional watertight CSG export via manifold3d + trimesh when installed."""
    try:
        import manifold3d as m3d
        import trimesh
    except ImportError:
        return False

    if preset == "beveled_box":
        sx, sy, sz = size or [1.2, 0.8, 1.0]
        solid = m3d.Manifold.cube([sx, sy, sz], center=True)
        hole = m3d.Manifold.cylinder(sy + 0.2, min(sx, sz) * 0.18).rotate([90, 0, 0])
        m = (solid - hole).to_mesh()
        mesh = trimesh.Trimesh(vertices=m.vert_properties[:, :3], faces=m.tri_verts)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        mesh.export(str(out_path))
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Craft parametric reusable stick-it v3.0 3D asset recipes or CSG GLB meshes.")
    parser.add_argument("--list-presets", action="store_true")
    parser.add_argument("--preset", choices=list(PRESETS.keys()), default="beveled_box")
    parser.add_argument("--id", default=None, help="Asset ID.")
    parser.add_argument("--color", default=None)
    parser.add_argument("--size", type=float, nargs=3, default=None)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    if args.list_presets:
        for k, v in PRESETS.items():
            print(f"- {k}: {v}")
        return 0

    if not args.out:
        parser.error("--out is required unless --list-presets is set.")

    out_path = args.out.resolve()
    if out_path.suffix.lower() == ".glb":
        if try_export_manifold_glb(args.preset, out_path, args.size):
            print(f"Exported watertight CSG GLB via manifold3d/trimesh -> {out_path}")
            return 0
        print("NOTE: manifold3d/trimesh not installed; emit JSON compound recipe instead (or install: pip install manifold3d trimesh).")
        out_path = out_path.with_suffix(".json")

    recipe = dict(PRESETS[args.preset])
    if args.id:
        recipe["id"] = args.id
    if args.color:
        recipe["color"] = args.color
    if args.size and args.preset == "beveled_box":
        recipe["size"] = args.size
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(recipe, indent=2), encoding="utf-8")
    print(f"Wrote compound asset recipe -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
