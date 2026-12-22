---
name: stick-it
description: Create cinematic 2D stick-figure videos (MP4), looping GIFs, or stills/posters (PNG) from a plain natural-language prompt — no slash command required. Use whenever someone asks for a stickman, stick figure, 2D animated character scene, stick fight, animated GIF loop, whiteboard sketch animation, or cinematic 2D world animation.
---

# stick-it (v0.2)

Turn any plain natural-language prompt into a **cinematic 2D stick-figure video (MP4), looping GIF, or PNG poster** using `stick-it`'s deterministic Canvas/IK/Verlet engine, procedural CC0 foley synthesizer, optional BVH mocap converter, and headless Chrome + FFmpeg exporter.

## Skill & Runtime Location

`<skill-dir>` is the directory containing this `SKILL.md`. The `stick-it` root directory (`<stick-it-root>`) is **two levels up** from `<skill-dir>` (`<skill-dir>/../..`). If the Python virtual environment lives at `d:\work\stick-it\.venv\Scripts\python.exe` (dev checkout) or inside `<stick-it-root>/.venv`, prefer that Python executable; otherwise run with `uv run --project <stick-it-root> python ...`.

## Auto-Trigger & Format Routing

Trigger automatically on natural-language requests (even without `/stick-it`):
- `"GIF"`, `"loop"`, `"sticker"` → **`gif`** (2–6s, seamless loop, 15fps, palette-optimized)
- `"image"`, `"poster"`, `"still"`, `"wallpaper"`, `"thumbnail"` → **`png`** (single hero frame)
- `"video"`, `"short"`, `"reel"`, `"clip"`, `"story"`, `"animation"` → **`mp4`** (8–22s, 24fps, frame-locked procedural foley + frame-0 poster baked)

Optional explicit flags when invoked as `/stick-it`:
`--format mp4|gif|png` · `--aspect 16:9|9:16|1:1` · `--style <preset>` · `--duration <s>` · `--loop` · `--no-audio`

## End-to-End Workflow

1. **Read the curated `dump/` library** (in `<stick-it-root>/dump/`):
   - Rig: `rig/humanoid-15joint.json`
   - Motions: `motions/locomotion-and-actions.json` (plus `bvh_clip` for mocap!)
   - Props & VFX: `objects/props-and-fx.json`
   - Worlds: `worlds/environments.json` (`neon_rain_city`, `dusk_rooftops`, `bamboo_dojo`, `paper_sketchbook`, `cozy_desk_room`, `desert_canyon`, `snowy_ridge`, `space_window`, `abstract_spotlight_void`)
   - Cinematography & 12 principles: `cinematography/shots-and-principles.json`
   - Foley recipes: `audio/foley-recipes.json`
2. **Optional online reference (cache locally):**
   - If the user wants a specific move, palette, or CMU/Mixamo BVH clip, fetch/convert it *before* rendering. Store any downloaded files under `<output-dir>/assets/` and record attribution in `credits.json`. Never fetch remote URLs during frame capture.
   - To convert a 3D `.bvh` file into a `stick-it` 2D clip JSON:
     ```bash
     python <stick-it-root>/scripts/bvh_to_stickit.py input.bvh --out <output-dir>/clip.json --yaw 90
     ```
3. **Author `scene.json`** conforming to `<stick-it-root>/schemas/scene.schema.json`:
   - Write it inside `stick-it-output/<slug>/scene.json` (timestamp if folder exists).
   - Available motion tracks in `packages/engine/motions.js`: `idle_breathe`, `walk_cycle`, `run_cycle`, `sneak_tiptoe`, `jump_arc`, `power_slide`, `sword_slash_arc`, `hero_pose`, `idea_aha`, `punch_combo_3hit`, `sit_and_type`, `victory_bounce`, `wave_friendly`, `dramatic_walk_away`, `bvh_clip`.
   - Pick a strong **hook** (first 2s), **accessories** (`scarf`, `headband_tails`), **heldProp** (`katana`), **weather** (`rain_streaks`, `snow_drift`, `falling_petals`), **cameraMove** (`tracking_lead`, `slow_push_in`, `crash_zoom`, `locked_subtle_breath`), and **letterbox** for cinematic MP4s.
4. **Render & Generate QA Contact Sheet:**
   ```bash
   python <stick-it-root>/scripts/render.py render <output-dir>/scene.json --out <output-dir> --format mp4
   ```
   (Uses installed Chrome/Edge via Playwright + bundled `imageio-ffmpeg` automatically — no system `ffmpeg` required!)
5. **Visual QA Gate (REQUIRED):**
   - Open `<output-dir>/qa_contact_sheet.png` (and `poster.jpg` / `poster.png`).
   - Verify: clean silhouette contrast, no cut rim seams, grounded shadows, scarf drapes naturally, title text doesn't collide with props or characters, hero stays in frame.
   - If anything looks off, adjust `scene.json` and re-render before delivering!
6. **Live Interactive Preview (Optional):**
   - Open `<stick-it-root>/packages/engine/player.html` via local HTTP server for scrubbing, onion-skinning, and debug bone overlay.
7. **Deliver:**
   - Tell the user the exact path to `video.mp4` (+ `poster.jpg`), `animation.gif`, or `poster.png`, plus a one-line summary of the creative direction and an offer to tweak a shot, style, or motion!
