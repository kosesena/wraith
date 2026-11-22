"""The WRAITH workshop: one customer order through the Kiro Crew, from request to delivered product.

    python3 scripts/workshop.py apps/<name> [--rounds 3]

Every step is done by the Kiro agent (driven through Kiro Crew by kiro-drive.py) or by WRAITH, and
every step is written to mansion/live/crew.json, so the haunted mansion opened with ?live shows which
bot is at work, gathers the crew in the meeting room, lets them say what they are doing, and opens a
Play button on the finished product:

  order    the Butler takes the order, the crew meets
  spec     the Scribe turns REQUEST.md into a Kiro spec (EARS requirements, design, tasks)
  build    the Builder (the Gardener's desk) writes the code, the tests and the web page
  scan     the Warden runs wraith scan
  hunt     the Bug Hunter kills the survivors; scan again; up to --rounds rounds
  gate     the Night Watchman runs wraith gate
  deliver  the product is built and copied to mansion/products/<name>/, the crew meets again

The prompts sent to the agent are written to the app's .kiro/prompt-*.txt before each run.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "mansion" / "live"
PRODUCTS = ROOT / "mansion" / "products"
DRIVE = ROOT / "scripts" / "kiro-drive.py"
LOGS = ROOT / ".workshop-logs"
ALL = ["warden", "butler", "bughunter", "scribe", "watchman", "gardener"]


def crew(status, working=(), meeting=False, lines=None, phase="", product=None, order=None, options=None):
    """Write the crew's state for the mansion: who works, who sleeps, the meeting, what they say."""
    LIVE.mkdir(parents=True, exist_ok=True)
    bots = {k: ("work" if k in working else "idle") for k in ALL}
    doc = {"updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "status": status, "phase": phase,
           "bots": bots, "meeting": meeting}
    if lines:
        doc["lines"] = lines
    if product:
        doc["product"] = product
    if order:
        doc["order"] = order
    if options:
        doc["options"] = options
    tmp = LIVE / ".crew.json.tmp"
    tmp.write_text(json.dumps(doc, indent=2))
    tmp.replace(LIVE / "crew.json")
    print(f"[workshop] {status}", flush=True)


def kiro(app, name, prompt):
    """Send one prompt to the Kiro agent, working in the app folder."""
    assert len(prompt) < 1000, f"prompt {name} is {len(prompt)} chars; the terminal cuts at 1024"
    p = app / ".kiro" / f"prompt-{name}.txt"
    p.write_text(prompt.strip() + "\n")
    LOGS.mkdir(exist_ok=True)
    subprocess.run([sys.executable, str(DRIVE), str(p), str(LOGS / f"{app.name}-{name}.log"), str(app)], check=False)


def npx(app, *args):
    env = {**os.environ, "NO_COLOR": "1"}
    return subprocess.run(["npx", *args], cwd=app, env=env, capture_output=True, text=True)


