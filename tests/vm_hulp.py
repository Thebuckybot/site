"""Gedeeld gereedschap voor de browsertests van vm.html (fase 1a2 en 1b, 23-12-2026).

Alles draait tegen tests/vm_preview_server.py op 127.0.0.1. Elk ander adres wordt
geweigerd en is een fout. Elke test sluit af met dezelfde eisen (Tab.controle):
geen fout in de console, geen CSP-overtreding, en niets opgeslagen in de browser
(behalve `Tab.mag_opslaan`, voor wie zijn werkplek bewaart).

Gebruik in een testbestand:  from vm_hulp import browser, tab  # noqa: F401
"""
from __future__ import annotations

import base64
import os
import pathlib
import re
import signal
import sys
from urllib.parse import urlsplit

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_server as vps  # noqa: E402

playwright_api = pytest.importorskip("playwright.sync_api")
SITE = pathlib.Path(__file__).resolve().parent.parent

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
/* De rondleiding van de eerste start gaat meteen weg, zoals iemand die hem wegklikt maar zonder iets te bewaren: anders ligt hij in
   bijna elke test over wat die test wil aanraken. Een test over de rondleiding zelf zet `rondleiding=True` (dan `__vmRondleiding`). */
new MutationObserver(() => { if (!window.__vmRondleiding) for (const r of document.querySelectorAll(".os-rondleiding")) r.remove(); })
  .observe(document, { childList: true, subtree: true });
