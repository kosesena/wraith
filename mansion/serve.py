"""Local preview server for the mansion panel that never lets the browser cache files.

One write route: POST /live/choice takes the customer's pick from the workshop's option cards
({"option": "B", "note": "..."}) and stores it as live/choice.json, where scripts/workshop.py is
waiting for it. It listens on 127.0.0.1 only and accepts a small JSON body and nothing else.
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
        if self.path != "/live/choice":
            self.send_error(404)
            return
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 4096:
            self.send_error(413)
            return
        try:
            body = json.loads(self.rfile.read(n))
            option = str(body["option"])[:8]
            note = str(body.get("note", ""))[:600]
        except (ValueError, KeyError, TypeError):
            self.send_error(400)
            return
        live = os.path.join(HERE, "live")
        os.makedirs(live, exist_ok=True)
        tmp = os.path.join(live, ".choice.json.tmp")
        with open(tmp, "w") as f:
            json.dump({"option": option, "note": note, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}, f)
        os.replace(tmp, os.path.join(live, "choice.json"))
        self.send_response(204)
        self.end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 4410
handler = functools.partial(NoCache, directory=HERE)
http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
