"""v2/cards.html, de oude kaarteditor, en wat de v2-tests delen (nep-API, fixtures) (11-11-2026).

Sinds 30-12-2026 (My Profile versie 1) zit de editor op profile.html: cards.html stuurt door. De browsertoetsen van de editor
(toestanden, preview, kiezen, opslaan, 401/429/504, veiligheid, beweging, toetsenbord) staan nu in test_mijn_profiel.py en
test_v2_cards_ontwerp.py, tegen de nieuwe pagina. js/cards.js en css/cards.css staan er nog, maar niets laadt ze meer. Hier
bleef wat nog geldt, plus de NepApi en de `tab`-fixture waarop test_kaart_ingangen.py draait (de ingangen naar de editor).

DRAAIEN:  python -m pytest tests/test_v2_cards.py"""
from __future__ import annotations

import base64
import functools
import http.server
import json
import pathlib
import re
import threading
from urllib.parse import parse_qs, urlsplit

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.buckybot.app"
PAGINA = SITE / "v2" / "cards.html"
HASH = "ab" * 20
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")


# --------------------------------------------------------------------------- #
# Statisch: de bron
# --------------------------------------------------------------------------- #
def test_de_oude_pagina_is_alleen_nog_een_doorstuurpagina():
    html = PAGINA.read_text(encoding="utf-8")
    assert '<meta http-equiv="refresh" content="0; url=../profile.html" />' in html
    assert 'href="../profile.html"' in html, "zonder refresh is er een link"
    assert "<script" not in html and "js/cards.js" not in html
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', html).group(1)
    assert "default-src 'none'" in csp and "unsafe" not in csp and "api.buckybot.app" not in csp


def test_de_kaartopbouw_zet_geen_html_en_geen_em_dash():
    for pad in (SITE / "js" / "kaart-opbouw.js", SITE / "js" / "kaart-ingang.js"):
        code = re.sub(r"/\*.*?\*/", "", pad.read_text(encoding="utf-8"), flags=re.S)
        code = re.sub(r"(?m)^\s*//.*$", "", code)
        for verboden in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", 'setAttribute("on',
                         "setAttribute('on", "javascript:", "setAttribute(\"style\"", "setAttribute('style'"):
            assert verboden not in code, (pad.name, verboden)
        for n, regel in enumerate(pad.read_text(encoding="utf-8").splitlines(), 1):
            if "\u2014" in regel:
                assert regel.strip().startswith(("//", "/*", "*")), (pad.name, n)


def test_de_pagina_staat_alleen_als_verborgen_ingang_in_de_navigatie():
    """Sinds de ingangen (11-11-2026): "My cards" staat in het menu van het account-bolletje, maar als `data-kaart-ingang hidden`:
    zichtbaar pas als /api/site/features `kaart_editor: true` meldt (site/tests/test_kaart_ingangen.py). Nergens een gewone link."""
    for p in (SITE / "v2").glob("*.html"):
        html = p.read_text(encoding="utf-8")
        for m in re.finditer(r'<a [^>]*href="cards\.html"[^>]*>', html):
            omgeving = html[max(0, m.start() - 80):m.end()]            # het <li> ervoor of de <a> zelf draagt de markering
            assert "data-kaart-ingang" in omgeving and "hidden" in omgeving, (p.name, omgeving)
        assert not re.search(r'<li><a href="cards\.html"', html), p.name
    for p in SITE.glob("*.html"):
        assert "v2/cards.html" not in p.read_text(encoding="utf-8") or p.name == "dashboard.html", p.name


def test_de_veilige_url_regel_staat_in_de_code():
    js = (SITE / "js" / "kaart-opbouw.js").read_text(encoding="utf-8")
    assert 'u.protocol !== "https:"' in js and "u.host !== API_HOST" in js and "/kaart/plaat/" in js
    assert r"\/api\/v1\/me\/kaart\/preview\/[0-9a-f]{40}" in js


# --------------------------------------------------------------------------- #
# De nep-API
# --------------------------------------------------------------------------- #
playwright_api = pytest.importorskip("playwright.sync_api")


