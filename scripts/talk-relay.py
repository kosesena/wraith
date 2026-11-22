"""Talk to the Crew from the haunted mansion.

    python3 scripts/talk-relay.py

The mansion's talk box (E next to a bot) posts {bot, text} to serve.py, which writes
mansion/live/talk.json. This relay hands each message to Kiro Crew (`kirocrew chat -m`), in the role of
the bot it was said to, so the conversation is a real Crew session you can open in the dashboard;
the answer is written to mansion/live/talk-reply.json and floats over the bot's head in the mansion.
When the bot decides the message is a change request for the delivered product, it ends its answer
with [CHANGE], and the relay also queues it for the workshop (live/change.json), where the crew turns
it into the next version.
"""
import json
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "mansion" / "live"
KIROCREW = Path("~/.local/bin/kirocrew").expanduser()
ROLES = {
    "butler": "the Butler: you take customers' orders and change requests and hand out the work",
    "scribe": "the Scribe: you turn what customers ask for into Kiro spec requirements",
    "gardener": "the Builder (the Gardener's desk): you write the code and tests, and tend the steering rules",
    "warden": "the Wraith Warden: you run WRAITH and explain which requirements are guarded or haunted",
    "bughunter": "the Bug Hunter: you write the tests that catch the bugs WRAITH plants",
    "watchman": "the Night Watchman: you run the gate; nothing ships until every requirement is guarded",
}


def state():
    try:
        c = json.loads((LIVE / "crew.json").read_text())
        p = c.get("product") or {}
        return f"Workshop now: {c.get('status', 'idle')}." + (f" Delivered: {p.get('title')} v{p.get('version')}, {p.get('guarded')}/{p.get('total')} requirements guarded." if p else "")
    except (OSError, ValueError):
        return "Workshop is idle."


def answer(bot, text):
    role = ROLES.get(bot, "a member of the Kiro Crew")
    prompt = (f"You are {role}, one of six bots in the WRAITH haunted mansion, a workshop where a Kiro Crew builds "
              f"products for customers and proves every requirement with WRAITH. {state()} A customer says to you: "
              f"\"{text[:400]}\". Answer in at most two short sentences, in the customer's language, in character. "
              f"Do not use tools. If they are asking for a change to the delivered product, say you will take it to "
              f"the Butler and end your answer with [CHANGE].")
    r = subprocess.run([str(KIROCREW), "chat", "-m", prompt], capture_output=True, text=True, timeout=180)
    lines = [l for l in r.stdout.splitlines() if l.strip() and "WARNING" not in l]
    return (lines[-1] if lines else "…").strip()


def main():
    talk = LIVE / "talk.json"
    print("[talk-relay] listening for the mansion's talk box", flush=True)
    while True:
        if talk.exists():
            msg = json.loads(talk.read_text())
            talk.unlink(missing_ok=True)
            bot, text = msg.get("bot", "butler"), msg.get("text", "")
            (LIVE / "talk-reply.json").write_text(json.dumps({"bot": bot, "text": text, "reply": "…", "pending": True, "at": time.time()}))
            reply = answer(bot, text)
            change = "[CHANGE]" in reply
            reply = reply.replace("[CHANGE]", "").strip()
            (LIVE / "talk-reply.json").write_text(json.dumps({"bot": bot, "text": text, "reply": reply, "change": change, "at": time.time()}))
            if change:
                (LIVE / "change.json").write_text(json.dumps({"text": text, "from": bot}))
            print(f"[talk-relay] {bot}: {text[:60]!r} -> {reply[:80]!r}{' (change)' if change else ''}", flush=True)
        time.sleep(1)


if __name__ == "__main__":
    main()
