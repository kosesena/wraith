# Requirements Document: wraith-core

## Introduction

wraith-core is a TypeScript library and CLI (`wraith`) in `packages/wraith-core`. For each numbered requirement in a Kiro spec, it decides whether the tests that cite that requirement actually protect it. It combines three inputs: the spec's `requirements.md`, the test citations found in vitest test files, and a StrykerJS mutation report produced with `coverageAnalysis: "perTest"`. It outputs one verdict per requirement (Guarded, Haunted, Untested), a console table, and `.wraith/verdicts.json` for the mansion viewer.

Non-goals: writing a mutation engine, and languages other than TypeScript/JavaScript.

## Glossary

- **Requirement ID**: dotted number such as `1.2`, taken from a numbered acceptance criterion (requirement 1, criterion 2).
- **Citing test**: a test that cites a requirement ID, by `[R1.2]` in its name or by a `Validates: Requirements 1.2, 1.5` comment.
- **Covered mutant**: a mutant whose `coveredBy` contains at least one citing test of the requirement.
- **Spec-backed test**: a test that cites at least one requirement of the spec.
- **Caught mutant**: a covered mutant whose `killedBy` contains at least one spec-backed test, or whose status is `Timeout`.
- **Survivor**: a covered mutant that is not caught. This includes mutants killed only by tests that cite no requirement (`[infra]` or uncited).

## Requirements

### Requirement 1: Parse spec requirements

**User Story:** As a developer, I want WRAITH to read my Kiro `requirements.md`, so that every numbered requirement gets a verdict.

#### Acceptance Criteria

1. WHEN given a path to `.kiro/specs/<name>/requirements.md`, THE SYSTEM SHALL return one entry per numbered acceptance criterion, with `id` in the form `<requirement>.<criterion>` and `title` equal to the criterion text.
2. WHEN a requirement contains several acceptance criteria, THE SYSTEM SHALL number them 1..n in document order within that requirement number.
3. WHEN the document uses the heading form `### Requirement N: ...`, THE SYSTEM SHALL take N as the requirement number.
4. IF the file does not exist, THEN THE SYSTEM SHALL fail with an error naming the path.
5. IF the file contains no numbered acceptance criteria, THEN THE SYSTEM SHALL fail with an error stating that no requirements were found.
6. IF two criteria produce the same ID, THEN THE SYSTEM SHALL fail with an error naming the duplicate ID.
7. THE SYSTEM SHALL return requirements in document order.
8. WHEN a criterion is written with its full ID (`1.2.` or `1.2`) directly under a `### Requirement N` heading, without an `Acceptance Criteria` heading, THE SYSTEM SHALL read it as criterion 2 of requirement N, and IF its first number is not N, THEN THE SYSTEM SHALL fail with an error naming the line's ID and the requirement.

### Requirement 2: Parse test citations

**User Story:** As a developer, I want WRAITH to know which tests cite which requirement, so that it can check those claims.

#### Acceptance Criteria

1. WHEN a test name contains a bracket group of the form `[R1.2]` or `[R1.2, R3.1]`, THE SYSTEM SHALL record that test as citing each listed ID.
2. WHEN a comment directly above or inside a test contains `Validates: Requirements 1.2, 1.5` (also `Requirement 1.2`, and `and` as separator), THE SYSTEM SHALL record that test as citing each listed ID.
3. WHEN a test carries both a name citation and a comment citation, THE SYSTEM SHALL use the union of the IDs.
4. WHEN a test is named `[infra]` or has no citation, THE SYSTEM SHALL record it with an empty citation set.
5. WHEN tests are nested in `describe` blocks, THE SYSTEM SHALL build the full test name by joining ancestor titles and the test title with a single space, matching the name Stryker reports.
6. WHEN a cited ID is not in the parsed requirements, THE SYSTEM SHALL report a warning naming the test and the unknown ID, and SHALL NOT assign any verdict to that ID.
7. THE SYSTEM SHALL find test files with the glob `**/*.test.ts` by default, exclude `node_modules`, and accept a configured override.
8. THE SYSTEM SHALL read test files with a TypeScript parser, not by running them.

