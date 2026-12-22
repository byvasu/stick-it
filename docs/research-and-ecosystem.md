# Research & Ecosystem Deep Dive

This document captures the research done for `stick-it` v0.1 across rendering pipelines, 2D kinematics & physics, open-source motion datasets, existing stick-figure tools, procedural audio, Python/JS packages, and AI IDE plugin packaging.

---

## 1. Programmatic Video & Rendering Engines

| Tool | Stack | Strengths for `stick-it` | Limitations | Role in `stick-it` |
|---|---|---|---|---|
| **HyperFrames** (`heygen-com/hyperframes`) | HTML/CSS/JS + Playwright + FFmpeg | Apache 2.0, agent-native, no React build step, deterministic frame capture, great CLI (`check`, `preview`, `render`, `beats`) | Built for DOM/UI compositions rather than skeletal rigs | **Primary inspiration** + optional wrapper/host for MP4 compositions |
| **Remotion** | React + TypeScript + Headless Chrome | Huge ecosystem, `useCurrentFrame()`, clean studio preview | Commercial license restrictions for larger orgs; React boilerplate heavier for LLMs | Reference only |
| **Motion Canvas** | TypeScript generators (`yield*`) | MIT, beautiful procedural sequencing mental model & live scrubber | Tailored to technical diagrams; separate Vite runtime | Inspiration for generator-style action choreography |
| **Manim** (CE) | Python + Cairo/OpenGL + FFmpeg | MIT, great for math/diagrammatic explainers | Heavy install (LaTeX/Cairo), slow iteration, not character-rig focused | Optional future explainer plugin |
| **HTML5 Canvas 2D + SVG** | Native Browser API | Zero build step, blazing fast, full control over tapered strokes, blurs, gradients, blend modes, filters, and live preview | Needs Playwright/Chromium for headless MP4 export | **Recommended primary renderer** |
| **Rough.js** | JS/TS (MIT) | Instant hand-drawn sketchbook / whiteboard aesthetic on Canvas or SVG | Static styling only (no timeline or rigging) | Optional **Sketchbook / Line-boil style adapter** |
| **skia-python** | Python bindings to Skia | Hardware-grade 2D vector engine (same engine as Chrome), fast rasterization, rich shaders | No interactive browser preview out of the box | Best **pure-Python renderer alternative** |
| **pycairo** | Python bindings to Cairo | Crisp mathematical vector paths, SVG/PDF export | Verbose low-level API, native C deps on Windows | Alternative for static vector exports |
| **Pillow (`PIL`)** | Python | Simple compositing, filters, contact sheets, PNG/GIF writing | Slow/basic antialiasing for complex animated curves | Great helper for QA contact sheets & post-processing |

### Video Encoding Options
| Tool | Notes |
|---|---|
| **System `ffmpeg`** | Gold standard for H.264 MP4 (`libx264 -pix_fmt yuv420p -movflags +faststart`), two-pass GIF (`palettegen`/`paletteuse`), and frame-0 poster overlay |
| **`imageio-ffmpeg`** (Python) | Bundles an FFmpeg binary automatically — **huge win on machines without system FFmpeg** (like this Windows dev machine!) |
| **`av` (PyAV)** (Python) | Direct libavcodec bindings for streaming raw NumPy/Skia frames into video in memory with zero temp PNG files |

> **Environment Note (observed during v0.1 research):** On Windows dev setups, `node`, `npm`, `python`, `uv`, `git`, and `gh` are commonly installed while `ffmpeg` is often missing from `PATH`. `stick-it doctor` should detect this and seamlessly suggest `winget install Gyan.FFmpeg` / `brew install ffmpeg` OR automatically fall back to Python `imageio-ffmpeg` / bundled binary.

---

## 2. Kinematics, Rigging & Physics

Stick-figure animation shines when you combine **lightweight math solvers** with **classic 2D animation rules**:

### Inverse Kinematics (IK)
- **2-Bone Analytical IK (Law of Cosines):** Exact, branchless (with flip sign for elbow/knee bend direction), ~20 lines of code, zero iteration jitter. Ideal for **arms and legs**.
- **FABRIK (Forward And Backward Reaching IK):** Fast, natural multi-joint chains. Ideal for **spine lean, tentacles, grappling ropes, tails, multi-segment weapons**.
- **CCD (Cyclic Coordinate Descent):** Good fallback when strict per-joint angular limits are needed.

