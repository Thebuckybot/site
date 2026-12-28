"""Een lokale server om vm.html te bekijken en te testen (fase 1a, 1a2 en 1b, december 2026).

Dit is GEEN backend. Hij dient de site uit deze map en bootst de routes na die de
VM gebruikt: login en sessie hier, de gegevens van de apps in vm_preview_data.py.
Er gaat niets naar api.buckybot.app: js/config.js krijgt hier het adres van deze
server zelf, en dat past binnen de CSP van de pagina ('self').

  python tests/vm_preview_server.py                 vlag aan, je begint uitgelogd
  python tests/vm_preview_server.py --signed-in     vlag aan, je bent al ingelogd
  python tests/vm_preview_server.py --flag off      zoals de echte site nu: vlag uit
  python tests/vm_preview_server.py --port 9000     een andere poort (standaard 8971)

De nagebootste login vraagt geen wachtwoord: je kiest een van twee verzonnen
accounts. "operator" zit in een organisatie en heeft post, "nova" nog niet. Mail
tussen die twee komt aan, en wat je bewaart blijft staan, tot je de server stopt.
Alleen bereikbaar op 127.0.0.1.
"""
from __future__ import annotations

import argparse
import http.client
import http.server
import json
import pathlib
import re
import sys
import threading
import time
from urllib.parse import parse_qs, quote, urlsplit

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as data                                          # noqa: E402

SITE = pathlib.Path(__file__).resolve().parent.parent
KOEK = "vm_preview_session"
#: Hetzelfde patroon als backend/services/sessions.py (safe_return_path): een los
#: .html-bestand, eventueel onder v2/. Alles anders valt terug op dashboard.html.
_TERUG = re.compile(r"^(v2/)?[A-Za-z0-9_-]+\.html(\?[A-Za-z0-9_=&%.-]*)?(#[A-Za-z0-9_-]*)?$")


class Stand:
    """Wat de nagebootste routes antwoorden. De tests zetten hier waarden in.

    `vast`     pad -> (status, tekst): dit antwoord in plaats van het gewone.
    `traag`    pad -> seconden wachten voor het antwoord begint, of een functie die zolang wacht als nodig is.
    `half`     paden waarvan de koppen meteen komen en de tekst nooit: een verbinding die halverwege blijft hangen.
    `kies`     /login laat je een account kiezen in plaats van meteen "operator" te zijn.
    `echt`     adres van een echte backend (tests/vm_echte_backend.py): alles behalve de vlag en config.js gaat daarheen.
    """

    def __init__(self, vlag=True, altijd_ingelogd=False, kies=False):
        self.features = (200, json.dumps({"features": {"vm_pagina": vlag}, "site": {"version": "v2"}}))
        self.altijd_ingelogd = altijd_ingelogd
        self.me = None            # (status, tekst) om /api/me te overschrijven
        self.logout = 200
        self.gebruiker = dict(data.OPERATOR)
        self.kies = kies
        self.vast: dict[str, tuple[int, str]] = {}
        self.traag: dict = {}
        self.half: set[str] = set()
        self.echt: str | None = None
        self.klaar = threading.Event()
        self.wereld = data.Wereld()
        self.log: list[tuple[str, str]] = []

    def paden(self):
        return [p for _, p in self.log]


