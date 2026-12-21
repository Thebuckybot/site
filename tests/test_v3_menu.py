"""Het menu van v3 (herstel na de review van 20-12-2026).

Aanleiding: op een smal scherm stond het menu in de DOM voor de Menu-knop. Tab vanaf de knop sloeg het
open menu over (WCAG 2.4.3): de vier menulinks kregen alleen focus met Shift+Tab. Sinds het herstel zet
v3/js/v3-kop.js het menu smal achter de knoppen en breed (>= 981 px) weer na het merk.

Bewaakt, met toetsenbord in Chromium:
  * 390 px: Tab vanaf de geopende Menu-knop gaat naar de eerste menulink, Shift+Tab terug naar de knop;
  * door het menu heen Tab-en komt uit bij de pagina (geen focusval), en Escape sluit het menu en zet
    de focus terug op de knop;
  * 1440 px: de links staan in de Tab-volgorde voor de themaknop (de volgorde van het oog);
  * de DOM volgt het venster: smal na .nav-right, breed na .brand, ook als je het venster verandert;

DRAAIEN:  python -m pytest tests/test_v3_menu.py
"""
from __future__ import annotations

import functools
import http.server
import pathlib
import threading

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
playwright_api = pytest.importorskip("playwright.sync_api")


class _StilleHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture(scope="module")
def server():
    handler = functools.partial(_StilleHandler, directory=str(SITE))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


def _pagina(browser, server, breedte, hoogte=844):
    ctx = browser.new_context(viewport={"width": breedte, "height": hoogte}, reduced_motion="reduce")
    ctx.add_init_script("localStorage.setItem('bucky_thema', 'licht')")
    pg = ctx.new_page()

    def route(r):
        url = r.request.url
        if url.startswith(server):
            r.continue_()
        elif "api.buckybot.app" in url:
            r.fulfill(status=401, body="{}", content_type="application/json")
        else:
            r.abort()

    pg.route("**/*", route)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_selector(".nav-toggle", state="attached")
    pg.wait_for_function("document.querySelector('#nav-menu') !== null")
    pg.wait_for_timeout(300)
    return ctx, pg


def _focus(pg):
    return pg.evaluate("""(() => {
        const e = document.activeElement;
        if (!e || e === document.body) return null;
        return { tekst: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').replace(' (opens in a new tab)', '').slice(0, 40),
                 inMenu: !!e.closest('#nav-menu'), isKnop: e.classList.contains('nav-toggle') };
    })()""")


def _open(pg):
    pg.focus(".nav-toggle")
    pg.keyboard.press("Enter")
    assert pg.get_attribute(".nav-toggle", "aria-expanded") == "true"


def test_tab_vanaf_de_menuknop_gaat_het_open_menu_in(browser, server):
    ctx, pg = _pagina(browser, server, 390)
    try:
        _open(pg)
        pg.keyboard.press("Tab")
        f = _focus(pg)
        assert f and f["inMenu"] and f["tekst"] == "Features", f"Tab vanaf Menu sloeg het menu over: {f}"
        # en de rest van het menu volgt in leesvolgorde
        namen = []
        for _ in range(4):
            pg.keyboard.press("Tab")
            namen.append(_focus(pg)["tekst"])
        assert namen[:3] == ["Arcade", "Organisations", "Community"], namen
        assert namen[3] == "Log in", namen
    finally:
        ctx.close()


def test_shift_tab_van_de_eerste_menulink_gaat_terug_naar_de_knop(browser, server):
    ctx, pg = _pagina(browser, server, 390)
    try:
        _open(pg)
        pg.keyboard.press("Tab")
        assert _focus(pg)["tekst"] == "Features"
        pg.keyboard.press("Shift+Tab")
        f = _focus(pg)
        assert f and f["isKnop"], f"Shift+Tab van de eerste menulink moet op de knop komen: {f}"
    finally:
        ctx.close()


