"""The Wraith Warden's nightly scan, run by Kiro Crew as a script cron (no model call: a verdict is
evidence, not an opinion). Settings come in the cron message as JSON:

    {"project": "/path/to/kiro/project", "live": "/path/to/mansion/live"}

It runs `wraith scan` in the project, then `wraith gate`, and, when `live` is given, keeps a small
status file there that the haunted mansion polls: the Warden is shown at work while the scan runs, and
the house lights up with the fresh verdicts when it is done. Returns a one-paragraph summary.
"""
import json
import os
import shutil
import subprocess
import time
from collections import Counter
from pathlib import Path


def _node_bin_dir():
    found = shutil.which("npx")
    if found:
        return str(Path(found).parent)
    for d in ("~/node/bin", "/opt/homebrew/bin", "/usr/local/bin"):
        p = Path(d).expanduser()
        if (p / "npx").exists():
            return str(p)
    raise RuntimeError("npx not found: install Node.js 22 or put it on the gateway's PATH")


def _write_status(live, **status):
    if not live:
        return
    live = Path(live)
    live.mkdir(parents=True, exist_ok=True)
    tmp = live / ".warden.json.tmp"
    tmp.write_text(json.dumps({"updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **status}, indent=2))
    tmp.replace(live / "warden.json")


def scan(ctx):
    cfg = json.loads(getattr(ctx, "message", "") or "{}")
    project = Path(cfg["project"]).expanduser()
    live = cfg.get("live")
    bin_dir = _node_bin_dir()
    env = {**os.environ, "PATH": bin_dir + os.pathsep + os.environ.get("PATH", ""), "NO_COLOR": "1"}
    npx = str(Path(bin_dir) / "npx")

    _write_status(live, bots={"warden": "work"}, phase="scanning", project=project.name)
    run = subprocess.run([npx, "wraith", "scan"], cwd=project, env=env, capture_output=True, text=True)
    if run.returncode != 0:
        _write_status(live, bots={"warden": "idle"}, phase="error", project=project.name, error=run.stderr[-800:])
        return f"WRAITH scan failed in {project.name} (exit {run.returncode}): {run.stderr.strip()[-400:]}"

    verdicts = json.loads((project / ".wraith" / "verdicts.json").read_text())
    tally = Counter(r["verdict"] for r in verdicts["requirements"])
    gate = subprocess.run([npx, "wraith", "gate"], cwd=project, env=env, capture_output=True, text=True)
    if live:
        shutil.copyfile(project / ".wraith" / "verdicts.json", Path(live) / "verdicts.json")
    _write_status(live, bots={"warden": "idle"}, phase="done", project=project.name,
                  tally=dict(tally), gatePassed=gate.returncode == 0)

    haunted = [r for r in verdicts["requirements"] if r["verdict"] == "haunted"]
    lines = [f"WRAITH on {verdicts['spec']}: {tally.get('guarded', 0)} guarded, {tally.get('haunted', 0)} haunted, "
             f"{tally.get('untested', 0)} untested; gate {'passed' if gate.returncode == 0 else 'failed'}."]
    for r in haunted[:5]:
        s = r["survivors"][0]
        lines.append(f"R{r['id']}: {len(r['survivors'])} survivor(s), e.g. {s['file']}:{s['line']} {s['original']} -> {s['mutated']}")
    return "\n".join(lines)
