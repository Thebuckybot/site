"""Een lokale server om vm.html te bekijken en te testen (fase 1a, 22-12-2026).

Dit is GEEN backend. Hij dient de site uit deze map en bootst precies vier routes
na die de pagina gebruikt: /api/site/features, /api/me, /login en /logout. Er gaat
niets naar api.buckybot.app: js/config.js krijgt hier het adres van deze server
zelf, en dat past binnen de CSP van de pagina ('self').

  python tests/vm_preview_server.py                 vlag aan, je begint uitgelogd
  python tests/vm_preview_server.py --signed-in     vlag aan, je bent al ingelogd
  python tests/vm_preview_server.py --flag off      zoals de echte site nu: vlag uit
  python tests/vm_preview_server.py --port 9000     een andere poort (standaard 8971)

De nagebootste login vraagt niets: wie op "Sign in with Discord" klikt, komt meteen
terug als de verzonnen gebruiker "operator". Alleen bereikbaar op 127.0.0.1.
"""
from __future__ import annotations

import argparse
import http.server
import json
import pathlib
import re
import threading
from urllib.parse import parse_qs, urlsplit

SITE = pathlib.Path(__file__).resolve().parent.parent
KOEK = "vm_preview_session"
#: Hetzelfde patroon als backend/services/sessions.py (safe_return_path): een los
#: .html-bestand, eventueel onder v2/. Alles anders valt terug op dashboard.html.
_TERUG = re.compile(r"^(v2/)?[A-Za-z0-9_-]+\.html(\?[A-Za-z0-9_=&%.-]*)?(#[A-Za-z0-9_-]*)?$")


class Stand:
    """Wat de nagebootste routes antwoorden. De tests zetten hier waarden in."""

    def __init__(self, vlag=True, altijd_ingelogd=False):
        self.features = (200, json.dumps({"features": {"vm_pagina": vlag}, "site": {"version": "v2"}}))
        self.altijd_ingelogd = altijd_ingelogd
        self.me = None            # (status, tekst) om /api/me te overschrijven
        self.logout = 200
        self.gebruiker = {"id": "100000000000000001", "username": "operator", "discriminator": "0", "avatar": None}
        self.log: list[tuple[str, str]] = []

    def paden(self):
        return [p for _, p in self.log]


class Afhandelaar(http.server.SimpleHTTPRequestHandler):
    stand: Stand

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _stuur(self, status, tekst, soort="application/json", koppen=()):
        data = tekst.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", f"{soort}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        for naam, waarde in koppen:
            self.send_header(naam, waarde)
        self.end_headers()
        self.wfile.write(data)

    def _ingelogd(self):
        return self.stand.altijd_ingelogd or f"{KOEK}=1" in (self.headers.get("Cookie") or "")

    def do_GET(self):
        deel = urlsplit(self.path)
        self.stand.log.append(("GET", deel.path))
        if deel.path == "/js/config.js":
            return self._stuur(200, "const API_URL = window.location.origin;\n"
                                    'const SUPPORT_SERVER_URL = "https://discord.gg/sjESUgXguQ";\n'
                                    "export { API_URL, SUPPORT_SERVER_URL };\n", "text/javascript")
        if deel.path == "/api/site/features":
            return self._stuur(*self.stand.features)
        if deel.path == "/api/me":
            if self.stand.me:
                return self._stuur(*self.stand.me)
            if not self._ingelogd():
                return self._stuur(401, json.dumps({"logged_in": False}))
            return self._stuur(200, json.dumps({"logged_in": True, "user": self.stand.gebruiker, "guilds": []}))
        if deel.path == "/login":
            doel = (parse_qs(deel.query).get("redirect") or [""])[0]
            doel = doel if _TERUG.match(doel) else "dashboard.html"
            return self._stuur(302, "", koppen=[("Location", f"/{doel}"),
                                                ("Set-Cookie", f"{KOEK}=1; Path=/; HttpOnly; SameSite=Lax")])
        return super().do_GET()

    def do_POST(self):
        deel = urlsplit(self.path)
        self.stand.log.append(("POST", deel.path))
        lengte = int(self.headers.get("Content-Length") or 0)
        if lengte:
            self.rfile.read(min(lengte, 65536))
        if deel.path != "/logout":
            return self._stuur(404, json.dumps({"error": "not in this preview"}))
        if self.stand.logout != 200:
            return self._stuur(self.stand.logout, json.dumps({"error": "preview"}))
        self.stand.altijd_ingelogd = False
        self._stuur(200, json.dumps({"ok": True}),
                    koppen=[("Set-Cookie", f"{KOEK}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")])


class _Server(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass    # een browser die een verbinding halverwege loslaat


def maak(poort=0, **stand):
    """Een server op 127.0.0.1; geeft (server, stand, adres). Nog niet gestart."""
    s = Stand(**stand)
    klasse = type("A", (Afhandelaar,), {"stand": s})
    srv = _Server(("127.0.0.1", poort), lambda *a, **k: klasse(*a, directory=str(SITE), **k))
    return srv, s, f"http://127.0.0.1:{srv.server_address[1]}"


def start(**stand):
    srv, s, adres = maak(**stand)
    threading.Thread(target=srv.serve_forever, args=(0.05,), daemon=True).start()
    return srv, s, adres


def main():
    p = argparse.ArgumentParser(description="Local preview of vm.html with a made-up login. Nothing is real.")
    p.add_argument("--port", type=int, default=8971)
    p.add_argument("--flag", choices=("on", "off"), default="on")
    p.add_argument("--signed-in", action="store_true")
    a = p.parse_args()
    srv, _, adres = maak(a.port, vlag=a.flag == "on", altijd_ingelogd=a.signed_in)
    print(f"Open {adres}/vm.html   (Ctrl+C stops the server)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
