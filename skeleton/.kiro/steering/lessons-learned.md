## lantern-night v1

- When code parses or validates an outside value (storage, input, network), test each rule with a value that breaks only that rule: junk before and after, whitespace, a newline, a sign, a decimal, an exponent, a hex prefix, empty, and a number just inside and just past the largest accepted one. Assert the exact result for each.
- For every dependency that can be missing, null, undefined or throwing, write a separate test per case and assert the exact fallback; one test for the happy path leaves each null guard and optional chain unproven.
- Give each test a literal title and loop over cases inside the test body, so a dynamic title never leaves it unable to cite its requirement.
