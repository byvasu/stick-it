---
name: stick-it
description: Create cinematic 2D stick-figure videos (MP4), looping GIFs, or stills/posters (PNG) for ANY scenario — rallies, press conferences, explainers, comedy, tutorials, sports, or action — from a plain natural-language prompt, no slash command required. Builds custom reusable assets on demand from general-purpose primitives.
---

# stick-it (v0.3 — Primitives-First)

Turn **any** plain prompt into a **cinematic 2D stick-figure video (MP4), looping GIF, or PNG poster**.

> **Core rule:** Never limit yourself to built-in scenario presets or write a giant one-off HTML script. **First build the exact props, gear, crowds, environments, VFX, and sounds the prompt needs out of `dump/primitives/`**, then stage and shoot them on `stick-it`'s deterministic scene graph!

## Runtime Paths

- `<stick-it-root>` = two levels up from `<skill-dir>` (`<skill-dir>/../..`).
- Prefer `d:\work\stick-it\.venv\Scripts\python.exe` (or `<stick-it-root>/.venv/Scripts/python.exe`) when present.

## Auto-Trigger & Format Routing (no slash command required)

- `"GIF"`, `"loop"`, `"sticker"` → **`gif`** (2–6s, seamless loop, 15fps, palette-optimized)
- `"image"`, `"poster"`, `"still"`, `"wallpaper"`, `"thumbnail"` → **`png`** (single hero frame)
- `"video"`, `"short"`, `"reel"`, `"clip"`, `"story"`, `"animation"` → **`mp4`** (8–22s, 24fps, procedural audio + frame-0 poster baked)

## The 4-Stage Improvisational Workflow

### 1. BREAKDOWN
Parse the prompt into the exact ingredients needed:
- **World / depth layers** (sky/backdrop, midground structures, foreground occluders like podiums/barriers/tables, lighting cones, reflections)
- **Actors & crowds** (proportion presets, colors/rims, instanced `actorGroups[]` for crowds/audiences/formations)
- **Custom assets & socket attachments** (hats, helmets, masks, ties, instruments, microphones, podiums, vehicles, banners, tools, weapons — anything!)
- **Dynamics / VFX** (`verlet_chain`, `verlet_cloth`, `particle_emitter`, `fractal_path`, `beam_ray`, `shell_dome`, `smear_sweep`, `rigid_debris`, `flash_radial`, `weather_field`)
- **Audio synthesis patches** (composable noise/oscillator/filter/envelope/repeat graphs for applause, shutters, thunder, impacts, footsteps, wind, rain, sirens, chimes)
- **Typography & sync** (`title`, `lower_third` broadcast chyrons, `speech_bubble`, `syncMarkers[]` locking shakes/flashes/SFX to shared timestamps)

### 2. BUILD ASSETS FIRST (from `dump/primitives/`)
Read `dump/primitives/registry-index.json` and the orthogonal primitive catalogs:
- `geometry.json` — shapes, paths, gradients, modifiers (`mirror`, `linear_array`, `radial_array`), `point_instancer`
- `materials-and-light.json` — fills, rims, cones, glows, shadows, blend modes, color harmonies
- `dynamics.json` — cloth/chains, fractal bolts, beams, domes, smears, rigid debris, weather
- `rig-and-sockets.json` — universal sockets (`head`, `face`, `neck`, `chest`, `back`, `pelvis`, `hand_l/r`, `foot_l/r`, `ground_under`) & proportion presets
- `motion-atoms.json` — parameterized atoms (`locomote`, `speak_pulse`, `crowd_cheer`, `gesture_oscillate`, `recoil_impulse`, `pose_hold`, `sit_rest`, `keyframe_track`, `bvh_clip`)
- `audio-atoms.json` — composable synth graph primitives (`sources`, `filters`, `envelopes`, `repeat`)
- `math-and-physics.json` — deterministic springs, ballistics, pendulums, impulse collisions, boids, fBM noise, arc-length splines, CSG cutout/smooth/offset & Fields/Primvars
- `cinematography.json` — framing, camera moves, transitions, overlays

Optional online references (`dump/datasets/open-sources.json`):
- For complex silhouettes, import CC0/CC-BY SVGs (`scripts/import_svg_asset.py` → `svg_path` node) or convert real `.bvh` mocap (`scripts/bvh_to_stickit.py`). Cache locally under `<output-dir>/assets/` and record license attribution in `credits.json`. Never fetch URLs during capture.

Physics & math layer (`packages/engine/physics.js`, `geometry_ops.js`, `fields.js`):
- Use `scene.physics[]` for `pendulum`, `ballistic_arc` (exact target hit), `circle_world` (momentum-conserving collisions), and `boids_flock` steering!
- Use `cutout` (boolean even-odd holes), `smooth_poly` (Chaikin curves), `xform`, and `primvars` (Fields) for rich vector assets!

### 3. STAGE, CHOREOGRAPH & RENDER
Write `<output-dir>/scene.json` with `assets{}`, `layers[]`, `actors[]`, `actorGroups[]`, `fx[]`, `syncMarkers[]`, `shots[]`, `overlays[]`, and `audio.patches{}` — then render:

```bash
python <stick-it-root>/scripts/render.py render <output-dir>/scene.json --out <output-dir> --format mp4
```

### 4. VISUAL QA GATE (REQUIRED)
Always inspect `<output-dir>/qa_contact_sheet.png` (and `poster.jpg` / `poster.png`):
- Verify figure-ground silhouette contrast, grounded shadows, natural cloth drape, clean socket attachment alignment, zero awkward text overlaps, and clear narrative beat flow.
- Fix any issue in `scene.json` and re-render before delivering.

### Extending `stick-it`
See `<stick-it-root>/docs/extending-stick-it.md` and run `python <stick-it-root>/scripts/validate.py` before committing changes.
