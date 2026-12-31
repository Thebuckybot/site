"""De link "VM" in de navigatie (31-12-2026): ingelogd en met de vlag vm_pagina aan, op elke pagina met een navigatie.

Uitgelogd of met de vlag uit is hij er niet. Per versie met `?site=vN` afgedwongen, zodat een pagina niet wegspringt.

DRAAIEN:  python -m pytest tests/test_vm_nav.py
"""
from __future__ import annotations

import base64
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
PIXEL = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")

V1 = ["/index.html", "/tos.html", "/privacy.html", "/cookie.html", "/rules.html", "/contact.html", "/premium.html"]
V2 = [f"/v2/{n}.html" for n in ("index", "changelog", "contact", "cookie", "organisations", "privacy", "rules", "tos")]
V3 = [f"/v3/{n}.html" for n in ("index", "changelog", "contact", "cookie", "organisations", "privacy", "rules", "tos")]
ALLEEN_INGELOGD = [("/dashboard.html", "v1"), ("/v3/dashboard.html", "v3"), ("/profile.html", "v3"), ("/arcade.html", "v3"),
                   ("/security.html?guild_id=111111111111111111", "v1"), ("/server.html?guild_id=111111111111111111", "v1")]
OPENBAAR = [(p, "v1") for p in V1] + [(p, "v2") for p in V2] + [(p, "v3") for p in V3]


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


def _open(browser, server, pad, versie, ingelogd, vlag, breedte=1440):
    def api(route):
        pad_ = urlsplit(route.request.url).path
        kop = {"Access-Control-Allow-Origin": route.request.headers.get("origin", "*"), "Access-Control-Allow-Credentials": "true",
               "Access-Control-Allow-Headers": "content-type, x-csrf-token", "Access-Control-Allow-Methods": "GET,POST,DELETE,PATCH"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=kop)
        status, body = 200, {}
        if pad_ == "/api/me":
            status, body = (200, {"logged_in": True, "user": {"id": "111111111111111112", "username": "tester", "avatar": None},
                                  "guilds": []}) if ingelogd else (401, {"logged_in": False})
        elif pad_ == "/api/site/features":
            # my_profile aan: een gesloten profielpagina vraagt met opzet niet wie je bent (test_mijn_profiel.py).
            body = {"features": {"vm_pagina": vlag, "premium": True, "my_profile": True}, "site": {"version": versie}}
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers=kop)

    ctx = browser.new_context(viewport={"width": breedte, "height": 900}, reduced_motion="reduce")
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if urlsplit(r.request.url).hostname == "127.0.0.1" else r.abort())
    pg.route("https://cdn.discordapp.com/**", lambda r: r.fulfill(body=PIXEL, content_type="image/png"))
    pg.route(f"{API}/**", api)
    sep = "&" if "?" in pad else "?"
    pg.goto(f"{server}{pad}{sep}site={versie}", wait_until="load")
    pg.wait_for_timeout(700)
    return ctx, pg


def _links(pg):
    """Elke plek met data-vm-nav, met zijn adres en of hij verborgen is (niet of het menu open staat)."""
    return pg.evaluate("""() => [...document.querySelectorAll('[data-vm-nav]')].map(el => {
      const a = el.matches('a') ? el : el.querySelector('a');
      return {hidden: el.hidden, pad: new URL(a.href).pathname, tekst: a.textContent.trim()};
    })""")


def _open_menu(pg):
    for knop in (".nav-toggle", ".hamburger", "#sec-burger"):
        k = pg.locator(knop)
        if k.count() and k.first.is_visible():
            k.first.click()
            pg.wait_for_timeout(500)
            return


def _zichtbaar(pg):
    links = pg.locator("[data-vm-nav]")
    return any(links.nth(i).is_visible() for i in range(links.count()))


@pytest.mark.parametrize("pad, versie", OPENBAAR + ALLEEN_INGELOGD)
def test_ingelogd_met_de_vlag_aan_staat_vm_in_het_menu(browser, server, pad, versie):
    ctx, pg = _open(browser, server, pad, versie, ingelogd=True, vlag=True)
    try:
        assert urlsplit(pg.url).path == urlsplit(pad).path, "de pagina is weggesprongen"
        pg.wait_for_function("() => [...document.querySelectorAll('[data-vm-nav]')].some(e => !e.hidden)", timeout=6000)
        links = _links(pg)
        assert links and all(not l["hidden"] and l["pad"] == "/vm.html" and l["tekst"] == "VM" for l in links), links
        if not _zichtbaar(pg):
            _open_menu(pg)
        assert _zichtbaar(pg), "nergens te zien"
    finally:
        ctx.close()


@pytest.mark.parametrize("pad, versie", OPENBAAR)
def test_uitgelogd_is_er_geen_vm_link(browser, server, pad, versie):
    ctx, pg = _open(browser, server, pad, versie, ingelogd=False, vlag=True)
    try:
        _open_menu(pg)
        assert all(l["hidden"] for l in _links(pg)), _links(pg)
        assert not _zichtbaar(pg)
    finally:
        ctx.close()


@pytest.mark.parametrize("pad, versie", [("/index.html", "v1"), ("/v2/index.html", "v2"), ("/v3/index.html", "v3")] + ALLEEN_INGELOGD)
def test_met_de_vlag_uit_is_er_geen_vm_link(browser, server, pad, versie):
    ctx, pg = _open(browser, server, pad, versie, ingelogd=True, vlag=False)
    try:
        pg.wait_for_timeout(500)
        _open_menu(pg)
        assert all(l["hidden"] for l in _links(pg)), _links(pg)
        assert not _zichtbaar(pg)
    finally:
        ctx.close()


@pytest.mark.parametrize("breedte", [390, 768, 981, 1024, 1280, 1440])
@pytest.mark.parametrize("pad, versie", [("/index.html", "v1"), ("/v2/index.html", "v2"), ("/v3/index.html", "v3"),
                                         ("/profile.html", "v3"), ("/arcade.html", "v3")])
def test_de_kop_met_de_extra_link_past(browser, server, pad, versie, breedte):
    ctx, pg = _open(browser, server, pad, versie, ingelogd=True, vlag=True, breedte=breedte)
    try:
        _open_menu(pg)
        uit = pg.evaluate("""() => {
          const breed = document.documentElement.clientWidth;
          const buiten = [...document.querySelectorAll('header a, header button, nav a, nav button')]
            .filter(el => el.checkVisibility && el.checkVisibility({visibilityProperty: true}))
            .map(el => [el.textContent.trim().slice(0, 30), el.getBoundingClientRect()])
            .filter(([, r]) => r.width > 0 && (r.right > breed + 1 || r.left < -1)).map(([t, r]) => [t, Math.round(r.left), Math.round(r.right)]);
          // Twee menuregels die over elkaar heen liggen: de balk is dan te vol.
          const vakken = [...document.querySelectorAll('header a, header button')]
            .filter(el => el.checkVisibility && el.checkVisibility({visibilityProperty: true}))
            .map(el => [el.textContent.trim().slice(0, 20), el.getBoundingClientRect()]).filter(([, r]) => r.width > 0);
          const botsing = [];
          vakken.forEach(([a, r], i) => vakken.slice(i + 1).forEach(([b, s]) => {
            const dx = Math.min(r.right, s.right) - Math.max(r.left, s.left), dy = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
            if (dx > 2 && dy > 2) botsing.push([a, b]);
          }));
          return {buiten, botsing};
        }""")
        assert uit == {"buiten": [], "botsing": []}, uit
    finally:
        ctx.close()
