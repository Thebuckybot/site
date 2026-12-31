"""De arcade in v3-stijl (31-12-2026): Word Break vooraan, twee spellen voor de lol, een vraag per antwoord.

Wat hier vastligt, in een echte browser met een nagebootste backend:

  * per paginalading een vraag "wie ben ik" en een vraag om de vlaggen;
  * Word Break toont wat de volgende winst oplevert, en alleen als de server dat zegt;
  * Play opent het speelveld en start, Close pauzeert en geeft de focus terug;
  * de uitleg in Grid Crossing blijft binnen het veld;
  * contrast in licht en donker, geen zijwaarts scrollen, bedienbaar met het toetsenbord, geen CSP-meldingen.

DRAAIEN:  python -m pytest tests/test_arcade_pagina.py
"""
from __future__ import annotations

import functools
import http.server
import io
import json
import pathlib
import re
import threading
from urllib.parse import urlsplit

import pytest

from test_v3_componenten import _HIDE_TEXT, _TEXTS, _lum

np = pytest.importorskip("numpy")
Image = pytest.importorskip("PIL.Image")
playwright_api = pytest.importorskip("playwright.sync_api")

SITE = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.buckybot.app"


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


def _spel(status="playing", gokken=(), antwoord=None):
    uit = {"status": status, "max_guesses": 6, "length": 5, "guesses": [dict(g) for g in gokken]}
    if antwoord:
        uit["answer"] = antwoord
    return uit


GOKKEN = ({"word": "crane", "result": ["absent", "present", "absent", "absent", "correct"]},
          {"word": "short", "result": ["present", "correct", "absent", "present", "absent"]})


class Tab:
    def __init__(self, browser, server, breedte=1440, hoogte=900, versie="v3", ingelogd=True, thema="licht",
                 volgende=40000, woord="open", spel=None, minder=True, init=None):
        self.server, self.versie, self.ingelogd = server, versie, ingelogd
        self.volgende, self.woord, self.spel = volgende, woord, spel
        self.tellingen, self.fouten = [], []
        self.ctx = browser.new_context(viewport={"width": breedte, "height": hoogte},
                                       color_scheme="dark" if thema == "donker" else "light",
                                       reduced_motion="reduce" if minder else "no-preference")
        self.page = self.ctx.new_page()
        self.page.route("**/*", lambda r: r.continue_() if urlsplit(r.request.url).hostname == "127.0.0.1" else r.abort())
        self.page.route(f"{API}/**", self._api)
        self.page.on("pageerror", lambda e: self.fouten.append(str(e)))
        self.page.on("console", lambda m: self.fouten.append(m.text) if "Content Security Policy" in m.text else None)
        if init:
            self.page.add_init_script(init)

    def _api(self, route):
        pad = urlsplit(route.request.url).path
        kop = {"Access-Control-Allow-Origin": route.request.headers.get("origin", "*"),
               "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Headers": "content-type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=kop)
        self.tellingen.append(pad)

        def stuur(body, status=200):
            route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers=kop)

        if pad == "/api/me":
            if not self.ingelogd:
                return stuur({"logged_in": False}, 401)
            return stuur({"logged_in": True, "user": {"id": "1", "username": "operator", "avatar": None}, "guilds": []})
        if pad == "/api/site/features":
            return stuur({"features": {"vm_pagina": True}, "site": {"version": self.versie}})
        if pad == "/api/arcade/profile":
            return stuur({"coins": 12450, "xp": 1347, "level": 13})
        if pad == "/api/minigames/wordle/state":
            if not self.ingelogd:
                return stuur({"error": "login required"}, 401)
            if self.woord == "weg":
                return route.abort()
            return stuur({"enabled": self.woord == "open", "max_guesses": 6, "length": 5,
                          "next_reward": self.volgende, "game": self.spel})
        if pad == "/api/minigames/wordle/start":
            return stuur(_spel())
        if pad == "/api/minigames/wordle/guess":
            gok = json.loads(route.request.post_data)["guess"]
            body = _spel("won", ({"word": gok, "result": ["correct"] * 5},), antwoord=gok)
            body["reward"] = {"paid": 40000, "next_reward": 30000,
                              "message": "Solved. 40,000 pixel shards are on your balance."}
            return stuur(body)
        return stuur({"error": "unknown"}, 404)

    def open(self, pad="/arcade.html?site=v3"):
        self.page.goto(self.server + pad, wait_until="commit")
        self.page.wait_for_load_state("load")
        self.page.wait_for_function("() => !document.getElementById('arcade-opening')"
                                    " && getComputedStyle(document.documentElement).visibility !== 'hidden'", timeout=15000)
        self.page.wait_for_timeout(700)
        return self


