---
description: How to run WRAITH on a Kiro project and read its verdicts
always: false
---

# WRAITH

WRAITH proves that the tests which claim to validate a Kiro requirement really protect it. It plants
small bugs (mutants) in the code with StrykerJS, runs the tests, and traces every bug that slipped
through back to the requirement whose tests let it pass.

## Commands

- `npx wraith scan` in the project root: runs Stryker (`--disableBail`, per-test coverage), reads
  `.kiro/specs/<name>/requirements.md` and the tests, writes `.wraith/verdicts.json`, prints a table.
- `npx wraith scan --report <mutation.json>`: judge an existing Stryker report without running it.
- `npx wraith gate [--req 1.1,1.2]`: exit 1 while any listed requirement (default: all) is not guarded.
- Exit codes: 0 ok, 1 gate failed, 2 error.

## Verdicts

| Verdict | Meaning |
|---|---|
| Guarded | every bug planted in the code its tests run is caught by a spec-backed test |
| Haunted | its tests are green, but some planted bugs survive; each survivor gives file, line, original and mutated code |
| Untested | no test cites it |

A test cites requirements in its name, `[R1.2]` or `[R1.2, R3.1]`, or with a `Validates: Requirements 1.2`
comment. `[infra]` tests cite nothing, and their kills are not evidence.

## Reading a survivor

`src/fee.ts:2  days <= 0  ->  days < 0  missed by: late fees 3 days cost 1.50 [R1.1]` means: change
`<=` to `<` on line 2 and every test citing R1.1 still passes. The missing assertion is the boundary:
a book returned exactly on the due day.

An equivalent mutant changes nothing observable (for example a comparison on values that can never be
equal). Prove it before excusing it; prefer simplifying the code so the mutant disappears over a
`// Stryker disable` comment, and give the reason when a comment is unavoidable.
