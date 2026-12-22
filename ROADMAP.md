# Roadmap

`stick-it` is being built iteratively so every layer is rock-solid and useful to AI coding agents from day one.

## v0.1 — Research, Architecture & Knowledge Dump (Current)
- [x] Deep-dive research on HyperFrames/`brag`, 2D kinematics, physics, datasets, audio synthesis, and multi-IDE plugin specs.
- [x] Create curated `dump/` library: 15-joint rig, motion primitives, props & VFX, parallax worlds, cinematography & 12 principles, procedural foley recipes, output profiles, and open-source dataset catalog.
- [x] Draft `scene.schema.json` contract and seed multi-IDE plugin manifests + `SKILL.md`.

## v0.2 — Deterministic Core Engine, Foley & BVH Bridge (Current)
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
