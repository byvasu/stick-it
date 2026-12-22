---
name: stick-it
description: Create cinematic 2D stick-figure videos (MP4), looping GIFs, or stills/posters (PNG) from a plain natural-language prompt — no slash command required. Use whenever someone asks for a stickman, stick figure, 2D animated character scene, stick fight, animated GIF loop, whiteboard sketch animation, or cinematic 2D world animation.
---

# stick-it (v0.1 Design Seed)

> **Note:** This is the v0.1 seed skill defining the contract and creative workflow. The standalone CLI/engine runtime arrives in v0.2–v0.3 (see [ROADMAP.md](../../ROADMAP.md)). Until then, use the `dump/` library below directly when building deterministic HTML5 Canvas/SVG compositions.

Turn a plain prompt into a **cinematic 2D stick-figure video, looping GIF, or PNG poster** using deterministic frame capture (`frame = f(t)` with pre-baked physics/Verlet cache).

## Auto-Trigger & Format Routing

Trigger automatically on natural-language requests (even without `/stick-it`):
- `"GIF"`, `"loop"`, `"sticker"` → **`gif`** (default 2–5s, seamless loop, 15fps, palette-optimized)
- `"image"`, `"poster"`, `"still"`, `"wallpaper"`, `"thumbnail"` → **`png`** (single hero frame, optional transparent BG)
- `"video"`, `"short"`, `"reel"`, `"clip"`, `"story"`, `"animation"` → **`mp4`** (default 8–22s, 24 or 30fps, frame-0 poster baked)

Optional explicit flags when invoked as `/stick-it`:
`--format mp4|gif|png` · `--aspect 16:9|9:16|1:1` · `--style <preset>` · `--duration <s>` · `--loop` · `--no-audio`

## Workflow

1. **Read the library (`dump/`):**
   - Rig & proportions: `dump/rig/humanoid-15joint.json`
   - Motion primitives: `dump/motions/locomotion-and-actions.json`
   - Props & VFX: `dump/objects/props-and-fx.json`
   - Parallax world: `dump/worlds/environments.json`
   - Shots & 12 principles: `dump/cinematography/shots-and-principles.json`
   - Procedural foley: `dump/audio/foley-recipes.json`
   - Export specs: `dump/formats/output-profiles.json`
2. **Optional online reference (cache locally):**
   - If the prompt asks for a real-world move, palette, or CC0 SFX, search or inspect references *before* composing, download/cache anything used into `<output-dir>/assets/`, and record attribution in `credits.json`. Never fetch remote URLs during frame capture.
3. **Plan & Storyboard (`<output-dir>/plan.md`):**
   - Define hook (first 2s), visual arc, character silhouette/accessory (scarf, cape, hat, weapon), world mood, camera choreography, and audio event sheet.
4. **Compose (`<output-dir>/scene.json` + HTML5 Canvas/SVG renderer):**
   - Conform to `schemas/scene.schema.json`.
   - Enforce: constant bone lengths, 2-bone analytical IK for limbs, foot-lock grounding, Verlet secondary motion, velocity-driven smears, anticipation & squash/stretch, hitstop on heavy impacts, and depth-tinted back limbs.
   - Pre-bake stateful physics/Verlet/particles at fixed `dt` once so `renderFrame(i)` is 100% deterministic.
5. **Visual QA Gate:**
   - Capture keyframe stills + mid-transitions into a contact sheet PNG. Inspect silhouette contrast, foot grounding, framing, and text holds (≥ 0.3s/word). Fix before full render.
6. **Render & Mux:**
   - Synthesize frame-locked foley from `dump/audio/foley-recipes.json` (`numpy`/`scipy` or Web Audio offline).
   - Encode with system `ffmpeg` (or Python `imageio-ffmpeg` fallback).
   - For MP4, pick the strongest settled frame as `poster.jpg` and bake it as frame 0.
   - Write deliverables into `stick-it-output/` (timestamped if it already exists).
