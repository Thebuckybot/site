"""vm.html, fase 1a: de vlag, het lockscherm, de login en de schil in de browser (22-12-2026).

Alles tegen tests/vm_preview_server.py: een nagebootste /api/me, /login en /logout op
127.0.0.1. Elk ander adres wordt geweigerd en is een fout. Elke test sluit af met
dezelfde drie eisen: geen fout in de console, geen CSP-overtreding, en niets
opgeslagen in de browser.

DRAAIEN:  python -m pytest tests/test_vm_schil.py
"""
from __future__ import annotations

import json
import pathlib
import sys
from urllib.parse import urlsplit

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contrast_meting as cm  # noqa: E402
import vm_preview_server as vps  # noqa: E402

playwright_api = pytest.importorskip("playwright.sync_api")

#: Draait vóór elk script van de pagina: schrijft elke poging tot opslag op, en elke CSP-overtreding.
LUISTER = """
window.__opslag = []; window.__csp = [];
for (const [naam, doel] of [["setItem", Storage.prototype]]) {
  const echt = doel[naam];
  doel[naam] = function (k, v) { window.__opslag.push(["storage", String(k)]); return echt.call(this, k, v); };
}
const koek = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
Object.defineProperty(document, "cookie", { get() { return koek.get.call(document); },
  set(v) { window.__opslag.push(["cookie", String(v)]); koek.set.call(document, v); } });
const open = IDBFactory.prototype.open;
IDBFactory.prototype.open = function (...a) { window.__opslag.push(["idb", String(a[0])]); return open.apply(this, a); };
document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
"""


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch(args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        yield b
        b.close()


class Tab:
    def __init__(self, ctx, adres, stand):
        self.ctx, self.adres, self.stand = ctx, adres, stand
        self.fouten, self.buiten, self.verwacht = [], [], ()
        ctx.add_init_script(LUISTER)
        self.pg = ctx.new_page()
        self.pg.on("console", lambda m: self.fouten.append(m.text) if m.type == "error" else None)
        self.pg.on("pageerror", lambda e: self.fouten.append(f"pageerror: {e}"))
        # De browser kan alleen 127.0.0.1 vinden (zie `browser`); elke poging naar buiten schrijven we op.
        self.pg.on("request", lambda r: self.buiten.append(r.url) if urlsplit(r.url).hostname != "127.0.0.1" else None)

    def open(self, pad="/vm.html"):
        self.pg.goto(self.adres + pad, wait_until="load")
        return self.pg

    def lock(self):
        self.open()
        self.pg.wait_for_selector("#os[data-stand=lock]", timeout=8000)
        return self.pg

    def binnen(self):
        self.lock()
        self.pg.get_by_role("button", name="Enter workstation").click()
        self.pg.wait_for_selector("#os[data-stand=desk]", timeout=8000)
        self.rust()
        return self.pg

    def rust(self):
        self.pg.wait_for_function("() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity)", timeout=5000)

    def app(self, naam):
        """Open een app zoals een gebruiker dat doet, in elke schil."""
        pg = self.pg
        if pg.locator("#os").get_attribute("data-schil") == "pocket":
            pg.locator(".os-tabs").get_by_role("button", name="Home").click()
            pg.locator(".os-icons").get_by_role("button", name=naam, exact=True).click()
        else:
            pg.locator(".os-bar").get_by_role("button", name=naam).click()
        self.rust()
        return pg.locator(f".os-win[data-app={naam.lower().replace(' ', '')}]:not([hidden])")

    def controle(self):
        if "vm.html" in self.pg.url:
            assert self.pg.evaluate("() => window.__opslag") == [], "er is iets opgeslagen"
            assert self.pg.evaluate("() => [localStorage.length, sessionStorage.length, document.cookie]") == [0, 0, ""]
            assert self.pg.evaluate("() => window.__csp") == []
        over = [f for f in self.fouten if not any(v in f for v in self.verwacht)]
        assert over == [], over
        assert self.buiten == [], self.buiten


@pytest.fixture
def tab(browser):
    open_, servers = [], []

    def maak(breedte=1440, hoogte=900, *, vlag=True, ingelogd=True, rustig=True, thema="dark", touch=False):
        srv, stand, adres = vps.start(vlag=vlag, altijd_ingelogd=ingelogd)
        servers.append(srv)
        ctx = browser.new_context(viewport={"width": breedte, "height": hoogte}, color_scheme=thema, has_touch=touch,
                                  reduced_motion="reduce" if rustig else "no-preference")
        t = Tab(ctx, adres, stand)
        # Chrome meldt een 401/500 van /api/me zelf in de console; dat is geen fout van de pagina.
        t.verwacht = ("Failed to load resource",)
        open_.append(t)
        return t

    yield maak
    try:
        for t in open_:
            t.controle()
    finally:
        for t in open_:
            t.ctx.close()
        for s in servers:
            s.shutdown()
            s.server_close()


# --------------------------------------------------------------------------- #
# De vlag
# --------------------------------------------------------------------------- #
UIT = {
    "uit": (200, json.dumps({"features": {"vm_pagina": False}})),
    "ontbreekt": (200, json.dumps({"features": {"kaart_editor": True}})),
    "tekst": (200, json.dumps({"features": {"vm_pagina": "true"}})),
    "getal": (200, json.dumps({"features": {"vm_pagina": 1}})),
    "geen-object": (200, json.dumps({"features": ["vm_pagina"]})),
    "null": (200, "null"),
    "geen-json": (200, "geen json"),
    "serverfout": (500, json.dumps({"features": {"vm_pagina": True}})),
}


@pytest.mark.parametrize("geval", list(UIT))
def test_zonder_vlag_is_er_niets(tab, geval):
    t = tab()
    t.stand.features = UIT[geval]
    pg = t.open()
    pg.wait_for_selector("#vm-gate:not([hidden])", timeout=8000)
    assert pg.title() == "Bucky"
    assert pg.locator("#os").count() == 0
    tekst = pg.locator("body").inner_text()
    assert "This page is not open." in tekst
    for woord in ("VM", "workstation", "Discord", "Terminal"):
        assert woord not in tekst
    paden = t.stand.paden()
    assert "/api/me" not in paden, "zonder vlag vraagt de pagina niet wie je bent"
    assert [p for p in paden if p.startswith("/vm/")] == [], "zonder vlag laadt er niets van de VM"


def test_een_onbereikbare_server_telt_als_uit(tab):
    t = tab()
    t.pg.route("**/api/site/features", lambda r: r.abort())
    pg = t.open()
    pg.wait_for_selector("#vm-gate:not([hidden])", timeout=8000)
    assert pg.locator("#os").count() == 0


# --------------------------------------------------------------------------- #
# Het lockscherm en de login
# --------------------------------------------------------------------------- #
def test_uitgelogd_toont_het_lockscherm_met_een_knop_naar_discord(tab):
    t = tab(ingelogd=False)
    pg = t.lock()
    assert pg.title() == "Bucky VM"
    slot = pg.locator(".os-lock")
    knop = slot.get_by_role("link", name="Sign in with Discord")
    assert knop.get_attribute("href") == f"{t.adres}/login?redirect=vm.html"
    assert "Bucky never sees your Discord password." in slot.inner_text()
    assert pg.locator("input, textarea, select, form").count() == 0, "geen enkel invoerveld op het lockscherm"
    assert slot.locator(".os-primary").count() == 1
    assert pg.locator(".os-clock").inner_text().count(":") == 1
    # Achter het slot is niets: geen bureaublad in de boom, dus ook niet met Tab bereikbaar.
    assert pg.locator(".os-bar, .os-win").count() == 0


def test_inloggen_brengt_je_terug_en_daarna_naar_binnen(tab):
    t = tab(ingelogd=False)
    pg = t.lock()
    pg.get_by_role("link", name="Sign in with Discord").click()
    knop = pg.get_by_role("button", name="Enter workstation")
    knop.wait_for(timeout=8000)
    assert urlsplit(pg.url).path == "/vm.html"
    tekst = pg.locator(".os-lock").inner_text()
    assert "Welcome back" in tekst and "operator" in tekst
    assert "Nothing you make here is saved" in tekst
    assert pg.evaluate("() => document.activeElement.textContent.trim()") == "Enter workstation"
    pg.keyboard.press("Enter")
    pg.wait_for_selector("#os[data-stand=desk]", timeout=8000)
    assert pg.locator(".os-lock").count() == 0
    assert pg.locator(".os-bar").is_visible()


@pytest.mark.parametrize("antwoord", [(500, json.dumps({"logged_in": False})), (429, "{}"), (200, "geen json"),
                                      (200, json.dumps({"logged_in": True})), (503, "<html>")])
def test_een_server_die_niet_antwoordt_is_niet_hetzelfde_als_uitgelogd(tab, antwoord):
    t = tab()
    t.stand.me = antwoord
    pg = t.lock()
    slot = pg.locator(".os-lock")
    assert "Bucky is not answering" in slot.inner_text()
    assert slot.get_by_role("link", name="Sign in with Discord").count() == 0
    t.stand.me = None
    slot.get_by_role("button", name="Try again").click()
    pg.get_by_role("button", name="Enter workstation").wait_for(timeout=8000)


def test_een_naam_is_tekst_en_een_vreemde_avatar_wordt_genegeerd(tab):
    t = tab()
    t.stand.gebruiker = {"id": "1/../../x", "username": "<img src=x onerror=alert(1)>", "avatar": "../../evil"}
    pg = t.lock()
    assert "<img src=x onerror=alert(1)>" in pg.locator(".os-lock").inner_text()
    assert pg.locator(".os-lock img[src*='cdn.discordapp']").count() == 0
    assert pg.locator("img[src=x]").count() == 0


def test_een_echte_avatar_komt_van_discord_en_valt_terug_op_een_letter(tab):
    t = tab()
    t.stand.gebruiker = {"id": "100000000000000001", "username": "Operator", "avatar": "a" * 32}
    pg = t.lock()
    pg.wait_for_function("() => document.querySelector('.os-lock .os-avatar').textContent.trim() === 'O'")
    assert [urlsplit(u).hostname for u in t.buiten] == ["cdn.discordapp.com"]
    assert "/avatars/100000000000000001/" + "a" * 32 in t.buiten[0]
    t.buiten.clear()


def test_vergrendelen_verbergt_het_bureaublad_en_logt_niet_uit(tab):
    t = tab()
    pg = t.binnen()
    t.app("Files")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    pg.wait_for_selector("#os[data-stand=lock]")
    slot = pg.locator(".os-lock")
    assert "Lock screen hides your desktop. It does not sign you out." in slot.inner_text()
    assert pg.locator(".os-desk").is_hidden()
    assert "/logout" not in t.stand.paden()
    # Met Tab kom je nergens achter het slot.
    for _ in range(6):
        pg.keyboard.press("Tab")
        assert pg.evaluate("() => { const a = document.activeElement; return a === document.body || !!a.closest('.os-lock'); }")
    slot.get_by_role("button", name="Unlock").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    assert pg.locator(".os-win[data-app=files]").is_visible(), "wat open stond, staat er nog"


@pytest.mark.parametrize("breedte,hoogte", [(390, 844), (1440, 900)])
def test_een_knop_met_tekst_heet_ook_zo(tab, breedte, hoogte):
    """Wie met zijn stem bedient, zegt wat er staat. Een aria-label moet het zichtbare woord dus bevatten (WCAG 2.5.3)."""
    t = tab(breedte, hoogte, touch=breedte < 600)
    pg = t.binnen()
    for app in ("Terminal", "Files", "Settings"):
        t.app(app)
        mis = pg.evaluate("""() => [...document.querySelectorAll('#os button[aria-label], #os a[aria-label]')].filter((b) => {
            const woorden = (b.innerText || '').toLowerCase().match(/[a-z]{2,}/g) || [];
            return b.offsetParent && woorden.some((w) => !b.getAttribute('aria-label').toLowerCase().includes(w));
        }).map((b) => [b.innerText, b.getAttribute('aria-label')])""")
        assert mis == [], (app, mis)


def test_een_melding_blijft_niet_staan_op_het_lockscherm(tab):
    """Een melding noemt bestandsnamen en heeft een Undo-knop: dat hoort achter het slot, niet ervoor."""
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="Documents").first.click()
    win.get_by_role("button", name="More for shortcuts.txt").click()
    pg.get_by_role("menuitem", name="Delete").click()
    pg.locator(".os-toast").get_by_role("button", name="Undo").wait_for()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert pg.locator(".os-toast").count() == 0
    assert "shortcuts.txt" not in pg.locator("#os").inner_text()


