# Roadmap

`stick-it` is being built iteratively so every layer is rock-solid and useful to AI coding agents from day one.

## v0.1 — Research, Architecture & Knowledge Dump (Current)
- [x] Deep-dive research on HyperFrames/`brag`, 2D kinematics, physics, datasets, audio synthesis, and multi-IDE plugin specs.
- [x] Create curated `dump/` library: 15-joint rig, motion primitives, props & VFX, parallax worlds, cinematography & 12 principles, procedural foley recipes, output profiles, and open-source dataset catalog.
- [x] Draft `scene.schema.json` contract and seed multi-IDE plugin manifests + `SKILL.md`.

## v3.0.0 — Compound Assets, Zero-Slide IK, Hard Collision QA & GPU Batch Rendering (Current)
- [x] Hardware probe (`scripts/hardware.py`) + GPU WebGL (`D3D11`/`Metal`/`Vulkan` with `SwiftShader` fallback), live-probed hardware FFmpeg encoding (`h264_nvenc`/`h264_qsv`/`h264_amf`/`libx264`), and RAM/VRAM-safe parallel worker batching (**4.7× faster**).
- [x] Compound procedural 3D asset builder (`asset_builder3d.js`, `scripts/craft_asset.py`, `dump/primitives/asset-crafting.json`) + optional `manifold3d`/`trimesh` CSG `.glb` export.
- [x] Zero-slide root-motion `walk_ik`/`run_ik` + exact 2-bone IK (`locomotion3d.js`, `locomotion2d.js`) + single-owner `props[].ownership[]` handoffs.
- [x] Hard spatial QA gates (`collision3d.js`, `--strict-qa`): `footSlide`, `interpenetration`, `cameraOcclusion`, and `groundContact`.
- [x] 34/34 unit tests (`scripts/test_v3_locomotion_collision.mjs`) + `docs/unreal-grade-pipeline.md` + `examples/v30-3d-grounded-showcase.json`.

## v2.1.0 — Full-Scale 3D Primitives, Multi-Act Sequencer, User Audio & Character Dialogue
- [x] 3D primitives & VFX: `extrude_poly`, `tube_path`, `lathe`, procedural textures, `skyDome`, `hemisphere`/`spot` lights, `stage.colliders[]` static Rapier colliders, `beam_3d`, `lightning_3d`, `particle_burst_3d`, `lookAt` constraints, pre-baked 3D Verlet cloth capes/scarves, native `bvh_3d` playback (`scripts/bvh_to_stickit.py --mode 3d`), mouth talk pulse, `keyframe_3d`.
- [x] Multi-act sequencer (`packages/engine-3d/sequencer.js`): `acts[]` flattening, Hitchcock `dollyZoom`, `dip_black`/`flash_white` transitions, 3D→2D projection, `auditFrustum()`, J/L cuts across acts.
- [x] User audio & character-wise dialogue: `scripts/audio_mixer.py` (music/voice/SFX + auto-ducking + fades), `scripts/transcript_parser.py` (`.txt`/`.srt`/JSON → `dialogue[]` + `.srt` export), speech bubbles + speaker-colored subtitle bars in both 2D and 3D.
- [x] 3 new primitive catalogs (`primitives-3d.json`, `lighting-and-shaders-3d.json`, `dialogue-and-audio.json`) — 12 families total.
- [x] 12 3D unit tests + `examples/v21-3d-dialogue-and-audio.json`.

## v2.0.0 — Dual 2D + Unified 3D Multi-POV Engine
- [x] Offline-vendored Three.js `0.188` + Rapier3D `0.21` WASM (`packages/engine-3d/vendor/`).
- [x] Stylized 3D toon/cel + Grease Pencil inverted-hull ink stick rig with 3D sockets (`rig3d.js`).
- [x] Unified 3D stage, `InstancedMesh` crowds, Blender-like multi-cam lenses/splines/orbit, NLE `edit[]` timeline (`stage3d.js`, `player3d.html`).
- [x] Exact C0-continuous ballistic chains, contact distance audit (`auditContacts`), 180° axis-of-action checker (`check180Rule`), J/L audio cuts (`physics3d.js`, `continuity.js`).
- [x] Headless SwiftShader WebGL exporter + `qa_report_3d.json` (`scripts/render_3d.py`).
- [x] Film grammar & continuity guide (`docs/cinematography-and-continuity-guide.md`) + `dump/primitives/camera-and-3d.json`.
- [x] 9 new 3D unit tests (`scripts/test_3d_physics_continuity.mjs`) + 6-camera 3D cricket demo (`examples/v2-3d-cricket-multicam.json`).

## v1.0.0 — Public Launch
- [x] Theatrical 14-second `ECLIPSE` demo rendered 100% from primitives (`assets/eclipse-demo.mp4`, `assets/eclipse-preview.gif`, `assets/hero-poster.png`).
- [x] Square vector logo (`assets/logo.svg`), `.claude-plugin/marketplace.json`, `.github/workflows/ci.yml`, `CHANGELOG.md`, `CONTRIBUTING.md`, `docs/other-agents.md`.
- [x] Public GitHub repo (`byvasu/stick-it`) + annotated `v1.0.0` release.

