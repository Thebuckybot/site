"""Stap 1e met G-1 van de VM (29-12-2026): help, de "?" in venstertitels, wenken, de rondleiding, de terugknop van de telefoon en de
schermlezermodus van de Terminal (ontwerp-vm.md 10, 11 en 49).

DRAAIEN:  python -m pytest tests/test_vm_help.py
"""
from __future__ import annotations

import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vm_hulp import BINNEN, GEDULD, browser, doelen_te_klein, geen_overloop, playwright_api, tab  # noqa: E402,F401

expect = playwright_api.expect


# --------------------------------------------------------------------------- #
# De lint: elke app heeft een artikel, en elke verwijzing bestaat
# --------------------------------------------------------------------------- #
LINT = """async (erbij) => {
  const {ARTIKELEN, alleZinnen} = await import('/vm/help/artikelen.js');
  const {APPS} = await import('/vm/shell/apps/index.js');
  const {maakBestanden} = await import('/vm/shell/seed.js');
  const {createEventBus} = await import('/vm/core/eventBus.js');
  const fs = maakBestanden('testspeler', createEventBus());
  const lijst = [...ARTIKELEN, ...erbij];
  const apps = new Set(APPS.map((a) => a.id)), ids = new Set(lijst.map((a) => a.id)), fout = [];
  for (const a of APPS) if (!lijst.some((x) => x.app === a.id)) fout.push(`app ${a.id} heeft geen artikel`);
  if (ids.size !== lijst.length) fout.push('dubbele id');
  for (const a of lijst) {
    if (a.app && !apps.has(a.app)) fout.push(`${a.id}: onbekende app ${a.app}`);
    for (const v of a.voor || []) if (!['guest', 'saver', 'org', 'noorg'].includes(v)) fout.push(`${a.id}: onbekende rol ${v}`);
    for (const z of a.zie || []) if (!ids.has(z)) fout.push(`${a.id}: onbekend artikel ${z}`);
    for (const zin of [a.titel, ...alleZinnen(a)]) {
      for (const [, id] of zin.matchAll(/\\{app:([^}]*)\\}/g)) if (!apps.has(id)) fout.push(`${a.id}: onbekende app ${id}`);
      for (const [, pad] of zin.matchAll(/\\{folder:([^}]*)\\}/g)) if (!fs.isDir(pad)) fout.push(`${a.id}: onbekende map ${pad}`);
      if (/\\{(?!app:|folder:)/.test(zin) || zin.includes('\\u2014')) fout.push(`${a.id}: vreemd teken in "${zin.slice(0, 40)}"`);
    }
  }
  return fout;
}"""


def test_elke_app_heeft_een_artikel_en_elke_verwijzing_bestaat(tab):
    t = tab()
    pg = t.binnen()
    assert pg.evaluate(LINT, []) == []


def test_de_lint_ziet_een_verwijzing_naar_iets_wat_niet_bestaat(tab):
    t = tab()
    pg = t.binnen()
    fout = pg.evaluate(LINT, [{"id": "stuk", "titel": "Stuk", "app": "bestaatniet", "zie": ["ook-niet"],
                               "tekst": ["Open {app:kwijt} in {folder:~/Nergens}."]}])
    assert sorted(fout) == sorted(["stuk: onbekende app bestaatniet", "stuk: onbekend artikel ook-niet",
                                   "stuk: onbekende app kwijt", "stuk: onbekende map ~/Nergens"])


# --------------------------------------------------------------------------- #
# De Help-app
# --------------------------------------------------------------------------- #
def titel_van(win):
    return win.locator(".os-help-artikel h2")


def test_het_vraagteken_in_een_venstertitel_opent_het_artikel_van_die_app(tab):
    t = tab()
    pg = t.binnen()
    for app, artikel in (("Files", "Files"), ("Terminal", "Terminal")):
        t.app(app).get_by_role("button", name=f"Help for {app}").click()
        t.rust()
        expect(titel_van(t.win("help"))).to_have_text(artikel)
    assert t.win("help").get_by_role("button", name="Help for Help").count() == 0
    # Het tweede "?" gebruikt hetzelfde venster: Help is er een keer.
    assert pg.locator('.os-win[data-app="help"]').count() == 1


