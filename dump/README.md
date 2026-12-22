# `stick-it` Knowledge & Motion Dump (`dump/`)

This directory is the **curated, machine-readable reference library** for `stick-it`. Both AI agents (when directing/composing a scene from a plain prompt) and the future deterministic runtime read from these JSON files.

## Files

| File | What's Inside |
|---|---|
| [`rig/humanoid-15joint.json`](rig/humanoid-15joint.json) | Canonical 15-joint 2D stick-figure skeleton: bone hierarchy, proportions, angle limits, FK/IK chains, secondary-motion anchors, silhouette & smear settings |
| [`motions/locomotion-and-actions.json`](motions/locomotion-and-actions.json) | 18 parametric motion primitives (idle, walk, run, sneak, crouch/jump/land, slide, climb, sit/type, wave, double-take, fall/tumble, punch combo, sword slash, parry, walk-away, victory bounce) with timing, phases, contact events, anticipation, hitstop, and smear windows |
| [`objects/props-and-fx.json`](objects/props-and-fx.json) | Reusable 2D stick-world props (weapons, vehicles, furniture, environment items, UI cards, portals) and VFX primitives (dust, sparks, smear arcs, shockwaves, speed lines, rain/snow/embers, god rays) |
| [`worlds/environments.json`](worlds/environments.json) | 10 cinematic parallax world presets with multi-layer depth specs, color palettes, lighting/mood, weather particles, ground physics, and recommended camera framing |
| [`cinematography/shots-and-principles.json`](cinematography/shots-and-principles.json) | The 12 animation principles translated into math/parameters + Alan Becker-style action rules + 16 cinematic shot types, camera moves, transitions, and composition rules |
| [`audio/foley-recipes.json`](audio/foley-recipes.json) | Procedural frame-locked foley synthesis recipes (footsteps, cloth whoosh, sword slash/clang, punch, jump, land, rain, wind, bell reveal, keyboard click) compatible with Python `numpy`/`scipy` and Web Audio API |
| [`formats/output-profiles.json`](formats/output-profiles.json) | Export specs for MP4 (16:9, 9:16, 1:1), looping GIF (`palettegen`/`paletteuse`), PNG stills/posters, sprite sheets, and QA contact sheets |
| [`datasets/open-sources.json`](datasets/open-sources.json) | Structured catalog of external datasets, open-source stick-figure repos, physics/rendering libraries, CC0 audio sources, and conversion notes |

## Conventions
- **Units:** Normalized rig heights (`1.0 H` = full standing character height from sole to crown). Canvas scales `H` per shot (typically `200px–380px` in a `1920x1080` frame for medium/wide cinematic shots).
- **Coordinate System:** `+X` right (default facing direction), `+Y` down (HTML5 Canvas / SVG standard). Angles in degrees, `0°` = right (`+X`), `+90°` = down (`+Y`), `-90°` = up (`-Y`).
- **Frame Rates:** `24` (cinematic) or `30` (smooth social/web) container fps; `stepOnTwos: true` steps character pose updates at half rate (`12`/`15` fps) while camera/VFX stay smooth.
- **Timing Windows:** Normalized `0.0–1.0` phase or exact seconds/frames at `24fps` baseline so motions scale cleanly across tempos.
