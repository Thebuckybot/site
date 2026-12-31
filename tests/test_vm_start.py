"""De VM openen vanaf een link: `vm.html?app=org&maximize=1`, en oude links naar de VM in de arcade (31-12-2026).

De oude VM staat niet meer in arcade.html. Wie nog `arcade.html?app=org&maximize=1#the-vm` (of alleen `#the-vm`) heeft, wordt
door js/vm-oude-link.js naar vm.html gestuurd, vóór de inlogpoort van de site: vm.html heeft zijn eigen lockscherm. Alleen wat
vm/core/launch.js herkent gaat mee.

DRAAIEN:  python -m pytest tests/test_vm_start.py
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


def _open(browser, server, pad, ingelogd=True):
    """Een tab met een nagebootste backend; `logins` telt de pogingen om naar Discord te gaan."""
    logins = []

    def api(route):
        pad_ = urlsplit(route.request.url).path
        kop = {"Access-Control-Allow-Origin": route.request.headers.get("origin", "*"), "Access-Control-Allow-Credentials": "true"}
        if pad_ == "/login":
            logins.append(route.request.url)
            return route.fulfill(status=200, content_type="text/html", body="<p>login</p>")
        if pad_ == "/api/me" and ingelogd:
            body, status = {"logged_in": True, "user": {"id": "1", "username": "tester", "avatar": None}, "guilds": []}, 200
        elif pad_ == "/api/site/features":
            body, status = {"features": {"vm_pagina": True}, "site": {"version": "v3"}}, 200
        else:
            body, status = {"logged_in": False}, 401
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers=kop)

    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if urlsplit(r.request.url).hostname == "127.0.0.1" else r.abort())
    pg.route(f"{API}/**", api)
    pg.goto(f"{server}{pad}", wait_until="commit")
    return ctx, pg, logins


def _waar(pg):
    deel = urlsplit(pg.url)
    return deel.path + (f"?{deel.query}" if deel.query else "") + (f"#{deel.fragment}" if deel.fragment else "")


@pytest.mark.parametrize("oud, nieuw", [
    ("/arcade.html?app=org&maximize=1#the-vm", "/vm.html?app=org&maximize=1"),
    ("/arcade.html#the-vm", "/vm.html"),
    ("/arcade.html?app=ORG", "/vm.html?app=org"),
    ("/arcade.html?maximize=1", "/vm.html?maximize=1"),
    ("/arcade.html?app=terminal&x=%3Cb%3E#the-vm", "/vm.html"),
])
@pytest.mark.parametrize("ingelogd", [True, False])
def test_een_oude_link_komt_op_de_vm_pagina(browser, server, oud, nieuw, ingelogd):
    ctx, pg, logins = _open(browser, server, oud, ingelogd)
    try:
        pg.wait_for_url(f"**{nieuw}", wait_until="load", timeout=10000)
        pg.wait_for_timeout(600)
        assert _waar(pg) == nieuw
        assert not logins, "eerst langs Discord, dan zijn de parameters weg"
    finally:
        ctx.close()


@pytest.mark.parametrize("pad", ["/arcade.html", "/arcade.html?app=terminal", "/arcade.html?maximize=yes#minigames"])
def test_zonder_herkende_link_blijft_de_arcade(browser, server, pad):
    ctx, pg, _logins = _open(browser, server, pad)
    try:
        pg.wait_for_load_state("load")
        pg.wait_for_timeout(900)
        assert _waar(pg) == pad
        assert pg.locator("#wordle-root").count() == 1
    finally:
        ctx.close()


def test_terug_in_de_browser_loopt_niet_in_een_kringetje(browser, server):
    ctx, pg, _logins = _open(browser, server, "/site-version.json")          # een pagina die zelf nergens heen springt
    try:
        pg.wait_for_load_state("load")
        pg.evaluate("() => { window.location.href = '/arcade.html#the-vm'; }")
        pg.wait_for_url("**/vm.html", wait_until="load", timeout=10000)
        pg.go_back(wait_until="commit")
        pg.wait_for_timeout(900)
        assert urlsplit(pg.url).path == "/site-version.json", pg.url
    finally:
        ctx.close()


def test_de_doorstuurder_is_het_eens_met_de_lezer(browser, server):
    """js/vm-oude-link.js is een klassiek script en kan vm/core/launch.js niet importeren: hier worden de twee vergeleken."""
    ctx, pg, _logins = _open(browser, server, "/index.html")
    try:
        pg.wait_for_load_state("load")
        vragen = ["?app=org&maximize=1", "?app=Org", "?maximize=1", "?app=terminal&maximize=1", "?app=org&app=x", "?maximize=01&app=org"]
        verwacht = pg.evaluate("""async (vragen) => {
          const {leesStart, startPagina} = await import('/vm/core/launch.js');
          return vragen.map(v => startPagina(leesStart(v)));
        }""", vragen)
        for vraag, doel in zip(vragen, verwacht):
            pg.goto(f"{server}/arcade.html{vraag}", wait_until="commit")
            pg.wait_for_url(f"**/{doel}", wait_until="commit", timeout=10000)
    finally:
        ctx.close()


def test_de_lezer_laat_alleen_bekende_waarden_door(browser, server):
    ctx, pg, _logins = _open(browser, server, "/index.html")
    try:
        pg.wait_for_load_state("load")
        uit = pg.evaluate("""async () => {
          const {leesStart, START_APPS} = await import('/vm/core/launch.js');
          return {apps: START_APPS,
                  org: leesStart('?app=org&maximize=1'), alleenMax: leesStart('?maximize=1'),
                  onbekend: leesStart('?app=terminal'), niets: leesStart(''),
                  hoofdletters: leesStart('?app=ORG'), raar: leesStart('?maximize=yes&app=../x')};
        }""")
        assert uit["apps"] == ["org"]
        assert uit["org"] == {"app": "org", "maximize": True}
        assert uit["alleenMax"] == {"app": None, "maximize": True}
        assert uit["onbekend"] is None and uit["niets"] is None and uit["raar"] is None
        assert uit["hoofdletters"] == {"app": "org", "maximize": False}
    finally:
        ctx.close()