class Afhandelaar(http.server.SimpleHTTPRequestHandler):
    stand: Stand
    #: Verbindingen blijven open: een pagina van vijftig losse bestanden laadt dan drie keer zo snel.
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _stuur(self, status, tekst, soort="application/json", koppen=()):
        pad = urlsplit(self.path).path
        if wacht := self.stand.traag.get(pad):
            wacht() if callable(wacht) else time.sleep(wacht)
        lading = tekst.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", f"{soort}; charset=utf-8")
        self.send_header("Content-Length", str(len(lading)))
        for naam, waarde in koppen:
            self.send_header(naam, waarde)
        self.end_headers()
        if pad in self.stand.half:
            self.wfile.write(lading[:5])
            self.wfile.flush()
            self.stand.klaar.wait(60)
            self.close_connection = True
            return
        self.wfile.write(lading)

    def _wie(self):
        """De ingelogde gebruiker, of None. De koek draagt de naam van het gekozen account."""
        koek = re.search(rf"{KOEK}=(\w+)", self.headers.get("Cookie") or "")
        if self.stand.altijd_ingelogd or (koek and koek[1] == "1"):
            return self.stand.gebruiker
        return data.ACCOUNTS.get(koek[1]) if koek else None

    def _door(self, lading=b""):
        """Naar de echte backend en terug, zoals de site dat doet: een POST komt daar binnen met de herkomst https://buckybot.app."""
        hier = f"http://{self.headers.get('Host')}"
        koppen = {k: self.headers[k] for k in ("Cookie", "Content-Type", "Accept", "User-Agent") if self.headers.get(k)}
        if self.headers.get("Origin"):
            koppen["Origin"] = "https://buckybot.app" if self.headers["Origin"] == hier else self.headers["Origin"]
        verbinding = http.client.HTTPConnection(urlsplit(self.stand.echt).netloc, timeout=30)
        try:
            verbinding.request(self.command, self.path, body=lading or None, headers=koppen)
            r = verbinding.getresponse()
            self._stuur(r.status, r.read().decode("utf-8"), (r.getheader("Content-Type") or "application/json").split(";")[0],
                        [(k, v) for k, v in r.getheaders() if k.lower() in ("set-cookie", "retry-after")])
        finally:
            verbinding.close()

    def _naar_echt(self, deel):
        return self.stand.echt and (deel.path == "/logout" or deel.path.startswith("/api/")) and deel.path != "/api/site/features" and deel.path not in self.stand.vast

    def _api(self, methode, deel, lichaam=None):
        """De routes van de apps. Geeft False als het pad er geen is."""
        if deel.path in self.stand.vast:
            self._stuur(*self.stand.vast[deel.path])
            return True
        if not deel.path.startswith("/api/"):
            return False
        vraag = {k: v[0] for k, v in parse_qs(deel.query).items()}
        uit = self.stand.wereld.antwoord(methode, deel.path, vraag, lichaam or {}, self._wie())
        self._stuur(*((uit[0], json.dumps(uit[1])) if uit else (404, json.dumps({"error": "not in this preview"}))))
        return True

    def do_GET(self):
        deel = urlsplit(self.path)
        self.stand.log.append(("GET", deel.path))
        if deel.path == "/js/config.js":
            # De oude VM in de arcade kijkt naar BUCKY_API_BASE; zo praat ook die met deze server en niet met de echte.
            return self._stuur(200, "const API_URL = window.location.origin;\nwindow.BUCKY_API_BASE = API_URL;\n"
                                    'const SUPPORT_SERVER_URL = "https://discord.gg/sjESUgXguQ";\n'
                                    "export { API_URL, SUPPORT_SERVER_URL };\n", "text/javascript")
        if deel.path == "/api/site/features":
            return self._stuur(*self.stand.features)
        if self._naar_echt(deel):
            return self._door()
        if deel.path == "/api/me":
            if self.stand.me:
                return self._stuur(*self.stand.me)
            if not self._wie():
                return self._stuur(401, json.dumps({"error": "Unauthorized", "code": "not_signed_in"}))
            return self._stuur(200, json.dumps({"logged_in": True, "user": self._wie(), "guilds": []}))
        if deel.path == "/login":
            vraag = parse_qs(deel.query)
            doel = (vraag.get("redirect") or [""])[0]
            doel = doel if _TERUG.match(doel) else "dashboard.html"
            als = (vraag.get("als") or [""])[0]
            if self.stand.kies and als not in data.ACCOUNTS:
                knoppen = "".join(f'<p><a href="/login?als={n}&amp;redirect={quote(doel)}">Sign in as {n}</a></p>' for n in data.ACCOUNTS)
                return self._stuur(200, "<!doctype html><html lang=en><meta name=viewport content='width=device-width'><title>Preview sign-in</title>"
                                        "<body style='font:18px/1.6 system-ui;max-width:32rem;margin:12vh auto;padding:0 20px'><h1>Pick an account</h1>"
                                        f"<p>This is the local preview. Both accounts are made up.</p>{knoppen}", "text/html")
            return self._stuur(302, "", koppen=[("Location", f"/{doel}"),
                                                ("Set-Cookie", f"{KOEK}={als or 1}; Path=/; HttpOnly; SameSite=Lax")])
        return self._api("GET", deel) or super().do_GET()

    def do_POST(self):
        deel = urlsplit(self.path)
        self.stand.log.append((self.command, deel.path))
        lengte = int(self.headers.get("Content-Length") or 0)
        if self._naar_echt(deel):
            return self._door(self.rfile.read(lengte))
        try:
            lichaam = json.loads(self.rfile.read(lengte)) if lengte else {}
        except ValueError:
            lichaam = {}
        if deel.path not in ("/logout", "/api/v1/auth/logout-all"):
            return self._api(self.command, deel, lichaam) or self._stuur(404, json.dumps({"error": "not in this preview"}))
        if self.stand.logout != 200:
            return self._stuur(self.stand.logout, json.dumps({"error": "preview"}))
        self.stand.altijd_ingelogd = False
        overal = deel.path != "/logout"
        self._stuur(200, json.dumps({"ok": True, "data": {"revoked": 2}} if overal else {"success": True, "message": "Logged out successfully"}),
                    koppen=[("Set-Cookie", f"{KOEK}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")])


    do_PUT = do_PATCH = do_DELETE = do_POST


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
    srv, _, adres = maak(a.port, vlag=a.flag == "on", altijd_ingelogd=a.signed_in, kies=True)
    print(f"Open {adres}/vm.html   (Ctrl+C stops the server)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
