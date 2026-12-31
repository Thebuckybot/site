"""De opening van de arcade: luiken in CSS, alleen transform, en de zware spellen erna (31-12-2026).

DRAAIEN:  python -m pytest tests/test_arcade_opening.py
"""
from __future__ import annotations

import functools
import http.server
import json
import pathlib
import threading
from urllib.parse import urlsplit

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.buckybot.app"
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


@pytest.fixture
def open_(browser, server):
    contexten = []

    def maak(minder=False, me_wacht=None, init=None):
        def api(route):
            pad = urlsplit(route.request.url).path
            kop = {"Access-Control-Allow-Origin": route.request.headers.get("origin", "*"), "Access-Control-Allow-Credentials": "true"}
            if pad == "/api/me":
                if me_wacht is not None:
                    me_wacht.append(route)
                    return None
                body = {"logged_in": True, "user": {"id": "1", "username": "tester", "avatar": None}, "guilds": []}
            elif pad == "/api/site/features":
                body = {"features": {}, "site": {"version": "v3"}}
            elif pad.startswith("/api/minigames/wordle"):
                body = {"enabled": True, "max_guesses": 6, "length": 5, "next_reward": 1000, "game": None}
            else:
                body = {}
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(body), headers=kop)

        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce" if minder else "no-preference")
        contexten.append(ctx)
        pg = ctx.new_page()
        pg.route("**/*", lambda r: r.continue_() if urlsplit(r.request.url).hostname == "127.0.0.1" else r.abort())
        pg.route(f"{API}/**", api)
        fouten = []
        pg.on("pageerror", lambda e: fouten.append(str(e)))
        if init:
            pg.add_init_script(init)
        pg.goto(f"{server}/arcade.html?site=v3", wait_until="commit")
        return pg, fouten

    yield maak
    for c in contexten:
        c.close()


def test_de_luiken_bewegen_alleen_met_transform_en_gaan_dan_weg(open_):
    pg, fouten = open_()
    pg.wait_for_function("() => document.querySelectorAll('#arcade-opening .segment').length === 14")
    stand = pg.evaluate("""() => {
      const o = document.getElementById('arcade-opening');
      const luiken = o.getAnimations({subtree: true}).filter((a) => a.effect.target !== o);    // zonder het vangnet
      const eigenschappen = new Set();
      for (const a of luiken)
        for (const k of a.effect.getKeyframes())
          for (const n of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(n)) eigenschappen.add(n);
      const hoogtes = [...o.querySelectorAll('.segment.top')].map(s => getComputedStyle(s).flexBasis);
      return {aantal: luiken.length, eigenschappen: [...eigenschappen], hoogtes,
              inline: [...o.querySelectorAll('.segment')].filter(s => s.getAttribute('style')).length};
    }""")
    assert stand["aantal"] == 14 and stand["eigenschappen"] == ["transform"], stand
    assert len(set(stand["hoogtes"])) == 7 and stand["inline"] == 0, stand          # vast in CSS, niets verspringt
    pg.wait_for_function("() => !document.getElementById('arcade-opening')", timeout=4000)
    assert fouten == []


def test_de_luiken_wachten_tot_de_pagina_getekend_is(open_):
    """Op een verse browser tekent de eerste verf soms een seconde niets; luiken die dan al lopen verschieten."""
    pg, fouten = open_(init="""
      sessionStorage.setItem('user_info', JSON.stringify({id: '1'}));       // de poort laat de pagina meteen zien
      document.addEventListener('DOMContentLoaded', () => {
        window.__bijStart = {verborgen: document.documentElement.style.visibility === 'hidden',
                             stand: [...new Set([...document.querySelectorAll('#arcade-opening .segment')]
                                                .map((s) => s.getAnimations()[0].playState))]};
      });
    """)
    pg.wait_for_function("() => window.__bijStart")
    assert pg.evaluate("() => window.__bijStart") == {"verborgen": False, "stand": ["paused"]}
    pg.wait_for_function("() => !document.getElementById('arcade-opening')", timeout=5000)
    assert fouten == []


def test_met_minder_beweging_is_er_geen_opening(open_):
    pg, fouten = open_(minder=True)
    pg.wait_for_load_state("domcontentloaded")
    pg.wait_for_function("() => !document.getElementById('arcade-opening')", timeout=2000)
    assert fouten == []