def verdicts(app):
    v = json.loads((app / ".wraith" / "verdicts.json").read_text())
    return v, Counter(r["verdict"] for r in v["requirements"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("app")
    ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--from", dest="start", default="order", choices=["order", "spec", "options", "build", "scan", "deliver"])
    ap.add_argument("--choose", help="pick an option yourself instead of waiting for the customer in the mansion")
    a = ap.parse_args()
    app = (ROOT / a.app).resolve() if not Path(a.app).is_absolute() else Path(a.app)
    name = app.name
    first_line = next((l.strip("> ").strip() for l in (app / "REQUEST.md").read_text().splitlines() if l.startswith("> ") and len(l) > 10), "")
    order = {"app": name, "from": first_line[:120]}
    steps = ["order", "spec", "options", "build", "scan", "deliver"]
    spec_dir = app / ".kiro" / "specs" / name
    chosen_note = ""
    todo = steps[steps.index(a.start):]

    if "order" in todo:
        crew(f"New order: {first_line[:80]}", working=["butler"], meeting=True, phase="order", order=order, lines={
            "butler": "New order from Moonlit Sweets: a Halloween game for their website. Scribe, the spec first.",
            "scribe": "I'll turn their words into requirements, every one testable.",
            "gardener": "Then I build it: the game rules apart from the drawing, so each rule can be tested.",
            "warden": "And nothing ships until WRAITH proves every requirement is guarded.",
            "bughunter": "If a planted bug slips past the tests, I'll come for it.",
            "watchman": "The gate decides when it's done. Not us.",
        })
        time.sleep(25)

    if "spec" in todo:
        crew("The Scribe is writing the spec", working=["scribe"], phase="spec", order=order)
        kiro(app, "1-spec", f"""
You are the Scribe of a Kiro Crew. Work only in {app}. Read REQUEST.md (the customer's words) and the steering in .kiro/steering. Write a Kiro spec in .kiro/specs/{name}/: requirements.md (### Requirement N headings, criteria numbered N.1, N.2 in EARS form), design.md and tasks.md. Design the game as a pure, deterministic engine in src/engine.ts (state, a step(state, input, dt) function, a seeded random generator, no DOM) apart from a thin canvas page in web/ (index.html, style.css, main.ts importing ../src/engine.js). Do not write code yet. Finish with the requirement IDs.
""")

    if "options" in todo:
        # the proposal: three ways to make it, inside the spec; the customer picks one in the mansion
        crew("The Scribe is drafting three options for the customer", working=["scribe"], phase="options", order=order)
        kiro(app, "1b-options", f"""
You are the Scribe of a Kiro Crew. Work only in {app}. Read REQUEST.md and the spec in .kiro/specs/{name}. Write .kiro/specs/{name}/options.json: {{"options": [three objects with id "A", "B", "C", title, pitch (one plain sentence for the customer), palette (three hex colours), settings (the numbers the design leaves open, such as speeds, spawn rates and points), tradeoff (one sentence)], "questions": [the assumptions the customer should confirm]}}. Every option must meet every requirement; options differ only in tuning and look. Valid JSON, no comments. Do not write code.
""")
        opts = json.loads((spec_dir / "options.json").read_text())
        (LIVE / "choice.json").unlink(missing_ok=True)
        choice = {"option": a.choose, "note": ""} if a.choose else None
        crew("Three options are ready: waiting for the customer to choose", working=["butler"], meeting=True, phase="options", order=order, options=opts,
             lines={"butler": "Three ways to make it. Pick one on the cards, or tell me what to change.",
                    "scribe": "All three meet every requirement; they differ in pace and look."})
        while not choice:
            time.sleep(2)
            if (LIVE / "choice.json").exists():
                choice = json.loads((LIVE / "choice.json").read_text())
        picked = next((o for o in opts["options"] if o["id"] == choice["option"]), opts["options"][0])
        (spec_dir / "choice.json").write_text(json.dumps({"option": picked["id"], "note": choice.get("note", "")}, indent=2) + "\n")
        chosen_note = f" The customer chose option {picked['id']} in .kiro/specs/{name}/options.json: use its settings and palette." + (f" Their note: {choice['note'][:100]}" if choice.get("note") else "")
        crew(f"The customer chose {picked['id']}: {picked['title']}", working=["butler"], phase="options", order=order,
             lines={"butler": f"Option {picked['id']} it is: {picked['title']}. Builder, over to you."})
        time.sleep(4)
    elif (spec_dir / "choice.json").exists():
        c = json.loads((spec_dir / "choice.json").read_text())
        chosen_note = f" The customer chose option {c['option']} in .kiro/specs/{name}/options.json: use its settings and palette."

    if "build" in todo:
        crew("The Builder is writing the game and its tests", working=["gardener", "scribe"], phase="build", order=order)
        kiro(app, "2-build", f"""
You are the Builder of a Kiro Crew. Work only in {app}. Follow the spec in .kiro/specs/{name} and the steering.{chosen_note} Write src/engine.ts (pure, deterministic, seeded RNG, no DOM) and test/engine.test.ts in vitest: every test name ends with the [Rx.y] it proves, every criterion covered, expected values by hand, fast-check properties with an independent oracle. Then write web/index.html, web/style.css and web/main.ts: a canvas game in warm orange, deep purple and a big moon; arrows or A/D on a keyboard, tap left or right half on a phone; index.html loads ./web/main.js. Run throwaway scripts only inside .scratch/ in that folder. Run npx vitest run and npm run build until both pass. Mark tasks done.
""")

    if "scan" in todo:
        for rnd in range(a.rounds + 1):
            crew("The Warden is scanning with WRAITH", working=["warden"], phase="scan", order=order)
            r = npx(app, "wraith", "scan")
            if r.returncode != 0:
                crew(f"The scan failed: {r.stderr.strip()[-160:]}", phase="error", order=order)
                sys.exit(2)
            v, tally = verdicts(app)
            shutil.copyfile(app / ".wraith" / "verdicts.json", LIVE / "verdicts.json")
            (LIVE / "warden.json").write_text(json.dumps({"updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                                          "bots": {"warden": "idle"}, "phase": "done", "project": name,
                                                          "tally": dict(tally), "gatePassed": tally.get("guarded", 0) == len(v["requirements"])}, indent=2))
            haunted = [r for r in v["requirements"] if r["verdict"] != "guarded"]
            if not haunted:
                break
            if rnd == a.rounds:
                crew(f"Still haunted after {a.rounds} rounds: {len(haunted)} requirements", phase="hunt", order=order)
                sys.exit(1)
            surv = sorted({(s["line"], s["original"][:30], s["mutated"][:30]) for r in haunted for s in r["survivors"]})
            crew(f"Round {rnd + 1}: the Bug Hunter is after {len(surv)} surviving bugs", working=["bughunter"], meeting=False, phase="hunt", order=order,
                 lines={"warden": f"{len(haunted)} requirements are haunted: {len(surv)} planted bugs got past the tests.",
                        "bughunter": "On it. One assertion per survivor."})
            kiro(app, f"{3 + rnd}-hunt", f"""
You are the Bug Hunter of a Kiro Crew, round {rnd + 1}. Work only in {app}. WRAITH judged {len(haunted)} requirements Haunted: {len(surv)} planted bugs in src survive every test. Read .wraith/verdicts.json for each survivor's file, line, original and mutated code. Strengthen the tests so each one fails: exact values, boundaries, both sides of every condition. Name tests with the [Rx.y] they prove, expected values by hand. Prefer simplifying src over excusing a mutant; never add a Stryker disable without proving the mutant equivalent. Throwaway scripts only in .scratch/ there. Keep npx vitest run green. Finish with what you changed.
""")

        crew("The Night Watchman is running the gate", working=["watchman"], phase="gate", order=order)
        g = npx(app, "wraith", "gate")
        if g.returncode != 0:
            crew("The gate failed", phase="gate", order=order)
            sys.exit(1)

    if "deliver" in todo:
        crew("Building and delivering the product", working=["butler"], phase="deliver", order=order)
        b = subprocess.run(["npm", "run", "build"], cwd=app, capture_output=True, text=True)
        if b.returncode != 0:
            crew(f"The build failed: {b.stderr.strip()[-160:]}", phase="error", order=order)
            sys.exit(2)
        out = PRODUCTS / name
        if out.exists():
            shutil.rmtree(out)
        shutil.copytree(app / "dist", out)
        v, tally = verdicts(app)
        n = len(v["requirements"])
        crew(f"Delivered: {name}, {n} of {n} requirements guarded", meeting=True, phase="delivered", order=order,
             product={"title": name.replace("-", " ").title(), "url": f"./products/{name}/index.html", "guarded": tally.get("guarded", 0), "total": n},
             lines={"butler": "Delivered to Moonlit Sweets. Press Play by the door to try it.",
                    "warden": f"Every one of the {n} requirements is guarded: no planted bug got past.",
                    "watchman": "Gate passed. That's what done means here.",
                    "bughunter": "Not a single survivor left standing.",
                    "scribe": "The spec and the tests say the same thing, line for line.",
                    "gardener": "Next order, please."})


if __name__ == "__main__":
    main()
