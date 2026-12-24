# Changelog

All notable changes to `stick-it` are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [4.0.0] - 2026-12-24

- Added default ACES Filmic tone mapping, SSAO, HDR bloom, and environment lighting in 3D. Procedural surfaces use normal, roughness, and material AO maps.
- Added per-scene visual and audio checks, shader error reporting, material map coverage, and a separate assembly step that preserves each scene's opening frame.
- Added beat analysis for supplied music and music ducking under dialogue and sound effects.
- Added the Nightline and Press Conference videos with clickable thumbnails in the README.

## [3.2.0] - 2026-12-23
### Added
- **Living World Set Dressing (`packages/engine-3d/env_dresser3d.js`):** Eliminates sterile wireframe-grid voids with `terrain_ground` (`asphalt`/`grass`/`concrete`/`sand`/`stone`), `buildPaintedSkyDome()` (twilight/sunset gradients, stars, glowing horizon, soft clouds), `horizon_hills` (360° atmospheric ridges), `distant_skyline` (warm lit window grids), `road_strip` (asphalt + raised curbs + dashed stripes), `shrub_cluster`, and drifting `ambient_motes`.
- **Soft Glow Particle Sprites (`stage3d.js`):** Replaced hard square WebGL `PointsMaterial` bursts with soft radial-gradient additive glow sprites (`createSoftGlowSpriteTexture()`).
- **Ghibli/Shinkai/Pixar Set-Dressing & Framing Guide (`docs/cinematic-set-dressing-and-framing.md`):** 3-plane depth law, obvious-context checklist, Pixar character-to-frame ratios (`25–40%` wide / `45–65%` medium / `65–85%` close-up), intentional *Ma* vs accidental emptiness, and warm/cool color scripting — enforced in `skills/stick-it/SKILL.md`.
- **Showcase:** `examples/v32-3d-living-world.json` (zero bare grids, warm amber vs cool twilight, ALL 7/7 hard QA gates).

## [3.1.0] - 2026-12-23
### Fixed & Hardened
- **3D Foreground-Actor Camera Occlusion (`collision3d.js`, `stage3d.js`):** `auditCameraOcclusion()` now raycasts from camera lens to `focusActor.head` against **both** solid stage props **and** non-focus actor head/torso volumes (`actor_blocker`), catching shots where a foreground character blocks the speaker's face.
- **2D / 3D Motion Parity (`packages/engine/motions.js`):** Added `celebrate` (mapped to `evalVictoryBounce`), `idle`, `walk`, `run`, `walk_ik`, and `run_ik` aliases + footstep audio events.
- **2D Zero-Slide Foot-Locked IK (`packages/engine/renderer.js`, `player.html`, `scripts/render.py`):** Wired `prebakeFootLockedGait2D()` into `bakeScene()` for `walk_ik` / `run_ik` tracks and surfaced `engineQA.footSlide2D` in `qa_report.json`.
- **2D Scarf/Cloth `t=0` Gravity Pre-Warm (`packages/engine/renderer.js`):** Pre-warms every 2D `VerletChain` and `VerletCloth` 24 sub-steps before frame 0 so scarves/capes drape naturally on frame 0 instead of projecting horizontally.
- **2D `lower_third` + `dialogue[]` Auto-Stacking (`packages/engine/renderer.js`):** Automatically shifts `lower_third` chyrons to the top-left safe zone whenever a subtitle bar is active, preventing overlay crowding/overlap.
- **Tests:** Added foreground-actor occlusion & clear-OTS unit tests (`scripts/test_v3_locomotion_collision.mjs`, **35/35 total**).

