"""Responsive en toegankelijkheid van v3 (ronde "responsive" van 21-12-2026).

Dit bewaakt wat die ronde veranderde. Elke test hieronder faalt op 6c0339d (de stand ervoor):
- geen horizontale overloop op 320, 360, 390, 768, 1024, 1440 en 1920 px, licht en donker, gemeten op
  documentElement ÉN body (de body heeft overflow-x: hidden, dus alleen documentElement ziet niets; het
  kenmerkenblok was op 320 px 355 px breed),
- de focus blijft op een bruikbare plek als het venster breed wordt met de focus in het open menu,
- bannertekst haalt van 320 tot 1440 px minstens 4,5:1 (laagste pixel) in beide thema's,
- links met target=_blank zeggen dat ze een nieuw tabblad openen,
- de pagina vraagt /api/site/features niet zelf op (alleen js/site-version.js doet dat),
- het LCP-element (de kristal-B) wordt vooraf geladen met hoge prioriteit,
- op een breed scherm zonder hover (tablet) hebben de bleke kaarten een zichtbare titel,
- de golven stoppen met animeren op een apparaat dat geen 20 beeld/s haalt (geen lange taken per beeld).

DRAAIEN:  python -m pytest tests/test_v3_responsive.py
"""
from __future__ import annotations

import functools
import http.server
import io
import pathlib
import re
import threading

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
playwright_api = pytest.importorskip("playwright.sync_api")
PIL = pytest.importorskip("PIL.Image")
np = pytest.importorskip("numpy")

BREEDTES = [320, 360, 390, 768, 1024, 1440, 1920]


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


def _pagina(browser, server, breedte, thema="licht", hoogte=900, verzoeken=None, **opties):
    opties.setdefault("reduced_motion", "reduce")
    ctx = browser.new_context(viewport={"width": breedte, "height": hoogte}, **opties)
    ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % thema)
    pg = ctx.new_page()

    def route(r):
        url = r.request.url
        if verzoeken is not None:
            verzoeken.append(url)
        if url.startswith(server):
            return r.continue_()
        if "api.buckybot.app" in url:
            return r.fulfill(status=401, body="{}", content_type="application/json",
                             headers={"access-control-allow-origin": "*"})
        return r.abort()

    pg.route("**/*", route)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_timeout(500)
    return ctx, pg


@pytest.mark.parametrize("thema", ["licht", "donker"])
@pytest.mark.parametrize("breedte", BREEDTES)
def test_geen_horizontale_overloop(browser, server, breedte, thema):
    ctx, pg = _pagina(browser, server, breedte, thema)
    try:
        m = pg.evaluate("""() => ({
            doc: document.documentElement.scrollWidth, body: document.body.scrollWidth,
            vw: document.documentElement.clientWidth,
            uit: [...document.querySelectorAll('body *')].filter((e) => {
                const r = e.getBoundingClientRect();
                return r.width && r.right > document.documentElement.clientWidth + 1 && !e.closest('svg');
            }).map((e) => e.tagName + '.' + String(e.className).slice(0, 24)).slice(0, 6) })""")
        assert m["doc"] == m["vw"], f"documentElement loopt over op {breedte} ({thema}): {m}"
        assert m["body"] == m["vw"], f"body loopt over op {breedte} ({thema}): {m}"
        assert not m["uit"], f"elementen buiten het scherm op {breedte} ({thema}): {m['uit']}"
    finally:
        ctx.close()


@pytest.mark.parametrize("breedte", [320, 360, 390, 420])
def test_kenmerktitels_breken_niet_midden_in_een_woord(browser, server, breedte):
    ctx, pg = _pagina(browser, server, breedte)
    try:
        regels = pg.evaluate("""() => [...document.querySelectorAll('.s b')].map((b) => [b.textContent,
            Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight || 20))])""")
        assert all(n == 1 for _, n in regels), f"kenmerktitel op meer dan een regel op {breedte}: {regels}"
    finally:
        ctx.close()


def test_geen_horizontale_overloop_met_open_menu(browser, server):
    for breedte in (320, 390, 768):
        ctx, pg = _pagina(browser, server, breedte)
        try:
            pg.click(".nav-toggle")
            assert pg.evaluate("document.documentElement.scrollWidth") == breedte
            assert pg.evaluate("document.body.scrollWidth") == breedte
        finally:
            ctx.close()


