# Industry-Grade PBR & Agile Scene-by-Scene Pipeline (`stick-it v4.0`)

Why naive AI-generated 3D animations fail in practice:
1. **Dead flat "cardboard box" graphics:** Using `MeshStandardMaterial(metalness=0.9)` without an HDR `PMREMGenerator` `scene.environment` renders chrome & paint pitch-black/grey, while flat un-mapped colors lack micro-surface relief, roughness variation, and contact ambient occlusion.
2. **Fake glow spheres & polygonal VFX:** Faking headlights, police beacons, or explosions with giant translucent spheres looks amateurish compared to real linear HDR bright-pass Bloom and FBM-displaced volumetric shaders.
3. **Barren "desert highway" cities:** Cramming a multi-kilometer story into one huge empty coordinate plane with `distant_skyline` 120m away leaves 90% of the screen as empty dirt around a lone asphalt ribbon.
4. **Drowned/unchecked audio:** Playing an uploaded song at `0.86` gain with no SFX sidechain ducking buries motorcycle revs, sirens, tire screeches, and explosions.
5. **No closed-loop visual critique:** Rendering 9,000 frames in one blind pass without inspecting and fixing per-scene visual gaps wastes render time and ships obvious flaws.

`stick-it v4.0` solves all five structurally:

## Stage 0 — Dual-GPU Hardware Probe & Audio Beat Analysis
- `python scripts/hardware.py` discovers discrete + integrated GPUs via DXGI LUIDs and selects hardware H.264 ASICs (`h264_nvenc` / `h264_qsv` / `h264_amf`).
- `python scripts/audio_analyzer.py <music.mp3> --mode beats --out beat_map.json` measures exact BPM, `beatsSec[]`, `majorDrops[]`, and 4-band spectral balance BEFORE storyboarding.

## Stage 1 — Agile Scene-by-Scene Authoring (`scripts/scene_pipeline.py`)
Never cram multi-location stories into one 3km coordinate strip:
1. `python scripts/scene_pipeline.py init <project_dir> --title "..." --music <song.mp3>`
2. Build each scene centered near `(0, 0, 0)` (`scenes/scene_01.json`, `scenes/scene_02.json`, ...) with tight local shadow frustums and dense 3-plane set dressing.
3. `python scripts/scene_pipeline.py build-scene <project_dir> --scene-file scene_01.json --strict-qa`
4. Inspect `renders/scene_01/qa_contact_sheet.png`, `hero_01..04.jpg`, and `scene_critique.json`. Fix every flagged `[VISUAL GAP]` or `[AUDIO GAP]` on that scene immediately until `approved: true`!
5. Once `python scripts/scene_pipeline.py status <project_dir>` shows all scenes `APPROVED`, run the dedicated separate merge step:
   `python scripts/scene_pipeline.py merge <project_dir>`

## Stage 2 — Procedural Noise PBR + PMREM IBL + ACES/SSAO/HDR Bloom Post-FX
- **`packages/engine-3d/procedural_pbr.js`:** Seamless periodic 2D Perlin, FBM, Ridged Multifractal, and Cellular Worley noise synthesize matched **`map` + Sobel tangent-space `normalMap` + `roughnessMap` + neighbor-horizon `aoMap`** (`asphalt`, `brick_wall`, `sandstone`, `makrana_marble`, `plaster_stucco`, `cobblestone`, `concrete`, `wood_planks`, `brushed_metal`, `leather`, `grass`, `desert_earth`, `water_ripples`) plus procedural **PMREM HDR Sky/Studio IBL (`scene.environment`)**.
- **`packages/engine-3d/postfx3d.js`:** Multi-pass HalfFloat HDR render target → **16-tap Screen-Space Ambient Occlusion (SSAO)** + 5×5 depth-preserving bilateral blur → **Dual-Mip Separable Gaussian HDR Bloom** → **Academy ACES Filmic RRT/ODT Tone Mapping** → **Luma FXAA + Blue-Noise Dither**.

## Stage 3 — Real-World Urban, Vehicle, Demolition & Volumetric VFX Archetypes
- **Urban density:** `urban_street_corridor` & `building_facade` (storefronts, awnings, lit signs, balconies, AC units, cornices, rooftop tanks), `water_body`, `highway_jersey_barrier`, `road_strip`, `tiered_canopy`, `shrub_cluster`, `street_lamp`.
- **Vehicles & hero props:** `motorcycle_cruiser` (clearcoat tank, spoked wheels, brake rotor/caliper, beveled leather saddle, parabolic HDR headlamp), `utility_suv` (HDR police beacon bar), `freight_semi_truck`, `wheeled_chassis`, `tactical_charge` (dual C4 blocks, straps, twisted copper wires, live 7-segment LED countdown timer), and FBM-displaced volumetric `explosion_3d` (with scorch crater & physical tumbling 3D debris).

## Stage 4 — Closed-Loop Hard QA Gates (`--strict-qa`)
1. **7 Physics & Continuity Gates:** `footSlide` (`≤ 0.035m`), `interpenetration` (`≤ 0.045m`), `cameraOcclusion`, `groundContact`, `contacts`, `axis180`, `frustum`.
2. **Visual-Gap Critic (`scripts/visual_critic.py`):** Rejects black/blank start or end frames, oversized naked boxes, missing midground set dressing, and barren voids (`flatLowerVoidRatio > 0.62`).
3. **Audio Mix & Masking QA (`scripts/audio_analyzer.py` + `audio_mixer.py`):** Dynamic SFX sidechain ducking (`duckMusicUnderSfx: true`) + lookahead `-1.0 dBFS` limiter + audibility check (`sfxToMusicActiveDb >= -9.5 dB`).
