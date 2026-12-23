---
name: stick-it
description: Create cinematic 2D or true 3D stick-figure videos (MP4), looping GIFs, or stills/posters (PNG) for ANY scenario — sports, rallies, commercials, press conferences, explainers, comedy, tutorials, or action — from a plain natural-language prompt, no slash command required. Enforces compound procedural assets, zero-slide foot-locked IK locomotion, real solid-volume collision & camera-occlusion QA, film continuity, and automatic GPU/parallel batch rendering.
---

# stick-it (v3.0 — Unreal/Blender-Grade Asset Crafting, Zero-Slide IK, Collision QA & GPU Batching)

Turn **any** prompt into a **cinematic, physically grounded 2D or 3D stick-figure video (MP4), looping GIF, or PNG poster** — **without writing sloppy 100 KB one-off HTML scripts!**

## Mandatory 6-Stage Production Pipeline (Read `docs/unreal-grade-pipeline.md`)

1. **Stage 0 — Probe Hardware First:**
   - Run `python scripts/hardware.py` to detect GPU (NVIDIA/Intel/AMD/Metal), VRAM, CPU threads, RAM, and FFmpeg hardware encoders (`h264_nvenc` / `h264_qsv` / `h264_amf` / `libx264`).
   - `scripts/render_3d.py` automatically selects hardware WebGL (`--gpu auto`), RAM-safe parallel workers (`--workers auto`), and hardware encoding (`--encoder auto`).
2. **Stage 1 — Living World Set Dressing & Compound Assets (NO Grids, NO Bare Boxes/Cones!):**
   - **Read `docs/cinematic-set-dressing-and-framing.md`!** NEVER leave a bare wireframe grid void around a story scene — reserve `grid` strictly for sci-fi/math explainers.
   - Layer **3 depth planes (Ghibli rule)**: tactile FG edge/curb/frame, crisp MG action, and inhabited BG (`terrain_ground` with `asphalt`/`grass`/`concrete`/`sand`/`stone`, `painted skyDome` with `clouds`/`stars`, `horizon_hills`, `distant_skyline` with lit windows, `road_strip`, `shrub_cluster`, and soft `ambient_motes`).
   - Add **obvious real-world context** automatically (curbs, neighboring lit buildings, shrubs, lamps, road markings) even for short prompts.
   - Assemble hero props via `asset_builder3d.js` / `scripts/craft_asset.py` (`wheeled_chassis`, `framed_opening`, `shelving_rack`, `tiered_canopy`, `bottle_lathe`, `street_lamp`, `beveled_box`).
   - Optionally import CC0 `.glb` kits (Quaternius / Kenney) or watertight CSG meshes (`manifold3d` + `trimesh`).
3. **Stage 2 — Single World Stage & Solid Colliders:**
   - Tag every solid prop `"solid": true` so `stage3d.js` auto-computes exact `THREE.Box3` collision bounds straight from the rendered meshes.
   - Use `framed_opening` with `openEvents[]` so doors **actually swing/slide open** before characters walk through them!
   - Mode routing: default **`2d`** (`packages/engine/` + `scripts/render.py`) unless prompt mentions 3D, orbit, dolly, crane, multiple camera angles/POVs, or room/street depth → **`3d`** (`packages/engine-3d/` + `scripts/render_3d.py`).
4. **Stage 3 — Zero-Slide Locomotion, Contact & Prop Ownership:**
   - **NEVER slide actors with a fake sine loop!** Always use **`motion: "walk_ik"`** or **`"run_ik"`** (world-locked stance feet + exact 2-bone analytical leg IK in both 2D & 3D!).
   - Use **`props[].ownership[]`** for single-owner prop transfers (`world` → `actorA.hand_r` → `actorB.hand_r`).
   - Chain moving projectiles with `compileTrajectoryChain` / `solveBallisticFixedTime3D` (`C0` continuous).
5. **Stage 4 — Multi-POV Cameras, Frame-Density Ratios & Continuity:**
   - **Pixar framing density:** Hero should occupy **`25–40%`** frame height in wide shots, **`45–65%`** in medium shots, **`65–85%`** in close-ups — avoid tiny lost characters in vast empty voids!
   - Keep consecutive shots on the same side of `continuityAxis` (180° rule), use proper lenses (`24–28mm` wide, `35–50mm` story, `65–85mm` close-up), and verify clear sightlines (no wall/door/foreground-actor occlusion!).
6. **Stage 5 — GPU Render + Hard Automated QA Gate (`--strict-qa`):**
   - Run `scripts/render_3d.py <scene.json> --out <dir> --format mp4 --strict-qa` (or `scripts/render.py` for 2D).
   - Inspect `qa_report_3d.json` — verify **`footSlide.ok`**, **`interpenetration.ok`**, **`cameraOcclusion.ok`**, **`groundContact.ok`**, **`contacts.ok`**, **`axis180.ok`**, **`frustum.ok`** — AND visually inspect `qa_contact_sheet.png` + `poster.jpg` before delivering!

## Runtime Paths & User Audio / Dialogue

- `<stick-it-root>` = two levels up from `<skill-dir>`.
- `scripts/transcript_parser.py` parses `.txt` / `.srt` / JSON scripts into `dialogue[]` (speech bubbles + subtitle bars + `speak_pulse` + `.srt` export).
- `scripts/audio_mixer.py` mixes procedural CC0 foley with user `musicFile` (auto-ducked under dialogue), `voiceFile`, `dialogue[].audioFile`, and `extraClips[]`.
