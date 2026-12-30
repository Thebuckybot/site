"""De openbare changelog (v2/changelog.html), de doorstuurpagina van v1 en de versie in de voet.

Een echte browser (Chromium) tegen een NAGEBOOTSTE API (changelog_nep.py): geen backend, geen netwerk. De pagina heeft
de tijdlijn (variant C, gekozen door de eigenaar); de kern is changelog.js, het uiterlijk changelog-var-c.js. Dekt de lijst, de
filters en het adres, zoeken, een bericht via #slug, verwant, bladeren door releases, Load more met `next`, de link
kopieren, alle staten, dat een mislukte API niets breekt, toegankelijkheid, en veiligheid: vijandige tekst voert niets uit,
alleen openbare routes, geen HTML-schrijvers in de bron.

DRAAIEN:  python -m pytest tests/test_changelog.py
"""
from __future__ import annotations

import io
import json
import re
from urllib.parse import parse_qs, urlsplit

import pytest

from changelog_nep import (API, NAV_ROUTES, SITE, NepApi, Tab, bericht, start_server, wacht_tot)

PAGINA = SITE / "v2" / "changelog.html"
JS = [SITE / "v2" / "js" / "changelog.js", *sorted((SITE / "v2" / "js").glob("changelog-var-*.js")),
      SITE / "js" / "platform-version.js", SITE / "js" / "changelog-redirect.js"]
CSS = [SITE / "v2" / "css" / "changelog.css", *sorted((SITE / "v2" / "css").glob("changelog-?.css"))]
VOET_V1 = ["index", "contact", "cookie", "dashboard", "premium", "privacy", "rules", "tos"]
VOET_V2 = ["index", "changelog", "contact", "cookie", "organisations", "privacy", "rules", "tos"]      # cards.html: sinds 30-12-2026 een doorstuurpagina
OPENBAAR = re.compile(r"/api/site/(version|changelog(/[a-z0-9-]+)?)")


def _code(pad):
    tekst = pad.read_text(encoding="utf-8")
    tekst = re.sub(r"/\*.*?\*/", "", tekst, flags=re.S)
    return re.sub(r"(?m)^\s*//.*$|(?<=;)\s+//.*$", "", tekst)


# --------------------------------------------------------------------------- #
# De bron
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("pad", JS, ids=lambda p: p.name)
def test_geen_html_schrijvers_en_geen_opslag(pad):
    code = _code(pad)
    for verboden in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "DOMParser",
                     "createContextualFragment", "eval(", "new Function", 'setAttribute("on', "javascript:",
                     "localStorage", "sessionStorage", "indexedDB", "document.cookie"):
        assert verboden not in code, (pad.name, verboden)


def test_de_scripts_noemen_alleen_de_openbare_routes():
    paden = {m for pad in JS for m in re.findall(r"/api/[A-Za-z0-9_/-]+", _code(pad))}
    assert paden == {"/api/site/changelog", "/api/site/changelog/tags", "/api/site/changelog/", "/api/site/version"}
    for pad in JS:
        code = _code(pad)
        assert "beheer" not in code and "/api/v1" not in code and 'credentials: "include"' not in code, pad.name


def test_alleen_de_tijdlijn_is_uitgeleverd_en_de_andere_varianten_zijn_weg():
    html = PAGINA.read_text(encoding="utf-8")
    assert sorted(p.name for p in (SITE / "v2" / "js").glob("changelog-var-*.js")) == ["changelog-var-c.js"]
    assert sorted(p.name for p in (SITE / "v2" / "css").glob("changelog-?.css")) == ["changelog-c.css"]
    assert re.search(r'<html [^>]*data-variant="c"', html)
    assert re.findall(r'href="css/(changelog[^"]*)"', html) == ["changelog.css", "changelog-c.css"]
    for v in "ab":
        assert f"changelog-{v}." not in html and f"changelog-var-{v}" not in html and f'data-variant="{v}"' not in html
    kern = _code(JS[0])
    assert "changelog-var-${naam}.js" in kern and not re.search(r"changelog-var-[ab]\.js", kern)
    for pad in [*JS, *CSS, PAGINA]:
        assert not re.search(r"variant[ _-]?[ab]\b|var-[ab]\b|changelog-[ab]\.", pad.read_text(encoding="utf-8")), pad.name


def test_de_pagina_heeft_een_strenge_csp_en_geen_inline_code():
    html = PAGINA.read_text(encoding="utf-8")
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', html).group(1)
    assert "default-src 'none'" in csp and "script-src 'self'" in csp and "style-src 'self'" in csp
    assert "connect-src 'self' https://api.buckybot.app" in csp and "unsafe" not in csp
    assert not re.search(r"<script(?![^>]*\bsrc=)", html) and "<style" not in html
    assert not re.search(r"\sstyle=|\son[a-z]+=", html)
    assert html.index("../js/thema.js") < html.index("css/v2.css")


def test_v2_heeft_de_pagina_en_v1_stuurt_door():
    """Nieuwe pagina's bestaan alleen in v2 (zoals organisations en cards); changelog.html is de deur van v1."""
    v2 = PAGINA.read_text(encoding="utf-8")
    # "beide" springt onder v1 en v2 niet (v1 stuurt juist hierheen door, een sprong terug zou heen en weer gaan);
    # alleen onder v3 gaat hij naar ../v3/changelog.html (test_v3_changelog.py).
    tags = re.findall(r'<script src="\.\./js/site-version\.js"[^>]*>', v2)
    assert tags == ['<script src="../js/site-version.js" data-page="beide" data-v3="../v3/changelog.html">'], tags
    v1 = (SITE / "changelog.html").read_text(encoding="utf-8")
    assert 'src="js/changelog-redirect.js"' in v1 and 'content="1; url=v2/changelog.html"' in v1
    assert 'href="v2/changelog.html"' in v1 and 'rel="canonical" href="https://buckybot.app/v2/changelog.html"' in v1
    assert "site-version.js" not in v1


def test_nav_en_footer_zijn_die_van_de_voorpagina():
    from test_v2_legal import _blok
    index = (SITE / "v2" / "index.html").read_text(encoding="utf-8")
    pagina = PAGINA.read_text(encoding="utf-8")
    for begin, eind in (('<header class="nav"', "</header>"), ('<footer class="foot">', "</footer>")):
        assert _blok(pagina, begin, eind) == _blok(index, begin, eind), begin


@pytest.mark.parametrize("pad", [f"{n}.html" for n in VOET_V1] + [f"v2/{n}.html" for n in VOET_V2])
def test_elke_voet_linkt_naar_de_changelog_en_heeft_een_verborgen_versieplek(pad):
    html = (SITE / pad).read_text(encoding="utf-8")
    voet = html[html.index("<footer"):html.index("</footer>", html.index("<footer"))]
    links = re.findall(r'<a [^>]*href="changelog\.html"[^>]*>', voet)
    assert len(links) == 2, links
    versie = [a for a in links if "data-platform-versie" in a]
    assert len(versie) == 1 and " hidden" in versie[0]
    bron = "../js/platform-version.js" if pad.startswith("v2/") else "js/platform-version.js"
    assert html.count(f'<script type="module" src="{bron}"></script>') == 1
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]*)"', html).group(1)
    assert "https://api.buckybot.app" in re.search(r"connect-src ([^;]*)", csp).group(1)


def test_er_is_maar_een_bron_voor_het_versienummer():
    """site-version.json kiest de look (v1/v2); het nummer van Bucky komt alleen uit de API."""
    assert set(json.loads((SITE / "site-version.json").read_text(encoding="utf-8"))) == {"_comment", "version"}
    assert not re.search(r"\d+\.\d+\.\d+", _code(SITE / "js" / "platform-version.js"))
    for pad in [*SITE.glob("*.html"), *(SITE / "v2").glob("*.html")]:
        assert not re.search(r"data-platform-versie[^>]*>[^<]+<", pad.read_text(encoding="utf-8")), pad.name


# --------------------------------------------------------------------------- #
# De browser
# --------------------------------------------------------------------------- #
playwright_api = pytest.importorskip("playwright.sync_api")
expect = playwright_api.expect


@pytest.fixture(scope="module")
def server():
    srv, basis = start_server()
    yield basis
    srv.shutdown()


@pytest.fixture(scope="module")
def motor():
    """Een Playwright voor alle browsers van dit bestand: twee naast elkaar kan niet."""
    with playwright_api.sync_playwright() as p:
        yield p


@pytest.fixture(scope="module")
def browser(motor):
    b = motor.chromium.launch()
    yield b
    b.close()


