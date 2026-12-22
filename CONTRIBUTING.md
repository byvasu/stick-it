# Contributing to `stick-it`

Thanks for helping grow `stick-it`!

## Core Principle: Primitives First

Keep the core engine **100% general-purpose**. Do not add scenario-specific presets (franchises, named characters, single-use story props) to `packages/engine/`, `scripts/`, or `dump/primitives/`. Instead:
- Add orthogonal, reusable primitives (shapes, modifiers, physics solvers, dynamics, sockets, motor atoms, audio synthesis blocks).
- Build scenario-specific demos inside `examples/` purely by composing primitives.

## Before Opening a PR

1. Follow the additive-only versioning rules in [docs/extending-stick-it.md](docs/extending-stick-it.md).
2. Run the automated test & contract suite:
   ```bash
   node scripts/test_physics_math.mjs
   python scripts/validate.py
   ```
3. If you change rendering, physics, or motion code, re-render at least one demo scene and inspect `qa_contact_sheet.png` + `qa_report.json`.
4. Never commit large scratch folders (`stick-it-output/`, `.venv/`, `node_modules/`).
