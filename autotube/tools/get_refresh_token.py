#!/usr/bin/env python3
"""One-time helper: sign in to YOUR YouTube channel and print a refresh token.

    python3 tools/get_refresh_token.py CLIENT_ID CLIENT_SECRET

Run it on any computer with a browser (or in a GitHub Codespace and open the forwarded port).
Your OAuth client must be type "Desktop app". The token it prints goes into the GitHub secret
YT_REFRESH_TOKEN. It is shown only on your own screen and never stored anywhere."""
import http.server, sys, threading, urllib.parse, webbrowser
import requests

if len(sys.argv) != 3:
    sys.exit(__doc__)
cid, secret = sys.argv[1], sys.argv[2]
PORT = 8765
redirect = f"http://localhost:{PORT}"
scope = "https://www.googleapis.com/auth/youtube.upload"
url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
    "client_id": cid, "redirect_uri": redirect, "response_type": "code", "scope": scope,
    "access_type": "offline", "prompt": "consent"})
got = {}


class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        got["code"] = (q.get("code") or [""])[0]
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(b"Done. You can close this tab and look at your terminal.")

    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(("localhost", PORT), H)
print("Opening browser. If it does not open, visit:\n", url)
webbrowser.open(url)
while "code" not in got:
    srv.handle_request()
r = requests.post("https://oauth2.googleapis.com/token", data={
    "code": got["code"], "client_id": cid, "client_secret": secret,
    "redirect_uri": redirect, "grant_type": "authorization_code"}, timeout=30)
d = r.json()
if "refresh_token" not in d:
    sys.exit(f"No refresh token returned: {d}")
print("\nYT_REFRESH_TOKEN =", d["refresh_token"])
