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
    ap.add_argument("--from", dest="start", default="order", choices=["order", "spec", "options", "build", "scan", "deliver", "change"])
    ap.add_argument("--choose", help="pick an option yourself instead of waiting for the customer in the mansion")
    ap.add_argument("--change", help="a change request to make after delivery (as if the customer sent it)")
    ap.add_argument("--listen", action="store_true", help="after delivery, keep taking change requests from the mansion")
    a = ap.parse_args()
    app = (ROOT / a.app).resolve() if not Path(a.app).is_absolute() else Path(a.app)
    name = app.name
    first_line = next((l.strip("> ").strip() for l in (app / "REQUEST.md").read_text().splitlines() if l.startswith("> ") and len(l) > 10), "")
    order = {"app": name, "from": first_line[:120]}
    steps = ["order", "spec", "options", "build", "scan", "deliver"]
    spec_dir = app / ".kiro" / "specs" / name
    chosen_note = ""
    todo = [] if a.start == "change" else steps[steps.index(a.start):]   # --from change: straight to the change loop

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

    version = len(read_versions(name)) + 1
    if "scan" in todo:
        stats = prove(app, name, order, a.rounds, version)
        learn(app, name, order, stats)
    if "deliver" in todo:
        deliver(app, name, order, version, None)

    # after delivery the crew keeps the shop open: a change request from the mansion (or --change)
    # goes to the Scribe as new requirements, the Builder makes it, WRAITH proves it, and the next
    # version is delivered beside the last
    changes = [a.change] if a.change else []
    while a.listen or changes:
        text = changes.pop(0) if changes else wait_for_change(name, order)
        version = len(read_versions(name)) + 1
        crew(f"Change request for v{version}: {text[:70]}", working=["butler"], meeting=True, phase="change", order=order,
             lines={"butler": f"The customer asks: \"{text[:90]}\". Scribe, put it in the spec.",
                    "scribe": "New requirements, numbered after the old ones; nothing already proven changes.",
                    "warden": "And every old requirement must stay guarded too."})
        time.sleep(12)
        crew(f"The Scribe is adding the change to the spec (v{version})", working=["scribe"], phase="spec", order=order)
        kiro(app, f"c{version}-spec", f"""
You are the Scribe of a Kiro Crew. Work only in {app}. The customer asks for a change: "{text[:300]}". Add it to .kiro/specs/{name}/requirements.md as new requirements (or new criteria at the end of an existing requirement) in EARS form, numbered after the existing ones; never renumber or weaken an existing criterion unless the change contradicts it, and then say so. Update design.md and add tasks to tasks.md listing the new IDs. Do not write code. Finish with the new IDs.
""")
        crew(f"The Builder is making the change (v{version})", working=["gardener"], phase="build", order=order)
        kiro(app, f"c{version}-build", f"""
You are the Builder of a Kiro Crew. Work only in {app}. Implement the open tasks in .kiro/specs/{name}/tasks.md (a change the customer asked for), following the steering. Keep the engine pure and deterministic; add tests in test/ whose names end with the [Rx.y] they prove, expected values by hand. Do not weaken any existing test. Throwaway scripts only in .scratch/ there. Run npx vitest run and npm run build until both pass. Mark the tasks done.
""")
        stats = prove(app, name, order, a.rounds, version)
        learn(app, name, order, stats)
        deliver(app, name, order, version, text)