def test_focus_blijft_bruikbaar_als_het_venster_breed_wordt(browser, server):
    ctx, pg = _pagina(browser, server, 390, hoogte=800)
    try:
        pg.click(".nav-toggle")
        pg.focus("#nav-menu a")
        assert pg.evaluate("document.activeElement.textContent.trim()") == "Features"
        pg.set_viewport_size({"width": 1440, "height": 800})
        pg.wait_for_timeout(300)
        actief = pg.evaluate("document.activeElement.className + ' ' + document.activeElement.tagName")
        assert "brand" in actief, f"focus los na verbreden: {actief}"
        # en Tab gaat dan naar Features in de kop (niet naar de held)
        pg.keyboard.press("Tab")
        assert pg.evaluate("document.activeElement.textContent.trim()").startswith("Features")
    finally:
        ctx.close()


def _slechtste_contrast(pg, breedte, selector):
    """Laagste contrast van de tekstkleur tegen de achtergrond zonder tekst, pixel voor pixel (zoals de herreview)."""
    info = pg.evaluate("""(sel) => { const e = document.querySelector(sel); e.scrollIntoView({block: 'center'});
        const rg = document.createRange(); rg.selectNodeContents(e); const r = rg.getBoundingClientRect();
        return {x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, col: getComputedStyle(e).color}; }""", selector)
    pg.wait_for_timeout(150)
    pg.add_style_tag(content=f"{selector}, {selector} * {{ color: transparent !important; text-shadow: none !important; }}")
    pg.wait_for_timeout(150)
    png = pg.screenshot(full_page=True, clip={"x": max(0, info["x"]), "y": max(0, info["y"]),
                                              "width": min(info["w"], breedte - info["x"]), "height": info["h"]})
    im = np.asarray(PIL.open(io.BytesIO(png)).convert("RGB"), dtype=float)
    kleur = np.array([float(x) for x in re.findall(r"[\d.]+", info["col"])[:3]])

    def lum(c):
        c = c / 255.0
        c = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
        return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]

    lf, lb = lum(kleur[None, None, :])[0, 0], lum(im)
    return float(((np.maximum(lb, lf) + 0.05) / (np.minimum(lb, lf) + 0.05)).min())


@pytest.mark.parametrize("thema", ["licht", "donker"])
@pytest.mark.parametrize("breedte", [320, 390, 768, 861, 1024, 1440])
def test_bannertekst_contrast(browser, server, thema, breedte):
    ctx, pg = _pagina(browser, server, breedte, thema, bypass_csp=True)
    try:
        pg.evaluate("document.querySelectorAll('.reveal-pre').forEach((e) => e.classList.add('is-in'))")
        alinea = _slechtste_contrast(pg, breedte, ".banner p")
        kop = _slechtste_contrast(pg, breedte, ".banner h2")
        assert alinea >= 4.5, f"bannertekst {alinea:.2f} ({thema})"
        assert kop >= 3.0, f"bannerkop {kop:.2f} ({thema})"
    finally:
        ctx.close()


def test_blank_links_melden_nieuw_tabblad(browser, server):
    ctx, pg = _pagina(browser, server, 1440)
    try:
        slecht = pg.evaluate("""() => [...document.querySelectorAll('a[target=_blank]')].filter((a) => {
            const naam = (a.getAttribute('aria-label') || a.textContent || '').toLowerCase();
            return !/new tab/.test(naam) || !/noopener/.test(a.rel);
        }).map((a) => a.href)""")
        assert not slecht, f"target=_blank zonder melding of noopener: {slecht}"
    finally:
        ctx.close()


def test_pagina_vraagt_features_niet_zelf_op(browser, server):
    verzoeken: list[str] = []
    ctx, pg = _pagina(browser, server, 1440, verzoeken=verzoeken)
    try:
        pg.wait_for_timeout(800)
        eigen = [u for u in verzoeken if u.endswith("/js/features.js")]
        # js/site-version.js vraagt /api/site/features?switch=1; de pagina zelf mag er geen tweede doen
        zonder_schakelaar = [u for u in verzoeken if u.endswith("/api/site/features")]
        assert not eigen, f"features.js geladen: {eigen}"
        assert not zonder_schakelaar, f"los features-verzoek: {zonder_schakelaar}"
    finally:
        ctx.close()


