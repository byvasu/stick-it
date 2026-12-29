#!/usr/bin/env python3
"""Contract & schema validator for stick-it.

Run before every commit or release:
  python scripts/validate.py

Verifies:
  - All JSON files across dump/, schemas/, examples/, and plugin manifests parse cleanly.
  - Every primitive family listed in dump/primitives/registry-index.json exists and declares schemaVersion.
  - Every example scene satisfies required top-level fields.
  - Key engine & script files exist.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> int:
    errors: list[str] = []

    # 1. Parse all JSON files (including dot-plugin manifests)
    json_files = list(ROOT.rglob("*.json"))
    json_files = [p for p in json_files if ".venv" not in p.parts and "stick-it-output" not in p.parts and "node_modules" not in p.parts]
    for p in sorted(json_files):
        try:
            load_json(p)
        except Exception as exc:
            errors.append(f"Invalid JSON: {p.relative_to(ROOT)} ({exc})")

    # 2. Verify primitive registry integrity
    reg_path = ROOT / "dump" / "primitives" / "registry-index.json"
    if not reg_path.exists():
        errors.append("Missing dump/primitives/registry-index.json")
    else:
        reg = load_json(reg_path)
        for fam in reg.get("families", []):
            fp = ROOT / fam["path"]
            if not fp.exists():
                errors.append(f"Missing primitive family file: {fam['path']}")
            else:
                data = load_json(fp)
                if "schemaVersion" not in data:
                    errors.append(f"Missing schemaVersion in {fam['path']}")

    # 3. Verify example scenes have required fields (supports both 2D and 3D mode!)
    for sp in sorted((ROOT / "examples").glob("*.json")):
        sc = load_json(sp)
        if sc.get("mode") == "3d":
            for key in ("schemaVersion", "meta", "stage", "cameras"):
                if key not in sc:
                    errors.append(f"3D example scene {sp.name} missing required field '{key}'")
            if "edit" not in sc and "acts" not in sc:
                errors.append(f"3D example scene {sp.name} must define 'edit' or 'acts'")
        else:
            for key in ("schemaVersion", "meta", "shots"):
                if key not in sc:
                    errors.append(f"Example scene {sp.name} missing required field '{key}'")
            if not sc.get("actors") and not sc.get("actorGroups"):
                errors.append(f"Example scene {sp.name} must define 'actors' or 'actorGroups'")

    # 4. Verify core runtime files exist
    for rel in [
        "packages/engine/math.js",
        "packages/engine/rig.js",
        "packages/engine/motions.js",
        "packages/engine/primitives.js",
        "packages/engine/dynamics.js",
        "packages/engine/worlds.js",
        "packages/engine/effects.js",
        "packages/engine/camera.js",
        "packages/engine/renderer.js",
        "packages/engine/visuals.js",
        "packages/engine/lighting2d.js",
        "packages/engine/player.html",
        "packages/engine-3d/procedural_pbr.js",
        "packages/engine-3d/postfx3d.js",
        "packages/engine-3d/reflections.js",
        "packages/engine-3d/asset_builder3d.js",
        "packages/engine-3d/env_dresser3d.js",
        "packages/engine-3d/stage3d.js",
        "scripts/foley_synth.py",
        "scripts/audio_analyzer.py",
        "scripts/audio_mixer.py",
        "scripts/visual_critic.py",
        "scripts/scene_pipeline.py",
        "scripts/bvh_to_stickit.py",
        "scripts/render.py",
        "scripts/render_3d.py",
        "docs/extending-stick-it.md",
    ]:
        if not (ROOT / rel).exists():
            errors.append(f"Missing required runtime file: {rel}")

    if errors:
        print(f"FAIL ({len(errors)} error(s)):")
        for e in errors:
            print(f"  - {e}")
        return 1

    print(f"OK: {len(json_files)} JSON files, primitive registry, examples & core runtime verified.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
