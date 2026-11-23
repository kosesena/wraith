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

- [x] 13. `wraith hook`
  - [x] 13.1 Add hand-written fixtures under `test/fixtures/hook/`: a `tasks.md` with sub-tasks, a task without requirements, `3`, `30.1` and `3.10` entries; a hook input for each case; a Stryker report with one guarded and one haunted requirement
    - _Requirements: 12.6, 12.7, 12.9_
  - [x] 13.2 Write failing tests for `parseHookInput`: empty STDIN, invalid JSON, non-object, each missing string field, absent `task_success`
    - _Requirements: 12.1, 12.2_
  - [x] 13.3 Implement `parseHookInput`
    - _Requirements: 12.1, 12.2_
  - [x] 13.4 Write failing tests for `parseTasks` and `taskRequirements`: sub-task, whole-number task, `3` versus `30.1` and `3.10`, duplicates, no requirement line, unknown task
    - _Requirements: 12.6, 12.7, 12.8, 12.9_
  - [x] 13.5 Implement `parseTasks` and `taskRequirements`
    - _Requirements: 12.6, 12.7, 12.8, 12.9_
  - [x] 13.6 Property test: task requirement resolution (Property 15)
    - _Requirements: 12.6, 12.7, 12.9_
  - [x] 13.7 Write failing tests for `checkTask` skip paths: other event name, `task_success: false`, no requirements; each prints one line, exits 0 and does not call the scan (spy on the scan dependency)
    - _Requirements: 12.3, 12.4, 12.9_
  - [x] 13.8 Write failing tests for `checkTask` errors: missing `tasks.md`, missing `requirements.md`, unknown task, failed scan; each exits 2 with a one-line stderr
    - _Requirements: 12.5, 12.8, 12.14_
  - [x] 13.9 Write failing tests for `checkTask` verdicts on the hook fixtures: all guarded exits 0 with the table; haunted and untested exit 1 with task name, IDs, and survivor file, line, original and mutated code; unknown ID fails
    - _Requirements: 12.10, 12.11, 12.12_
  - [x] 13.10 Implement `checkTask` in `src/hook.ts`, reusing the scan entry, gate, `renderTable` and `renderSurvivors`
    - _Requirements: 12.3, 12.4, 12.5, 12.8, 12.9, 12.10, 12.11, 12.12, 12.14, 12.16_
  - [x] 13.11 Property tests: hook exit code (Property 16), failure report completeness (Property 17), hook equals scan then gate (Property 18)
    - _Requirements: 12.2, 12.3, 12.4, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.15_
  - [x] 13.12 Write failing CLI tests (built binary, temp project, hook input piped to STDIN): `--report` runs without Stryker, a stub `stryker` runs without `--report`, `.wraith/verdicts.json` is written, exit codes 0, 1 and 2
    - _Requirements: 12.10, 12.13, 12.15_
  - [x] 13.13 Add the `hook` command to `cli.ts`: read STDIN, call `checkTask`, print, set the exit code
    - _Requirements: 12.1, 12.13, 12.15, 12.16_
  - [x] 13.14 Export `parseHookInput`, `parseTasks`, `taskRequirements` and `checkTask` from `src/index.ts`
    - _Requirements: 12.16_

- [x] 14. `wraith mcp`
  - [x] 14.1 Write failing tests for `handleMessage` protocol: `initialize` (name `wraith`, package version, `tools` capability, protocol version), notification gets no response, unknown method gives `-32601`, invalid JSON gives `-32700` with `id: null`, unlisted tool gives `-32602`
    - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.12_
  - [x] 14.2 Write failing tests for `tools/list`: the three names, and for each an `inputSchema` of type `object` with the required and optional properties of 13.7
    - _Requirements: 13.6, 13.7_
  - [x] 14.3 Implement `handleMessage` and the tool definitions in `src/mcp.ts` (no new dependency)
    - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.12, 13.15_
  - [x] 14.4 Write failing tests for the tools on the demo fixture, with expected text written by hand: `wraith_scan` tally and one line per requirement and `verdicts.json` written; `wraith_gate` pass, blocked, unknown ID, `structuredContent`; `wraith_survivors` for a haunted, a guarded and an unknown requirement
    - _Requirements: 13.8, 13.9, 13.10_
  - [x] 14.5 Write failing tests for tool errors: root that is not a directory, no `verdicts.json`, sample data, unknown `req`, failed scan, missing and wrongly typed arguments; each returns `isError: true` with a plain message
    - _Requirements: 13.11_
  - [x] 14.6 Implement `wraith_scan`, `wraith_gate` and `wraith_survivors` over the library, with argument checks and error wrapping, and no printing
    - _Requirements: 13.8, 13.9, 13.10, 13.11, 13.13, 13.16_
  - [x] 14.7 Implement `serve` (line reader, ordered responses, exit at end of input) and write a test that runs it over in-memory streams for a full session: initialize, notification, list, call, EOF
    - _Requirements: 13.1, 13.14_
  - [x] 14.8 Property tests: one response per request (Property 19), tool failures never end the server (Property 20), tools agree with the CLI (Property 21)
    - _Requirements: 13.1, 13.3, 13.4, 13.5, 13.9, 13.10, 13.11, 13.13_
  - [x] 14.9 Write a CLI test with the built binary: spawn `wraith mcp`, send a scan call that runs a stub `stryker` which prints to stdout, and check that every line on stdout parses as a JSON-RPC message, that the stub's text arrives on stderr, and that closing STDIN exits 0
    - _Requirements: 13.1, 13.13, 13.14_
  - [x] 14.10 Add the `mcp` command to `cli.ts`, and a test that `package.json` lists no new runtime dependency
    - _Requirements: 13.1, 13.15, 13.16_
  - [x] 14.11 Export `handleMessage` and `serve` from `src/index.ts`
    - _Requirements: 13.16_
