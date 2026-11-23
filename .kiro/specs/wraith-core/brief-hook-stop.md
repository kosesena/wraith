# wraith-core: brief for the Stop half of Requirement 12

## Why

The brief for Requirement 12 assumed that a `PostTaskExec` command hook sends its stderr to the agent
when it exits non-zero. Reading how Kiro 1.4.121 runs command hooks showed otherwise:

| Trigger | exit 0 | exit 1 | exit 2 |
|---|---|---|---|
| `PostTaskExec` | output shown in the chat, not given to the agent | same | same |
| `Stop` | no effect (or stdout JSON `{"decision":"block","reason":...}` continues the agent) | **the agent continues, with stderr (or stdout) as the reason** | no effect |

So today a haunted task is reported to the person but never reaches the agent. The fix keeps
`PostTaskExec` as the check and adds a `Stop` hook that sends the agent back.

Kiro's input for `Stop` has `session_id`, `hook_event_name` (`"Stop"`) and `cwd`, and no `spec_name` or
`task_name`.

## What changes

1. **Pending tasks.** When the `PostTaskExec` check fails (exit 1), `wraith hook` also records the task
   in `<cwd>/.wraith/hook-pending.json`: spec name, task name, the task's requirement IDs, and
   `attempts: 0`. When the check of a task passes, its entry is removed. One entry per spec and task; a
   new failure of the same task replaces its entry. When no entry is left, the file is deleted.
2. **The Stop event.** `wraith hook` accepts `hook_event_name` `"Stop"`, for which only
   `hook_event_name` and `cwd` are required.
   - No pending file, or an empty one: print one line that nothing is pending, exit 0, no scan.
   - Otherwise, for each spec with pending entries: run the scan for that spec once, then gate each
     pending task's IDs. A task that now passes is removed from the file.
   - If every pending task passes: print the verdict table of their requirements to stdout, delete the
     file, exit 0.
   - If any still fails: increase its `attempts`. While every failing task has `attempts` of 3 or less,
     exit 1 and write to stderr, for each failing task, the same text the `PostTaskExec` failure writes
     (task name, each requirement that is not Guarded, each survivor's file, line, original and mutated
     code), followed by one line telling the agent to strengthen the tests and stop again.
   - When a failing task has `attempts` above 3, do not send the agent back for it: print to stdout that
     the task is still not proven after three rounds and a person must decide, keep its entry, and exit 0
     if no other failing task may still be sent back.
   - A pending file that cannot be read or parsed: one-line reason to stderr, exit 2 (it is not sent to
     the agent, so nothing loops).
3. **Other events** (anything that is neither `PostTaskExec` nor `Stop`) keep today's behaviour: one line,
   exit 0, nothing read.
4. **The hook files.** `skeleton/.kiro/hooks/wraith-gate.json` and the copies in `apps/*/` get a second
   hook, trigger `Stop`, the same command `npx wraith hook`, timeout 900.

Existing criteria that this changes must be amended in place and marked as amended (12.2 and 12.3 at
least), never silently rewritten. Everything stays in the library; the CLI only reads STDIN, calls it,
prints and sets the exit code. `--report` applies to the Stop re-check too. No new dependency.
