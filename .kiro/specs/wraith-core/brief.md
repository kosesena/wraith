# wraith-core: feature brief

The request this spec was generated from.

```
Build wraith-core: a TypeScript CLI and library that tells, for each requirement in a Kiro spec,
whether the tests that claim to validate it actually protect it.

Inputs:
- .kiro/specs/<name>/requirements.md (numbered requirements with EARS acceptance criteria, IDs like 1.2)
- the project's tests (vitest), where each test cites requirement IDs in its name as [R1.2]
  or in a Kiro property comment "Validates: Requirements 1.2, 1.5"
- a StrykerJS mutation report (JSON, mutation-testing-report-schema) produced with coverageAnalysis "perTest",
  so every mutant lists coveredBy and killedBy test IDs

Behaviour:
- Parse requirements and their IDs. Parse which tests cite which requirement.
- For each requirement, collect the mutants covered by its citing tests.
- Verdict per requirement:
  Guarded  = it has citing tests and every mutant they cover is killed by at least one of them
  Haunted  = it has citing tests, they pass, but at least one mutant they cover survives
  Untested = no test cites it
- For Haunted, list each surviving mutant: file, line, original -> mutated code, and the citing tests.
- CLI: `wraith scan` runs Stryker (or reads an existing report with --report), prints a verdict table,
  writes .wraith/verdicts.json. `wraith gate [--req 1.2,...]` exits 1 if any listed requirement is Haunted or Untested.
- The verdict is deterministic. No LLM call decides a verdict.

Non-goals: writing our own mutation engine, languages other than TypeScript/JavaScript.
```
