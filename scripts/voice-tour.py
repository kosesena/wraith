"""Voice the mansion's guided tour with ElevenLabs.

    python3 scripts/voice-tour.py [--force]

Kiro narrates; each crew member speaks its own introduction. One mp3 per tour step, written to
mansion/assets/voice/tour/<step id>.mp3 (the ids match the steps in mansion/main.js). The API key is
read from .env.local (ELEVENLABS_API_KEY) and never printed. Existing files are kept unless --force.
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "mansion" / "assets" / "voice" / "tour"

VOICES = {   # ElevenLabs premade voices
    "kiro": "cgSgspJ2msm6clMCkdW9",       # Jessica: playful, bright, warm
    "butler": "onwK4e9ZLuTAKqWW03F9",     # Daniel: formal British
    "scribe": "Xb7hH8MSUJpSbSDYk0k2",     # Alice: clear British
    "gardener": "pqHfZKP75CvOlQylNhV4",   # Bill: wise, older
    "warden": "N2lVS1w4EtoT3dr4eOWO",     # Callum: husky, mysterious
    "bughunter": "SOYHLrjzK2X1ezoPC6cr",  # Harry: fierce
    "watchman": "nPczCjzI2devNBz1zQrb",   # Brian: deep, resonant
}

SCRIPT = {
    "welcome": ("kiro", "Hi, welcome to our mansion! I'm Kiro, the little ghost with the lantern. My crew and I build apps for customers, and we write tests that say everything works. This house is how we check that it really does."),
    "window-kept": ("kiro", "Every window is one promise our app makes, like: the ghost moves when you press the arrow. Warm light means the promise is kept. We broke the app here on purpose, and a test caught it."),
    "window-haunted": ("kiro", "Green means haunted. We broke the app here too, and every test still said all good. A real bug could hide here, so our tests have to get better."),
    "window-dark": ("kiro", "Dark means nobody checks this promise. No test looks at it at all."),
    "count": ("kiro", "Up here I keep count: how many promises are kept, how many are haunted, and how many nobody checks. We are done only when every window is warm."),
    "crew-inside": ("kiro", "Come in. I'll show you how we work, through one real order."),
    "quiet-night": ("kiro", "When there's no work, my crew sleeps. Each of them has a room, and an armchair to nap in."),
    "order": ("kiro", "Then an order comes in. Moonlit Sweets, a sweet shop, wants a Halloween game for its website. The Butler wakes up first: he takes our orders."),
    "meeting": ("kiro", "We all meet round this table. The Butler reads the order, and everyone knows their part before work starts. Look around: the board shows every promise, and there is always coffee."),
    "plate-scribe": ("kiro", "After the meeting, everyone goes back to work. Let me introduce my crew, one by one. First, the Scribe."),
    "meet-scribe": ("scribe", "I am the Scribe. I turn the customer's words into promises the app must keep. For Moonlit Sweets I wrote sixty-two of them, like: the ghost moves when you press the arrow, and a sweet gives ten points. Each promise is one window of this house."),
    "plate-gardener": ("kiro", "Next door lives our Gardener."),
    "meet-gardener": ("gardener", "I am the Gardener. I build the app and write its tests, and every test names the promise it checks. When an order is done, I write down what we learned, so the next app comes out better."),
    "plate-warden": ("kiro", "The heart of our house: the Wraith Warden."),
    "meet-warden": ("warden", "I am the Wraith Warden. Green tests are not proof, so I break the app on purpose, in small ways, and watch whether the tests notice. In this game they missed forty-nine of my bugs. Those windows turned green."),
    "plate-bughunter": ("kiro", "Then our Bug Hunter."),
    "meet-bughunter": ("bughunter", "I am the Bug Hunter. The Warden gives me the list of hidden bugs, and I write sharper tests until each one is caught. Three rounds, and not one of the forty-nine was left."),
    "plate-watchman": ("kiro", "And last, our Night Watchman. He is rarely in his room: he walks the corridor."),
    "meet-watchman": ("watchman", "I am the Night Watchman. I guard the gate: nothing leaves this house until every window is warm. When it is, I open the gate, and the customer gets the app with a page that proves every promise."),
    "delivered": ("kiro", "Every window is warm, so the Night Watchman opens the gate. Moonlit Sweets gets the game, with a page that proves every promise. We meet once more, then go back to sleep until the next order."),
    "your-turn": ("kiro", "Now it's your turn. Walk around, click any window to read its promise, or come inside and press E next to any of us to talk. The Tour button brings me back."),
}


def key():
    for line in (ROOT / ".env.local").read_text().splitlines():
        if line.startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip()
    sys.exit("ELEVENLABS_API_KEY missing in .env.local")


def main():
    force = "--force" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    k = key()
    for sid, (who, text) in SCRIPT.items():
        out = OUT / f"{sid}.mp3"
        if out.exists() and not force:
            continue
        body = {"text": text, "model_id": "eleven_multilingual_v2",
                "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.35}}
        req = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{VOICES[who]}?output_format=mp3_44100_128",
            data=json.dumps(body).encode(),
            headers={"xi-api-key": k, "Content-Type": "application/json", "Accept": "audio/mpeg"})
        out.write_bytes(urllib.request.urlopen(req, timeout=90).read())
        print(f"{sid}: {who}, {out.stat().st_size // 1024} KB", flush=True)


if __name__ == "__main__":
    main()
