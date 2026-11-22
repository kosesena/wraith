---
inclusion: always
---
# Tech stack

Items marked (planned) are not in the repo yet.

## Core (planned)
- Language: TypeScript.
- Runtime: Node 22.
- Test runner: vitest.
- Mutation testing: StrykerJS with `coverageAnalysis: "perTest"`. This lets WRAITH know which tests cover each mutant, so it can map survivors to requirements.
- Package: published on npm as `@kosesena/wraith` (planned). The CLI binary is `wraith`.

## Mansion viewer (exists)
- Plain ES modules and HTML. No build step, no package.json.
- Three.js 0.170.0, loaded through an import map from jsDelivr (`three@0.170.0`).
- Addons used: GLTFLoader, DRACOLoader, OrbitControls, EffectComposer, bloom, GTAO, OutputPass, RoomEnvironment, SkeletonUtils.
- Assets: `.glb` models, textures and `rooms.json` in `mansion/assets/`.
- Fonts come from Google Fonts.

## Commands
- Preview the viewer: `python3 mansion/serve.py [port]` (default port 4410, sends `Cache-Control: no-store`). Then open `http://127.0.0.1:4410/`.
- Custom results: `http://127.0.0.1:4410/?verdicts=<url>`.
- Gate (planned): `npx wraith gate` exits 0 only when the listed requirements are not Haunted.
- Tests (planned): `npx vitest run`.
- Mutation run (planned): `npx stryker run`.

## Conventions
- Test names end with requirement IDs such as `[R1.2]`, or `[infra]`. See `tests-cite-requirements.md`.
- `.gitignore` excludes `node_modules/`, `dist/`, `coverage/`, `reports/`, `.stryker-tmp/`, `.env*`.
- Third-party asset credits are in `mansion/CREDITS.md`.