def _tabs(browser, server):
    open_ = []

    def maak(**kw):
        t = Tab(browser, server, **kw)
        open_.append(t)
        return t
    yield maak
    for t in open_:
        assert not [f for f in t.fouten], t.fouten
        t.sluit()


@pytest.fixture
def tab(browser, server):
    """Een tabblad met de changelog."""
    yield from _tabs(browser, server)


@pytest.fixture
def tab_los(browser, server):
    """Voor wat niet van de lijst afhangt (de voet, de deur van v1, de cookies)."""
    yield from _tabs(browser, server)


# Het bericht klapt open in zijn eigen regel; de lijst blijft staan.


def kop_ok(t):
    """De titel van het geopende bericht."""
    return t.page.locator("[data-rij].is-open .cl-kaart-titel")


def terug(t):
    """De link die terug naar de lijst gaat."""
    return t.page.locator(".cl-open .cl-sluit, #cl-detail .cl-sluit").first


def buren_namen(t):
    return t.page.locator(".cl-buur").evaluate_all("n => n.map(x => x.getAttribute('aria-label') || x.textContent.trim())")


def verwant(t):
    return t.page.locator(".cl-verwant a[data-slug]").all_inner_texts()


def toon_kop(t):
    """Waar de focus heen gaat als een bericht opent: de regel zelf."""
    return t.page.locator("#cl-releases a[data-slug]:focus")


def _vraag(t, pad="/api/site/changelog"):
    return [{k: v[0] for k, v in parse_qs(q).items()} for q in t.api.vragen(pad)]


def veel(n, per_release=1, soort="added"):
    """n berichten, nieuwste eerst (p-n .. p-1), `per_release` per release."""
    return [bericht(f"p-{i}", f"Post {i}", soort, ["bot"], f"2.{(i - 1) // per_release}.0", "2026-01-01")
            for i in range(n, 0, -1)]


def namen(van, tot):
    return [f"Post {i}" for i in range(van, tot - 1, -1)]


def _focus(page):
    return page.evaluate("() => { const a = document.activeElement; return [a.tagName, a.dataset.slug || a.id, a.textContent.trim().slice(0, 60)]; }")


# ---- De pagina op een kopie van de site ---------------------------------------
def test_de_uitgeleverde_site_werkt_zonder_de_andere_varianten(browser, tmp_path):
    """Een KOPIE van de site met alleen de bestanden die uitgeleverd worden: de pagina laadt alleen C en werkt."""
    import shutil
    kopie = tmp_path / "site"
    shutil.copytree(SITE / "v2", kopie / "v2", ignore=shutil.ignore_patterns("img", "fonts", "*.mp4", "*.webm"))
    for map_ in ("js", "css"):
        shutil.copytree(SITE / map_, kopie / map_)
    srv, basis = start_server(kopie)
    try:
        t = Tab(browser, basis)
        gevraagd = []
        t.page.on("request", lambda r: gevraagd.append(r.url) if "/changelog-" in r.url else None)
        t.open("/v2/changelog.html")
        assert t.page.evaluate("document.documentElement.dataset.variant") == "c"
        assert t.titels()[0] == "See where your shards came from"
        t.page.locator('#cl-releases a.cl-kaart-link[data-slug="payout-history"]').click()
        expect(t.page.locator(".cl-bericht")).to_be_visible()
        assert sorted({u.rsplit("/", 1)[1] for u in gevraagd}) == ["changelog-c.css", "changelog-var-c.js"]
        assert not t.fouten
        t.sluit()
    finally:
        srv.shutdown()


# ---- De lijst ---------------------------------------------------------------
def test_de_lijst_groepeert_per_release_met_de_nieuwste_eerst(tab):
    t = tab().open()
    koppen = t.page.locator("#cl-releases h2").all_inner_texts()
    assert koppen == ["Version 1.4.0", "Version 1.3.1", "Version 1.3.0", "Version 1.2.0", "Version 1.1.0",
                      "Version 1.0.2", "Version 1.0.1"]
    tijd = t.page.locator(".cl-release-kop time").first
    assert tijd.text_content() == "20 March 2026" and tijd.get_attribute("datetime") == "2026-03-20"
    eerste = t.page.locator(".cl-kaart").first
    assert eerste.locator("h3").inner_text() == "See where your shards came from"
    assert eerste.locator("time").first.get_attribute("datetime") == "2026-03-20"
    assert "Organization challenge payouts now show up in your history." in eerste.inner_text()
    assert eerste.locator(".cl-soort").text_content() == "Added"
    assert eerste.locator(".cl-tag").all_text_contents() == ["economy", "orgs"]
    assert _vraag(t) == [{"limit": "10"}]
    assert t.page.locator("#cl-status").inner_text() == "9 updates in 7 releases."
    expect(t.page.locator("#cl-meer")).to_be_hidden()


def test_eerst_tien_dan_load_more_met_next_en_aan_het_eind_verdwijnt_de_knop(tab):
    t = tab(api=NepApi(veel(30))).open()
    assert t.titels() == namen(30, 21)
    assert t.page.locator("#cl-status").inner_text() == "10 updates in 10 releases, more available."
    t.page.get_by_role("button", name="Load more").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)
    assert _vraag(t)[1] == {"limit": "10", "before": "p-21"}
    assert _focus(t.page)[1] == "p-20", "de focus gaat naar het eerste nieuwe bericht"
    t.page.locator("#cl-meer").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(30)
    assert t.titels() == namen(30, 1)
    assert _vraag(t)[2] == {"limit": "10", "before": "p-11"} and len(_vraag(t)) == 3
    expect(t.page.locator("#cl-meer")).to_be_hidden()
    assert _focus(t.page)[1] == "p-10"


def test_wat_al_geladen_is_komt_er_per_tien_bij_zonder_nieuw_verzoek(tab):
    """Tien releases van drie: een verzoek brengt dertig berichten, de pagina toont er per keer tien."""
    t = tab(api=NepApi(veel(30, per_release=3))).open()
    assert t.titels() == namen(30, 21)
    for tot in (11, 1):
        t.page.locator("#cl-meer").click()
        expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(31 - tot)
        assert t.titels() == namen(30, tot) and _focus(t.page)[1] == f"p-{tot + 9}"
    assert len(_vraag(t)) == 1
    expect(t.page.locator("#cl-meer")).to_be_hidden()
    assert t.page.locator("#cl-releases h2").count() == 10, "een half getoonde release wordt aangevuld, niet herhaald"


def test_een_release_over_de_bladzijdegrens_en_een_half_geladen_voorraad(tab):
    """Vier per release, 52 berichten: de eerste bladzijde is 40; pas als die op is volgt het tweede verzoek."""
    t = tab(api=NepApi(veel(52, per_release=4))).open()
    for aantal, verzoeken in ((20, 1), (30, 1), (40, 1), (50, 2), (52, 2)):
        t.page.locator("#cl-meer").click()
        expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(aantal)
        assert len(_vraag(t)) == verzoeken, (aantal, _vraag(t))
    assert t.titels() == namen(52, 1)
    expect(t.page.locator("#cl-meer")).to_be_hidden()


@pytest.mark.parametrize("storing", [500, 503, "afbreken", "onzin"])
def test_een_mislukte_load_more_houdt_de_lijst_en_biedt_retry(tab, storing):
    t = tab(api=NepApi(veel(30))).open()
    t.api.storing["lijst"] = [storing]
    t.page.locator("#cl-meer").click()
    expect(t.page.get_by_role("alert")).to_have_text("Couldn't load more.")
    assert t.titels() == namen(30, 21)
    expect(t.page.locator("#cl-meer")).to_be_focused()
    t.page.locator("#cl-meer", has_text="Retry").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)
    expect(t.page.get_by_role("alert")).to_have_count(0)


def test_een_verdwenen_startpunt_begint_opnieuw(tab):
    t = tab(api=NepApi(veel(30))).open()
    t.api.storing["lijst"] = [400]
    t.page.locator("#cl-meer").click()
    wacht_tot(t.page, lambda: len(_vraag(t)) == 3)
    assert "before" not in _vraag(t)[2]
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(10)


def test_een_filter_begint_weer_bij_tien(tab):
    posts = veel(30)
    for p in posts[::2]:
        p["kind"] = "fixed"
    t = tab(api=NepApi(posts)).open()
    t.page.locator("#cl-meer").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)
    t.page.locator('#cl-soorten [data-soort="fixed"]').click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(10)
    assert _vraag(t)[-1] == {"limit": "10", "kind": "fixed"}
    assert t.page.locator("#cl-kader").evaluate("k => k.scrollTop") == 0
    t.page.get_by_role("button", name="Clear filters").click()
    wacht_tot(t.page, lambda: t.titels() == namen(30, 21))


