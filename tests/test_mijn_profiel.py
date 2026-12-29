"""profile.html, "My Profile" (VM-stap 1c met S-4, 28-12-2026), in een echte browser met een nagemaakte API.

Vastgelegd:
  * de vlag `my_profile` uit: de pagina zegt dat ze niet open is, vraagt verder niets, en "My cards" blijft zoals het was;
  * de vlag aan: "My cards" heet "My Profile" en wijst hierheen (v1-balk, v2-menu en v3-dashboard);
  * Overview toont alleen je eigen getallen; Cipher alleen als de server hem meestuurt; namen blijven tekst;
  * Cards: wat je draagt en wat je nog kunt vrijspelen, premium weg zolang premium uit is, met een knop naar de editor;
  * VM: toestemming (16+) voor het eerste bewaren, instellingen bewaren (alleen wat veranderde), resetten, downloaden, wissen,
    met dezelfde routes, `?user_id=`, register en toestemmingstekst als de VM zelf;
  * 44 px, niet zijwaarts scrollen, licht en donker, geen CSP-melding, niets van buiten.

RUN:  python -m pytest tests/test_mijn_profiel.py
"""
from __future__ import annotations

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
CSS = SITE / "v3" / "css" / "v3-profile.css"
PAGE = "/profile.html"
WIDTHS = [(320, 700), (390, 844), (768, 1024), (1440, 900)]
USER = {"id": "42", "username": "example.user", "discriminator": "0", "avatar": None}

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

ITEMS = [
    {"id": "banner_standaard", "naam": "Plain", "categorie": "banner", "kaarten": ["profiel"], "prijs": {"soort": "gratis", "bedrag": 0}, "tier": None},
    {"id": "banner_ocean", "naam": "Ocean", "categorie": "banner", "kaarten": ["profiel"], "prijs": {"soort": "shards", "bedrag": 5000}, "tier": None},
    {"id": "banner_aurora", "naam": "Aurora", "categorie": "banner", "kaarten": ["profiel"], "prijs": {"soort": "level", "bedrag": 10}, "tier": None},
    {"id": "banner_vip", "naam": "Vip Gold", "categorie": "banner", "kaarten": ["profiel"], "prijs": {"soort": "cipher", "bedrag": 9}, "tier": "Benefactor"},
    {"id": "avatar_standaard", "naam": "Classic", "categorie": "avatar", "kaarten": ["profiel"], "prijs": {"soort": "gratis", "bedrag": 0}, "tier": None},
    {"id": "bankkaart_mint", "naam": "Mint", "categorie": "bankkaart", "kaarten": ["bank"], "prijs": {"soort": "gratis", "bedrag": 0}, "tier": None},
]

STAAT = {
    "versie": "x", "bank_modus": "plaat", "level": 7, "verborgen_bezit": [],
    "per_kaart": {
        "profiel": {"gekozen": {}, "getoond": {"banner": "banner_standaard", "avatar": "avatar_standaard"}, "ongeldig": []},
        "saldo": {"gekozen": {}, "getoond": {}, "ongeldig": []},
        "bank": {"gekozen": {}, "getoond": {"bankkaart": "bankkaart_mint"}, "ongeldig": []},
    },
    "items": {"banner_standaard": "free", "banner_ocean": "for_sale", "banner_aurora": "locked_level", "banner_vip": "locked_tier",
              "avatar_standaard": "free", "bankkaart_mint": "claimable"},
}

SPELER = {"user_id": "42", "level": 7, "xp": 120, "coins": 12345, "bank": 500, "bank_limit": 9000,
          "organization": {"name": "Null Division", "rank": "member", "reputation": 87}}


