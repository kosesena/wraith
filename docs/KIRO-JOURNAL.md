# Kiro journal: WRAITH

The moments that shaped the build: what we asked Kiro for, what came back, what we changed because of
it. The raw material for the Devpost "how Kiro was used" write-up. The feature-by-feature list is in the
README ("Kiro features used"); every prompt is kept in `apps/*/.kiro/prompt-*.txt`.

## Which Kiro surfaces, and why

| Surface | Used for | Why this one |
|---|---|---|
| Kiro agent in Kiro Crew (`kirocrew chat`), driven by `scripts/kiro-drive.py` | every spec, all product code, tests, bug hunts | A scripted pty lets one prompt run unattended while tool calls are approved only inside the repository: the workshop needs to run a whole customer order without someone clicking through it |
| One-shot chat (`kirocrew chat -m`) | talking to a bot in the mansion (`scripts/talk-relay.py`) | one question, one answer, no session to keep |
| Kiro Crew app, custom agent, skill, script cron (`crew/wraith/`) | the Wraith Warden, a nightly scan with no model call | the verdict is computed, so the nightly job must not depend on a model |
| Kiro IDE, Kiro Web | not used for WRAITH | the second entry, Ghost Scribe, is built in the IDE, so the two write-ups can compare |

## Moments

**22 Nov: the agent refused to fake a fix.** In a bug hunt on invoice-reminders, some planted bugs could
not be caught by any honest test (equivalent mutants). Instead of adding a Stryker "disable" comment to
make the score green, the agent said it had no evidence the code was wrong and asked. We kept that rule in
the steering: no disable comment without a written reason. (Prompts: `apps/invoice-reminders/.kiro/prompt-3-hunt.txt` to `prompt-5-hunt3.txt`.)

**22 Nov: the demo found four real gaps in WRAITH itself.** Running a real Kiro-built app through WRAITH
exposed four bugs in WRAITH (npm bin symlink silence, `1.1.` criteria format, `test.each` titles, Stryker
bail). Each became a new acceptance criterion in WRAITH's own spec, with tests. Spec-driven development
applied to the tool that checks spec-driven development.

**22 Nov: green was not done.** invoice-reminders: the agent's 98 tests were all green and Stryker scored
90.7%, yet 27 of 27 criteria were Haunted (21 planted bugs got through). Three bug-hunt rounds later: 27 of
27 Guarded, 113 tests.

**23 Nov: steering that learns.** lantern-night v1: 49 bugs slipped past the first tests, three hunt
rounds. The Gardener (the agent in that role) wrote three general test-writing lessons into
`skeleton/.kiro/steering/lessons-learned.md`. v2 (a customer change) and v3 (Retina sharpness) then passed
the gate on their first scan: 0 survivors. Not a controlled experiment (smaller changes), but the
pattern is the story.

**23 Nov: the spec owned its change.** For v2 the Scribe changed an existing criterion (1.4, the ghost's
right bound) and said so in the spec, instead of quietly rewriting it.

**23 Nov: hooks and MCP, written by the agent.** `wraith hook` (gate on every finished spec task, a
`PostTaskExec` agent hook) and `wraith mcp` (WRAITH as tools for any Kiro agent) were specified as
Requirements 12 and 13 and built by the agent (`.kiro/prompt-core-12-13-*.txt`). Reviewed and committed
the same evening: 181 tests pass; run by hand on lantern-night, the hook gated task 2's five requirements
(all Guarded, exit 0) and the MCP server answered initialize, tools/list and wraith_gate.

**23 Nov: the hook spoke, but not to the agent.** Before trying the hook in the Kiro IDE we read how
Kiro 1.4.121 runs command hooks. For `PostTaskExec` the output is shown in the chat but never given to the
agent, whatever the exit code; only `Stop` sends the agent back (exit 1, with stderr as the reason). Our
brief had assumed otherwise, so a haunted task reached the person and not the agent. The fix went through
the spec like everything else: a new brief (`.kiro/specs/wraith-core/brief-hook-stop.md`), the Scribe
amended Requirement 12 (criteria 12.2 and 12.3 marked as amended, new criteria for the Stop re-check), the
Builder implemented it. `PostTaskExec` now records a task that is not proven; `Stop` re-checks it and sends
the agent back with the surviving bugs, at most three rounds, then hands the decision to a person.

**23 Nov: WRAITH as a Kiro power.** `power/wraith/` packages the MCP server and a skill (`SKILL.md`: the
commands, the verdicts, how to read a survivor, how to answer the hooks) as an agent plugin, the format
Kiro 1.4 installs (`plugin.json`, `mcp.json`, `skills/<name>/SKILL.md`).

## Still to record

- the hook running inside the Kiro IDE on a real task;
- the MCP server used from a Kiro session;
- one screen recording of each for the video.