"""


#: Hoeveel keer zo lang een test op de pagina wacht. Op een volle laptop: VM_GEDULD=3. Wat fout is, blijft fout; het duurt dan alleen langer.
GEDULD = float(os.environ.get("VM_GEDULD") or 1)
playwright_api.expect.set_options(timeout=5000 * GEDULD)          # 5 seconden is ook wat Playwright zelf neemt

#: De knop waarmee je naar binnen gaat zonder iets te kiezen: wie bewaart, en wie dat (nog) niet doet.
BINNEN = re.compile("^(Enter workstation|Use as guest)$")


def regel(*ids):
    """Deze test bewijst regels uit deel 1 van de VM-lijst (tests/vm_pariteit.py leest dit terug)."""
    def zet(f):
        f.regels = ids
        return f
    return zet


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch(args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        yield b
        b.close()


class Tab:
    """Een tab met een eigen server. De methodes doen wat een gebruiker doet, in elke schil."""

    def __init__(self, ctx, adres, stand):
        self.ctx, self.adres, self.stand = ctx, adres, stand
        self.fouten, self.buiten, self.verwacht, self.mag_buiten = [], [], (), ()
        self.mag_opslaan: set[str] = set()
        #: Mag er even staan en moet aan het eind weg zijn: wie alles wist, zegt dat zo tegen zijn andere tabs (vm/shell/opslag.js).
        self.mag_even: set[str] = set()
        self.gecrasht = False
        ctx.add_init_script(LUISTER)
        self.pg = ctx.new_page()
        self.pg.set_default_timeout(8000 * GEDULD)
        self.pg.on("console", lambda m: self.fouten.append(m.text) if m.type == "error" else None)
        self.pg.on("pageerror", lambda e: self.fouten.append(f"pageerror: {e}"))
        # De browser kan alleen 127.0.0.1 vinden (zie `browser`); elke poging naar buiten schrijven we op.
        self.pg.on("request", lambda r: self.buiten.append(r.url) if urlsplit(r.url).hostname != "127.0.0.1" else None)

    def haast(self, ms=700):
        """De tijdslimiet van js/sessie.js korter, zodat een test geen 8 seconden op een stille server wacht."""
        bron = (SITE / "js" / "sessie.js").read_text(encoding="utf-8")
        kort, n = re.subn(r"FETCH_DEADLINE_MS = 8000;", f"FETCH_DEADLINE_MS = {ms};", bron)
        assert n == 1
        self.pg.route("**/js/sessie.js", lambda r: r.fulfill(body=kort, content_type="text/javascript"))

    def avatars(self):
        """Plaatjes van Discord (de enige vreemde host die de CSP toelaat) krijgen een leeg plaatje van hier. Al het andere blijft een fout."""
        leeg = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
        self.pg.route("https://cdn.discordapp.com/**", lambda r: r.fulfill(body=leeg, content_type="image/png"))
        self.mag_buiten = ("https://cdn.discordapp.com/",)

    def open(self, pad="/vm.html"):
        self.pg.goto(self.adres + pad, wait_until="load")
        return self.pg

    def lock(self, pad="/vm.html"):
        self.open(pad)
        self.pg.wait_for_selector("#os[data-stand=lock]")
        return self.pg

    def binnen(self, pad="/vm.html"):
        """Naar binnen: als gast, of met zijn werk als deze speler al bewaart."""
        self.lock(pad)
        self.pg.get_by_role("button", name=BINNEN).click()
        self.pg.wait_for_selector("#os[data-stand=desk]")
        self.rust()
        return self.pg

    def bewaar(self, pad="/vm.html"):
        """Naar binnen via "Save my workstation", met het vinkje als het account nog nooit zijn leeftijd gaf."""
        self.lock(pad)
        vink = self.pg.get_by_label("I am 16 or older")
        if vink.count():
            vink.check()
        self.pg.get_by_role("button", name="Save my workstation").click()
        self.pg.wait_for_selector("#os[data-stand=desk]")
        self.rust()
        return self.pg

    def rust(self):
        self.pg.wait_for_function("() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity)", timeout=5000 * GEDULD)

    @property
    def pocket(self):
        return self.pg.locator("#os").get_attribute("data-schil") == "pocket"

    def win(self, id_):
        return self.pg.locator(f'.os-win[data-app="{id_}"]:not([hidden])')

    def app(self, naam):
        """Open een app zoals een gebruiker dat doet, in elke schil."""
        id_ = {"Organization": "org", "Mission Hub": "missionhub"}.get(naam, naam.lower())
        pg = self.pg
        if not self.pocket and "is-actief" in (self.win(id_).get_attribute("class") if self.win(id_).count() else ""):
            return self.win(id_)                    # staat al vooraan; de knop in de balk zou hem juist wegleggen
        if self.pocket:
            pg.locator('.os-tabs [data-tab="home"]').click()
            pg.locator(".os-icons").get_by_role("button", name=naam, exact=True).click()
        elif pg.locator(f'.os-bar button[data-id="{id_}"]').is_visible():
            pg.locator(".os-bar").get_by_role("button", name=naam).click()
        else:
            pg.locator(".os-bar").get_by_role("button", name="Start").click()
            pg.locator(".os-start").get_by_role("button", name=naam).first.click()
        self.rust()
        return self.win(id_)

    def settings(self, categorie=None):
        """Settings open, op een categorie uit de lijst links (of, smal, na "All settings")."""
        win = self.app("Settings")
        if categorie:
            terug = win.get_by_role("button", name="All settings")
            if terug.is_visible():
                terug.click()
            win.locator(f'.os-set-cats button[data-cat="{categorie}"]').click()
            self.rust()
        return win

    def term(self, *regels):
        """Typ in de terminal en geef terug wat er staat. Een script dat draait is klaar als de prompt terug is."""
        veld = self.win("terminal").locator(".os-term-rij input")
        for r in regels:
            veld.fill(r)
            veld.press("Enter")
        return self.win("terminal").locator(".os-term-uit").inner_text()

    def crash(self):
        """De tab gaat onderuit, zoals bij geheugennood: de processen van de tabs van deze testbrowser stoppen. Daarna valt er niets meer te vragen."""
        processen = self.ctx.browser.new_browser_cdp_session().send("SystemInfo.getProcessInfo")["processInfo"]
        with self.pg.expect_event("crash", timeout=5000):
            for p in processen:
                if p["type"] == "renderer":
                    os.kill(p["id"], signal.SIGTERM)
        self.gecrasht = True

    def controle(self):
        if "vm.html" in self.pg.url and not self.gecrasht:
            assert {(s, k) for s, k in self.pg.evaluate("() => window.__opslag")} <= {("storage", k) for k in self.mag_opslaan | self.mag_even}, "er is iets opgeslagen"
            assert set(self.pg.evaluate("() => Object.keys(localStorage)")) <= self.mag_opslaan, "er staat nog iets"
            assert self.pg.evaluate("() => [sessionStorage.length, document.cookie]") == [0, ""]
            assert self.pg.evaluate("() => window.__csp") == []
        over = [f for f in self.fouten if not any(v in f for v in self.verwacht)]
        assert over == [], over
        buiten = [u for u in self.buiten if not u.startswith(tuple(self.mag_buiten) or ("-",))]
        assert buiten == [], buiten


@pytest.fixture
def tab(browser):
    open_, servers = [], []

    def maak(breedte=1440, hoogte=900, *, vlag=True, ingelogd=True, rustig=True, thema="dark", touch=False, bij=None, rondleiding=False, **meer):
        """`bij`: een andere tab. Dan is dit een tweede apparaat bij dezelfde server."""
        if bij:
            adres, stand = bij.adres, bij.stand
        else:
            srv, stand, adres = vps.start(vlag=vlag, altijd_ingelogd=ingelogd)
            servers.append((srv, stand))
        ctx = browser.new_context(viewport={"width": breedte, "height": hoogte}, color_scheme=thema, has_touch=touch,
                                  reduced_motion="reduce" if rustig else "no-preference", **meer)
        t = Tab(ctx, adres, stand)
        if rondleiding:
            ctx.add_init_script("window.__vmRondleiding = true;")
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
        for s, stand in servers:
            stand.klaar.set()
            s.shutdown()
            s.server_close()


def doelen_te_klein(pg, minimaal):
    """Elk raakvlak dat kleiner is dan `minimaal`: naam, breedte en hoogte."""
    return pg.evaluate("""(m) => [...document.querySelectorAll('#os button, #os a[href], #os input, #os [role=radio]')]
      .filter(e => e.checkVisibility() && !e.closest('[inert]'))
      .map(e => [e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30), e.getBoundingClientRect()])
      .filter(([, r]) => r.width && (r.width < m - .5 || r.height < m - .5)).map(([n, r]) => [n, Math.round(r.width), Math.round(r.height)])""", minimaal)


def geen_overloop(pg):
    assert pg.evaluate("() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]") == [0, 0]
