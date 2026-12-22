#!/usr/bin/env python3
"""Import any CC0/MIT/CC-BY SVG icon (Kenney, Lucide, Game-Icons, SVG Repo) into a stick-it asset JSON.

Usage:
  python scripts/import_svg_asset.py my_icon.svg --id shield_icon --size 90 --out asset.json \
      --license "CC0" --source "https://kenney.nl" --credits credits.json
"""

from __future__ import annotations

import argparse
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path


def _parse_viewbox(root: ET.Element) -> tuple[float, float, float, float]:
    vb = root.attrib.get("viewBox")
    if vb:
        nums = [float(x) for x in re.split(r"[\s,]+", vb.strip()) if x]
        if len(nums) == 4:
            return nums[0], nums[1], nums[2], nums[3]
    w = float(re.sub(r"[^0-9.]", "", root.attrib.get("width", "100")) or 100)
    h = float(re.sub(r"[^0-9.]", "", root.attrib.get("height", "100")) or 100)
    return 0.0, 0.0, w, h


def svg_to_stickit_asset(svg_path: Path, asset_id: str, target_size: float = 80.0, fill: str = "#e2e8f0", stroke: str | None = None) -> dict:
    tree = ET.parse(svg_path)
    root = tree.getroot()
    vx, vy, vw, vh = _parse_viewbox(root)
    scale = target_size / max(1e-4, max(vw, vh))
    cx, cy = vx + vw * 0.5, vy + vh * 0.5

    children = []
    for elem in root.iter():
        tag = elem.tag.split("}")[-1]
        if tag == "path" and elem.attrib.get("d"):
            node = {
                "type": "svg_path",
                "d": elem.attrib["d"],
                "fill": elem.attrib.get("fill") if elem.attrib.get("fill") not in (None, "none", "currentColor") else fill,
            }
            if stroke or (elem.attrib.get("stroke") and elem.attrib.get("stroke") != "none"):
                node["stroke"] = stroke or elem.attrib.get("stroke")
                node["strokeWidth"] = float(re.sub(r"[^0-9.]", "", elem.attrib.get("stroke-width", "2")) or 2)
            children.append(node)

    return {
        "id": asset_id,
        "type": "group",
        "children": [
            {
                "type": "group",
                "scaleX": round(scale, 5),
                "scaleY": round(scale, 5),
                "x": round(-cx * scale, 3),
                "y": round(-cy * scale, 3),
                "children": children,
            }
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert an SVG icon into a stick-it primitive asset JSON.")
    parser.add_argument("svg", type=Path, help="Input .svg file path.")
    parser.add_argument("--id", required=True, help="Asset ID.")
    parser.add_argument("--size", type=float, default=80.0, help="Target max width/height in px.")
    parser.add_argument("--fill", default="#e2e8f0", help="Default fill color.")
    parser.add_argument("--stroke", default=None, help="Optional stroke color.")
    parser.add_argument("--out", type=Path, required=True, help="Output JSON path.")
    parser.add_argument("--license", default="Unknown", help="License label (e.g. CC0, MIT, CC-BY-3.0).")
    parser.add_argument("--source", default="", help="Source URL or creator name.")
    parser.add_argument("--credits", type=Path, default=None, help="Optional credits.json file to append provenance.")
    args = parser.parse_args()

    asset = svg_to_stickit_asset(args.svg, args.id, target_size=args.size, fill=args.fill, stroke=args.stroke)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({args.id: asset}, indent=2), encoding="utf-8")
    print(f"Imported SVG asset '{args.id}' ({len(asset['children'][0]['children'])} path(s)) -> {args.out}")

    if args.credits:
        existing = json.loads(args.credits.read_text(encoding="utf-8")) if args.credits.exists() else []
        existing.append({"asset": args.id, "file": args.svg.name, "license": args.license, "source": args.source})
        args.credits.parent.mkdir(parents=True, exist_ok=True)
        args.credits.write_text(json.dumps(existing, indent=2), encoding="utf-8")
        print(f"Updated credits log: {args.credits}")


if __name__ == "__main__":
    main()
