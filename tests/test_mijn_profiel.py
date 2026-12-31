"""profile.html, "My Profile" (VM-stap 1c; versie 1 met de kaarteditor erin, 30-12-2026), in een echte browser met een nagemaakte API.

Vastgelegd:
  * de vlaggen: `my_profile` en `kaart_editor` uit = niet open; een van de twee aan = open; `kaart_editor` uit = de kaartdelen
    zeggen dat ze dicht zijn en er wordt niets over kaarten gevraagd;
  * de kop toont alleen je eigen getallen; Cipher alleen als de server hem meestuurt; namen blijven tekst;
  * kiezen verandert alleen het voorbeeld; Save changes bewaart per onderdeel; "Saved" alleen als alles lukte; weigeringen, 504,
    429, een verlopen sessie en een herstartende bot;
  * titel, achievements, statistieken, wat anderen zien, de bankweergave en de herinneringen;
  * de Classic-stijl en "Plain text": de pagina zegt wat Discord dan niet toont, en net worth verbergen noemt +balance;
  * met de balk onderaan komt de toetsenbordfocus er nooit achter;
  * VM: toestemming (16+) voor het eerste bewaren, instellingen bewaren (alleen wat veranderde), resetten, downloaden, wissen,
    met dezelfde routes, `?user_id=`, register en toestemmingstekst als de VM zelf;
  * 44 px, niet zijwaarts scrollen, licht en donker, geen CSP-melding, niets van buiten;
  * v2/cards.html stuurt door naar hier.

RUN:  python -m pytest tests/test_mijn_profiel.py
"""
from __future__ import annotations

import base64
import copy
import json
import re
from urllib.parse import parse_qs, urlsplit

import pytest

from test_v3_rustig import SITE, browser, server  # noqa: F401  (fixtures)

playwright_api = pytest.importorskip("playwright.sync_api")
expect = playwright_api.expect

PAGINA = SITE / "profile.html"
JS = SITE / "v3" / "js" / "profile.js"
JS_VM = SITE / "v3" / "js" / "profile-vm.js"
JS_ALLE = sorted((SITE / "v3" / "js").glob("profile*.js")) + [SITE / "js" / "kaart-opbouw.js", SITE / "js" / "kaart-ingang.js"]
PAGE = "/profile.html"
WIDTHS = [(320, 700), (390, 844), (768, 1024), (1440, 900)]
USER = {"id": "42", "username": "example.user", "global_name": "Example User", "discriminator": "0", "avatar": None}

# Een uitgeklede kopie van backend/data/vm_settings_register.json: alleen wat de pagina toont.
REGISTER = {
    "version": 1,
    "lists": {
        "accent": [{"id": "crimson", "name": "Crimson", "hex": "#DA0A1F"}, {"id": "moss", "name": "Moss", "hex": "#2F9E5B"},
                   {"id": "azure", "name": "Azure", "hex": "#2F6FEB"}],
        "wallpaper": [{"id": "crystal", "name": "Crimson crystals", "tone": "dark"}, {"id": "ember", "name": "Ember", "tone": "dark"},
                      {"id": "dawn", "name": "Dawn", "tone": "light"}],
        "adjective": ["amber", "brisk", "calm"], "noun": ["falcon", "otter", "comet"],
        "angle": [0, 45, 90, 135, 180, 225, 270, 315],
    },
    "settings": [
        {"key": "account.device_name", "type": "wordpair", "default": "amber-falcon", "range": {"first": "adjective", "second": "noun"}, "scope": "account"},
        {"key": "personalisation.wallpaper", "type": ["lib", "colour", "gradient"], "default": "crystal", "range": {"list": "wallpaper", "angles": "angle"}, "scope": "account"},
        {"key": "personalisation.accent", "type": "lib", "default": "crimson", "range": {"list": "accent"}, "scope": "account"},
        {"key": "personalisation.mode", "type": "enum", "default": "dark", "range": ["system", "light", "dark"], "scope": "account"},
    ],
}


def _item(id_, naam, categorie, kaart, soort="gratis", bedrag=0, tier=None):
    return {"id": id_, "naam": naam, "categorie": categorie, "kaarten": [kaart], "prijs": {"soort": soort, "bedrag": bedrag}, "tier": tier}


ITEMS = [
    _item("banner_standaard", "Night Grid", "banner", "profiel"),
    _item("banner_nacht", "Midnight", "banner", "profiel", "shards", 1200000),
    _item("banner_aether", "Aether", "banner", "profiel", "shards", 3000000),
    _item("banner_blauwdruk", "Blueprint", "banner", "profiel", "level", 15),
    _item("banner_claim", "Circuit Board", "banner", "profiel", "level", 5),
    _item("banner_vip", "Vip Gold", "banner", "profiel", "cipher", 9, "Benefactor"),
    _item("titelachtergrond_standaard", "Slate", "titelachtergrond", "profiel"),
    _item("titelachtergrond_goud", "Gold plaque", "titelachtergrond", "profiel", "shards", 800000),
    _item("bankbanner_standaard", "No bank banner", "bankbanner", "saldo"),
    _item("bankkaart_standaard", "Classic", "bankkaart", "bank"),
    _item("bankkaart_goud", "Gold stripes", "bankkaart", "bank", "shards", 2000000),
]
KAARTEN_MAP = {"profiel": ["banner", "titelachtergrond"], "saldo": ["bankbanner"], "bank": ["bankkaart"]}

STAAT = {
    "versie": "x", "bank_modus": "plaat", "level": 7, "verborgen_bezit": [], "classic": {"profiel": False, "saldo": False},
    "per_kaart": {
        "profiel": {"gekozen": {}, "getoond": {"banner": "banner_standaard", "titelachtergrond": "titelachtergrond_standaard"}, "ongeldig": []},
        "saldo": {"gekozen": {}, "getoond": {}, "ongeldig": []},
        "bank": {"gekozen": {}, "getoond": {"bankkaart": "bankkaart_standaard"}, "ongeldig": []},
    },
    "items": {"banner_standaard": "free", "banner_nacht": "owned", "banner_aether": "for_sale", "banner_blauwdruk": "locked_level",
              "banner_claim": "claimable", "banner_vip": "locked_tier", "titelachtergrond_standaard": "free",
              "titelachtergrond_goud": "owned", "bankbanner_standaard": "free", "bankkaart_standaard": "free", "bankkaart_goud": "owned"},
}

INST = {
    "progressie": True,
    "titels": {"gedragen": "worker", "verdiend": [{"key": "worker", "naam": "Shift Worker"}, {"key": "keeper", "naam": "Vault Keeper"}], "totaal": 44},
    "achievements": {"getoond": ["a1"], "verdiend": [{"key": "a1", "naam": "First Vote"}, {"key": "a2", "naam": "First Shift"},
                     {"key": "a3", "naam": "Saver"}, {"key": "a4", "naam": "Regular"}], "totaal": 53, "max": 3},
    "statistieken": {"getoond": ["s1"], "keuze": [{"key": "s1", "naam": "Successful robs", "waarde": "12"},
                     {"key": "s2", "naam": "Banks cracked", "waarde": "3"}], "max": 4},
    "blokken": [{"id": b, "naam": n, "zichtbaar": True} for b, n in
                (("networth", "Net worth"), ("stack", "Stack"), ("range", "Range"), ("achievements", "Achievements"), ("counters", "Counters"))],
    "bank_modus": "plaat",
    "herinneringen": {"vote": True, "daily": True, "work": False},
    "bounty": {"meedoen": True},
}

#: Een 1 x 1 PNG: elke plaat van de nep-API (de echte zijn webp; de browser kijkt naar de inhoud).
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
HASH = "a1" * 20
API_URL = "https://api.buckybot.app"

SPELER = {"user_id": "42", "level": 7, "xp": 120, "coins": 12345, "bank": 500, "bank_limit": 1200000,
          "organization": {"name": "Null Division", "rank": "member", "reputation": 87}}