def test_zoeken_in_help_gaat_over_titel_en_tekst(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Help")
    veld = win.get_by_role("searchbox", name="Search help")
    veld.fill("prullen")
    expect(win.locator(".os-help-lijst")).to_contain_text("No help found")
    veld.fill("trash")
    namen = win.locator(".os-help-lijst button").all_inner_texts()
    assert "The Trash" in namen and "Files" in namen and "Browser" not in namen, namen
    win.get_by_role("button", name="The Trash").click()
    expect(titel_van(win)).to_have_text("The Trash")
    assert pg.locator(".os-help-artikel").inner_text().count("Open Files") >= 1


def test_voor_je_rol_toont_wat_bij_een_gast_past(tab):
    t = tab()
    t.binnen()
    win = t.app("Help")
    knoppen = win.locator(".os-help-lijst button")
    expect(knoppen.filter(has_text="Playing as a guest")).to_have_count(1)
    win.locator(".os-help-zij label", has_text="For your role").click()
    expect(knoppen.filter(has_text="Playing as a guest")).to_have_count(1)
    expect(knoppen.filter(has_text="Getting started")).to_have_count(1)


def test_start_zoekt_ook_in_de_help_en_opent_het_artikel(tab):
    t = tab()
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("combobox", name="Search apps and files").fill("trash")
    pg.locator(".os-start").get_by_role("option", name="The Trash Help").click()
    t.rust()
    expect(titel_van(t.win("help"))).to_have_text("The Trash")


def test_de_codeverwijzing_wordt_niet_weggedrukt_door_de_help(tab):
    t = tab()
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("combobox", name="Search apps and files").fill("o")
    code = pg.get_by_role("group", name="Coding reference")
    code.wait_for()
    assert pg.get_by_role("group", name="Help", exact=True).get_by_role("option").count() == 6
    expect(code.get_by_role("option").first).to_contain_text("Coding reference")


def test_help_is_op_een_telefoon_een_lijst_met_daarachter_het_artikel(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Help")
    expect(win.locator(".os-help-lijst")).to_be_visible()
    expect(win.locator(".os-help-artikel")).to_be_hidden()
    win.get_by_role("button", name="Keyboard", exact=True).click()
    expect(titel_van(win)).to_have_text("Keyboard")
    expect(win.locator(".os-help-lijst")).to_be_hidden()
    win.get_by_role("button", name="All help topics").click()
    expect(win.locator(".os-help-lijst")).to_be_visible()
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)


def test_op_een_telefoon_met_grote_tekst_en_schaal_125_blijven_de_knoppen_op_home_leesbaar(tab):
    """K8 uit de review van W-3: onder de knop op Home stond "Notificat..."."""
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    t.settings("personalisation").get_by_role("radio", name="Large", exact=True).check()
    t.settings("display").get_by_role("combobox", name="Scale").select_option("125")
    pg.locator('.os-tabs [data-tab="home"]').click()
    expect(pg.locator(".os-huisknoppen")).to_be_visible()
    afgekapt = pg.evaluate("() => [...document.querySelectorAll('.os-huisknoppen span')].filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent)")
    assert afgekapt == []
    # En geen naam onder een app breekt midden in een woord: nooit meer regels dan woorden.
    gebroken = pg.evaluate("""() => [...document.querySelectorAll('.os-icons .os-icon span:last-child')]
        .filter((s) => Math.round(s.clientHeight / parseFloat(getComputedStyle(s).lineHeight)) > s.textContent.trim().split(/\\s+/).length)
        .map((s) => s.textContent)""")
    assert gebroken == []
    geen_overloop(pg)


# --------------------------------------------------------------------------- #
# Wenken
# --------------------------------------------------------------------------- #
def wenk(pg):
    return pg.locator(".os-wenk")


def test_een_pictogramknop_heeft_een_wenk_bij_zweven_die_escape_weghaalt(tab):
    t = tab()
    pg = t.binnen()
    start = pg.locator(".os-bar").get_by_role("button", name="Start")
    start.hover()
    expect(wenk(pg)).to_be_visible()
    expect(wenk(pg)).to_have_text("Start")
    assert start.get_attribute("title") is None, "anders legt de browser er zijn eigen ballon overheen"
    pg.keyboard.press("Escape")
    expect(wenk(pg)).to_be_hidden()
    # En hij komt niet terug zolang de muis er blijft staan.
    pg.wait_for_timeout(500)
    expect(wenk(pg)).to_be_hidden()


def test_de_wenk_blijft_als_je_er_zelf_op_gaat_staan(tab):
    t = tab()
    pg = t.binnen()
    knop = pg.locator(".os-bar").get_by_role("button", name="Clipboard")
    knop.hover()
    expect(wenk(pg)).to_be_visible()
    k = wenk(pg).bounding_box()
    pg.mouse.move(k["x"] + k["width"] / 2, k["y"] + k["height"] / 2, steps=8)
    pg.wait_for_timeout(500)
    expect(wenk(pg)).to_be_visible()
    pg.mouse.move(400, 300)
    expect(wenk(pg)).to_be_hidden()


def test_met_het_toetsenbord_komt_de_wenk_en_escape_sluit_alleen_de_wenk(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    expect(pg.locator(".os-start")).to_be_visible()
    pg.keyboard.press("Escape")
    expect(pg.locator(".os-start")).to_be_hidden()
    # De focus kwam met het toetsenbord terug op Start: daar staat nu de wenk, en Escape haalt alleen die weg.
    expect(wenk(pg)).to_have_text("Start")
    pg.keyboard.press("Escape")
    expect(wenk(pg)).to_be_hidden()
    assert win.count() == 1
    win.get_by_role("button", name="Help for Files").focus()
    expect(wenk(pg)).to_have_text("Help for Files")
    assert pg.evaluate("() => document.activeElement.getAttribute('aria-label')") == "Help for Files"


def test_op_een_telefoon_geen_wenken(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Help")
    pg.keyboard.press("Tab")
    win.get_by_role("button", name="Close").focus()
    pg.wait_for_timeout(500)
    expect(wenk(pg)).to_be_hidden()


# --------------------------------------------------------------------------- #
# De rondleiding
# --------------------------------------------------------------------------- #
def ronde(pg):
    return pg.locator(".os-rondleiding")


def test_de_rondleiding_loopt_zes_stappen_en_komt_na_het_slot_niet_terug(tab):
    t = tab(rondleiding=True)
    pg = t.binnen()
    expect(ronde(pg)).to_be_visible()
    # Niets houdt hij tegen, en de focus blijft waar hij was.
    assert pg.evaluate("() => !document.activeElement.closest('.os-rondleiding')")
    titels = []
    for i in range(1, 7):
        expect(ronde(pg)).to_contain_text(f"Step {i} of 6")
        titels.append(ronde(pg).locator("h2").inner_text())
        assert pg.locator(".is-rond").count() == 1, titels[-1]
        k = ronde(pg).bounding_box()
        assert 0 <= k["x"] and k["x"] + k["width"] <= 1440 and 0 <= k["y"] and k["y"] + k["height"] <= 900, k
        ronde(pg).get_by_role("button", name="Done" if i == 6 else "Next").click()
    assert titels == ["The taskbar", "Files", "Terminal", "Help", "Settings", "My profile"]
    expect(ronde(pg)).to_have_count(0)
    assert pg.locator(".is-rond").count() == 0
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    pg.wait_for_selector("#os[data-stand=lock]")
    pg.get_by_role("button", name="Unlock").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    expect(ronde(pg)).to_have_count(0)


def test_back_gaat_een_stap_terug_en_escape_slaat_over(tab):
    t = tab(rondleiding=True)
    pg = t.binnen()
    ronde(pg).get_by_role("button", name="Next").click()
    ronde(pg).get_by_role("button", name="Back").click()
    expect(ronde(pg)).to_contain_text("Step 1 of 6")
    assert ronde(pg).get_by_role("button", name="Back").count() == 0
    ronde(pg).get_by_role("button", name="Next").focus()
    pg.keyboard.press("Escape")
    pg.keyboard.press("Escape")            # de eerste Escape haalt hooguit een wenk weg
    expect(ronde(pg)).to_have_count(0)


def test_een_gast_zet_niets_op_de_server(tab):
    t = tab(rondleiding=True)
    pg = t.binnen()
    ronde(pg).get_by_role("button", name="Skip tour").click()
    expect(ronde(pg)).to_have_count(0)
    assert [(m, p) for m, p in t.stand.log if m != "GET" and "/api/vm/" in p] == []


def test_wie_bewaart_ziet_de_rondleiding_na_overslaan_nooit_meer_vanzelf(tab):
    t = tab(rondleiding=True)
    pg = t.bewaar()
    expect(ronde(pg)).to_be_visible()
    ronde(pg).get_by_role("button", name="Skip tour").click()
    pg.wait_for_timeout(300)
    assert ("PATCH", "/api/vm/settings") in t.stand.log
    pg.reload()
    pg.wait_for_selector("#os[data-stand=lock]")
    pg.get_by_role("button", name=BINNEN).click()
    pg.wait_for_selector("#os[data-stand=desk]")
    t.rust()
    pg.wait_for_timeout(300)
    expect(ronde(pg)).to_have_count(0)


def test_uit_help_begint_de_rondleiding_opnieuw(tab):
    t = tab()
    pg = t.binnen()
    pg.evaluate("() => { window.__vmRondleiding = true; }")
    win = t.app("Help")
    win.get_by_role("button", name="Take the tour").click()
    expect(ronde(pg)).to_contain_text("Step 1 of 6")
    assert pg.evaluate("() => !!document.activeElement.closest('.os-rondleiding')")


def test_op_een_telefoon_vier_kaarten_onderin(tab):
    t = tab(390, 844, touch=True, rondleiding=True)
    pg = t.binnen()
    tabs = pg.locator(".os-tabs").bounding_box()
    for i in range(1, 5):
        expect(ronde(pg)).to_contain_text(f"Step {i} of 4")
        k = ronde(pg).bounding_box()
        assert k["y"] + k["height"] <= tabs["y"] and k["width"] >= 370, k
        assert pg.locator(".is-rond").count() == 1, ronde(pg).locator("h2").inner_text()
        assert doelen_te_klein(pg, 44) == []
        ronde(pg).get_by_role("button", name="Done" if i == 4 else "Next").click()
    expect(ronde(pg)).to_have_count(0)


# De kaart ligt nooit helemaal over wat de focus heeft (WCAG 2.2, 2.4.11).
ZICHTBAAR = """(e) => { const r = e.getBoundingClientRect(); return [r.top + 3, r.y + r.height / 2, r.bottom - 3].some((y) => {
  const top = document.elementFromPoint(r.x + r.width / 2, y); return !!top && (e === top || e.contains(top)); }); }"""


def test_op_een_telefoon_ligt_de_kaart_niet_over_de_focus(tab):
    t = tab(360, 640, touch=True, rondleiding=True)
    pg = t.binnen()
    expect(ronde(pg)).to_be_visible()
    knoppen = pg.locator(".os-icons .os-icon")
    bedekt = []
    for i in range(knoppen.count()):
        knoppen.nth(i).focus()
        if not knoppen.nth(i).evaluate(ZICHTBAAR):
            bedekt.append(knoppen.nth(i).inner_text())
    assert bedekt == []


def test_op_een_telefoon_wijkt_de_kaart_voor_een_app(tab):
    t = tab(390, 844, touch=True, rondleiding=True)
    pg = t.binnen()
    pg.locator('.os-icons [data-id="files"]').tap()
    expect(pg.locator('.os-win[data-app="files"]')).to_be_visible()
    expect(ronde(pg)).to_be_hidden()
    terug(pg)                       # de terugknop gaat dan in de app en naar Home, niet eerst de kaart
    expect(ronde(pg)).to_be_visible()
    expect(pg.locator(".os-icons")).to_be_visible()


def test_op_een_computer_wijkt_de_kaart_voor_de_focus(tab):
    t = tab(rondleiding=True)
    pg = t.binnen()
    expect(ronde(pg)).to_be_visible()
    k = ronde(pg).bounding_box()
    pg.evaluate("""([x, y]) => { const w = document.querySelector('.os-werk'), r = w.getBoundingClientRect();
      const b = document.createElement('button'); b.id = 'onder'; b.textContent = 'onder';
      b.style.position = 'absolute'; b.style.left = `${x - r.x}px`; b.style.top = `${y - r.y}px`; w.append(b); b.focus(); }""",
                [k["x"] + 40, k["y"] + 40])
    pg.wait_for_timeout(200)
    assert pg.locator("#onder").evaluate(ZICHTBAAR)


# --------------------------------------------------------------------------- #
# De terugknop van de telefoon
# --------------------------------------------------------------------------- #
def terug(pg):
    pg.go_back()
    pg.wait_for_timeout(150)


def test_de_terugknop_gaat_binnen_de_vm_een_niveau_terug_en_dan_de_pagina_uit(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.settings("display")
    expect(win.locator(".os-set-detail h2")).to_have_text("Display")
    terug(pg)                                       # van de pagina naar de lijst van Settings
    expect(win.locator(".os-set-cats")).to_be_visible()
    assert pg.url.endswith("/vm.html")
    terug(pg)                                       # van Settings naar Home; het venster blijft open
    expect(pg.locator(".os-icons")).to_be_visible()
    expect(pg.locator('.os-tabs [data-tab="apps"]')).to_have_attribute("data-aantal", "1")
    pg.go_back()                                    # niets meer te doen: de pagina uit
    pg.wait_for_url("about:blank", timeout=5000 * GEDULD)


def test_de_terugknop_sluit_eerst_een_menu_en_gaat_dan_een_map_terug(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="Documents").first.click()
    expect(win.get_by_role("button", name="More for shortcuts.txt")).to_be_visible()
    win.get_by_role("button", name="More for shortcuts.txt").click()
    expect(pg.get_by_role("menu")).to_be_visible()
    terug(pg)
    expect(pg.get_by_role("menu")).to_have_count(0)
    expect(win.get_by_role("button", name="More for shortcuts.txt")).to_be_visible()
    terug(pg)
    expect(win.get_by_role("button", name="More for readme.txt")).to_be_visible()


def test_de_terugknop_gaat_van_een_artikel_naar_de_lijst(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Help")
    win.get_by_role("button", name="Keyboard", exact=True).click()
    terug(pg)
    expect(win.locator(".os-help-lijst")).to_be_visible()
    terug(pg)
    expect(pg.locator(".os-icons")).to_be_visible()


def test_de_terugknop_gaat_in_mail_van_een_bericht_naar_de_lijst(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Mail")
    lijst, bericht = win.get_by_role("region", name="Messages"), win.get_by_role("region", name="Message", exact=True)
    win.locator(".os-mail-rij", has_text="Relay 7").click()
    expect(lijst).to_be_hidden()
    terug(pg)
    expect(lijst).to_be_visible()
    expect(bericht).to_be_hidden()
    terug(pg)
    expect(pg.locator(".os-icons")).to_be_visible()


def test_de_terugknop_gaat_in_de_browser_een_pagina_terug(tab):
    t = tab(390, 844, touch=True)
    t.avatars()
    pg = t.binnen()
    balk = t.app("Browser").get_by_label("Address or search")
    balk.wait_for()
    eerste = balk.input_value()
    balk.fill("bucky://docs")
    balk.press("Enter")
    expect(balk).to_have_value("bucky://docs")
    terug(pg)
    expect(balk).to_have_value(eerste)


def test_de_terugknop_gaat_van_een_scherm_naar_home(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    pg.locator('.os-tabs [data-tab="profile"]').click()
    expect(pg.locator(".os-pagina")).to_be_visible()
    terug(pg)
    expect(pg.locator(".os-icons")).to_be_visible()
    assert pg.url.endswith("/vm.html")


def test_op_een_computer_doet_de_terugknop_wat_de_browser_altijd_doet(tab):
    t = tab()
    pg = t.binnen()
    t.app("Files")
    pg.go_back()
    pg.wait_for_url("about:blank", timeout=5000 * GEDULD)


# --------------------------------------------------------------------------- #
# Schermlezermodus van de Terminal
# --------------------------------------------------------------------------- #
def test_de_schermlezermodus_leest_de_uitvoer_regel_voor_regel(tab):
    t = tab()
    t.binnen()
    win = t.app("Terminal")
    log = win.locator(".os-term-uit")
    spreek = win.locator(".os-term-spreek")
    knop = win.get_by_role("button", name="Screen reader mode")
    expect(knop).to_have_attribute("aria-pressed", "false")
    t.term("ls ~/Documents")
    expect(spreek).to_have_text("")
    knop.click()
    expect(knop).to_have_attribute("aria-pressed", "true")
    expect(log).to_have_attribute("aria-live", "off")
    t.term("ls ~/Documents")
    expect(spreek.locator("div")).to_have_text(["shortcuts.txt"])
    t.term("cat bestaatniet")
    expect(spreek.locator("div")).to_have_text(["Error: cat: bestaatniet: No such file or directory"])
    knop.click()
    expect(log).to_have_attribute("aria-live", "polite")
    expect(spreek).to_have_text("")


# --------------------------------------------------------------------------- #
# Herstel na de review van 1e: H2 (zinnen die niet klopten) en K1 tot K4
# --------------------------------------------------------------------------- #
def zinnen(pg, artikel):
    return pg.evaluate("""async (id) => { const {ARTIKELEN, alleZinnen} = await import('/vm/help/artikelen.js');
      return alleZinnen(ARTIKELEN.find((a) => a.id === id)).join(' '); }""", artikel)


def test_help_over_sluiten_in_buckycode_klopt(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("BuckyCode")
    win.get_by_role("textbox", name="Text").fill("print('weg')")
    win.get_by_role("button", name="Close", exact=True).click()
    expect(pg.locator('.os-win[data-app="buckycode"]')).to_have_count(0)          # er wordt niets gevraagd
    expect(pg.locator(".os-toasts").get_by_role("button", name="Reopen")).to_be_visible()
    tekst = zinnen(pg, "buckycode")
    assert "asks first" not in tekst and "Reopen" in tekst, tekst


def test_help_over_downloaden_en_verwijderen_noemt_de_goede_categorie(tab):
    t = tab()
    pg = t.bewaar()
    win = t.settings("network")
    expect(win.get_by_role("button", name="Download my VM data")).to_be_visible()
    naam = win.locator(".os-set-detail h2").inner_text()
    assert f"under {naam}" in zinnen(pg, "saving"), zinnen(pg, "saving")


def test_help_over_mail_noemt_de_knop_zoals_hij_heet(tab):
    t = tab()
    pg = t.binnen()
    knop = t.app("Mail").get_by_role("button", name="New message")
    expect(knop).to_be_visible()
    assert knop.inner_text().strip() in zinnen(pg, "mail")


def test_de_rondleiding_belooft_de_computernaam_niet_op_profile(tab):
    t = tab(390, 844, touch=True, rondleiding=True)
    pg = t.binnen()
    for _ in range(3):
        ronde(pg).get_by_role("button", name="Next").click()
    expect(ronde(pg)).to_contain_text("Step 4 of 4")
    tekst = ronde(pg).inner_text()
    assert "Your computer name is in Settings, under Account." in tekst, tekst
    ronde(pg).get_by_role("button", name="Done").click()
    expect(t.settings("account").get_by_role("combobox", name="Computer name, first word")).to_be_visible()


BUITEN_BEELD = """() => [...document.querySelectorAll('.os-bar button, .os-title button')].filter((b) => b.checkVisibility())
  .filter((b) => { const r = b.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; })
  .map((b) => b.getAttribute('aria-label') || b.textContent.trim())"""


@pytest.mark.parametrize("breedte", [600, 700])
def test_op_een_smalle_tablet_met_schaal_125_valt_niets_buiten_beeld(tab, breedte):
    t = tab(breedte, 1000, touch=True)
    pg = t.binnen()
    t.app("Files")
    t.settings("display").get_by_role("combobox", name="Scale").select_option("125")
    t.rust()
    assert pg.locator("#os").get_attribute("data-schil") == "tablet"
    assert pg.evaluate(BUITEN_BEELD) == []
    expect(pg.locator(".os-win:not([hidden])")).to_have_count(1)
    # Terug op 100 staan ze weer naast elkaar.
    t.win("settings").get_by_role("combobox", name="Scale").select_option("100")
    expect(pg.locator(".os-win:not([hidden])")).to_have_count(2)
    assert pg.evaluate(BUITEN_BEELD) == []


def test_op_een_tablet_van_768_met_schaal_125_blijven_er_twee_vensters(tab):
    t = tab(768, 1024, touch=True)
    pg = t.binnen()
    t.app("Files")
    t.settings("display").get_by_role("combobox", name="Scale").select_option("125")
    t.rust()
    expect(pg.locator(".os-win:not([hidden])")).to_have_count(2)
    assert pg.evaluate(BUITEN_BEELD) == []


def test_op_een_telefoon_opent_buckycode_vanaf_home_weer_je_laatste_venster(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    t.app("BuckyCode").get_by_role("textbox", name="Text").fill("half af")
    terug(pg)
    expect(pg.locator(".os-icons")).to_be_visible()
    win = t.app("BuckyCode")
    expect(win.get_by_role("textbox", name="Text")).to_have_value("half af")
    assert pg.locator('.os-win[data-app="buckycode"]').count() == 1


def test_na_maximise_met_het_toetsenbord_staat_de_oude_wenk_er_niet_meer(tab):
    t = tab()
    pg = t.binnen()
    knop = t.app("Files").locator(".os-max")
    knop.focus()
    pg.keyboard.press("Shift+Tab")
    pg.keyboard.press("Tab")
    expect(wenk(pg)).to_have_text("Maximise")
    pg.keyboard.press("Enter")
    expect(knop).to_have_attribute("aria-label", "Restore")
    assert wenk(pg).is_hidden() or wenk(pg).inner_text() == "Restore", wenk(pg).inner_text()


def test_op_een_liggende_telefoon_kost_de_schermlezerknop_de_terminal_geen_regel(tab):
    t = tab(844, 390, touch=True)
    pg = t.binnen()
    assert t.pocket
    win = t.app("Terminal")
    knop, uit = win.get_by_role("button", name="Screen reader mode"), win.locator(".os-term-scherm")
    k, s = knop.bounding_box(), uit.bounding_box()
    kop = win.locator(".os-title").bounding_box()
    assert abs(s["y"] - (kop["y"] + kop["height"])) <= 1, (kop, s)     # de uitvoer begint meteen onder de titel
    assert k["y"] >= s["y"] + s["height"] - 1 and k["height"] >= 44, (k, s)
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
