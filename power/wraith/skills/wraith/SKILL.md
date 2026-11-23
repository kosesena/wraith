---
name: wraith
description: Prove that the tests behind each requirement of a Kiro spec really protect it. Use when a spec task is finished, when asked whether the tests are good enough, or when a WRAITH hook reports a haunted requirement. Covers wraith scan, wraith gate, reading verdicts and survivors, the agent hooks and the MCP tools.
---

# WRAITH

Green tests can lie. WRAITH plants small bugs (mutants) in the code with StrykerJS, runs the tests, and
traces every bug that slipped through back to the requirement whose tests let it pass. Every acceptance
criterion in the spec gets exactly one verdict, computed, never guessed:

| Verdict | Meaning | What to do |
|---|---|---|
| **Guarded** | every bug planted in the code its tests run is caught by a test that cites it | nothing |
| **Haunted** | its tests are green, but some planted bugs survive | strengthen the tests (see "Reading a survivor") |
| **Untested** | no test cites it | write a test that cites it |

Never decide a verdict yourself, and never call a spec task done while one of its requirements is not
Guarded. Run the gate and report what it says.

## Before you start

The project must have, as the WRAITH skeleton does:

- a Kiro spec with numbered EARS criteria: `.kiro/specs/<name>/requirements.md` (`1.1`, `1.2`, ...);
- `@kosesena/wraith` and StrykerJS as dev dependencies, so `npx wraith` resolves in the project;
- `stryker.config.json` with `"coverageAnalysis": "perTest"` and `"disableBail": true` (WRAITH needs to
  know which test ran which mutant, and to credit every test that killed it);
- tests whose names end with the criteria they protect: `adds a price to the total [R1.1]`, or
  `[R1.2, R3.1]`, or a `Validates: Requirements 1.2` comment. `[infra]` tests cite nothing, and their kills
  are not evidence.

## Commands

Run them in the project root.

| Command | What it does |
|---|---|
| `npx wraith scan` | runs Stryker, reads the spec and the tests, writes `.wraith/verdicts.json`, prints one line per requirement and the survivors |
| `npx wraith scan --spec <name>` | the same, when `.kiro/specs/` holds more than one spec |
| `npx wraith scan --report reports/mutation/mutation.json` | judge an existing Stryker report without running Stryker again |
| `npx wraith gate --req 1.1,1.2` | exit 1 while any listed requirement (default: all) is not Guarded; reads `.wraith/verdicts.json`, so scan first |
| `npx wraith proof` | one self-contained HTML page with every criterion, its tests and how many planted bugs they caught, for the customer |

Exit codes: `0` ok, `1` gate failed, `2` error (missing spec, Stryker not installed, unreadable input).
A scan runs the whole mutation suite: expect minutes, not seconds.

## Reading a survivor

```
R1.1 WHEN a book is returned late, THE SYSTEM SHALL charge 0.50 per late day.
    src/fee.ts:2  days <= 0  ->  days < 0
      missed by: late fees 3 days cost 1.50 [R1.1]
```

Read it as: change `<=` to `<` on line 2 of `src/fee.ts`, and every test citing R1.1 still passes. The
missing assertion is the boundary, a book returned exactly on the due day. Add a test for that case,
citing `[R1.1]`, with the expected value worked out by hand from the requirement, not copied from what
the code returns.

- Assert exact values and exact messages, not "is truthy" or "contains".
- A test that cannot fail is not evidence: check that your new test fails against the mutated line.
- An equivalent mutant changes nothing observable. Prove it before excusing it. Prefer simplifying the
  code so the mutant disappears; add a `// Stryker disable` comment only with a written reason.
- Never weaken or delete an existing test to make the gate pass.

Then scan again and gate the same requirements.

## The hooks: the gate runs by itself

The skeleton ships `.kiro/hooks/wraith-gate.json` with two agent hooks, both running `npx wraith hook`:

- **PostTaskExec**: when a spec task is marked done, WRAITH reads the task's `_Requirements: ..._` line
  in `tasks.md`, scans, and gates exactly those requirements. The verdict table appears in the chat.
  If any is not Guarded, the task is recorded as not proven in `.wraith/hook-pending.json`.
- **Stop**: when you stop, WRAITH re-checks every task that is not proven yet. If a requirement is still
  Haunted, you are sent back with the surviving bugs (file, line, original and mutated code). Fix the
  tests as above; the next stop checks again. After three rounds that still fail, WRAITH stops sending you
  back and says so: tell the person which requirements are still Haunted, and do not claim the task is
  done.

A task line in `tasks.md` names its requirements like this; without that line the hook has nothing to
check:

```
- [ ] 3.2 Send the firmer reminder at 21 days
  - _Requirements: 2.1, 2.3_
```

## The MCP tools

The power's `mcp.json` (and `.kiro/settings/mcp.json` in the skeleton) runs `npx wraith mcp`, which gives
you three tools. Pass the project folder as `root`.

| Tool | Input | Returns |
|---|---|---|
| `wraith_scan` | `root`, optional `spec`, optional `report` | the tally and one line per requirement: ID, verdict, mutants killed of total. Writes `.wraith/verdicts.json` |
| `wraith_gate` | `root`, optional `req` (`"1.1,1.2"`) | whether the gate passes, and each blocking requirement with its verdict (also as `structuredContent`: `passed`, `blocking`) |
| `wraith_survivors` | `root`, `req` (`"1.2"`) | the surviving bugs of one requirement: `file`, `line`, `original`, `mutated`, `tests` |

A good loop: `wraith_scan` once, `wraith_survivors` for each Haunted requirement, fix the tests,
`wraith_scan` again, `wraith_gate` for the task's requirements. Prefer the tools to parsing terminal
output.