### Requirement 3: Read the Stryker mutation report

**User Story:** As a developer, I want WRAITH to read the Stryker JSON report, so that mutant data comes from a real mutation engine.

#### Acceptance Criteria

1. WHEN given a report path, THE SYSTEM SHALL parse it as mutation-testing-report-schema JSON and return files, mutants (id, mutator, location, status, replacement, coveredBy, killedBy) and tests (id, name).
2. WHEN a mutant lists test IDs in `coveredBy` or `killedBy`, THE SYSTEM SHALL resolve each ID to a test name and file using the report's `testFiles`.
3. WHEN the report has `schemaVersion` outside the supported major version, THE SYSTEM SHALL fail with an error naming the found and supported versions.
4. IF the file is missing or is not valid JSON, THEN THE SYSTEM SHALL fail with an error naming the path.
5. IF any non-`NoCoverage`, non-`Ignored`, non-`CompileError` mutant lacks `coveredBy` data (report not produced with `perTest`), THEN THE SYSTEM SHALL fail with an error stating that `coverageAnalysis: "perTest"` is required.
6. WHEN the original code for a mutant is needed, THE SYSTEM SHALL take the source slice from the report's file `source` at the mutant `location`, and the mutated code from `replacement`.

### Requirement 4: Compute verdicts

**User Story:** As a developer, I want each requirement to get exactly one deterministic verdict, so that I can trust and gate on it.

#### Acceptance Criteria

1. WHEN no test cites a requirement, THE SYSTEM SHALL assign `untested`.
2. WHEN a requirement has citing tests and every covered mutant is caught, THE SYSTEM SHALL assign `guarded`.
3. WHEN a requirement has citing tests and at least one covered mutant survives, THE SYSTEM SHALL assign `haunted`.
4. THE SYSTEM SHALL assign exactly one verdict to each parsed requirement.
5. WHEN a mutant has status `Timeout`, THE SYSTEM SHALL count it as killed. WHEN a mutant has status `Ignored`, `CompileError` or `RuntimeError`, THE SYSTEM SHALL exclude it from the counts. WHEN a mutant has status `NoCoverage`, THE SYSTEM SHALL NOT attribute it to any requirement.
6. WHEN a mutant is covered by citing tests of requirement A and killed only by tests that cite no requirement, THE SYSTEM SHALL treat it as a survivor of A; WHEN it is killed by a test citing any requirement of the spec, THE SYSTEM SHALL treat it as caught.
7. WHEN a mutant is covered by citing tests of several requirements, THE SYSTEM SHALL count it once for each of those requirements.
8. WHEN a requirement has citing tests but no covered mutants, THE SYSTEM SHALL assign `guarded` and SHALL add the warning `no mutants covered`.
9. THE SYSTEM SHALL compute verdicts from the three inputs only, with no network call, no LLM call, no clock reading and no randomness.
10. WHEN the same three inputs are given twice, THE SYSTEM SHALL return byte-identical verdicts, in the order of the requirements document.
11. IF a citing test is reported as failing in the Stryker report, THEN THE SYSTEM SHALL fail with an error naming the test, and SHALL NOT assign `haunted`.
12. WHEN a citing test's name is a template (`test.each`: printf placeholders such as `%s`, `%j`, `%#`, or `$name` interpolations), THE SYSTEM SHALL treat every report test in the same file whose name fits the template, with each placeholder standing for any text, as that citing test.

### Requirement 5: Describe survivors

**User Story:** As a developer, I want each surviving mutant listed with its location and the tests that missed it, so that I know which test to strengthen.

#### Acceptance Criteria