def test_een_verlopen_sessie_valt_terug_op_het_lockscherm(tab):
    t = tab()
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    t.stand.altijd_ingelogd = False
    pg.get_by_role("button", name="Unlock").click()
    pg.get_by_role("link", name="Sign in with Discord").wait_for(timeout=8000)
    assert "Your session ended" in pg.locator(".os-lock").inner_text()
    assert pg.locator(".os-desk").count() == 0, "de werkplek van de vorige sessie is weg"


def test_een_andere_gebruiker_krijgt_een_lege_werkplek(tab):
    t = tab()
    pg = t.binnen()
    term = t.app("Terminal")
    term.get_by_role("textbox").fill("touch ~/Documents/geheim.txt")
    pg.keyboard.press("Enter")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    t.stand.gebruiker = {"id": "100000000000000002", "username": "second", "avatar": None}
    pg.get_by_role("button", name="Unlock").click()
    pg.get_by_role("button", name="Enter workstation").wait_for(timeout=8000)
    assert "second" in pg.locator(".os-lock").inner_text()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    assert pg.locator(".os-win").count() == 0
    term = t.app("Terminal")
    term.get_by_role("textbox").fill("ls ~/Documents")
    pg.keyboard.press("Enter")
    assert "geheim" not in term.inner_text()


