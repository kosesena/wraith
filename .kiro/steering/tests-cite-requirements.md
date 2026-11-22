---
inclusion: fileMatch
fileMatchPattern: "**/*.test.ts"
---
# Every test cites the requirement it protects

- Each test name ends with the requirement IDs it validates, in the form `[R1.2]` or `[R1.2, R3.1]`.
- A test that validates no requirement is named `[infra]`.
- Never cite a requirement the test does not actually exercise. WRAITH will check the claim with mutation testing.
