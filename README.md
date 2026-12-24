<div align="center">

<img src="assets/logo.svg" alt="stick-it logo" width="96" height="96" />

# stick-it

**Turn a plain prompt into a cinematic 2D or 3D stick-figure video, looping GIF, or poster inside your AI IDE.**

[![Version](https://img.shields.io/badge/version-4.0.0-38f2ff?style=flat-square&labelColor=0a0e17)](CHANGELOG.md#400---2026-12-24)
[![CI](https://img.shields.io/github/actions/workflow/status/byvasu/stick-it/ci.yml?branch=main&style=flat-square&labelColor=0a0e17)](https://github.com/byvasu/stick-it/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-4ade80?style=flat-square&labelColor=0a0e17)](LICENSE)
[![Dual 2D + 3D](https://img.shields.io/badge/engine-2D%20%2B%20Three.js%203D-ff5e3a?style=flat-square&labelColor=0a0e17)](dump/primitives/camera-and-3d.json)

<br/>

[![ECLIPSE — rendered 100% from stick-it v1.0 primitives](assets/hero-poster.png)](assets/eclipse-demo.mp4)

**▲ *ECLIPSE* (14s theatrical demo) — built 100% from `stick-it` primitives, zero custom HTML, zero external assets.**
[▶ Watch Full HD MP4 (with stereo procedural score)](assets/eclipse-demo.mp4) · [Live Demo GIF ↓](#showcase)

</div>

---

## Why `stick-it`?

Generic AI video prompts produce flat, robotic clips — or force you to reinvent a 60 KB canvas script for every scene. **`stick-it` takes the opposite approach:** inspired by [HyperFrames](https://github.com/heygen-com/hyperframes), [brag](https://github.com/latent-spaces/brag), **OpenUSD**, **Blender Geometry Nodes**, **Paper.js**, and **VFXGen/Procedura**, it ships **8 orthogonal primitive families** with **zero scenario bias**.

Ask for a **press conference**, a **protest rally**, a **cooking show**, a **space launch**, a **tutorial**, or an **anime showdown** — `stick-it`:
1. **Breaks down** the prompt into world layers, characters, crowds, props, physics, VFX, camera, and audio.
2. **Builds reusable assets first** from pure primitives (`geometry`, `modifiers`, `sockets`, `cloth`, `audio.patches`).
3. **Pre-bakes deterministic physics** once at fixed `dt` (`frame = f(t)` with cached Verlet, ballistics, pendulums, boids, and impulse collisions).
4. **Checks rendered scenes** for visual, motion, and audio issues before exporting **MP4**, palette-optimized **GIF**, or **PNG**.

---

## Install

### Claude Code
```text
/plugin marketplace add byvasu/stick-it
/plugin install stick-it@stick-it
```

### Codex
```bash
codex plugin marketplace add byvasu/stick-it
codex plugin add stick-it@stick-it
```

### Cursor, OpenCode, Gemini CLI & Other Agents
```bash
npx skills add https://github.com/byvasu/stick-it --skill stick-it
```
Add `-g` to install globally.

### Google Antigravity
Clone or copy this repo into:
- **macOS / Linux:** `~/.gemini/config/plugins/stick-it/`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\stick-it\`

Then open **Customizations** to confirm `stick-it` is enabled. Full matrix in [`docs/other-agents.md`](docs/other-agents.md).

---

## New in v4.0.0

- **3D lighting and materials** use ACES Filmic tone mapping, screen-space ambient occlusion (SSAO), HDR bloom, and environment lighting by default. Procedural noise drives normal, roughness, and material AO maps for surfaces such as asphalt, brick, wood, and concrete.
- **Scene-by-scene production** renders and checks each scene before assembly. The visual critic flags sparse framing, oversized bare geometry, and blank frames. The render report records tone mapping, SSAO, and material map coverage.
- **Audio checks** use supplied soundtrack beats to help time edits and check the balance between sound effects and music. The mixer can duck music during dialogue and sound effects.

[3D production guide](docs/unreal-grade-pipeline.md) · [Lighting and material catalog](dump/primitives/lighting-and-shaders-3d.json)

## Earlier in `v3.2.0` — Living World Set Dressing, Painted Horizons & Ghibli/Pixar Framing

- **No More Sterile Grid Voids (`packages/engine-3d/env_dresser3d.js`):** `terrain_ground` (`asphalt`/`grass`/`concrete`/`sand`/`stone`), painted `skyDome` (`clouds`/`stars`/horizon glow), `horizon_hills`, `distant_skyline` (warm lit window grids), `road_strip` (raised curbs & dashed stripes), `shrub_cluster`, and drifting `ambient_motes`.
- **Soft Glow Particles:** Upgraded `particle_burst_3d` from square WebGL pixels to soft additive radial-gradient sprites.
- **Cinema Set-Dressing & Framing Guide:** [`docs/cinematic-set-dressing-and-framing.md`](docs/cinematic-set-dressing-and-framing.md) (Ghibli 3-plane depth, obvious-context checklist, Pixar character-to-frame ratios, warm/cool color scripting).
- **Showcase:** [`examples/v32-3d-living-world.json`](examples/v32-3d-living-world.json).

## Earlier in `v3.0.0` — Compound Assets, Zero-Slide IK, Hard Collision QA & GPU Batch Rendering

- **Compound Procedural 3D Assets (`asset_builder3d.js`, `scripts/craft_asset.py`):** No more bare boxes or cones! Built-in multi-part archetypes: `wheeled_chassis` (contoured body, cabin glazing, bumpers, lights, 4 spoked wheels flush at `y=0`), `framed_opening` (real pass-through doorway with articulated hinged/sliding door), `shelving_rack` (stocked varied products), `tiered_canopy`, `bottle_lathe`, `street_lamp`, and `beveled_box` + PBR-lite surface maps (`asphalt`, `wood_planks`, `brushed_metal`, `tile_grid`). Optional watertight `.glb` CSG export when `manifold3d`/`trimesh` are installed.
- **Zero-Slide Foot-Locked IK Locomotion (`locomotion3d.js`, `locomotion2d.js`):** Stride-matched `walk_ik` / `run_ik` root motion locks planted stance feet strictly in world space with exact 2-bone analytical leg IK (zero skating/moonwalking) + single-owner `props[].ownership[]` handoffs.
- **Hard Spatial QA Gates (`collision3d.js`, `--strict-qa`):** Auto-computed `THREE.Box3` colliders + **`footSlide`**, **`interpenetration`** (actor↔actor & actor↔prop/door), **`cameraOcclusion`** (lens raycast catching blocked shots!), and **`groundContact`** alongside `contacts`, `axis180`, and `frustum`.
- **Hardware-Aware GPU & Parallel Batching (`scripts/hardware.py`, `scripts/render_3d.py`):** Probes host GPUs (`hardware-d3d11` / `metal` / `vulkan` vs `SwiftShader` fallback), live-tests hardware FFmpeg encoders (`h264_nvenc` / `h264_qsv` / `h264_amf` / `libx264`), and runs RAM/VRAM-safe parallel Chromium worker batches (**4.7× faster** than single-worker SwiftShader).
- **Docs:** [`docs/unreal-grade-pipeline.md`](docs/unreal-grade-pipeline.md) · **Catalog:** [`dump/primitives/asset-crafting.json`](dump/primitives/asset-crafting.json) · **Demo:** [`examples/v30-3d-grounded-showcase.json`](examples/v30-3d-grounded-showcase.json).

## Earlier in `v2.1.0` — Full-Scale 3D Primitives, Multi-Act Sequencer, User Audio & Character Dialogue

- **Full-Scale 3D Geometry, Lighting & Physics (`packages/engine-3d/`):** Added `extrude_poly`, `tube_path`, `lathe`, procedural canvas textures (`checker`, `stripes`, `stripes_horizontal`, `grid`), `skyDome` gradient, `hemisphere` & `spot` lights, static Rapier3D colliders (`stage.colliders[]`) + explicit `rapierStatus` audit, 3D VFX (`beam_3d`, `lightning_3d`, `particle_burst_3d`), active 3D `lookAt` head constraints, pre-baked **3D Verlet cloth** capes/scarves (`actor.cloth`), native **3D BVH playback** (`bvh_3d` via `scripts/bvh_to_stickit.py --mode 3d`), animated mouth pulse, and `keyframe_3d` tracks.
- **Multi-Act NLE Sequencer (`packages/engine-3d/sequencer.js`):** Flattens `acts[]` timelines seamlessly, supports true Hitchcock **`dollyZoom`** lens math, `dip_black`/`flash_white` transitions, 3D→2D screen projection, J/L cuts across acts, and automated **`auditFrustum()`** QA.
- **User Audio & Character-Wise Dialogue (`scripts/audio_mixer.py`, `scripts/transcript_parser.py`):** Supply your own `musicFile`, `voiceFile`, per-line `dialogue[].audioFile`, or `extraClips[]` (`.mp3`/`.wav`/`.ogg`/`.m4a` via bundled FFmpeg) with **looping, fades, soft limiter, and auto-ducking under dialogue**. Parse timed/untimed `SPEAKER: line`, `.srt`, or JSON scripts into **speech bubbles + speaker-colored subtitle bars + mouth animation** in **both 2D and 3D**, plus automatic **`subtitles.srt`** export.
- **3 New Primitive Catalogs (12 Families Total):** [`primitives-3d.json`](dump/primitives/primitives-3d.json), [`lighting-and-shaders-3d.json`](dump/primitives/lighting-and-shaders-3d.json), and [`dialogue-and-audio.json`](dump/primitives/dialogue-and-audio.json).
- **Demo:** [`examples/v21-3d-dialogue-and-audio.json`](examples/v21-3d-dialogue-and-audio.json) (sample script: [`examples/sample_dialogue.txt`](examples/sample_dialogue.txt)).

## Earlier in `v2.0.0` — Unified 3D Stage, Multi-POV Cameras & Contact Sync

No more disconnected sub-scenes or floating hits!

- **Single Source of Truth 3D Stage (`packages/engine-3d/`):** Vendored offline **Three.js `0.188`** + **Rapier3D `0.21` WASM** rendered headlessly via Chrome SwiftShader — styled with quantized **toon cel-shading + Grease Pencil inverted-hull ink outlines**.
- **Blender-Like Multi-POV Cameras & NLE Edit Track:** Define named cameras (`pos`, `spline`, `orbit`, `trackTarget`, real full-frame `focalLengthMm` 24–85mm, `rollDeg`, `traumaShake`) and cut between them seamlessly with **smooth blends**, **J-cuts / L-cuts**, and an **automated 180° rule checker**.
- **Exact Contact-First Physics (`physics3d.js`):** Chain moving objects with `compileTrajectoryChain` (`C0` continuity — zero teleporting!) and `solveBallisticFixedTime3D` so every ball/projectile arrives at exact bat/hand coordinates at exact `t_contact` — verified automatically by `auditContacts()` in `qa_report_3d.json`.
- **Smart Mode Routing:** Prompt defaults to crisp **2D** when 3D/multi-POV isn't requested, and switches to **3D** automatically when the prompt needs orbit, dolly, crane, multiple camera angles, or stadium/room depth.
- **Film Grammar Guide:** [`docs/cinematography-and-continuity-guide.md`](docs/cinematography-and-continuity-guide.md).

[![3D Unified Stage Demo — Exact Contact Sync & 6 POV Cameras](assets/cricket-3d-poster.png)](assets/cricket-3d-demo.mp4)

[▶ Watch 3D Multi-POV Cricket Demo MP4](assets/cricket-3d-demo.mp4) · Source: [`examples/v2-3d-cricket-multicam.json`](examples/v2-3d-cricket-multicam.json)

---

## Showcase

| **Nightline** | **Press Conference** |
|---|---|
| [![Nightline rooftop swing against a full moon](examples/nightline.jpg)](examples/nightline.mp4) | [![Stick-it press conference with a podium, cheering crowd, and live lower third](examples/press-conference.jpg)](examples/press-conference.mp4) |
| A 60-second 3D rooftop action sequence. [Watch MP4](examples/nightline.mp4) | An 8-second 2D broadcast scene with a podium, crowd, and camera flashes. [Watch MP4](examples/press-conference.mp4) · [Scene JSON](examples/v3-press-conference.json) |

<div align="center">

![ECLIPSE animated preview](assets/eclipse-preview.gif)

</div>

| Demo | What It Proves | Source |
|---|---|---|
| **ECLIPSE (v1.0)** | 14s multi-shot anime trailer: crimson eclipse, Chaikin peaks, Torii gate, boids cranes, instanced ridge army, pendulum lantern, Verlet cloth capes, branching fractal lightning, beam clash, ripple barrier, smear sweep, bouncing shatter shards, and taiko/thunder/gong stereo score | [`examples/v1-eclipse-trailer.json`](examples/v1-eclipse-trailer.json) |
| **Press Conference (v0.3)** | Broadcast stage, linear-array columns, spotlights, podium + dual mics, instanced 10-person cheering crowd, camera flashes, `LIVE` lower-third chyron, speech bubble, synthesized applause & shutters | [`examples/v3-press-conference.json`](examples/v3-press-conference.json) |
| **Physics & CSG Playground (v0.4)** | Exact ballistic arc hitting target dead-center, damped nonlinear pendulum, momentum-conserving rigid-circle collisions, flocking boids, boolean even-odd `cutout` arch over Chaikin-smoothed hills | [`examples/v4-physics-playground.json`](examples/v4-physics-playground.json) |
| **BVH Mocap Walk (v0.2)** | 3D `.bvh` motion capture (CMU / Mixamo / Motifect compatible) projected to 2D stick-it clip in a misty bamboo dojo | [`examples/bvh-mocap-walk.json`](examples/bvh-mocap-walk.json) |
| **Cozy Desk Aha Loop (v0.2)** | Seamless looping GIF with typing rhythm, glowing lightbulb pop, and spring bounce | [`examples/desk-aha-loop.json`](examples/desk-aha-loop.json) |
| **Neon Rooftop Run (v0.2)** | Classic side-scrolling chase, rooftop gap leap, power slide, blade slash, and stereo rain foley | [`examples/neon-rooftop-run.json`](examples/neon-rooftop-run.json) |

---

## Use It

Just ask naturally — **no slash command required**:

```text
Make a 10-second stick-figure press conference video with a cheering crowd, camera flashes, and a live lower-third.
```
```text
Create a looping GIF of a stick figure thinking at a desk and getting a glowing lightbulb idea.
```
```text
Generate a dramatic dusk silhouette poster of two travelers standing on a windy mountain ridge.
```

---

## What's Inside (13 Primitive Families)

Indexed by [`dump/primitives/registry-index.json`](dump/primitives/registry-index.json):

| Family | File | Highlights |
|---|---|---|
| **Geometry & CSG** | [`geometry.json`](dump/primitives/geometry.json) | 17 shapes, `xform`, `cutout` boolean holes, `smooth_poly`, `svg_path`, modifiers (`mirror`, `linear_array`, `radial_array`, `smooth`, `offset`, `noise_jitter`), `point_instancer` + `primvars` |
| **Materials & Light** | [`materials-and-light.json`](dump/primitives/materials-and-light.json) | Gradients, 2-pass unified rim lighting, light cones, radial glows, ground shadows, fog, blend modes, 10 mood palettes |
| **Dynamics & VFX** | [`dynamics.json`](dump/primitives/dynamics.json) | `VerletChain`, `VerletCloth`, `ParticleEmitter`, `FractalPath`, `BeamRay`, `ShellDome`, `SmearSweep`, bouncing `RigidDebris`, weather & speed lines |
| **Rig & Sockets** | [`rig-and-sockets.json`](dump/primitives/rig-and-sockets.json) | Canonical 15–17 joint FK / 2-bone analytical IK / FABRIK skeleton, 13 named sockets, 4 proportion presets, `actorGroups[]` crowd instancing |
| **Motion Atoms** | [`motion-atoms.json`](dump/primitives/motion-atoms.json) | `locomote`, `speak_pulse`, `crowd_cheer`, `gesture_oscillate`, `airborne_arc`, `recoil_impulse`, `sit_rest`, `pose_hold`, `keyframe_track`, `bvh_clip`, `syncMarkers[]` |
| **Audio Atoms** | [`audio-atoms.json`](dump/primitives/audio-atoms.json) | Composable CC0 synthesis graphs (oscillators, noise colors, filters, envelopes, `repeat` crowd/applause/shutter layers) |
| **Cinematography** | [`cinematography.json`](dump/primitives/cinematography.json) | Framings, camera moves, Dutch tilt, trauma shake, letterbox, `title`, `lower_third`, `speech_bubble`, `callout_tag` |
| **Camera & 3D** | [`camera-and-3d.json`](dump/primitives/camera-and-3d.json) | Unified Three.js 3D stage, toon/ink rigs, Rapier3D physics, Blender-like multi-cam lenses, C0 contact trajectories & NLE continuity rules |
| **3D Primitives & VFX** | [`primitives-3d.json`](dump/primitives/primitives-3d.json) | `extrude_poly`, `tube_path`, `lathe`, procedural textures, `beam_3d`/`lightning_3d`/`particle_burst_3d`, 3D Verlet cloth, `bvh_3d`, static Rapier colliders |
| **3D Lighting & Shaders** | [`lighting-and-shaders-3d.json`](dump/primitives/lighting-and-shaders-3d.json) | ACES Filmic, SSAO, HDR bloom, environment lighting, procedural normal, roughness, and AO maps |
| **Dialogue & User Audio** | [`dialogue-and-audio.json`](dump/primitives/dialogue-and-audio.json) | `musicFile`/`voiceFile`/`extraClips[]`, auto-ducking, `.txt`/`.srt`/JSON transcript parsing, speech bubbles, subtitles & `.srt` export |
| **Asset Crafting & QA** | [`asset-crafting.json`](dump/primitives/asset-crafting.json) | Compound 3D archetypes (`wheeled_chassis`, `framed_opening`, `shelving_rack`, `tiered_canopy`, `bottle_lathe`, `street_lamp`), zero-slide `walk_ik`/`run_ik`, hard `footSlide`/`interpenetration`/`cameraOcclusion`/`groundContact` gates |
| **Math & Physics** | [`math-and-physics.json`](dump/primitives/math-and-physics.json) | Spring-dampers, exact ballistic arcs, nonlinear pendulum, momentum-conserving circle collisions, boids flocking, `fbm2D` noise, arc-length Catmull-Rom splines, COM balance checks |

---

## Local CLI & Live Preview

```bash
# 1. Install Python helpers (once) via uv
uv venv .venv --python 3.10
uv pip install --python .venv/Scripts/python.exe numpy scipy pillow imageio-ffmpeg playwright

# 2. Check environment (uses installed Chrome/Edge + bundled imageio-ffmpeg!)
.venv/Scripts/python scripts/render.py doctor

# 3. Run unit tests & contract validator
node scripts/test_physics_math.mjs
.venv/Scripts/python scripts/validate.py

# 4. Render any scene to MP4, GIF, or PNG
.venv/Scripts/python scripts/render.py render examples/v1-eclipse-trailer.json --out stick-it-output/eclipse --format mp4 --poster-sec 6.6

# 5. Open interactive live preview player (scrubber, onion-skinning, debug bones)
python -m http.server 8765
# http://127.0.0.1:8765/packages/engine/player.html
```

Extra tools:
- **BVH Mocap → 2D or 3D Clip:** `scripts/bvh_to_stickit.py` (`--mode 2d` or `--mode 3d` for native `bvh_3d` playback; supports CMU MoCap, Mixamo, Motifect, Rokoko)
- **Dialogue Transcript Parser & SRT Exporter:** `scripts/transcript_parser.py` (`.txt`, `.srt`, JSON → `dialogue[]` + `.srt`)
- **Master Audio Mixer:** `scripts/audio_mixer.py` (mixes procedural foley + user music/voice/SFX with auto-ducking & fades)
- **Open-Source SVG → Socket Asset:** `scripts/import_svg_asset.py` (supports Kenney CC0, Lucide MIT, SVG Repo CC0, Game-Icons CC BY 3.0 — logs `credits.json` automatically!)

---

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — Deterministic pre-bake + capture pipeline
- [`docs/math-and-physics-guide.md`](docs/math-and-physics-guide.md) — Physics solvers, CSG ops & OpenUSD/Blender GN mapping
- [`docs/extending-stick-it.md`](docs/extending-stick-it.md) — Additive-only extension guide for contributors
- [`docs/research-and-ecosystem.md`](docs/research-and-ecosystem.md) — Datasets, libraries, audio & plugin ecosystem notes
- [`docs/other-agents.md`](docs/other-agents.md) — Setup across Antigravity, Claude Code, Codex, Cursor, OpenCode & more
- [`CHANGELOG.md`](CHANGELOG.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`ROADMAP.md`](ROADMAP.md)

---

## Credits & References

Inspired by [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0), [brag](https://github.com/latent-spaces/brag) (MIT), OpenUSD (`UsdGeom`), Blender Geometry Nodes, Paper.js, VFXGen, SpatiaOS/Procedura, and `blender-procedural-animation-skill`. See [`dump/datasets/open-sources.json`](dump/datasets/open-sources.json) for open-source datasets and CC0/CC-BY asset libraries.

## License

MIT — © 2026 [Vasu (`byvasu`)](https://github.com/byvasu).
