# Design Document: wraith-core

## Overview

wraith-core is a pipeline of pure stages with I/O only at the edges:

```
requirements.md ──► parseRequirements ─┐
test files (*.test.ts) ─► parseCitations ─┼─► computeVerdicts ─► buildVerdictsFile ─► .wraith/verdicts.json
mutation.json ──► readReport ───────────┘                                       └─► renderTable (console)
```

`wraith scan` optionally runs Stryker first. `wraith gate` reads `verdicts.json` (or recomputes from a report) and sets the exit code. Verdicts are a pure function of the three parsed inputs. No LLM, network, clock or randomness is involved.

## Architecture

Location: `packages/wraith-core`. TypeScript (strict), ESM, Node 22, vitest for tests, StrykerJS for self-mutation.

```
packages/wraith-core/
  package.json            bin: { wraith: dist/cli.js }, exports: dist/index.js
  tsconfig.json
  stryker.config.json     coverageAnalysis: perTest, reporters: [json], testRunner: vitest
  src/
    index.ts              public exports
    types.ts              data models
    errors.ts             WraithError(code, message)
    requirements.ts       parseRequirements
    citations.ts          parseCitations (TypeScript compiler API AST)
    report.ts             readReport, resolve tests/mutants
    verdicts.ts           computeVerdicts (pure)
    output.ts             buildVerdictsFile, writeVerdicts (atomic), serialize
    table.ts              renderTable, renderSurvivors
    stryker.ts            runStryker (child process)
    cli.ts                argument parsing, exit codes
  test/
    fixtures/demo/        requirements.md, tests, report.json, expected-verdicts.json
    *.test.ts
```

Design decisions:

- **Pure core, thin edges.** `computeVerdicts` takes parsed values only. The CLI holds no verdict logic (Req 9.2, 9.4).
- **Parse tests with the TypeScript AST** (`typescript` package) instead of running them. Regex on source would mis-handle nested `describe`, template strings and comments. Stryker reports test names as the joined titles, so the parser builds the same joined name to match (Req 2.5, 2.8).
- **Join key is the test name** within a test file. Stryker's `tests[].id` is mapped to name through the report, and citations are keyed by `file + fullName`. Matching by name alone is ambiguous across files.
- **Dependency choices.** `typescript` as a runtime dependency for parsing. A small argument parser (`node:util` `parseArgs`). No Stryker runtime dependency (Req 9.5).

## Components and interfaces

```ts
parseRequirements(markdown: string, path: string): Requirement[]
parseCitations(files: {path: string; text: string}[]): TestCitation[]
readReport(json: unknown, path: string): MutationReport      // validates + normalizes
computeVerdicts(reqs: Requirement[], cites: TestCitation[], report: MutationReport): VerdictResult
buildVerdictsFile(spec: string, result: VerdictResult, now: Date): VerdictsFile
serializeVerdicts(file: VerdictsFile): string                  // stable key order, 2 spaces, "\n"
writeVerdictsAtomic(root: string, text: string): Promise<void>
runStryker(root: string): Promise<{ reportPath: string }>
```

### Parsing requirements (`requirements.ts`)
Scan lines. `### Requirement N` (optionally `: title`) sets the current number. Within it, after `#### Acceptance Criteria`, each line matching `^\s*(\d+)\.\s+(.*)$` becomes criterion `<N>.<k>`, where `k` is the line's own number. Item numbering must be 1..n sequential, otherwise an error (this keeps IDs identical to what a reader sees). Duplicate IDs error. Empty result errors.

### Parsing citations (`citations.ts`)
For each file, walk the AST for calls to `it`, `test`, `it.each`-free forms (`test`/`it`, with `.only`/`.skip`/`.concurrent` variants) and `describe`. Build `fullName` from ancestors. Static string and no-substitution template literals are supported. A dynamic title yields a warning and no citation.
- Name citations: regex `\[(R\d+\.\d+(?:\s*,\s*R\d+\.\d+)*)\]`, all groups in the name.
- Comment citations: leading comments of the test statement and comments inside its callback, matching `Validates:\s*Requirements?\s+(list)` where list is IDs separated by `,`, `and`, or `&`.
- Result: `{ file, fullName, ids: string[] }` with ids de-duplicated and sorted numerically.