def publish_scans(app, name):
    """Copy every scan of every version next to the product, with the story the mansion's replay tells:
    who did what at each step, which promise was broken and by which hidden bug, what the customer
    changed, and what the crew learned. Promises are told with the spec's own user stories."""
    import re
    out = PRODUCTS / name / "scans"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    spec = (app / ".kiro" / "specs" / name / "requirements.md").read_text()
    promises = {}
    for m in re.finditer(r"^### Requirement (\d+): (.+?)\n(.*?)(?=^### Requirement|\Z)", spec, re.S | re.M):
        story = re.search(r"\*\*User story:\*\*\s*(.+)", m.group(3))
        promises[m.group(1)] = {"name": m.group(2).strip(), "story": story.group(1).strip() if story else ""}
    changes = {v["version"]: v.get("change") for v in read_versions(name)}
    lessons, cur = {}, None
    if LESSONS.exists():
        for line in LESSONS.read_text().splitlines():
            h = re.match(rf"## {re.escape(name)} v(\d+)", line)
            if h:
                cur = int(h.group(1)); lessons[cur] = []
            elif cur and line.startswith("- "):
                lessons[cur].append(line[2:].strip())
    files = sorted((app / ".kiro" / "history").glob("v*-scan*.json"),
                   key=lambda f: tuple(int(x) for x in f.stem[1:].split("-scan")))
    by_version = Counter(f.stem.split("-")[0] for f in files)
    steps = []
    for f in files:
        ver, k = (int(x) for x in f.stem[1:].split("-scan"))
        v = json.loads(f.read_text())
        t = Counter(r["verdict"] for r in v["requirements"])
        last = k == by_version[f"v{ver}"]
        bugs = {(sv["file"], sv["line"], sv["original"][:30], sv["mutated"][:30]) for r in v["requirements"] for sv in r["survivors"]}
        haunted = [r for r in v["requirements"] if r["verdict"] == "haunted"]
        rooms = sorted({str(r["id"]).split(".")[0] for r in haunted}, key=int)
        example = None
        if haunted:
            r = max(haunted, key=lambda r: len(r["survivors"]))
            sv = r["survivors"][0]
            major = str(r["id"]).split(".")[0]
            example = {"room": major, "criterion": r["id"], "text": r["title"], **promises.get(major, {}),
                       "file": sv["file"], "line": sv["line"], "original": sv["original"][:80], "mutated": sv["mutated"][:80]}
        shutil.copyfile(f, out / f.name)
        steps.append({"file": f"./scans/{f.name}", "version": ver, "scan": k, "last": last,
                      "guarded": t.get("guarded", 0), "haunted": t.get("haunted", 0), "untested": t.get("untested", 0),
                      "total": len(v["requirements"]), "bugs": len(bugs), "hauntedRooms": len(rooms), "rooms": rooms,
                      "example": example, "change": changes.get(ver) if k == 1 else None,
                      "lessonsBefore": len([l for vv, ls in lessons.items() if vv < ver for l in ls]),
                      "lessonsAfter": lessons.get(ver, []) if last else []})
    (PRODUCTS / name / "scans.json").write_text(json.dumps({"app": name, "promises": promises, "steps": steps}, indent=2) + "\n")

def read_versions(name):
    f = PRODUCTS / name / "versions.json"
    return json.loads(f.read_text()) if f.exists() else []


def wait_for_change(name, order):
    """Wait for the customer to send a change request from the mansion (serve.py writes it)."""
    f = LIVE / "change.json"      # a request sent before the crew started listening is kept, not dropped
    while not f.exists():
        time.sleep(2)
    req = json.loads(f.read_text())
    f.unlink(missing_ok=True)
    return str(req.get("text", "")).strip()[:300] or "small polish"


def prove(app, name, order, rounds, version):
    """Scan, hunt survivors up to `rounds` times, then gate. Keeps every scan in .kiro/history/."""
    hist = app / ".kiro" / "history"
    hist.mkdir(parents=True, exist_ok=True)
    first = None
    hunted = 0
    for rnd in range(rounds + 1):
        crew(f"The Warden is scanning with WRAITH (v{version})", working=["warden"], phase="scan", order=order)
        r = npx(app, "wraith", "scan")
        if r.returncode != 0:
            crew(f"The scan failed: {r.stderr.strip()[-160:]}", phase="error", order=order)
            sys.exit(2)
        v, tally = verdicts(app)
        shutil.copyfile(app / ".wraith" / "verdicts.json", hist / f"v{version}-scan{rnd + 1}.json")
        shutil.copyfile(app / ".wraith" / "verdicts.json", LIVE / "verdicts.json")
        (LIVE / "warden.json").write_text(json.dumps({"updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                                      "bots": {"warden": "idle"}, "phase": "done", "project": name,
                                                      "tally": dict(tally), "gatePassed": tally.get("guarded", 0) == len(v["requirements"])}, indent=2))
        haunted = [r for r in v["requirements"] if r["verdict"] != "guarded"]
        surv = sorted({(s["file"], s["line"], s["original"][:30], s["mutated"][:30]) for r in haunted for s in r["survivors"]})
        if first is None:
            first = {"requirements": len(v["requirements"]), "haunted": len(haunted), "survivors": len(surv)}
        if not haunted:
            break
        if rnd == rounds:
            crew(f"Still haunted after {rounds} rounds: {len(haunted)} requirements", phase="hunt", order=order)
            sys.exit(1)
        hunted += 1
        untested = [r["id"] for r in haunted if r["verdict"] == "untested"]
        what = f"{len(surv)} surviving bugs" + (f" and {len(untested)} untested requirements" if untested else "")
        crew(f"Round {rnd + 1}: the Bug Hunter is after {what}", working=["bughunter"], phase="hunt", order=order,
             lines={"warden": f"{len(haunted) - len(untested)} requirements are haunted ({len(surv)} planted bugs got past the tests)" + (f", {len(untested)} have no test at all." if untested else "."),
                    "bughunter": "On it. One assertion per survivor, and a test for every untested requirement."})
        kiro(app, f"v{version}-hunt{rnd + 1}", f"""
You are the Bug Hunter of a Kiro Crew, round {rnd + 1}. Work only in {app}. WRAITH reports {len(surv)} planted bugs surviving every test{f" and untested requirements {', '.join(untested[:12])}" if untested else ""}. Read .wraith/verdicts.json for each survivor's file, line, original and mutated code; write tests for untested ones. Strengthen the tests so each one fails: exact values, boundaries, both sides of every condition. Name tests with the [Rx.y] they prove, expected values by hand. Prefer simplifying src over excusing a mutant; never add a Stryker disable without proving the mutant equivalent. Throwaway scripts only in .scratch/ there. Keep npx vitest run green. Finish with what you changed.
""")
    crew("The Night Watchman is running the gate", working=["watchman"], phase="gate", order=order)
    g = npx(app, "wraith", "gate")
    if g.returncode != 0:
        crew("The gate failed", phase="gate", order=order)
        sys.exit(1)
    return {"version": version, "first": first, "rounds": hunted}