class Api:
    """De API van een tab. Elk antwoord is te veranderen terwijl de pagina draait."""

    def __init__(self, origin):
        self.origin = origin
        self.versie = "v3"               # de sitekeuze; de v2-pagina's sturen bij "v3" door
        self.features = {"my_profile": True, "kaart_editor": True, "vm_pagina": True, "premium": False}
        self.me = (200, {"logged_in": True, "user": USER, "guilds": []})
        self.speler = (200, {"available": True, "item": dict(SPELER)})
        self.catalogus = (200, {"ok": True, "data": {"versie": "x", "items": copy.deepcopy(ITEMS), "kaarten": KAARTEN_MAP}})
        self.staat = copy.deepcopy(STAAT)
        self.inst = copy.deepcopy(INST)
        self.vast = {}                    # pad -> (status, body): een vast antwoord voor die route
        self.keuze_antwoord = None        # None = toepassen; (status, body) of een functie(body) -> (status, body)
        self.opslag = (200, {"saving": False, "can_save": False, "age_answered": False, "text_version": "2026-12-29"})
        self.instellingen = {"v": 1, "saving": True, "s": {}}
        self.patch = None                 # None = gewoon toepassen
        self.verzoeken = []               # (methode, pad, query, body)
        self.buiten = []
        self.fail = set()                 # paden die "network" doen
        self.plaatverzoeken = []
        self.koppen = []                  # de headers van elke aanroep naar de API
        self.wacht = set()                # paden die vastgehouden worden tot `vrij()`
        self.vastgehouden = []

    # ---- de kaart ------------------------------------------------------------------------------------------- #
    def _kies(self, body):
        if self.keuze_antwoord is not None:
            return self.keuze_antwoord(body) if callable(self.keuze_antwoord) else self.keuze_antwoord
        kaart, iid = body["kaart"], body["item_id"]
        self.toepassen(kaart, iid)
        return 200, {"ok": True, "data": {"kaart": kaart, "per_kaart": copy.deepcopy(self.staat["per_kaart"][kaart]),
                                          "item": {"id": iid, "status": self.staat["items"][iid]}, "geclaimd": False}}

    def toepassen(self, kaart, iid):
        cat = next(x["categorie"] for x in ITEMS if x["id"] == iid)
        blok = self.staat["per_kaart"][kaart]
        blok["gekozen"][cat] = iid
        blok["getoond"][cat] = iid
        self.staat["items"][iid] = "owned"

    def _zet(self, body):
        deel, waarde = body["deel"], body["waarde"]
        i = self.inst
        if deel == "titel":
            i["titels"]["gedragen"] = waarde or None
        elif deel in ("achievements", "statistieken"):
            i[deel]["getoond"] = waarde
        elif deel == "zichtbaar":
            for b in i["blokken"]:
                b["zichtbaar"] = b["id"] in waarde
        elif deel == "bank_modus":
            i["bank_modus"] = self.staat["bank_modus"] = waarde
        else:
            i["herinneringen"].update(waarde)
        return 200, {"ok": True, "data": copy.deepcopy(i)}

    def _voorbeeld(self, body):
        tekst = "Preview of {} {}".format(body["kaart"], ",".join(sorted((body.get("wijzig") or {}).values())))
        return 200, {"ok": True, "data": {"accent": None, "rand": None, "platen": {}, "tekst": {"bank_regels": False},
                                          "opbouw": {"accent": None, "onderdelen": [{"type": "tekst", "tekst": tekst.strip()}]}}}

    def route(self, r):
        req = r.request
        url = req.url
        if url.startswith(self.origin):
            return r.continue_()
        p = urlsplit(url)
        if p.hostname == "cdn.discordapp.com":
            return r.fulfill(status=200, content_type="image/webp", body=(SITE / "v3" / "img" / "bucky-mark-96.webp").read_bytes())
        if p.hostname != "api.buckybot.app":
            self.buiten.append(url)
            return r.abort()
        if req.method == "OPTIONS":
            return self._antwoord(r, (200, {}))
        if p.path.startswith(("/kaart/plaat/", "/api/v1/me/kaart/preview/")):
            self.plaatverzoeken.append(url)
            return r.fulfill(status=200, content_type="image/png", body=PNG, headers={"access-control-allow-origin": self.origin,
                                                                                      "access-control-allow-credentials": "true"})
        self.koppen.append(dict(req.headers))
        body = json.loads(req.post_data) if req.post_data else None
        self.verzoeken.append((req.method, p.path, p.query, body))
        if p.path in self.fail:
            return r.abort()
        if p.path in self.wacht:
            self.vastgehouden.append(r)
            return None
        if p.path in self.vast:
            return self._antwoord(r, self.vast[p.path])
        if p.path == "/login":
            return r.fulfill(status=200, content_type="text/html", body="<title>login</title>")
        if p.path == "/logout":
            return self._antwoord(r, (200, {"success": True}))
        if p.path == "/api/site/features":
            return self._antwoord(r, (200, {"features": self.features, "site": {"version": self.versie}}))
        if p.path == "/api/me":
            return self._antwoord(r, self.me)
        if p.path == "/api/player/me":
            return self._antwoord(r, self.speler)
        if p.path == "/api/v1/kaart/catalogus":
            return self._antwoord(r, self.catalogus)
        if p.path == "/api/v1/me/kaart":
            return self._antwoord(r, (200, {"ok": True, "data": copy.deepcopy(self.staat)}))
        if p.path == "/api/v1/me/kaart/keuze":
            return self._antwoord(r, self._kies(body))
        if p.path == "/api/v1/me/kaart/instellingen":
            return self._antwoord(r, self._zet(body) if req.method == "POST" else (200, {"ok": True, "data": copy.deepcopy(self.inst)}))
        if p.path == "/api/v1/me/kaart/preview":
            return self._antwoord(r, self._voorbeeld(body))
        if p.path == "/api/vm/settings/register":
            return self._antwoord(r, (200, REGISTER))
        if p.path == "/api/vm/storage":
            if req.method == "GET":
                return self._antwoord(r, self.opslag)
            if req.method == "PUT":
                self.opslag = (200, {"saving": True, "can_save": True, "age_answered": True, "text_version": "2026-12-29"})
                return self._antwoord(r, self.opslag)
            self.opslag = (200, {"saving": False, "can_save": True, "age_answered": True, "text_version": "2026-12-29"})
            self.instellingen = {"v": 1, "saving": False, "s": {}}
            return self._antwoord(r, (200, {"saving": False}))
        if p.path == "/api/vm/storage/export":
            return self._antwoord(r, (200, {"about": "all", "settings": self.instellingen["s"], "files": []}))
        if p.path == "/api/vm/settings":
            if req.method == "GET":
                return self._antwoord(r, (200, self.instellingen))
            if self.patch is not None:
                return self._antwoord(r, self.patch)
            s = dict(self.instellingen["s"])
            s.update(body.get("set") or {})
            for k in body.get("unset") or []:
                s.pop(k, None)
            self.instellingen = {"v": 1, "saving": True, "s": s}
            return self._antwoord(r, (200, self.instellingen))
        return r.abort()

    def _antwoord(self, r, wat):
        cors = {"access-control-allow-origin": self.origin, "access-control-allow-credentials": "true",
                "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE"}
        status, body = wat
        return r.fulfill(status=status, body=json.dumps(body), content_type="application/json", headers=cors)

    def vrij(self, wat):
        """Beantwoord het oudste vastgehouden verzoek."""
        self._antwoord(self.vastgehouden.pop(0), wat)

    def naar(self, pad, methode=None):
        return [(m, q, b) for m, p, q, b in self.verzoeken if p == pad and (methode is None or m == methode)]

    def lichamen(self, pad, methode="POST"):
        return [b for _, _, b in self.naar(pad, methode)]

    def vm_verzoeken(self):
        return [p for _, p, _, _ in self.verzoeken if p.startswith("/api/vm/")]

    def bewaar_aan(self, **s):
        self.opslag = (200, {"saving": True, "can_save": True, "age_answered": True, "text_version": "2026-12-29"})
        self.instellingen = {"v": 1, "saving": True, "s": s}


KEUZE = "/api/v1/me/kaart/keuze"
INSTEL = "/api/v1/me/kaart/instellingen"
VOORBEELD = "/api/v1/me/kaart/preview"


@pytest.fixture
def pagina(browser, server):
    """(url, **opties) -> (page, api). `api` mag vooraf aangepast worden met `voor=`."""
    contexten = []

    def open_(url=PAGE, *, width=1440, height=900, thema="licht", voor=None, user_info=True):
        ctx = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
        contexten.append(ctx)
        ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % thema)
        ctx.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', "
                            "(e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));")
        if user_info:
            ctx.add_init_script("sessionStorage.setItem('user_info', JSON.stringify(%s))" % json.dumps(USER))
        api = Api(server)
        if voor:
            voor(api)
        pg = ctx.new_page()
        pg.errors = []
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        pg.route("**/*", api.route)
        pg.goto(server + url)
        return pg, api

    yield open_
    for c in contexten:
        c.close()


def staat(pg, naam):
    expect(pg.locator(f"[data-staat='{naam}']")).to_be_visible()


def vak(pg, naam):
    """Een groep (cards, inhoud, herinneringen, vm, privacy); open hem als hij dicht is."""
    d = pg.locator(f"[data-vak='{naam}']")
    if not d.evaluate("e => e.open"):
        d.locator(":scope > summary").click()
    return d


def kaart_klaar(pg):
    expect(pg.locator("[data-look] [role='radio']").first).to_be_visible()
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("Preview of")


def kies(pg, iid):
    pg.locator(f"[data-look] [data-item='{iid}']").click()


def balk(pg):
    return pg.locator("[data-balk]")


def bewaar(pg):
    balk(pg).locator("[data-bewaar]").click()


def fout(code, status, **extra):
    return status, {"ok": False, "error": {"code": code, "message": code}, **extra}


# ---- de bestanden zelf -------------------------------------------------------
def _csp(pad):
    ruw = re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', pad.read_text(encoding="utf-8")).group(1)
    return {r.split()[0]: r.split()[1:] for r in ruw.split(";") if r.strip()}


def test_de_pagina_is_strikt_en_in_v3_stijl():
    """Dezelfde CSP als het dashboard; alleen plaatjes mogen ook van de API komen (de platen van je kaart, zoals v2/cards.html)."""
    html = PAGINA.read_text(encoding="utf-8")
    hier, dashboard = _csp(PAGINA), _csp(SITE / "v3" / "dashboard.html")
    assert hier.pop("img-src") == dashboard.pop("img-src") + ["https://api.buckybot.app"]
    assert hier == dashboard
    assert 'name="robots" content="noindex"' in html
    assert "js/framebuster.js" in html and "js/thema.js" in html
    assert not re.search(r"<script(?![^>]*\bsrc=)", html) and not re.search(r"<style\b|\sstyle=|\son[a-z]+=", html)
    assert "site-version.js" not in html, "de pagina staat los van de versieschakelaar"
    assert html.index("js/thema.js") < html.index("v3/css/v3-basis.css")


