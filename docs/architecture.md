# `stick-it` Architecture

## 1. Core Insight: What Makes HyperFrames & `brag` Work

Studying [HyperFrames](https://github.com/heygen-com/hyperframes) and [brag](https://github.com/latent-spaces/brag) reveals a winning three-part formula for AI-generated video:

1. **Agent-native authoring format** — plain web files (`index.html`, CSS, JS, JSON) instead of proprietary timelines or heavy React build graphs. LLMs write and debug them effortlessly.
2. **Deterministic frame capture (`frame = f(t)`)** — headless browser pauses, seeks directly to `t = frameIdx / fps`, waits for assets/fonts, and captures a pixel-exact frame. No dropped frames, no flaky real-time recording.
3. **Structured creative + QA workflow** — Plan/Storyboard → Brief/Scene Spec → Build → Visual Check Gate → Render → Poster Bake (frame 0 replaced with strongest settled frame for universal thumbnails) → Share Copy.

`stick-it` takes **that exact winning algorithm** and replaces generic DOM/UI slides with a **specialized 2D stick-figure animation engine**.

---

## 2. The Problem with Naïve LLM Stick-Figure Animation

If you ask an LLM to "draw a stickman running and jumping in HTML Canvas from scratch", it usually fails in predictable ways:
- **Robotic motion** — linear interpolation, no anticipation, no arcs, no squash-and-stretch, no follow-through.
- **Floating / moonwalking feet** — root slides independently from foot contact positions.
- **Broken anatomy** — bones stretch or knees bend backward because there are no length or angle constraints.
- **Flat, dead world** — a black stickman on a blank white rectangle with no lighting, parallax, props, or camera work.
- **Silent or desynced audio** — footsteps and hits don't align with actual contact frames.
- **Non-deterministic physics** — Verlet/Box2D steps depend on wall-clock delta, causing glitches when seeking frames.

`stick-it` solves **every one of those** structurally by separating the **AI Director** from the **Deterministic Stick Engine** and backing both with the curated `dump/` knowledge library.

---

## 3. End-to-End Pipeline

```text
User Prompt (natural language, NO slash command required, or /stick-it)
   │
   ▼
[1. Intent & Mode Router]
   ├─ Output format: video (.mp4) | gif (.gif) | still (.png) | spritesheet (.svg/.png)
   ├─ Aspect ratio:  16:9 landscape | 9:16 vertical | 1:1 square
   ├─ Mood / Style:  sketchbook | noir-silhouette | neon-rain | dojo-ink | alan-becker-vivid | flat-editorial
   └─ Duration / Loop: e.g. 10-25s narrative, or 2-5s seamless GIF loop
   │
   ▼
[2. Director & Storyboard Stage]  ──(references dump/ + optional online refs)──►  plan.md
   ├─ Logline, visual hook (first 2s), emotional arc
   ├─ Beat-by-beat shotlist (framing, camera move, action, VFX, audio cues, reading-time holds)
   └─ Character sheet (colors, proportions, accessories: scarf/cape/hat/weapon)
   │
   ▼
[3. Scene Composition]  ──────────────────────────────────────────────────────►  scene.json (+ custom hooks)
   ├─ Conforms to schemas/scene.schema.json
   ├─ References motion primitives from dump/motions/ (or BVH-converted clips)
   ├─ References world presets from dump/worlds/ + props from dump/objects/
   └─ References camera moves from dump/cinematography/
   │
   ▼
[4. Pre-Bake & Event Extraction Pass] (deterministic, fixed dt = 1 / (fps * substeps))
   ├─ Evaluates full timeline once:
   │    • FK / 2-bone analytical IK / FABRIK joint solve
   │    • Foot-lock ground clamping (prevents moonwalking & sinking)
   │    • Verlet secondary-motion chains (scarves, capes, ropes, hair)
   │    • Pymunk/Matter rigid-body prop simulations (optional)
   │    • Velocity vector tracking → smear windows
   │    • Hitstop time-dilation map (global & per-actor freeze frames)
   └─ Emits exact timestamped Event Log:
        footstep(surface, force), jump(), land(force), whoosh(speed), impact(weight), ui_pop()
   │
   ▼
[5. Deterministic Renderer] (HTML5 Canvas 2D / SVG — pure function of cached frame i)
   ├─ Layer 0: Sky / atmosphere / distant moon or sun / gradient
   ├─ Layer 1..N: Parallax silhouettes (far mountains → mid buildings → foreground rails)
   ├─ Layer N+1: Ground plane, puddles/reflections, cast shadows
   ├─ Layer N+2: Back VFX & props
   ├─ Layer N+3: Stick characters (tapered capsule limbs, subtle joint shading, accessories, smear arcs)
   ├─ Layer N+4: Front VFX (impact stars, sparks, dust puffs, speed lines, rain/snow)
   ├─ Layer N+5: Lighting & post (vignette, bloom glow, paper grain / ink jitter, letterbox)
   └─ Layer N+6: Optional typography (captions, titles, speech bubbles — held ≥ 0.3s/word)
   │
   ▼
[6. Visual QA Gate (`stick-it check`)]
   ├─ Captures keyframe stills + mid-transition frames into a contact sheet PNG
   ├─ Automated checks:
   │    • Subject bounding box inside safe frame (unless intentional edge exit)
   │    • Feet grounded within ±2px during contact frames
   │    • Foreground/background luminance contrast (readable silhouette!)
   │    • Text legibility & safe margins
   └─ Agent visually inspects stills and fixes awkward poses/framing BEFORE full render
   │
   ▼
[7. Audio Synthesis & Mix] (driven by Event Log from Step 4)
   ├─ Procedural foley (Web Audio offline or Python numpy/scipy from dump/audio/foley-recipes.json)
   ├─ Optional CC0 music bed (ducked under big impacts or voiceover)
   └─ Optional beat-sync grid for montage/action cuts
   │
   ▼
[8. Export & Delivery (FFmpeg / PyAV / imageio-ffmpeg)]
   ├─ MP4: H.264, yuv420p, +faststart, best settled frame baked as frame 0 poster
   ├─ GIF: Two-pass palettegen + paletteuse (Sierra/Bayer dither), tuned fps (12–20fps)
   ├─ PNG: Full-res hero poster or transparent-bg sticker/frame
   └─ Sprite Sheet: Horizontal PNG strip or SVG stack for games/web
```

---

## 4. Why "Pre-Bake Then Render" Beats Pure `f(t)` for Animation

HyperFrames uses pure `f(t)` because CSS/GSAP tweens are stateless functions of time. Stick-figure worlds add **stateful dynamics**:
- A scarf trailing behind a leaping ninja (Verlet integration).
- Dust particles settling after a slide.
- A falling boulder bouncing down steps (2D rigid body physics).
- Hitstop freeze frames pausing *one* part of the scene while camera shake continues.

If you run a simulation live during random seeking, frame 120 won't match frame 119.  
**Solution:** Run a fast headless **pre-bake pass** at fixed `dt = 1 / 120` (or `1 / 60`) *once* before capturing. Store compact typed arrays of joint coordinates, Verlet nodes, and particle states for every output frame. Then the renderer stays a **100% pure function of `frameIndex`**:

```js
renderFrame(frameIndex); // instant, deterministic, parallelizable across workers!
```

This also enables **instant scrubbing** in the live HTML preview player and **multi-worker frame capture** for fast renders.

---

## 5. Online Reference Integration (Without Breaking Determinism)

The user explicitly asked for `stick-it` to **refer to online stuff too**. To get the best of both worlds (fresh references + repeatable renders):

1. **Discovery / Inspiration Phase (online allowed):**
   - Look up cinematography/choreography references, real-world motion timings, color palettes, or open-source BVH/pose/CC0 SFX assets (e.g., CMU MoCap, Mixamo, Kenney.nl, OpenGameArt).
   - Optionally pull a real photo/video reference URL and convert pose landmarks locally via MediaPipe Pose into `stick-it` 15-joint keyframes.
2. **Pin & Cache Locally (offline-deterministic render):**
   - Download any chosen external asset into `<output-dir>/assets/` (or local `.stick-it-cache/` with license metadata).
   - Never fetch remote URLs during frame capture (`renderFrame` uses local data/assets only).
3. **Provenance Tracking:**
   - Record every external reference or CC0 asset in `<output-dir>/credits.json` so attribution and licenses stay clean.

---

## 6. Two-Tier Triggering for AI IDEs

Like `brag` works with natural language ("make a launch video"), `stick-it` should **NOT require users to remember a slash command or skill name**.

- **Skill Description Engineering:** Include clear, unmistakable natural-language triggers in `SKILL.md` frontmatter covering *stick man*, *stick figure*, *stickman animation*, *2D animated short*, *animated GIF of a character*, *cinematic stick fight*, *whiteboard stick sketch*, etc.
- **Explicit Command Support:** Also support `/stick-it` with optional flags (`--format mp4|gif|png`, `--aspect 16:9|9:16|1:1`, `--style`, `--duration`, `--loop`, `--no-audio`, `--draft`).
- **Auto-Format Detection:**
  - Mentions "GIF" / "loop" / "sticker" → `gif` (default 3–6s, seamless loop, 15fps).
  - Mentions "image" / "poster" / "illustration" / "frame" / "wallpaper" / "thumbnail" → `png` (single crisp hero frame, zero FFmpeg wait!).
  - Mentions "video" / "short" / "reel" / "clip" / "animation" / "story" / "scene" → `mp4` (default 8–20s, 30fps or stepped "animated on 2s" 12/15fps inside 24/30fps container for classic hand-drawn punch!).

---

## 7. Stylistic Superpower: "Animated on 2s" & Visual Modes

One secret behind why classic stick-figure animations (Alan Becker, Studio Ghibli, Spider-Verse) feel *more cinematic* than smooth 60fps CGI:
- **Camera moves, weather, and glow** update smoothly on **1s** (24/30fps).
- **Character key poses** can optionally step on **2s** (12/15fps) for snappy, punchy, hand-animated weight!
- **Smear frames** bridge the largest single-frame jumps during fast strikes/dashes.
- **Rough/ink jitter mode** (inspired by Rough.js) re-seeds subtle hand-drawn line wobble every 2–4 frames ("line boil") so even a standing idle character feels alive!
