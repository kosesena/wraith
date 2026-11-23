# Tasks: Lantern Night

Each task is done only when `npx wraith gate --req <ids>` exits 0 and the verdict table is reported. A Haunted requirement needs a stronger test first.

- [x] 1. Engine skeleton: types, constants, `nextRandom`, `newGame`, `level`, `fallSpeed`, `spawnInterval`, `streakMultiplier`, dt clamp. Tests: `test/engine.test.ts`.
  - _Requirements: 1.6, 2.2, 2.4, 2.8, 4.4, 6.2, 7.1, 11.1, 11.5, 11.6_
  - Gate: `npx wraith gate --req 1.6,2.2,2.4,2.8,4.4,6.2,7.1,11.1,11.5,11.6`
- [x] 2. Ghost movement and clamping in `step`.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
- [x] 3. Item falling, ground removal, spawning from the seeded generator, kind weights.
  - _Requirements: 2.1, 2.3, 2.5, 2.6, 2.7_
- [x] 4. Sweets: touch test, scoring with streak multiplier, missed sweet breaks streak.
  - _Requirements: 3.1, 3.2, 3.3, 6.1, 6.3, 6.4_
- [x] 5. Bats and pumpkins: life loss, life gain capped at 5, ground cases.
  - _Requirements: 4.1, 4.2, 4.3, 5.1, 5.2, 5.3_
- [x] 6. Levels: speed and spawn rate change with score; level never drops.
  - _Requirements: 7.2, 7.3, 7.4_
- [x] 7. Pause and game over: toggle, frozen state, over status, best score, restart.
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 9.1, 9.2, 9.3, 9.5_
- [x] 8. Purity and determinism properties (fast-check, independent oracles).
  - _Requirements: 11.2, 11.3, 11.4_
- [x] 9. Page: `web/index.html`, `style.css`, `main.ts` with loop, input, drawing, best-score storage, visibility pause, overlays. Verify by hand in a desktop and a phone-size browser; run `npm run build` and `npx tsc --noEmit`.
  - _Requirements: 8.5, 9.4, 9.6, 9.7, 10.1–10.6, 12.1–12.6_
  - Evidence: manual checklist in the final report (the gate cannot see the page, these stay Untested by design).
- [x] 10. Final: `npm test`, `npm run scan`, `npx wraith gate --req` for tasks 1 to 8, report the verdict table.
- [x] 11. Keep the ghost and lantern on screen at both edges (Requirement 13; amends 1.4). Update the engine clamp to 24..331, update existing boundary and property tests that use 336 to 331, add tests for 331 and 332 clamping and for the lantern edges in `test/page.test.ts`. No other behaviour changes.
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 1.4_
  - Gate: `npx wraith gate --req 1.4,13.1,13.2,13.3,13.4,13.5`
- [x] 12. Draw sharp at the screen's real pixel resolution (Requirement 14). Add pure `backingSize` to `web/ui.ts` with tests; in `web/main.ts` set the Backing size at start, on resize and on device pixel ratio change, and redraw; in `web/draw.ts` apply the scale transform and keep drawing in World units. Do not touch `src/engine.ts`. Add page tests with a fake canvas and ratio, and check by eye on a Retina screen and at several window sizes and zoom levels. Run `npm run build` and `npx tsc --noEmit`.
  - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10_
  - Gate: `npx wraith gate --req 14.1,14.5,14.8,14.10` (the page-only criteria 14.2, 14.3, 14.4, 14.6, 14.7, 14.9 stay Untested by design; report the manual checklist).
