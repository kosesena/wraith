# Implementation Plan: wraith-core

Every test is named with `[R x.y]` or `[infra]`. A task is done only when `npx wraith gate --req <its requirements>` exits 0 (see `evidence-before-done.md`). Bootstrap tasks before the gate exists use plain `vitest run` and are marked.

- [ ] 1. Scaffold the package
  - [ ] 1.1 Create `packages/wraith-core` with `package.json` (type module, Node >=22, `bin.wraith`, `typescript`, vitest, fast-check, stryker as dev/peer deps), strict `tsconfig.json`, and `src/index.ts` stub
    - _Requirements: 9.3, 9.5_
  - [ ] 1.2 Add `stryker.config.json` with `coverageAnalysis: "perTest"`, vitest runner and `json` reporter
    - _Requirements: 10.2_
  - [ ] 1.3 Add `src/types.ts` and `src/errors.ts` with the data models and `WraithError`
    - _Requirements: 6.2, 9.1_

- [ ] 2. Hand-written fixtures
  - [ ] 2.1 Create `test/fixtures/demo/` with a spec, source, tests, a Stryker report (one guarded, one haunted with two survivors, one untested, one mutant killed only by a non-citing test) and the expected `verdicts.json`, all written by hand
    - _Requirements: 10.4, 4.6_

- [ ] 3. Requirements parser
  - [ ] 3.1 Write failing tests for ID extraction, numbering, order, duplicates, empty and missing file
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [ ] 3.2 Implement `parseRequirements`
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7_
  - [ ] 3.3 Property test: numbering round trip (Property 11)
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6_

- [ ] 4. Citation parser
  - [ ] 4.1 Write failing tests: name citations, comment citations, union, `[infra]`, nested `describe` names, dynamic titles, unknown IDs
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_
  - [ ] 4.2 Implement `parseCitations` with the TypeScript AST and test file discovery
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8_
  - [ ] 4.3 Property test: citation round trip (Property 10)
    - _Requirements: 2.1, 2.2, 2.3_

- [ ] 5. Report reader
  - [ ] 5.1 Write failing tests: valid report, schema version, invalid JSON, missing `coveredBy`, test and mutant resolution, original code slice
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [ ] 5.2 Implement `readReport`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [ ] 5.3 Detect failed citing tests and raise the named error
    - _Requirements: 4.11_

- [ ] 6. Verdict engine
  - [ ] 6.1 Write failing example tests on the demo fixture for each verdict, foreign kills, Timeout, excluded statuses, shared mutants, empty coverage warning
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [ ] 6.2 Implement `computeVerdicts`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_
  - [ ] 6.3 Property tests with independent oracle: Properties 1, 2, 3, 4, 5, 8, 9
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [ ] 6.4 Property test: determinism under input shuffling (Property 6)
    - _Requirements: 4.9, 4.10_

- [ ] 7. Survivors and verdicts file
  - [ ] 7.1 Write failing tests for survivor fields, sorting, truncation, empty lists, key order and `generatedAt` injection
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [ ] 7.2 Implement survivor construction and `buildVerdictsFile`, `serializeVerdicts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.2, 6.3, 6.4, 6.5, 6.6, 6.8_
  - [ ] 7.3 Property tests: survivor completeness (Property 7), serialization round trip (Property 13)
    - _Requirements: 5.1, 5.3, 6.2, 6.3, 6.6_
  - [ ] 7.4 Compare the demo output with the hand-written `expected-verdicts.json`, and check the shape against `mansion/sample/verdicts.sample.json`
    - _Requirements: 6.2, 10.4_

- [ ] 8. Writing and Stryker runner
  - [ ] 8.1 Write failing tests for atomic write: directory creation, temp file cleanup, preserved old file on failure
    - _Requirements: 6.1, 6.7_
  - [ ] 8.2 Implement `writeVerdictsAtomic`
    - _Requirements: 6.1, 6.7_
  - [ ] 8.3 Implement `runStryker` with a spawn wrapper; test with a stub executable for success, missing binary and no report
    - _Requirements: 7.2, 7.6_

- [ ] 9. Table output
  - [ ] 9.1 Write failing tests for table rows, tally line, survivor listing and no-colour mode
    - _Requirements: 7.4, 7.8_
  - [ ] 9.2 Implement `renderTable` and `renderSurvivors`
    - _Requirements: 7.4, 7.8_

- [ ] 10. CLI
  - [ ] 10.1 Write failing CLI tests (built binary, temp dir): `scan --report`, spec selection, exit codes, no overwrite on error
    - _Requirements: 7.1, 7.3, 7.5, 7.7_
  - [ ] 10.2 Implement `cli.ts` with `scan` (report and Stryker modes)
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 9.4_
  - [ ] 10.3 Write failing gate tests: pass, haunted, untested, unknown ID, `--req` parsing, missing file, sample file, `--report`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_
  - [ ] 10.4 Implement `gate`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 9.4_
  - [ ] 10.5 Property test: gate exit code (Property 12)
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_
  - [ ] 10.6 Test that a failed scan leaves an existing file unchanged (Property 14)
    - _Requirements: 6.7, 7.7_

- [ ] 11. Library surface
  - [ ] 11.1 Export the public API from `src/index.ts`; test that `computeVerdicts` imports no I/O module
    - _Requirements: 9.1, 9.2, 9.4_

- [ ] 12. Self-verification
  - [ ] 12.1 Check that all tests in the package are named with `[R x.y]` or `[infra]`
    - _Requirements: 10.1_
  - [ ] 12.2 Run `npx stryker run`, then `npx wraith scan --report reports/mutation/mutation.json`, and strengthen any test for a Haunted requirement
    - _Requirements: 10.2, 10.3_
  - [ ] 12.3 Run `npx wraith gate` on the wraith-core spec; it must exit 0. Report the verdict table
    - _Requirements: 10.3_
