# Unreal/Blender-Grade Production Pipeline (`stick-it v3.0`)

Why naive AI-generated animation videos look fake:
1. **Sliding feet ("moonwalking"):** Translating an actor with `lerp(a, b, u)` while running a fixed-frequency `sin()` leg loop ignores real stride length `ds/dt`.
2. **Interpenetration ("ghosting"):** Actors walk straight through closed doors, cars, walls, and each other because visuals and colliders are disconnected.
3. **Boxy primitive silhouettes:** Rendering bare boxes as cars, bare cones as trees, and flat rectangles as shelves looks unfinished.
4. **Point-only QA lies:** Checking only `hand_gap == 0` at one timestamp misses planted foot drift, body overlap, and cameras clipping inside walls/heads.
5. **Ignoring host GPUs:** Defaulting to CPU SwiftShader leaves real NVIDIA/Intel/AMD/Metal GPUs idle.

`stick-it v3.0` solves all five structurally across both 2D and 3D:

## Stage 0 — Hardware Probe (`scripts/hardware.py`)
Always run `python scripts/hardware.py` first. The renderer automatically selects:
- **WebGL backend:** `hardware-d3d11` (Windows), `hardware-metal` (macOS), `hardware-vulkan-gl` (Linux), with automatic `software-swiftshader` fallback.
- **FFmpeg encoder:** `h264_nvenc` → `h264_qsv` → `h264_amf` → `h264_videotoolbox` → `libx264` fallback.
- **Parallel batching:** RAM/VRAM-safe worker count (e.g. `2` workers on 8 GB RAM / 2 GB MX250; up to `4` on larger workstations) with interleaved frame striding and fast JPEG capture.

## Stage 1 — Reference & Compound Asset Crafting
Never drop raw boxes/cones as hero props. Compose reusable multi-part templates first (`packages/engine-3d/asset_builder3d.js`, `scripts/craft_asset.py`):
- `wheeled_chassis` (contoured body, cabin glazing, bumpers, lights, 4 spoked wheels flush at `y = 0`)
- `framed_opening` (separate jambs/header/threshold + articulated hinged/sliding door panel)
- `shelving_rack` (uprights, decks, varied stocked items)
- `tiered_canopy` (branching trunk + clustered foliage)
- `bottle_lathe` (closed lathe profile, label band, cap)
- `street_lamp` (plinth, curved gooseneck, hood, luminaire)
- `beveled_box` (chamfered prism) + surface maps (`asphalt`, `wood_planks`, `brushed_metal`, `tile_grid`)

Optional higher-precision backends when installed:
- **`manifold3d` + `trimesh`** — watertight CSG Boolean `.glb` exports (`scripts/craft_asset.py --out foo.glb`).
- **CC0 `.glb` kits** — Quaternius, Kenney Assets, Poly Pizza.
- **MuJoCo / PyBullet** — articulated robotics/grasp physics pre-bake.
- **Blender (`bpy`)** — sculpted offline assets & bakes.

## Stage 2 — Single Source of Truth Colliders & Door Hinges
Tag solid stage props with `"solid": true`. `stage3d.js` auto-computes world-space `THREE.Box3` AABBs straight from the rendered meshes — visuals and collision bounds can never drift apart. Articulated `framed_opening` doors dynamically release their collision panel only when `openFrac > 0.55`.

## Stage 3 — Zero-Slide Root-Motion Locomotion & Single-Owner Props
- Use **`motion: "walk_ik"`** or **`"run_ik"`** instead of `walk`/`run` with linear sliding! `prebakeFootLockedGait3D()` / `prebakeFootLockedGait2D()` derives speed from `ds/dt`, locks planted stance feet mathematically to world `(x, groundY, z)`, and solves exact 2-bone analytical leg IK every frame.
- Use **`props[].ownership[]`** for single-owner parent transfer (`world` → `actorA.hand_r` → `actorB.hand_r`) so held/handed-off objects never float or double-render.

## Stage 4 — Hard Automated QA Gates (`--strict-qa`)
Every render checks **all 7 gates** before delivery:
1. **`footSlide`** (`≤ 0.035m` max stance drift)
2. **`interpenetration`** (`≤ 0.045m` actor↔actor and actor↔solid prop overlap)
3. **`cameraOcclusion`** (slab raycast from camera lens to look target catching walls/heads)
4. **`groundContact`** (actor feet vs supporting surface)
5. **`contacts`** (`contactEvents[]` exact distance tolerance)
6. **`axis180`** (180° rule camera flips)
7. **`frustum`** (focus actor head clipping / off-frame checks)