@pytest.fixture
def tab(browser, server):
    open_ = []

    def maak(**kw):
        t = Tab(browser, server, **kw)
        open_.append(t)
        return t

    yield maak
    for t in open_:
        t.ctx.close()


# ---- een vraag per antwoord ------------------------------------------------
@pytest.mark.parametrize("versie", ["v1", "v2", "v3"])
def test_per_lading_een_vraag_wie_er_is_en_een_om_de_vlaggen(tab, versie):
    t = tab(versie=versie).open("/arcade.html")          # eerste bezoek: nog geen keuze in de browser
    for lading in ("eerste", "tweede"):
        t.page.wait_for_function("() => !document.querySelector('[data-vm-ingang]').hidden")
        assert t.tellingen.count("/api/me") == 1, (lading, t.tellingen)
        assert t.tellingen.count("/api/site/features") == 1, (lading, t.tellingen)
        assert t.page.inner_text("#hero-username") == "operator"
        t.tellingen.clear()
        if lading == "eerste":
            t.open("/arcade.html")
    assert t.fouten == []


def test_de_spelerskaart_toont_de_stand_van_de_server(tab):
    t = tab().open()
    t.page.wait_for_function("() => document.getElementById('coins').textContent === '12,450'")
    assert t.page.inner_text("#xp") == "1,347" and t.page.inner_text("#level") == "13"
    assert t.page.inner_text("#hero-initial") == "O" and t.page.locator("#hero-avatar").is_hidden()


def test_uitgelogd_onder_v1_geen_spelerskaart_wel_log_in(tab):
    t = tab(versie="v1", ingelogd=False).open("/arcade.html")
    t.page.wait_for_function("() => document.querySelector('.player-hero-card').hidden")
    assert t.page.locator("a[data-auth-login]:visible").first.get_attribute("href").endswith("redirect=arcade.html")
    assert t.page.locator("[data-auth-in]:visible").count() == 0
    assert t.page.locator(".wordle-prize").is_hidden()
    assert "Log in with Discord" in t.page.inner_text(".wordle-message")
    assert t.page.locator("#nav-menu li").count() == 4          # js/dashboard.js zet er niets bij
    assert t.fouten == []


# ---- Word Break ------------------------------------------------------------
def test_word_break_toont_wat_de_volgende_winst_oplevert_en_blijft_werken(tab):
    t = tab().open()
    prijs = t.page.locator(".wordle-prize")

    def regel():
        return " ".join(prijs.inner_text().split())

    assert regel() == "40,000 shards for your next win today"
    assert t.page.locator(".wordle-keyboard").is_hidden()
    assert t.page.locator(".wordle-tile").count() == 30
    t.page.get_by_role("button", name="Play Word Break").click()
    t.page.wait_for_selector(".wordle-keyboard:visible")
    for letter in "plant":
        t.page.keyboard.press(letter)
    t.page.keyboard.press("Enter")
    t.page.wait_for_selector(".wordle-win:visible")
    paneel = t.page.inner_text(".wordle-win")
    assert "+40,000 pixel shards" in paneel and "Next solve pays 30,000." in paneel
    assert regel() == "30,000 shards for your next win today"
    assert t.page.locator(".wordle-start").inner_text() == "Play again"
    assert t.fouten == []


@pytest.mark.parametrize("opzet", [{"woord": "dicht"}, {"woord": "weg"}, {"volgende": 0}], ids=["dicht", "weg", "nul"])
def test_zonder_bedrag_van_de_server_geen_getal(tab, opzet):
    t = tab(**opzet).open()
    assert t.page.locator(".wordle-prize").is_hidden()


def test_een_shard_is_enkelvoud(tab):
    t = tab(volgende=1).open()
    assert " ".join(t.page.inner_text(".wordle-prize").split()) == "1 shard for your next win today"


