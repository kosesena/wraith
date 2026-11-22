# WRAITH for Kiro Crew

The Wraith Warden as a Kiro Crew app.

- **Agent** `wraith-warden`: runs WRAITH on a Kiro project, explains the verdicts, hands haunted
  requirements to the Bug Hunter. It never decides a verdict itself.
- **Skill** `wraith`: the commands, the three verdicts, how to read a survivor, and how to treat an
  equivalent mutant.
- **Cron** `warden-nightly-scan` (03:00 Europe/Istanbul): a script cron, `warden.py:scan`, with no
  model call. It runs `wraith scan` and `wraith gate` in the project named in its message and keeps
  `live/warden.json` and `live/verdicts.json` for the haunted mansion, which shows the Warden at work
  while it scans and lights the house with the new verdicts.

```bash
kirocrew app install "$(pwd)/crew/wraith"
kirocrew app enable wraith        # trust it first: App Store, or Settings, Security, Third-party apps
```

Edit the cron's message to point `project` at your Kiro project and `live` at `mansion/live`.
