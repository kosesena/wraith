# WRAITH

> Your spec says *"Validates: Requirements 1.2"*. Is that true?

WRAITH checks whether the tests behind each requirement in a Kiro spec actually protect it.
It plants small bugs (mutants) in the code, runs the tests that claim to validate a requirement,
and traces every surviving mutant back to that requirement.

Each requirement gets one verdict:

| Verdict | Meaning |
|---|---|
| **Guarded** | Every mutant in its code is caught by its tests. |
| **Haunted** | Its tests are green and claim to validate it, but mutants survive. |
| **Untested** | No test claims to validate it. |

Results are shown as a haunted mansion: one floor per spec, one room per requirement.

*Built for the Kiroween 2026 hackathon (Skeleton Crew category). Work in progress.*

## Layout

```
skeleton/   the WRAITH kit: Kiro project template with steering, hooks and MCP pre-wired
apps/       two applications built from the skeleton
```

## License

MIT
