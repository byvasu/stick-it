# stick-it

> **Turn a plain prompt into a cinematic 2D stick-figure video, GIF, or still — right inside your AI IDE.**

`stick-it` is an AI IDE plugin and skill (for **Antigravity**, **Claude Code**, **Cursor**, **Codex**, and **OpenCode**) inspired by the deterministic, browser-captured rendering architecture of [HyperFrames](https://github.com/heygen-com/hyperframes) and the creative workflow of [brag](https://github.com/latent-spaces/brag) — **specialized 100% for 2D stick-figure characters, kinematic motion, parallax worlds, and cinematic storytelling.**

When a user asks (even *without* typing a slash command):
- *"Make a 12-second cinematic video of a stickman running across neon rooftops in the rain and leaping over a gap"*
- *"Create a looping GIF of a stick figure thinking at a desk, then getting a lightbulb idea"*
- *"Generate a dramatic silhouette poster of two stickmen clashing swords at dusk"*

`stick-it` plans the story and shots, composes a **deterministic pure-function-of-time scene** using articulated IK/FK rigs, Verlet secondary motion, smears, hitstop, dynamic camera rigs, parallax worlds, and frame-locked procedural foley, inspects rendered keyframe stills, and exports **MP4**, **GIF**, or **PNG** (plus optional poster frame baked as frame 0).

---

## Status: v0.3 — Primitives-First Scene Graph & General Asset Engine

`stick-it` has **zero scenario bias**: no hardcoded heroes, weapons, or scene templates. Just like **OpenUSD**, **Blender Geometry Nodes**, and **Paper.js**, it ships **7 orthogonal primitive families** so the AI IDE improvises *any* scene (press conference, war rally, cooking show, concert, courtroom, explainer, or storm clash) by **building reusable assets first, then staging and shooting them**:

1. **7-family Primitive Catalog (`dump/primitives/`)** — indexed by [`registry-index.json`](dump/primitives/registry-index.json):
   - `geometry.json` (17 vector shapes, modifiers: `mirror`/`linear_array`/`radial_array`, `point_instancer`)
   - `materials-and-light.json` (gradients, 2-pass rim light, light cones, glows, shadows, fog, blend modes, 10 mood palettes)
   - `dynamics.json` (`verlet_chain`, `verlet_cloth`, `particle_emitter`, `fractal_path`, `beam_ray`, `shell_dome`, `smear_sweep`, `rigid_debris`, `weather_field`, `speed_lines`, `shockwave_ring`)
   - `rig-and-sockets.json` (universal articulated rig, 13 named sockets, 4 proportion presets, `actorGroups` crowd instancing)
   - `motion-atoms.json` (13 parameterized motor atoms incl. `keyframe_track` + `sync_marker` + 12 principles)
   - `audio-atoms.json` (composable synth graph: oscillators, noise colors, filters, envelopes, `repeat` crowd/applause/shutter bursts)
   - `cinematography.json` (framings, camera moves, transitions, `lower_third`, `speech_bubble`, `title`)
2. **Modular Engine (`packages/engine/`)** — `primitives.js`, `dynamics.js`, socket-aware `rig.js`, atom-powered `motions.js`, unified scene-graph `renderer.js`, and interactive `player.html` (100% backwards-compatible with v0.2 scenes!).
3. **Composable CC0 Foley Engine (`scripts/foley_synth.py`)** — evaluates arbitrary `audio.patches{}` graphs directly from `scene.json`.
4. **Developer Extension Guide & Contract Validator** — [`docs/extending-stick-it.md`](docs/extending-stick-it.md) + `scripts/validate.py` so future devs extend `stick-it` without breaking anything.

---

## Quick Start

```powershell
# 1. Install Python tools (once) via uv
uv venv .venv --python 3.10
uv pip install --python .venv\Scripts\python.exe numpy scipy pillow imageio-ffmpeg playwright

# 2. Validate primitive registry, schemas & examples
.venv\Scripts\python.exe scripts\validate.py

# 3. Render two completely different v0.3 primitives-only MP4 demos
.venv\Scripts\python.exe scripts\render.py render examples\v3-press-conference.json --out stick-it-output\v3-press-conference --format mp4 --poster-sec 2.7
.venv\Scripts\python.exe scripts\render.py render examples\v3-storm-clash.json --out stick-it-output\v3-storm-clash --format mp4 --poster-sec 3.1

# 4. Interactive preview player (live scrub, onion-skinning, debug bones)
python -m http.server 8765
# Open http://127.0.0.1:8765/packages/engine/player.html
```

---

## How `stick-it` Compares to `brag` / HyperFrames

| Dimension | `brag` + HyperFrames | `stick-it` |
|---|---|---|
| **Domain** | Product launch videos from real web UI/DOM | 2D stick-figure characters, stories & worlds |
| **Authoring Unit** | HTML/CSS/GSAP + `data-*` timeline attributes | Parametric `scene.json` + Canvas/SVG 2D rig engine |
| **Core Algorithm** | Deterministic time-seek `f(t)` in headless browser → FFmpeg | Deterministic time-seek `f(t)` (with pre-baked physics/Verlet cache!) → FFmpeg |
| **Motion Language** | Web transitions, typography, cards | 15-joint FK/IK rigs, anticipation, squash/stretch, smears, hitstop, arcs, Verlet scarves |
| **Worlds** | App screenshots, DOM components | Multi-layer parallax environments, lighting, silhouettes, weather, camera rigs |
| **Audio** | Bundled music + CC0 UI/impact SFX | Procedural frame-locked foley (footsteps, whooshes, impacts, wind/rain) + optional music bed |
| **Outputs** | MP4 + frame-0 poster JPG + share copy | MP4 (`16:9`/`9:16`/`1:1`), looping GIF, PNG poster/stills, sprite sheets |
| **Triggering** | `/brag` or launch-video prompts | Auto-triggered by natural language **or** `/stick-it` |

---

## Repository Map

```text
stick-it/
├── README.md
├── ROADMAP.md
├── LICENSE
├── plugin.json                     # Agent Plugins / Antigravity manifest (v0.1)
├── .claude-plugin/plugin.json      # Claude Code manifest (v0.1)
├── .codex-plugin/plugin.json       # Codex manifest (v0.1)
├── docs/
│   ├── architecture.md             # End-to-end deterministic pipeline & design
│   └── research-and-ecosystem.md   # Deep dive: datasets, libraries, audio, IDE specs
├── schemas/
│   └── scene.schema.json           # JSON Schema contract for a stick-it scene
├── dump/                           # Curated motion, world & cinematography library
│   ├── README.md
│   ├── rig/humanoid-15joint.json
│   ├── motions/locomotion-and-actions.json
│   ├── objects/props-and-fx.json
│   ├── worlds/environments.json
│   ├── cinematography/shots-and-principles.json
│   ├── audio/foley-recipes.json
│   ├── formats/output-profiles.json
│   └── datasets/open-sources.json
└── skills/
    └── stick-it/SKILL.md           # Seed AI IDE skill (auto-trigger + workflow)
```

---

## Quick Taste of the Core Principle

Every frame `i` at `fps` is computed deterministically from timestamp `t = i / fps`:

1. **Story → Beats → Shots** (hook, action arc, payoff, readable holds).
2. **Pre-baked Simulation** (if physics/Verlet/Pymunk is used, simulate forward at a fixed `dt` *once* into a frame cache so seeking to any `t` stays 100% deterministic and reproducible!).
3. **Rig Evaluation** (FK/IK joint solve + pose blending + smear detection + hitstop freeze frames).
4. **World & Camera Render** (parallax layers, atmospheric lighting, silhouettes, props, characters, VFX, letterbox/grain).
5. **Visual QA Gate** (render contact sheet of key beats & mid-transitions; inspect framing, grounding, contrast, and silhouettes before full export).
6. **Mux & Export** (FFmpeg → H.264 MP4 with frame-0 poster bake, palette-optimized GIF, or crisp PNG).

See [docs/architecture.md](docs/architecture.md) and [docs/research-and-ecosystem.md](docs/research-and-ecosystem.md) to dig in.

---

## License

MIT — see [LICENSE](LICENSE).