### Reading the report (`report.ts`)
Validates `schemaVersion` major = 1 (the supported major version, stored as a constant). Normalizes mutants to `{ id, file, mutator, status, replacement, location, coveredBy: string[], killedBy: string[] }` and tests to `Map<testId, {name, file}>`. Because the schema lists tests under `testFiles[path].tests[]`, the file comes from the owning entry. Original code = slice of `files[path].source` by `location` (1-based line and column, end exclusive).
Failure to find `coveredBy` on a mutant that is not `NoCoverage`, `Ignored`, `CompileError` fails with the perTest message. Failed citing tests: Stryker's `tests[]` has no pass/fail field, so the dry run's failure aborts Stryker itself. wraith-core therefore detects failure only when the report marks a test `status: "Failed"` (field present in some versions) and ignores it otherwise.

### Computing verdicts (`verdicts.ts`)
```
for each requirement R (document order):
  C = set of test keys (file+name -> report testId set) citing R
  S = report test ids of every test that cites any requirement (spec-backed)
  if C is empty -> untested
  covered = mutants m with status in COUNTED and m.coveredBy ∩ C ≠ ∅
  killed  = m in covered with status Timeout, or m.killedBy ∩ S ≠ ∅
  survivors = covered \ killed
  verdict = survivors empty ? guarded : haunted
```
Why S and not C for kills: shared helpers are executed by the tests of many requirements. Demanding that
each requirement's own tests kill every mutant they execute marked nearly every requirement Haunted on a
real codebase (wraith-core's own first self-run: 62 of 72). A mutant caught by any spec-backed test is
protected by the spec; only kills by tests that cite nothing (`[infra]`, uncited) are no evidence.
`COUNTED` = `Killed`, `Survived`, `Timeout`. `NoCoverage` has empty `coveredBy` and never enters. `Ignored`, `CompileError`, `RuntimeError` are excluded. A requirement whose tests do not appear in the report (no matching test IDs) is still `guarded` with warning `no mutants covered`, or is `untested` only if nothing cites it. A citing test missing from the report adds a warning `citing test not found in report`. Sort rules from Req 5.4 are applied before output.

## Data models

```ts
type Verdict = "guarded" | "haunted" | "untested";

interface Requirement { id: string; title: string }

interface TestCitation { file: string; fullName: string; ids: string[] }

interface Mutant {
  id: string; file: string; mutator: string;
  status: "Killed"|"Survived"|"NoCoverage"|"Timeout"|"CompileError"|"RuntimeError"|"Ignored"|"Pending";
  replacement: string; original: string;
  start: {line: number; column: number}; end: {line: number; column: number};
  coveredBy: string[]; killedBy: string[];
}
interface MutationReport { mutants: Mutant[]; tests: Map<string, {name: string; file: string}> }

interface Survivor { file: string; line: number; original: string; mutated: string; tests: string[] }
interface RequirementVerdict {
  id: string; title: string; verdict: Verdict; tests: string[];
  mutants: { total: number; killed: number }; survivors: Survivor[];
}
interface VerdictsFile {
  spec: string; generatedAt: string; sample?: false;
  requirements: RequirementVerdict[]; warnings?: string[];
}
```

### verdicts.json
Compatible with `mansion/sample/verdicts.sample.json`. Key order: `spec`, `generatedAt`, `requirements`, `warnings`. Requirement key order: `id`, `title`, `verdict`, `tests`, `mutants`, `survivors`. `mutants.total` = covered count, `mutants.killed` = killed count, so Guarded implies `total == killed`. `tests` are the full names of citing tests, sorted. `generatedAt` is the only time-dependent field and comes from an injected clock; tests compare the document with `generatedAt` fixed.

```json
{
  "spec": "demo",
  "generatedAt": "2026-01-01T00:00:00.000Z",
  "requirements": [
    { "id": "1.1", "title": "…", "verdict": "guarded",
      "tests": ["adds [R1.1]"], "mutants": {"total": 3, "killed": 3}, "survivors": [] },
    { "id": "1.2", "title": "…", "verdict": "haunted",
      "tests": ["limit [R1.2]"], "mutants": {"total": 2, "killed": 1},
      "survivors": [{"file": "src/a.ts", "line": 4, "original": "n > 10", "mutated": "n >= 10", "tests": ["limit [R1.2]"]}] },
    { "id": "1.3", "title": "…", "verdict": "untested",
      "tests": [], "mutants": {"total": 0, "killed": 0}, "survivors": [] }
  ]
}
```

## CLI behaviour

| Command | Success | Exit codes |
|---|---|---|
| `wraith scan [--spec n] [--report p] [--root dir]` | table + file written | 0 ok, 2 error |
| `wraith gate [--req a,b] [--report p] [--root dir]` | silent pass line | 0 pass, 1 haunted/untested/unknown id, 2 error |

Exit code 1 is reserved for a failed gate, and 2 for operational errors, so scripts can tell them apart. `WraithError` carries a message; `cli.ts` is the only place that calls `process.exit`.

## Error handling

| Condition | Behaviour |
|---|---|
| Missing/invalid spec, report, verdicts file | `WraithError` with path; exit 2 |
| Unsupported `schemaVersion` | error naming found and supported |
| Report lacks `coveredBy` | error requiring `perTest` |
| Stryker missing or no report produced | error with command and stderr tail; exit 2 |
| Unknown cited ID, dynamic test title, citing test absent from report | warning in output and `warnings[]`; run continues |
| Sample file passed to gate | exit 2 |
| Write failure | temp file removed; previous `verdicts.json` untouched |

## Testing strategy

All tests follow the steering rules: names end in `[R x.y]` or `[infra]`, expected values are written by hand (never computed with the function under test), and assertions check values.

- **Example tests** on the hand-built `demo` fixture (one guarded, one haunted, one untested requirement). Expected `verdicts.json` is a committed file written by hand.
- **Property tests** (fast-check) use an independent oracle: a small generator builds a model (requirements, citations, mutants with explicit coveredBy/killedBy) and the oracle is a naive, separately written set-based check against the generator's own known construction, e.g. "mutant planted as surviving by construction". The oracle never imports `computeVerdicts`.
- **CLI tests** run the built binary on the fixture in a temp dir and check exit code and stdout.
- **Self-mutation:** Stryker with `perTest` runs on wraith-core; `wraith gate` on its own spec is the completion check, per `evidence-before-done.md`.

## Correctness properties

**Property 1: Verdict partition.** For any inputs, each parsed requirement has exactly one verdict, and the output lists requirements in the same order as the document.
Validates: Requirements 4.4, 1.7

**Property 2: Untested iff no citation.** A requirement is `untested` exactly when no test cites its ID.
Validates: Requirements 4.1, 2.4

**Property 3: Guarded iff all covered mutants are killed by citing tests.** With citations present, the verdict is `guarded` exactly when the set of covered, counted mutants has no survivor.
Validates: Requirements 4.2, 4.3

**Property 4: Uncited kills do not protect.** Adding a test that cites no requirement to `killedBy` of a survivor does not change a `haunted` verdict into `guarded`.
Validates: Requirements 4.6

**Property 5: Monotonic evidence.** Adding a citing test to `killedBy` of one survivor never makes a verdict worse (haunted to untested is impossible, guarded to haunted is impossible), and removing a killer never makes it better.
Validates: Requirements 4.2, 4.3

**Property 6: Determinism.** Computing verdicts twice, and after shuffling the order of mutants, tests and files in the inputs, gives byte-identical serialized output.
Validates: Requirements 4.9, 4.10, 5.4, 6.6

**Property 7: Survivor completeness.** The survivors listed for a requirement are exactly its covered mutants not killed by citing tests, and `mutants.total - mutants.killed` equals the survivor count.
Validates: Requirements 5.1, 5.3, 6.2

**Property 8: Status handling.** `Timeout` mutants count as killed. `Ignored`, `CompileError`, `RuntimeError` and `NoCoverage` mutants never change a verdict or a count.
Validates: Requirements 4.5

**Property 9: Shared mutants count per requirement.** A mutant covered by citing tests of requirements A and B appears in both A's and B's counts.
Validates: Requirements 4.7

**Property 10: Citation parsing round trip.** For any generated set of IDs placed in a test name as `[R..]` or in a `Validates:` comment, the parser returns the same set, in numeric order, with duplicates removed; a name and a comment with different IDs yield their union.
Validates: Requirements 2.1, 2.2, 2.3

**Property 11: Requirement ID numbering.** For any generated document with N requirements of k_i criteria, parsing yields IDs `i.j` for all 1 ≤ j ≤ k_i, in order, and a duplicate or empty document is rejected.
Validates: Requirements 1.1, 1.2, 1.3, 1.5, 1.6

**Property 12: Gate exit code.** For any `verdicts.json` and any ID selection, `gate` exits 0 iff every selected ID exists and is `guarded`.
Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5

**Property 13: Serialization round trip.** Parsing `serializeVerdicts(file)` returns a value equal to `file`, with verdict values restricted to the three lowercase strings.
Validates: Requirements 6.2, 6.3, 6.6

**Property 14: Failed run keeps the previous file.** If a scan fails at any stage before the write, an existing `verdicts.json` is byte-identical afterwards.
Validates: Requirements 6.7, 7.7
