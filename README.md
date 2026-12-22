# stick-it

> **Turn a plain prompt into a cinematic 2D stick-figure video, GIF, or still — right inside your AI IDE.**

`stick-it` is an AI IDE plugin and skill (for **Antigravity**, **Claude Code**, **Cursor**, **Codex**, and **OpenCode**) inspired by the deterministic, browser-captured rendering architecture of [HyperFrames](https://github.com/heygen-com/hyperframes) and the creative workflow of [brag](https://github.com/latent-spaces/brag) — **specialized 100% for 2D stick-figure characters, kinematic motion, parallax worlds, and cinematic storytelling.**

When a user asks (even *without* typing a slash command):
- *"Make a 12-second cinematic video of a stickman running across neon rooftops in the rain and leaping over a gap"*
- *"Create a looping GIF of a stick figure thinking at a desk, then getting a lightbulb idea"*
- *"Generate a dramatic silhouette poster of two stickmen clashing swords at dusk"*

`stick-it` plans the story and shots, composes a **deterministic pure-function-of-time scene** using articulated IK/FK rigs, Verlet secondary motion, smears, hitstop, dynamic camera rigs, parallax worlds, and frame-locked procedural foley, inspects rendered keyframe stills, and exports **MP4**, **GIF**, or **PNG** (plus optional poster frame baked as frame 0).

---

## Status: v0.2 — Working Engine, Foley Synth, BVH Bridge & Local Plugin

Everything in v0.2 is **built, verified, and runnable right now**:
1. **Zero-dependency JS/Canvas 2D engine** (`packages/engine/`) — 15-joint FK/2-bone analytical IK + FABRIK rig, Verlet scarf/headband chains, 2-pass unified silhouette rim lighting, smears, hitstop, trauma screen shake, 9 parallax world presets, weather, and interactive live preview player (`player.html`) with onion-skinning & debug bone overlay.
2. **Python BVH → `stick-it` 2D converter** (`scripts/bvh_to_stickit.py`) — parses real hierarchical `.bvh` mocap files (CMU MoCap, Mixamo, etc.) into normalized 17-joint 2D animation clips (includes `--generate-sample` for offline testing).
3. **Procedural CC0 foley synthesizer** (`scripts/foley_synth.py`) — generates frame-locked stereo WAV audio (footsteps, puddle splashes, blade whooshes, metal clangs, punches, landings, chimes, rain, wind) straight from the motion event log with `numpy` + `scipy`.
4. **Deterministic Chrome + FFmpeg renderer** (`scripts/render.py`) — captures exact frames from installed Chrome/Edge via Playwright, builds a QA contact sheet, mixes audio, and exports **MP4** (with frame-0 poster bake), palette-optimized **looping GIF**, or **PNG** poster using bundled `imageio-ffmpeg` (no system `ffmpeg` required!).
5. **Curated `dump/` library & multi-IDE plugin manifests** — auto-triggers from natural language prompts or `/stick-it`.

---

## Quick Start

```powershell
# 1. Install Python tools (once) via uv
uv venv .venv --python 3.10
uv pip install --python .venv\Scripts\python.exe numpy scipy pillow imageio-ffmpeg playwright

# 2. Check environment (detects Chrome/Edge + bundled FFmpeg automatically)
.venv\Scripts\python.exe scripts\render.py doctor

# 3. Render flagship MP4 demo (with procedural foley + frame-0 poster bake)
.venv\Scripts\python.exe scripts\render.py render examples\neon-rooftop-run.json --out stick-it-output\neon --format mp4 --poster-sec 7.8

# 4. Render seamless looping GIF demo
.venv\Scripts\python.exe scripts\render.py render examples\desk-aha-loop.json --out stick-it-output\desk --format gif

# 5. Convert a BVH mocap clip (or generate a sample) -> 2D stick-it clip
.venv\Scripts\python.exe scripts\bvh_to_stickit.py --generate-sample examples\sample_walk.bvh --out examples\clips\sample_walk_clip.json
.venv\Scripts\python.exe scripts\render.py render examples\bvh-mocap-walk.json --out stick-it-output\bvh --format gif
```

Interactive preview player (live scrub, onion-skinning, debug bones):
```powershell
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