def test_zoeken_kijkt_in_alles_wat_geladen_is(tab):
    t = tab(api=NepApi(veel(30, per_release=3))).open()
    veld = t.page.get_by_label("Search loaded updates")
    veld.fill("Post 3")
    assert "Post 3" in t.titels(), "ook wat nog niet in beeld stond"
    expect(t.page.locator("#cl-meer")).to_be_hidden()
    veld.fill("")
    assert t.titels() == namen(30, 21)


def test_een_verwant_bericht_dat_nog_niet_in_beeld_was_opent_in_zijn_regel(tab):
    posts = veel(30, per_release=3)
    posts[0]["related"] = ["p-5"]
    t = tab(api=NepApi(posts)).open()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-30"]').click()
    t.page.locator('.cl-verwant a[data-slug="p-5"]').click()
    expect(kop_ok(t)).to_have_text("Post 5")
    expect(t.page.locator('[data-rij="p-5"] .cl-bericht')).to_be_visible()
    assert t.titels() == namen(30, 1), "per tien, tot voorbij het geopende bericht"
    expect(t.page.locator('[data-rij="p-5"] .cl-kaart-titel')).to_be_in_viewport()


def test_een_directe_link_verder_in_de_lijst_staat_in_beeld_onder_de_uitloop(tab):
    t = tab(api=NepApi(veel(30, per_release=3))).open("/v2/changelog.html#p-5", wacht='[data-rij="p-5"] .cl-bericht')
    expect(t.page.locator('[data-rij="p-5"] .cl-kaart-titel')).to_be_in_viewport()
    assert t.page.locator("#cl-kader").evaluate("k => k.scrollTop") > 0
    kader = t.page.locator("#cl-kader").bounding_box()
    assert t.page.locator('[data-rij="p-5"]').bounding_box()["y"] >= kader["y"] + 24 - 1


# ---- Doorklikken vanuit een bericht ----------------------------------------------
def _verwante_posts():
    posts = veel(30, per_release=3)
    posts[0]["related"] = ["p-22"]          # p-30 -> p-22: ver naar beneden, de regel staat er al
    posts[8]["related"] = ["p-30"]          # p-22 -> p-30: ver naar boven
    return posts


def _volg(t, link, slug, toetsen):
    """Volg `link` en controleer: de regel van `slug` is open, in beeld buiten de uitloop, en heeft de focus."""
    if toetsen:
        link.focus()
        t.page.keyboard.press("Enter")
    else:
        link.click()
    expect(t.page.locator(f'[data-rij="{slug}"] .cl-bericht')).to_be_visible()
    expect(t.page.locator(f'#cl-releases a.cl-kaart-link[data-slug="{slug}"]')).to_be_focused()

    def in_beeld():
        return t.page.evaluate("""(slug) => {
            const k = document.getElementById('cl-kader'), kr = k.getBoundingClientRect();
            const r = document.querySelector(`[data-rij="${slug}"]`).getBoundingClientRect();
            const schuift = getComputedStyle(k).overflowY === 'auto';
            const boven = schuift ? kr.top + 24 : document.querySelector('[data-nav]').getBoundingClientRect().bottom;
            const onder = schuift ? Math.min(kr.bottom - 64, innerHeight) : innerHeight;
            return r.top >= boven - 1 && r.top + 40 <= onder + 1; }""", slug)

    wacht_tot(t.page, in_beeld, 5)


@pytest.mark.parametrize("toetsen", [False, True], ids=["muis", "toetsenbord"])
@pytest.mark.parametrize("breed,hoog", [(1280, 900), (375, 800)])
def test_doorklikken_naar_een_regel_die_er_al_staat_brengt_hem_in_beeld_met_de_focus(tab, breed, hoog, toetsen):
    t = tab(api=NepApi(_verwante_posts()), breed=breed, hoog=hoog).open()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-30"]').click()
    _volg(t, t.page.locator('.cl-verwant a[data-slug="p-22"]'), "p-22", toetsen)
    _volg(t, t.page.locator('.cl-verwant a[data-slug="p-30"]'), "p-30", toetsen)
    _volg(t, t.page.locator(".cl-buur.is-ouder"), "p-27", toetsen)
    _volg(t, t.page.locator(".cl-buur.is-nieuwer"), "p-30", toetsen)
    assert len(t.titels()) == 10