class Api:
    """De API van een tab. Elk antwoord is te veranderen terwijl de pagina draait."""

    def __init__(self, origin):
        self.origin = origin
        self.features = {"my_profile": True, "kaart_editor": True, "vm_pagina": True, "premium": False}
        self.me = (200, {"logged_in": True, "user": USER, "guilds": []})
        self.speler = (200, {"available": True, "item": dict(SPELER)})
        self.catalogus = (200, {"ok": True, "data": {"versie": "x", "items": ITEMS}})
        self.staat = (200, {"ok": True, "data": STAAT})
        self.opslag = (200, {"saving": False, "can_save": False, "age_answered": False, "text_version": "2026-12-29"})
        self.instellingen = {"v": 1, "saving": True, "s": {}}
        self.patch = None                 # None = gewoon toepassen
        self.verzoeken = []               # (methode, pad, query, body)
        self.buiten = []
        self.fail = set()                 # paden die "network" doen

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
        body = json.loads(req.post_data) if req.post_data else None
        self.verzoeken.append((req.method, p.path, p.query, body))
        if p.path in self.fail:
            return r.abort()
        if p.path == "/login":
            return r.fulfill(status=200, content_type="text/html", body="<title>login</title>")
        if p.path == "/logout":
            return self._antwoord(r, (200, {"success": True}))
        if p.path == "/api/site/features":
            return self._antwoord(r, (200, {"features": self.features, "site": {"version": "v2"}}))
        if p.path == "/api/me":
            return self._antwoord(r, self.me)
        if p.path == "/api/player/me":
            return self._antwoord(r, self.speler)
        if p.path == "/api/v1/kaart/catalogus":
            return self._antwoord(r, self.catalogus)
        if p.path == "/api/v1/me/kaart":
            return self._antwoord(r, self.staat)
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

    def naar(self, pad, methode=None):
        return [(m, q, b) for m, p, q, b in self.verzoeken if p == pad and (methode is None or m == methode)]

    def vm_verzoeken(self):
        return [p for _, p, _, _ in self.verzoeken if p.startswith("/api/vm/")]

    def bewaar_aan(self, **s):
        self.opslag = (200, {"saving": True, "can_save": True, "age_answered": True, "text_version": "2026-12-29"})
        self.instellingen = {"v": 1, "saving": True, "s": s}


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


def tab(pg, naam):
    pg.get_by_role("tab", name=naam, exact=True).click()


# ---- de bestanden zelf -------------------------------------------------------
def test_de_pagina_is_strikt_en_in_v3_stijl():
    html = PAGINA.read_text(encoding="utf-8")
    dashboard = (SITE / "v3" / "dashboard.html").read_text(encoding="utf-8")
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', html).group(1)
    assert csp == re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', dashboard).group(1)
    assert 'name="robots" content="noindex"' in html
    assert "js/framebuster.js" in html and "js/thema.js" in html
    assert not re.search(r"<script(?![^>]*\bsrc=)", html) and not re.search(r"<style\b|\sstyle=|\son[a-z]+=", html)
    assert "site-version.js" not in html, "de pagina staat los van de versieschakelaar, net als de kaarteditor"
    assert html.index("js/thema.js") < html.index("v3/css/v3-basis.css")


def test_kop_en_voet_zijn_die_van_het_dashboard():
    """Geen build-stap: de kopie wordt door deze test gelijk gehouden. Alleen de paden verschillen (hoofdmap in plaats van v3/)."""
    def blok(html, patroon):
        return re.sub(r"\s+", " ", re.search(patroon, html, re.S).group(0))

    def omgezet(tekst):
        # "./" blijft: vanaf de hoofdmap is dat de voorpagina, die zelf de versie kiest.
        return tekst.replace('href="../', 'href="').replace('src="../', 'src="').replace('src="img/', 'src="v3/img/')

    dashboard = (SITE / "v3" / "dashboard.html").read_text(encoding="utf-8")
    html = PAGINA.read_text(encoding="utf-8")
    assert blok(html, r'<footer class="foot">.*?</footer>') == omgezet(blok(dashboard, r'<footer class="foot">.*?</footer>'))
    kop = blok(html, r'<header class="nav nav-app" data-nav id="top">.*?</header>')
    for stuk in ('class="nav-toggle"', 'data-thema-knop', 'data-usermenu', 'data-logout', 'class="brand"'):
        assert stuk in kop, stuk
    assert 'aria-current="page"' in kop and "profile.html" in kop


def test_de_scripts_gebruiken_geen_innerhtml():
    for pad in (JS, JS_VM, SITE / "v3" / "js" / "profile-cards.js", SITE / "v3" / "js" / "profile-api.js", SITE / "js" / "kaart-ingang.js"):
        bron = pad.read_text(encoding="utf-8")
        assert not re.search(r"\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|\beval\(|new Function", bron), pad.name


def test_de_tekstversie_van_de_toestemming_is_die_van_de_vm():
    def versie(pad):
        return re.search(r'TEKSTVERSIE = "([0-9-]+)"', pad.read_text(encoding="utf-8")).group(1)

    assert versie(JS_VM) == versie(SITE / "vm" / "shell" / "opslag.js")


def test_de_pagina_valideert_niets_zelf():
    """Ontwerp 33.4: dezelfde modules als de VM. Het register keurt, de VM-toestemming is de VM-toestemming."""
    bron = JS_VM.read_text(encoding="utf-8")
    assert 'from "../../vm/settings/register.js"' in bron
    assert 'from "../../vm/shell/keuze.js"' in bron