def test_geen_focusval_en_escape_sluit_en_geeft_de_focus_terug(browser, server):
    ctx, pg = _pagina(browser, server, 390)
    try:
        _open(pg)
        buiten = None
        for _ in range(12):
            pg.keyboard.press("Tab")
            f = _focus(pg)
            if f and not f["inMenu"] and not f["isKnop"]:
                buiten = f
                break
        assert buiten, "de focus komt niet meer uit het menu: focusval"
        assert buiten["tekst"].startswith("Add to Discord"), buiten
        # Escape vanuit het menu
        pg.focus(".nav-toggle")
        pg.keyboard.press("Tab")
        assert _focus(pg)["inMenu"]
        pg.keyboard.press("Escape")
        assert pg.get_attribute(".nav-toggle", "aria-expanded") == "false"
        assert _focus(pg)["isKnop"], "Escape moet de focus op de Menu-knop terugzetten"
        # dicht menu: de links zitten niet in de Tab-volgorde
        pg.keyboard.press("Tab")
        assert not _focus(pg)["inMenu"]
    finally:
        ctx.close()


def test_breed_staan_de_menulinks_voor_de_themaknop(browser, server):
    ctx, pg = _pagina(browser, server, 1440, 900)
    try:
        pg.focus(".brand")
        namen = []
        for _ in range(6):
            pg.keyboard.press("Tab")
            namen.append(_focus(pg)["tekst"])
        assert namen[:4] == ["Features", "Arcade", "Organisations", "Community"], namen
        # de themaknop staat voor Log in, zodat Log in en Get Started op de plek van het ontwerp staan
        assert namen[4].startswith("Theme"), namen
        assert namen[5] == "Log in", namen
    finally:
        ctx.close()


def test_de_dom_volgt_het_venster(browser, server):
    ctx, pg = _pagina(browser, server, 390)
    try:
        achter = "document.querySelector('#nav-menu').previousElementSibling.classList.contains('%s')"
        assert pg.evaluate(achter % "nav-right"), "smal hoort het menu na .nav-right te staan"
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(200)
        assert pg.evaluate(achter % "brand"), "breed hoort het menu na het merk te staan"
        pg.set_viewport_size({"width": 390, "height": 844})
        pg.wait_for_timeout(200)
        assert pg.evaluate(achter % "nav-right")
        # een open menu gaat dicht als het scherm breed wordt
        _open(pg)
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(200)
        assert pg.get_attribute(".nav-toggle", "aria-expanded") == "false"
    finally:
        ctx.close()


def test_verbreden_met_de_focus_in_het_open_menu_houdt_de_focus(browser, server):
    """2a, point 3: moving the menu in the DOM used to drop the focus to the body."""
    ctx, pg = _pagina(browser, server, 390)
    try:
        _open(pg)
        pg.keyboard.press("Tab")
        assert _focus(pg)["tekst"] == "Features"
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(300)
        f = _focus(pg)
        assert f and f["tekst"] == "Buckyverse, home", f"focus lost on widening: {f}"
    finally:
        ctx.close()


def test_verbreden_met_de_focus_op_de_menuknop_houdt_de_focus(browser, server):
    """The button disappears on a wide screen; the focus goes to the brand instead of to the body."""
    ctx, pg = _pagina(browser, server, 390)
    try:
        _open(pg)
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(300)
        f = _focus(pg)
        assert f and f["tekst"] == "Buckyverse, home", f"focus lost on widening: {f}"
    finally:
        ctx.close()


def test_versmallen_met_de_focus_op_een_menulink_gaat_naar_de_knop(browser, server):
    ctx, pg = _pagina(browser, server, 1440, 900)
    try:
        pg.focus(".nav-links a")
        pg.keyboard.press("Shift+Tab")
        pg.keyboard.press("Tab")
        pg.set_viewport_size({"width": 390, "height": 844})
        pg.wait_for_timeout(300)
        f = _focus(pg)
        assert f and f["isKnop"], f"focus lost on narrowing: {f}"
    finally:
        ctx.close()