def test_de_terugknop_vanuit_een_bericht_houdt_de_focus(tab):
    t = tab(api=NepApi(_verwante_posts())).open()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-30"]').click()
    _volg(t, t.page.locator('.cl-verwant a[data-slug="p-22"]'), "p-22", False)
    t.page.locator("#cl-kopieer").focus()
    t.page.go_back()
    expect(t.page.locator('[data-rij="p-30"] .cl-bericht')).to_be_visible()
    expect(t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-30"]')).to_be_focused()


def test_doorklikken_naar_een_bericht_buiten_de_lijst_zet_de_focus_op_dat_bericht(tab):
    posts = veel(30)
    posts[0]["related"] = ["p-2"]           # nog niet geladen
    t = tab(api=NepApi(posts)).open()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-30"]').click()
    t.page.locator('.cl-verwant a[data-slug="p-2"]').click()
    expect(t.page.locator("#cl-detail .cl-bericht")).to_be_visible()
    expect(t.page.locator("#cl-detail")).to_be_focused()
    expect(t.page.locator("#cl-detail .cl-bericht-label")).to_be_in_viewport()
    assert t.page.locator("#cl-kader").evaluate("k => k.scrollTop") == 0


def test_een_klik_op_een_regel_zelf_verschuift_niets(tab):
    t = tab(api=NepApi(veel(30))).open()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-29"]').click()
    expect(t.page.locator(".cl-bericht")).to_be_visible()
    t.page.wait_for_timeout(200)
    assert t.page.locator("#cl-kader").evaluate("k => k.scrollTop") == 0 and t.page.evaluate("scrollY") == 0


# ---- Het kader en de tijdlijn ---------------------------------------------------
def _maten(page):
    return page.evaluate("""() => {
        const k = document.getElementById('cl-kader'), f = document.getElementById('cl-filters'), s = getComputedStyle(k);
        return {overflow: s.overflowY, max: s.maxHeight, hoog: k.getBoundingClientRect().height, inhoud: k.scrollHeight,
                plak: getComputedStyle(f).position, scherm: innerHeight, breed: document.documentElement.scrollWidth <= innerWidth,
                dwars: k.scrollWidth <= k.clientWidth,
                voet: document.querySelector('footer').getBoundingClientRect().top - k.getBoundingClientRect().bottom};
    }""")


@pytest.mark.parametrize("breed,hoog,minstens", [(1280, 900, 601), (1280, 800, 480), (1920, 1080, 750), (1100, 720, 420)])
def test_breed_scherm_heeft_een_hoog_kader_tot_vlak_boven_de_onderrand(tab, breed, hoog, minstens):
    t = tab(api=NepApi(veel(30)), breed=breed, hoog=hoog).open()
    wacht_tot(t.page, lambda: t.page.locator("#cl-tags button").count() > 1)
    m = _maten(t.page)
    assert m["overflow"] == "auto" and m["plak"] == "static" and m["breed"] and m["dwars"], m
    assert m["inhoud"] > m["hoog"] >= minstens and m["voet"] < 140, m
    vak = t.page.locator("#cl-kader").bounding_box()
    assert 900 <= vak["width"] <= 940 or breed < 1100 + 40, vak
    assert 40 <= hoog - (vak["y"] + vak["height"]) <= 60, (vak, hoog)
    _uitloop(t, False, True)
    t.page.locator("#cl-kader").evaluate("k => k.scrollTop = k.scrollHeight")
    _uitloop(t, True, False)
    expect(t.page.locator("#cl-meer")).to_be_in_viewport(ratio=1)
    assert t.page.evaluate("scrollY") == 0


def test_het_kader_heeft_geen_rand_en_geen_eigen_achtergrond_en_de_tekst_blijft_smal(tab):
    posts = veel(12)
    posts[0]["summary"] = "word " * 80
    t = tab(api=NepApi(posts)).open()
    stijl = t.page.locator("#cl-kader").evaluate("""k => { const s = getComputedStyle(k);
        return [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth, s.borderTopLeftRadius,
                s.backgroundColor, s.backgroundImage, s.boxShadow, s.maskImage.split('linear-gradient').length - 1]; }""")
    assert stijl == ["0px"] * 5 + ["rgba(0, 0, 0, 0)", "none", "none", 1], stijl
    tekst = t.page.locator(".cl-kaart-tekst").first
    maat = tekst.evaluate("n => [n.getBoundingClientRect().width, parseFloat(getComputedStyle(n).fontSize)]")
    assert maat[0] <= 48 * maat[1], maat


@pytest.fixture(scope="module")
def browser_met_balk(motor):
    """Headless Chromium verbergt schuifbalken; deze niet."""
    b = motor.chromium.launch(ignore_default_args=["--hide-scrollbars"])
    yield b
    b.close()


@pytest.mark.parametrize("thema", ["licht", "donker"])
def test_de_schuifbalk_is_er_alleen_bij_aanwijzen_of_focus_en_heeft_geen_pijltjes(browser_met_balk, server, thema):
    Image = pytest.importorskip("PIL.Image")
    t = Tab(browser_met_balk, server, api=NepApi(veel(30)), thema=thema)
    try:
        t.open()
        k = t.page.locator("#cl-kader")
        assert k.evaluate("k => k.offsetWidth - k.clientWidth") == 8, "een dunne balk met een vaste ruimte"
        _schuif(t, 200)
        _uitloop(t, True, True)
        vak = k.bounding_box()
        strook = {"x": vak["x"] + vak["width"] - 8, "y": vak["y"] + 26, "width": 8, "height": vak["height"] - 94}

        def kleuren(hoogte=None):
            t.page.wait_for_timeout(250)
            beeld = Image.open(io.BytesIO(t.page.screenshot(clip={**strook, "height": hoogte or strook["height"]}))).convert("RGB")
            return {c for _n, c in beeld.getcolors(100000)}

        t.page.mouse.move(5, 5)
        rust = kleuren()
        assert len(rust) == 1, ("in rust is er niets te zien", rust)
        t.page.mouse.move(vak["x"] + 200, vak["y"] + 200)
        assert len(kleuren()) > 1, "bij aanwijzen is de balk er"
        assert kleuren(10) == rust, "geen pijltje bovenaan"
        t.page.mouse.move(5, 5)
        assert kleuren() == rust
        t.page.locator("#cl-releases a.cl-kaart-link").nth(3).focus()
        _schuif(t, 200)
        assert len(kleuren()) > 1, "met de focus in het kader ook"
        t.page.locator("#cl-zoek").focus()
        t.page.mouse.move(vak["x"] + 200, vak["y"] + 200)
        voor = k.evaluate("k => k.scrollTop")
        t.page.mouse.wheel(0, 300)
        wacht_tot(t.page, lambda: k.evaluate("k => k.scrollTop") >= voor + 250)
        assert not t.fouten, t.fouten
    finally:
        t.sluit()


# ---- De uitloop boven en onder ---------------------------------------------------
def _uitloop(t, boven, onder):
    """Wacht tot de twee klassen kloppen; geeft het masker zoals de browser het ziet."""
    kader = t.page.locator("#cl-kader")
    wacht_tot(t.page, lambda: kader.evaluate(
        "k => [k.classList.contains('is-meer-boven'), k.classList.contains('is-meer-onder')]") == [boven, onder])
    return kader.evaluate("""k => { const s = getComputedStyle(k);
        return [s.maskImage, s.getPropertyValue('--cl-uitloop-boven').trim(), s.getPropertyValue('--cl-uitloop-onder').trim()]; }""")


def _schuif(t, waar):
    t.page.locator("#cl-kader").evaluate(f"k => k.scrollTop = {waar}")


@pytest.mark.parametrize("thema", ["licht", "donker"])
def test_de_uitloop_volgt_het_schuiven(tab, thema):
    t = tab(api=NepApi(veel(30)), thema=thema).open()
    masker, boven, onder = _uitloop(t, False, True)
    assert "linear-gradient" in masker and (boven, onder) == ("0px", "64px")
    _schuif(t, 200)
    assert _uitloop(t, True, True)[1:] == ["24px", "64px"]
    _schuif(t, "k.scrollHeight - k.clientHeight - 3")
    _uitloop(t, True, True)
    _schuif(t, "k.scrollHeight - k.clientHeight - 2")
    assert _uitloop(t, True, False)[2] == "0px"
    _schuif(t, "k.scrollHeight")
    _uitloop(t, True, False)
    laatste = t.page.locator("#cl-releases .cl-kaart").last.bounding_box()
    vak = t.page.locator("#cl-kader").bounding_box()
    assert laatste["y"] + laatste["height"] <= vak["y"] + vak["height"]
    _schuif(t, 0)
    _uitloop(t, False, True)


@pytest.mark.parametrize("n", [0, 1, 3])
def test_geen_uitloop_als_het_kader_niet_schuift(tab, n):
    posts = veel(n, per_release=3)
    t = tab(api=NepApi(posts), breed=1280, hoog=900).open(wacht="#cl-releases > *")
    t.page.wait_for_timeout(200)
    if n < 3:
        _uitloop(t, False, False)
    else:
        m = _maten(t.page)
        _uitloop(t, False, m["inhoud"] > m["hoog"] + 2)
        assert m["inhoud"] <= m["hoog"] + 2, ("drie berichten passen in het kader", m)


def test_de_uitloop_komt_terug_na_meer_laden_en_volgt_filteren_zoeken_en_openen(tab):
    posts = veel(30)
    for p in posts[-2:]:
        p["kind"] = "security"
    t = tab(api=NepApi(posts)).open()
    _schuif(t, "k.scrollHeight")
    _uitloop(t, True, False)
    t.page.locator("#cl-meer").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)
    _uitloop(t, True, True)
    t.page.locator('#cl-soorten [data-soort="security"]').click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(2)
    _uitloop(t, False, False)
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-2"]').click()           # open: nu is het te hoog voor het kader
    expect(t.page.locator(".cl-bericht")).to_be_visible()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-1"]').scroll_into_view_if_needed()
    t.page.get_by_role("button", name="Clear filters").click()
    wacht_tot(t.page, lambda: len(t.titels()) >= 10)
    _uitloop(t, t.page.locator("#cl-kader").evaluate("k => k.scrollTop > 0"), True)
    t.page.get_by_label("Search loaded updates").fill("Post 30")
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(1)
    wacht_tot(t.page, lambda: not t.page.locator("#cl-kader").evaluate("k => k.classList.contains('is-meer-boven')"))


def test_de_uitloop_verdwijnt_als_het_venster_smal_wordt(tab):
    t = tab(api=NepApi(veel(30))).open()
    _uitloop(t, False, True)
    t.page.set_viewport_size({"width": 900, "height": 900})
    assert _uitloop(t, False, False)[0] == "none"
    t.page.set_viewport_size({"width": 1280, "height": 900})
    _uitloop(t, False, True)


@pytest.mark.parametrize("breed,hoog", [(375, 800), (1032, 1376), (1280, 500)])
def test_smal_of_laag_scherm_heeft_geen_eigen_scroll(tab, breed, hoog):
    t = tab(api=NepApi(veel(30)), breed=breed, hoog=hoog).open()
    m = _maten(t.page)
    assert m["overflow"] == "visible" and m["max"] == "none" and m["plak"] == "static" and m["breed"], m
    t.page.locator("#cl-meer").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)


