"""vm.html, fase 1a: de vlag, het lockscherm en de schil in de browser (22-12-2026).

De login zelf staat strenger in test_vm_login.py, de apps in test_vm_bestanden.py,
test_vm_mail.py, test_vm_net.py en test_vm_org.py. Gereedschap: vm_hulp.py.

DRAAIEN:  python -m pytest tests/test_vm_schil.py
"""
from __future__ import annotations

import json
import pathlib
import re
import sys
from urllib.parse import urlsplit

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contrast_meting as cm  # noqa: E402
import vm_preview_server as vps  # noqa: E402
from vm_hulp import BINNEN, browser, doelen_te_klein as _doelen, geen_overloop as _geen_overloop, regel, tab  # noqa: E402,F401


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
    pg.wait_for_selector("#vm-gate:not([hidden])")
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
    pg.wait_for_selector("#vm-gate:not([hidden])")
    assert pg.locator("#os").count() == 0


# --------------------------------------------------------------------------- #
# Het slot
# --------------------------------------------------------------------------- #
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


def test_een_melding_blijft_niet_staan_op_het_lockscherm(tab):
    """Een melding noemt bestandsnamen en heeft een Undo-knop: dat hoort achter het slot, niet ervoor."""
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="Documents").first.click()
    win.get_by_role("button", name="More for shortcuts.txt").click()
    pg.get_by_role("menuitem", name="Move to Trash").click()
    pg.locator(".os-toast").get_by_role("button", name="Undo").wait_for()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert pg.locator(".os-toast").count() == 0
    assert "shortcuts.txt" not in pg.locator("#os").inner_text()


