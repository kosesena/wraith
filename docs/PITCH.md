# WRAITH: the pitch

Working notes for the Devpost write-up and the video. Every number here comes from a file in this repo;
the source is named beside it, so the story can be checked before it is told.

## One line

**An AI agent's green tests can lie. WRAITH proves, requirement by requirement, that they don't.**

Shorter, for the end of the video: *Kiro writes it. WRAITH proves it. Done means evidence.*

## What we are not saying

Not "agents can build apps". Every entry will show that. Our claim is about the step everyone skips:
deciding that the agent's work is actually done.

## The problem, in numbers

The customer asked for invoice reminders (`apps/invoice-reminders/REQUEST.md`). The Kiro agent wrote the
spec, the code and **98 tests, all green; Stryker scored the code 90.7%** (README, Demo table). By any
usual measure, done.

WRAITH's first scan: **27 of 27 acceptance criteria Haunted. 21 planted bugs slipped past every test.**
One test claimed to check that an error names the invoice; emptying the message did not fail it.

Coverage and mutation score are file-level numbers. They cannot tell you *which promise to the customer*
is unprotected. WRAITH can.

## Who has this problem

Anyone who lets an agent write both the code and the tests, and has to stand behind the result:
agencies and freelancers delivering to clients, teams adopting spec-driven development with Kiro, and
anyone whose definition of done is "the agent said so". Today a human reads the tests and hopes. In WRAITH
the verdict is computed: no language model decides it.

## What WRAITH does

1. **Evidence.** Every acceptance criterion in a Kiro spec gets one verdict: Guarded, Haunted or Untested.
   StrykerJS plants small bugs, WRAITH traces each surviving bug to the criterion whose tests let it pass,
   and lists it: file, line, original and mutated code.
2. **A gate.** `wraith gate` fails while any listed criterion is not Guarded. The steering tells Kiro that
   no task is done until it passes.
3. **A proof for the customer.** `wraith proof` renders every criterion with its tests and how many planted
   bugs they caught, as one self-contained page delivered with the product.

## The workshop: a Kiro Crew that ships with proof

The haunted mansion is a working shop. A customer order goes through the Kiro Crew
(`scripts/workshop.py`), and every bot's state is live in the mansion (`?live`):

| Step | Bot | What happens |
|---|---|---|
| Order | Butler | the crew meets in the meeting room |
| Spec | Scribe | the Kiro agent turns the customer's words into EARS requirements |
| Options | Scribe | three ways to make it, shown to the customer as cards in the mansion; the customer picks |
| Build | Builder | the Kiro agent writes the code and tests that cite each criterion |
| Prove | Warden, Bug Hunter, Night Watchman | `wraith scan`, up to three bug-hunt rounds, `wraith gate` |
| Learn | Gardener | general test-writing rules from this order's survivors, appended to the skeleton's steering |
| Deliver | Butler | the product and its proof page, every version kept side by side |
| Change | any bot | walk up to a bot, press E and ask; a change becomes new requirements and the next version, proven again |

### The result that matters most: the crew learns

First order, Lantern Night for Moonlit Sweets (`workshop-ledger.json`):

| Version | Criteria | Lessons in steering at start | First scan | Bug-hunt rounds | Delivered |
|---|---|---|---|---|---|
| v1 | 62 | 0 | 13 criteria Haunted, 49 survivors | 3 | 62 of 62 Guarded |
| v2 (customer: "the lantern sticks out at the right edge") | 67 | 3 | 0 survivors | 0 | 67 of 67 Guarded |

How to say it honestly: v2 was a small change (5 new criteria, one amended), so the drop from 49 to 0 is
not a controlled experiment. What we can say: after the Gardener wrote three rules from v1's survivors,
the crew's next delivery passed the gate on its first scan, every old criterion included. The next orders
will tell whether it holds; the ledger records each one.

Also worth showing: in v2 the Scribe changed an existing criterion (1.4, the ghost's right bound) and said
so in the spec instead of silently rewriting it.

## WRAITH judged by itself

WRAITH's own engine was specified in Kiro (`.kiro/specs/wraith-core/`) and judged against that spec.
Stryker scored it 80%, yet 130 planted bugs slipped past, leaving 62 of 72 requirements Haunted. The demo
runs also found four real gaps in WRAITH, each fixed with a new criterion and tests (README, Demo).
wraith-core now has 121 tests.

## How Kiro is used (for the Devpost "how Kiro was used" questions)

| Question on the form | Our answer |
|---|---|
| IDE, CLI, Web, Crew | The Kiro agent did the spec, code and bug hunts; Kiro Crew runs the workshop, drives the agent (`scripts/kiro-drive.py`), hosts the Warden app and answers the talk box |
| Custom agents | `crew/wraith/agents/wraith-warden.json`, and the workshop's roles (Scribe, Builder, Bug Hunter, Gardener) given to the agent per step |
| Spec-driven development | Every product starts as a Kiro spec; WRAITH's verdicts are per spec criterion, so the spec is what gets proven |
| Steering | Three rules in the skeleton (tests cite requirements, tests must be able to fail, no done without the gate) plus the Gardener's lessons, which grow with every order |
| Property-based testing | fast-check properties against an independent oracle in every app; WRAITH shows which criteria they actually guard |
| Hooks, MCP, powers | **Gap:** none in the repo yet. Decide before submitting whether to add a hook (for example, run `wraith gate` when a task is marked done) or say plainly why not |

## Video: under 3 minutes

| Time | Scene | Line |
|---|---|---|
| 0:00 to 0:20 | invoice-reminders: 98 green tests, 90.7%; then `wraith scan`, the mansion's windows turn green, 27 of 27 Haunted | "All green. Is it done? WRAITH says no." |
| 0:20 to 1:10 | A customer order: the crew meets, option cards, the Scribe writes the spec, the Builder writes the game | "A Kiro Crew takes the order." |
| 1:10 to 1:50 | The scan: 49 survivors. The Bug Hunter's rounds, the windows turn orange one by one, the gate passes, the proof page | "Nothing ships until every requirement is proven." |
| 1:50 to 2:30 | Walk up to the Butler, ask for the lantern fix; v2 passes on its first scan; both versions in the list | "And the crew learns from every order." |
| 2:30 to 2:50 | The mansion at night, every window warm | "Kiro writes it. WRAITH proves it. Done means evidence." |

Rules for the video: the project working end to end, no copyrighted music or third-party marks, public
on YouTube.

## Judging criteria, and where we answer them

| Criterion | Our evidence |
|---|---|
| Potential impact | a measured problem (98 green tests, 21 hidden bugs) for anyone shipping agent-written code |
| Technological implementation | spec, steering, agent and Crew all in the loop; PBT; a Crew app; deterministic verdicts |
| Design | a complete product: order to delivery to change, with a proof the customer can read |
| Innovation | per-requirement verdicts where others give per-file scores; a crew whose steering learns from its own survivors |
| Presentation | one clear problem, a live demo, a mansion people remember |

## Before submitting

- Make the repo public with an OSI license visible in About (MIT is in the README; add the LICENSE file
  if missing).
- Best Kiro Crew App bonus: the Crew app needs its own public GitHub repo under the same account.
- Category: Skeleton Crew; `skeleton/` plus two apps in separate folders.
- Hooks and MCP: close the gap above or explain it.