@pytest.mark.parametrize("breed", [375, 1280])
@pytest.mark.parametrize("n", [3, 30])
def test_de_lijn_en_de_punten_blijven_kloppen(tab, breed, n):
    posts = veel(n)
    for p in posts[::2]:
        p["kind"] = "fixed"
    t = tab(api=NepApi(posts), breed=breed, hoog=800).open()

    def klopt():
        u = t.page.evaluate("""() => {
            const lijn = document.getElementById('cl-releases'), l = getComputedStyle(lijn, '::before'), r = lijn.getBoundingClientRect();
            const midden = r.left + parseFloat(l.left) + parseFloat(l.width) / 2;
            const boven = r.top + parseFloat(l.top), onder = boven + parseFloat(l.height);
            return [...lijn.querySelectorAll('.cl-release-kop')].map(k => {
                const p = getComputedStyle(k, '::before'), kr = k.getBoundingClientRect();
                const x = kr.left + parseFloat(p.left) + parseFloat(p.width) / 2, y = kr.top + parseFloat(p.top) + parseFloat(p.height) / 2;
                // de lijn begint in het eerste punt (dat is 11 px hoog) en loopt door tot onder het laatste
                return [Math.abs(x - midden), y + 5.5 >= boven && y <= onder, Math.abs(onder - r.bottom)];
            });
        }""")
        assert u and all(dx <= 1 and binnen and eind <= 1 for dx, binnen, eind in u), u

    klopt()
    if n > 10:
        t.page.locator("#cl-meer").click()
        expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)
        klopt()
    else:
        expect(t.page.locator("#cl-meer")).to_be_hidden()
    t.page.locator('#cl-soorten [data-soort="fixed"]').click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(min(10, (n + 1) // 2))
    klopt()


@pytest.mark.parametrize("paginascroll", [0, 5000])
def test_toetsenbordfocus_in_het_kader_blijft_buiten_de_uitloop(tab, paginascroll):
    t = tab(api=NepApi(veel(30, per_release=3)), breed=1280, hoog=900).open()
    t.page.locator("#cl-meer").click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(20)
    t.page.locator("#cl-titel").focus()
    _schuif(t, 0)
    t.page.evaluate(f"window.scrollTo({{top: {paginascroll}, behavior: 'instant'}})")

    def vrij(stap):
        t.page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))")
        u = t.page.evaluate("""() => { const a = document.activeElement, k = document.getElementById('cl-kader');
            const kr = k.getBoundingClientRect(), s = getComputedStyle(k);
            const r = (a.matches('.cl-kaart-link') ? a.closest('.cl-kaart') : a).getBoundingClientRect();
            const boven = parseFloat(s.getPropertyValue('--cl-uitloop-boven')), onder = parseFloat(s.getPropertyValue('--cl-uitloop-onder'));
            const nav = document.querySelector('[data-nav]').getBoundingClientRect().bottom;
            return {wie: a.dataset.slug || a.dataset.tag || a.tagName, ring: a.matches(':focus-visible'), in_kader: k.contains(a),
                    boven: r.top - (kr.top + boven), onder: (kr.bottom - onder) - r.bottom, scherm: r.top >= nav - 1 && r.bottom <= innerHeight + 1}; }""")
        if u["in_kader"]:
            assert u["ring"] and u["boven"] >= -1 and u["onder"] >= -1 and u["scherm"], (stap, u)
        return u

    for toets in ["j"] * 20 + ["k"] * 19:
        t.page.keyboard.press(toets)
        u = vrij(toets)
    assert u["wie"] == "p-30" and u["in_kader"]
    gezien = 0
    for toets in ["Tab"] * 24 + ["Shift+Tab"] * 12:
        t.page.keyboard.press(toets)
        gezien += vrij(toets)["in_kader"]
    assert gezien >= 30


def test_na_meer_laden_met_het_toetsenbord_staat_het_eerste_nieuwe_buiten_de_uitloop(tab):
    t = tab(api=NepApi(veel(30))).open()
    t.page.locator("#cl-meer").focus()
    t.page.keyboard.press("Enter")
    expect(t.page.locator('#cl-releases a.cl-kaart-link[data-slug="p-20"]')).to_be_focused()
    _uitloop(t, True, True)
    rij, vak = t.page.locator('[data-rij="p-20"]').bounding_box(), t.page.locator("#cl-kader").bounding_box()
    assert rij["y"] >= vak["y"] + 24 - 1 and rij["y"] + rij["height"] <= vak["y"] + vak["height"] - 64 + 1, (rij, vak)


# ---- De filters --------------------------------------------------------------
def test_de_tags_komen_uit_de_api_met_aantallen_en_zonder_lege(tab):
    t = tab().open()
    chips = t.page.locator("#cl-tags button")
    expect(chips.first).to_have_text("All")
    teksten = chips.all_text_contents()
    assert "economy 3" in teksten and "orgs 3" in teksten
    assert not any(x.startswith(("app", "premium")) for x in teksten), "tags zonder berichten niet"
    assert t.page.locator('#cl-tags [data-tag="economy"]').get_attribute("title") == "Shards, shops, rewards and games."


def test_filteren_op_tag_en_soort_staat_in_het_adres_en_gaat_naar_de_api(tab):
    t = tab().open("/v2/changelog.html?site=v2")
    t.page.locator('#cl-tags [data-tag="economy"]').click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(3)
    assert _focus(t.page)[2].startswith("economy"), "de focus blijft op de gekozen tag"
    t.page.locator('#cl-soorten [data-soort="changed"]').click()
    expect(t.page.locator("#cl-releases .cl-kaart")).to_have_count(1)
    assert t.titels() == ["A faster shop"]
    assert parse_qs(urlsplit(t.page.url).query) == {"site": ["v2"], "kind": ["changed"], "tag": ["economy"]}
    assert _vraag(t)[-1] == {"limit": "10", "kind": "changed", "tag": "economy"}
    assert t.page.locator('#cl-soorten [aria-pressed="true"]').all_text_contents() == ["Changed"]
    t.page.get_by_role("button", name="Clear filters").click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(7)
    assert parse_qs(urlsplit(t.page.url).query) == {"site": ["v2"]}


def test_een_gedeelde_link_met_filters_werkt_meteen(tab):
    t = tab().open("/v2/changelog.html?tag=orgs&kind=added")
    assert t.titels() == ["See where your shards came from", "Election results in one place"]
    assert _vraag(t) == [{"limit": "10", "kind": "added", "tag": "orgs"}]
    expect(t.page.locator('#cl-tags [data-tag="orgs"]')).to_have_attribute("aria-pressed", "true")


@pytest.mark.parametrize("vraag", ["?kind=nope&tag=%3Cimg%3E", "?kind=__proto__&tag=a%20b", "?kind=constructor"])
def test_onzin_in_het_adres_wordt_genegeerd(tab, vraag):
    t = tab().open(f"/v2/changelog.html{vraag}")
    assert _vraag(t) == [{"limit": "10"}]


def test_load_more_houdt_het_filter_vast(tab):
    posts = [bericht(f"p-{n}", f"Post {n}", "fixed", ["bot"], f"2.{n}.0", f"2026-01-{n:02d}") for n in range(14, 0, -1)]
    t = tab(api=NepApi(posts)).open("/v2/changelog.html?kind=fixed")
    t.page.locator("#cl-meer").click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(14)
    assert _vraag(t)[-1] == {"limit": "10", "kind": "fixed", "before": "p-5"}


# ---- Zoeken -------------------------------------------------------------------
@pytest.mark.parametrize("vraag,verwacht", [
    ("SHARDS came", ["See where your shards came from"]),
    ("histroy", ["See where your shards came from"]),                   # verwisselde letters
    ("remnd vote", ["Vote reminders"]),                                  # een letter weg
    ("quicker", ["A faster shop"]),                                      # staat alleen in de samenvatting
    ("board  closes", ["A clearer challenge board"]),
])
def test_zoeken_is_los_en_hoofdletterongevoelig(tab, vraag, verwacht):
    t = tab().open()
    t.page.get_by_label("Search loaded updates").fill(vraag)
    assert t.titels() == verwacht


def test_zoeken_doet_geen_enkel_verzoek_en_zegt_waar_het_zoekt(tab):
    t = tab(api=NepApi(veel(30))).open()
    wacht_tot(t.page, lambda: t.api.vragen("/api/site/changelog/tags"))
    voor = len(t.api.verzoeken)
    veld = t.page.get_by_label("Search loaded updates")
    veld.press_sequentially("zzzzqq", delay=10)
    expect(t.page.get_by_role("heading", name="No updates match")).to_be_visible()
    assert "Only the updates loaded so far are searched" in t.page.locator("#cl-releases").inner_text()
    expect(t.page.locator("#cl-meer")).to_be_visible()
    t.page.wait_for_timeout(300)
    assert len(t.api.verzoeken) == voor
    t.page.locator("#cl-wis-leeg").click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(10)
    assert veld.input_value() == "" and len(t.api.verzoeken) == voor
    assert _focus(t.page)[1] == "cl-zoek"


def test_een_enter_in_het_zoekveld_herlaadt_de_pagina_niet(tab):
    t = tab().open()
    t.page.evaluate("window.__zelfde = true")
    t.page.get_by_label("Search loaded updates").fill("shop")
    t.page.keyboard.press("Enter")
    t.page.wait_for_timeout(300)
    assert t.page.evaluate("window.__zelfde") is True and t.titels() == ["A faster shop"]


