# stick-it

> **Turn a plain prompt into a cinematic 2D stick-figure video, GIF, or still — right inside your AI IDE.**

`stick-it` is an AI IDE plugin and skill (for **Antigravity**, **Claude Code**, **Cursor**, **Codex**, and **OpenCode**) inspired by the deterministic, browser-captured rendering architecture of [HyperFrames](https://github.com/heygen-com/hyperframes) and the creative workflow of [brag](https://github.com/latent-spaces/brag) — **specialized 100% for 2D stick-figure characters, kinematic motion, parallax worlds, and cinematic storytelling.**

When a user asks (even *without* typing a slash command):
- *"Make a 12-second cinematic video of a stickman running across neon rooftops in the rain and leaping over a gap"*
- *"Create a looping GIF of a stick figure thinking at a desk, then getting a lightbulb idea"*
- *"Generate a dramatic silhouette poster of two stickmen clashing swords at dusk"*

`stick-it` plans the story and shots, composes a **deterministic pure-function-of-time scene** using articulated IK/FK rigs, Verlet secondary motion, smears, hitstop, dynamic camera rigs, parallax worlds, and frame-locked procedural foley, inspects rendered keyframe stills, and exports **MP4**, **GIF**, or **PNG** (plus optional poster frame baked as frame 0).

---

## Status: v0.1 — Research & Foundation Dump

This repository currently holds:
1. **Product idea & technical architecture** (comparing HyperFrames / `brag` and designing a dedicated stick-figure engine).
2. **Ecosystem research** (rendering engines, IK/physics math, open-source motion datasets like CMU MoCap/AMASS/HumanML3D/Mixamo, existing stickman repos, procedural audio synthesis, and Python vs JS/TS packages).
3. **Structured knowledge dump (`dump/`)** — machine-readable JSON collections of rigs, locomotion/action primitives, props & VFX, parallax worlds, cinematography & 12-principle rules, foley synthesis recipes, output profiles, and online datasets.
4. **Seed multi-IDE plugin scaffolding** (`plugin.json`, `.claude-plugin/`, `.codex-plugin/`, `skills/stick-it/SKILL.md`, and `schemas/scene.schema.json`).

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