def test_uitloggen_is_een_eigen_actie(tab):
    t = tab()
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Sign out").click()
    pg.get_by_role("link", name="Sign in with Discord").wait_for(timeout=8000)
    assert ("POST", "/logout") in t.stand.log
    assert pg.locator(".os-desk").count() == 0


def test_mislukt_uitloggen_doet_niet_alsof(tab):
    t = tab()
    t.stand.logout = 500
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Sign out").click()
    pg.locator(".os-toast").wait_for(timeout=8000)
    assert "still signed in" in pg.locator(".os-toast").inner_text()
    assert pg.locator("#os").get_attribute("data-stand") == "desk"


# --------------------------------------------------------------------------- #
# De drie schillen
# --------------------------------------------------------------------------- #
def _doelen(pg, minimaal):
    return pg.evaluate("""(m) => [...document.querySelectorAll('#os button, #os a[href], #os input, #os [role=radio]')]
      .filter(e => e.checkVisibility() && !e.closest('[inert]'))
      .map(e => [e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30), e.getBoundingClientRect()])
      .filter(([, r]) => r.width && (r.width < m - .5 || r.height < m - .5)).map(([n, r]) => [n, Math.round(r.width), Math.round(r.height)])""", minimaal)


def _geen_overloop(pg):
    assert pg.evaluate("() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]") == [0, 0]