# ---- Een bericht ----------------------------------------------------------------
def test_een_regel_opent_het_bericht_en_de_terugknop_werkt(tab):
    t = tab().open("/v2/changelog.html?tag=economy")
    t.page.evaluate("window.__zelfde = true")
    t.page.locator(".cl-kaart").first.click(position={"x": 30, "y": 40})       # ergens op de regel, niet op de titel
    expect(kop_ok(t)).to_have_text("See where your shards came from")
    assert urlsplit(t.page.url).fragment == "payout-history" and "tag=economy" in t.page.url
    assert _focus(t.page)[1] == "payout-history", "de focus blijft op de regel die openklapte"
    assert t.page.title() == "See where your shards came from - Changelog - Bucky"
    expect(t.page.locator("#cl-releases")).to_be_visible()
    vak = t.page.locator(".cl-bericht")
    assert "Version 1.4.0" in vak.text_content() and "20 March 2026" in vak.text_content()
    assert vak.locator(".cl-tekst p").count() == 2 and vak.locator(".cl-tekst li").count() == 3
    assert vak.locator(".cl-tag").all_text_contents() == ["economy", "orgs"]
    aantal = len(_vraag(t))
    t.page.go_back()
    expect(t.page.locator(".cl-bericht")).to_have_count(0)
    expect(t.page.locator("#cl-lijst")).to_be_visible()
    assert urlsplit(t.page.url).fragment == "" and t.page.title() == "Changelog - Bucky"
    assert _focus(t.page)[1] == "payout-history", "de focus gaat terug naar de regel"
    assert t.page.evaluate("window.__zelfde") is True
    assert len([q for q in _vraag(t) if q["limit"] == "10"]) == len([q for q in _vraag(t)[:aantal] if q["limit"] == "10"])
    t.page.go_forward()
    expect(kop_ok(t)).to_be_visible()


def test_een_directe_link_opent_het_bericht(tab):
    t = tab().open("/v2/changelog.html#safer-sessions", wacht=".cl-bericht")
    expect(kop_ok(t)).to_have_text("Safer sign-in")
    terug(t).click()
    t.page.wait_for_selector("#cl-releases .cl-release")
    assert urlsplit(t.page.url).fragment == ""
    t.page.go_back()
    expect(kop_ok(t)).to_have_text("Safer sign-in")


def test_more_like_this_is_aanklikbaar_en_terug_gaat_in_een_keer(tab):
    t = tab().open()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="payout-history"]').click()
    expect(t.page.get_by_role("heading", name="More like this")).to_be_visible()
    assert verwant(t) == ["A clearer challenge board", "A faster shop"]
    t.page.locator('.cl-verwant a[data-slug="faster-shop"]').click()
    expect(kop_ok(t)).to_have_text("A faster shop")
    expect(t.page.get_by_role("heading", name="More like this")).to_have_count(0)
    terug(t).click()
    expect(t.page.locator("#cl-lijst")).to_be_visible()
    assert urlsplit(t.page.url).fragment == ""


def test_hoogstens_drie_verwante_en_nooit_zichzelf(tab):
    api = NepApi()
    api.posts[0]["related"] = ["payout-history", "challenge-board", "faster-shop", "card-images", "vote-reminder"]
    t = tab(api=api).open("/v2/changelog.html#payout-history", wacht=".cl-verwant")
    assert verwant(t) == ["A clearer challenge board", "A faster shop", "Cards load again"]


def test_vorige_en_volgende_release(tab):
    t = tab().open("/v2/changelog.html#payout-history", wacht=".cl-buren:not([hidden])")
    knoppen = t.page.locator(".cl-buur")
    assert buren_namen(t) == ["Previous release (1.3.1)"]
    knoppen.first.click()
    expect(kop_ok(t)).to_have_text("A faster shop")
    expect(knoppen).to_have_count(2)
    assert buren_namen(t) == ["Previous release (1.3.0)", "Next release (1.4.0)"]
    t.page.get_by_role("link", name="Next release (1.4.0)").click()
    expect(kop_ok(t)).to_have_text("See where your shards came from")


def test_vorige_release_voorbij_de_eerste_bladzijde(tab):
    posts = [bericht(f"p-{n}", f"Post {n}", "added", ["bot"], f"2.{n}.0", "2026-01-01") for n in range(45, 0, -1)]
    t = tab(api=NepApi(posts)).open("/v2/changelog.html#p-6", wacht=".cl-buren:not([hidden])")
    assert buren_namen(t) == ["Previous release (2.5.0)", "Next release (2.7.0)"]
    # 2.6.0 staat onderaan de tweede bladzijde: voor de oudere buur is de derde nodig (de lijst van vijf telt hier niet mee).
    assert [q.get("before") for q in _vraag(t) if q["limit"] == "20"] == [None, "p-26", "p-6"]
    t.page.evaluate("location.hash = '#p-1'")
    wacht_tot(t.page, lambda: buren_namen(t) == ["Next release (2.2.0)"])


def test_zonder_releaselijst_blijft_het_bericht_leesbaar(tab):
    api = NepApi()
    api.storing["lijst"] = [503, 503]       # B en C vragen de lijst zelf ook: dan mislukken beide verzoeken
    t = tab(api=api).open("/v2/changelog.html#payout-history", wacht=".cl-bericht")
    wacht_tot(t.page, lambda: _vraag(t))
    t.page.wait_for_timeout(300)
    expect(t.page.locator(".cl-buren")).to_be_hidden()
    expect(t.page.locator(".cl-tekst")).to_be_visible()


def test_copy_link_zet_het_adres_van_het_bericht_op_het_klembord(tab):
    t = tab().open("/v2/changelog.html?tag=economy&site=v2#faster-shop", wacht="#cl-kopieer")
    t.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=t.basis)
    t.page.locator("#cl-kopieer").click()
    expect(t.page.locator(".cl-gekopieerd")).to_have_text("Link copied.")
    assert t.page.evaluate("navigator.clipboard.readText()") == f"{t.basis}/v2/changelog.html#faster-shop"


def test_zonder_klembord_staat_de_link_klaar_om_te_kopieren(tab):
    t = tab().open("/v2/changelog.html#faster-shop", wacht="#cl-kopieer")
    t.page.evaluate("() => { Object.defineProperty(navigator, 'clipboard', {configurable: true, value: undefined}); }")
    t.page.locator("#cl-kopieer").click()
    veld = t.page.get_by_label("Link to this update")
    assert veld.input_value() == f"{t.basis}/v2/changelog.html#faster-shop"
    assert veld.evaluate("v => document.activeElement === v && v.selectionEnd - v.selectionStart === v.value.length")


# ---- De staten ------------------------------------------------------------------
def test_laden_toont_een_skelet_en_na_een_tijdje_dat_het_nog_bezig_is(tab):
    api = NepApi()
    api.storing["lijst"] = ["hang"]
    t = tab(api=api)
    t.page.clock.install()
    t.open(wacht="#cl-laden:not([hidden])")
    expect(t.page.locator("#cl-laden .cl-skelet").first).to_be_visible()
    expect(t.page.locator("#cl-traag")).to_be_hidden()
    expect(t.page.get_by_role("heading", name="Changelog", level=1)).to_be_visible()
    t.page.clock.run_for(4500)
    expect(t.page.locator("#cl-traag")).to_be_visible()
    t.page.clock.run_for(9000)                                      # voorbij het geduld: Retry in plaats van eeuwig wachten
    expect(t.page.locator("#cl-opnieuw")).to_be_visible()
    expect(t.page.locator("#cl-laden")).to_be_hidden()


@pytest.mark.parametrize("storing", [503, 404, 500, 429, "afbreken", "onzin"])
def test_een_onbeschikbare_api_geeft_een_rustige_staat_met_retry(tab, storing):
    api = NepApi()
    api.storing = {"lijst": [storing], "tags": [storing], "versie": [storing]}
    t = tab(api=api).open(wacht="#cl-opnieuw")
    inhoud = t.page.locator("main").inner_text()
    assert "The changelog is not available right now" in inhoud and "Try" in inhoud or "try" in inhoud
    for technisch in ("503", "404", "500", "429", "HTTP", "undefined", "fetch"):
        assert technisch not in inhoud
    expect(t.page.get_by_role("heading", name="Changelog", level=1)).to_be_visible()
    expect(t.page.locator("[data-platform-versie]")).to_be_hidden()
    expect(t.page.locator("#cl-tagveld")).to_be_hidden()
    expect(t.page.locator("footer")).to_be_visible()
    t.page.locator("#cl-opnieuw").click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(7)
    expect(t.page.locator("#cl-tagveld")).to_be_visible()


def test_een_gekozen_tag_is_uit_te_zetten_als_de_tags_niet_laden(tab):
    api = NepApi()
    api.storing["tags"] = [503]
    t = tab(api=api).open("/v2/changelog.html?tag=economy")
    expect(t.page.locator('#cl-tags [data-tag="economy"]')).to_be_visible()
    t.page.locator('#cl-tags [data-tag=""]').click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(7)


