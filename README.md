# WRAITH

![WRAITH: the haunted mansion](docs/img/wr_3.jpg)

<p><img src="docs/img/wr_20.jpg" width="49%"> <img src="docs/img/wr_95.jpg" width="49%"></p>

> Kiro turns an idea into a spec, the spec into tasks, and the tasks into tested code.
> WRAITH makes the last link provable: every requirement in a Kiro spec gets evidence that its tests really guard it.

**Live mansion:** https://wraith-mansion.vercel.app

**Demo video (3 min):** https://youtu.be/FfdrW0Soh1I

**Kiro Crew app:** [kosesena/wraith-warden](https://github.com/kosesena/wraith-warden)

When Kiro writes a test it names the requirement it protects: `adds a price to the total [R1.1]`, or a
`Validates: Requirements 1.2` comment. WRAITH takes that claim and proves it. It plants small bugs
(mutants) in the code with [StrykerJS](https://stryker-mutator.io), runs the tests, and traces every bug
that slipped through back to the requirement whose tests let it pass.

Each requirement gets exactly one verdict:

| Verdict | Meaning |
|---|---|
| **Guarded** | Every bug planted in the code its tests run is caught by a spec-backed test. |
| **Haunted** | Its tests are green, but some planted bugs survive. WRAITH lists each one: file, line, original and mutated code. |
| **Untested** | No test claims to validate it yet. |

The verdict is deterministic: no LLM decides it. Kiro's agents do the creative work (spec, code, tests),
WRAITH supplies the evidence, and a gate turns that evidence into the definition of "done".

*Built for the Kiroween 2026 hackathon. Work in progress.*

## The loop

```
  Kiro spec (requirements.md)         Kiro writes code and tests that cite [R1.2]
            │                                       │
            └──────────────► wraith scan ◄──────────┘
                                  │  StrykerJS plants bugs, perTest coverage
                                  ▼
                   one verdict per requirement  ──►  .wraith/verdicts.json  ──►  the haunted mansion
                                  │
                       wraith gate --req 1.2        exit 1 while R1.2 is Haunted or Untested
                                  │
           the Kiro agent strengthens the tests from the survivor list, then scans again
```

## Kiro features used

Every spec, line of product code and test in `apps/` was written by the Kiro agent, run through Kiro
Crew. Here is each Kiro feature the project uses, where to find it, and what it does here.

| Kiro feature | Where | What it does in WRAITH |
|---|---|---|
| **Kiro agent, run in Kiro Crew** (`kirocrew chat`) | `scripts/kiro-drive.py`; every prompt kept in `apps/*/.kiro/prompt-*.txt` (20 so far) | Wrote the specs, the code and the tests of both apps, and played each workshop role: Scribe, Builder, Bug Hunter, Gardener. The wraith-core spec was generated the same way from `.kiro/specs/wraith-core/brief.md`. |
| **Specs** (requirements, design, tasks) | `.kiro/specs/wraith-core/`, `apps/invoice-reminders/.kiro/specs/`, `apps/lantern-night/.kiro/specs/` | Every product starts as a Kiro spec with EARS acceptance criteria. WRAITH's verdicts are per criterion, so the spec is exactly what gets proven. A customer's change request becomes new criteria in the same spec, and the Scribe marks any criterion it amends. |
| **Steering, always included** | `.kiro/steering/`, `skeleton/.kiro/steering/` | Two rules every session follows (tests must be able to fail; no task is done until `wraith gate` passes), plus the product, tech and structure docs Kiro generated from the repository. |
| **Steering, included by file match** | `tests-cite-requirements.md` (`fileMatchPattern: "**/*.test.ts"`) | Loaded only when Kiro works on a test: every test name ends with the criteria it protects, `[R1.2]`. This citation is what WRAITH checks. |
| **Steering that learns** | `skeleton/.kiro/steering/lessons-learned.md` | After each order the Gardener writes general test-writing rules from the bugs that slipped past the first tests. Every new app copied from the skeleton starts with them. |
| **Property-based testing** | wraith-core's design lists 26 correctness properties; fast-check tests in `packages/wraith-core/test/`, `apps/invoice-reminders/test/` (13), `apps/lantern-night/test/` (10) | Properties are checked against an independent oracle, and WRAITH shows which criteria they really guard: a property can be green and still let planted bugs through. |
| **Kiro Crew app** | `crew/wraith/` (`app.json`), also its own repo: [kosesena/wraith-warden](https://github.com/kosesena/wraith-warden) | The Wraith Warden, packaged as a Crew app: installed and enabled in Kiro Crew with the owner's trust. |
| **Custom agent** | `crew/wraith/agents/wraith-warden.json` | The Warden's role: runs WRAITH, explains the verdicts, hands haunted requirements to the Bug Hunter, and never decides a verdict itself. |
| **Skill** | `crew/wraith/skills/wraith/SKILL.md` | How to run `wraith scan`, `wraith gate` and read the verdicts, loaded when an agent needs it. |
| **Script cron** | `app.json` → `crons` (`warden.py:scan`, every night at 03:00) | Runs the scan and the gate with no model call and writes the result for the mansion, which relights the house when it lands. |
| **Agent hooks** (`PostTaskExec` and `Stop`) | `skeleton/.kiro/hooks/wraith-gate.json`, the same in both apps; `wraith hook` in `packages/wraith-core/src/hook.ts` | When Kiro finishes a spec task, WRAITH gates exactly the requirements that task lists and shows the verdicts in the chat. A task that is not proven is recorded; when the agent stops, the `Stop` hook re-checks it and, while a requirement is still Haunted, sends the agent back with its surviving bugs (file, line, original and mutated code). No task is done without evidence. |
| **MCP server** | `.kiro/settings/mcp.json` in the skeleton and both apps; `wraith mcp` in `packages/wraith-core/src/mcp.ts` | Any Kiro agent can call `wraith_scan`, `wraith_gate` and `wraith_survivors` as tools instead of reading terminal output. |
| **Kiro power** (agent plugin) | `power/wraith/`: `plugin.json`, `mcp.json`, `skills/wraith/SKILL.md` | WRAITH in one install for any Kiro project: the MCP server plus a skill that teaches the agent the commands, the verdicts, how to read a survivor and how to answer the hooks. |
| **One-shot chat** (`kirocrew chat -m`) | `scripts/talk-relay.py` | Walk up to a bot in the mansion and press E: your message goes to Kiro Crew in that bot's role, and the answer floats over its head. A change request goes on to the workshop. |

Kiro IDE: used to try the hooks and the MCP server on lantern-night (`docs/KIRO-JOURNAL.md`). Kiro Web was not part of the build.

## wraith-core

`packages/wraith-core` is the engine: a TypeScript library and the `wraith` CLI.

```bash
cd packages/wraith-core && npm install && npm run build

# judge a project: run Stryker (perTest coverage), then give every requirement a verdict
npx wraith scan --root path/to/project

# or judge an existing Stryker report
npx wraith scan --root path/to/project --report reports/mutation/mutation.json

# make "done" require evidence: exit 1 while any listed requirement is not guarded
npx wraith gate --req 1.1,1.2
```

```
ID   VERDICT   MUTANTS  TESTS
1.1  Haunted       4/6  1
1.2  Haunted       3/5  1
1.3  Untested      0/0  0

0 guarded · 2 haunted · 1 untested

R1.1 WHEN a book is returned late, THE SYSTEM SHALL charge 0.50 per late day.
    src/fee.ts:2  days <= 0  ->  days < 0
      missed by: late fees 3 days cost 1.50 [R1.1]
```

How a verdict is reached (design.md has the full rule):

- A test cites requirements by `[R1.2]` in its name or a `Validates: Requirements 1.2` comment. Test files
  are read with the TypeScript parser, never run.
- A mutant belongs to a requirement when that requirement's citing tests run it (Stryker `coveredBy`).
- It is **caught** when a spec-backed test kills it, or it times out. Kills by tests that cite no
  requirement (`[infra]`) are not evidence.
- One survivor makes the requirement **Haunted**.

Options: `--spec <name>` when there are several specs, `--kiro <dir>` and `--tests <dir>` for a package
inside a monorepo, `--report <path>` to skip running Stryker. Exit codes: 0 ok, 1 gate failed, 2 error.

### Judged by itself

wraith-core's 241 tests each cite the requirement they protect, use hand-written expected values, and
include property tests checked against an independent oracle. Running WRAITH on its own spec found
what plain coverage hides: Stryker scored the code 80%, yet 130 planted bugs slipped past every test,
leaving 62 of 72 requirements Haunted. The Kiro agent is now working through that list, requirement by
requirement, until `wraith gate` passes on WRAITH's own spec.

## Demo: a customer request, built by Kiro, proven by WRAITH

`apps/invoice-reminders` started as a copy of `skeleton/` and a customer's request in plain words
(`REQUEST.md`: friendly reminder at 7 days, firmer at 21 with the account manager copied, a phone call
at 45, never about paid or disputed invoices, one email per client per day, nothing at weekends). The
Kiro agent did the rest, driven through Kiro Crew (`scripts/kiro-drive.py`; the prompts are kept in
`apps/invoice-reminders/.kiro/prompt-*.txt`):

| Step | Who | Result |
|---|---|---|
| Spec | Kiro agent as the Scribe | 8 requirements, 26 EARS acceptance criteria (27 with the one added later), a design with 13 correctness properties, a task plan; three assumptions flagged for the customer |
| Code and tests | Kiro agent as the Builder | `planReminders`, 98 tests, every one citing its criterion, 13 fast-check properties against an independent oracle. All green; Stryker score 90.7% |
| `wraith scan` | WRAITH | **27 of 27 criteria Haunted**: 21 planted bugs slipped past every test. A test said it checked that the error names the invoice; emptying the message did not fail it |
| Bug hunt, round 1 | Kiro agent as the Bug Hunter | exact messages, anchored date parsing, an unknown status, every ordering permutation: 9 survivors gone. It also found two gaps in WRAITH (below) |
| Round 2 | Bug Hunter | one round-trip date check instead of three overlapping ones, an unread field removed: 10 criteria Guarded |
| Round 3 | Bug Hunter | string keys sorted with plain `.sort()`, so the comparator and its equivalent mutants are gone, with no Stryker disable comment anywhere |
| `wraith gate` | WRAITH | **27 of 27 Guarded, 113 tests, gate passed**: 2,329 mutant/criterion pairs, every one caught by a spec-backed test |

Along the way the run found four real gaps in WRAITH itself, each fixed with a new acceptance criterion
in its own spec and the tests to prove it: `npx wraith` was silent when started through npm's bin
symlink; criteria written as `1.1. WHEN ...` with no Acceptance Criteria heading were not read (1.8);
kills by `test.each` cases were not credited to their templated title (4.12); and Stryker reported only
the first test that killed a mutant, so `wraith scan` now runs it with `--disableBail` (7.9).

The mansion shows the run: open `http://localhost:4410/?verdicts=./demo/invoice-reminders.round2.json`
(mid-hunt) and `.../invoice-reminders.final.json` (gate passed). A spec with more criteria than the
house has windows gets one room per requirement.

## Customization Guide: your own app from the skeleton

WRAITH is entered in Kiroween's **Skeleton Crew** category. The skeleton is `skeleton/`: a Kiro project
template where "done" needs evidence. Two distinct applications were built from it, each in its own folder:

| | `apps/invoice-reminders` | `apps/lantern-night` |
|---|---|---|
| What it is | a business library: which overdue-invoice reminders to send today | a browser game ordered by a sweet shop for its Halloween window |
| Who built it | the Kiro agent, driven one prompt at a time | the Kiro Crew workshop: order, spec, three options for the customer, build, prove, deliver |
| Changed from the skeleton | the package name | a `web/` page, a build step, and `web/ui.ts` added to the mutated files |
| Spec | 8 requirements, 27 criteria | 12 requirements, 62 criteria |

### Start an app

```bash
(cd packages/wraith-core && npm install && npm run build)   # the skeleton depends on it by path
cp -r skeleton apps/my-app && cd apps/my-app
# set "name" in package.json, then
npm install
```

1. Write `REQUEST.md`: what the customer wants, in their own words.
2. Open the folder in Kiro and ask for a spec in `.kiro/specs/<name>/`, with EARS acceptance criteria
   numbered `1.1`, `1.2`, ... The steering already tells Kiro how to write the tests.
3. Let Kiro implement the tasks. Every test ends with the criteria it protects, `[R1.2]`, or `[infra]`.
4. `npm test`, then `npm run scan` for the verdicts and `npm run gate -- --req 1.1,1.2` before calling a
   task done. Hand the survivor list back to Kiro until the gate passes.

Or let the crew run the whole order: write `REQUEST.md`, start the mansion (`python3 mansion/serve.py 4410`,
open `?live`) and run `python3 scripts/workshop.py apps/my-app`.

### What to change and what to keep

| Setting | Where | Guidance |
|---|---|---|
| Files WRAITH judges | `stryker.config.json` → `mutate` | Default `src/**/*.ts`. Add any other file that holds logic (lantern-night adds `web/ui.ts`). Leave out code that only draws, and check it by eye: a planted bug in a colour is not a requirement. |
| Tests | `vitest.config.ts` → `include` | Default `test/**/*.test.ts`. Keep tests where Vitest finds them; WRAITH reads the same files. |
| Build | `package.json` → `scripts.build` | None by default. Add one when the app ships something (lantern-night compiles with `tsconfig.build.json` and copies the page into `dist/`). |
| Steering | `.kiro/steering/` | Keep the three rules: they make the evidence possible. Add your own project rules beside them. |
| Lessons | `.kiro/steering/lessons-learned.md` | Written by the workshop's Gardener after each order: general test-writing rules learned from the bugs that slipped past the first tests. Every new copy of the skeleton starts with them. |
| Per-test coverage | `stryker.config.json` → `coverageAnalysis: "perTest"` | Keep. WRAITH needs to know which test ran which planted bug. |
| No bail | `stryker.config.json` → `disableBail: true` | Keep. WRAITH credits every test that caught a bug, not only the first. |
| Speed | `stryker.config.json` → `concurrency` | Raise it on a bigger machine. |
| Several specs | `npm run scan -- --spec <name>` | Name the spec when `.kiro/specs/` holds more than one. |

## The haunted mansion

`mansion/` is the results viewer, built with Three.js: every requirement is a room in a Victorian
mansion. Guarded rooms glow warm, Haunted rooms hold a ghost per surviving bug (open the room to read
the mutant), Untested rooms sit dark under cobwebs. Walk the garden and the house as Kiro's own ghost,
in a witch's hat with a violet lantern.

Behind the hall, the Crew wing is home to the six Kiro Crew bots. Each room has a dashboard filled
from the verdicts, a desk with a live terminal, and an armchair the bot naps in when idle, eyes shut
under a throw. The bots move between napping, working at the desk and idling, ready to follow the live
state of the Crew.

```bash
python3 mansion/serve.py 4410      # then open http://localhost:4410/
# real results instead of the sample: http://localhost:4410/?verdicts=<url of .wraith/verdicts.json>
```

Models: the mansion, ghosts, bots and props were generated with Meshy or taken from Poly Haven (CC0);
the armchair, footstool, lap throw and pillow were modelled in Blender for this project. Full list in
[mansion/CREDITS.md](mansion/CREDITS.md).

## Status

| Part | State |
|---|---|
| Kiro steering and the wraith-core spec | done, generated with the Kiro agent |
| `wraith scan`, `wraith gate`, verdicts.json | working, checked on real Stryker runs |
| Self-verification | in progress: the Kiro agent is killing the 130 survivors |
| Mansion viewer and Crew wing | working on sample data; live verdicts via `?verdicts=` |
| Kiro Crew app | `crew/wraith` installed in Kiro Crew; the Warden's scan runs, the mansion follows it live (`?live`) |
| Skeleton template | done: `skeleton/` |
| Demo app built from it | done: `apps/invoice-reminders`, gate passed |
| Second app, built by the Crew workshop | done: `apps/lantern-night`, three versions delivered (62, 67, 77 criteria, all Guarded) |

## Layout

```
.kiro/                 steering and the wraith-core spec (generated with Kiro)
packages/wraith-core/  the engine and the wraith CLI
mansion/               the haunted-mansion results viewer
skeleton/              the WRAITH kit: a Kiro project template with steering, Stryker and the wraith scripts pre-wired
apps/                  applications built from the skeleton (invoice-reminders, lantern-night)
crew/wraith/           the Wraith Warden as a Kiro Crew app (agent, skill, nightly scan cron)
power/wraith/          WRAITH as a Kiro power: MCP server and skill in one install
scripts/kiro-drive.py  drives the Kiro agent inside Kiro Crew through a terminal, one prompt per run
```

## License

MIT