def test_lcp_element_is_vooraf_geladen_met_hoge_prioriteit():
    html = (SITE / "v3" / "index.html").read_text(encoding="utf-8")
    assert re.search(r'<link rel="preload" href="img/renders/b\.avif" as="image" type="image/avif" fetchpriority="high"', html)
    assert re.search(r'<img src="img/renders/b\.png"[^>]*fetchpriority="high"', html)
    assert len(re.findall(r'<link rel="preload"[^>]*as="image"', html)) <= 2   # hooguit 2 kritieke beeldpreloads


def test_lcp_element_is_de_kristal_b(browser, server):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    ctx.add_init_script("""window.__lcp = null; new PerformanceObserver((l) => { for (const e of l.getEntries())
        window.__lcp = e.url || (e.element && e.element.tagName); }).observe({type: 'largest-contentful-paint', buffered: true});""")
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else (
        r.fulfill(status=401, body="{}", content_type="application/json") if "api.buckybot.app" in r.request.url else r.abort()))
    try:
        pg.goto(server + "/v3/index.html?site=v3")
        pg.wait_for_timeout(1500)
        # de kristal-B, in de volle of de smalle variant
        assert re.search(r"/b(-600)?\.avif$", str(pg.evaluate("window.__lcp"))), pg.evaluate("window.__lcp")
    finally:
        ctx.close()


def test_kaarten_hebben_zichtbare_titel_op_tablet_zonder_hover(browser, server):
    ctx, pg = _pagina(browser, server, 1024, has_touch=True)
    try:
        assert pg.evaluate("matchMedia('(hover: none)').matches")
        zicht = pg.evaluate("""() => [...document.querySelectorAll('.card--d1 .card-t, .card--d2 .card-t, .card--d3 .card-t')]
            .map((e) => Number(getComputedStyle(e.closest('.card-body')).opacity))""")
        assert zicht == [1, 1, 1], f"titels op de bleke kaarten niet zichtbaar zonder hover: {zicht}"
    finally:
        ctx.close()


def test_kaarten_blijven_alleen_icoon_met_muis(browser, server):
    ctx, pg = _pagina(browser, server, 1440)
    try:
        zicht = pg.evaluate("""() => [...document.querySelectorAll('.card--d1 .card-body, .card--d2 .card-body, .card--d3 .card-body')]
            .map((e) => Number(getComputedStyle(e).opacity))""")
        assert zicht == [0, 0, 0], f"het ontwerp toont op een muisscherm alleen het icoon: {zicht}"
    finally:
        ctx.close()


def test_golven_stoppen_op_een_apparaat_dat_geen_20_beeld_per_seconde_haalt(browser, server):
    """Met een CPU 6x trager bekijken we of de golfpaden stoppen met muteren (geen lange taak per beeld meer)."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else (
        r.fulfill(status=401, body="{}", content_type="application/json") if "api.buckybot.app" in r.request.url else r.abort()))
    try:
        cdp = ctx.new_cdp_session(pg)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 6})
        pg.add_init_script("""window.__mut = [];
            document.addEventListener('DOMContentLoaded', () => new MutationObserver((l) => { window.__mut.push(performance.now()); })
                .observe(document.querySelector('.wave-hero'), {attributes: true, subtree: true, attributeFilter: ['d']}));""")
        pg.goto(server + "/v3/index.html?site=v3")
        pg.wait_for_timeout(7000)
        muteert = pg.evaluate("window.__mut")
        assert muteert, "de golven hebben nooit bewogen (de animatie werkt niet meer)"
        laatste = muteert[-1]
        nu = pg.evaluate("performance.now()")
        assert nu - laatste > 3000, f"de golven bleven bewegen tot {nu - laatste:.0f} ms geleden op een trage CPU"
    finally:
        ctx.close()


def test_golven_bewegen_op_een_gewoon_apparaat(browser, server):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else (
        r.fulfill(status=401, body="{}", content_type="application/json") if "api.buckybot.app" in r.request.url else r.abort()))
    try:
        pg.add_init_script("""window.__mut = 0; document.addEventListener('DOMContentLoaded', () => new MutationObserver((l) => { window.__mut += l.length; })
            .observe(document.querySelector('.wave-hero'), {attributes: true, subtree: true, attributeFilter: ['d']}));""")
        pg.goto(server + "/v3/index.html?site=v3")
        pg.wait_for_timeout(3500)
        assert pg.evaluate("window.__mut") > 10
    finally:
        ctx.close()
