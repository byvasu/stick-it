# Cinematic Set Dressing, Living Horizons & Shot Framing (`stick-it v3.2`)

Inspired by **Studio Ghibli**, **Makoto Shinkai**, and **Pixar** layout principles, a scene should **never** look like 3 props floating on a sterile wireframe grid!

## 1. Ban Bare Wireframe Grids by Default
- Reserve `texture: { kind: "grid" }` strictly for **sci-fi decks, cyber worlds, or math explainers**.
- For every real-world / cinematic / story prompt, use **`terrain_ground`** (`asphalt`, `grass`, `concrete`, `sand`, `stone`) paired with **`horizon_hills`** and/or **`distant_skyline`** + painted **`skyDome`** (`clouds`, `stars`, `glowColor`).

## 2. The Three-Plane Depth Law (Ghibli Composition)
Every hero camera angle should layer all three planes:
1. **Foreground (Scale & Tactile Edge):** Partial curb, shrub, tree branch, door frame, or opposite character shoulder grounding the lens inside the space.
2. **Midground (Action Zone):** Primary characters + active props with crisp silhouettes, soft shadows, and clear contact.
3. **Background (Inhabited World & Atmospheric Perspective):** Rolling hill silhouettes (`horizon_hills`), lit neighboring buildings (`distant_skyline`), clouds, and gentle exponential fog shifting distant hues cooler and softer.

## 3. "Obvious Context" Set-Dressing Checklist
Even when a user writes a short prompt ("a character beside a shop at night"), automatically add the obvious lived-in context:
- **Street / Shop:** `road_strip` (asphalt + raised curbs + dashed stripes), `distant_skyline` (warm lit windows), `shrub_cluster` along walls/curbs, `street_lamp`, `wheeled_chassis` parked car, `ambient_motes` drifting softly.
- **Park / Nature:** `terrain_ground` (`grass`), `horizon_hills`, multiple `tiered_canopy` trees at staggered Z depths, `shrub_cluster`, warm painted clouds, floating pollen/firefly `ambient_motes`.
- **Interior Room / Studio:** Textured floor (`wood_planks` / `tile_grid`), full back/side walls, `shelving_rack` / props filling corners, warm practical lamp vs cool fill light.

## 4. Pixar Character-to-Frame Ratios (Never Shrink Heroes in Emptiness!)
| Shot Type | Hero Height in Frame | Typical Lens | Purpose |
|---|---:|---:|---|
| **Establishing / Wide** | `25%–40%` | `24–28mm` | Geography & mood with rich background world |
| **Medium / Walk / Action** | `45%–65%` | `32–45mm` | Body language, footsteps, prop handoffs |
| **Over-the-Shoulder / Dialogue** | `55%–75%` | `35–50mm` | Connection & conversation (use clear sightlines!) |
| **Close-Up / Hero Reveal** | `70%–85%` | `50–85mm` | High emotion & crisp key-prop payoff |

## 5. Intentional *Ma* vs Accidental Emptiness
- ***Ma* (Ghibli negative space):** Calm sky, misty hills, or soft light giving the eye a deliberate place to breathe while framing an evocative world.
- **Accidental emptiness:** A bare flat grid plane stretching to the horizon with nothing else built. Always eliminate accidental emptiness with layered dressing!

## 6. Color Scripting (Warm vs Cool Contrast)
- Anchor every shot with a motivated temperature split: **warm practicals** (amber street lamp, golden shop windows, sunset glow) against **cool ambient shadows** (twilight indigo sky, slate asphalt, blue fog).
