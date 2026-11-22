"""Local preview server for the mansion panel that never lets the browser cache files.

Two write routes. POST /live/choice takes the customer's pick from the workshop's option cards
({"option": "B", "note": "..."}) and stores it as live/choice.json, where scripts/workshop.py is
waiting for it; POST /live/change takes a change request
({"text": "..."}) for a delivered product as live/change.json; POST /live/talk takes {"bot", "text"}
from the talk box as live/talk.json for scripts/talk-relay.py. It listens on 127.0.0.1 only and accepts a small JSON body and nothing else.
"""
import functools
import http.server
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path not in ("/live/choice", "/live/change", "/live/talk"):
            self.send_error(404)
            return
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 4096:
            self.send_error(413)
            return
        try:
            body = json.loads(self.rfile.read(n))
            if self.path == "/live/choice":
                doc, name = {"option": str(body["option"])[:8], "note": str(body.get("note", ""))[:600]}, "choice.json"
            elif self.path == "/live/talk":
                text = str(body["text"]).strip()[:600]
                if not text:
                    raise ValueError("empty")
                doc, name = {"bot": str(body.get("bot", "butler"))[:16], "text": text}, "talk.json"
            else:
                text = str(body["text"]).strip()[:600]
                if not text:
                    raise ValueError("empty")
                doc, name = {"text": text}, "change.json"
        except (ValueError, KeyError, TypeError):
            self.send_error(400)
            return
        doc["at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        live = os.path.join(HERE, "live")
        os.makedirs(live, exist_ok=True)
        tmp = os.path.join(live, f".{name}.tmp")
        with open(tmp, "w") as f:
            json.dump(doc, f)
        os.replace(tmp, os.path.join(live, name))
        self.send_response(204)
        self.end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 4410
handler = functools.partial(NoCache, directory=HERE)
http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
