---
inclusion: always
---
# Tests must be able to fail

- Do not compute the expected value with the function under test.
- Do not assert only shape ("is a string", "contains a unit"); assert the value.
- A property test must state an oracle that is independent of the implementation.
- Never weaken or delete an assertion to make a failing test pass. Fix the code or report the conflict.
