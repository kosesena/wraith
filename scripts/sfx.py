"""Make the garden's ambient sound effects with ElevenLabs.

    python3 scripts/sfx.py [--force]

One mp3 per effect, written to mansion/assets/sfx/<name>.mp3. The API key is read from .env.local
(ELEVENLABS_API_KEY) and never printed. Existing files are kept unless --force.
"""
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "mansion" / "assets" / "sfx"

EFFECTS = {   # name: (prompt, seconds, loop)
    "wind": ("Cold night wind howling softly around an old wooden haunted house, low and hollow, "
             "no music, no voices", 22, True),
    "whispers": ("Faint distant ghostly whispers in the dark, several voices murmuring, unintelligible, "
                 "eerie, with reverb, no music", 9, False),
    "breath": ("A slow raspy ghostly breath very close to the ear, one long exhale, creepy, no music", 3, False),
    "shriek": ("A ghost lunging out of a window with a short hissing shriek and rattling glass, "
               "horror sting, no music", 2.5, False),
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
    for name, (text, secs, loop) in EFFECTS.items():
        out = OUT / f"{name}.mp3"
        if out.exists() and not force:
            continue
        body = {"text": text, "duration_seconds": secs, "prompt_influence": 0.5, "loop": loop}
        req = urllib.request.Request(
            "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128",
            data=json.dumps(body).encode(),
            headers={"xi-api-key": k, "Content-Type": "application/json", "Accept": "audio/mpeg"})
        out.write_bytes(urllib.request.urlopen(req, timeout=120).read())
        print(f"{name}: {out.stat().st_size // 1024} KB", flush=True)


if __name__ == "__main__":
    main()
