"""De wisselbare renders van v3 (v3/js/v3.js, renders.json), herstel na de review van 20-12-2026.

Bewaakt in Chromium:
  * wijst renders.json naar een bestand dat niet bestaat, dan valt elke plek met een <picture> (b, castle,
    isle, bucky, slab) terug op de SVG: klasse no-img, het beeld is verborgen, geen kapotte afbeelding;
  * wijst renders.json naar bestaande bestanden, dan wordt de PNG-terugval NIET binnengehaald (b.png is
    1,2 MB): er komt alleen AVIF, geen PNG, en geen plek krijgt no-img;
  * ontbreekt renders.json (404), dan blijft de pagina zoals hij is.

DRAAIEN:  python -m pytest tests/test_v3_renders.py
"""
from __future__ import annotations

import functools
import http.server
import json
import pathlib
import threading

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
playwright_api = pytest.importorskip("playwright.sync_api")
MET_PICTURE = ("b", "castle", "isle", "bucky", "slab")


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


def _laad(browser, server, renders):
    """Laadt v3 met een nagebootste renders.json (dict, of None voor een 404). Geeft (pagina, verzoeken)."""
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    pg = ctx.new_page()
    verzoeken = []

    def route(r):
        url = r.request.url
        if not url.startswith(server):
            if "api.buckybot.app" in url:
                return r.fulfill(status=401, body="{}", content_type="application/json")
            return r.abort()
        if url.endswith("/renders.json"):
            if renders is None:
                return r.fulfill(status=404, body="niet gevonden")
            return r.fulfill(status=200, body=json.dumps(renders), content_type="application/json")
        verzoeken.append(url[len(server):])
        r.continue_()

    pg.route("**/*", route)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_timeout(1500)
    return ctx, pg, verzoeken


def _stand(pg):
    return pg.evaluate("""Object.fromEntries([...document.querySelectorAll('[data-slot]')]
        .filter((s) => s.querySelector('picture') || s.classList.contains('has-img'))
        .map((s) => [s.dataset.slot + '#' + [...document.querySelectorAll('[data-slot]')].indexOf(s), {
            slot: s.dataset.slot, noImg: s.classList.contains('no-img'),
            beeldZichtbaar: [...s.querySelectorAll('picture')].some((p) => getComputedStyle(p).display !== 'none'),
            terugvalZichtbaar: [...s.querySelectorAll('.fallback')].some((f) => getComputedStyle(f).display !== 'none') }]))""")


def test_ontbrekend_bestand_valt_terug_op_de_svg_ook_met_een_picture(browser, server):
    ctx, pg, verzoeken = _laad(browser, server, {n: "bestaat-niet" for n in MET_PICTURE})
    try:
        stand = _stand(pg)
        assert {v["slot"] for v in stand.values()} >= set(MET_PICTURE)
        for sleutel, v in stand.items():
            assert v["noImg"], f"{sleutel}: geen no-img bij een ontbrekende render"
            assert not v["beeldZichtbaar"], f"{sleutel}: een kapot beeld blijft zichtbaar"
            assert v["terugvalZichtbaar"], f"{sleutel}: de SVG-terugval is niet zichtbaar"
        assert not [u for u in verzoeken if u.endswith(".png")], "een PNG is onnodig binnengehaald"
    finally:
        ctx.close()


def test_een_bestaande_render_haalt_geen_png_binnen(browser, server):
    ctx, pg, verzoeken = _laad(browser, server, {n: n for n in MET_PICTURE})
    try:
        png = [u for u in verzoeken if u.endswith(".png")]
        assert not png, f"PNG-terugval onnodig geladen: {png}"
        assert [u for u in verzoeken if u.endswith(".avif")], "er is geen AVIF geladen"
        for sleutel, v in _stand(pg).items():
            assert not v["noImg"] and v["beeldZichtbaar"], f"{sleutel}: een bestaande render hoort zichtbaar te zijn"
    finally:
        ctx.close()


def test_zonder_renders_json_blijft_de_pagina_zoals_hij_is(browser, server):
    ctx, pg, verzoeken = _laad(browser, server, None)
    try:
        assert not [u for u in verzoeken if u.endswith(".png")]
        for sleutel, v in _stand(pg).items():
            assert not v["noImg"] and v["beeldZichtbaar"], sleutel
    finally:
        ctx.close()
