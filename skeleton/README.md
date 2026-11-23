# skeleton

The WRAITH kit: a Kiro project where "done" needs evidence. Copy it, describe what you want, and let
Kiro write the spec, the code and the tests.

What is pre-wired:

| Piece | What it does |
|---|---|
| `.kiro/steering/tests-cite-requirements.md` | Every test names the requirement it protects: `[R1.2]`, or `[infra]`. |
| `.kiro/steering/no-fake-tests.md` | Expected values by hand, never computed by the code under test; property tests need an independent oracle. |
| `.kiro/steering/evidence-before-done.md` | A task is done only when `npx wraith gate` passes for its requirements. |
| `stryker.config.json` | StrykerJS with per-test coverage and the JSON report WRAITH reads. |
| `wraith` | `npm run scan` gives every requirement a verdict; `npm run gate -- --req 1.1,1.2` fails while one is Haunted or Untested. |

## Use it

```bash
cp -r skeleton apps/my-app && cd apps/my-app && npm install
# open the folder in Kiro, write REQUEST.md, ask Kiro for a spec: .kiro/specs/<name>/
npm test
npm run scan            # Stryker plants bugs, WRAITH traces survivors to requirements
npm run gate -- --req 1.1,1.2
```

`apps/invoice-reminders` and `apps/lantern-night` were built this way by the Kiro agent. The main
README's Customization Guide lists what to change and what to keep.