# --------------------------------------------------------------------------- #
# De drie schillen
# --------------------------------------------------------------------------- #
def test_390_is_pocket_met_een_app_per_scherm(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    assert pg.locator("#os").get_attribute("data-schil") == "pocket"
    balk = pg.locator(".os-tabs")
    # Tot 1a2 heette de middelste "Apps". Sinds er een app Apps is, zegt hij wat hij laat zien: wat er open staat.
    assert [b.strip() for b in balk.get_by_role("button").all_inner_texts()] == ["Home", "Open", "Profile"]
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
    balk.get_by_role("button", name="Open").click()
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


@pytest.mark.parametrize("breedte,hoogte,naast", [(390, 844, False), (768, 1024, False), (1440, 900, True)])
def test_help_in_de_terminal_leest_als_een_lijst(tab, breedte, hoogte, naast):
    """Review 1a, K3: op 390 en in een half tabletscherm liep de uitleg onder de opdrachten door."""
    t = tab(breedte, hoogte, touch=not naast)
    pg = t.binnen()
    t.app("Files")
    t.app("Terminal")
    t.term("help")
    rijen = pg.evaluate("""() => [...document.querySelectorAll('.os-term-paren p')].map((p) => {
      const [a, b] = [...p.children].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); });
      return [p.textContent, Math.round(a.top), Math.round(a.bottom), Math.round(b.top), Math.round(b.left - a.left)]; })""")
    assert len(rijen) >= 20
    if naast:
        assert [r for r in rijen if abs(r[1] - r[3]) > 2] == []
        assert len({r[4] for r in rijen}) == 1, "een kolom"
    else:
        assert [r for r in rijen if r[3] < r[2] - 1 or r[4] <= 0] == [], "de uitleg staat eronder, ingesprongen"
    _geen_overloop(pg)


@pytest.mark.parametrize("breedte,hoogte,kolommen", [(1440, 900, 3), (390, 844, 1), (320, 640, 1)])
def test_ls_breekt_een_naam_niet_doormidden(tab, breedte, hoogte, kolommen):
    """De kolommen hadden een vaste breedte: op een telefoon stond de laatste letter van organizations_demo.py op de volgende regel."""
    t = tab(breedte, hoogte, touch=breedte < 600)
    t.binnen(); t.app("Terminal")
    t.term("ls /projects/examples")
    namen = t.win("terminal").locator(".is-lijst").evaluate("""(el) => {
        const knoop = el.firstChild, uit = [];
        for (const m of knoop.data.matchAll(/[^\\n]+/g)) {
            const r = document.createRange();
            r.setStart(knoop, m.index); r.setEnd(knoop, m.index + m[0].length);
            const vakken = [...r.getClientRects()];
            uit.push({ naam: m[0], regels: new Set(vakken.map((v) => Math.round(v.top))).size, links: Math.round(vakken[0].left) });
        }
        return uit;
    }""")
    assert len(namen) == 7 and [n["naam"] for n in namen if n["regels"] != 1] == []
    assert len({n["links"] for n in namen}) >= kolommen
    # Een naam die langer is dan het scherm mag wel afbreken, maar duwt niets opzij.
    t.term("touch /home/user/" + "a" * 90 + ".txt", "ls /home/user")
    assert t.pg.evaluate("() => { const s = document.querySelector('.os-term-scherm'); return s.scrollWidth - s.clientWidth; }") <= 0
    t.controle()


def test_de_hulptoetsen_passen_ook_op_het_kleinste_scherm(tab):
    """Review 1a, K4: op 320 breed viel de laatste toets half buiten beeld."""
    t = tab(320, 568, touch=True)
    pg = t.binnen()
    t.app("Terminal")
    vakken = pg.locator(".os-term-hulp button").evaluate_all("e => e.map(x => { const r = x.getBoundingClientRect(); return [x.textContent, r.left, r.right, r.height]; })")
    assert len(vakken) == 7
    assert [v for v in vakken if v[1] < 0 or v[2] > 320 or v[2] - v[1] < 44 or v[3] < 44] == []
    _geen_overloop(pg)


def test_een_tweede_leeg_document_kan_gewoon(tab):
    """Review 1a, K5: de editor nog eens openen bracht je terug naar het eerste, ook als daar al tekst in stond."""
    t = tab()
    pg = t.binnen()
    t.app("BuckyCode").locator("textarea").fill("first draft")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.locator(".os-start").get_by_role("button", name="BuckyCode").first.click()
    pg.wait_for_function("() => document.querySelectorAll('.os-win[data-app=buckycode]').length === 2")
    assert sorted(pg.locator(".os-win[data-app=buckycode] textarea").evaluate_all("e => e.map(x => x.value)")) == ["", "first draft"]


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
    maten = win.locator(".os-files-lijst .os-files-naam").evaluate_all("e => e.map(x => [x.textContent, x.clientWidth, x.firstChild.clientWidth, x.firstChild.scrollWidth])")
    assert maten and all(knop > 60 and past >= heel for _, knop, past, heel in maten), maten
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


@regel("1.1.6")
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
    # Hoog genoeg loslaten: lager ligt de hoek van dit venster straks onder de balk, en dan valt hij niet te pakken.
    pg.mouse.move(k["x"] + 200, k["y"] + 14); pg.mouse.down(); pg.mouse.move(300, 150, steps=4); pg.mouse.move(2, 150, steps=4)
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
    win.get_by_role("button", name="Close").first.click()
    assert pg.locator(".os-win[data-app=files]").count() == 0


def test_menu_start_en_melding_liggen_altijd_boven_de_vensters(tab):
    """Elke wissel geeft een venster een hoger volgnummer. Na een handvol wissels verdwenen Start en de menu's erachter."""
    t = tab(1440, 900)
    pg = t.binnen()
    for _ in range(6):
        t.app("Files")
        t.app("Terminal")
    win = t.app("Files")
    win.get_by_role("button", name="Maximise").click()
    bovenop = "(s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }"
    win.get_by_role("button", name="More for readme.txt").click()
    assert pg.evaluate(bovenop, "[role=menu]")
    pg.get_by_role("menuitem", name="Move to Trash").click()
    pg.locator(".os-toast").wait_for()
    assert pg.evaluate(bovenop, ".os-toast")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    assert pg.evaluate(bovenop, ".os-start")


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
    for _ in range(3):                  # vanaf de kop: het vinkje, Save my workstation, Use as guest
        pg.keyboard.press("Tab")
    assert _actief(pg) == "Use as guest"
    pg.keyboard.press("Enter")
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


#: Elke app van de VM. Wat hier staat, haalt in elke schil en in beide thema's dezelfde eisen.
APPS = ("Files", "Terminal", "BuckyCode", "Browser", "Mail", "Organization", "Settings", "Apps", "Help", "Mission Hub", "Database", "OSINT")
EISEN = """() => { const zicht = (e) => e.checkVisibility() && !e.closest('[inert]'); return {
  mains: document.querySelectorAll('main').length,
  vreemd: [...document.querySelectorAll('.os-win')].map(w => [w.tagName, w.getAttribute('role'), w.getAttribute('aria-modal'), !!document.getElementById(w.getAttribute('aria-labelledby'))?.textContent.trim()]).filter(([t, r, m, n]) => t !== 'SECTION' || r || m || !n),
  naamloos: [...document.querySelectorAll('#os button, #os a, #os input, #os textarea, #os select')].filter(e => zicht(e) &&
    !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length)).map(e => e.outerHTML.slice(0, 100)),
  anders: [...document.querySelectorAll('#os button[aria-label], #os a[aria-label]')].filter((b) => {
    const woorden = (b.innerText || '').toLowerCase().match(/[a-z]{2,}/g) || [];
    return zicht(b) && woorden.some((w) => !b.getAttribute('aria-label').toLowerCase().includes(w)); }).map((b) => [b.innerText, b.getAttribute('aria-label')]),
  dubbel: [...document.querySelectorAll('[id]')].map(e => e.id).filter((id, i, a) => a.indexOf(id) !== i),
  status: document.querySelectorAll('[role=status]').length,
  breder: [...document.querySelectorAll('.os-win:not([hidden]) .os-win-lijf')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => [e.scrollWidth, e.clientWidth]) }; }"""


@pytest.mark.parametrize("thema", ["light", "dark"])
@pytest.mark.parametrize("breedte,hoogte,raak", [(390, 844, 44), (768, 1024, 44), (1440, 900, 24)])
def test_elke_app_haalt_de_vaste_eisen(tab, breedte, hoogte, raak, thema):
    """Namen, rollen, raakvlakken, contrast en breedte. Wie met zijn stem bedient, zegt wat er staat: een aria-label bevat
    dus het zichtbare woord (WCAG 2.5.3). Er is een `main` en een `role=status`; een app die er zelf een zet, praat eroverheen."""
    t = tab(breedte, hoogte, touch=raak == 44, thema=thema)
    t.avatars()
    pg = t.binnen()
    mis = {}
    for naam in APPS:
        win = t.app(naam)
        win.wait_for()
        pg.wait_for_timeout(120)
        r = pg.evaluate(EISEN)
        fout = {k: v for k, v in r.items() if v and k not in ("mains", "status")}
        if (r["mains"], r["status"]) != (1, 1):
            fout["mains/status"] = (r["mains"], r["status"])
        # Een link midden in een zin mag de hoogte van de regel hebben (WCAG 2.5.8); knoppen en velden niet.
        klein = [d for d in _doelen(pg, raak)]
        if klein:
            fout["raakvlak"] = klein
        contrast = cm.meet(pg, wortel="#os")
        if contrast:
            fout["contrast"] = contrast
        if fout:
            mis[naam] = fout
    _geen_overloop(pg)
    assert mis == {}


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


@pytest.mark.parametrize("hoe", ["muis", "tab"])
@pytest.mark.parametrize("wat", ["Move", "Resize"])
def test_verplaatsen_laat_de_pijltjes_los_zodra_je_ergens_anders_typt(tab, wat, hoe):
    """Review 1a, K6: zonder Enter of Escape schoof het venster door in plaats van de cursor in je tekst."""
    t = tab()
    pg = t.binnen()
    win = t.app("BuckyCode")
    veld = win.locator("textarea")
    veld.fill("abc")
    voor = win.bounding_box()
    win.get_by_role("button", name=re.compile("window menu")).focus()
    pg.keyboard.press("Enter")
    pg.get_by_role("menuitem", name=wat).click()
    pg.keyboard.press("ArrowRight")
    plek = win.bounding_box()
    assert plek != voor, "eerst luistert hij wel"
    if hoe == "muis":
        veld.click()
    else:
        for _ in range(12):
            pg.keyboard.press("Tab")
            if pg.evaluate("() => document.activeElement.tagName") == "TEXTAREA":
                break
    pg.keyboard.press("End")
    pg.keyboard.press("ArrowLeft")
    pg.keyboard.press("ArrowLeft")
    pg.keyboard.type("X")
    assert win.bounding_box() == plek
    assert veld.input_value() == "aXbc"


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
    pg.get_by_role("button", name=BINNEN).click()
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
    t.settings("display").get_by_role("switch", name="Reduce effects").click()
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
    t.settings("account")                                  # op een telefoon is Settings eerst alleen de lijst
    assert cm.meet(pg, wortel="#os") == []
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
    win = t.settings("personalisation")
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
    lijst.get_by_role("button", name="note.txt", exact=True).wait_for()
    assert "case-7" in lijst.inner_text()
    # Openen in de editor, wijzigen, en de terminal leest de wijziging.
    lijst.get_by_role("button", name="note.txt", exact=True).dblclick()
    ed = pg.locator(".os-win[data-app=buckycode]")
    ed.locator("textarea").fill("changed in the editor")
    pg.keyboard.press("Control+s")     # BuckyCode bewaart als jij het zegt
    pg.locator(".os-bar").get_by_role("button", name="Terminal").click()
    _typ(pg, "cat ~/Documents/note.txt")
    assert "changed in the editor" in term.inner_text()
    # Verwijderen kan ongedaan worden gemaakt.
    pg.locator(".os-bar").get_by_role("button", name="Files").click()
    lijst.get_by_role("button", name="More for note.txt").click()
    pg.get_by_role("menuitem", name="Move to Trash").click()
    assert "note.txt" not in lijst.inner_text()
    pg.locator(".os-toast").get_by_role("button", name="Undo").click()
    lijst.get_by_role("button", name="note.txt", exact=True).wait_for()
    # Na herladen is alles weg: een gast bewaart niets.
    pg.reload()
    pg.wait_for_selector("#os[data-stand=lock]")
    pg.get_by_role("button", name=BINNEN).click()
    term = t.app("Terminal")
    _typ(pg, "ls ~/Documents")
    assert "case-7" not in term.inner_text()


def test_files_maakt_en_hernoemt_met_nette_namen(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    lijst = win.locator(".os-files-lijst")
    win.get_by_role("button", name="New", exact=True).click()
    pg.get_by_role("menuitem", name="New folder").click()
    veld = win.get_by_role("textbox", name="Name")
    for fout in ("", "a/b", "..", "Documents", "x" * 65, "<b>evidence", "caf\u00e9"):
        veld.fill(fout)
        pg.keyboard.press("Enter")
        assert veld.is_visible(), f"{fout!r} hoort geweigerd te worden"
    assert "Names can have letters, numbers, spaces and . _ - ( )." in lijst.inner_text()
    veld.fill("__proto__")
    pg.keyboard.press("Enter")
    assert "__proto__" in lijst.inner_text()
    lijst.get_by_role("button", name="More for __proto__").click()
    pg.get_by_role("menuitem", name="Rename").click()
    win.get_by_role("textbox", name="Name").fill("evidence (2) ")       # een telefoon zet zelf een spatie achter een woord
    pg.keyboard.press("Enter")
    assert "evidence (2)" in lijst.inner_text() and "__proto__" not in lijst.inner_text()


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
        assert pg.locator("#bucky-vm-root").count() == 0, "de oude VM is uit de arcade"
    finally:
        ctx.close()
        srv.shutdown()
        srv.server_close()