## v0.4 — Physics, Math, Vector CSG, Fields & Open Asset Importers
- [x] `packages/engine/physics.js`: `SpringDamper`/`evalAnalyticalSpring`, `solveBallisticArc`, `Pendulum`, `CirclePhysicsWorld` (momentum-conserving impulses), `BoidsFlock`, `noise2D`/`fbm2D`, arc-length `CatmullRom`, `computeCenterOfMass`/`isStaticallyBalanced`.
- [x] `packages/engine/geometry_ops.js`: Chaikin smoothing, radial polygon offset, convex hull, point-in-polygon + `cutout` boolean subtraction in `primitives.js`.
- [x] `packages/engine/fields.js`: Blender GN-style field evaluator + OpenUSD `primvars` wired into `expandInstancer`.
- [x] `dump/primitives/math-and-physics.json` + `docs/math-and-physics-guide.md`.
- [x] `scripts/import_svg_asset.py` (CC0/MIT/CC-BY SVG importer with `credits.json` provenance) + `scripts/test_physics_math.mjs` (11 unit tests).
- [x] Automated QA diagnostics (`qa_report.json`) in `scripts/render.py` + `examples/v4-physics-playground.json`.

## v0.3 — General Primitives-First Architecture
- [x] 7 orthogonal `dump/primitives/` catalogs + machine-readable `registry-index.json` (zero scenario hardcoding).
- [x] `packages/engine/primitives.js`: universal 2D scene graph, gradients, SVG paths, modifiers (`mirror`, `linear_array`, `radial_array`), and `point_instancer`.
- [x] `packages/engine/dynamics.js`: `VerletCloth`, `FractalPath` (recursive midpoint displacement), `BeamRay`, `ShellDome`, `RigidDebris` (bouncing polygons).
- [x] Universal socket attachment pipeline (`getSocketTransform`) + 4 proportion presets in `rig.js`.
- [x] Parameterized `motion-atoms` (`locomote`, `speak_pulse`, `crowd_cheer`, `gesture_oscillate`, `recoil_impulse`, `pose_hold`, `keyframe_track`) + `actorGroups[]` crowd instancing + `syncMarkers[]`.
- [x] Composable procedural audio synth graph evaluator (`audio.patches{}` with `repeat` crowd/applause/shutter bursts) in `scripts/foley_synth.py`.
- [x] Broadcast `lower_third`, `speech_bubble`, `flash_radial`, and foreground/background `layers[]` in `renderer.js`.
- [x] Developer extension guide (`docs/extending-stick-it.md`) + contract validator (`scripts/validate.py`).
- [x] Verified backwards compatibility with v0.2 scenes + two diverse v0.3 demos (`v3-press-conference.json`, `v3-storm-clash.json`).

## v0.2 — Deterministic Core Engine, Foley & BVH Bridge
- [x] Zero-dependency ESM JS engine (`packages/engine/`):
  - `math.js`: easing curves, Mulberry32 PRNG, 2-bone analytical IK, FABRIK, fixed-timestep Verlet chains.
  - `rig.js`: 15-joint humanoid skeleton, pose blending, squash/stretch, roll, BVH direct-joint playback.
  - `motions.js`: 15+ procedural & keyframe actions + contact/impact/whoosh event emitter.
  - `worlds.js`: Multi-layer parallax backgrounds, lighting, reflections, props.
  - `effects.js`: Dust, rings, sparks, impact star + invert flash, lightbulb pop, weather, speed lines, crescent smear arcs.
  - `camera.js`: Framing presets, tracking lead, slow push, crash zoom, Dutch tilt, trauma screen shake, letterbox.
  - `renderer.js`: Pre-bake simulator + 2-pass unified silhouette rim Canvas renderer.
- [x] Live HTML preview player (`packages/engine/player.html`) with scrubber, onion-skinning, and debug bone overlay.
- [x] Procedural CC0 foley synthesizer (`scripts/foley_synth.py`, `numpy` + `scipy`).
- [x] BVH → `stick-it` 2D converter (`scripts/bvh_to_stickit.py`) + sample walk demo.
- [x] Deterministic Chrome/Edge + Playwright + `imageio-ffmpeg` CLI (`scripts/render.py`) exporting MP4 (frame-0 poster bake), palette-optimized GIF, PNG poster, and QA contact sheet.
- [x] Installed locally as an Antigravity plugin (`~/.gemini/config/plugins/stick-it/`).

## v0.3 — Capture, QA & Export CLI
- [ ] `stick-it doctor`: Check Node, Playwright/Chromium, FFmpeg (with `imageio-ffmpeg` fallback), Python optional tools.
- [ ] `stick-it check`: Render keyframe & mid-transition contact sheet + geometry checks (ground clipping, off-frame hero, unreadable text, empty frames).
- [ ] `stick-it render`: Output MP4 (H.264 `yuv420p`, optional frame-0 poster bake), optimized GIF (`palettegen`/`paletteuse`), PNG still/poster, or SVG sprite sheet.
- [ ] Procedural audio & foley synthesizer (Web Audio offline render and/or Python `numpy`/`scipy`) synced directly to contact/impact events emitted by the motion engine.

## v0.4 — Dataset & Online Reference Bridges
- [ ] Python BVH → `stick-it` 15-joint 2D JSON converter (`scripts/bvh_to_stickit.py`) supporting CMU MoCap & Mixamo BVH clips with configurable camera projection angle.
- [ ] Optional MediaPipe Pose / video-to-stickman keypoint extractor (local, privacy-first).
- [ ] Curated CC0 reference fetcher (poses, palettes, CC0 SFX packs) with local caching so renders stay deterministic and reproducible.

## v0.5 — Full Multi-IDE Plugin Release
- [ ] Complete `skills/stick-it/` references (planning rubric, style presets, cinematography playbook, troubleshooting).
- [ ] Test auto-triggering (no slash command) and explicit `/stick-it` across Antigravity, Claude Code, Cursor, Codex, and OpenCode.
- [ ] Example gallery of rendered MP4s, GIFs, and PNG posters created purely from one-sentence prompts.
- [ ] Flip repository public (when ready) + publish installation guide.
