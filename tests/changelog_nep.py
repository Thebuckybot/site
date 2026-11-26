"""Een nagebootste changelog-API voor de tests en de previews, met VERZONNEN voorbeeldberichten.

Zij volgt de regels van backend/services/site_changelog.py (platformrepo): `limit` telt releases,
`kind` en `tag` filteren de berichten, `before` begint na een bericht, `next` is het laatste bericht
van de laatste getoonde release als er meer zijn, een onbekende slug is 404 en een onbekend
startpunt 400. Verandert die API, dan moet dit mee.
"""
from __future__ import annotations

import functools
import http.server
import json
import pathlib
import threading
import time
import re
from urllib.parse import parse_qs, urlsplit

SITE = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.buckybot.app"
SOORTEN = ["added", "changed", "fixed", "security"]
SECTIES = {"added": "Added", "changed": "Changed", "fixed": "Fixed", "security": "Security"}
#: Wat de gedeelde nav van v2 (v2.js, kaart-ingang.js) al op elke pagina vraagt.
NAV_ROUTES = {"/api/me", "/api/site/features"}
TAGS = {"bot": "The Bucky bot in Discord and its commands.", "site": "The website buckybot.app.",
        "app": "The mobile app.", "economy": "Shards, shops, rewards and games.",
        "orgs": "Organizations, their challenges and elections.", "security": "Protecting servers, accounts and data.",
        "premium": "Premium and purchases."}


def bericht(slug, titel, soort, tags, release, dag, samenvatting=None, body=None, verwant=()):
    return {"slug": slug, "title": titel, "summary": samenvatting or f"{titel}.", "kind": soort, "tags": list(tags),
            "release": release, "date": dag,
            "body": body or [{"type": "paragraph", "text": f"More about: {titel}."}], "related": list(verwant)}


def voorbeeld() -> list[dict]:
    """Zeven releases, nieuwste eerst; genoeg om te bladeren (5 per keer)."""
    lang = [
        {"type": "paragraph", "text": "Every payout from an organization challenge now has its own line in your history, "
                                      "so you can see where your shards came from."},
        {"type": "list", "items": ["Each line names the challenge and the day it paid out.",
                                   "Filter the list by week.", "Older payouts stay where they were."]},
        {"type": "paragraph", "text": "The amounts themselves have not changed."},
    ]
    return [
        bericht("payout-history", "See where your shards came from", "added", ["economy", "orgs"], "1.4.0", "2026-03-20",
                "Organization challenge payouts now show up in your history.", lang, ["challenge-board", "faster-shop"]),
        bericht("challenge-board", "A clearer challenge board", "changed", ["orgs", "bot"], "1.4.0", "2026-03-20",
                "The board shows what is open, what you finished and when it closes."),
        bericht("card-images", "Cards load again", "fixed", ["bot"], "1.4.0", "2026-03-20",
                "Profile cards that stayed empty now show up."),
        bericht("faster-shop", "A faster shop", "changed", ["economy"], "1.3.1", "2026-03-08",
                "The shop opens noticeably quicker."),
        bericht("vote-reminder", "Vote reminders", "added", ["bot", "economy"], "1.3.0", "2026-02-27",
                "Ask Bucky to remind you when you can vote again."),
        bericht("safer-sessions", "Safer sign-in", "security", ["security", "site"], "1.2.0", "2026-02-12",
                "Signing in on the website is better protected."),
        bericht("election-results", "Election results in one place", "added", ["orgs"], "1.1.0", "2026-01-30"),
        bericht("typo-fixes", "Small text fixes", "fixed", ["site"], "1.0.2", "2026-01-19"),
        bericht("welcome-messages", "Welcome messages you can preview", "added", ["bot", "site"], "1.0.1", "2026-01-06",
                "See a welcome message before you turn it on."),
    ]


def _kort(p):
    return {k: p[k] for k in ("slug", "title", "summary", "kind", "tags", "date")}


def _versies(posts):
    groepen: dict[str, list] = {}
    for p in posts:
        groepen.setdefault(p["release"], []).append(p)
    return [{"version": v, "date": g[0]["date"],
             "sections": [{"name": SECTIES[s], "items": [p["summary"] for p in g if p["kind"] == s]}
                          for s in SOORTEN if any(p["kind"] == s for p in g)],
             "entries": [_kort(p) for p in g]} for v, g in groepen.items()]


