# WRAITH

> Kiro turns an idea into a spec, the spec into tasks, and the tasks into tested code.
> WRAITH makes the last link provable: every requirement in a Kiro spec gets evidence that its tests really guard it.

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

## How Kiro is used

| Kiro feature | In WRAITH |
|---|---|
| **Steering** (`.kiro/steering/`) | Three rules every Kiro session follows: tests cite the requirement they protect, tests must be able to fail, and no task is done without `wraith gate` passing. Kiro generated the product, tech and structure docs from the repository. |
| **Specs** (`.kiro/specs/wraith-core/`) | WRAITH's own engine was specified in Kiro: 10 requirements in EARS form, a design with 14 correctness properties, and a 12-step task plan. The code implements that spec, and WRAITH judges itself against it. |
| **Kiro agent** | Kiro's agent writes the steering and the spec, and plays the Bug Hunter: given WRAITH's survivor list, it adds the assertions that catch each planted bug. |
| **Kiro Crew** | The six Crew bots live in the mansion, each in its own room: the Wraith Warden runs the nightly scan, the Bug Hunter chases survivors, the Scribe keeps specs and tests in step, the Butler hands out work, the Night Watchman keeps CI honest, the Gardener tends the steering. |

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

wraith-core's 91 tests each cite the requirement they protect, use hand-written expected values, and
include property tests checked against an independent oracle. Running WRAITH on its own spec found
what plain coverage hides: Stryker scored the code 80%, yet 130 planted bugs slipped past every test,
leaving 62 of 72 requirements Haunted. The Kiro agent is now working through that list, requirement by
requirement, until `wraith gate` passes on WRAITH's own spec.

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
| Kiro Crew bots and Crew app | Crew installed; the Warden's nightly scan and the live bot states are next |
| Skeleton template and two demo apps | next |

## Layout

```
.kiro/                 steering and the wraith-core spec (generated with Kiro)
packages/wraith-core/  the engine and the wraith CLI
mansion/               the haunted-mansion results viewer
skeleton/              the WRAITH kit: a Kiro project template with steering, hooks and MCP pre-wired
apps/                  applications built from the skeleton
```

## License

MIT