def test_kop_en_voet_zijn_die_van_het_dashboard():
    """Geen build-stap: de kopie wordt door deze test gelijk gehouden. Alleen de paden verschillen (hoofdmap in plaats van v3/)."""
    def blok(html, patroon):
        return re.sub(r"\s+", " ", re.search(patroon, html, re.S).group(0))

    def omgezet(tekst):
        # Een kaal pad in v3/ wordt vanaf de hoofdmap v3/...; "./" blijft: vanaf de hoofdmap is dat de voorpagina.
        tekst = re.sub(r'href="(?!https?:|#|\./|\.\./|/)([^"]+)"', r'href="v3/\1"', tekst)
        return tekst.replace('href="../', 'href="').replace('src="../', 'src="').replace('src="img/', 'src="v3/img/')

    dashboard = (SITE / "v3" / "dashboard.html").read_text(encoding="utf-8")
    html = PAGINA.read_text(encoding="utf-8")
    assert blok(html, r'<footer class="foot">.*?</footer>') == omgezet(blok(dashboard, r'<footer class="foot">.*?</footer>'))
    kop = blok(html, r'<header class="nav nav-app" data-nav id="top">.*?</header>')
    for stuk in ('class="nav-toggle"', 'data-thema-knop', 'data-usermenu', 'data-logout', 'class="brand"'):
        assert stuk in kop, stuk
    assert 'aria-current="page"' in kop and "profile.html" in kop


def _code(pad):
    """De code zonder commentaar (kaart-opbouw.js noemt innerHTML juist om te zeggen dat het er niet in zit)."""
    bron = re.sub(r"/\*.*?\*/", "", pad.read_text(encoding="utf-8"), flags=re.S)
    return re.sub(r"(?m)^\s*//.*$", "", bron)


def test_de_scripts_gebruiken_geen_innerhtml():
    assert len(JS_ALLE) >= 9, [p.name for p in JS_ALLE]
    for pad in JS_ALLE:
        bron = _code(pad)
        assert not re.search(r"\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|\beval\(|new Function|document\.write|setAttribute\(.on",
                             bron), pad.name


def test_de_pagina_stuurt_nooit_een_spelerid_voor_kaart_of_instellingen():
    """De server neemt de speler uit de sessie (scope self); de pagina noemt er nooit een."""
    for pad in JS_ALLE:
        if pad.name == "profile-vm.js":      # de VM-routes hebben hun eigen ?user_id=, net als de VM zelf
            continue
        assert not re.search(r"user_?id", pad.read_text(encoding="utf-8"), re.I), pad.name


def test_de_tekstversie_van_de_toestemming_is_die_van_de_vm():
    def versie(pad):
        return re.search(r'TEKSTVERSIE = "([0-9-]+)"', pad.read_text(encoding="utf-8")).group(1)

    assert versie(JS_VM) == versie(SITE / "vm" / "shell" / "opslag.js")


def test_de_pagina_valideert_niets_zelf():
    """Ontwerp 33.4: dezelfde modules als de VM. Het register keurt, de VM-toestemming is de VM-toestemming."""
    bron = JS_VM.read_text(encoding="utf-8")
    assert 'from "../../vm/settings/register.js"' in bron
    assert 'from "../../vm/shell/keuze.js"' in bron


def test_de_oude_kaarteditor_stuurt_door_naar_hier():
    html = (SITE / "v2" / "cards.html").read_text(encoding="utf-8")
    assert '<meta http-equiv="refresh" content="0; url=../profile.html" />' in html
    assert 'content="noindex' in html and 'href="../profile.html"' in html
    assert "<script" not in html


def test_een_oude_link_naar_de_kaarteditor_komt_op_my_profile_uit(pagina):
    pg, _ = pagina("/v2/cards.html")
    pg.wait_for_url("**/profile.html")
    staat(pg, "open")


# ---- de vlaggen ---------------------------------------------------------------
def test_beide_vlaggen_uit_toont_niet_open_en_vraagt_verder_niets(pagina):
    pg, api = pagina(voor=lambda a: a.features.update(my_profile=False, kaart_editor=False))
    staat(pg, "dicht")
    paden = {p for _, p, _, _ in api.verzoeken}
    assert paden == {"/api/site/features"}, paden
    expect(pg.locator("[data-profiel-ingang]").first).to_be_hidden()
    assert pg.errors == []


def test_alleen_de_kaarteditor_aan_opent_de_pagina_zonder_ingang_in_de_kop(pagina):
    """De doorverwijzing van v2/cards.html mag nooit op een dichte pagina uitkomen."""
    pg, _ = pagina(voor=lambda a: a.features.update(my_profile=False))
    staat(pg, "open")
    kaart_klaar(pg)
    expect(pg.locator("[data-profiel-ingang]").first).to_be_hidden()


def test_kaarteditor_uit_zegt_dat_het_dicht_is_en_vraagt_niets_over_kaarten(pagina):
    pg, api = pagina(voor=lambda a: a.features.update(kaart_editor=False))
    staat(pg, "open")
    expect(pg.locator("[data-kaart-melding]")).to_contain_text("not open yet")
    expect(pg.locator("[data-kaart-melding]")).to_contain_text("+cardstyle")
    for deel in ("cards", "inhoud"):
        expect(pg.locator(f"[data-vak='{deel}']")).to_be_hidden()
    expect(vak(pg, "herinneringen")).to_contain_text("+profile")
    expect(vak(pg, "privacy")).to_contain_text("your choice in Discord")
    expect(pg.locator("[data-voorbeeld]")).to_be_hidden()
    assert [p for _, p, _, _ in api.verzoeken if p.startswith("/api/v1/")] == []
    expect(vak(pg, "vm").get_by_role("button", name="Save my workstation")).to_be_visible()


def test_een_vlaggenstand_die_niet_te_lezen_is_geeft_een_fout_en_geen_dicht(pagina):
    pg, api = pagina(voor=lambda a: a.fail.add("/api/site/features"))
    staat(pg, "fout")
    api.fail.clear()
    pg.locator("[data-opnieuw]").click()
    staat(pg, "open")


def test_niet_ingelogd_geeft_een_knop_naar_de_login_en_hierheen_terug(pagina):
    pg, api = pagina(voor=lambda a: setattr(a, "me", (200, {"logged_in": False})), user_info=False)
    staat(pg, "uitgelogd")
    href = pg.locator("[data-staat='uitgelogd'] a").get_attribute("href")
    assert urlsplit(href).path == "/login" and parse_qs(urlsplit(href).query) == {"redirect": ["profile.html"]}
    assert api.vm_verzoeken() == [] and api.naar("/api/player/me") == [] and api.naar("/api/v1/me/kaart") == []