def test_390_is_pocket_met_een_app_per_scherm(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    assert pg.locator("#os").get_attribute("data-schil") == "pocket"
    balk = pg.locator(".os-tabs")
    assert [b.strip() for b in balk.get_by_role("button").all_inner_texts()] == ["Home", "Apps", "Profile"]
    _geen_overloop(pg)
    assert _doelen(pg, 44) == []
    files = t.app("Files")
    r = files.bounding_box()
    assert (r["x"], r["width"]) == (0, 390) and r["y"] == 0
    assert r["y"] + r["height"] <= balk.bounding_box()["y"] + 1
    assert _doelen(pg, 44) == []
    _geen_overloop(pg)
    t.app("Terminal")
    assert pg.locator(".os-win:not([hidden])").count() == 1, "één app per scherm"
    assert _doelen(pg, 44) == []
    veld = pg.locator(".os-win[data-app=terminal] input")
    assert float(veld.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")) >= 16, "iOS zoomt in onder 16 px"
    # De wisselaar is een lijst met een sluitknop per app.
    balk.get_by_role("button", name="Apps").click()
    lijst = pg.locator(".os-switch")
    assert lijst.locator("li").count() == 2
    assert _doelen(pg, 44) == []
    lijst.get_by_role("button", name="Close Terminal").click()
    assert lijst.locator("li").count() == 1
    lijst.get_by_role("button", name="Files", exact=True).click()
    assert pg.locator(".os-win[data-app=files]").is_visible()
    # Terug gaat naar Home; de app blijft open.
    pg.locator(".os-win[data-app=files]").get_by_role("button", name="Back").click()
    assert pg.locator(".os-win:not([hidden])").count() == 0
    assert pg.locator(".os-icons").is_visible()
    balk.get_by_role("button", name="Profile").click()
    assert "operator" in pg.locator(".os-profile").inner_text()
    assert _doelen(pg, 44) == []
    _geen_overloop(pg)


@pytest.mark.parametrize("breedte,hoogte,schil", [(844, 390, "pocket"), (599, 900, "pocket"), (600, 900, "tablet"), (1023, 768, "tablet"), (1024, 768, "desktop")])
def test_de_grenzen_van_de_schillen(tab, breedte, hoogte, schil):
    t = tab(breedte, hoogte, touch=True)
    pg = t.binnen()
    assert pg.locator("#os").get_attribute("data-schil") == schil
    _geen_overloop(pg)
    t.app("Settings")
    _geen_overloop(pg)


def test_768_splitst_in_hoogstens_twee(tab):
    t = tab(768, 1024, touch=True)
    pg = t.binnen()
    assert pg.locator("#os").get_attribute("data-schil") == "tablet"
    t.app("Files")
    vol = pg.locator(".os-win[data-app=files]").bounding_box()
    assert vol["width"] == 768
    t.app("Terminal")
    a, b = (pg.locator(f".os-win[data-app={n}]").bounding_box() for n in ("files", "terminal"))
    assert (a["x"], a["width"], b["x"], b["width"]) == (0, 384, 384, 384)
    t.app("Settings")
    assert pg.locator(".os-win:not([hidden])").count() == 2
    assert pg.locator(".os-win[data-app=files]").is_hidden()
    assert _doelen(pg, 44) == []
    _geen_overloop(pg)


@pytest.mark.parametrize("breedte,hoogte,smal", [(768, 1024, False), (1440, 900, True), (390, 844, False), (844, 390, False)])
def test_files_blijft_leesbaar_in_een_smal_venster(tab, breedte, hoogte, smal):
    """Een half tabletscherm is 384 px en een klein bureaubladvenster 320 px: de bestandsnaam moet dan nog te lezen zijn."""
    t = tab(breedte, hoogte, touch=not smal)
    pg = t.binnen()
    win = t.app("Files")
    if smal:
        h = win.locator("[data-rand=se]").bounding_box()
        pg.mouse.move(h["x"] + 6, h["y"] + 6); pg.mouse.down(); pg.mouse.move(200, 200, steps=5); pg.mouse.up()
        assert win.bounding_box()["width"] == 320
    else:
        t.app("Terminal")
        t.app("Files") if breedte < 700 or hoogte < 500 else None
    maten = win.locator(".os-files-lijst .os-files-naam").evaluate_all("e => e.map(x => [x.textContent, x.clientWidth, x.scrollWidth])")
    assert maten and all(b >= w and b > 60 for _, b, w in maten), maten
    assert win.locator(".os-files").evaluate("e => e.scrollWidth <= e.clientWidth")


def test_snel_weggelegd_en_teruggehaald_houdt_de_focus(tab):
    """Tijdens de korte animatie is het venster `inert`. Wie het dan alweer oproept, moet er gewoon in kunnen typen."""
    t = tab(rustig=False)
    pg = t.binnen()
    t.app("Terminal")
    pg.evaluate("() => { const k = document.querySelector('.os-bar [data-id=terminal]'); k.click(); k.click(); }")
    pg.wait_for_timeout(400)
    assert pg.locator(".os-win[data-app=terminal]").is_visible()
    assert pg.evaluate("() => !!document.activeElement.closest('.os-win[data-app=terminal]')")


def test_1440_heeft_vrije_vensters_met_slepen_en_snappen(tab):
    t = tab(1440, 900)
    pg = t.binnen()
    assert pg.locator("#os").get_attribute("data-schil") == "desktop"
    win = t.app("Files")
    r = win.bounding_box()
    assert 480 < r["width"] < 1200 and r["y"] >= 0
    kop = win.locator(".os-title")
    k = kop.bounding_box()
    x, y = k["x"] + 200, k["y"] + 14
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 90, y + 60, steps=4); pg.mouse.up()
    n = win.bounding_box()
    assert (round(n["x"] - r["x"]), round(n["y"] - r["y"])) == (90, 60)
    kop.dblclick(position={"x": 200, "y": 14})
    m = win.bounding_box()
    assert (m["x"], m["y"], m["width"]) == (0, 0, 1440)
    win.get_by_role("button", name="Restore").click()
    assert win.bounding_box() == n
    k = kop.bounding_box()
    pg.mouse.move(k["x"] + 200, k["y"] + 14); pg.mouse.down(); pg.mouse.move(300, 300, steps=4); pg.mouse.move(2, 300, steps=4)
    assert pg.locator(".os-snap").is_visible()
    pg.mouse.up()
    s = win.bounding_box()
    assert (s["x"], s["y"], s["width"]) == (0, 0, 720)
    # Schalen aan de hoek, en nooit kleiner dan bruikbaar.
    win.get_by_role("button", name="Restore").click()
    r = win.bounding_box()
    hoek = win.locator("[data-rand=se]").bounding_box()
    hx, hy = hoek["x"] + hoek["width"] / 2, hoek["y"] + hoek["height"] / 2
    pg.mouse.move(hx, hy); pg.mouse.down(); pg.mouse.move(hx - 60, hy - 40, steps=4); pg.mouse.up()
    k2 = win.bounding_box()
    assert (round(k2["width"] - r["width"]), round(k2["height"] - r["height"])) == (-60, -40)
    pg.mouse.move(hx - 60, hy - 40); pg.mouse.down(); pg.mouse.move(r["x"], r["y"], steps=4); pg.mouse.up()
    k3 = win.bounding_box()
    assert k3["width"] >= 320 and k3["height"] >= 220
    # Minimaliseren naar de balk en weer terug.
    win.get_by_role("button", name="Minimise").click()
    assert pg.locator(".os-win[data-app=files]").is_hidden()
    pg.locator(".os-bar").get_by_role("button", name="Files").click()
    assert win.bounding_box() == k3
    assert _doelen(pg, 24) == []
    _geen_overloop(pg)


def test_van_breed_naar_smal_en_terug_blijft_alles_open(tab):
    t = tab(1440, 900)
    pg = t.binnen()
    t.app("Files")
    win = t.app("Terminal")
    win.get_by_role("textbox").fill("echo still here")
    pg.keyboard.press("Enter")
    plek = win.bounding_box()
    pg.set_viewport_size({"width": 390, "height": 844})
    pg.wait_for_selector("#os[data-schil=pocket]")
    assert pg.locator(".os-win:not([hidden])").count() == 1
    assert pg.locator(".os-win[data-app=terminal]").is_visible(), "het actieve venster wordt de actieve app"
    assert "still here" in pg.locator(".os-win[data-app=terminal]").inner_text()
    pg.set_viewport_size({"width": 768, "height": 1024})
    pg.wait_for_selector("#os[data-schil=tablet]")
    pg.set_viewport_size({"width": 1440, "height": 900})
    pg.wait_for_selector("#os[data-schil=desktop]")
    assert pg.locator(".os-win:not([hidden])").count() == 2
    assert pg.locator(".os-win[data-app=terminal]").bounding_box() == plek


# --------------------------------------------------------------------------- #
# Toetsenbord
# --------------------------------------------------------------------------- #
def _actief(pg):
    return pg.evaluate("() => { const a = document.activeElement; return a.getAttribute('aria-label') || a.textContent.trim().slice(0, 40) || a.tagName; }")


def test_alles_kan_met_het_toetsenbord(tab):
    t = tab(1440, 900)
    pg = t.lock()
    pg.keyboard.press("Enter")          # de focus staat al op Enter workstation
    pg.wait_for_selector("#os[data-stand=desk]")
    assert _actief(pg) == "Start"
    pg.keyboard.press("Enter")
    assert pg.evaluate("() => document.activeElement.type") == "search"
    pg.keyboard.type("term")
    pg.keyboard.press("Enter")
    pg.wait_for_selector(".os-win[data-app=terminal]")
    assert pg.evaluate("() => document.activeElement.closest('.os-win')?.dataset.app") == "terminal"
    assert pg.locator(".os-start").count() == 0
    # Een tweede venster, en wisselen met Alt+] en Alt+[.
    pg.keyboard.type("open ~/Documents")
    pg.keyboard.press("Enter")
    pg.wait_for_selector(".os-win[data-app=files].is-actief")
    pg.keyboard.press("Alt+BracketRight")
    pg.wait_for_selector(".os-win[data-app=terminal].is-actief")
    pg.keyboard.press("Alt+BracketLeft")
    win = pg.locator(".os-win[data-app=files].is-actief")
    win.wait_for()
    # Verplaatsen zonder muis: venstermenu, Move, pijltjes, Enter.
    voor = win.bounding_box()
    win.get_by_role("button", name="Files window menu").focus()
    pg.keyboard.press("Enter")
    assert _actief(pg) == "Move"
    pg.keyboard.press("Enter")
    for _ in range(3):
        pg.keyboard.press("ArrowRight")
    pg.keyboard.press("ArrowDown")
    pg.keyboard.press("Enter")
    na = win.bounding_box()
    assert na["x"] - voor["x"] == 48 and na["y"] - voor["y"] == 16
    # Escape sluit een menu en geeft de focus terug.
    win.get_by_role("button", name="Files window menu").focus()
    pg.keyboard.press("Enter")
    pg.keyboard.press("Escape")
    assert _actief(pg) == "Files window menu"
    # De zichtbare vensterlijst werkt altijd.
    pg.locator(".os-bar").get_by_role("button", name="Windows").focus()
    pg.keyboard.press("Enter")
    lijst = pg.locator(".os-switch")
    assert lijst.locator("li").count() == 2
    assert pg.evaluate("() => !!document.activeElement.closest('.os-switch')")
    pg.keyboard.press("Escape")
    assert _actief(pg).startswith("Windows")
    # Sluiten geeft de focus aan het volgende venster, en daarna aan de balk.
    win.get_by_role("button", name="Close").focus()
    pg.keyboard.press("Enter")
    assert pg.evaluate("() => document.activeElement.closest('.os-win')?.dataset.app") == "terminal"
    pg.locator(".os-win[data-app=terminal]").get_by_role("button", name="Close").focus()
    pg.keyboard.press("Enter")
    assert pg.evaluate("() => !!document.activeElement.closest('.os-bar')")


def test_vensters_hebben_een_naam_en_geen_verzonnen_rol(tab):
    t = tab()
    pg = t.binnen()
    t.app("Files")
    t.app("Settings")
    stand = pg.evaluate("""() => ({
      mains: document.querySelectorAll('main').length,
      vensters: [...document.querySelectorAll('.os-win')].map(w => [w.tagName, w.getAttribute('role'), w.getAttribute('aria-modal'),
        document.getElementById(w.getAttribute('aria-labelledby'))?.textContent]),
      naamloos: [...document.querySelectorAll('#os button, #os a, #os input, #os textarea')].filter(e =>
        !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length)).map(e => e.outerHTML.slice(0, 80)),
      dubbel: [...document.querySelectorAll('[id]')].map(e => e.id).filter((id, i, a) => a.indexOf(id) !== i),
      status: document.querySelectorAll('[role=status]').length })""")
    assert stand["mains"] == 1
    assert stand["vensters"] == [["SECTION", None, None, "Files"], ["SECTION", None, None, "Settings"]]
    assert stand["naamloos"] == [] and stand["dubbel"] == [] and stand["status"] == 1


def test_focus_is_altijd_zichtbaar(tab):
    t = tab()
    pg = t.binnen()
    t.app("Files")
    kaal = set()
    for _ in range(40):
        pg.keyboard.press("Tab")
        r = pg.evaluate("""() => { const a = document.activeElement; if (!a || a === document.body) return null;
          const c = getComputedStyle(a); return [a.className || a.tagName, c.outlineStyle, parseFloat(c.outlineWidth)]; }""")
        if r and (r[1] == "none" or r[2] < 2):
            kaal.add(r[0])
    assert kaal == set()


# --------------------------------------------------------------------------- #
# Minder beweging, licht en donker
# --------------------------------------------------------------------------- #
BEWEEGT = """() => { const uit = []; for (const e of document.querySelectorAll('#os, #os *')) { const c = getComputedStyle(e);
  const tijd = (s) => Math.max(...s.split(',').map(parseFloat));
  if (c.animationName !== 'none' || (c.transitionProperty !== 'none' && tijd(c.transitionDuration) > 0)) uit.push(e.className); } return uit; }"""


def test_minder_beweging_betekent_geen_beweging(tab):
    t = tab(rustig=True)
    pg = t.lock()
    assert pg.evaluate(BEWEEGT) == []
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    pg.locator(".os-bar").get_by_role("button", name="Files").click()
    assert pg.evaluate("() => document.getAnimations().length") == 0
    assert pg.evaluate(BEWEEGT) == []


def test_met_beweging_beweegt_er_wel_iets_en_de_schakelaar_zet_het_uit(tab):
    """De tegenproef: zonder deze test zou een schil zonder enige beweging de vorige ook halen."""
    t = tab(rustig=False)
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Files").click()
    assert pg.evaluate("() => document.getAnimations().length") > 0
    t.rust()
    win = t.app("Settings")
    win.get_by_role("switch", name="Reduce effects").click()
    pg.locator(".os-bar").get_by_role("button", name="Terminal").click()
    assert pg.evaluate("() => document.getAnimations().length") == 0
    assert pg.evaluate(BEWEEGT) == []


@pytest.mark.parametrize("thema", ["light", "dark"])
@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (390, 844)])
def test_contrast_in_licht_en_donker(tab, thema, breedte, hoogte):
    t = tab(breedte, hoogte, thema=thema)
    pg = t.lock()
    assert pg.locator("html").get_attribute("data-thema") == {"light": "licht", "dark": "donker"}[thema]
    assert cm.meet(pg, wortel="#os") == []
    t.binnen()
    for naam in ("Files", "Terminal", "Settings"):
        t.app(naam)
        assert cm.meet(pg, wortel="#os") == [], naam
    # De controle meet echt iets: een te lichte tekst valt op.
    pg.evaluate("() => document.querySelector('.os-win:not([hidden]) h2').style.setProperty('color', getComputedStyle(document.querySelector('.os-win:not([hidden]) .os-win-vlak')).backgroundColor)")
    assert cm.meet(pg, wortel="#os") != []