# ---- de vlag -----------------------------------------------------------------
def test_vlag_uit_toont_niet_open_en_vraagt_verder_niets(pagina):
    pg, api = pagina(voor=lambda a: a.features.update(my_profile=False))
    staat(pg, "dicht")
    expect(pg.get_by_role("tab")).to_have_count(0)
    paden = {p for _, p, _, _ in api.verzoeken}
    assert paden == {"/api/site/features"}, paden
    expect(pg.locator("[data-profiel-ingang]").first).to_be_hidden()
    assert pg.errors == []


def test_een_vlaggenstand_die_niet_te_lezen_is_geeft_een_fout_en_geen_dicht(pagina):
    pg, api = pagina(voor=lambda a: a.fail.add("/api/site/features"))
    staat(pg, "fout")
    api.fail.clear()
    pg.get_by_role("button", name="Retry").click()
    staat(pg, "open")


def test_niet_ingelogd_geeft_een_knop_naar_de_login_en_hierheen_terug(pagina):
    pg, api = pagina(voor=lambda a: setattr(a, "me", (200, {"logged_in": False})), user_info=False)
    staat(pg, "uitgelogd")
    knop = pg.locator("[data-staat='uitgelogd'] a")
    href = knop.get_attribute("href")
    assert urlsplit(href).path == "/login" and parse_qs(urlsplit(href).query) == {"redirect": ["profile.html"]}
    assert api.vm_verzoeken() == [] and api.naar("/api/player/me") == []


# ---- Overview ----------------------------------------------------------------
def test_overview_toont_je_eigen_getallen(pagina):
    pg, api = pagina()
    staat(pg, "open")
    vak = pg.locator("#panel-overview")
    expect(vak).to_be_visible()
    expect(vak.locator("[data-cijfer='shards']")).to_have_text("12,345")
    expect(vak.locator("[data-cijfer='bank']")).to_contain_text("500")
    expect(vak.locator("[data-cijfer='rep']")).to_have_text("87")
    expect(vak.locator("[data-cijfer='level']")).to_have_text("7")
    expect(vak).to_contain_text("Null Division")
    expect(vak.locator("[data-rij='cipher']")).to_be_hidden()
    expect(pg.locator("[data-naam]").first).to_have_text("example.user")


def test_cipher_staat_er_alleen_als_de_server_hem_meestuurt(pagina):
    def voor(a):
        a.speler = (200, {"available": True, "item": {**SPELER, "cipher": 42}})
        a.features["premium"] = True

    pg, _ = pagina(voor=voor)
    staat(pg, "open")
    expect(pg.locator("#panel-overview [data-rij='cipher']")).to_be_visible()
    expect(pg.locator("#panel-overview [data-cijfer='cipher']")).to_have_text("42")


def test_een_naam_met_html_blijft_tekst(pagina):
    naam = '<img src=x onerror="window.__pwned=1">'

    def voor(a):
        a.me = (200, {"logged_in": True, "user": {**USER, "username": naam}, "guilds": []})
        a.speler = (200, {"available": True, "item": {**SPELER, "organization": {"name": naam, "rank": "member", "reputation": 1}}})

    pg, _ = pagina(voor=voor)
    staat(pg, "open")
    expect(pg.locator("#panel-overview")).to_contain_text("<img src=x")
    assert pg.evaluate("window.__pwned") is None
    assert pg.locator("main img[src='x']").count() == 0


def test_wie_nog_niet_speelde_krijgt_een_uitleg(pagina):
    pg, _ = pagina(voor=lambda a: setattr(a, "speler", (200, {"available": True, "first_run": True, "item": None})))
    staat(pg, "open")
    expect(pg.locator("#panel-overview")).to_contain_text("first time you play")
    expect(pg.locator("#panel-overview [data-cijfer='shards']")).to_be_hidden()


def test_een_storing_bij_je_getallen_heeft_een_retry(pagina):
    pg, api = pagina(voor=lambda a: a.fail.add("/api/player/me"))
    staat(pg, "open")
    vak = pg.locator("#panel-overview")
    expect(vak.locator("[role='alert']")).to_contain_text("Could not load")
    api.fail.clear()
    vak.get_by_role("button", name="Retry").click()
    expect(vak.locator("[data-cijfer='shards']")).to_have_text("12,345")