def test_een_filter_zonder_treffers(tab):
    t = tab().open("/v2/changelog.html?kind=security&tag=orgs", wacht="#cl-wis-leeg")
    expect(t.page.get_by_role("heading", name="No updates match")).to_be_visible()
    expect(t.page.locator("#cl-meer")).to_be_hidden()
    t.page.locator("#cl-wis-leeg").click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(7)
    assert urlsplit(t.page.url).query == ""


def test_een_logboek_zonder_berichten(tab):
    t = tab(api=NepApi([])).open(wacht="#cl-releases .cl-staat")
    expect(t.page.get_by_role("heading", name="No updates yet")).to_be_visible()
    expect(t.page.locator("#cl-wis-leeg")).to_have_count(0)
    expect(t.page.locator("#cl-tagveld")).to_be_hidden()
    expect(t.page.locator("#cl-meer")).to_be_hidden()


@pytest.mark.parametrize("hash_", ["does-not-exist", "Not_A_Slug", "tags", "..%2F..%2Fv1%2Fbeheer", "%E0%A4%A", "a" * 61])
def test_een_onbekend_of_vreemd_anker_geeft_niet_gevonden(tab, hash_):
    t = tab().open(f"/v2/changelog.html#{hash_}", wacht=".cl-detail-titel")
    expect(t.page.locator(".cl-detail-titel")).to_have_text("That update doesn't exist")
    gevraagd = [p for _m, p, _q in t.api.verzoeken if p.startswith("/api/site/changelog/") and not p.endswith("/tags")]
    assert gevraagd == (["/api/site/changelog/does-not-exist"] if hash_ == "does-not-exist" else [])
    terug(t).click()
    expect(t.page.locator("#cl-releases h2")).to_have_count(7)


@pytest.mark.parametrize("storing", [503, 500, "afbreken", "onzin"])
def test_een_bericht_dat_niet_laadt_biedt_retry(tab, storing):
    api = NepApi()
    api.storing["bericht"] = [storing]
    t = tab(api=api).open("/v2/changelog.html#faster-shop", wacht="#cl-bericht-opnieuw")
    expect(t.page.locator(".cl-detail-titel")).to_have_text("This update is not available right now")
    t.page.wait_for_timeout(300)                  # de lijst komt er bij B en C ook bij: de melding blijft staan
    expect(t.page.locator(".cl-detail-titel")).to_have_text("This update is not available right now")
    t.page.locator("#cl-bericht-opnieuw").click()
    expect(kop_ok(t)).to_have_text("A faster shop")


def test_een_traag_oud_antwoord_overschrijft_niets(tab):
    api = NepApi()
    t = tab(api=api).open()
    api.storing["bericht"] = ["hang"]
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="faster-shop"]').click()
    expect(t.page.locator(".cl-detail-skelet")).to_be_visible()
    t.page.go_back()
    expect(t.page.locator("#cl-lijst")).to_be_visible()
    api.hangend.pop().fulfill(status=503, body="{}", headers={"Access-Control-Allow-Origin": "*"})
    t.page.wait_for_timeout(200)
    expect(t.page.locator("#cl-lijst")).to_be_visible()
    expect(t.page.locator(".cl-bericht, .cl-detail-skelet, .cl-detail-titel")).to_have_count(0)


def test_zonder_javascript_staat_er_uitleg(browser, server):
    ctx = browser.new_context(java_script_enabled=False)
    page = ctx.new_page()
    page.route("**/*", lambda r: r.continue_() if "127.0.0.1" in r.request.url else r.abort())
    page.goto(f"{server}/v2/changelog.html")
    assert "needs JavaScript" in page.content()
    expect(page.locator("#cl-laden")).to_be_hidden()
    ctx.close()


# ---- De voet en de deur van v1 --------------------------------------------------
@pytest.mark.parametrize("pad", ["/v2/changelog.html", "/v2/index.html?site=v2", "/v2/privacy.html?site=v2",
                                 "/contact.html?site=v1", "/privacy.html?site=v1", "/premium.html"])
def test_de_voet_toont_de_versie_van_de_api(tab_los, pad):
    t = tab_los(api=NepApi(versie="1.4.0")).open(pad, wacht=None)
    plek = t.page.locator("footer [data-platform-versie]")
    expect(plek).to_have_text("v1.4.0")
    expect(plek).to_be_visible()
    assert plek.get_attribute("href") == "changelog.html"


@pytest.mark.parametrize("storing,versie", [(503, "1.4.0"), (404, "1.4.0"), ("afbreken", "1.4.0"), ("onzin", "1.4.0"),
                                            (None, "<img src=x onerror=alert(1)>"), (None, "latest"), (None, None)])
@pytest.mark.parametrize("pad", ["/v2/privacy.html?site=v2", "/privacy.html?site=v1"])
def test_zonder_geldige_versie_staat_er_niets_en_geen_melding(tab_los, pad, storing, versie):
    api = NepApi(versie=versie)
    if storing:
        api.storing["versie"] = [storing]
    t = tab_los(api=api).open(pad, wacht=None)
    wacht_tot(t.page, lambda: t.api.vragen("/api/site/version"))
    t.page.wait_for_timeout(300)
    plek = t.page.locator("footer [data-platform-versie]")
    expect(plek).to_be_hidden()
    assert plek.text_content() == ""


@pytest.mark.parametrize("versie", ["v1", "v2"])
def test_de_v1_pagina_stuurt_door_met_filter_en_anker(tab_los, versie):
    t = tab_los().open(f"/changelog.html?site={versie}&tag=economy#faster-shop", wacht=".cl-bericht")
    doel = urlsplit(t.page.url)
    assert doel.path == "/v2/changelog.html" and doel.fragment == "faster-shop" and "tag=economy" in doel.query
    t.page.wait_for_timeout(500)
    assert urlsplit(t.page.url).path == "/v2/changelog.html", "geen sprong terug"


# ---- Veiligheid -------------------------------------------------------------------
VIES = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>"\'><svg onload=window.__xss=3>'


def _vijandig():
    api = NepApi([
        bericht("nasty", VIES, "added", ["bot"], VIES, "2026-01-02", VIES,
                [{"type": "paragraph", "text": VIES}, {"type": "list", "items": [VIES, "javascript:window.__xss=4"]},
                 {"type": "html", "html": VIES}], ["other"]),
        bericht("other", VIES, VIES, [VIES], "1.0.0", VIES, VIES),
    ], versie=VIES)
    echt = api.antwoord

    def antwoord(pad, q):
        uit = echt(pad, q)
        if uit is None:
            return None
        status, body = uit
        if pad == "/api/site/changelog/tags":
            body["tags"].append({"tag": VIES, "description": VIES, "count": 3})
        if pad == "/api/site/changelog":
            body["next"] = "../../v1/beheer/changelog/wachtrij"
            body["versions"][0]["entries"] += [
                {"slug": "../../v1/beheer/wie", "title": "traversal"}, {"slug": "javascript:alert(1)", "title": "scheme"},
                {"slug": "tags", "title": "reserved"}]
        if pad == "/api/site/changelog/nasty":
            body["related"] += [{"slug": "//evil.example/x", "title": "evil"}, {"slug": "../beheer", "title": "evil"}]
        return status, body
    api.antwoord = antwoord
    return api


def test_vijandige_tekst_voert_niets_uit_en_blijft_tekst(tab):
    t = tab(api=_vijandig()).open()
    dialogen = []
    t.page.on("dialog", lambda d: (dialogen.append(d.message), d.dismiss()))

    def schoon():
        t.page.wait_for_timeout(300)
        assert t.page.evaluate("window.__xss") is None and not dialogen
        assert t.page.locator("main img, main script, main svg:not(.cl-ic), main iframe, footer img[src='x']").count() == 0
        assert t.page.locator("main a[href^='javascript'], main a[href*='beheer'], main a[href*='evil']").count() == 0

    schoon()
    lijst = t.page.locator("#cl-releases").text_content()
    assert VIES in lijst and "traversal" not in lijst and "scheme" not in lijst and "reserved" not in lijst
    expect(t.page.locator("#cl-meer")).to_be_hidden()
    expect(t.page.locator("[data-platform-versie]")).to_be_hidden()
    t.page.locator('#cl-releases a.cl-kaart-link[data-slug="nasty"]').click()
    expect(kop_ok(t)).to_have_text(VIES)
    expect(t.page.get_by_role("heading", name="More like this")).to_be_visible()
    schoon()
    assert VIES in t.page.locator(".cl-bericht .cl-tekst").text_content()
    assert "evil" not in t.page.locator("main").text_content()
    assert not t.buiten, t.buiten