LESSONS = ROOT / "skeleton" / ".kiro" / "steering" / "lessons-learned.md"
LEDGER = ROOT / "workshop-ledger.json"


def learn(app, name, order, stats):
    """The Gardener turns what the Bug Hunter had to fix into steering every later order starts with,
    and the ledger records how many bugs slipped past the first tests of each order."""
    ledger = json.loads(LEDGER.read_text()) if LEDGER.exists() else []
    ledger.append({"app": name, "version": stats["version"], "at": time.strftime("%Y-%m-%d %H:%M"),
                   "lessonsAtStart": LESSONS.read_text().count("\n- ") if LESSONS.exists() else 0, **stats["first"],
                   "huntRounds": stats["rounds"]})
    LEDGER.write_text(json.dumps(ledger, indent=2) + "\n")
    if not stats["rounds"]:
        return
    crew("The Gardener is turning this order's survivors into steering", working=["gardener"], phase="learn", order=order,
         lines={"gardener": "Every survivor the Bug Hunter had to kill becomes a rule, so the next order starts with it."})
    kiro(app, f"v{stats['version']}-lessons", f"""
You are the Gardener of a Kiro Crew: you tend the steering. Work only in {app} and {LESSONS}. In .kiro/history/ the first scan of version {stats['version']} lists the planted bugs that slipped past the first tests; the later scans show which the Bug Hunter killed, and test/ shows how. Write at most three general rules that would have caught them from the start (about how to write tests, not about this product), and append them to {LESSONS} under a heading naming {name} v{stats['version']}, as "- " bullets; skip any rule already there. Copy the file into this app's .kiro/steering/. Do not edit src or test.
""")
    if LESSONS.exists():
        shutil.copyfile(LESSONS, app / ".kiro" / "steering" / "lessons-learned.md")


def deliver(app, name, order, version, change):
    crew(f"Building and delivering v{version}", working=["butler"], phase="deliver", order=order)
    b = subprocess.run(["npm", "run", "build"], cwd=app, capture_output=True, text=True)
    if b.returncode != 0:
        crew(f"The build failed: {b.stderr.strip()[-160:]}", phase="error", order=order)
        sys.exit(2)
    # the proof goes with the product
    npx(app, "wraith", "proof", "--out", "dist/proof.html")
    versions = read_versions(name)
    out = PRODUCTS / name
    keep = {d.name: d for d in out.glob("v*") if d.is_dir() and d.name[1:].isdigit()} if out.exists() else {}   # v1/, v2/... not versions.json
    stash = ROOT / ".workshop-logs" / f"{name}-versions"
    if stash.exists():
        shutil.rmtree(stash)
    stash.mkdir(parents=True)
    for k, d in keep.items():
        shutil.copytree(d, stash / k)
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(app / "dist", out)
    for k in keep:
        shutil.copytree(stash / k, out / k)
    shutil.copytree(app / "dist", out / f"v{version}")
    v, tally = verdicts(app)
    n = len(v["requirements"])
    versions.append({"version": version, "at": time.strftime("%Y-%m-%d %H:%M"), "change": change, "guarded": tally.get("guarded", 0),
                     "total": n, "url": f"./products/{name}/v{version}/index.html", "proof": f"./products/{name}/v{version}/proof.html"})
    (out / "versions.json").write_text(json.dumps(versions, indent=2) + "\n")
    publish_scans(app, name)
    crew(f"Delivered v{version}: {n} of {n} requirements guarded", meeting=True, phase="delivered", order=order,
         product={"title": name.replace("-", " ").title(), "version": version, "url": f"./products/{name}/index.html",
                  "proof": f"./products/{name}/proof.html", "guarded": tally.get("guarded", 0), "total": n, "versions": versions},
         lines={"butler": f"v{version} delivered to Moonlit Sweets, with its proof. Press Play to try it; tell me what to change.",
                "warden": f"Every one of the {n} requirements is guarded: no planted bug got past.",
                "watchman": "Gate passed. That's what done means here.",
                "bughunter": "Not a single survivor left standing.",
                "scribe": "The spec and the tests say the same thing, line for line.",
                "gardener": "And the lessons from this one are in the steering for the next."})


if __name__ == "__main__":
    main()
