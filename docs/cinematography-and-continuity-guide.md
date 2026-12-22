# Cinematography, Continuity & Contact-Sync Guide (`v2.0`)

This guide encodes **real film grammar and physics-sync rules** so every `stick-it` video — **both `2d` and `3d`** — adds up seamlessly on the **first attempt**.

---

## 1. The Non-Negotiable Contact-First Law (Why Scenes Desync & How We Prevent It)

Never animate two interacting objects on *independent guessed timers*. Always anchor to **one exact contact event**:

1. **Declare `contactEvents[]` FIRST** — e.g.:
   - `release` at `t = 1.1s` (hand position)
   - `bounce` at `t = 1.9s` (ground plane `y = 0`)
   - `bat_impact` at `t = 2.4s` (**exact sweet-spot world coordinate**)
   - `boundary_hit` at `t = 4.6s` (exact target coordinate)
2. **Solve trajectories backwards/forwards from those exact points** using `compileTrajectoryChain` / `solveBallisticFixedTime3D` (`packages/engine-3d/physics3d.js` or `solveBallisticArc` in 2D `physics.js`).
   - Every segment's `start` **inherits** the previous segment's exact `end` (`C0` continuity — zero teleporting!).
3. **Time character anticipation → swing → follow-through AROUND `t_contact`:**
   - Anticipation coil ends ~`0.12–0.20s` **before** `t_contact`.
   - Swing peaks **ON** `t_contact` (never 10 frames early or late!).
   - Follow-through + hitstop (2–5f) + impact SFX + flash + camera shake trigger **ON** `t_contact`!
4. **Verify mathematically** with `auditContacts()` (`gapMeters <= tolerance`) before rendering!

---

## 2. Single Source of Truth Stage (No Disconnected Sub-Scenes!)

- **3D mode (`packages/engine-3d/`):** Build the **entire world ONCE** in `(X, Y, Z)` meters (`Y` up, `y = 0` ground plane). Place N cameras (`cam_wide`, `cam_ots`, `cam_closeup`, `cam_aerial`, `cam_orbit`). Every cut views the **exact same world, same actors, same ball, same lighting, same timestamp `t`**!
- **2D mode (`packages/engine/`):** Even in 2D, keep **one shared world coordinate space** — zoom/pan the virtual camera into the same stage instead of drawing a separate mismatched cutaway HTML!

---

## 3. Classic Film Grammar Rules (Both 2D & 3D)

| Rule | Meaning | How `stick-it` Enforces It |
|---|---|---|
| **180-Degree Rule** | Draw an imaginary line (axis of action) between interacting characters. Keep cameras on **one side** of that line so left/right screen direction never flips randomly. | `check180Rule()` in `continuity.js` flags axis crossings automatically! To cross legitimately, cut to a **neutral on-axis / overhead bridge shot** first. |
| **Eyeline Match** | If Character A looks frame-right/up, cut to Character B or the object positioned frame-left / at a matching height angle. | Wire `camera.lookAt` directly to the target actor/object ID! |
| **Match-on-Action** | Cut from Wide → Close-Up **mid-action** (mid-swing, mid-jump, mid-door-open) so continuous motion hides the edit. | Cut `edit[]` boundaries inside continuous trajectory/motion curves, not dead pauses. |
| **Shot / Reverse-Shot** | Alternate over-the-shoulder (OTS) angles keeping consistent screen sides (`A` left looking right, `B` right looking left). | Use mirrored OTS camera rigs anchored on the same side of the 180° line. |
| **Focal Length Psychology** | **24mm** (~53° FOV): epic scale, speed, establishing. **35–50mm** (~27–38°): natural story. **85mm** (~16°): compressed tension & dramatic close-ups. | `focalLengthToFovDeg(mm)` in `physics3d.js` matches real Blender full-frame lenses! |
| **J-Cuts & L-Cuts** | Start the next scene's sound **before** the picture cuts (**J-cut**), or let the previous scene's sound linger **after** the cut (**L-cut**). | `audioLeadSec` / `audioTrailSec` fields in `edit[]` (`extractAudioCuts()`). |
| **Rule of Thirds & Lead Room** | Place moving actors slightly off-center with extra space ahead of their velocity/gaze vector. | `lookAhead` offset in camera rig! |
| **Hitstop & Anticipation** | Freeze 2–5 frames on big contacts; coil opposite direction before fast strikes. | `syncMarkers[]` with `hitstopSec`, `cameraShake`, `invertFlash`. |

---

## 4. When to Choose `2d` vs `3d` Mode

Per `stick-it` design: **mode follows the user's prompt**:
- **No mention of 3D / multi-POV / orbit / stadium depth** → default **`2d`** (fast, crisp, graphic — still follows all contact-sync & continuity rules above!).
- **Mentions 3D, multiple camera angles/POVs, orbit/dolly/crane, sports pitch/court/stadium, architecture, or complex relative 3D motion** → automatically use **`3d`** (`packages/engine-3d/` + `scripts/render_3d.py`)!