### Secondary Motion & Dynamics
- **Verlet Integration:** Stores `pos` + `prevPos` instead of explicit velocity; trivial distance constraints. Ideal for **scarves, capes, headbands, ponytails, hanging lamps, ropes**.
- **Hooke's Law Spring-Damper:** $F = -k(x - x_0) - c v$. Ideal for **squash & stretch recovery, head bob, camera follow lag, UI/prop pop-in bounce**.
- **2D Rigid Bodies (Optional):**
  - JS: **Matter.js** (MIT) for falling boxes, debris, swings, vehicles.
  - Python: **Pymunk** (Chipmunk wrapper, MIT) for deterministic physics simulations pre-baked to JSON keyframes.

### The "Alan Becker / 12 Principles" Formula in Code
1. **Anticipation** — compress/pull back 10–25% of duration before fast launch/strike.
2. **Squash & Stretch** — preserve approximate area (`scaleX = 1 / scaleY`) on impacts, jumps, landings.
3. **Slow In / Slow Out** — never linear; cubic-bezier or exponential easing tailored to mass.
4. **Arcs** — interpolate limb tips and thrown props along circular/quadratic arcs, not straight chords.
5. **Follow-Through & Overlapping Action** — offset distal joints by 2–5 frames behind root; drive scarves/hair with Verlet.
6. **Timing & Weight** — lighter = fewer frames & bouncy overshoot; heavier = longer anticipation, deeper squash, longer hitstop.
7. **Hitstop (Impact Freeze)** — pause impacted character(s) 3–8 frames while applying micro-jitter & shockwave.
8. **Dynamic Smears** — when limb tip speed exceeds threshold, draw tapered arc/wedge bridging `pose(t - dt)` to `pose(t)` (plus optional ghost trails).
9. **Silhouette Clarity** — ensure limbs & weapon separate cleanly against the torso and background luminance.
10. **Dynamic Camera** — subtle breathing drift on quiet shots, anticipation lead ahead of runner, crash zoom + Dutch tilt on climax, trauma-based decaying screen shake on impact.

---

## 3. Open-Source Datasets & Existing Stick-Figure Projects

### Human Motion Capture & Text-to-Motion Datasets
| Dataset / Project | Scale | Format | License | Value for `stick-it` |
|---|---|---|---|---|
| **CMU Graphics Lab MoCap** (`mocap.cs.cmu.edu`, `una-dinosauria/cmu-mocap`) | 2,500+ clips, 144 subjects | ASF/AMC & community BVH | Free for all uses (incl. commercial) | Goldmine of real walk, run, jump, dance, climb, martial-arts cycles convertible to 2D! |
| **AMASS** (`amass.is.tue.mpg.de`) | 11,000+ motions, 40+ hrs | SMPL/SMPL-H/SMPL-X | Academic/research (registration) | Unified skeleton across 15 mocap datasets (research reference) |
| **HumanML3D** (`EricGuo5513/HumanML3D`) | 14,616 motions + 44,970 text captions | 263-D feature vectors / skeleton | Research / MIT codebase | Benchmark for natural-language → motion descriptions & action taxonomy |
| **KIT-ML** | 3,911 motions + text annotations | XML/BVH | Academic/research | Complementary motion-language vocabulary |
| **Mixamo** (`mixamo.com`, HF mirrors like `jasongzy/Mixamo`) | Thousands of rigged artist animations | FBX / BVH | Free to use (check Adobe terms for redistribution) | Ultra-clean combat, parkour, idle, emote motions (great BVH conversion source) |
| **MediaPipe Pose / MoveNet** | Real-time 2D/3D (33 landmarks) | JSON coordinates | Apache 2.0 | **Killer feature:** convert any user video/photo into a clean 15-joint stick figure! |

### Stick-Figure Open-Source Repos & Formats
| Repo / Tool | Language | Key Takeaway |
|---|---|---|
| **`filippocalippo/StykAnimate-App`** | JS/Desktop | Open-source stick figure animator with IK, onion-skinning, timeline, and `.piv` compatibility |
| **`CodeByJJ/stick-figure-animation-kit`** | JS (MIT) | Zero-dependency articulated stickman poser, onion-skin Canvas, CLI SVG spritesheet generator |
| **`yemount/pose-animator`** | JS / TF.js | Maps real-time skeletal tracking onto SVG vector curves |
| **`vinceTheProgrammer/sticknodes-rs`** | Rust | Parser/writer for Stick Nodes `.nodes` files (format research reference) |
| **Pivot Animator (`.piv`/`.stk`) & Stick Nodes (`.nodes`/`.stknds`)** | Proprietary | Formats are *not* open standard — `stick-it` should use its own clean **open JSON schema** (`scene.schema.json`) while optionally importing community assets later |