1. WHEN a requirement is `haunted`, THE SYSTEM SHALL list every survivor with `file`, `line`, `original`, `mutated` and `tests`.
2. THE SYSTEM SHALL set `line` to the 1-based start line of the mutant location, and `file` to the path relative to the project root with forward slashes.
3. THE SYSTEM SHALL set `tests` to the names of the citing tests of that requirement that cover the mutant, sorted alphabetically.
4. THE SYSTEM SHALL sort survivors by `file`, then `line`, then `column`, then mutant `id`.
5. WHEN a requirement is `guarded` or `untested`, THE SYSTEM SHALL return an empty `survivors` list.
6. WHEN the original or mutated code is longer than 120 characters, THE SYSTEM SHALL truncate it with a trailing `…`; this applies to the output only and not to verdict computation.

### Requirement 6: Write verdicts.json

**User Story:** As a viewer user, I want a `verdicts.json` file, so that the mansion viewer can show the results.

#### Acceptance Criteria

1. WHEN a scan finishes, THE SYSTEM SHALL write `.wraith/verdicts.json` under the project root, creating the directory if needed.
2. THE SYSTEM SHALL write a document with `spec`, `generatedAt`, and `requirements[]`, where each requirement has `id`, `title`, `verdict`, `tests`, `mutants {total, killed}`, `survivors`, matching `mansion/sample/verdicts.sample.json`.
3. THE SYSTEM SHALL write `verdict` as one of `guarded`, `haunted`, `untested` in lowercase.
4. THE SYSTEM SHALL NOT write the `sample` field, or SHALL write it as `false`.
5. THE SYSTEM SHALL set `generatedAt` from an injected clock, so that the verdict content stays reproducible.
6. THE SYSTEM SHALL write JSON with 2-space indentation, stable key order and a trailing newline.
7. WHEN the file is written, THE SYSTEM SHALL write to a temporary file in the same directory and rename it, so that a failed run does not leave a partial file.
8. WHEN warnings exist, THE SYSTEM SHALL include them in a top-level `warnings` array of strings.

### Requirement 7: `wraith scan` command

**User Story:** As a developer, I want `wraith scan` to run the whole analysis, so that I get a table and a verdicts file in one command.

#### Acceptance Criteria

1. WHEN `wraith scan --report <path>` is run, THE SYSTEM SHALL read that report and SHALL NOT run Stryker.
2. WHEN `wraith scan` is run without `--report`, THE SYSTEM SHALL run `stryker run` in the project root and then read the JSON report from the configured path (default `reports/mutation/mutation.json`).
3. WHEN `--spec <name>` is given, THE SYSTEM SHALL read `.kiro/specs/<name>/requirements.md`. WHEN it is absent and exactly one spec directory exists, THE SYSTEM SHALL use it. IF several exist, THEN THE SYSTEM SHALL fail and list them.
4. WHEN the scan succeeds, THE SYSTEM SHALL print a table with one row per requirement (ID, verdict, mutants killed/total, citing test count), a tally line of Guarded/Haunted/Untested counts, and the survivors of each Haunted requirement.
5. WHEN the scan succeeds, THE SYSTEM SHALL write `.wraith/verdicts.json` and exit with code 0, regardless of the verdicts.
6. IF Stryker is missing, fails to start, or does not produce a report, THEN THE SYSTEM SHALL print the cause and exit with code 2.
7. IF any input cannot be parsed, THEN THE SYSTEM SHALL print the error and exit with code 2, and SHALL NOT overwrite an existing `verdicts.json`.
8. WHEN stdout is not a TTY or `NO_COLOR` is set, THE SYSTEM SHALL print without colour codes.
9. WHEN `wraith scan` runs Stryker itself, THE SYSTEM SHALL run it with `--disableBail`, so that every test that kills a mutant is reported and not only the first.

### Requirement 8: `wraith gate` command

**User Story:** As a developer, I want `wraith gate` to fail when a requirement is not guarded, so that "done" requires evidence.

#### Acceptance Criteria