def test_zolang_de_pagina_verborgen_is_wacht_de_opening(open_):
    """De inlogpoort houdt de pagina verborgen tot /api/me antwoordt; de luiken mogen dan niet ongezien open gaan."""
    wachtrij = []
    pg, _fouten = open_(me_wacht=wachtrij)
    pg.wait_for_function("() => document.documentElement.style.visibility === 'hidden'"
                         " && document.querySelectorAll('#arcade-opening .segment').length === 14")
    pg.wait_for_timeout(600)
    assert pg.evaluate("""() => { const o = document.getElementById('arcade-opening');
                           return o.getAnimations({subtree: true}).filter(a => a.effect.target !== o)
                                   .every(a => a.playState === 'paused' && !a.currentTime); }""")
    pg.wait_for_function("() => true")
    assert wachtrij, "de poort vroeg niet wie er is"
    for route in wachtrij:
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps({"logged_in": True, "user": {"id": "1", "username": "tester", "avatar": None}, "guilds": []}),
                      headers={"Access-Control-Allow-Origin": pg.url.split("/arcade")[0], "Access-Control-Allow-Credentials": "true"})
    pg.wait_for_function("() => document.documentElement.style.visibility === ''")
    pg.wait_for_function("""() => { const o = document.getElementById('arcade-opening');
                              return !o || o.getAnimations({subtree: true})
                                  .some(a => a.effect.target !== o && a.playState !== 'paused'); }""", timeout=3000)


def test_een_klik_voor_de_opening_klaar_is_start_het_spel_toch(open_):
    pg, fouten = open_()
    pg.wait_for_load_state("domcontentloaded")
    pg.locator('[data-open="crossing"]').evaluate("k => k.click()")          # meteen, terwijl de luiken nog dicht zijn
    knop = pg.locator('.mg-btn[data-game="crossing"]')
    pg.wait_for_function("() => document.querySelector('.mg-btn[data-game=crossing]').textContent === 'Stop'", timeout=5000)
    knop.click()
    assert knop.inner_text() == "Start"
    assert fouten == []


def test_de_opening_speelt_een_keer_per_bezoek(open_):
    """Tweede keer in hetzelfde tabblad: de laag is al weg voor er iets getekend wordt. Een nieuw bezoek speelt hem weer."""
    pg, fouten = open_()
    pg.wait_for_load_state("load")                                   # ervoor bestaat de laag nog niet
    pg.wait_for_function("() => !document.getElementById('arcade-opening')", timeout=5000)
    assert pg.evaluate("() => sessionStorage.getItem('bucky.arcade.opened')") == "1"
    pg.add_init_script("""
      document.addEventListener('DOMContentLoaded', () => {
        const o = document.getElementById('arcade-opening');
        window.__tweede = {zichtbaar: getComputedStyle(o).display !== 'none', luiken: o.getAnimations({subtree: true}).length};
      });
    """)
    pg.reload(wait_until="commit")
    pg.wait_for_function("() => window.__tweede")
    assert pg.evaluate("() => window.__tweede") == {"zichtbaar": False, "luiken": 0}
    ander, _ = open_()                                     # een nieuw bezoek (eigen opslag)
    ander.wait_for_function("() => document.querySelectorAll('#arcade-opening .segment').length === 14")
    assert ander.evaluate("() => getComputedStyle(document.getElementById('arcade-opening')).display") != "none"
    assert fouten == []


@pytest.mark.parametrize("bestand,hoe", [("js/arcade.js", "404"), ("js/sessie.js", "zwijgt"), ("js/minigames/wordle.js", "404")])
def test_komt_een_script_niet_aan_dan_gaan_de_luiken_toch_weg(browser, server, bestand, hoe):
    """Het vangnet in arcade.css: zonder die ene regel blijft de bezoeker naar dichte luiken kijken."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    try:
        pg = ctx.new_page()
        pg.route("**/*", lambda r: r.continue_() if urlsplit(r.request.url).hostname == "127.0.0.1" else r.abort())
        pg.route(f"**/{bestand}", (lambda r: r.fulfill(status=404, body="weg")) if hoe == "404" else (lambda r: None))
        pg.goto(f"{server}/arcade.html?site=v1", wait_until="commit")
        pg.wait_for_function("() => document.getElementById('arcade-opening')")
        assert pg.evaluate("() => getComputedStyle(document.getElementById('arcade-opening')).opacity") == "1"
        pg.wait_for_function("() => { const o = document.getElementById('arcade-opening');"
                             " return !o || getComputedStyle(o).opacity === '0'; }", timeout=12000)
    finally:
        ctx.close()

