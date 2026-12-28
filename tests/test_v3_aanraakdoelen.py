"""De aanraakdoelen van v3 op een telefoon (herstel na de review van 20-12-2026).

Op 390 px is elk niet-inline bedienbaar element (themaknop, merk in kop en voet, voetlinks, juridische
links) minstens 44 px hoog, in licht en donker, en de pagina loopt niet over.

DRAAIEN:  python -m pytest tests/test_v3_aanraakdoelen.py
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


@pytest.mark.parametrize("thema", ["licht", "donker"])
def test_aanraakdoelen_op_390_zijn_minstens_44_hoog(browser, server, thema):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % thema)
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else (
        r.fulfill(status=401, body="{}", content_type="application/json") if "api.buckybot.app" in r.request.url else r.abort()))
    try:
        pg.goto(server + "/v3/index.html?site=v3")
        pg.wait_for_timeout(500)
        te_laag = pg.evaluate("""[...document.querySelectorAll('a[href], button')].filter((e) => {
            const c = getComputedStyle(e);
            return c.display !== 'none' && c.display !== 'inline' && e.getClientRects().length && !e.closest('[hidden]');
        }).map((e) => { const r = e.getBoundingClientRect();
            return [Math.round(r.width), Math.round(r.height), (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30)]; })
          .filter((x) => x[1] < 44)""")
        assert not te_laag, f"bedienbaar en lager dan 44 px ({thema}): {te_laag}"
        assert pg.evaluate("document.documentElement.scrollWidth") == 390
    finally:
        ctx.close()