@pytest.mark.parametrize("thema", ["light", "dark"])
def test_tekst_over_de_achtergrond_is_leesbaar(tab, thema):
    """De meting hierboven kent geen afbeeldingen. Voor tekst direct op de achtergrond: de pixels zelf."""
    import io

    from PIL import Image
    t = tab(1440, 900, thema=thema)

    def slechtste(pg, kies):
        vakken = pg.evaluate("""(s) => [...document.querySelectorAll(s)].filter(e => e.checkVisibility()).map(e => { const r = document.createRange();
          r.selectNodeContents(e); const b = r.getBoundingClientRect(); const c = getComputedStyle(e);
          return [e.textContent.trim(), c.color, b.x, b.y, b.right, b.bottom, parseFloat(c.fontSize)]; })""", kies)
        assert vakken
        pg.add_style_tag  # geen style-tag: de CSP weigert die, dus via CSSOM
        pg.evaluate("(s) => document.querySelectorAll(s).forEach(e => { e.style.setProperty('-webkit-text-fill-color', 'transparent'); e.style.setProperty('text-shadow', 'none'); })", kies)
        beeld = Image.open(io.BytesIO(pg.screenshot())).convert("RGB")
        lum = lambda c: sum(w * (v / 12.92 if v <= .03928 else ((v + .055) / 1.055) ** 2.4) for w, v in zip((.2126, .7152, .0722), (x / 255 for x in c)))
        uit = []
        for tekst, kleur, x, y, r, b, px in vakken:
            vg = lum([float(v) for v in kleur[kleur.index("(") + 1:-1].split(",")[:3]])
            stuk = beeld.crop((int(x), int(y), int(r) + 1, int(b) + 1))
            laagst = min((max(vg, lum(p)) + .05) / (min(vg, lum(p)) + .05) for _, p in stuk.getcolors(1 << 20))
            if laagst < (3 if px >= 24 else 4.5):
                uit.append((tekst, round(laagst, 2)))
        return uit

    pg = t.lock()
    assert slechtste(pg, ".os-lock .os-op-beeld") == []
    pg = t.binnen()
    assert slechtste(pg, ".os-desk .os-op-beeld") == []


