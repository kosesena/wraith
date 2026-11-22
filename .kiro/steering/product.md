---
inclusion: always
---
# Product: WRAITH

WRAITH checks whether the tests behind each requirement in a Kiro spec actually protect it. A test that says `Validates: Requirements 1.2` is a claim, and WRAITH verifies the claim.

## How it works
1. Plant small bugs (mutants) in the code.
2. Run only the tests that claim to validate a requirement.
3. Trace every surviving mutant back to that requirement.

## Users
- Developers who write Kiro specs and tests, and want proof that tests guard their requirements.
- Reviewers and judges who read the results in the mansion viewer.

## Verdicts
Each requirement gets exactly one verdict:
- **Guarded**: every mutant in its code is caught by its tests.
- **Haunted**: its tests are green and claim to validate it, but mutants survive.
- **Untested**: no test claims to validate it.

`npx wraith gate` is the check used in the steering rule "no done without evidence". A Haunted requirement needs a stronger test before a task is done.

## Mansion viewer (`mansion/`)
- Three.js results viewer: one floor per spec, one room per requirement.
- Reads a `verdicts.json` file (override with the `?verdicts=` URL parameter). Falls back to `mansion/sample/verdicts.sample.json`, which is marked `"sample": true`.
- Shows tally chips (Guarded/Haunted/Untested), a room list, and a detail panel with tests, mutant counts and survivors.
- Includes a walkable ghost, audio, and Halloween props.

## Kiro Crew bots
- Bot models exist in `mansion/assets/bots/`: warden, butler, watchman, bughunter, scribe, gardener.
- They are characters in the mansion, built on Kiro's ghost.
- Their wiring to Kiro Crew (roles, tools) is not documented yet. Treat it as planned.

## Status
- Built for the Kiroween 2026 hackathon (Skeleton Crew category). Work in progress.
- The analysis engine (`wraith` CLI, `wraith gate`) is planned. It is not in the repo yet.
- License: MIT.
