# Roadmap

`stick-it` is being built iteratively so every layer is rock-solid and useful to AI coding agents from day one.

## v0.1 — Research, Architecture & Knowledge Dump (Current)
- [x] Deep-dive research on HyperFrames/`brag`, 2D kinematics, physics, datasets, audio synthesis, and multi-IDE plugin specs.
- [x] Create curated `dump/` library: 15-joint rig, motion primitives, props & VFX, parallax worlds, cinematography & 12 principles, procedural foley recipes, output profiles, and open-source dataset catalog.
- [x] Draft `scene.schema.json` contract and seed multi-IDE plugin manifests + `SKILL.md`.

## v0.2 — Deterministic Core Engine (Browser Canvas/SVG)
- [ ] Zero-dependency TypeScript/ESM runtime (`packages/engine/`):
  - `rig.ts`: 15-joint skeleton, FK, 2-bone analytical IK, FABRIK, joint angle limits.
  - `motion.ts`: Pose blending, cubic/spring easing, anticipation/overshoot helpers, foot-lock grounding, contact event emitters.
  - `secondary.ts`: Fixed-timestep Verlet chain solver (scarves, capes, ropes, hair) with pre-baked cache for deterministic seeking.
  - `effects.ts`: Velocity-driven smear arcs, dust puffs, impact flashes, speed lines, shockwaves, rain/snow/embers.
  - `camera.ts`: Dolly, pan, zoom, follow with deadzone, crash zoom, Dutch tilt, trauma-based screen shake, letterbox.
  - `world.ts`: Multi-layer parallax renderer + crisp ink/rough-sketch/neon/silhouette visual styles.
- [ ] Live HTML preview player with scrubber, onion-skinning toggle, and debug bone overlay.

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
