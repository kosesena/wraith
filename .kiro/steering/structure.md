---
inclusion: always
---
# Repository structure

```
README.md          project overview and verdict table
LICENSE            MIT
skeleton/          the WRAITH kit: Kiro project template (steering, hooks, MCP)
apps/              two applications built from skeleton/
mansion/           Three.js results viewer
.kiro/steering/    steering docs for this repo
packages/          (planned) packages/wraith-core
```

## skeleton/
- Currently only a README. Specs, steering and hooks are created inside Kiro.
- Goal: a template with steering, hooks and MCP pre-wired.

## apps/
- Currently only a README. Two applications built from `skeleton/`. Which ones is still to be decided.

## mansion/
- `index.html`: HUD, styles, import map (Three.js 0.170.0).
- `main.js`: scene setup, verdict loading, room list, detail panel.
- `interior.js`: room interiors. `ghost.js`: walkable ghost, input. `companion.js`: cat.
- `halloween.js`: bats, leaves, candles, witch. `lightpool.js`: lighting. `audio.js`: sounds.
- `assets/`: `mansion.glb`, `ghost.glb`, `kiro.glb`, `specter.glb`, `bots/`, `paintings/`, `props/`, `textures/`, `rooms.json`.
- `sample/verdicts.sample.json`: demo data with `spec`, `generatedAt`, `requirements[]`. Each requirement has `id`, `title`, `verdict`, `tests`, `mutants {total, killed}`, `survivors`.
- `serve.py`: local no-cache server. `CREDITS.md`: asset credits.

## .kiro/
- `steering/evidence-before-done.md` (always): no "done" without `wraith gate` passing.
- `steering/no-fake-tests.md` (always): tests must be able to fail.
- `steering/tests-cite-requirements.md` (fileMatch `**/*.test.ts`): test names cite requirement IDs.
- `product.md`, `tech.md`, `structure.md` (always): foundational context.

## packages/wraith-core (planned)
- Will hold the engine: parse spec requirements, read test citations, run Stryker, map survivors to requirements, emit `verdicts.json` for the mansion, and back `wraith gate`.
- Does not exist yet.