def test_het_thema_wisselt_zonder_iets_op_te_slaan(tab):
    t = tab(thema="dark")
    pg = t.binnen()
    win = t.app("Settings")
    win.get_by_role("radio", name="Light").check()
    assert pg.locator("html").get_attribute("data-thema") == "licht"
    pg.reload()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert pg.locator("html").get_attribute("data-thema") == "donker", "niets onthouden in deze fase"


# --------------------------------------------------------------------------- #
# De apps op het bestandssysteem in het geheugen
# --------------------------------------------------------------------------- #
def _typ(pg, regel):
    pg.locator(".os-win[data-app=terminal] input").fill(regel)
    pg.keyboard.press("Enter")


def test_terminal_en_files_delen_dezelfde_bestanden(tab):
    t = tab()
    pg = t.binnen()
    files = t.app("Files")
    files.get_by_role("button", name="Documents").first.dblclick()
    term = t.app("Terminal")
    _typ(pg, "mkdir ~/Documents/case-7")
    _typ(pg, 'echo "two words" > ~/Documents/note.txt')
    _typ(pg, "cat ~/Documents/note.txt")
    assert "two words" in term.inner_text()
    lijst = pg.locator(".os-win[data-app=files] .os-files-lijst")
    assert "case-7" in lijst.inner_text() and "note.txt" in lijst.inner_text()
    # Openen in de editor, wijzigen, en de terminal leest de wijziging.
    lijst.get_by_role("button", name="note.txt", exact=True).dblclick()
    ed = pg.locator(".os-win[data-app=texteditor]")
    ed.locator("textarea").fill("changed in the editor")
    pg.locator(".os-bar").get_by_role("button", name="Terminal").click()
    _typ(pg, "cat ~/Documents/note.txt")
    assert "changed in the editor" in term.inner_text()
    # Verwijderen kan ongedaan worden gemaakt.
    pg.locator(".os-bar").get_by_role("button", name="Files").click()
    lijst.get_by_role("button", name="More for note.txt").click()
    pg.get_by_role("menuitem", name="Delete").click()
    assert "note.txt" not in lijst.inner_text()
    pg.locator(".os-toast").get_by_role("button", name="Undo").click()
    assert "note.txt" in lijst.inner_text()
    # Na herladen is alles weg: er is niets opgeslagen.
    pg.reload()
    pg.wait_for_selector("#os[data-stand=lock]")
    pg.get_by_role("button", name="Enter workstation").click()
    term = t.app("Terminal")
    _typ(pg, "ls ~/Documents")
    assert "case-7" not in term.inner_text()


