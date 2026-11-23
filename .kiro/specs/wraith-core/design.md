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
    tasks.ts              parseTasks, taskRequirements (tasks.md reader)
    hook.ts               parseHookInput, checkTask (Req 12), readPending, writePending, recheckPending (Stop)
    mcp.ts                handleMessage, serve, tool definitions (Req 13)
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
| `wraith hook [--report p]` (hook input on STDIN) | table, or one line saying nothing was checked or nothing is pending | 0 guarded, nothing to check, or no pending task may be sent back (Stop); 1 not guarded; 2 bad input, bad pending file or operational error |
| `wraith mcp` | JSON-RPC on stdio | 0 at end of STDIN |

Exit code 1 is reserved for a failed gate, and 2 for operational errors, so scripts can tell them apart. `WraithError` carries a message; `cli.ts` is the only place that calls `process.exit`.

## `wraith hook` (Requirement 12)

Kiro runs the hook from a `.kiro/hooks/*.json` file with a `command` action, for two triggers: `PostTaskExec` and `Stop`. (amended: Stop event) Kiro 1.4.121 gives the agent nothing from a `PostTaskExec` command hook: its output is shown in the chat only, whatever the exit code. Only a `Stop` hook can send the agent back: exit 1 makes the agent continue with stderr (or stdout) as the reason; exit 0 and exit 2 have no effect on it. So `PostTaskExec` stays the check and records what failed, and `Stop` re-checks the recorded tasks and sends the agent back. The exit codes of the table above are chosen for that: on `Stop`, 1 hands the agent the survivors, 0 lets it stop, and 2 is a fault that is shown but never loops.

```ts
interface HookInput { hook_event_name: string; cwd: string; spec_name?: string; task_name?: string; task_success?: boolean; session_id?: string }  // spec_name and task_name required unless the event is Stop
interface TaskEntry { name: string; text: string; requirements: string[] }

parseHookInput(stdin: string): HookInput                       // throws WraithError (exit 2)
parseTasks(markdown: string): TaskEntry[]                      // document order
taskRequirements(tasks: TaskEntry[], name: string): string[]   // throws WraithError "unknown task"
checkTask(input: HookInput, deps: { scan(spec, root, report?): Promise<VerdictsFile> }): Promise<{ exit: 0|1|2; stdout: string; stderr: string }>
```

Flow of `checkTask`, in this order, each step ending the run when it applies:

1. Invalid input: exit 2 (12.1, 12.2). `Stop` needs only `hook_event_name` and `cwd`.
1a. Event is `Stop`: leave to `recheckPending` (below).
2. Event is neither `PostTaskExec` nor `Stop`: one line, exit 0 (12.3). `task_success === false`: one line, exit 0 (12.4). Both checks come before any file is read, so a failed task with a broken `tasks.md` still exits 0.
3. Read `tasks.md` and `requirements.md` under `cwd`; missing file: exit 2 (12.5). Resolve the task: unknown: exit 2 (12.8). No requirements: one line, exit 0 (12.9).
4. Scan through the same library entry `wraith scan` uses (with `--report` when given, Stryker otherwise; failure: exit 2, 12.13, 12.14), then gate over the resolved IDs (12.10).
5. All guarded: verdict table of the listed IDs on stdout, remove the task's pending entry (12.19), exit 0. Otherwise record the task as pending (12.17, 12.18) and exit 1 with the stderr text of 12.12. The skip and exit 2 paths do not touch the pending file (12.20).

`parseTasks`: a task line matches `^\s*- \[[ xX]\] (\d+(?:\.\d+)*)\.?\s+(.*)$`. The requirement line is the first line after it, before the next task line, matching `^\s*_Requirements:\s*(.+?)_\s*$`; its IDs are split on commas, trimmed, and kept when they match `^\d+\.\d+$`. Task `N` without a dot covers its own IDs plus those of every entry whose name starts with `N.` (a string-prefix test on `N + "."`, so `3` does not cover `30.1` and `3.1` does not cover `3.10`). The result is de-duplicated and sorted numerically.

Stderr on exit 1 is plain text, for example:

```
wraith: task 3.2 of spec lantern-night is not proven
1.2 haunted
  src/a.ts:4  n > 10  ->  n >= 10
4.1 untested
```