# ---- de kop ----------------------------------------------------------------
def test_de_kop_toont_je_eigen_getallen(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    kop = pg.locator(".mp-kop")
    expect(kop.locator("[data-cijfer='shards']")).to_have_text("12,345")
    expect(kop.locator("[data-cijfer='bank']")).to_have_text("500")
    expect(kop.locator("[data-limiet]")).to_have_text("of 1.2M")
    expect(kop.locator("[data-cijfer='rep']")).to_have_text("87")
    expect(kop.locator("[data-cijfer='level']")).to_have_text("7")
    expect(kop).to_contain_text("Null Division · Member")
    expect(kop.locator("[data-rij='cipher']")).to_be_hidden()
    expect(pg.locator("[data-naam]").first).to_have_text("Example User")


def test_cipher_staat_er_alleen_als_de_server_hem_meestuurt(pagina):
    def voor(a):
        a.speler = (200, {"available": True, "item": {**SPELER, "cipher": 42}})
        a.features["premium"] = True

    pg, _ = pagina(voor=voor)
    staat(pg, "open")
    expect(pg.locator(".mp-kop [data-rij='cipher']")).to_be_visible()
    expect(pg.locator(".mp-kop [data-cijfer='cipher']")).to_have_text("42")


def test_een_naam_met_html_blijft_tekst(pagina):
    naam = '<img src=x onerror="window.__pwned=1">'

    def voor(a):
        a.me = (200, {"logged_in": True, "user": {**USER, "global_name": naam}, "guilds": []})
        a.speler = (200, {"available": True, "item": {**SPELER, "organization": {"name": naam, "rank": "member", "reputation": 1}}})
        a.catalogus[1]["data"]["items"][1]["naam"] = naam
        a.inst["titels"]["verdiend"][0]["naam"] = naam
        a.inst["achievements"]["verdiend"][0]["naam"] = naam

    pg, _ = pagina(voor=voor)
    staat(pg, "open")
    kaart_klaar(pg)
    expect(pg.locator(".mp-kop")).to_contain_text("<img src=x")
    expect(pg.locator("[data-look]")).to_contain_text("<img src=x")
    expect(vak(pg, "inhoud")).to_contain_text("<img src=x")
    assert pg.evaluate("window.__pwned") is None
    assert pg.locator("main img[src='x']").count() == 0


def test_een_plaatje_van_buiten_de_api_wordt_niet_geladen(pagina):
    def voor(a):
        a.catalogus[1]["data"]["items"][1]["staal"] = {"stil": "https://evil.example/x.png"}
        a.catalogus[1]["data"]["items"][0]["staal"] = {"stil": "javascript:alert(1)"}

    pg, api = pagina(voor=voor)
    staat(pg, "open")
    kaart_klaar(pg)
    assert api.buiten == [] and pg.locator("[data-look] img").count() == 0


def test_wie_nog_niet_speelde_krijgt_een_uitleg(pagina):
    pg, _ = pagina(voor=lambda a: setattr(a, "speler", (200, {"available": True, "first_run": True, "item": None})))
    staat(pg, "open")
    expect(pg.locator("[data-eerste]")).to_contain_text("first time you play")
    expect(pg.locator("[data-cijfers]")).to_be_hidden()


def test_een_storing_bij_je_getallen_heeft_een_retry(pagina):
    pg, api = pagina(voor=lambda a: a.fail.add("/api/player/me"))
    staat(pg, "open")
    expect(pg.locator("[data-cijfers-fout]")).to_contain_text("Could not load")
    api.fail.clear()
    pg.locator("[data-cijfers-opnieuw]").click()
    expect(pg.locator(".mp-kop [data-cijfer='shards']")).to_have_text("12,345")


def test_kan_de_server_je_profiel_niet_lezen_dan_ben_je_geen_nieuwe_speler(pagina):
    pg, _ = pagina(voor=lambda a: setattr(a, "speler", (200, {"available": False, "first_run": True, "item": None})))
    staat(pg, "open")
    expect(pg.locator("[data-cijfers-fout]")).to_contain_text("Could not load")
    expect(pg.locator("[data-eerste]")).to_be_hidden()


# ---- kiezen en bewaren ----------------------------------------------------------
def test_kiezen_verandert_alleen_het_voorbeeld(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    expect(balk(pg)).to_be_hidden()
    badge = pg.locator("[data-voorbeeld] [data-vb-badge]")
    expect(badge).to_be_hidden()
    kies(pg, "banner_nacht")
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("banner_nacht")
    expect(badge).to_have_text("Preview · not saved yet")
    expect(balk(pg)).to_contain_text("1 change not saved")
    expect(balk(pg)).to_contain_text("stays as it is until you save")
    expect(pg.locator("[data-look] [data-cat='banner'] .mp-anders")).to_have_count(1)
    assert api.lichamen(KEUZE) == [] and api.lichamen(INSTEL) == []
    assert api.lichamen(VOORBEELD)[-1] == {"kaart": "profiel", "wijzig": {"banner": "banner_nacht"}}


def test_ongedaan_maken_bewaart_niets(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    balk(pg).locator("[data-ongedaan]").click()
    expect(balk(pg)).to_be_hidden()
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_have_text("Preview of profiel")
    assert api.lichamen(KEUZE) == []


def test_bewaren_stuurt_een_verzoek_per_onderdeel_en_zegt_pas_dan_saved(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    pg.locator("[data-look] [data-cat='titelachtergrond']").click()
    kies(pg, "titelachtergrond_goud")
    expect(balk(pg)).to_contain_text("2 changes not saved")
    bewaar(pg)
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved. Your card in Discord is updated.")
    expect(balk(pg)).to_be_hidden()
    assert api.lichamen(KEUZE) == [{"kaart": "profiel", "item_id": "banner_nacht"},
                                  {"kaart": "profiel", "item_id": "titelachtergrond_goud"}]
    expect(pg.locator("[data-look] [data-item='titelachtergrond_goud']")).to_contain_text("On your card now")


def test_twee_keer_klikken_bewaart_een_keer(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    pg.evaluate("() => { const k = document.querySelector('[data-balk] [data-bewaar]'); k.click(); k.click(); }")
    expect(balk(pg)).to_be_hidden()
    assert len(api.lichamen(KEUZE)) == 1


def test_snel_kiezen_vraagt_een_voorbeeld_voor_de_laatste_keuze(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    voor = len(api.lichamen(VOORBEELD))
    pg.evaluate("""() => { for (const id of ['banner_nacht', 'banner_claim'])
        document.querySelector(`[data-look] [data-item='${id}']`).click(); }""")
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("banner_claim")
    pg.wait_for_timeout(500)
    assert [b["wijzig"] for b in api.lichamen(VOORBEELD)[voor:]] == [{"banner": "banner_claim"}]


def test_een_gratis_te_claimen_look_zegt_dat_opslaan_hem_toevoegt(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    expect(pg.locator("[data-look] [data-item='banner_claim']")).to_contain_text("Free at your level")
    kies(pg, "banner_claim")
    expect(pg.locator("[data-claim]")).to_contain_text("Saving adds it to your collection")


def test_op_slot_is_te_passen_maar_nooit_te_bewaren(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    nog = pg.locator("[data-look] details.mp-slot")
    expect(nog).to_contain_text("3,000,000 shards")
    expect(nog).to_contain_text("Level 15")
    expect(nog).to_contain_text("+cardstyle")
    nog.locator("[data-item='banner_aether']").click()
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("banner_aether")
    expect(pg.locator("[data-voorbeeld] [data-vb-badge]")).to_contain_text("Trying it on")
    expect(balk(pg)).to_be_hidden()
    assert api.lichamen(KEUZE) == []


def test_premium_looks_staan_er_alleen_als_premium_aan_staat(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    expect(pg.locator("[data-look]")).not_to_contain_text("Vip Gold")
    expect(pg.locator("[data-look]")).not_to_contain_text("Cipher")
    pg2, _ = pagina(voor=lambda a: a.features.update(premium=True))
    staat(pg2, "open")
    kaart_klaar(pg2)
    expect(pg2.locator("[data-look] details.mp-slot")).to_contain_text("Vip Gold")


def test_terug_naar_de_gratis_look(pagina):
    def voor(a):
        a.toepassen("profiel", "banner_nacht")

    pg, api = pagina(voor=voor)
    staat(pg, "open")
    kaart_klaar(pg)
    pg.get_by_role("button", name="Back to the free look").click()
    expect(balk(pg)).to_contain_text("1 change not saved")
    bewaar(pg)
    expect(balk(pg)).to_be_hidden()
    assert api.lichamen(KEUZE) == [{"kaart": "profiel", "item_id": "banner_standaard"}]


def test_de_bankweergave_en_de_bankkaart_op_balance(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    pg.locator("[data-voorbeeld] [data-weergave='saldo']").click()
    expect(pg.locator("[data-look]")).to_contain_text("How your bank shows on +balance")
    pg.locator("[data-look] [data-modus='tegels']").click()
    kies(pg, "bankkaart_goud")
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("Preview of saldo bankkaart_goud")
    assert api.lichamen(VOORBEELD)[-1] == {"kaart": "saldo", "wijzig": {"bankkaart": "bankkaart_goud"}, "instellingen": {"bank_modus": "tegels"}}
    bewaar(pg)
    expect(balk(pg)).to_be_hidden()
    assert api.lichamen(KEUZE) == [{"kaart": "bank", "item_id": "bankkaart_goud"}]
    assert api.lichamen(INSTEL) == [{"deel": "bank_modus", "waarde": "tegels"}]


def test_een_weigering_houdt_de_wijziging_en_zegt_niet_saved(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    api.keuze_antwoord = fout("level_required", 409)
    bewaar(pg)
    expect(balk(pg)).to_contain_text("Banner (profile card): Your level is too low for that.")
    expect(balk(pg)).to_contain_text("1 change not saved")
    expect(pg.locator("[data-toasts]")).not_to_contain_text("Saved")


def test_een_429_stopt_de_rest(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    pg.locator("[data-look] [data-cat='titelachtergrond']").click()
    kies(pg, "titelachtergrond_goud")
    api.keuze_antwoord = fout("rate_limited", 429, retry_after=12)
    bewaar(pg)
    expect(balk(pg)).to_contain_text("Too many changes. Try again in 12 seconds.")
    assert len(api.lichamen(KEUZE)) == 1
    expect(balk(pg)).to_contain_text("2 changes not saved")


@pytest.mark.parametrize("aangekomen", [True, False], ids=["wel_aangekomen", "niet_aangekomen"])
def test_na_een_504_leest_de_pagina_eerst_opnieuw(pagina, aangekomen):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")

    def te_laat(body):
        if aangekomen:
            api.toepassen(body["kaart"], body["item_id"])
        return fout("bot_timeout", 504)

    api.keuze_antwoord = te_laat
    bewaar(pg)
    if aangekomen:
        expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
        expect(balk(pg)).to_be_hidden()
    else:
        expect(balk(pg)).to_contain_text("did not answer in time, so it was not saved")
        expect(balk(pg)).to_contain_text("1 change not saved")
        expect(pg.locator("[data-toasts]")).not_to_contain_text("Saved")


def test_een_verlopen_sessie_bij_het_opslaan_houdt_je_voorbeeld(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    api.keuze_antwoord = fout("unauthenticated", 401)
    bewaar(pg)
    expect(balk(pg)).to_contain_text("Your session has ended")
    expect(balk(pg).get_by_role("link", name="Log in again")).to_be_visible()
    expect(balk(pg).locator("[data-bewaar]")).to_be_disabled()
    api.keuze_antwoord = None
    pg.reload()
    staat(pg, "open")
    expect(balk(pg)).to_contain_text("We kept your unsaved preview")
    expect(balk(pg)).to_contain_text("1 change not saved")
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("banner_nacht")
    bewaar(pg)
    expect(balk(pg)).to_be_hidden()


def test_is_de_bot_weg_dan_kun_je_kiezen_maar_niet_opslaan(pagina):
    pg, api = pagina(voor=lambda a: a.vast.update({VOORBEELD: fout("bot_unavailable", 503)}))
    staat(pg, "open")
    expect(pg.locator("[data-voorbeeld] [data-vb-status]")).to_contain_text("paused while Bucky restarts")
    kies(pg, "banner_nacht")
    expect(balk(pg)).to_contain_text("1 change not saved")
    expect(balk(pg)).to_contain_text("Saving is paused while Bucky restarts")
    expect(balk(pg).locator("[data-bewaar]")).to_be_disabled()


def test_te_veel_voorbeelden_telt_af(pagina):
    pg, _ = pagina(voor=lambda a: a.vast.update({VOORBEELD: fout("rate_limited", 429, retry_after=30)}))
    staat(pg, "open")
    expect(pg.locator("[data-voorbeeld] [data-vb-status]")).to_contain_text(re.compile(r"updates again in \d+ seconds"))


def test_een_storing_bij_je_kaart_heeft_een_retry(pagina):
    pg, api = pagina(voor=lambda a: a.vast.update({"/api/v1/me/kaart": fout("bot_unavailable", 503)}))
    staat(pg, "open")
    melding = pg.locator("[data-kaart-melding]")
    expect(melding.get_by_role("alert")).to_be_visible()
    expect(pg.locator("[data-vak='cards']")).to_be_hidden()
    api.vast.clear()
    melding.get_by_role("button", name="Retry").click()
    kaart_klaar(pg)


def test_zonder_profiel_zegt_de_pagina_dat_je_eerst_moet_spelen(pagina):
    pg, _ = pagina(voor=lambda a: a.vast.update({"/api/v1/me/kaart": fout("no_profile", 404)}))
    staat(pg, "open")
    expect(pg.locator("[data-kaart-melding]")).to_contain_text("Play once in Discord first")


def test_een_kaartsessie_die_niet_meer_geldt_vraagt_opnieuw_in_te_loggen(pagina):
    pg, _ = pagina(voor=lambda a: a.vast.update({"/api/v1/me/kaart": fout("unauthenticated", 401)}))
    staat(pg, "uitgelogd")


# ---- wat je profiel toont en de herinneringen ----------------------------------------
def test_titel_achievements_statistieken_en_zichtbaarheid_opslaan(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    blok = vak(pg, "inhoud")
    expect(blok).to_contain_text("2 of 44 earned")
    blok.get_by_label("Title").select_option("keeper")
    blok.get_by_role("button", name="Remove First Vote").click()
    blok.get_by_label("Add to achievements on your card").select_option("a3")
    blok.get_by_label("Add to statistics").select_option("s2")
    blok.get_by_role("switch", name=re.compile("Net worth")).uncheck()
    expect(balk(pg)).to_contain_text("4 changes not saved")
    assert api.lichamen(INSTEL) == []
    expect(pg.locator("[data-kort='inhoud']")).to_have_text("Vault Keeper · 1 achievement · 2 statistics")
    bewaar(pg)
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    expect(balk(pg)).to_be_hidden()
    verstuurd = {b["deel"]: b["waarde"] for b in api.lichamen(INSTEL)}
    assert verstuurd == {"titel": "keeper", "achievements": ["a3"], "statistieken": ["s1", "s2"],
                         "zichtbaar": ["stack", "range", "achievements", "counters"]}
    assert api.lichamen(KEUZE) == []


def test_drie_achievements_is_het_maximum(pagina):
    pg, _ = pagina(voor=lambda a: a.inst["achievements"].update(getoond=["a1", "a2", "a3"]))
    staat(pg, "open")
    kaart_klaar(pg)
    blok = vak(pg, "inhoud")
    expect(blok.get_by_label("Add to achievements on your card")).to_have_count(0)
    expect(blok).to_contain_text("3 of 3. Remove one to pick another.")


def test_een_voorbeeld_van_het_profiel_gaat_over_wat_je_nog_niet_bewaarde(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    vak(pg, "inhoud").get_by_label("Title").select_option("")
    pg.wait_for_function("() => true")
    expect(pg.locator("[data-voorbeeld] [data-vb-badge]")).to_be_visible()
    pg.wait_for_timeout(600)
    assert api.lichamen(VOORBEELD)[-1] == {"kaart": "profiel", "wijzig": {}, "instellingen": {"titel": ""}}


def test_herinneringen_sturen_alleen_wat_veranderde(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    blok = vak(pg, "herinneringen")
    expect(blok).to_contain_text("Weekly bounty: you are on the list")
    blok.get_by_role("switch", name=re.compile("Work reminder")).check()
    expect(balk(pg)).to_contain_text("Nothing changes in Discord until you save.")
    bewaar(pg)
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved.")
    assert api.lichamen(INSTEL) == [{"deel": "herinneringen", "waarde": {"work": True}}]
    expect(pg.locator("[data-kort='herinneringen']")).to_have_text("All on")


def test_een_niet_verdiende_titel_blijft_onbewaard_met_de_reden(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    vak(pg, "inhoud").get_by_label("Title").select_option("keeper")
    api.vast[INSTEL] = fout("not_earned", 409)
    bewaar(pg)
    expect(balk(pg)).to_contain_text("Title: You have not earned that yet.")
    expect(balk(pg)).to_contain_text("1 change not saved")


def test_lukken_de_instellingen_niet_dan_werkt_de_kaart_gewoon(pagina):
    pg, api = pagina(voor=lambda a: a.vast.update({INSTEL: fout("bot_unavailable", 503)}))
    staat(pg, "open")
    kaart_klaar(pg)
    blok = vak(pg, "inhoud")
    expect(blok.get_by_role("alert")).to_be_visible()
    api.vast.clear()
    blok.get_by_role("button", name="Retry").click()
    expect(vak(pg, "inhoud").get_by_label("Title")).to_be_visible()


# ---- herstel na de review (31-12-2026) --------------------------------------------
CLASSIC_ZIN = "You use the Classic style, so Discord shows text only. Change it with +cardstyle."


def _toast(pg):
    return pg.locator("[data-toasts]")


def test_bij_classic_zegt_het_voorbeeld_dat_discord_alleen_tekst_toont(pagina):
    pg, _ = pagina(voor=lambda a: a.staat.update(classic={"profiel": False, "saldo": True}))
    staat(pg, "open")
    kaart_klaar(pg)
    vb = pg.locator("[data-voorbeeld]")
    zin = vb.locator("[data-vb-classic]")
    expect(zin).to_be_hidden()
    expect(vb).to_contain_text("As Discord shows it")
    vb.locator("[data-weergave='saldo']").click()
    expect(zin).to_be_visible()
    expect(zin).to_have_text(CLASSIC_ZIN)
    expect(vb).not_to_contain_text("As Discord shows it")     # het plaatje is dan niet wat Discord toont
    vb.locator("[data-weergave='profiel']").click()
    expect(zin).to_be_hidden()
    expect(vb).to_contain_text("As Discord shows it")


@pytest.mark.parametrize("classic,doe,melding", [
    ({"profiel": True, "saldo": False}, "look", "Saved. You use the Classic style, so Discord shows text only."),
    ({"profiel": False, "saldo": True}, "bankkaart", "Saved. You use the Classic style, so Discord shows text only."),
    ({"profiel": True, "saldo": False}, "titel", "Saved. Your card in Discord is updated."),   # de titel staat ook als tekst
    ({"profiel": False, "saldo": True}, "look", "Saved. Your card in Discord is updated."),    # Classic op de andere kaart
], ids=["look", "bankkaart", "titel", "andere-kaart"])
def test_na_bewaren_belooft_de_melding_bij_classic_niet_meer_dan_discord_toont(pagina, classic, doe, melding):
    pg, _ = pagina(voor=lambda a: a.staat.update(classic=classic))
    staat(pg, "open")
    kaart_klaar(pg)
    if doe == "look":
        kies(pg, "banner_nacht")
    elif doe == "bankkaart":
        pg.locator("[data-voorbeeld] [data-weergave='saldo']").click()
        kies(pg, "bankkaart_goud")
    else:
        vak(pg, "inhoud").get_by_label("Title").select_option("keeper")
    bewaar(pg)
    expect(balk(pg)).to_be_hidden()
    expect(_toast(pg)).to_contain_text(melding)


def test_een_bankkaart_bij_plain_text_zegt_dat_hij_niet_te_zien_is(pagina):
    pg, _ = pagina(voor=lambda a: (a.staat.update(bank_modus="tekst"), a.inst.update(bank_modus="tekst")))
    staat(pg, "open")
    kaart_klaar(pg)
    pg.locator("[data-voorbeeld] [data-weergave='saldo']").click()
    zin = pg.locator("[data-look] [data-bank-tekst]")
    expect(zin).to_have_text("Your bank shows as plain text, so this card is not visible yet. Pick Bank card above.")
    kies(pg, "bankkaart_goud")
    expect(zin).to_be_visible()
    pg.locator("[data-look] [data-modus='plaat']").click()
    expect(zin).to_have_count(0)
    pg.locator("[data-look] [data-modus='tekst']").click()
    expect(zin).to_be_visible()
    pg.locator("[data-look] [data-cat='bankbanner']").click()        # alleen bij de bankkaart zelf
    expect(zin).to_have_count(0)


def test_zonder_instellingen_wijst_de_zin_niet_naar_een_keuze_die_er_niet_staat(pagina):
    pg, _ = pagina(voor=lambda a: (a.staat.update(bank_modus="tekst"),
                                   a.vast.update({INSTEL: fout("bot_unavailable", 503)})))
    staat(pg, "open")
    kaart_klaar(pg)
    pg.locator("[data-voorbeeld] [data-weergave='saldo']").click()
    expect(pg.locator("[data-look] [data-bank-tekst]")).to_have_text(
        "Your bank shows as plain text, so this card is not visible yet. Change it with +cardstyle.")


def test_net_worth_verbergen_noemt_ook_balance(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    rij = vak(pg, "inhoud").locator(".mp-schakel", has_text="Net worth")
    expect(rij).to_contain_text("Still shown on +balance and the leaderboard")


#: Het element met de focus en hoeveel pixels ervan onder de balk liggen; None als het er vrij van ligt (of in de balk zit).
_BEDEKT = r"""() => {
  const a = document.activeElement, balk = document.querySelector('[data-balk]');
  if (!a || a === document.body || balk.hidden || balk.contains(a)) return null;
  const r = a.getBoundingClientRect(), b = balk.getBoundingClientRect();
  if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top + 1 || r.top >= b.bottom) return null;
  const naam = (a.textContent || a.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  return [a.tagName, naam, Math.round(Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top))];
}"""


@pytest.mark.parametrize("width,height", [(390, 844), (320, 568), (1440, 700)], ids=["390", "320", "1440"])
def test_met_de_balk_komt_de_toetsenbordfocus_er_niet_achter(pagina, width, height):
    pg, _ = pagina(width=width, height=height, voor=lambda a: a.bewaar_aan(**{"personalisation.accent": "moss"}))
    staat(pg, "open")
    kaart_klaar(pg)
    for naam in ("inhoud", "herinneringen", "vm", "privacy"):
        vak(pg, naam)
    slot = pg.locator("[data-look] details.mp-slot")
    if not slot.evaluate("e => e.open"):
        slot.locator(":scope > summary").click()
    kies(pg, "banner_nacht")
    expect(balk(pg)).to_be_visible()
    expect(vak(pg, "vm").get_by_role("button", name="Save VM settings")).to_be_visible()
    pg.locator(".skip").focus()
    bedekt, gezien = [], 0
    for toets in ("Tab", "Shift+Tab"):               # heen tot voorbij de voet, en terug
        for _ in range(250):
            pg.keyboard.press(toets)
            if pg.evaluate("document.activeElement === document.body || document.activeElement.matches('.skip')"):
                break
            gezien += 1
            mis = pg.evaluate(_BEDEKT)
            if mis:
                bedekt.append([toets, *mis])
    assert gezien > 60 and bedekt == [], bedekt


# ---- de telefoon ----------------------------------------------------------------
def test_op_een_telefoon_is_het_voorbeeld_een_blad_dat_dicht_gaat_met_escape(pagina):
    pg, _ = pagina(width=390, height=844)
    staat(pg, "open")
    kaart_klaar(pg)
    knop = pg.locator("[data-voorbeeld-open]")
    pg.wait_for_timeout(300)
    expect(knop).to_be_hidden()                                  # het voorbeeld staat in beeld: geen knop eroverheen
    pg.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    expect(knop).to_be_visible()
    knop.click()
    blad = pg.locator("[data-blad]")
    expect(blad).to_be_visible()
    expect(blad.locator("[data-vb-kaart]")).to_contain_text("Preview of")
    pg.keyboard.press("Escape")
    expect(blad).to_be_hidden()
    kies(pg, "banner_nacht")
    balk(pg).locator("[data-balk-voorbeeld]").click()
    expect(blad.locator("[data-blad-status]")).to_contain_text("until you save")
    blad.locator("[data-bewaar]").click()
    expect(blad).to_be_hidden()


# ---- VM: toestemming ---------------------------------------------------------
def test_vm_dicht_is_dicht_en_vraagt_niets(pagina):
    pg, api = pagina(voor=lambda a: a.features.update(vm_pagina=False))
    staat(pg, "open")
    expect(vak(pg, "vm")).to_contain_text("not open yet")
    expect(vak(pg, "privacy")).to_contain_text("not open yet, so there is nothing")
    assert api.vm_verzoeken() == []


def test_vm_vraagt_toestemming_en_leeftijd_voor_het_bewaren(pagina):
    pg, api = pagina()
    staat(pg, "open")
    v = vak(pg, "vm")
    expect(v).to_contain_text("We save the files and folders you make or change")
    knop = v.get_by_role("button", name="Save my workstation")
    knop.click()
    expect(v).to_contain_text("Tick the box first")
    assert api.naar("/api/vm/storage", "PUT") == []
    v.get_by_role("checkbox", name="I am 16 or older").check()
    knop.click()
    expect(v.get_by_role("button", name="Save VM settings")).to_be_visible()
    (methode, query, body), = api.naar("/api/vm/storage", "PUT")
    assert parse_qs(query) == {"user_id": ["42"]}
    assert body == {"save": True, "text_version": "2026-12-29", "age_16": True}


def test_vm_onder_zestien_mag_niet_bewaren_maar_wel_lezen(pagina):
    pg, _ = pagina(voor=lambda a: setattr(a, "opslag", (200, {"saving": False, "can_save": False, "age_answered": True, "text_version": "2026-12-29"})))
    staat(pg, "open")
    v = vak(pg, "vm")
    expect(v).to_contain_text("aged 16 or older")
    expect(v.get_by_role("button", name="Save my workstation")).to_have_count(0)


def test_vm_toont_de_server_als_die_het_bewaren_weigert(pagina):
    pg, api = pagina()
    staat(pg, "open")
    v = vak(pg, "vm")
    v.get_by_role("checkbox", name="I am 16 or older").check()

    def put_weigert(r):
        if r.request.method == "PUT":
            return r.fulfill(status=403, content_type="application/json", body=json.dumps({"error": "Saving is for players aged 16 or older."}),
                             headers={"access-control-allow-origin": api.origin, "access-control-allow-credentials": "true"})
        return api.route(r)

    pg.route("**/api/vm/storage**", put_weigert)
    v.get_by_role("button", name="Save my workstation").click()
    expect(v).to_contain_text("Saving is for players aged 16 or older.")


# ---- VM: instellingen --------------------------------------------------------
def _vm(pagina, **s):
    pg, api = pagina(voor=lambda a: a.bewaar_aan(**s))
    staat(pg, "open")
    expect(vak(pg, "vm").get_by_role("button", name="Save VM settings")).to_be_visible()
    return pg, api


def test_vm_toont_de_huidige_waarden_en_de_standaarden(pagina):
    pg, _ = _vm(pagina, **{"personalisation.accent": "moss", "account.device_name": "calm-otter"})
    v = pg.locator("[data-vak='vm']")
    assert v.get_by_label("Background").input_value() == "crystal"
    assert v.get_by_role("radio", name="Dark").is_checked()
    assert v.get_by_role("radio", name="Moss").is_checked()
    assert v.get_by_label("First word").input_value() == "calm"
    assert v.get_by_label("Second word").input_value() == "otter"
    expect(pg.locator("[data-kort='vm']")).to_have_text("Crimson crystals, Moss, calm-otter")


def test_vm_bewaart_alleen_wat_veranderde(pagina):
    pg, api = _vm(pagina)
    v = pg.locator("[data-vak='vm']")
    v.get_by_label("Background").select_option("ember")
    v.get_by_role("radio", name="Light").check()
    v.get_by_role("button", name="Save VM settings").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    (methode, query, body), = api.naar("/api/vm/settings", "PATCH")
    assert parse_qs(query) == {"user_id": ["42"]}
    assert body == {"set": {"personalisation.wallpaper": "ember", "personalisation.mode": "light"}}


def test_vm_zonder_wijziging_stuurt_niets(pagina):
    pg, api = _vm(pagina)
    pg.get_by_role("button", name="Save VM settings").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Nothing to save")
    assert api.naar("/api/vm/settings", "PATCH") == []


def test_vm_laat_een_eigen_kleur_met_rust(pagina):
    pg, api = _vm(pagina, **{"personalisation.wallpaper": "g:#000000,#FFFFFF,90"})
    v = pg.locator("[data-vak='vm']")
    assert v.get_by_label("Background").input_value() == "g:#000000,#FFFFFF,90"
    v.get_by_role("radio", name="Azure").check()
    v.get_by_role("button", name="Save VM settings").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    (_, _, body), = api.naar("/api/vm/settings", "PATCH")
    assert body == {"set": {"personalisation.accent": "azure"}}


def test_vm_bewaart_de_computernaam_als_twee_woorden(pagina):
    pg, api = _vm(pagina)
    v = pg.locator("[data-vak='vm']")
    v.get_by_label("First word").select_option("brisk")
    v.get_by_label("Second word").select_option("comet")
    expect(v).to_contain_text("brisk-comet")
    v.get_by_role("button", name="Save VM settings").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    (_, _, body), = api.naar("/api/vm/settings", "PATCH")
    assert body == {"set": {"account.device_name": "brisk-comet"}}


def test_vm_toont_de_fout_van_de_server(pagina):
    pg, api = _vm(pagina)
    api.patch = (400, {"error": "That value is not possible for this setting.", "code": "bad_setting"})
    v = pg.locator("[data-vak='vm']")
    v.get_by_role("radio", name="Light").check()
    v.get_by_role("button", name="Save VM settings").click()
    expect(v.locator("[role='alert']")).to_contain_text("That value is not possible")


def test_vm_reset_vraagt_eerst_en_zet_dan_alles_terug(pagina):
    pg, api = _vm(pagina, **{"personalisation.accent": "moss", "system.timezone": "UTC"})
    v = pg.locator("[data-vak='vm']")
    v.get_by_role("button", name="Reset settings").click()
    venster = pg.locator("[data-venster]")
    expect(venster).to_be_visible()
    expect(venster).to_contain_text("files stay")
    venster.get_by_role("button", name="Cancel").click()
    assert api.naar("/api/vm/settings", "PATCH") == []
    v.get_by_role("button", name="Reset settings").click()
    venster.get_by_role("button", name="Reset settings").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("standard again")
    (_, _, body), = api.naar("/api/vm/settings", "PATCH")
    assert sorted(body["unset"]) == ["personalisation.accent", "system.timezone"] and "set" not in body
    assert v.get_by_role("radio", name="Crimson").is_checked()


def test_vm_download_bevat_de_instellingen_van_dit_apparaat(pagina):
    pg, api = _vm(pagina, **{"personalisation.accent": "moss"})
    pg.evaluate("localStorage.setItem('bucky.vm.device.v1', JSON.stringify({v: 1, s: {'personalisation.text_size': 'l'}}))")
    # Geen echte download: na een download komt browser.close() van Playwright op deze machine niet meer terug. We vangen
    # af wat de pagina aanbiedt: de naam van de link en de inhoud van het blob.
    pg.evaluate("""() => {
        const maak = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (blob) => { window.__blob = blob; return maak(blob); };
        HTMLAnchorElement.prototype.click = function () { window.__naam = this.download; };
    }""")
    vak(pg, "privacy").get_by_role("button", name="Download my VM data").click()
    pg.wait_for_function("() => window.__naam")
    assert pg.evaluate("window.__naam") == "bucky-vm-data.json"
    data = json.loads(pg.evaluate("window.__blob.text()"))
    assert data["settings"] == {"personalisation.accent": "moss"}
    assert data["this_device"] == {"personalisation.text_size": "l"}


def _wis(pg):
    vak(pg, "privacy").get_by_role("button", name="Delete my VM data").click()
    pg.locator("[data-venster]").get_by_role("button", name="Delete it all").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("deleted")


def test_vm_wissen_vraagt_eerst_en_brengt_je_terug_bij_de_keuze(pagina):
    pg, api = _vm(pagina, **{"personalisation.accent": "moss"})
    blok = vak(pg, "privacy")
    blok.get_by_role("button", name="Delete my VM data").click()
    venster = pg.locator("[data-venster]")
    expect(venster).to_contain_text("no way back")
    venster.get_by_role("button", name="Keep it").click()
    assert api.naar("/api/vm/storage", "DELETE") == []
    _wis(pg)
    expect(blok.get_by_role("heading", name="Your VM data")).to_be_focused()
    expect(vak(pg, "vm").get_by_role("button", name="Save my workstation")).to_be_visible()
    assert len(api.naar("/api/vm/storage", "DELETE")) == 1


def test_wissen_haalt_ook_de_instellingen_van_dit_apparaat_weg(pagina):
    pg, _ = _vm(pagina)
    pg.evaluate("localStorage.setItem('bucky.vm.device.v1', JSON.stringify({v: 1, s: {'personalisation.text_size': 'l'}}))")
    _wis(pg)
    assert pg.evaluate("localStorage.getItem('bucky.vm.device.v1')") is None


def test_wissen_op_deze_pagina_hoort_een_open_vm_tab_ook_als_er_niets_in_de_browser_stond(pagina):
    """Anders zet die tab bij het volgende verslepen zijn vensterplekken terug (vm/shell/opslag.js leest `gewist`)."""
    pg, _ = _vm(pagina)
    ander = pg.context.new_page()
    ander.goto(pg.url.split("#")[0].replace("profile.html", "site-version.json"))
    ander.evaluate("() => { window.gehoord = []; addEventListener('storage', (e) => { if (e.key === 'bucky.vm.device.v1') window.gehoord.push(e.newValue); }); }")
    _wis(pg)
    ander.wait_for_function("() => window.gehoord.length === 2")
    eerst, daarna = ander.evaluate("() => window.gehoord")
    assert json.loads(eerst)["gewist"] and json.loads(eerst)["s"] == {} and daarna is None


def test_privacy_noemt_alles_wat_bewaard_wordt_en_wat_de_termijn_telt(pagina):
    pg, _ = _vm(pagina)
    blok = vak(pg, "privacy")
    for zin in ("No other player", "that you said you are 16 or older", "when you last opened the VM", "12 months without opening the VM",
                "level, shards and bank to anyone who opens your profile"):
        expect(blok).to_contain_text(zin)
    assert blok.get_by_role("link", name="Privacy Policy").get_attribute("href").endswith("v3/privacy.html")
    expect(blok.get_by_role("button", name="Download my VM data")).to_be_visible()


def test_een_verlopen_sessie_tijdens_het_bewaren_vraagt_opnieuw_in_te_loggen(pagina):
    pg, api = _vm(pagina)
    api.patch = (401, {"error": "Log in to continue.", "code": "unauthenticated"})
    v = pg.locator("[data-vak='vm']")
    v.get_by_role("radio", name="Light").check()
    v.get_by_role("button", name="Save VM settings").click()
    staat(pg, "uitgelogd")


def test_een_andere_login_in_een_ander_tabblad_wordt_uitgelegd(pagina):
    pg, api = _vm(pagina)
    api.patch = (400, {"error": "This works on your own account; 'user_id' can only point to you."})
    v = pg.locator("[data-vak='vm']")
    v.get_by_role("radio", name="Light").check()
    v.get_by_role("button", name="Save VM settings").click()
    expect(v.locator("[role='alert']")).to_have_text("You are signed in as someone else. Reload the page.")


def test_na_toestemmen_en_herstellen_staat_de_focus_op_de_kop(pagina):
    pg, api = pagina()
    staat(pg, "open")
    v = vak(pg, "vm")
    v.get_by_role("checkbox", name="I am 16 or older").check()
    v.get_by_role("button", name="Save my workstation").click()
    expect(pg.locator("#h-vm")).to_be_focused()
    api.instellingen = {"v": 1, "saving": True, "s": {"personalisation.accent": "moss"}}
    pg.reload()
    staat(pg, "open")
    v = vak(pg, "vm")
    v.get_by_role("button", name="Reset settings").click()
    pg.locator("[data-venster]").get_by_role("button", name="Reset settings").click()
    expect(pg.locator("#h-vm")).to_be_focused()


# ---- geen antwoord is niet hetzelfde als niets bewaard (M1 uit de review) ------
NIET_GEKEKEN = "Could not check what Bucky keeps for your VM."
STORINGEN = {
    "503": lambda a: setattr(a, "opslag", (503, {"error": "Bucky is restarting."})),
    "429": lambda a: setattr(a, "opslag", (429, {"error": "Too many requests."})),
    "geen_verbinding": lambda a: a.fail.add("/api/vm/storage"),
    "onleesbaar": lambda a: setattr(a, "opslag", (200, {})),
}


@pytest.mark.parametrize("storing", sorted(STORINGEN))
def test_bij_een_storing_zegt_privacy_dat_het_niet_kon_kijken(pagina, storing):
    pg, api = pagina(voor=STORINGEN[storing])
    staat(pg, "open")
    blok = vak(pg, "privacy").locator("[data-gegevens]")
    expect(blok).to_contain_text(NIET_GEKEKEN)
    expect(blok).not_to_contain_text("keeps nothing")
    expect(vak(pg, "vm")).to_contain_text("Could not check what is saved for you.")
    # de server is terug: Retry brengt de knoppen terug
    api.fail.clear()
    api.bewaar_aan()
    blok.get_by_role("button", name="Retry").click()
    expect(blok.get_by_role("button", name="Download my VM data")).to_be_visible()
    expect(blok.get_by_role("button", name="Delete my VM data")).to_be_visible()
    assert pg.errors == []


def test_lukt_het_kijken_na_het_aanzetten_niet_dan_staat_er_niet_dat_er_niets_is(pagina):
    pg, api = pagina()
    staat(pg, "open")
    v = vak(pg, "vm")
    v.get_by_role("checkbox", name="I am 16 or older").check()

    def get_weg(r):
        return r.abort() if r.request.method == "GET" else api.route(r)

    pg.route("**/api/vm/storage**", get_weg)
    v.get_by_role("button", name="Save my workstation").click()
    blok = vak(pg, "privacy").locator("[data-gegevens]")
    expect(blok).to_contain_text(NIET_GEKEKEN)
    expect(blok).not_to_contain_text("keeps nothing")


# ---- oude ankers, breedtes, netheid -------------------------------------------
@pytest.mark.parametrize("anker,naam", [("#cards", "cards"), ("#vm", "vm"), ("#privacy", "privacy")])
def test_een_oud_anker_opent_zijn_groep(pagina, anker, naam):
    pg, _ = pagina(PAGE + anker)
    staat(pg, "open")
    expect(pg.locator(f"[data-vak='{naam}']")).to_have_js_property("open", True)


def test_een_anker_dat_geen_groep_is_verandert_niets(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    voor = pg.evaluate("[...document.querySelectorAll('details.mp-vak')].map((d) => d.open)")
    for anker in ("main", "top"):
        pg.evaluate("a => { location.hash = a; }", anker)
        pg.wait_for_timeout(100)
        assert pg.evaluate("[...document.querySelectorAll('details.mp-vak')].map((d) => d.open)") == voor


_TE_KLEIN = """[...document.querySelectorAll('main a[href], main button, main select, main summary, main input, main label:has(input)')]
  .filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'inline' && !e.closest('[hidden]'))
  .map((e) => { if (e.matches('input[type=radio], input[type=checkbox]')) return null;
      const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), (e.textContent || e.id).trim().slice(0, 30)]; })
  .filter((x) => x && (x[1] < 44 || x[0] < 44))"""


@pytest.mark.parametrize("width,height", WIDTHS, ids=[str(w) for w, _ in WIDTHS])
@pytest.mark.parametrize("thema", ["licht", "donker"])
def test_knoppen_zijn_groot_genoeg_en_niets_scrollt_zijwaarts(pagina, width, height, thema):
    pg, api = pagina(width=width, height=height, thema=thema, voor=lambda a: a.bewaar_aan(**{"personalisation.accent": "moss"}))
    staat(pg, "open")
    kaart_klaar(pg)

    def meet(waar):
        pg.wait_for_timeout(100)
        assert pg.evaluate(_TE_KLEIN) == [], (waar, pg.evaluate(_TE_KLEIN))
        assert pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)") == width, waar

    nog = pg.locator("[data-look] details.mp-slot")
    if not nog.evaluate("e => e.open"):
        nog.locator(":scope > summary").click()
    meet("kaart")
    for naam in ("inhoud", "herinneringen", "vm", "privacy"):
        vak(pg, naam)
        meet(naam)
    pg.locator("[data-look] [data-item='banner_nacht']").click()
    meet("met de balk")
    pg.locator("[data-look] [data-item='banner_nacht']").scroll_into_view_if_needed()
    assert pg.evaluate("window.__csp") == []
    assert api.buiten == [] and pg.errors == []


# ---- de ingangen -------------------------------------------------------------
def test_met_de_vlag_aan_heet_my_cards_my_profile_in_het_dashboard(pagina):
    pg, _ = pagina("/v3/dashboard.html?site=v3")
    link = pg.locator(".nav-links a", has_text="My Profile")
    expect(link).to_have_count(1)
    assert urlsplit(link.get_attribute("href")).path == "/profile.html"
    expect(pg.locator(".nav-links a", has_text="My Cards")).to_have_count(0)
    pijl = pg.locator(".dash-profile-go")
    expect(pijl).to_be_visible()
    assert pijl.get_attribute("aria-label") == "Open My Profile" and pijl.get_attribute("href").endswith("/profile.html")


def test_de_ingang_komt_ook_als_alleen_my_profile_aan_staat(pagina):
    pg, _ = pagina("/v3/dashboard.html?site=v3", voor=lambda a: a.features.update(kaart_editor=False))
    expect(pg.locator(".nav-links a", has_text="My Profile")).to_be_visible()


@pytest.mark.parametrize("url", ["/v2/changelog.html", "/dashboard.html?site=v1"])
def test_ook_de_v1_balk_en_het_v2_menu_heten_dan_my_profile(pagina, url):
    pg, _ = pagina(url, voor=lambda a: setattr(a, "versie", "v2"))
    links = pg.locator("a", has_text="My Profile")
    expect(links.first).to_be_attached()
    assert all(urlsplit(a.get_attribute("href")).path == "/profile.html" for a in links.all())
    expect(pg.locator("a", has_text="My cards")).to_have_count(0)


@pytest.mark.parametrize("url", ["/v2/changelog.html", "/dashboard.html?site=v1"])
def test_met_de_vlag_uit_blijft_my_cards_zoals_het_was(pagina, url):
    def voor(a):
        a.versie = "v2"
        a.features.update(my_profile=False)

    pg, _ = pagina(url, voor=voor)
    expect(pg.locator("a", has_text="My cards").first).to_be_attached()
    expect(pg.locator("a", has_text="My Profile")).to_have_count(0)
    assert urlsplit(pg.locator("a", has_text="My cards").first.get_attribute("href")).path.endswith("cards.html")


# ---- uit de kaarteditor meegekomen (v2/cards.html, 11-11 tot 30-12-2026) --------------------------------------
def _voorbeeld(opbouw, **platen):
    alle = {n: None for n in ("banner", "divider", "embleem", "plaquette", "bank", "tegels", "profiel", "blokken")}
    alle.update(platen)
    return 200, {"ok": True, "data": {"accent": "#F35168", "rand": None, "platen": alle, "tekst": {"bank_regels": False},
                                      "opbouw": {"accent": "#F35168", "onderdelen": opbouw}}}


def _media(naam, alt=""):
    return {"type": "media", "plaat": f"plaat:{naam}", "alt": alt}


def _url(teken):
    return f"{API_URL}/kaart/plaat/{teken * 40}.webp"


def test_een_verborgen_item_dat_je_bezit_staat_er_als_owned(pagina):
    def voor(a):
        a.staat["verborgen_bezit"] = [_item("banner_oud", "Old Legend", "banner", "profiel")]

    pg, _ = pagina(voor=voor)
    staat(pg, "open")
    kaart_klaar(pg)
    expect(pg.locator("[data-look] [data-item='banner_oud']")).to_contain_text("Owned")


def test_een_bewaarde_keuze_die_niet_getoond_wordt_krijgt_een_melding(pagina):
    def voor(a):
        a.staat["per_kaart"]["profiel"]["gekozen"] = {"banner": "banner_vip"}

    pg, _ = pagina(voor=voor)
    staat(pg, "open")
    kaart_klaar(pg)
    expect(pg.locator("[data-niet-getoond]")).to_have_text(
        "Saved, but not shown right now. Shown again when your Benefactor tier is active.")


def test_de_platen_van_de_bot_komen_in_het_voorbeeld_en_persoonlijke_krijgen_de_api_basis(pagina):
    antwoord = _voorbeeld([_media("banner", "Banner"), _media("embleem", "Your avatar")],
                          banner={"url": _url("b"), "beweegt": False},
                          embleem={"url": f"/api/v1/me/kaart/preview/{HASH}", "beweegt": False})
    pg, api = pagina(voor=lambda a: a.vast.update({VOORBEELD: antwoord}))
    staat(pg, "open")
    beelden = pg.locator("[data-voorbeeld] .kc-dc img.kc-dc-media")
    expect(beelden).to_have_count(2)
    srcs = beelden.evaluate_all("els => els.map(e => e.src)")
    assert srcs == [_url("b"), f"{API_URL}/api/v1/me/kaart/preview/{HASH}"]
    assert api.buiten == [] and pg.evaluate("window.__csp") == []


def test_een_url_van_een_vreemde_host_of_een_slecht_pad_wordt_niet_geladen(pagina):
    antwoord = _voorbeeld(
        [_media(n) for n in ("banner", "divider", "embleem", "plaquette", "bank", "tegels", "profiel")] + [{"type": "tekst", "tekst": "klaar"}],
        banner={"url": "https://evil.example/kaart/plaat/x.webp", "beweegt": False},
        divider={"url": "http://api.buckybot.app/kaart/plaat/" + "d" * 40 + ".webp", "beweegt": False},
        embleem={"url": "javascript:alert(1)", "beweegt": False},
        plaquette={"url": "https://api.buckybot.app.evil.example/kaart/plaat/p.webp", "beweegt": False},
        bank={"url": "https://user:pw@api.buckybot.app/kaart/plaat/" + "e" * 40 + ".webp", "beweegt": False},
        tegels={"url": "/api/v1/me/kaart/preview/../../etc/passwd", "beweegt": False},
        profiel={"url": "/api/v1/me/kaart/preview/ABC", "beweegt": False})
    pg, api = pagina(voor=lambda a: a.vast.update({VOORBEELD: antwoord}))
    staat(pg, "open")
    expect(pg.locator("[data-voorbeeld] .kc-dc")).to_contain_text("klaar")
    pg.wait_for_timeout(300)
    assert api.buiten == [] and api.plaatverzoeken == [], (api.buiten, api.plaatverzoeken)
    assert pg.locator("[data-voorbeeld] .kc-dc img").count() == 0


def test_een_401_op_een_voorbeeld_toont_de_sessiemelding(pagina):
    pg, _ = pagina(voor=lambda a: a.vast.update({VOORBEELD: fout("unauthenticated", 401)}))
    staat(pg, "open")
    expect(balk(pg)).to_contain_text("Your session has ended")
    expect(balk(pg).get_by_role("link", name="Log in again")).to_be_visible()


def test_hoogstens_een_voorbeeld_tegelijk(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    api.wacht.add(VOORBEELD)
    n = len(api.lichamen(VOORBEELD))
    kies(pg, "banner_nacht")
    pg.wait_for_timeout(600)
    assert len(api.lichamen(VOORBEELD)) == n + 1
    kies(pg, "banner_claim")
    pg.wait_for_timeout(600)
    assert len(api.lichamen(VOORBEELD)) == n + 1, "er loopt er al een: de tweede wacht"
    api.wacht.clear()
    api.vrij(_voorbeeld([{"type": "tekst", "tekst": "oud"}]))
    expect(pg.locator("[data-voorbeeld] [data-vb-kaart]")).to_contain_text("banner_claim")
    assert len(api.lichamen(VOORBEELD)) == n + 2
    assert api.lichamen(VOORBEELD)[-1]["wijzig"] == {"banner": "banner_claim"}


def test_elke_aanroep_gaat_zonder_authorization_en_er_gaat_nooit_een_user_id_mee(pagina):
    pg, api = pagina()
    staat(pg, "open")
    kaart_klaar(pg)
    kies(pg, "banner_nacht")
    vak(pg, "inhoud").get_by_label("Title").select_option("keeper")
    bewaar(pg)
    expect(balk(pg)).to_be_hidden()
    for _, pad, query, body in api.verzoeken:
        if pad.startswith("/api/v1/"):
            assert query == "" and "user_id" not in json.dumps(body) and "uid" not in json.dumps(body), (pad, query, body)
    assert not any("authorization" in k for kop in api.koppen for k in kop)
    assert api.buiten == []


def _bewegend():
    return _voorbeeld([_media("banner", "Banner")], banner={"url": _url("a"), "beweegt": True, "stil": _url("c")})


def test_een_bewegende_plaat_toont_eerst_stil_en_speelt_alleen_op_verzoek(browser, server):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="no-preference")
    try:
        api = Api(server)
        api.vast[VOORBEELD] = _bewegend()
        ctx.add_init_script("sessionStorage.setItem('user_info', JSON.stringify(%s))" % json.dumps(USER))
        pg = ctx.new_page()
        pg.route("**/*", api.route)
        pg.goto(server + PAGE)
        img = pg.locator("[data-voorbeeld] .kc-dc img.kc-dc-media")
        expect(img).to_have_attribute("src", _url("c"))
        img.hover()
        expect(img).to_have_attribute("src", _url("a"))
        pg.mouse.move(0, 0)
        expect(img).to_have_attribute("src", _url("c"))
    finally:
        ctx.close()


def test_met_reduced_motion_speelt_een_plaat_nooit_en_de_animatie_wordt_niet_gevraagd(pagina):
    pg, api = pagina(voor=lambda a: a.vast.update({VOORBEELD: _bewegend()}))
    staat(pg, "open")
    img = pg.locator("[data-voorbeeld] .kc-dc img.kc-dc-media")
    expect(img).to_have_attribute("src", _url("c"))
    img.hover()
    img.click()
    pg.wait_for_timeout(300)
    assert img.get_attribute("src") == _url("c")
    assert not any("a" * 40 in u for u in api.plaatverzoeken)