## [3.0.0] - 2026-12-23
### Added
- **Compound Procedural 3D Asset Builder (`packages/engine-3d/asset_builder3d.js`, `scripts/craft_asset.py`):** Reusable multi-part beveled/contoured archetypes replacing bare boxes/cones — `beveled_box`, `wheeled_chassis` (glazed cabin, bumpers, lights, 4 spoked wheels at `y=0`), `framed_opening` (real jambs/header/threshold + articulated hinged/sliding door panel), `tiered_canopy`, `shelving_rack`, `bottle_lathe`, `street_lamp`, procedural PBR-lite surface maps (`asphalt`, `wood_planks`, `brushed_metal`, `tile_grid`), and optional watertight CSG `.glb` export via `manifold3d` + `trimesh`.
- **Zero-Slide Foot-Locked IK Locomotion (`packages/engine-3d/locomotion3d.js`, `packages/engine/locomotion2d.js`):** Stride-matched `walk_ik` / `run_ik` root-motion gait with mathematically world-locked stance feet + exact 2-bone analytical leg IK (zero moonwalking/skating) and single-owner `props[].ownership[]` handoffs.
- **Hard Spatial QA Gates (`packages/engine-3d/collision3d.js`, `--strict-qa`):** Auto-computed `THREE.Box3` mesh colliders (with dynamic door-open release) + hard `footSlide`, `interpenetration`, `cameraOcclusion` (slab raycast catching wall/head-blocked lenses), and `groundContact` checks.
- **Hardware Probe & GPU Batch Renderer (`scripts/hardware.py`, upgraded `scripts/render_3d.py`):** Auto-detects host GPU (`hardware-d3d11` / `metal` / `vulkan` vs `SwiftShader` fallback), probes working FFmpeg hardware encoders (`h264_nvenc` / `h264_qsv` / `h264_amf` / `libx264`), and runs RAM/VRAM-safe parallel Chromium worker batches (**4.7× faster** than CPU SwiftShader).
- **Docs, Catalog & Tests:** `docs/unreal-grade-pipeline.md`, `dump/primitives/asset-crafting.json` (13 families), rewritten 6-stage `skills/stick-it/SKILL.md`, 11 new v3.0 tests (`scripts/test_v3_locomotion_collision.mjs`, **34/34 total**), and `examples/v30-3d-grounded-showcase.json`.

## [2.1.0] - 2026-12-23
### Added
- **Full-Scale 3D Completion:** `extrude_poly`, `tube_path`, `lathe`, procedural canvas textures (`checker`, `stripes`, `stripes_horizontal`, `grid`), `hemisphere` & `spot` lights, sky dome gradient, static Rapier3D colliders (`stage.colliders[]`) + explicit `rapierStatus` audit, 3D VFX (`beam_3d`, `lightning_3d`, `particle_burst_3d`), active 3D `lookAt` head constraints, pre-baked **3D Verlet cloth** capes/scarves (`actor.cloth`), native **3D BVH playback** (`bvh_3d` via `scripts/bvh_to_stickit.py --mode 3d`), animated mouth pulse, and `keyframe_3d` tracks.
- **Multi-Act NLE Sequencer (`packages/engine-3d/sequencer.js`):** `acts[]` timeline flattener, real Hitchcock `dollyZoom` lens math, `dip_black`/`flash_white` shot transitions, 3D→2D screen projection, J/L cuts across acts, and automated `auditFrustum()` QA.
- **User Audio & Character-Wise Dialogue Transcripts:** `scripts/audio_mixer.py` (user music/voice/SFX + auto-ducking + fades + soft limiter), `scripts/transcript_parser.py` (`.txt`/`.srt`/JSON → `dialogue[]` + `.srt` export), and head-anchored speech bubbles + speaker-colored subtitle bars in **both 2D and 3D**.
- **3 New Primitive Catalogs:** `dump/primitives/primitives-3d.json`, `lighting-and-shaders-3d.json`, and `dialogue-and-audio.json`.
- **12 3D unit tests** + full-scale demo `examples/v21-3d-dialogue-and-audio.json`.