1. WHEN `wraith gate --req 1.2,1.3` is run, THE SYSTEM SHALL read `.wraith/verdicts.json` and check only the listed IDs.
2. WHEN `--req` is omitted, THE SYSTEM SHALL check every requirement in the file.
3. WHEN every checked requirement is `guarded`, THE SYSTEM SHALL exit with code 0.
4. WHEN any checked requirement is `haunted` or `untested`, THE SYSTEM SHALL exit with code 1 and print each failing ID, its verdict, and for Haunted its survivors.
5. IF a listed ID is not in `verdicts.json`, THEN THE SYSTEM SHALL treat it as a failure, print `unknown requirement`, and exit with code 1.
6. IF `.wraith/verdicts.json` is missing or invalid, THEN THE SYSTEM SHALL print that `wraith scan` must run first and exit with code 2.
7. WHEN `--req` is given, THE SYSTEM SHALL accept IDs separated by commas with optional spaces, and SHALL ignore duplicates.
8. WHEN `--report <path>` is given to gate, THE SYSTEM SHALL recompute the verdicts from that report instead of reading `verdicts.json`.
9. WHEN `verdicts.json` has `"sample": true`, THE SYSTEM SHALL exit with code 2 and state that sample data cannot pass a gate.

### Requirement 9: Library API and packaging

**User Story:** As a tool author, I want the engine as a library, so that other tools can reuse it.

#### Acceptance Criteria

1. THE SYSTEM SHALL export from the package entry `parseRequirements`, `parseCitations`, `readReport`, `computeVerdicts`, `buildVerdictsFile` and the TypeScript types for the data models.
2. THE SYSTEM SHALL expose `computeVerdicts` as a pure function of parsed requirements, parsed citations and a parsed report.
3. THE SYSTEM SHALL publish a `bin` named `wraith`, targeting Node 22 or later.
4. THE SYSTEM SHALL keep the CLI layer free of verdict logic. It SHALL only parse arguments, call the library, print and set the exit code.
5. THE SYSTEM SHALL have no runtime dependency on Stryker; Stryker and vitest are peer or dev dependencies.

### Requirement 10: Self-verification

**User Story:** As a maintainer, I want wraith-core to be checked by its own method, so that its tests are not fake.

#### Acceptance Criteria

1. THE SYSTEM SHALL name every test in `packages/wraith-core` with `[R<id>]` citations or `[infra]`.
2. THE SYSTEM SHALL provide a Stryker config with `coverageAnalysis: "perTest"` and the `json` reporter.
3. WHEN `wraith gate` is run on wraith-core's own spec and report, THE SYSTEM SHALL exit 0 for every requirement that has a task.
4. THE SYSTEM SHALL include fixtures: a small spec, tests, and a hand-written Stryker report, with one Guarded, one Haunted and one Untested requirement, and the expected `verdicts.json` written by hand.

### Requirement 11: Proof page

**User Story:** As a team delivering a product built from a Kiro spec, I want to hand the customer one page that shows, requirement by requirement, the evidence that its tests guard it, so that "done" is something they can check.

#### Acceptance Criteria

1. WHEN `wraith proof` is run, THE SYSTEM SHALL read `.wraith/verdicts.json` under the project root and write one self-contained HTML file to `--out <path>`, default `.wraith/proof.html`, with no external resources.
2. THE SYSTEM SHALL state on the page the spec name, the time of the scan (`generatedAt`) and the number of Guarded, Haunted and Untested requirements.
3. THE SYSTEM SHALL list every requirement in the order of the verdicts file, with its ID, its text, its verdict, the mutants caught out of those covered, and the tests that cite it.
4. WHEN every requirement is Guarded, THE SYSTEM SHALL headline the page `N of N requirements guarded`; OTHERWISE it SHALL headline it `Not proven: K of N requirements guarded` and list each survivor of every Haunted requirement (file, line, original and mutated code).
5. THE SYSTEM SHALL escape every text taken from the spec, the tests and the code as HTML.
6. IF the verdicts file holds sample data, THEN THE SYSTEM SHALL fail with exit code 2 and write no page.
7. WHEN the same verdicts file is given twice, THE SYSTEM SHALL write byte-identical pages.
