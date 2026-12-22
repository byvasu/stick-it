# Math, Physics & Reference Standards Guide (`v0.4`)

This document explains the **real deterministic math, physics, vector CSG, and Field/Primvars engines** built into `stick-it`, plus how they map directly to industry standards (**OpenUSD**, **Blender Geometry Nodes**, **Paper.js**, **VFXGen / Procedura**, and **`blender-procedural-animation-skill`**).

## 1. Architecture Map

```text
OpenUSD Concept             stick-it Equivalent
──────────────────────────  ─────────────────────────────────────────────────
UsdGeomXform                node { type: "group" | "xform", x, y, rotDeg, ... }
UsdGeomGprim                shapes in primitives.js (rect, polygon, svg_path, cutout...)
UsdGeomPointInstancer       point_instancer / actorGroups[] (expandInstancer)
Primvars + GN Fields        fields.js (evalField, applyPrimvars)

Blender GN Concept          stick-it Equivalent
──────────────────────────  ─────────────────────────────────────────────────
Modifiers                   mirror, linear_array, radial_array, smooth, offset, noise_jitter
Fields                      linear_ramp, sine_wave, noise (fBM), noise1d, falloff

Paper.js / 2D CSG           stick-it Equivalent
──────────────────────────  ─────────────────────────────────────────────────
Path smooth                 chaikinSmooth(pts, iterations, closed)
Path offset / inset         offsetPolygon(pts, deltaPx)
Hull / bounds / hit-test    convexHull, polygonBounds, polygonCentroid, pointInPolygon
Boolean cutout              { type: "cutout", outer: [...], holes: [...] } (evenodd)
```

## 2. Physics Solvers (`packages/engine/physics.js`)

| Solver | Key Function / Class | When to Use |
|---|---|---|
| **Damped Harmonic Spring** | `SpringDamper`, `evalAnalyticalSpring(t, from, to, {omega, zeta})` | Juicy pop-ins (`zeta ~ 0.45`), crisp UI (`zeta = 1.0`), smooth camera lag |
| **Ballistic Trajectory** | `solveBallisticArc(start, target, apexAboveHighest, g)` + `sampleBallistic` | Guarantees a thrown prop, arrow, ball, or jump lands *dead-center* on target! |
| **Nonlinear Pendulum** | `Pendulum` | Hanging lamps, chandeliers, swings, bells, wrecking balls |
| **2D Rigid-Circle Physics** | `CirclePhysicsWorld` | Bouncing/colliding spheres conserving linear momentum (`p = m·v`) |
| **2D Boids / Steering** | `BoidsFlock` | Birds, drones, fish, embers, fleeing/flocking motion |
| **2D Noise & fBM** | `noise2D`, `fbm2D` | Deterministic terrain ridges, clouds, turbulence, organic camera drift |
| **Arc-Length Splines** | `buildArcLengthTable` + `sampleConstantSpeed` | Smooth constant-speed motion along arbitrary Catmull-Rom curves |
| **Balance / COM Check** | `computeCenterOfMass`, `isStaticallyBalanced` | Verify posed characters look physically grounded |

## 3. Importing Open-Source SVG Icons (`scripts/import_svg_asset.py`)
Convert any `.svg` from **Kenney (CC0)**, **Lucide (MIT)**, **SVG Repo (CC0)**, or **Game-Icons.net (CC BY 3.0)** into a normalized, ready-to-attach `stick-it` `group` asset:

```powershell
.venv\Scripts\python.exe scripts\import_svg_asset.py icon.svg --id my_prop --size 80 --license "CC0 (Kenney)" --source "https://kenney.nl" --out asset.json
```

The generated asset centers `(0, 0)` on the icon's `viewBox`, preserves every `<path d="...">`, and attaches cleanly to ANY actor socket or scene layer!