## [2.0.0] - 2026-12-23
### Added
- **Unified Three.js + Rapier3D 3D Engine (`packages/engine-3d/`):** offline-vendored `three.module.js` (`0.188.0`) + `rapier.mjs` (`0.21.0` embedded WASM), headless SwiftShader renderer (`scripts/render_3d.py`), interactive preview player (`packages/engine-3d/player3d.html`).
- **Stylized 3D Toon Stickman Rig (`rig3d.js`):** quantized cel shading + inverted-hull Grease Pencil ink outlines, named 3D sockets (`head`, `chest`, `back`, `hand_l/r`, `foot_l/r`), expressive eyes, and contact-timed motion atoms (`bat_swing`, `bowl_deliver`, `dive_catch`, `umpire_six`, `kneel_sad`, `celebrate`, `run`, `speak_pulse`).
- **Exact Contact-First 3D Physics & Continuity (`physics3d.js`, `continuity.js`):** `solveBallisticFixedTime3D`, `compileTrajectoryChain` (`C0` continuous), `Spring3D`, `VerletChain3D`, `focalLengthToFovDeg` (Blender full-frame lenses), `check180Rule()`, `auditContacts()`, and J-cut / L-cut `extractAudioCuts()`.
- **Film Grammar & Continuity Guide (`docs/cinematography-and-continuity-guide.md`)** + `dump/primitives/camera-and-3d.json`.
- **3D Multi-POV Cricket Demo (`examples/v2-3d-cricket-multicam.json`):** 1 stadium, 280 instanced spectators, 6 POV cameras, 180° rule OK, verified bat-ball contact (`gap=0.26m`).
- **9 new 3D unit tests (`scripts/test_3d_physics_continuity.mjs`)** wired into GitHub Actions CI.

## [1.0.0] - 2026-12-23
### Added
- Public v1.0.0 launch with multi-IDE marketplace metadata (`.claude-plugin/marketplace.json`), vector logo (`assets/logo.svg`), GitHub Actions CI (`.github/workflows/ci.yml`), `CONTRIBUTING.md`, and `docs/other-agents.md`.
- Flagship 14-second anime-trailer showcase (`examples/v1-eclipse-trailer.json`) rendered 100% from general `stick-it` primitives (`assets/eclipse-demo.mp4`, `assets/eclipse-preview.gif`, `assets/hero-poster.png`).
- Professional launch README with embedded hero poster, demo GIF, install commands for Codex, Claude Code, `npx skills`, and Antigravity.

## [0.4.0] - 2026-12-23
### Added
- `packages/engine/physics.js`: analytical & numerical spring-damper, exact ballistic trajectory solver, nonlinear damped pendulum, momentum-conserving 2D rigid-circle physics world, 2D boids flocking/steering, `noise2D`/`fbm2D`, arc-length Catmull-Rom splines, center-of-mass static balance checks.
- `packages/engine/geometry_ops.js` & `packages/engine/fields.js`: Chaikin curve smoothing, radial polygon offset, convex hull, point-in-polygon, boolean even-odd `cutout`, OpenUSD-style `xform` & `primvars` fields.
- `dump/primitives/math-and-physics.json` & `docs/math-and-physics-guide.md`.
- `scripts/import_svg_asset.py` (CC0/MIT/CC-BY SVG importer with `credits.json` provenance) & `scripts/test_physics_math.mjs` (11 unit tests).
- Automated `qa_report.json` diagnostics in `scripts/render.py`.

## [0.3.0] - 2026-12-23
### Added
- General-purpose, zero-scenario-bias refactor: 7 orthogonal `dump/primitives/` catalogs + `registry-index.json`.
- `packages/engine/primitives.js` (17 vector shapes, modifiers, `point_instancer`) & `packages/engine/dynamics.js` (`VerletCloth`, `FractalPath`, `BeamRay`, `ShellDome`, bouncing `RigidDebris`).
- Universal socket attachment pipeline (`getSocketTransform`) + 4 proportion presets + `actorGroups[]` crowd instancing + `syncMarkers[]`.
- Composable procedural audio synth graph evaluator (`audio.patches{}`) in `scripts/foley_synth.py`.
- `docs/extending-stick-it.md` & `scripts/validate.py`.

## [0.2.0] - 2026-12-23
### Added
- Zero-dependency HTML5 Canvas 2D engine (`packages/engine/`) with 15-joint FK/2-bone analytical IK + FABRIK, Verlet chains, 2-pass unified silhouette rim lighting, smears, hitstop, trauma screen shake, and interactive `player.html` (onion-skinning & debug bones).
- Python BVH → 2D clip converter (`scripts/bvh_to_stickit.py`), procedural CC0 foley synth (`scripts/foley_synth.py`), and headless Chrome + `imageio-ffmpeg` exporter (`scripts/render.py`) with frame-0 poster bake.

## [0.1.0] - 2026-12-23
### Added
- Initial architecture, ecosystem research, `dump/` catalog, `schemas/scene.schema.json`, and multi-IDE seed plugin manifests.