---

## 4. Audio, Foley & Music Ecosystem

Great stick-figure animation feels *twice as expensive* when footsteps, cloth whooshes, punches, and rain are locked to the exact frame!

| Approach | Tools / Sources | Pros | Cons |
|---|---|---|---|
| **Procedural Foley (Python)** | `numpy` + `scipy.signal` | Zero copyrights (100% CC0 output), infinite pitch/weight variations, exact duration | Requires `python` + `numpy`/`scipy` (easy via `uv`) |
| **Procedural Foley (JS/Browser)** | Web Audio API `OfflineAudioContext` / `jsfxr` | Zero extra install, instant in Node/browser, deterministic seed | Slightly trickier for realistic room reverb |
| **Pre-recorded CC0 SFX Packs** | **Kenney.nl** (impact, interface, UI), **OpenGameArt** | Crisp, battle-tested, public domain (CC0) | Static files; need local bundling or caching |
| **Beat & Cue Analysis** | `librosa` (Python, like `brag`'s `analyze_music_cues.py`) or `hyperframes beats` | Snaps cuts, leaps, and impacts to strong beats | Only needed when pairing with a music track |

**Recommended Strategy for `stick-it`:**  
Ship **procedural foley recipes** (`dump/audio/foley-recipes.json`) as the zero-weight default (no bloated binary MP3/WAV packs inside git!), with an optional CC0 SFX pack importer and `librosa` beat-sync hook when the user supplies music.

---

## 5. Recommended Tech Stack (Hybrid JS Core + Optional Python Bridge)

| Layer | Primary Choice (Zero/Minimal Setup) | Optional Python Power-Up (via `uv`) |
|---|---|---|
| **Scene Contract** | JSON (`schemas/scene.schema.json`) | Pydantic validator |
| **Animation Core** | Zero-dep ESM TypeScript/JS (IK, Verlet, camera, smears, particles) | — |
| **Renderer** | HTML5 Canvas 2D (+ optional Rough.js sketch mode, SVG sprite export) | `skia-python` / `pycairo` headless batch renderer |
| **Physics (Optional)** | Custom Verlet + Matter.js | `pymunk` rigid-body pre-baker |
| **Capture & Export** | Playwright Chromium → FFmpeg (MP4 / GIF / PNG) | `imageio-ffmpeg` / `PyAV` fallback if system `ffmpeg` missing |
| **Audio** | Web Audio API offline synth | `numpy` + `scipy` procedural foley + `librosa` beat cues |
| **Motion Import** | Parametric library in `dump/motions/` | `bvh` parser (`CMU`/`Mixamo` → 2D) + `mediapipe` video→stickman |

Why this split?
- **Every AI IDE user has Node or can run a single HTML file immediately** — live preview works instantly with zero Python venv pain.
- **Python (`uv`) shines for heavy offline data tasks** — BVH mocap conversion, MediaPipe video-to-stickman tracking, `numpy`/`scipy` audio synthesis, and `imageio-ffmpeg` fallback encoding.

---

## 6. Multi-IDE Plugin Packaging (2026 Standard)

Following the pattern proven by `brag`, a single repo can support **every major AI IDE** cleanly:

| IDE / Agent | Discovery / Manifest | Skill Path |
|---|---|---|
| **Agent Plugins / Antigravity** | `plugin.json` (at repo root) | `skills/stick-it/SKILL.md` |
| **Claude Code** | `.claude-plugin/plugin.json` (+ `marketplace.json`) | `skills/stick-it/SKILL.md` |
| **Codex** | `.codex-plugin/plugin.json` | `skills/stick-it/SKILL.md` |
| **Cursor** | `.cursor/rules/` or Agent Skills `SKILL.md` | `skills/stick-it/SKILL.md` |
| **OpenCode / Generic Agents** | `SKILL.md` standard | `skills/stick-it/SKILL.md` |

The key to making it trigger **without a slash command** is crisp, intent-rich phrasing in the YAML `description` of `SKILL.md` so the host agent automatically selects `stick-it` whenever a user asks to make a stickman/stick-figure video, GIF, animation, or 2D character scene.
