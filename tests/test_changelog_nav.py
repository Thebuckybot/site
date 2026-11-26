"""Het menu-item "Changelog": alleen voor een ingelogde gebruiker (v2/js/v2.js, functie changelog()).

Het item wordt door v2.js in .nav-links gezet, standaard verborgen, met data-auth-in: dezelfde schakelaar als Arcade, dus
dezelfde /api/me-aanroep (js/sessie.js), geen extra verzoek en geen cookie lezen. Dekt: ingelogd, uitgelogd, een mislukte
/api/me (verborgen, geen foutmelding), het telefoonmenu, aria-current op de changelogpagina en geen flits voor uitgelogd.

DRAAIEN:  python -m pytest tests/test_changelog_nav.py
"""
from __future__ import annotations

import re

import pytest

from changelog_nep import SITE, NepApi, Tab, start_server

playwright_api = pytest.importorskip("playwright.sync_api")
expect = playwright_api.expect
GEBRUIKER = {"id": "123456789012345678", "username": "tester", "global_name": "Tester", "avatar": None}
PAGINAS = ["/v2/index.html", "/v2/organisations.html", "/v2/contact.html", "/v2/changelog.html"]
ITEM = '.nav-links a[href="changelog.html"]'


@pytest.fixture(scope="module")
def server():
    srv, basis = start_server()
    yield basis
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def tab(browser, server):
    open_ = []

    def maak(me="uit", storing=None, **kw):
        api = NepApi()
        api.me = GEBRUIKER if me == "in" else None
        api.storing = storing or {}
        t = Tab(browser, server, api=api, **kw)
        open_.append(t)
        return t
    yield maak
    for t in open_:
        assert not t.fouten, t.fouten
        t.sluit()


def _open(t, pad, wacht=None):
    t.page.goto(f"{t.basis}{pad}", wait_until="domcontentloaded")
    if wacht:
        t.page.wait_for_selector(wacht)
    t.page.wait_for_load_state("networkidle")
    return t


def test_de_bron_is_een_verborgen_item_dat_de_bestaande_schakelaar_gebruikt():
    js = (SITE / "v2" / "js" / "v2.js").read_text(encoding="utf-8")
    blok = js[js.index("function changelog()"):js.index("function auth()")]
    assert 'setAttribute("data-auth-in", "")' in blok and "li.hidden = true" in blok
    assert "fetch(" not in blok and "cookie" not in blok and "innerHTML" not in blok
    assert js.count("/api/me") <= 1 and "changelog();" in js


@pytest.mark.parametrize("pad", PAGINAS)
def test_ingelogd_toont_het_item_in_het_menu(tab, pad):
    t = _open(tab(me="in"), pad)
    link = t.page.locator(ITEM)
    expect(link).to_be_visible()
    expect(link).to_have_text("Changelog")
    assert t.page.locator(ITEM).count() == 1


@pytest.mark.parametrize("pad", PAGINAS)
def test_uitgelogd_blijft_het_item_verborgen(tab, pad):
    t = _open(tab(me="uit"), pad)
    expect(t.page.locator(ITEM)).to_be_hidden()
    assert t.page.locator(".nav-links li:has(a[href='changelog.html'])").get_attribute("hidden") is not None


@pytest.mark.parametrize("storing", [[503], ["afbreken"], ["onzin"]], ids=["503", "afgebroken", "onzin"])
def test_een_mislukte_api_me_laat_het_item_verborgen_zonder_foutmelding(tab, storing):
    t = _open(tab(me="in", storing={"me": storing}), "/v2/organisations.html")
    expect(t.page.locator(ITEM)).to_be_hidden()
    assert not t.page.locator("header.nav").inner_text().lower().count("error")
    assert t.page.locator("[role=alert]:visible").count() == 0


def test_het_item_staat_er_niet_in_de_html_en_er_is_geen_flits_voor_uitgelogd(tab):
    t = tab(me="uit")
    # Het item bestaat alleen in v2.js; zolang /api/me niet antwoordt (hangend) is het nooit zichtbaar.
    t.api.storing = {"me": ["hang"]}
    t.page.goto(f"{t.basis}/v2/organisations.html", wait_until="domcontentloaded")
    t.page.wait_for_selector(".nav-links li:has(a[href='changelog.html'])", state="attached")
    expect(t.page.locator(ITEM)).to_be_hidden()
    t.page.wait_for_timeout(400)
    expect(t.page.locator(ITEM)).to_be_hidden()
    assert "changelog.html" not in (SITE / "v2" / "organisations.html").read_text(encoding="utf-8").split("</header>")[0]


def test_het_telefoonmenu_toont_het_item_voor_ingelogd_en_niet_voor_uitgelogd(tab):
    for me, zichtbaar in (("in", True), ("uit", False)):
        t = _open(tab(me=me, breed=390, hoog=844), "/v2/organisations.html")
        t.page.locator(".nav-toggle").click()
        expect(t.page.locator("#nav-menu")).to_be_visible()
        link = t.page.locator(ITEM)
        if zichtbaar:
            expect(link).to_be_visible()
            box = link.bounding_box()
            assert box["height"] >= 40 or t.page.locator(".nav-links li:has(a[href='changelog.html'])").bounding_box()["height"] >= 40
            link.click()
            t.page.wait_for_url(re.compile(r"/v2/changelog\.html$"))
        else:
            expect(link).to_be_hidden()


def test_op_de_changelogpagina_is_het_item_het_huidige_en_elders_niet(tab):
    t = _open(tab(me="in"), "/v2/changelog.html", wacht="#cl-releases .cl-release")
    assert t.page.locator(ITEM).get_attribute("aria-current") == "page"
    assert t.page.locator(".nav-links [aria-current='page']").count() == 1
    t2 = _open(tab(me="in"), "/v2/organisations.html")
    assert t2.page.locator(ITEM).get_attribute("aria-current") is None


def test_het_item_is_met_het_toetsenbord_te_bereiken_en_heeft_focus(tab):
    t = _open(tab(me="in"), "/v2/organisations.html")
    t.page.locator(ITEM).focus()
    assert t.page.evaluate("document.activeElement.getAttribute('href')") == "changelog.html"
    outline = t.page.evaluate("getComputedStyle(document.activeElement).outlineStyle")
    assert outline != "none"


def test_de_voetlink_blijft_voor_iedereen(tab):
    t = _open(tab(me="uit"), "/v2/organisations.html")
    expect(t.page.locator('footer a[href="changelog.html"]').first).to_be_visible()