def test_files_maakt_en_hernoemt_met_nette_namen(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    lijst = win.locator(".os-files-lijst")
    win.get_by_role("button", name="New folder").click()
    veld = win.get_by_role("textbox", name="Name")
    for fout in ("", "a/b", "..", "Documents", "x" * 65):
        veld.fill(fout)
        pg.keyboard.press("Enter")
        assert veld.is_visible(), f"{fout!r} hoort geweigerd te worden"
    veld.fill("__proto__")
    pg.keyboard.press("Enter")
    assert "__proto__" in lijst.inner_text()
    lijst.get_by_role("button", name="More for __proto__").click()
    pg.get_by_role("menuitem", name="Rename").click()
    win.get_by_role("textbox", name="Name").fill("<b>evidence")
    pg.keyboard.press("Enter")
    assert "<b>evidence" in lijst.inner_text() and "__proto__" not in lijst.inner_text()


@pytest.mark.parametrize("regel", ["run x.py", "python x.py", "'run' x.py", '"python3" x.py', "./x.py", "RUN x.py",
                                   "~/x.py", "/x.py", "node x.js", "sh x.sh"])
def test_scripts_staan_uit_en_de_terminal_zegt_dat(tab, regel):
    t = tab()
    pg = t.binnen()
    term = t.app("Terminal")
    _typ(pg, "touch x.py")
    _typ(pg, regel)
    assert "Scripts are off here for now." in term.inner_text()
    assert [p for p in t.stand.paden() if "execution" in p or "interpreter" in p] == []


def test_terminal_zoekt_letterlijk_en_loopt_niet_vast(tab):
    t = tab()
    pg = t.binnen()
    term = t.app("Terminal")
    _typ(pg, "echo " + "a" * 200 + "! > a.txt")
    _typ(pg, "grep (a+)+$ a.txt")
    assert "no match" in term.inner_text()
    _typ(pg, "clear")
    assert "a" * 20 not in term.inner_text()
    _typ(pg, "nope")
    assert "nope: command not found" in term.inner_text()


# --------------------------------------------------------------------------- #
# De deur in de arcade
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("vlag", [True, False])
def test_de_arcadedeur_volgt_de_vlag(browser, vlag):
    srv, stand, adres = vps.start(vlag=vlag, altijd_ingelogd=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    try:
        pg = ctx.new_page()
        pg.goto(f"{adres}/arcade.html", wait_until="load")
        pg.wait_for_function("() => document.readyState === 'complete'")
        pg.wait_for_timeout(1200)
        deur = pg.locator("[data-vm-ingang]")
        assert deur.count() == 1
        assert deur.evaluate("e => e.checkVisibility()") is vlag
        assert deur.locator("a").get_attribute("href") == "vm.html"
        assert pg.locator("#bucky-vm-root").count() == 1, "de oude VM blijft staan"
    finally:
        ctx.close()
        srv.shutdown()
        srv.server_close()
