# WRAITH: Devpost write-up (draft)

Draft text for the Devpost form. Every number comes from a file in this repo, named in `docs/PITCH.md`.
Fields marked **TODO** need a link or a fact that does not exist yet.

- **Category:** Skeleton Crew (`skeleton/` plus two apps, `apps/invoice-reminders` and `apps/lantern-night`)
- **Bonus categories:** Best Kiro Crew App (the Warden, own repo: https://github.com/kosesena/wraith-warden), Best Student
  Project, Best Demo
- **Video:** **TODO** YouTube link (under 3 minutes)
- **Repository:** https://github.com/kosesena/wraith (public, MIT)
- **Try it:** https://wraith-mansion.vercel.app

---

## Tagline

An AI agent's green tests can lie. WRAITH proves, requirement by requirement, that they don't.

## Inspiration

We asked a Kiro agent to build a small library from a customer's request. It wrote the spec, the code
and 98 tests. All green. Stryker, the mutation tester, scored the code 90.7%. By every usual measure it
was done.

Then we asked a different question: *for each promise in the spec, would the tests notice if the code
broke it?* For 27 out of 27 acceptance criteria, the answer was no. 21 small bugs we planted slipped past
every test. One test claimed to check that an error message names the invoice; emptying the message did
not fail it.

Think of a smoke detector. Its green light only tells you it has power. You trust it because you
pressed the test button and it screamed. Green tests are the green light. WRAITH is the test button,
pressed once for every requirement.

When agents write both the code and the tests, nobody presses that button. WRAITH does.

## What it does

WRAITH reads a Kiro spec and gives every EARS acceptance criterion one verdict:

- **Guarded**: every bug planted in the code its tests run is caught by a test that cites it.
- **Haunted**: its tests are green, but some planted bugs survive. Each survivor is listed: file, line,
  original code, mutated code.
- **Untested**: no test claims it.

It plants the bugs with StrykerJS (per-test coverage), reads which tests cite which criterion (`[R1.2]`
in the test name), and traces every survivor back to the criterion whose tests let it through. The
verdict is computed. No language model decides it.

Around that engine:

1. **A gate inside Kiro.** Two agent hooks: when Kiro finishes a spec task, WRAITH gates exactly the
   requirements the task lists; if one is Haunted, the agent is sent back with the surviving bugs when it
   tries to stop. No task is done without evidence.
2. **Tools for any agent.** An MCP server (`wraith_scan`, `wraith_gate`, `wraith_survivors`) and a Kiro
   power that bundles it with a skill.
3. **A proof for the customer.** `wraith proof` renders every criterion, its tests and how many planted
   bugs they caught, as one page delivered with the product.
4. **A skeleton.** `skeleton/` is a Kiro project template where "done" needs evidence: steering, Stryker
   config, hooks and MCP pre-wired. Two different apps were built from it.
5. **A haunted mansion.** Every requirement is a room. Guarded rooms glow warm; Haunted rooms hold one
   ghost per surviving bug (open the room to read the mutant); Untested rooms sit dark. Behind the hall,
   a Kiro Crew works as a shop: it takes a customer order, writes the spec, offers three options, builds,
   proves, delivers, and takes change requests when you walk up to a bot and talk to it.

## How we built it (how Kiro was used)

Every spec, every line of product code and every test in `apps/` was written by the Kiro agent. The
README's "Kiro features used" table lists each feature with the file it lives in.

**Spec-driven development.** WRAITH is a spec tool, and it was built spec-first. `wraith-core` started as
a Kiro spec (`.kiro/specs/wraith-core/`: 13 requirements, EARS criteria, design with correctness
properties, tasks). Each app starts as a customer's request in plain words (`REQUEST.md`) that the agent,
as the Scribe, turns into a spec. When the customer asks for a change, it becomes new criteria in the
same spec; when the Scribe changes an existing criterion it marks it as amended instead of rewriting it
quietly. The spec is not documentation here, it is exactly what gets proven.

**Steering.** Three rules in every project: tests cite the criteria they protect (included only when Kiro
touches a test file, by file match), tests must be able to fail, and no task is done until `wraith gate`
passes. A fourth file, `lessons-learned.md`, is written by the crew itself: after every order the
Gardener turns that order's surviving bugs into general test-writing rules. lantern-night v1 needed three
bug-hunt rounds to close 49 survivors; after three lessons, v2 and v3 passed on their first scan with zero
survivors. (Not a controlled experiment, the later changes were smaller, but the ledger records every
order.)

**Agent hooks.** `PostTaskExec` runs `wraith hook` when a spec task is marked done: it reads the task's
`_Requirements:_` line, scans, and gates exactly those criteria. Reading how Kiro runs hooks taught us
something: a `PostTaskExec` command's output goes to the chat, not to the agent. So a second hook on
`Stop` re-checks unproven tasks and sends the agent back with the surviving bugs, for at most three
rounds before handing the decision to a person. We found that gap ourselves and fixed it through the spec
(brief, amended criteria, new tests), the same way as everything else.

**MCP and powers.** `wraith mcp` is a stdio MCP server written by the agent with no new dependency.
`power/wraith/` packages it with a skill that teaches an agent the commands, the verdicts and how to read
a survivor.

**Kiro Crew.** The workshop (`scripts/workshop.py`) runs a whole customer order through Kiro Crew, giving
the agent one role per step: Scribe, Builder, Bug Hunter, Gardener. The Wraith Warden is a Crew app
(`crew/wraith/`) with a custom agent, a skill and a script cron that scans every night with no model
call. In the mansion, pressing E next to a bot sends your message to Kiro Crew in that bot's role; a
change request goes on to the workshop.

**Property-based testing.** Every app has fast-check properties checked against an independent oracle
(13 in invoice-reminders, 10 in lantern-night, 26 correctness properties in wraith-core's design). WRAITH
then shows which criteria those properties actually guard: a property can be green and still let planted
bugs through.

**What surprised us about Kiro.** In a bug hunt, some planted bugs could not be caught by any honest test.
Instead of adding a "disable" comment to make the score green, the agent said it had no evidence the
code was wrong and asked. We kept that as a rule.

## Challenges we ran into

- **WRAITH judged by itself.** Its own engine scored 80% with Stryker, yet 130 planted bugs slipped past,
  leaving 62 of 72 requirements Haunted. The tool had the problem it was built to find.
- **Four real bugs in WRAITH, found by the demo.** A silent `npx wraith` through npm's bin symlink;
  criteria written as `1.1. WHEN ...` not read; `test.each` kills not credited to their templated title;
  Stryker reporting only the first test that killed a mutant. Each became a new criterion in WRAITH's
  spec, with tests.
- **Equivalent mutants.** Some mutations change nothing observable. The rule we settled on: prove it,
  prefer simplifying the code so the mutant disappears, and never silence one without a written reason.
- **Hooks that reach the agent**, described above.

## Accomplishments we're proud of

- invoice-reminders: 98 green tests and 90.7% mutation score, yet 27 of 27 criteria Haunted; three
  bug-hunt rounds later, 27 of 27 Guarded, 113 tests, gate passed.
- lantern-night, a Halloween shop-window game ordered by a sweet shop, delivered by the crew in three
  versions: 62, 67 and 77 criteria, all Guarded.
- A crew whose steering grows from its own mistakes.

## What we learned

Coverage and mutation score are file-level numbers. A customer does not buy files; they buy promises.
The useful question is per promise: *would the tests notice if this one broke?* And when an agent writes
the code, the tests and the report, "done" has to mean evidence a machine computed, not a claim.

## What's next for WRAITH

- More languages than TypeScript (Stryker runs on C# and Scala; mutmut on Python).
- `wraith gate` in CI on every pull request, with the proof page attached.
- Running WRAITH on public Kiro projects to measure how often green specs are haunted.

## Built with

Kiro (agent, specs, steering, hooks, MCP, powers, Kiro Crew), TypeScript, Node.js, StrykerJS, Vitest,
fast-check, Three.js, Python, Meshy, Blender, Poly Haven.

---

## Judging criteria: where the write-up answers each

| Criterion | Where |
|---|---|
| Potential impact | Inspiration (a measured problem), What it does (gate, proof), What's next |
| Technological implementation | How we built it: specs, steering that learns, two hooks, MCP, power, Crew, PBT |
| Design | the complete loop from order to proof page to change request; the mansion; the skeleton |
| Innovation | per-requirement verdicts where tools give per-file scores; a crew that learns from its survivors |
| Presentation | the video, the smoke detector, one problem told with numbers |
