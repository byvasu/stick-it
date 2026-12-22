---
name: stick-it
description: Create cinematic 2D or true 3D stick-figure videos (MP4), looping GIFs, or stills/posters (PNG) for ANY scenario — sports, rallies, press conferences, explainers, comedy, tutorials, or action — from a plain natural-language prompt, no slash command required. Enforces real physics, exact contact sync, film continuity (180° rule, eyeline match, match-on-action, J/L cuts), and multi-POV Blender-like cameras.
---

# stick-it (v2.1 — Dual 2D + Full-Scale 3D Multi-POV + User Audio & Dialogue)

Turn **any** prompt into a **cinematic, physically accurate, contact-synced 2D or 3D stick-figure video (MP4), looping GIF, or PNG poster** — **built to look right on the first attempt.**

## Mode Selection (Always Follow User Prompt)

- **Default (`2d`):** If the prompt does **not** mention 3D, camera orbits, or multiple POV angles, use the crisp deterministic **2D scene-graph engine** (`packages/engine/` + `scripts/render.py`).
- **True 3D (`3d`):** Whenever the prompt mentions **3D, multiple angles/POVs, over-the-shoulder, orbit, crane/dolly, stadium/court/room geometry, or complex relative depth**, use the **unified Three.js + Rapier3D multi-POV engine** (`packages/engine-3d/` + `scripts/render_3d.py`)!
- Never draw separate disconnected cutaway HTML scenes that fail to match the main world! Build **ONE world once** and move virtual cameras inside it.

## Non-Negotiable Quality Laws (Read `docs/cinematography-and-continuity-guide.md`)

1. **CONTACT-FIRST SYNC:** Never time interacting objects on separate guessed timers.
   - Define `contactEvents[]` first (release, bounce, strike, catch, handoff).
   - Chain object paths with `compileTrajectoryChain` / `solveBallisticFixedTime3D` (3D) or `solveBallisticArc` (2D) so every segment inherits the exact previous endpoint (`C0` continuity — **zero teleporting, zero floating gaps**).
   - Time actor anticipation → explosive swing → follow-through **around** `t_contact` so impact lands on the exact contact frame!
2. **CONTINUITY & FILM GRAMMAR:**
   - **180° Rule:** Keep consecutive cameras on the same side of the axis of action unless passing through a neutral on-axis/overhead bridge shot (or intentional `allowAxisCross`).
   - **Eyeline Match & Match-on-Action:** Anchor `lookAt`/`trackTarget` to live world actors/objects; cut mid-action to hide edits.
   - **Lens Discipline:** `24–28mm` establishing, `35–50mm` story, `65–85mm` dramatic close-ups.
   - **J-Cuts & L-Cuts:** Use `audioLeadSec` / `audioTrailSec` so sound cushions cuts like real film.
3. **PRIMITIVES FIRST:** Assemble reusable props, gear, crowds, stages, VFX, and audio patches from `dump/primitives/` (zero scenario hardcoding).
4. **FIRST-ATTEMPT QA GATE (MANDATORY):**
   - For **2D**: `scripts/render.py render <scene.json> --out <dir> --format mp4|gif|png` → inspect `qa_contact_sheet.png` + `qa_report.json`.
   - For **3D**: `scripts/render_3d.py <scene.json> --out <dir> --format mp4|gif|png` → verify `qa_report_3d.json` shows **`contacts.ok: true`**, check `axis180` warnings, AND visually inspect `qa_contact_sheet.png` + `poster.jpg`!
   - Fix any floating hit, clipped limb, off-axis flip, or overlapping text **before delivering**.

## Runtime Paths & Verification

- `<stick-it-root>` = two levels up from `<skill-dir>`.
- Prefer `d:\work\stick-it\.venv\Scripts\python.exe` (or `<stick-it-root>/.venv/Scripts/python.exe`).
- 2D/3D engines run **100% offline** (Three.js `0.188` & Rapier3D `0.21` are vendored inside `packages/engine-3d/vendor/`).
- Optional external assets: `scripts/import_svg_asset.py` (CC0/MIT/CC-BY SVGs) & `scripts/bvh_to_stickit.py` (CMU/Mixamo/Motifect BVH mocap).

## User-Supplied Audio & Character-Wise Dialogue Transcripts (`v2.1`)

- **Audio:** Pass `audio.musicFile`, `audio.voiceFile`, `audio.extraClips[]`, or per-line `dialogue[].audioFile` (`.mp3`/`.wav`/`.ogg`/`.m4a`). `scripts/audio_mixer.py` mixes them with procedural foley, applies fade-in/out & **auto-ducking under dialogue**.
- **Dialogue Transcript:** Parse plain scripts (`SPEAKER: line` or `[MM:SS.ss - MM:SS.ss] SPEAKER: line`), `.srt`, or JSON via `scripts/transcript_parser.py` into `scene.dialogue[]`.
- Both **2D** and **3D** modes automatically animate speaking gestures (`speak_pulse` + animated mouth), render **character-anchored speech bubbles** (3D-projected above live head socket in 3D!) + speaker-colored subtitle bars, and export **`subtitles.srt`** alongside `video.mp4`!
- See `dump/primitives/dialogue-and-audio.json`, `dump/primitives/primitives-3d.json`, and `dump/primitives/lighting-and-shaders-3d.json`.