The scan runs even when `verdicts.json` already exists, because the hook runs after the agent changed code or tests; a stale file would prove nothing. The verdicts text reuses `renderTable` and `renderSurvivors` filtered to the listed IDs.

### The pending file and the Stop re-check (12.17 to 12.31)

`<cwd>/.wraith/hook-pending.json` is the only state between the two hooks. It is plain JSON, written by the library with the same temp-file-then-rename write as `verdicts.json`, so a killed hook never leaves half a file:

```json
{ "entries": [
  { "spec": "lantern-night", "task": "3.2", "requirements": ["1.2", "4.1"], "attempts": 0 }
] }
```

```ts
interface PendingEntry { spec: string; task: string; requirements: string[]; attempts: number }
readPending(root: string): Promise<PendingEntry[] | undefined>      // undefined = no file; throws WraithError (exit 2) if unreadable or malformed
writePending(root: string, entries: PendingEntry[]): Promise<void>  // an empty list deletes the file
recordPending(entries: PendingEntry[], e: Omit<PendingEntry,"attempts">): PendingEntry[]  // replace in place or append, attempts 0
clearPending(entries: PendingEntry[], spec: string, task: string): PendingEntry[]
recheckPending(input: HookInput, deps: { scan(spec, root, report?): Promise<VerdictsFile> }): Promise<{ exit: 0|1|2; stdout: string; stderr: string }>
```

`recordPending` and `clearPending` are pure; only `readPending`, `writePending` and the scan touch the disk. `recordPending` keeps one entry per `spec` and `task`: it replaces a match at its position with `attempts: 0` and appends otherwise (12.18). `PostTaskExec` calls `readPending` (a missing file is an empty list), then `recordPending` or `clearPending`, then `writePending`. A pending file that is malformed when a `PostTaskExec` check needs to update it ends in exit 2 with a one-line reason, the same as on `Stop` (12.31); the brief does not cover this case and the fail-closed path keeps a corrupt file from being silently overwritten.

Flow of `recheckPending`, each step ending the run when it applies:

1. `readPending`: a malformed file is exit 2 with one line on stderr and no scan (12.26). A missing file or an empty list is one line "nothing pending", exit 0, no scan, no write (12.21).
2. Group the entries by `spec`, in file order. For each spec run the scan once (the same library entry as `wraith scan`, with `--report` when given, 12.22, 12.28) and gate each entry's `requirements` against that scan's verdicts. A scan failure is exit 2 with the file untouched (12.27). The re-check never reads `tasks.md`: the requirement IDs were resolved when the task failed.
3. Every entry passes: verdict table of their requirements on stdout, delete the file, exit 0 (12.23).
4. Otherwise drop the passing entries, add 1 to `attempts` of each failing one, and write the file (12.24). A failing entry with `attempts` of 3 or less is sent back; one above 3 is exhausted. The first, second and third failure of a task send the agent back, the fourth does not, so "three rounds" means three returns to the agent.
5. If any entry is sent back: exit 1; stderr holds, for each such entry in file order, the text of 12.12 (built by the same function `PostTaskExec` uses, restricted to that entry's IDs) and then one line `wraith: strengthen the tests for the survivors above, then stop again` (12.24a). Exhausted entries are never in stderr. If none is sent back: exit 0 (12.24b).
6. Each exhausted entry adds one stdout line `wraith: task <task> of spec <spec> is still not proven after three rounds; a person must decide` (12.25). Its entry stays in the file.

Exit 1 is the loop: Kiro continues the agent, the agent changes tests, and the next `Stop` runs the re-check again. The cap on `attempts` is what ends the loop when the agent cannot prove a task. Exit 2 and exit 0 do not continue the agent, so a fault or a corrupt file cannot loop.

The hook files (12.30) get a second entry in `hooks`:

```json
{ "name": "wraith-gate-on-stop", "description": "...", "trigger": "Stop",
  "action": { "type": "command", "command": "npx wraith hook" }, "timeout": 900 }
```

The same text goes in `skeleton/.kiro/hooks/wraith-gate.json` and in each `apps/*/.kiro/hooks/wraith-gate.json`. A test reads these files and checks the two hooks, so a copy cannot drift.

## `wraith mcp` (Requirement 13)

A newline-delimited JSON-RPC 2.0 server written by hand (about 150 lines), so that `package.json` gains no dependency (13.15).

```ts
handleMessage(line: string, ctx: McpContext): Promise<string | undefined>   // undefined = no response
serve(input: Readable, output: Writable, ctx: McpContext): Promise<void>
interface McpContext { version: string; scan: ...; readVerdicts: ...; log(text: string): void }  // log writes to stderr
```

`handleMessage` is a function of one line to at most one line, and does all the work. `serve` reads lines, awaits `handleMessage` for each in order, writes the response plus `\n`, and resolves at the end of input. The CLI passes `process.stdin`, `process.stdout` and `process.exit`'s code, and holds nothing else (13.16).

| Input line | Output |
|---|---|
| not JSON | error `-32700`, `id: null` (13.5) |
| no `id` (notification) | none (13.3) |
| `initialize` | `{protocolVersion, capabilities:{tools:{}}, serverInfo:{name:"wraith", version}}` (13.2). The protocol version echoes the client's when it is one of `2025-06-18`, `2025-03-26`, `2024-11-05`, and is `2025-06-18` otherwise |
| `tools/list` | the three tool definitions (13.6, 13.7) |
| `tools/call`, listed tool | result with `content:[{type:"text", text}]`, plus `structuredContent` for `wraith_gate`; `isError:true` on any tool failure (13.8 to 13.11) |
| `tools/call`, unlisted tool | error `-32602` (13.12) |
| any other method | error `-32601` (13.4) |

Tool schemas (13.7):

```json
{ "name": "wraith_scan", "inputSchema": { "type": "object",
  "properties": { "root": {"type":"string"}, "spec": {"type":"string"}, "report": {"type":"string"} }, "required": ["root"] } }
{ "name": "wraith_gate", "inputSchema": { "type": "object",
  "properties": { "root": {"type":"string"}, "req": {"type":"string", "description": "IDs separated by commas"} }, "required": ["root"] } }
{ "name": "wraith_survivors", "inputSchema": { "type": "object",
  "properties": { "root": {"type":"string"}, "req": {"type":"string"} }, "required": ["root", "req"] } }
```

Result formats:
- `wraith_scan`: first line `Guarded: 2, Haunted: 1, Untested: 0`, then one line per requirement `1.2 haunted 1/2`.
- `wraith_gate`: text `gate passed` or `gate blocked by 1.2 (haunted), 1.3 (untested)`; `structuredContent` is `{ "passed": boolean, "blocking": [{ "id": string, "verdict": string }] }`. An ID not in the file blocks with verdict `unknown`.
- `wraith_survivors`: text one line per survivor `file:line original -> mutated [tests]`, and `structuredContent.survivors` with the five fields; `no survivors` when empty.

Stdout discipline (13.13): the tools call library functions that return values and never print. The scan's console table is not used. Stryker's child process gets `stdio: ["ignore", "pipe", "pipe"]` and its output is forwarded to stderr, never inherited. Each tool body is wrapped so that any thrown `WraithError` or unexpected error becomes `isError: true` with the message (13.11); a type check of the arguments against the declared schema happens first, using a small hand check, not a validator dependency.

## Error handling

| Condition | Behaviour |
|---|---|
| Missing/invalid spec, report, verdicts file | `WraithError` with path; exit 2 |
| Unsupported `schemaVersion` | error naming found and supported |
| Report lacks `coveredBy` | error requiring `perTest` |
| Stryker missing or no report produced | error with command and stderr tail; exit 2 |
| Unknown cited ID, dynamic test title, citing test absent from report | warning in output and `warnings[]`; run continues |
| Sample file passed to gate | exit 2 |
| Hook input unreadable, spec or tasks file missing, unknown task | one line on stderr; exit 2 |
| Pending file unreadable or malformed (Stop) | one line on stderr; exit 2; file untouched |
| Scan fails during the Stop re-check | one line on stderr; exit 2; pending file untouched |
| MCP tool failure | result with `isError: true`; server keeps running |
| MCP line that is not JSON | JSON-RPC error `-32700`; server keeps running |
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

**Property 15: Task requirement resolution.** For any generated `tasks.md` and any whole-number task `N`, `taskRequirements` returns exactly the de-duplicated, numerically sorted union of the IDs of `N` and of every `N.x`, and no ID of another number; for a sub-task name it returns exactly that line's IDs.
Validates: Requirements 12.6, 12.7, 12.9

**Property 16: Hook exit code.** (amended: Stop event) For any hook input, `tasks.md` and verdicts, the hook exits 2 exactly for unreadable input, a missing file or an unknown task or a failed scan; otherwise 0 exactly when the event is neither `PostTaskExec` nor `Stop`, or `task_success` is `false`, or the task lists no requirement, or every listed ID is `guarded`; otherwise 1. The scan is not run on the 0 paths that skip it.
Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.8, 12.9, 12.11, 12.12, 12.14, 12.15 (the `Stop` paths are Properties 22 to 25)

**Property 17: Hook failure report completeness.** On exit 1, stderr names the task, every listed ID that is not `guarded`, and for each survivor of a listed `haunted` requirement its file, line, original and mutated code; it names no ID outside the task's list.
Validates: Requirements 12.12

**Property 18: Hook equals scan then gate.** The verdict the hook acts on equals the one `wraith scan` writes for the same spec and report, and the exit code equals that of `wraith gate --req <task IDs>` on it, except for the 0 and 2 paths of Property 16.
Validates: Requirements 12.10, 12.13

**Property 19: One response per request.** For any sequence of lines made of valid requests, notifications and invalid JSON, `serve` writes exactly one line for each request and each invalid line and none for a notification; every line is a JSON object with `jsonrpc: "2.0"` and the `id` of its request, and carries either `result` or `error`.
Validates: Requirements 13.1, 13.3, 13.4, 13.5, 13.13

**Property 20: Tool failures never end the server.** For any arguments, including missing, wrongly typed, a root that does not exist, or a verdicts file missing or holding sample data, `tools/call` for a listed tool answers with a result, and a following `tools/list` is still answered; a failed call has `isError: true` and a non-empty text.
Validates: Requirements 13.11, 13.14

**Property 21: Tools agree with the CLI.** For any `verdicts.json` and `req` selection, `wraith_gate` reports `passed` exactly when `wraith gate` exits 0 and its `blocking` list holds exactly the IDs the gate prints as failing; `wraith_survivors` returns exactly the survivors stored in the file for that requirement.
Validates: Requirements 13.9, 13.10, 8.3, 8.4, 8.5

**Property 22: Pending file invariant.** For any sequence of `PostTaskExec` checks (pass, fail, skip, error) on any tasks, the pending file holds at most one entry per spec and task; a task has an entry exactly when its latest judged check failed; each entry has `attempts` 0 and the requirement IDs of that task; skip and exit 2 runs leave the file byte-identical; and the file is absent exactly when no entry is left.
Validates: Requirements 12.17, 12.18, 12.19, 12.20, 12.31

**Property 23: Stop with nothing pending.** For a missing file and for a file with no entries, `Stop` exits 0 with one stdout line, calls no scan and writes no file.
Validates: Requirements 12.21

**Property 24: Stop re-check outcome.** For any pending file and any verdicts after the re-check: the scan runs once per distinct spec; passing entries are removed and failing ones stay with `attempts` raised by 1; the exit is 1 exactly when a failing entry has `attempts` of 3 or less after the raise; stderr names exactly those entries (never an entry above 3) and, for each, every non-guarded ID and every survivor's file, line, original and mutated code; every entry above 3 gets one stdout line and stays in the file; if all pass the file is deleted and the exit is 0.
Validates: Requirements 12.22, 12.23, 12.24, 12.25

**Property 25: The loop ends.** Starting from any entry that keeps failing, repeated `Stop` runs exit 1 exactly 3 times and exit 0 from the 4th on, with the entry kept; no run before the 4th exits 0 with a failing task.
Validates: Requirements 12.24, 12.25

**Property 26: Faults never loop.** For a pending file that is unreadable, not JSON, or of the wrong shape, and for a failing scan, `Stop` exits 2, writes nothing to stdout in the first case, and leaves the file byte-identical.
Validates: Requirements 12.26, 12.27