class NepApi:
    """`storing[route]` = een lijst met wat de volgende verzoeken krijgen in plaats van een antwoord:
    een statuscode, "afbreken", "onzin" of "hang". Routes: "lijst", "tags", "bericht", "versie"."""

    def __init__(self, posts=None, versie="1.4.0"):
        self.posts = voorbeeld() if posts is None else posts
        self.versie = versie
        self.storing: dict[str, list] = {}
        self.me: dict | None = None      # een gebruiker = ingelogd (/api/me); None = uitgelogd
        self.verzoeken: list[tuple[str, str, str]] = []       # (methode, pad, query)
        self.hangend = []

    def vragen(self, pad=None):
        return [q for _m, p, q in self.verzoeken if pad is None or p == pad]

    def antwoord(self, pad: str, q: dict):
        if pad == "/api/site/version":
            return 200, {"version": self.versie, "released": "2026-03-20"}
        if pad == "/api/site/changelog/tags":
            return 200, {"tags": [{"tag": t, "description": u, "count": sum(t in p["tags"] for p in self.posts)}
                                  for t, u in TAGS.items()]}
        if pad == "/api/site/changelog":
            lijst = list(self.posts)
            voor = q.get("before")
            if voor:
                slugs = [p["slug"] for p in lijst]
                if len(voor) == 10 and voor[:4].isdigit():
                    lijst = [p for p in lijst if p["date"] < voor]
                elif voor in slugs:
                    lijst = lijst[slugs.index(voor) + 1:]
                else:
                    return 400, {"error": "That starting point does not exist."}
            lijst = [p for p in lijst if (not q.get("tag") or q["tag"] in p["tags"])
                     and (not q.get("kind") or p["kind"] == q["kind"])]
            limiet = max(1, min(int(q.get("limit") or 5), 20))
            alle = _versies(lijst)
            getoond = alle[:limiet]
            volgende = getoond[-1]["entries"][-1]["slug"] if len(alle) > limiet else None
            return 200, {"versions": getoond, "next": volgende}
        if pad.startswith("/api/site/changelog/"):
            slug = pad.rsplit("/", 1)[1]
            per = {p["slug"]: p for p in self.posts}
            if slug not in per:
                return 404, {"error": "That entry does not exist."}
            p = per[slug]
            verwant = [{k: per[s][k] for k in ("slug", "title", "summary")} for s in p["related"] if s in per]
            return 200, {**{k: p[k] for k in ("slug", "title", "summary", "body", "kind", "tags", "release", "date")},
                         "related": verwant}
        return None

    def __call__(self, route):
        u = urlsplit(route.request.url)
        self.verzoeken.append((route.request.method, u.path, u.query))
        kop = {"Access-Control-Allow-Origin": route.request.headers.get("origin", "*"),
               "Access-Control-Allow-Credentials": "true"}
        if u.path == "/api/site/features":
            return route.fulfill(status=200, content_type="application/json", headers=kop,
                                 body=json.dumps({"features": {}, "site": {"version": "v2"}}))
        soort = ("me" if u.path == "/api/me" else "versie" if u.path == "/api/site/version" else "tags" if u.path == "/api/site/changelog/tags"
                 else "lijst" if u.path == "/api/site/changelog" else "bericht"
                 if u.path.startswith("/api/site/changelog/") else None)
        if soort and self.storing.get(soort):
            wat = self.storing[soort].pop(0)
            if wat == "afbreken":
                return route.abort()
            if wat == "hang":
                self.hangend.append(route)
                return None
            if wat == "onzin":
                return route.fulfill(status=200, content_type="application/json", headers=kop, body="<html>nope")
            return route.fulfill(status=wat, content_type="application/json", headers=kop,
                                 body=json.dumps({"error": "unavailable"}))
        if u.path == "/api/me" and self.me is not None:
            return route.fulfill(status=200, content_type="application/json", headers=kop,
                                 body=json.dumps({"logged_in": True, "user": self.me}))
        uit = self.antwoord(u.path, {k: v[0] for k, v in parse_qs(u.query).items()})
        if uit is None:
            return route.fulfill(status=401, content_type="application/json", headers=kop,
                                 body=json.dumps({"logged_in": False}))
        status, body = uit
        return route.fulfill(status=status, content_type="application/json", headers=kop, body=json.dumps(body))


class _Stil(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_server(root=SITE):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_Stil, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


class Tab:
    """Een tabblad met de nagebootste API. Elk ander verzoek naar buiten wordt afgebroken en onthouden."""

    def __init__(self, browser, basis, api=None, breed=1280, hoog=900, thema=None, beweging=False, **ctx):
        self.basis, self.api = basis, api or NepApi()
        self.ctx = browser.new_context(viewport={"width": breed, "height": hoog},
                                       reduced_motion="no-preference" if beweging else "reduce", **ctx)
        if thema:
            self.ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}') }} catch (e) {{}}")
        self.page = self.ctx.new_page()
        self.buiten: list[str] = []
        self.fouten: list[str] = []
        self.page.on("pageerror", lambda e: self.fouten.append(str(e)))
        self.page.on("console", lambda m: self.fouten.append(m.text)
                     if "Content Security Policy" in m.text or "Refused to" in m.text else None)
        self.ctx.route("**/*", self._rest)
        self.ctx.route(f"{API}/**", self.api)

    def _rest(self, route):
        u = urlsplit(route.request.url)
        if u.hostname == "127.0.0.1":
            return route.continue_()
        self.buiten.append(route.request.url)
        return route.abort()

    def open(self, pad="/v2/changelog.html", wacht="#cl-releases .cl-release"):
        self.page.goto(f"{self.basis}{pad}", wait_until="domcontentloaded")
        if wacht:
            self.page.wait_for_selector(wacht, timeout=10000)
        return self

    def titels(self, waar="#cl-releases"):
        return self.page.locator(f"{waar} .cl-kaart-titel").all_inner_texts()

    def sluit(self):
        for route in self.api.hangend:
            try:
                route.abort()
            except Exception:                     # noqa: BLE001 - de pagina kan het al hebben afgebroken
                pass
        self.api.hangend.clear()
        self.ctx.close()


def wacht_tot(page, voorwaarde, seconden=10):
    """Wacht op een voorwaarde in Python en pompt intussen de routes van Playwright."""
    einde = time.monotonic() + seconden
    while time.monotonic() < einde:
        if voorwaarde():
            return
        page.wait_for_timeout(50)
    raise AssertionError("de voorwaarde werd niet waar")