@pytest.mark.parametrize("api", [None, "vijandig"])
def test_er_gaat_alleen_verkeer_naar_openbare_routes_en_er_blijft_niets_achter(tab, api):
    t = tab(api=_vijandig() if api else NepApi()).open()
    eerste = "nasty" if api else "payout-history"
    t.page.locator(f'#cl-releases a.cl-kaart-link[data-slug="{eerste}"]').click()
    expect(t.page.locator(".cl-bericht")).to_be_visible()
    if not api:
        terug(t).click()
        t.page.locator('#cl-tags [data-tag="economy"]').click()
        t.page.locator("#cl-soorten [data-soort='added']").click()
        t.page.get_by_label("Search loaded updates").fill("vote")
    t.page.wait_for_timeout(500)
    paden = {p for _m, p, _q in t.api.verzoeken}
    for pad in paden - NAV_ROUTES:
        assert OPENBAAR.fullmatch(pad), pad
    assert {m for m, _p, _q in t.api.verzoeken} <= {"GET", "OPTIONS"}
    assert not any("beheer" in p or p.startswith("/api/v1") for p in paden), paden
    opslag = t.page.evaluate("() => JSON.stringify({...localStorage}) + JSON.stringify({...sessionStorage})")
    for stuk in ("payout", "shards", "onerror", "Version 1.4", "__xss"):
        assert stuk not in opslag, stuk


def test_de_openbare_verzoeken_gaan_zonder_cookies(tab_los):
    t = tab_los()
    t.ctx.add_cookies([{"name": "session", "value": "geheim", "domain": "api.buckybot.app", "path": "/",
                        "secure": True, "sameSite": "None"}])
    koppen = []
    t.page.on("request", lambda r: koppen.append(r) if r.url.startswith(f"{API}/api/site/changelog")
              or r.url.startswith(f"{API}/api/site/version") else None)
    t.open()
    wacht_tot(t.page, lambda: len(koppen) >= 3)
    assert all("cookie" not in r.all_headers() for r in koppen)


# ---- Toegankelijkheid en vorm -------------------------------------------------------
def _koppen(page):
    return page.evaluate("""() => [...document.querySelectorAll('main h1, main h2, main h3, main h4')]
        .filter(h => h.getClientRects().length).map(h => Number(h.tagName[1]))""")


@pytest.mark.parametrize("pad", ["", "#payout-history"])
def test_de_koppen_lopen_op_volgorde_en_er_is_een_h1(tab, pad):
    t = tab().open(f"/v2/changelog.html{pad}", wacht=".cl-verwant" if pad else "#cl-releases .cl-release")
    niveaus = _koppen(t.page)
    assert niveaus[0] == 1 and niveaus.count(1) == 1, niveaus
    assert all(b <= a + 1 for a, b in zip(niveaus, niveaus[1:])), niveaus


def test_alles_kan_met_het_toetsenbord_en_de_focus_is_zichtbaar(tab):
    t = tab().open()
    wacht_tot(t.page, lambda: t.page.locator("#cl-tags button").count() > 1)
    gezien = []
    for _ in range(80):
        t.page.keyboard.press("Tab")
        info = t.page.evaluate("""() => { const a = document.activeElement;
            if (!a.closest('main')) return null;
            const ring = (n, p) => { const s = getComputedStyle(n, p); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; };
            return [a.dataset.slug || a.dataset.soort || a.dataset.tag || a.id, ring(a) || ring(a, '::after')]; }""")
        if info:
            assert info[1], f"geen zichtbare focus op {info[0]}"
            gezien.append(info[0])
            if info[0] == "payout-history":
                break
    for naam in ("added", "security", "economy", "cl-zoek", "payout-history"):
        assert naam in gezien, (naam, gezien)
    t.page.keyboard.press("Enter")
    expect(toon_kop(t)).to_be_focused()
    t.page.keyboard.press("Tab")
    assert _focus(t.page)[1] == "cl-kopieer"
    t.page.keyboard.press("Shift+Tab")
    assert "See where your shards" in _focus(t.page)[2]
    t.page.keyboard.press("Enter")
    expect(t.page.locator('#cl-releases a.cl-kaart-link[data-slug="payout-history"]')).to_be_focused()
    expect(t.page.locator(".cl-bericht")).to_have_count(0)


def test_de_skiplink_is_geen_bericht(tab):
    t = tab().open()
    t.page.keyboard.press("Tab")
    t.page.keyboard.press("Enter")
    assert _focus(t.page)[1] == "main" and urlsplit(t.page.url).fragment == ""
    t.page.evaluate("location.hash = '#main'")
    t.page.wait_for_timeout(200)
    expect(t.page.locator("#cl-releases h2")).to_have_count(7)


def test_elke_knop_en_elk_veld_heeft_een_naam(tab):
    t = tab().open()
    zonder = t.page.evaluate("""() => [...document.querySelectorAll('main button, main input, main a')]
        .filter(n => n.getClientRects().length)
        .filter(n => !(n.getAttribute('aria-label') || n.textContent.trim() || (n.labels && n.labels.length)))
        .map(n => n.outerHTML)""")
    assert zonder == []


STATEN = {
    "lijst": ("", "#cl-releases .cl-release", {}),
    "filter": ("?tag=economy", "#cl-releases .cl-release", {}),
    "bericht": ("#payout-history", ".cl-buren:not([hidden])", {}),
    "leeg": ("?kind=security&tag=orgs", "#cl-wis-leeg", {}),
    "fout": ("", "#cl-opnieuw", {"lijst": [503]}),
}


@pytest.mark.parametrize("staat", STATEN)
@pytest.mark.parametrize("thema", ["licht", "donker"])
@pytest.mark.parametrize("breed,hoog", [(390, 844), (1032, 1376), (1280, 900)])
def test_contrast_aa_en_geen_horizontale_scroll(tab, breed, hoog, thema, staat):
    from test_v2_pagina import _AA
    pad, wacht, storing = STATEN[staat]
    api = NepApi()
    api.storing = {k: list(v) for k, v in storing.items()}
    t = tab(api=api, breed=breed, hoog=hoog, thema=thema).open(f"/v2/changelog.html{pad}", wacht=wacht)
    t.page.wait_for_selector("footer [data-platform-versie]:not([hidden])")
    assert t.page.evaluate("document.documentElement.dataset.thema") == thema
    t.page.wait_for_timeout(200)
    uit = t.page.evaluate(_AA)
    assert uit["geteld"] > 15 and uit["fout"] == [], uit["fout"]
    assert t.page.evaluate("document.documentElement.scrollWidth <= innerWidth")


@pytest.mark.parametrize("pad", ["", "#long"])
def test_lange_woorden_geven_op_390_geen_horizontale_scroll(tab, pad):
    lang = "W" * 80
    api = NepApi([bericht("long", lang, "added", ["bot", "x" * 30], "123.456.789", "2026-01-01", lang * 2,
                          [{"type": "paragraph", "text": lang * 4}, {"type": "list", "items": [lang * 2]}])])
    t = tab(api=api, breed=390, hoog=844).open(f"/v2/changelog.html{pad}",
                                               wacht=".cl-tekst" if pad else "#cl-releases .cl-release")
    assert t.page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    breedste = t.page.evaluate("""() => Math.max(...[...document.querySelectorAll('main *')]
        .filter(n => n.getClientRects().length).map(n => n.getBoundingClientRect().right))""")
    assert breedste <= 391, breedste


def test_tikdoelen_op_een_telefoon_zijn_minstens_44(tab):
    t = tab(breed=390, hoog=844).open()
    wacht_tot(t.page, lambda: t.page.locator("#cl-tags button").count() > 1)
    klein = t.page.locator("main button, main input").evaluate_all(
        "n => n.filter(x => x.getClientRects().length && x.getBoundingClientRect().height < 43.5).map(x => x.textContent || x.id)")
    assert klein == []


@pytest.mark.parametrize("beweging", [False, True])
def test_het_skelet_beweegt_alleen_als_beweging_mag(tab, beweging):
    api = NepApi()
    api.storing["lijst"] = ["hang"]
    t = tab(api=api, beweging=beweging).open(wacht="#cl-laden:not([hidden])")
    naam = t.page.locator("#cl-laden .cl-skelet span").first.evaluate("n => getComputedStyle(n).animationName")
    assert (naam == "cl-puls") is beweging
