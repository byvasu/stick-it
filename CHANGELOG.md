# Changelog

All notable changes to `stick-it` are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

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
