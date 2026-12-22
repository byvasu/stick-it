# Extending `stick-it` (Non-Breaking Developer Guide)

This guide defines how future developers and AI agents can safely expand `dump/primitives/`, `packages/engine/`, and `scripts/` **without breaking existing scenes, plugins, or APIs**.

---

## 1. Golden Rules

1. **Primitives-only in core.** Never hardcode a character name, franchise, or single story scenario (`thor`, `katana_duel`, `press_conference`) into `packages/engine/`, `scripts/`, or `dump/primitives/`. Put scenario-specific assemblies inside `<output-dir>/assets/` or `scene.assets{}`.
2. **Additive-only within a major version (`0.x` / `1.x`).**
   - You **may** add new primitive IDs, optional fields with safe defaults, new audio sources, new socket names, and new modifier types.
   - You **must not** remove, rename, or invert the default behavior of existing IDs or required fields without bumping the major version and keeping a deprecation alias.
3. **Pre-bake everything stateful.** Any new simulation (cloth, rigid bodies, fluids, flocks/boids, springs) must advance inside `bakeScene()` at fixed `dt` and store immutable frame snapshots so `renderFrame(ctx, baked, frameIdx)` remains a **100% pure function of `frameIdx`**.
4. **Local-only during render.** Never fetch URLs inside `renderFrame()` or `player.html` capture mode. Online assets (SVG icons, BVH clips, CC0 SFX) are fetched/cached *before* rendering and logged in `credits.json`.
5. **Run the validator before every commit:**
   ```powershell
   .venv\Scripts\python.exe scripts\validate.py
   ```

---

## 2. Where Each Extension Belongs

| Want to add... | 1. Document in `dump/primitives/` | 2. Implement in runtime | 3. Contract check |
|---|---|---|---|
| **New 2D shape or modifier** | `geometry.json` (`shapes[]` or `modifiers[]`) | `packages/engine/primitives.js` (`drawShape` / `applyModifiers`) | Add minimal usage test in `examples/` |
| **New dynamic / VFX primitive** | `dynamics.json` (`primitives[]`) | `packages/engine/dynamics.js` + hook in `renderer.js` `bakeScene()`/`renderFrame()` | Must accept `startSec`, `endSec`, deterministic `seed` |
| **New body socket or rig proportion** | `rig-and-sockets.json` (`sockets[]` or `proportionPresets`) | `packages/engine/rig.js` (`getSocketTransform`) | Never change existing joint names (`pelvis`, `hand_r`, etc.) |
| **New atomic motor behavior** | `motion-atoms.json` (`atoms[]`) | `packages/engine/motions.js` (`evaluateMotion`) | Return normalized-`H` pose object; emit optional `events[]` |
| **New audio synthesis block** | `audio-atoms.json` (`sources[]`, `filters[]`, `envelopes[]`) | `scripts/foley_synth.py` (`eval_audio_patch`) | Keep peak <= `0.9` after soft limiter |
| **New camera move / overlay / transition** | `cinematography.json` | `packages/engine/camera.js` / `renderer.js` | Honor readability floor (`>= 0.3s/word`) |
| **New external dataset or SVG/BVH tool** | `dump/datasets/open-sources.json` | `scripts/<tool>.py` | Record license (`CC0`, `MIT`, `CC-BY`) clearly |

---

## 3. Step-by-Step Recipes

### Recipe A: Add a New Geometry Shape Primitive
1. Add its descriptor to `dump/primitives/geometry.json` under `shapes[]` (keep origin `(0,0)` centered or at the natural grip/base pivot).
2. Add a `case '<id>':` block in `drawShape()` inside `packages/engine/primitives.js`.
3. Honor common node properties automatically (`fill`, `stroke`, `strokeWidth`, `glowColor`, `glowBlur`, `blendMode`, `opacity`, `lineBoil`).
4. Run `scripts/validate.py` and render a smoke test frame.

### Recipe B: Add a New Stateful Dynamics / VFX Primitive
1. Add its parameter schema to `dump/primitives/dynamics.json`.
2. In `packages/engine/dynamics.js`, add a deterministic baker or pure evaluator taking `(spec, t, seed)`.
   - Use `createRng(seed)` from `math.js` — **never `Math.random()`**!
3. Register its `fx.type` inside `bakeScene()` (if stateful) and `drawFx()` in `packages/engine/renderer.js`.
4. Ensure it handles `t < startSec` and `t > endSec` as clean no-ops.

### Recipe C: Add a New Motion Atom
1. Add its descriptor & parameter defaults to `dump/primitives/motion-atoms.json`.
2. Add `case '<atom_id>':` in `evaluateMotion()` inside `packages/engine/motions.js`.
3. If the atom has rhythmic contacts/impacts (steps, taps, claps, landings), also emit events in `collectTrackEvents()`.
4. Never mutate shared module constants — always return a fresh pose object via `poseFrom()`.

### Recipe D: Add a New Composable Audio Primitive
1. Document it in `dump/primitives/audio-atoms.json`.
2. Implement it in `eval_source` / `apply_filter` / `make_envelope` inside `scripts/foley_synth.py`.
3. Avoid NaN/Inf on extreme cutoffs: clamp filter frequencies to `[20, 0.96 * nyquist]`.

### Recipe E: Adding a New Primitive Family Entirely
1. Create `dump/primitives/<family>.json` with `"schemaVersion": "0.3.0"`, `"family": "<id>"`, and `"description"`.
2. Register it in `dump/primitives/registry-index.json`.
3. `scripts/validate.py` automatically discovers and validates every family listed in `registry-index.json`!

---

## 4. Compatibility Matrix (v0.2 → v0.3)

All v0.2 scenes (`examples/neon-rooftop-run.json`, `examples/desk-aha-loop.json`, `examples/bvh-mocap-walk.json`) **must continue to render unmodified** in v0.3+:
- `scene.world.preset` falls back seamlessly to `packages/engine/worlds.js` when `scene.layers[]` is absent.
- Legacy `actor.accessories` (`scarf`, `headband_tails`) and `actor.heldProp` (`katana`) auto-map to the universal socket attachment pipeline.
- Legacy `motion` IDs (`run_cycle`, `jump_arc`, `sword_slash_arc`, `sit_and_type`, etc.) remain supported alongside the new general `motion-atoms`.
- Legacy `foley_synth.py` named SFX recipes remain supported alongside composable `audio.patches{}`.

---

## 5. Versioning Checklist When Releasing `0.x`
- Bump `version` in: `plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `pyproject.toml`.
- Update `ROADMAP.md` and `README.md`.
- Run `.venv\Scripts\python.exe scripts\validate.py`.
- Render **at least one v0.2 legacy scene** + **two distinct v0.3 primitive scenes** and visually inspect their `qa_contact_sheet.png`.
- Reinstall the local plugin directory (`C:\Users\Vasu\.gemini\config\plugins\stick-it\`) and verify `GetAllPlugins` reports it cleanly.