# ---- de twee spellen voor de lol -------------------------------------------
@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (390, 844)])
@pytest.mark.parametrize("naam", ["boat", "crossing"])
def test_play_opent_en_start_close_pauzeert(tab, naam, breedte, hoogte):
    t = tab(breedte=breedte, hoogte=hoogte).open()
    veld, speel = t.page.locator(f"#stage-{naam}"), t.page.locator(f'[data-open="{naam}"]')
    knop = t.page.locator(f'.mg-btn[data-game="{naam}"]')
    assert veld.is_hidden() and speel.get_attribute("aria-expanded") == "false"
    speel.click()
    t.page.wait_for_function("(n) => document.querySelector(`.mg-btn[data-game=${n}]`).textContent === 'Stop'", arg=naam)
    assert veld.is_visible() and speel.get_attribute("aria-expanded") == "true"
    assert t.page.evaluate("document.activeElement.id") == f"mg-{naam}"
    doek = t.page.locator(f"#mg-{naam}").bounding_box()
    assert doek["x"] >= 0 and doek["x"] + doek["width"] <= breedte and doek["width"] >= min(breedte, 700) * 0.8, doek
    assert t.page.evaluate("document.documentElement.scrollWidth") <= breedte
    veld.get_by_role("button", name="Close").click()
    assert veld.is_hidden() and speel.get_attribute("aria-expanded") == "false"
    assert t.page.evaluate("document.activeElement.dataset.open") == naam
    assert knop.text_content() == "Start"
    speel.click()
    t.page.wait_for_function("(n) => document.querySelector(`.mg-btn[data-game=${n}]`).textContent === 'Stop'", arg=naam)
    assert t.fouten == []


#: Onthoudt elke gecentreerde regel die op het doek van Grid Crossing komt, met zijn breedte.
_MEELEZEN = """(() => {
  const echt = CanvasRenderingContext2D.prototype.fillText;
  window.__regels = [];
  CanvasRenderingContext2D.prototype.fillText = function (tekst, x, y) {
    if (this.canvas.id === 'mg-crossing' && this.textAlign === 'center' && this.canvas.clientWidth) {
      const w = this.measureText(tekst).width;
      window.__regels.push({ tekst, links: x - w / 2, rechts: x + w / 2, veld: this.canvas.clientWidth,
                             y, hoogte: this.canvas.clientHeight });
    }
    return echt.apply(this, arguments);
  };
})()"""


@pytest.mark.parametrize("breedte", [320, 390, 768, 1440])
@pytest.mark.parametrize("minder", [False, True], ids=["beweging", "stappen"])
def test_de_uitleg_in_grid_crossing_blijft_binnen_het_veld(tab, breedte, minder):
    t = tab(breedte=breedte, hoogte=844, minder=minder, init=_MEELEZEN).open()
    t.page.locator('[data-open="crossing"]').click()
    knop = t.page.locator('.mg-btn[data-game="crossing"]')
    t.page.wait_for_function("() => document.querySelector('.mg-btn[data-game=crossing]').textContent === 'Stop'")
    t.page.evaluate("() => { window.__regels = []; }")
    knop.click()                                                   # stil: de uitleg staat op het veld
    t.page.wait_for_timeout(300)
    regels = t.page.evaluate("window.__regels")
    tekst = " ".join(r["tekst"] for r in regels)
    assert "THE CROSSING" in tekst and ("forward." in tekst or "per hop." in tekst), tekst
    buiten = [r for r in regels if r["links"] < 0 or r["rechts"] > r["veld"] or r["y"] < 0 or r["y"] > r["hoogte"]]
    assert regels and not buiten, buiten


# ---- hoe het eruitziet en hoe je het bedient --------------------------------
def _te_flauw(t):
    teksten = t.page.evaluate(_TEXTS)
    t.page.evaluate("async () => { await document.fonts.ready; }")
    # Een eigen stylesheet via CSSOM: een <style> houdt de CSP tegen.
    t.page.evaluate("(css) => { const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [s]; }",
                    _HIDE_TEXT)
    beeld = np.asarray(Image.open(io.BytesIO(t.page.screenshot(full_page=True, animations="disabled"))).convert("RGB"))
    laag = []
    for stuk in teksten:
        rgb = [float(x) for x in re.findall(r"[\d.]+", stuk["colour"])[:3]]
        vak = beeld[int(stuk["y"]):int(stuk["y"] + stuk["h"]) + 1, int(stuk["x"]):int(stuk["x"] + stuk["w"]) + 1].reshape(-1, 3)
        if not len(vak):
            continue
        voor, achter = _lum(rgb), _lum(vak)
        verhouding = (np.maximum(voor, achter) + 0.05) / (np.minimum(voor, achter) + 0.05)
        slechtst = float(np.percentile(verhouding, 5))
        if slechtst < (3.0 if stuk["large"] else 4.5):
            laag.append((stuk["what"], round(slechtst, 2), stuk["colour"]))
    return teksten, laag