class _Stil(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@pytest.fixture(scope="module")
def server():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_Stil, directory=str(SITE)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


def plaat(naam="a", beweegt=False, stil=False):
    h = (naam * 40)[:40]
    return {"url": f"{API}/kaart/plaat/{h}.webp", "beweegt": beweegt,
            "stil": f"{API}/kaart/plaat/{('s' + h)[:40].replace('s', 'c')}.webp" if stil else None}


def item(iid, naam, cat, kaarten, prijs=("gratis", 0), tier=None, staal=True, kleur=None, beweegt=False):
    return {"id": iid, "naam": naam, "categorie": cat, "kaarten": kaarten, "type": "geanimeerd" if beweegt else "statisch",
            "animatie": "glans" if beweegt else "geen", "prijs": {"soort": prijs[0], "bedrag": prijs[1]}, "tier": tier, "kleur": kleur,
            "staal": ({"stil": plaat(iid[:1] or "x", stil=False)["url"], "beweegt": plaat(iid[:1], True)["url"] if beweegt else None}
                      if staal else None)}


def catalogus_basis():
    P, S, B = ["profiel"], ["saldo"], ["bank"]
    items = [
        item("banner_standaard", "Default banner", "banner", P, staal=False),
        item("banner_circuit", "Circuit", "banner", P),
        item("banner_gratis", "Free Wave", "banner", P),
        item("banner_betaald", "Neon Sunset", "banner", P, prijs=("shards", 4_000_000)),
        item("banner_tier", "Gold Vault", "banner", P, tier="Elite"),
        item("banner_level", "Veteran", "banner", P, prijs=("level", 30)),
        item("banner_beweegt", "Moving Grid", "banner", P, beweegt=True),
        item("divider_standaard", "Default divider", "divider", ["profiel", "saldo"], staal=False),
        item("titelachtergrond_standaard", "Default plaque", "titelachtergrond", P, staal=False),
        item("titelkader_standaard", "Default frame", "titelkader", P, staal=False),
        item("avatar_standaard", "Default avatar", "avatar", P, staal=False),
        item("kaartthema_standaard", "Bucky Red", "kaartthema", ["profiel", "saldo", "bank"], staal=False,
             kleur={"accent": "#F35168"}),
        item("kaartthema_blauw", "Deep Blue", "kaartthema", ["profiel", "saldo", "bank"], staal=False,
             kleur={"accent": "#3366FF", "rand": "#112244"}),
        item("rand_standaard", "Default border", "rand", ["profiel", "saldo", "bank"], staal=False,
             kleur={"rand": "#34343B", "stijl": "effen", "dikte": 2}),
        item("rand_goud", "Gold Border", "rand", ["profiel", "saldo", "bank"], staal=False,
             kleur={"rand": "#D4AF37", "stijl": "dubbel", "dikte": 4}),
        item("bankbanner_standaard", "Default bank banner", "bankbanner", S, staal=False),
        item("bankkaart_standaard", "Default skin", "bankkaart", B, staal=False),
        item("bankkaart_goud", "Brushed Gold", "bankkaart", B, prijs=("shards", 5_000_000)),
    ]
    return {"versie": "3f2a3f2a3f2a3f2a",
            "kaarten": {"profiel": ["kaartthema", "banner", "rand", "titelachtergrond", "titelkader", "avatar", "divider"],
                        "saldo": ["kaartthema", "bankbanner", "rand", "divider"], "bank": ["kaartthema", "bankkaart", "rand"]},
            "items": items}


def staat_basis(gekozen=None):
    gekozen = gekozen or {}
    per = {k: {"gekozen": gekozen.get(k, {}), "getoond": {c: v for c, v in gekozen.get(k, {}).items()}, "ongeldig": []}
           for k in ("profiel", "saldo", "bank")}
    return {"versie": "3f2a3f2a3f2a3f2a", "bank_modus": "tekst", "per_kaart": per, "level": 27, "verborgen_bezit": [],
            "items": {"banner_standaard": "free", "banner_circuit": "owned", "banner_gratis": "claimable", "banner_betaald": "for_sale",
                      "banner_tier": "locked_tier", "banner_level": "locked_level", "banner_beweegt": "owned",
                      "divider_standaard": "free", "titelachtergrond_standaard": "free", "titelkader_standaard": "free",
                      "avatar_standaard": "free", "kaartthema_standaard": "free", "kaartthema_blauw": "owned",
                      "rand_standaard": "free", "rand_goud": "owned", "bankbanner_standaard": "free",
                      "bankkaart_standaard": "free", "bankkaart_goud": "for_sale"}}


def preview_basis(opbouw=None, **platen):
    alle = {n: None for n in ("banner", "divider", "embleem", "plaquette", "bank", "tegels", "profiel", "blokken")}
    alle.update(platen)
    uit = {"accent": "#F35168", "rand": None, "platen": alle, "tekst": {"bank_regels": True}}
    if opbouw is not None:
        uit["opbouw"] = opbouw
    return uit


SPELER = {"available": True, "item": {"level": 27, "xp_into_level": 400, "xp_to_next_level": 1000, "equipped_title": "Vault Breaker",
                                      "coins": 1_234_567, "bank": 89_000}}
GEBRUIKER = {"id": "80351110224678912", "username": "tester", "global_name": "Robin", "avatar": None}


def ok(data):
    return 200, {"ok": True, "data": data}


def fout(status, code, bericht="x", **extra):
    return status, {"ok": False, "error": {"code": code, "message": bericht}, **extra}


UIT = (503, {"error": "This part of the site is switched off right now.", "feature": "kaart_editor"})


class NepApi:
    """Alles achter api.buckybot.app. `antwoorden[(methode, pad)]` is een (status, body)-paar of een functie die er een geeft;
    `"wacht"` houdt het verzoek vast tot de test `vrij()` aanroept. Elke aanroep komt in `calls`."""

    def __init__(self):
        self.catalogus = catalogus_basis()
        self.staat = staat_basis()
        self.preview = preview_basis()
        self.antwoorden = {}
        self.calls, self.extern, self.plaatverzoeken, self.vast = [], [], [], []
        self.logins = []
        self.ingelogd = True
        self.gebruiker = dict(GEBRUIKER)
        self.speler = SPELER

    def standaard(self, methode, pad, body):
        if pad == "/api/v1/kaart/catalogus":
            return ok(self.catalogus)
        if pad == "/api/v1/me/kaart":
            return ok(self.staat)
        if pad == "/api/v1/me/kaart/preview":
            return ok(self.preview)
        if pad == "/api/v1/me/kaart/keuze":
            return ok({"geclaimd": False, "kaart": body.get("kaart"), "item": {"id": body.get("item_id"), "status": "owned"},
                       "per_kaart": {"gekozen": {}, "getoond": {}, "ongeldig": []}})
        if pad == "/api/player/me":
            return 200, self.speler
        if pad == "/api/me":
            return (200, {"logged_in": True, "user": self.gebruiker, "guilds": []}) if self.ingelogd else (401, {"logged_in": False})
        if pad == "/api/site/features":
            return 200, {"features": {}, "site": {"version": "v2"}}
        return 200, {}

    def aantal(self, methode, pad):
        return len([c for c in self.calls if c["methode"] == methode and c["pad"] == pad])

    def bodies(self, methode, pad):
        return [c["body"] for c in self.calls if c["methode"] == methode and c["pad"] == pad]


class Tab:
    def __init__(self, browser, server, api, breedte=1280, hoogte=900, reduced="reduce", schema="light"):
        self.server, self.api = server, api
        self.ctx = browser.new_context(viewport={"width": breedte, "height": hoogte}, reduced_motion=reduced, color_scheme=schema)
        self.page = self.ctx.new_page()
        self.violations = []
        self.page.add_init_script("""
          window.__csp = [];
          document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
        """)
        self.page.route("**/*", self._buiten)
        self.page.route(f"{API}/**", self._api)

    def _buiten(self, route):
        host = urlsplit(route.request.url).hostname
        if host == "127.0.0.1":
            route.continue_()
        elif host == "cdn.discordapp.com":
            route.fulfill(status=200, content_type="image/png", body=PNG)
        else:
            self.api.extern.append(route.request.url)
            route.abort()

    def _api(self, route):
        req = route.request
        deel = urlsplit(req.url)
        kop = {"Access-Control-Allow-Origin": req.headers.get("origin", "*"), "Access-Control-Allow-Credentials": "true"}
        if req.method == "OPTIONS":
            route.fulfill(status=204, headers={**kop, "Access-Control-Allow-Methods": "GET, POST",
                                               "Access-Control-Allow-Headers": "Content-Type, Accept"})
            return
        if deel.path.startswith(("/kaart/plaat/",)) or deel.path.startswith("/api/v1/me/kaart/preview/"):
            self.api.plaatverzoeken.append(req.url)
            route.fulfill(status=200, content_type="image/png", body=PNG, headers=kop)
            return
        if deel.path == "/login":
            self.api.logins.append(parse_qs(deel.query).get("redirect", [None])[0])
            route.fulfill(status=200, content_type="text/html", body="<!doctype html><title>login</title>")
            return
        try:
            body = json.loads(req.post_data) if req.post_data else {}
        except ValueError:
            body = {"__ruw": req.post_data}
        self.api.calls.append({"methode": req.method, "pad": deel.path, "body": body, "headers": dict(req.headers)})
        gekozen = self.api.antwoorden.get((req.method, deel.path))
        if callable(gekozen):
            gekozen = gekozen(body)
        if gekozen == "wacht":
            self.api.vast.append((route, kop))
            return
        if gekozen == "netwerk":
            route.abort()
            return
        status, antwoord = gekozen if gekozen else self.api.standaard(req.method, deel.path, body)
        route.fulfill(status=status, content_type="application/json", body=json.dumps(antwoord), headers=kop)

    def sluit(self):
        self.ctx.close()


@pytest.fixture
def tab(browser, server):
    open_ = []

    def maak(api=None, **kw):
        api = api or NepApi()
        t = Tab(browser, server, api, **kw)
        open_.append(t)
        return t

    yield maak
    for t in open_:
        t.sluit()


def wacht_op(t, voorwaarde_js, arg=None, timeout=6000):
    t.page.wait_for_function(voorwaarde_js, arg=arg, timeout=timeout)