# ---- Cards -------------------------------------------------------------------
def test_cards_toont_wat_je_draagt_en_wat_je_nog_kunt_vrijspelen(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    tab(pg, "Cards")
    vak = pg.locator("#panel-cards")
    profiel = vak.locator("[data-kaart='profiel']")
    expect(profiel.locator("[data-draagt]")).to_contain_text("Banner")
    expect(profiel.locator("[data-draagt]")).to_contain_text("Plain")
    expect(vak.locator("[data-kaart='bank'] [data-draagt]")).to_contain_text("Mint")
    profiel.locator("summary").click()
    nog = profiel.locator("[data-nog]")
    expect(nog).to_contain_text("Ocean")
    expect(nog).to_contain_text("5,000 shards")
    expect(nog).to_contain_text("Aurora")
    expect(nog).to_contain_text("Level 10")
    expect(nog).not_to_contain_text("Vip Gold")
    expect(nog).not_to_contain_text("Cipher")
    link = vak.get_by_role("link", name="Open the card editor")
    assert urlsplit(link.get_attribute("href")).path.endswith("/v2/cards.html")


def test_cards_toont_premium_alleen_als_premium_aan_staat(pagina):
    pg, _ = pagina(voor=lambda a: a.features.update(premium=True))
    staat(pg, "open")
    tab(pg, "Cards")
    profiel = pg.locator("#panel-cards [data-kaart='profiel']")
    profiel.locator("summary").click()
    expect(profiel.locator("[data-nog]")).to_contain_text("Vip Gold")


def test_cards_zegt_het_als_de_editor_nog_dicht_is(pagina):
    pg, api = pagina(voor=lambda a: a.features.update(kaart_editor=False))
    staat(pg, "open")
    tab(pg, "Cards")
    vak = pg.locator("#panel-cards")
    expect(vak).to_contain_text("not open yet")
    expect(vak).to_contain_text("+cardstyle")
    expect(vak.get_by_role("link", name="Open the card editor")).to_have_count(0)
    assert api.naar("/api/v1/me/kaart") == [] and api.naar("/api/v1/kaart/catalogus") == []


def test_cards_legt_een_storing_uit(pagina):
    pg, api = pagina(voor=lambda a: setattr(a, "staat", (503, {"ok": False, "error": {"code": "bot_unavailable", "message": "x"}})))
    staat(pg, "open")
    tab(pg, "Cards")
    expect(pg.locator("#panel-cards [role='alert']")).to_be_visible()
    api.staat = (200, {"ok": True, "data": STAAT})
    pg.locator("#panel-cards").get_by_role("button", name="Retry").click()
    expect(pg.locator("#panel-cards [data-kaart='profiel']")).to_be_visible()


# ---- VM: toestemming ---------------------------------------------------------
def test_vm_dicht_is_dicht_en_vraagt_niets(pagina):
    pg, api = pagina(voor=lambda a: a.features.update(vm_pagina=False))
    staat(pg, "open")
    for naam in ("VM", "Privacy"):
        tab(pg, naam)
        expect(pg.locator(f"#panel-{naam.lower()}")).to_contain_text("not open yet")
    assert api.vm_verzoeken() == []


def test_vm_vraagt_toestemming_en_leeftijd_voor_het_bewaren(pagina):
    pg, api = pagina()
    staat(pg, "open")
    tab(pg, "VM")
    vak = pg.locator("#panel-vm")
    expect(vak).to_contain_text("We save the files and folders you make or change")
    knop = vak.get_by_role("button", name="Save my workstation")
    knop.click()
    expect(vak).to_contain_text("Tick the box first")
    assert api.naar("/api/vm/storage", "PUT") == []
    vak.get_by_role("checkbox", name="I am 16 or older").check()
    knop.click()
    expect(vak.get_by_role("button", name="Save changes")).to_be_visible()
    (methode, query, body), = api.naar("/api/vm/storage", "PUT")
    assert parse_qs(query) == {"user_id": ["42"]}
    assert body == {"save": True, "text_version": "2026-12-29", "age_16": True}


def test_vm_onder_zestien_mag_niet_bewaren_maar_wel_lezen(pagina):
    pg, api = pagina(voor=lambda a: setattr(a, "opslag", (200, {"saving": False, "can_save": False, "age_answered": True, "text_version": "2026-12-29"})))
    staat(pg, "open")
    tab(pg, "VM")
    vak = pg.locator("#panel-vm")
    expect(vak).to_contain_text("aged 16 or older")
    expect(vak.get_by_role("button", name="Save my workstation")).to_have_count(0)


def test_vm_toont_de_server_als_die_het_bewaren_weigert(pagina):
    pg, api = pagina()
    staat(pg, "open")
    tab(pg, "VM")
    api.opslag = (403, {"error": "Saving is for players aged 16 or older.", "code": "age_16_required"})
    vak = pg.locator("#panel-vm")
    vak.get_by_role("checkbox", name="I am 16 or older").check()

    def put_weigert(r):
        if r.request.method == "PUT":
            return r.fulfill(status=403, content_type="application/json", body=json.dumps({"error": "Saving is for players aged 16 or older."}),
                             headers={"access-control-allow-origin": api.origin, "access-control-allow-credentials": "true"})
        return api.route(r)

    pg.route("**/api/vm/storage**", put_weigert)
    vak.get_by_role("button", name="Save my workstation").click()
    expect(vak).to_contain_text("Saving is for players aged 16 or older.")


# ---- VM: instellingen --------------------------------------------------------
def _vm(pagina, **s):
    pg, api = pagina(voor=lambda a: a.bewaar_aan(**s))
    staat(pg, "open")
    tab(pg, "VM")
    expect(pg.locator("#panel-vm").get_by_role("button", name="Save changes")).to_be_visible()
    return pg, api


def test_vm_toont_de_huidige_waarden_en_de_standaarden(pagina):
    pg, _ = _vm(pagina, **{"personalisation.accent": "moss", "account.device_name": "calm-otter"})
    vak = pg.locator("#panel-vm")
    assert vak.get_by_label("Background").input_value() == "crystal"
    assert vak.get_by_role("radio", name="Dark").is_checked()
    assert vak.get_by_role("radio", name="Moss").is_checked()
    assert vak.get_by_label("First word").input_value() == "calm"
    assert vak.get_by_label("Second word").input_value() == "otter"


def test_vm_bewaart_alleen_wat_veranderde(pagina):
    pg, api = _vm(pagina)
    vak = pg.locator("#panel-vm")
    vak.get_by_label("Background").select_option("ember")
    vak.get_by_role("radio", name="Light").check()
    vak.get_by_role("button", name="Save changes").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    (methode, query, body), = api.naar("/api/vm/settings", "PATCH")
    assert parse_qs(query) == {"user_id": ["42"]}
    assert body == {"set": {"personalisation.wallpaper": "ember", "personalisation.mode": "light"}}


def test_vm_zonder_wijziging_stuurt_niets(pagina):
    pg, api = _vm(pagina)
    pg.locator("#panel-vm").get_by_role("button", name="Save changes").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Nothing to save")
    assert api.naar("/api/vm/settings", "PATCH") == []


def test_vm_laat_een_eigen_kleur_met_rust(pagina):
    pg, api = _vm(pagina, **{"personalisation.wallpaper": "g:#000000,#FFFFFF,90"})
    vak = pg.locator("#panel-vm")
    assert vak.get_by_label("Background").input_value() == "g:#000000,#FFFFFF,90"
    vak.get_by_role("radio", name="Azure").check()
    vak.get_by_role("button", name="Save changes").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    (_, _, body), = api.naar("/api/vm/settings", "PATCH")
    assert body == {"set": {"personalisation.accent": "azure"}}


def test_vm_bewaart_de_computernaam_als_twee_woorden(pagina):
    pg, api = _vm(pagina)
    vak = pg.locator("#panel-vm")
    vak.get_by_label("First word").select_option("brisk")
    vak.get_by_label("Second word").select_option("comet")
    expect(vak).to_contain_text("brisk-comet")
    vak.get_by_role("button", name="Save changes").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("Saved")
    (_, _, body), = api.naar("/api/vm/settings", "PATCH")
    assert body == {"set": {"account.device_name": "brisk-comet"}}


def test_vm_toont_de_fout_van_de_server(pagina):
    pg, api = _vm(pagina)
    api.patch = (400, {"error": "That value is not possible for this setting.", "code": "bad_setting"})
    vak = pg.locator("#panel-vm")
    vak.get_by_role("radio", name="Light").check()
    vak.get_by_role("button", name="Save changes").click()
    expect(vak.locator("[role='alert']")).to_contain_text("That value is not possible")


def test_vm_reset_vraagt_eerst_en_zet_dan_alles_terug(pagina):
    pg, api = _vm(pagina, **{"personalisation.accent": "moss", "system.timezone": "UTC"})
    vak = pg.locator("#panel-vm")
    vak.get_by_role("button", name="Reset settings").click()
    venster = pg.get_by_role("dialog")
    expect(venster).to_be_visible()
    expect(venster).to_contain_text("files stay")
    venster.get_by_role("button", name="Cancel").click()
    assert api.naar("/api/vm/settings", "PATCH") == []
    vak.get_by_role("button", name="Reset settings").click()
    pg.get_by_role("dialog").get_by_role("button", name="Reset settings").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("standard again")
    (_, _, body), = api.naar("/api/vm/settings", "PATCH")
    assert sorted(body["unset"]) == ["personalisation.accent", "system.timezone"] and "set" not in body
    assert vak.get_by_role("radio", name="Crimson").is_checked()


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
    pg.locator("#panel-vm").get_by_role("button", name="Download my VM data").click()
    pg.wait_for_function("() => window.__naam")
    assert pg.evaluate("window.__naam") == "bucky-vm-data.json"
    data = json.loads(pg.evaluate("window.__blob.text()"))
    assert data["settings"] == {"personalisation.accent": "moss"}
    assert data["this_device"] == {"personalisation.text_size": "l"}


def test_vm_wissen_vraagt_eerst_en_brengt_je_terug_bij_de_keuze(pagina):
    pg, api = _vm(pagina, **{"personalisation.accent": "moss"})
    vak = pg.locator("#panel-vm")
    vak.get_by_role("button", name="Delete my VM data").click()
    venster = pg.get_by_role("dialog")
    expect(venster).to_contain_text("no way back")
    venster.get_by_role("button", name="Keep it").click()
    assert api.naar("/api/vm/storage", "DELETE") == []
    vak.get_by_role("button", name="Delete my VM data").click()
    pg.get_by_role("dialog").get_by_role("button", name="Delete it all").click()
    expect(vak.get_by_role("button", name="Save my workstation")).to_be_visible()
    assert len(api.naar("/api/vm/storage", "DELETE")) == 1
    expect(pg.locator("[data-toasts]")).to_contain_text("deleted")


def test_privacy_legt_uit_wat_er_bewaard_wordt_en_heeft_dezelfde_knoppen(pagina):
    pg, api = _vm(pagina)
    tab(pg, "Privacy")
    vak = pg.locator("#panel-privacy")
    expect(vak).to_contain_text("12 months")
    expect(vak).to_contain_text("No other player")
    expect(vak.get_by_role("button", name="Download my VM data")).to_be_visible()
    expect(vak.get_by_role("button", name="Delete my VM data")).to_be_visible()
    assert vak.get_by_role("link", name="Privacy Policy").get_attribute("href").endswith("v2/privacy.html")


def test_een_verlopen_sessie_tijdens_het_bewaren_vraagt_opnieuw_in_te_loggen(pagina):
    pg, api = _vm(pagina)
    api.patch = (401, {"error": "Log in to continue.", "code": "unauthenticated"})
    vak = pg.locator("#panel-vm")
    vak.get_by_role("radio", name="Light").check()
    vak.get_by_role("button", name="Save changes").click()
    staat(pg, "uitgelogd")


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
    for naam in ("Privacy", "VM"):
        tab(pg, naam)
        blok = pg.locator(f"#panel-{naam.lower()} [data-gegevens]")
        expect(blok).to_contain_text(NIET_GEKEKEN)
        expect(blok).not_to_contain_text("keeps nothing")
        expect(blok.get_by_role("button", name="Retry")).to_be_visible()
    # de server is terug: Retry op Privacy brengt de knoppen terug
    tab(pg, "Privacy")
    api.fail.clear()
    api.bewaar_aan()
    blok = pg.locator("#panel-privacy [data-gegevens]")
    blok.get_by_role("button", name="Retry").click()
    expect(blok.get_by_role("button", name="Download my VM data")).to_be_visible()
    expect(blok.get_by_role("button", name="Delete my VM data")).to_be_visible()
    assert pg.errors == []


def test_lukt_het_kijken_na_het_aanzetten_niet_dan_staat_er_niet_dat_er_niets_is(pagina):
    pg, api = pagina()
    staat(pg, "open")
    tab(pg, "VM")
    vak = pg.locator("#panel-vm")
    vak.get_by_role("checkbox", name="I am 16 or older").check()

    def get_weg(r):
        return r.abort() if r.request.method == "GET" else api.route(r)

    pg.route("**/api/vm/storage**", get_weg)
    vak.get_by_role("button", name="Save my workstation").click()
    expect(vak.locator("[data-gegevens]")).to_contain_text(NIET_GEKEKEN)
    expect(vak.locator("[data-gegevens]")).not_to_contain_text("keeps nothing")


# ---- de kleine punten uit de review --------------------------------------------
def test_een_anker_dat_geen_tab_is_laat_de_tab_staan(pagina):
    pg, _ = pagina(PAGE + "#vm")
    staat(pg, "open")
    for anker in ("main", "top"):
        pg.evaluate("a => { location.hash = a; }", anker)
        pg.wait_for_timeout(150)
        expect(pg.locator("#panel-vm")).to_be_visible()
        expect(pg.locator("#panel-overview")).to_be_hidden()
    pg.evaluate("location.hash = 'privacy'")
    expect(pg.locator("#panel-privacy")).to_be_visible()


def test_de_balance_card_toont_de_profielbanner_niet(pagina):
    per_kaart = {**STAAT["per_kaart"], "saldo": {"gekozen": {}, "getoond": {"banner": "banner_standaard"}, "ongeldig": []}}
    pg, _ = pagina(voor=lambda a: setattr(a, "staat", (200, {"ok": True, "data": {**STAAT, "per_kaart": per_kaart}})))
    staat(pg, "open")
    tab(pg, "Cards")
    saldo = pg.locator("#panel-cards [data-kaart='saldo']")
    expect(saldo).to_be_visible()
    expect(saldo).not_to_contain_text("Banner")
    expect(pg.locator("#panel-cards [data-kaart='profiel'] [data-draagt]")).to_contain_text("Banner")


def test_wissen_haalt_ook_de_instellingen_van_dit_apparaat_weg(pagina):
    pg, _ = _vm(pagina)
    pg.evaluate("localStorage.setItem('bucky.vm.device.v1', JSON.stringify({v: 1, s: {'personalisation.text_size': 'l'}}))")
    pg.locator("#panel-vm").get_by_role("button", name="Delete my VM data").click()
    pg.get_by_role("dialog").get_by_role("button", name="Delete it all").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("deleted")
    assert pg.evaluate("localStorage.getItem('bucky.vm.device.v1')") is None


def test_wissen_op_deze_pagina_hoort_een_open_vm_tab_ook_als_er_niets_in_de_browser_stond(pagina):
    """Anders zet die tab bij het volgende verslepen zijn vensterplekken terug (vm/shell/opslag.js leest `gewist`)."""
    pg, _ = _vm(pagina)
    ander = pg.context.new_page()
    ander.goto(pg.url.split("#")[0].replace("profile.html", "site-version.json"))
    ander.evaluate("() => { window.gehoord = []; addEventListener('storage', (e) => { if (e.key === 'bucky.vm.device.v1') window.gehoord.push(e.newValue); }); }")
    pg.locator("#panel-vm").get_by_role("button", name="Delete my VM data").click()
    pg.get_by_role("dialog").get_by_role("button", name="Delete it all").click()
    expect(pg.locator("[data-toasts]")).to_contain_text("deleted")
    ander.wait_for_function("() => window.gehoord.length === 2")
    eerst, daarna = ander.evaluate("() => window.gehoord")
    assert json.loads(eerst)["gewist"] and json.loads(eerst)["s"] == {} and daarna is None


def test_privacy_noemt_alles_wat_bewaard_wordt_en_wat_de_termijn_telt(pagina):
    pg, _ = _vm(pagina)
    tab(pg, "Privacy")
    vak = pg.locator("#panel-privacy")
    expect(vak).to_contain_text("That you said you are 16 or older")
    expect(vak).to_contain_text("When you last opened the VM")
    expect(vak).to_contain_text("12 months without opening the VM")


def test_kan_de_server_je_profiel_niet_lezen_dan_ben_je_geen_nieuwe_speler(pagina):
    pg, _ = pagina(voor=lambda a: setattr(a, "speler", (200, {"available": False, "first_run": True, "item": None})))
    staat(pg, "open")
    vak = pg.locator("#panel-overview")
    expect(vak.locator("[role='alert']")).to_contain_text("Could not load")
    expect(vak.locator("[data-eerste]")).to_be_hidden()


def test_een_andere_login_in_een_ander_tabblad_wordt_uitgelegd(pagina):
    pg, api = _vm(pagina)
    api.patch = (400, {"error": "This works on your own account; 'user_id' can only point to you."})
    vak = pg.locator("#panel-vm")
    vak.get_by_role("radio", name="Light").check()
    vak.get_by_role("button", name="Save changes").click()
    expect(vak.locator("[role='alert']")).to_have_text("You are signed in as someone else. Reload the page.")


def test_na_toestemmen_en_herstellen_staat_de_focus_op_de_kop(pagina):
    pg, api = pagina()
    staat(pg, "open")
    tab(pg, "VM")
    vak = pg.locator("#panel-vm")
    vak.get_by_role("checkbox", name="I am 16 or older").check()
    vak.get_by_role("button", name="Save my workstation").click()
    expect(pg.locator("#h-vm")).to_be_focused()
    api.instellingen = {"v": 1, "saving": True, "s": {"personalisation.accent": "moss"}}
    pg.reload()
    staat(pg, "open")
    vak.get_by_role("button", name="Reset settings").click()
    pg.get_by_role("dialog").get_by_role("button", name="Reset settings").click()
    expect(pg.locator("#h-vm")).to_be_focused()


@pytest.mark.parametrize("naam", ["VM", "Privacy"])
def test_na_wissen_staat_de_focus_op_de_kop_van_het_blok(pagina, naam):
    pg, _ = _vm(pagina)
    tab(pg, naam)
    blok = pg.locator(f"#panel-{naam.lower()} [data-gegevens]")
    blok.get_by_role("button", name="Delete my VM data").click()
    pg.get_by_role("dialog").get_by_role("button", name="Delete it all").click()
    expect(blok.get_by_role("heading", name="Your VM data")).to_be_focused()


def test_still_to_unlock_heeft_een_pijltje_dat_meedraait(pagina):
    pg, _ = pagina()
    staat(pg, "open")
    tab(pg, "Cards")
    kop = pg.locator("#panel-cards [data-kaart='profiel'] summary")
    pijl = "e => { const s = getComputedStyle(e, '::after'); return [s.content, s.transform]; }"
    dicht = kop.evaluate(pijl)
    assert dicht[0] != "none", "geen pijltje"
    kop.click()
    assert kop.evaluate(pijl)[1] != dicht[1], "het pijltje draait niet"


# ---- tabs, breedtes, netheid --------------------------------------------------
def test_de_tabs_werken_met_het_toetsenbord_en_de_hash(pagina):
    pg, _ = pagina(PAGE + "#vm")
    staat(pg, "open")
    expect(pg.locator("#panel-vm")).to_be_visible()
    vm = pg.get_by_role("tab", name="VM", exact=True)
    assert vm.get_attribute("aria-selected") == "true"
    vm.focus()
    pg.keyboard.press("ArrowRight")
    expect(pg.locator("#panel-privacy")).to_be_visible()
    assert pg.evaluate("document.activeElement.id") == "tab-privacy"
    assert pg.url.endswith("#privacy")
    pg.keyboard.press("ArrowRight")
    expect(pg.locator("#panel-overview")).to_be_visible()
    pg.keyboard.press("End")
    expect(pg.locator("#panel-privacy")).to_be_visible()
    pg.keyboard.press("Home")
    expect(pg.locator("#panel-overview")).to_be_visible()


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
    for naam in ("Overview", "Cards", "VM", "Privacy"):
        tab(pg, naam)
        pg.wait_for_timeout(150)
        for s in pg.locator("#panel-cards summary").all():
            if naam == "Cards" and not s.evaluate("e => e.parentElement.open"):
                s.click()
        assert pg.evaluate(_TE_KLEIN) == [], (naam, pg.evaluate(_TE_KLEIN))
        assert pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)") == width, naam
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


@pytest.mark.parametrize("url", ["/v2/cards.html", "/dashboard.html?site=v1"])
def test_ook_de_v1_balk_en_het_v2_menu_heten_dan_my_profile(pagina, url):
    pg, _ = pagina(url)
    links = pg.locator("a", has_text="My Profile")
    expect(links.first).to_be_attached()
    assert all(urlsplit(a.get_attribute("href")).path == "/profile.html" for a in links.all())
    expect(pg.locator("a", has_text="My cards")).to_have_count(0)


@pytest.mark.parametrize("url", ["/v2/cards.html", "/dashboard.html?site=v1"])
def test_met_de_vlag_uit_blijft_my_cards_zoals_het_was(pagina, url):
    pg, _ = pagina(url, voor=lambda a: a.features.update(my_profile=False))
    expect(pg.locator("a", has_text="My cards").first).to_be_attached()
    expect(pg.locator("a", has_text="My Profile")).to_have_count(0)
    assert urlsplit(pg.locator("a", has_text="My cards").first.get_attribute("href")).path.endswith("cards.html")