@pytest.mark.parametrize("breedte", [320, 390, 1440])
@pytest.mark.parametrize("thema", ["licht", "donker"])
def test_contrast_op_echte_pixels_en_niet_zijwaarts_scrollen(tab, thema, breedte):
    t = tab(breedte=breedte, thema=thema, spel=_spel(gokken=GOKKEN)).open()
    assert t.page.evaluate("document.documentElement.getAttribute('data-thema')") == thema
    assert t.page.evaluate("document.documentElement.scrollWidth") <= breedte
    teksten, laag = _te_flauw(t)
    assert len(teksten) > 50 and laag == [], (len(teksten), laag)


@pytest.mark.parametrize("breedte", [320, 390, 768])
def test_wat_je_aantikt_is_minstens_44_hoog(tab, breedte):
    t = tab(breedte=breedte, spel=_spel(gokken=GOKKEN)).open()
    t.page.locator('[data-open="boat"]').click()
    klein = t.page.evaluate("""() => [...document.querySelectorAll('header a, header button, main a, main button, footer a')]
        .filter(e => e.checkVisibility() && !e.closest('.sr-only') && e.getBoundingClientRect().height < 43.5)
        .filter(e => !e.closest('.mg-hud'))
        .map(e => [e.textContent.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)])""")
    assert klein == []


@pytest.mark.parametrize("breedte", [320, 390, 599, 768, 1440])
def test_de_toetsen_van_word_break_zijn_raakbaar_en_niets_is_afgekapt(tab, breedte):
    """Op een telefoon krompen de toetsen tot 14 px met "Ente" in plaats van "Enter" (gezien op een beeld, 31-12-2026)."""
    t = tab(breedte=breedte, spel=_spel(gokken=GOKKEN)).open()
    toetsen = t.page.evaluate("""() => [...document.querySelectorAll('.wordle-key')].map(k => {
        const r = k.getBoundingClientRect();
        return {t: k.textContent, breed: r.width, hoog: r.height, midden: r.left + r.width / 2, rij: Math.round(r.top),
                binnen: r.left >= 0 && r.right <= document.documentElement.clientWidth, afgekapt: k.scrollWidth > k.clientWidth};
    })""")
    assert len(toetsen) == 28
    assert [k["t"] for k in toetsen if k["afgekapt"] or not k["binnen"]] == []
    assert min(k["hoog"] for k in toetsen) >= 43.5
    assert min(k["breed"] for k in toetsen) >= (26 if breedte >= 360 else 22), [(k["t"], round(k["breed"])) for k in toetsen]
    for rij in {k["rij"] for k in toetsen}:                                # WCAG 2.5.8: 24 px van midden tot midden
        middens = [k["midden"] for k in toetsen if k["rij"] == rij]
        assert min(b - a for a, b in zip(middens, middens[1:])) >= 24, middens


def test_met_het_toetsenbord_bij_elk_spel(tab):
    t = tab().open()
    langs = []
    for _ in range(20):
        t.page.keyboard.press("Tab")
        langs.append(t.page.evaluate("""() => { const e = document.activeElement;
            return e.dataset.open ? 'play-' + e.dataset.open : (e.id || e.textContent.trim()); }"""))
        if langs[-1] == "play-crossing":
            break
    for eerst, daarna in (("Skip to content", "Arcade"), ("Arcade", "hero-refresh"), ("hero-refresh", "Play Word Break"),
                          ("Play Word Break", "play-boat"), ("play-boat", "play-crossing")):
        assert eerst in langs and daarna in langs and langs.index(eerst) < langs.index(daarna), (eerst, daarna, langs)
    assert t.page.evaluate("getComputedStyle(document.activeElement).outlineStyle") == "solid"
    t.page.keyboard.press("Enter")
    t.page.wait_for_function("() => document.activeElement.id === 'mg-crossing'")


def test_de_themaknop_wisselt_licht_en_donker(tab):
    t = tab().open()
    achter = "getComputedStyle(document.body).backgroundColor"
    licht = t.page.evaluate(achter)
    t.page.click("[data-thema-knop]")                              # automatisch -> licht
    t.page.click("[data-thema-knop]")                              # licht -> donker
    assert t.page.evaluate("document.documentElement.getAttribute('data-thema')") == "donker"
    assert t.page.evaluate(achter) != licht
    assert t.fouten == []
