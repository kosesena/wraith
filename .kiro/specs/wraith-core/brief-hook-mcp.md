# wraith-core: brief for Requirements 12 and 13

The request these two requirements are written from. Both make WRAITH part of Kiro itself instead of a
command a person remembers to run.

## Requirement 12: `wraith hook`, the gate on every finished spec task

Kiro runs agent hooks from `.kiro/hooks/*.json`. A hook with `"trigger": "PostTaskExec"` and a
`"command"` action runs after Kiro finishes a spec task. Kiro writes one JSON object to the command's
STDIN:

```json
{ "session_id": "...", "hook_event_name": "PostTaskExec", "cwd": "/path/to/project",
  "spec_name": "lantern-night", "task_name": "3.2", "task_success": true }
```

If the command exits 0 its stdout goes into the agent's context; any other exit code sends its stderr
to the agent.

`wraith hook` reads that object from STDIN and:
- finds the task in `.kiro/specs/<spec_name>/tasks.md` under `cwd` (task lines look like
  `- [x] 3.2 Implement ...`, followed by a line `_Requirements: 1.2, 4.1_`); a task named `3` covers
  every sub-task `3.x`;
- if the task lists no requirements, or `hook_event_name` is not `PostTaskExec`, or `task_success` is
  false, prints one line saying why nothing was checked and exits 0;
- otherwise runs the scan (as `wraith scan` would, for that spec) and then the gate for exactly the
  task's requirement IDs;
- exits 0 with the verdict table when every listed requirement is Guarded; exits 1 with, on stderr, the
  task name, each requirement that is not Guarded, and for each surviving bug its file, line, original
  and mutated code, so the agent can strengthen the tests;
- exits 2 with a one-line reason on stderr for unreadable input, a missing spec or tasks file, or an
  unknown task.
- `--report <path>` judges an existing Stryker report instead of running Stryker (for tests and speed).

## Requirement 13: `wraith mcp`, WRAITH as tools for any Kiro agent

`wraith mcp` is a Model Context Protocol server on stdio (JSON-RPC 2.0, one message per line), with no
new dependency. It answers `initialize` (server name `wraith`, its version, `tools` capability),
`tools/list` and `tools/call`, ignores notifications, and answers an unknown method with JSON-RPC error
-32601. Tools:

- `wraith_scan` {root, spec?, report?}: runs the scan and returns the tally and one line per requirement.
- `wraith_gate` {root, req?}: returns whether the gate passes and which requirements block it.
- `wraith_survivors` {root, req}: returns the surviving bugs of one requirement (file, line, original,
  mutated, the tests that let it through) from `.wraith/verdicts.json`.

Each tool declares a JSON Schema for its input. A tool error (bad root, no verdicts yet, sample data) is
returned as a tool result with `isError: true` and a plain message, never as a crash. The server writes
nothing to stdout except protocol messages.

Both commands follow the steering: every test cites the criterion it proves, expected values by hand.
