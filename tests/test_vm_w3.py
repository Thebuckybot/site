"""Stap W-3 van de VM (29-12-2026): vensters schalen en onthouden, zoeken over alles vanuit Start, het meldingencentrum en het klembord.

De rekenkant staat in vm/tests/w3_sim.mjs. Hier gaat het om wat een speler ziet en wat er in zijn browser blijft staan.

DRAAIEN:  python -m pytest tests/test_vm_w3.py
"""
from __future__ import annotations

import copy
import json
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vm_hulp import BINNEN, GEDULD, browser, doelen_te_klein, geen_overloop, tab  # noqa: E402,F401

APPARAAT = "bucky.vm.device.v1"


def vak(loc):
    return {k: round(v) for k, v in loc.bounding_box().items()}


def apparaat(pg):
    ruw = pg.evaluate("(k) => localStorage.getItem(k)", APPARAAT)
    return json.loads(ruw)["s"] if ruw else {}


def kwart(werk, links, boven):
    b, h = werk["width"], werk["height"]
    return {"x": werk["x"] + (0 if links else b // 2), "y": werk["y"] + (0 if boven else h // 2),
            "width": b // 2 if links else b - b // 2, "height": h // 2 if boven else h - h // 2}


def pak_titel(pg, win, dx=200):
    k = win.locator(".os-title").bounding_box()
    pg.mouse.move(k["x"] + dx, k["y"] + 14)
    pg.mouse.down()


def sleep(t, win, dx, dy):
    pg = t.pg
    k = win.locator(".os-title").bounding_box()
    x, y = k["x"] + 200, k["y"] + 14
    pg.mouse.move(x, y)
    pg.mouse.down()
    pg.mouse.move(x + dx, y + dy, steps=4)
    pg.mouse.up()
    t.rust()


def sluit(t, win):
    win.get_by_role("button", name="Close").first.click()
    t.rust()


# --------------------------------------------------------------------------- #
# Vensters
# --------------------------------------------------------------------------- #
def test_het_venstermenu_klikt_vast_in_een_kwart_ook_met_het_toetsenbord(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    werk = vak(pg.locator(".os-werk"))
    los = vak(win)
    win.get_by_role("button", name="Files window menu").focus()
    pg.keyboard.press("Enter")
    menu = pg.get_by_role("menu")
    assert menu.get_by_role("menuitem").all_inner_texts() == [
        "Move", "Resize", "Snap left", "Snap right", "Snap top left", "Snap top right", "Snap bottom left", "Snap bottom right", "Maximise", "Minimise", "Close"]
    menu.get_by_role("menuitem", name="Snap bottom right").focus()
    pg.keyboard.press("Enter")
    t.rust()
    assert vak(win) == kwart(werk, False, False)
    # Vastgeklikt valt er niets te verplaatsen of te schalen met de pijlen.
    win.get_by_role("button", name="Files window menu").click()
    assert menu.get_by_role("menuitem", name="Move").get_attribute("aria-disabled") == "true"
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="Restore").click()
    t.rust()
    assert vak(win) == los


def test_slepen_naar_een_hoek_klikt_vast_in_een_kwart_en_naar_de_bovenrand_wordt_groot(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    werk = vak(pg.locator(".os-werk"))
    for doel, kant, links, boven in (((2, 20), "linksboven", True, True), ((werk["width"] - 3, werk["height"] - 20), "rechtsonder", False, False)):
        pak_titel(pg, win)
        pg.mouse.move(400, 300, steps=4)
        pg.mouse.move(*doel, steps=4)
        assert pg.locator(".os-snap").get_attribute("data-kant") == kant
        pg.mouse.up()
        t.rust()
        assert vak(win) == kwart(werk, links, boven)
    pak_titel(pg, win, 100)
    pg.mouse.move(700, 300, steps=4)
    pg.mouse.move(700, 2, steps=4)
    assert pg.locator(".os-snap").get_attribute("data-kant") == "vol"
    pg.mouse.up()
    t.rust()
    assert vak(win) == werk


def test_een_venster_komt_terug_waar_het_stond_en_als_gast_alleen_in_deze_tab(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Terminal")
    sleep(t, win, 90, 40)
    hoek = win.locator("[data-rand=se]").bounding_box()
    hx, hy = hoek["x"] + hoek["width"] / 2, hoek["y"] + hoek["height"] / 2
    pg.mouse.move(hx, hy)
    pg.mouse.down()
    pg.mouse.move(hx - 60, hy - 40, steps=4)
    pg.mouse.up()
    t.rust()
    stond = vak(win)
    sluit(t, win)
    assert vak(t.app("Terminal")) == stond
    assert pg.evaluate("() => localStorage.length") == 0


def test_een_bewaarder_krijgt_zijn_vensters_na_herladen_terug(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    win = t.app("Files")
    sleep(t, win, -60, 30)
    stond = vak(win)
    term = t.app("Terminal")
    term.get_by_role("button", name="Terminal window menu").click()
    pg.get_by_role("menuitem", name="Snap right").click()
    t.rust()
    werk = vak(pg.locator(".os-werk"))
    assert apparaat(pg)["windows.places"]["terminal"]["snap"] == "rechts"
    assert apparaat(pg)["windows.places"]["files"] == {"x": stond["x"], "y": stond["y"] - werk["y"], "b": stond["width"], "h": stond["height"], "vol": False, "snap": None}
    t.binnen()                                                  # herladen
    assert vak(t.app("Files")) == stond
    assert vak(t.app("Terminal")) == {"x": werk["width"] // 2, "y": werk["y"], "width": werk["width"] - werk["width"] // 2, "height": werk["height"]}


def test_rommel_in_de_onthouden_vensters_doet_niets(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    rommel = json.dumps({"v": 1, "s": {"windows.places": {"files": {"x": -999999, "y": 1e9, "b": 5, "h": "tall"}, "terminal": "links"}, "notifications.muted": {"a": 1}}})
    t.ctx.add_init_script(f"if (location.pathname === '/vm.html') Object.getPrototypeOf(localStorage).setItem.call(localStorage, '{APPARAAT}', {json.dumps(rommel)})")
    pg = t.bewaar()
    for naam in ("Files", "Terminal"):
        r = vak(t.app(naam))
        assert r["x"] >= 0 and r["y"] >= 0 and 320 <= r["width"] <= 1440 and 220 <= r["height"] <= 900, (naam, r)


def test_een_tweede_venster_komt_niet_op_het_eerste(tab):
    t = tab()
    pg = t.binnen()
    een = t.app("BuckyCode")
    een.locator(".os-winmenu").click()
    pg.get_by_role("menuitem", name="Snap left").click()
    t.rust()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.locator(".os-start").get_by_role("button", name="BuckyCode").first.click()
    t.rust()
    twee = pg.locator('.os-win[data-app="buckycode"]').nth(1)
    assert vak(twee) != vak(pg.locator('.os-win[data-app="buckycode"]').nth(0))


# --------------------------------------------------------------------------- #
# Zoeken over alles
# --------------------------------------------------------------------------- #
def zoek(t, tekst):
    pg = t.pg
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    veld = pg.get_by_role("combobox", name="Search apps and files")
    veld.fill(tekst)
    return veld


def test_zoeken_vindt_tekst_in_je_bestanden_instellingen_en_de_codeverwijzing(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("echo 'the zebrafinch sings' > ~/Documents/notes.txt")
    api = lambda: [p for p in t.stand.paden() if "/api/" in p]
    voor = api()
    verwijzing = lambda: pg.evaluate("() => performance.getEntriesByType('resource').some(e => e.name.includes('/core/runtime/docs.js'))")
    # Start openen haalt de codeverwijzing nog niet op; dat gebeurt bij de eerste letter.
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    t.rust()
    assert not verwijzing()
    pg.keyboard.press("Escape")
    veld = zoek(t, "zebrafinch")
    pg.wait_for_function("() => performance.getEntriesByType('resource').some(e => e.name.includes('/core/runtime/docs.js'))")
    opties = pg.get_by_role("option")
    assert opties.count() == 1
    assert "notes.txt" in opties.inner_text() and "zebrafinch sings" in opties.inner_text()
    assert pg.get_by_role("group", name="Text in your files").count() == 1
    for vraag in ("brightness", "coding reference", "zebrafinch"):
        veld.fill(vraag)
    # Zoeken vraagt niets aan de server, en de zoektekst blijft nergens.
    assert api() == voor
    assert "zebrafinch" not in pg.evaluate("() => JSON.stringify(localStorage) + location.href")
    veld.press("Enter")
    pg.locator(".os-start").wait_for(state="detached")
    pg.locator(".os-win", has=pg.get_by_text("notes.txt")).first.wait_for()

    zoek(t, "brightness")
    pg.get_by_role("group", name="Settings").get_by_role("option", name=re.compile("^Brightness")).click()
    win = t.win("settings")
    win.get_by_role("heading", name="Display").wait_for()
    assert win.get_by_text("Brightness", exact=True).first.is_visible()

    zoek(t, "coding reference")
    pg.get_by_role("group", name="Coding reference").get_by_role("option", name=re.compile("Coding reference")).click()
    t.win("browser").locator(".os-net-adres input").wait_for()
    assert t.win("browser").locator(".os-net-adres input").input_value() == "bucky://docs"


def test_zoeken_is_een_keuzelijst_onder_het_veld(tab):
    t = tab()
    pg = t.binnen()
    veld = zoek(t, "o")
    assert veld.get_attribute("aria-expanded") == "true"
    # De codeverwijzing komt na de eerste letter; tel pas als zij erbij staat.
    pg.get_by_role("group", name="Coding reference").wait_for()
    opties = pg.get_by_role("option")
    n = opties.count()
    assert n >= 3
    gekozen = lambda: [opties.nth(i).get_attribute("aria-selected") for i in range(n)].index("true")
    assert gekozen() == 0
    veld.press("ArrowDown")
    assert gekozen() == 1 and veld.get_attribute("aria-activedescendant") == opties.nth(1).get_attribute("id")
    veld.press("ArrowUp")
    veld.press("ArrowUp")
    assert gekozen() == n - 1, "rond"
    assert veld.evaluate("(e) => e === document.activeElement"), "de focus blijft in het veld"
    veld.fill("qqqqqq")
    assert veld.get_attribute("aria-expanded") == "false" and "Nothing by that name." in pg.locator(".os-start").inner_text()
    pg.keyboard.press("Escape")
    assert pg.locator(".os-start").count() == 0


def test_de_codeverwijzing_die_later_komt_verzet_je_keus_niet(tab):
    t = tab()
    pg = t.binnen()
    wacht = []
    pg.route("**/core/runtime/docs.js", lambda route: wacht.append(route))
    veld = zoek(t, "o")
    veld.press("ArrowDown")
    pg.wait_for_timeout(300)
    assert wacht and pg.get_by_role("group", name="Coding reference").count() == 0
    wacht.pop().continue_()
    pg.get_by_role("group", name="Coding reference").wait_for()
    tweede = pg.get_by_role("option").nth(1)
    assert tweede.get_attribute("aria-selected") == "true"
    assert veld.get_attribute("aria-activedescendant") == tweede.get_attribute("id")


# --------------------------------------------------------------------------- #
# Meldingencentrum
# --------------------------------------------------------------------------- #
def kopie_knop(t):
    """Een knop van een app die elke klik iets meldt."""
    return t.app("BuckyCode").get_by_role("button", name="Copy")


def centrum(t):
    t.pg.locator(".os-klokknop").click()
    return t.pg.locator(".os-p-meld")


def dicht(t):
    t.pg.keyboard.press("Escape")


def test_de_teller_telt_ongelezen_en_het_centrum_wist(tab):
    t = tab()
    pg = t.binnen()
    knop = kopie_knop(t)
    for _ in range(3):
        knop.click()
    klok = pg.locator(".os-klokknop")
    assert klok.get_attribute("data-aantal") == "3" and "3 unread" in klok.get_attribute("aria-label")
    paneel = centrum(t)
    rijen = paneel.locator("li")
    assert rijen.count() == 3 and "BuckyCode" in rijen.first.inner_text()
    assert klok.get_attribute("data-aantal") == "" and "unread" not in klok.get_attribute("aria-label")
    rijen.first.get_by_role("button", name=re.compile("^Dismiss")).click()
    assert rijen.count() == 2
    paneel.get_by_role("button", name="Clear all").click()
    assert rijen.count() == 0 and "Nothing to report." in paneel.inner_text()


def test_niet_storen_houdt_banners_tegen_behalve_met_een_knop(tab):
    t = tab()
    pg = t.binnen()
    paneel = centrum(t)
    schakel = paneel.get_by_role("switch", name="Do not disturb")
    assert schakel.get_attribute("aria-checked") == "false"
    schakel.click()
    assert schakel.get_attribute("aria-checked") == "true"
    assert "do not disturb on" in pg.locator(".os-klokknop").get_attribute("aria-label")
    dicht(t)
    kopie_knop(t).click()
    assert pg.locator(".os-toast").count() == 0 and pg.locator(".os-klokknop").get_attribute("data-aantal") == "1"
    win = t.app("Files")
    win.get_by_role("button", name="More for readme.txt").click()
    pg.get_by_role("menuitem", name="Move to Trash").click()
    pg.locator(".os-toast").get_by_role("button", name="Undo").wait_for()


def test_een_bron_uitzetten_geldt_voor_die_app_en_blijft_alleen_bij_wie_bewaart(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    kopie_knop(t).click()
    pg.locator(".os-toast").get_by_role("button", name="Dismiss").click()
    paneel = centrum(t)
    paneel.get_by_text("Sources").click()
    paneel.get_by_role("switch", name="Banners from BuckyCode").click()
    assert paneel.get_by_role("switch", name="Banners from BuckyCode").get_attribute("aria-checked") == "false"
    assert apparaat(pg)["notifications.muted"] == ["buckycode"]
    dicht(t)
    kopie_knop(t).click()
    assert pg.locator(".os-toast").count() == 0 and pg.locator(".os-klokknop").get_attribute("data-aantal") == ""
    assert centrum(t).locator("li").count() == 2, "in het centrum staat hij wel"
    dicht(t)
    t.binnen()                                                  # herladen
    kopie_knop(t).click()
    assert pg.locator(".os-toast").count() == 0
    # Terug naar de standaard zet hem weer aan.
    win = t.settings("network")
    win.get_by_role("button", name="Reset desktop settings").click()
    t.rust()
    assert "notifications.muted" not in apparaat(pg) and "windows.places" not in apparaat(pg)


def test_het_centrum_bewaart_er_vijftig_en_nooit_een_oude_knop(tab):
    t = tab()
    pg = t.binnen()
    code = t.app("BuckyCode")
    code.get_by_label("Text").fill("not saved anywhere")
    pg.locator(".os-bar").get_by_role("button", name="Account").click()
    pg.get_by_role("button", name="Sign out").click()
    pg.locator(".os-toast").get_by_role("button", name="Sign out anyway").wait_for()
    paneel = centrum(t)
    assert "not saved" in paneel.inner_text() and paneel.get_by_role("button", name="Sign out anyway").count() == 0
    dicht(t)
    knop = kopie_knop(t)
    for _ in range(52):
        knop.click()
    assert centrum(t).locator("li").count() == 50


def test_op_slot_komt_er_geen_melding_van_een_app_in_beeld(tab):
    """Een melding noemt bestandsnamen. Voor stap W-3 kwam wat na het slot binnenkwam gewoon op het lockscherm."""
    t = tab()
    pg = t.bewaar()
    t.stand.traag["/api/vm/files"] = 1.2
    t.stand.vast["/api/vm/files"] = (500, "{}")
    t.app("Terminal")
    t.term("echo secret > ~/Documents/plan.txt")
    pg.locator(".os-bar").get_by_role("button", name="Account").click()
    pg.get_by_role("button", name="Lock").click()
    pg.wait_for_selector("#os[data-stand=lock]")
    pg.wait_for_timeout(2500)
    assert pg.locator(".os-toast").count() == 0
    pg.get_by_role("button", name="Unlock").click()
    pg.locator(".os-toast", has_text="not saved yet").wait_for()


# --------------------------------------------------------------------------- #
# Klembord
# --------------------------------------------------------------------------- #
def klem(t):
    t.pg.locator(".os-bar").get_by_role("button", name="Clipboard").click()
    return t.pg.locator(".os-p-klem")


def kopieer_pad(t, naam):
    win = t.app("Files")
    win.get_by_role("button", name=f"More for {naam}").click()
    t.pg.get_by_role("menuitem", name="Copy path").click()


def test_wat_je_met_een_vm_knop_kopieert_staat_op_het_klembord_en_gaat_in_een_veld(tab):
    t = tab(permissions=["clipboard-read", "clipboard-write"])
    pg = t.binnen()
    kopieer_pad(t, "readme.txt")
    code = t.app("BuckyCode")
    code.get_by_label("Text").fill("alpha beta")
    code.get_by_label("Text").evaluate("(e) => e.setSelectionRange(0, 5)")
    code.get_by_role("button", name="Copy").click()
    paneel = klem(t)
    rijen = paneel.locator("li")
    assert rijen.count() == 2 and "alpha" in rijen.nth(0).inner_text() and "readme.txt" in rijen.nth(1).inner_text()
    pad = rijen.nth(1).locator(".os-klem-tekst").inner_text()
    pg.keyboard.press("Escape")
    term = t.app("Terminal")
    veld = term.locator(".os-term-rij input")
    veld.fill("cat ")
    klem(t).locator("li").nth(1).get_by_role("button", name="Insert").click()
    assert veld.input_value() == f"cat {pad}" and veld.evaluate("(e) => e === document.activeElement")
    assert pg.locator(".os-p-klem").count() == 0
    klem(t).locator("li").nth(0).get_by_role("button", name="Copy").click()
    pg.wait_for_function("() => navigator.clipboard.readText().then((t) => t === 'alpha')")
    paneel = pg.locator(".os-p-klem")
    paneel.get_by_role("button", name="Clear").click()
    assert paneel.locator("li").count() == 0 and "Nothing copied yet." in paneel.inner_text()


def test_insert_zonder_veld_zegt_het_en_een_knipsel_verdwijnt_na_plakken(tab):
    t = tab()
    pg = t.binnen()
    kopieer_pad(t, "readme.txt")
    pg.locator(".os-toast").first.wait_for()
    paneel = klem(t)
    paneel.get_by_role("button", name="Insert").click()
    pg.locator(".os-toast", has_text="Click in a text field first").wait_for()
    pg.keyboard.press("Escape")
    win = t.app("Files")
    win.get_by_role("button", name="More for readme.txt").click()
    pg.get_by_role("menuitem", name="Cut").click()
    assert "Cut: readme.txt" in klem(t).inner_text()
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="More for Documents").click()
    pg.get_by_role("menuitem", name="Paste into").click()
    assert "Cut: readme.txt" not in klem(t).inner_text()


# --------------------------------------------------------------------------- #
# Twee tabs: wat de ene tab kiest of wist, zet de andere niet terug (review W-3, H1)
# --------------------------------------------------------------------------- #
def tweede_tab(t):
    """Nog een tab in dezelfde browser: dezelfde opslag en dezelfde server."""
    ander = copy.copy(t)
    ander.pg = t.ctx.new_page()
    ander.pg.set_default_timeout(8000 * GEDULD)
    ander.pg.on("console", lambda m: t.fouten.append(m.text) if m.type == "error" else None)
    ander.pg.on("pageerror", lambda e: t.fouten.append(f"pageerror: {e}"))
    return ander


def twee_tabs_die_bewaren(t):
    t.mag_opslaan = {APPARAAT}
    t.bewaar()
    ander = tweede_tab(t)
    ander.binnen()
    return ander


def grote_tekst(t):
    t.settings("personalisation").get_by_role("radio", name="Large").check()
    t.pg.wait_for_function("(k) => (localStorage.getItem(k) || '').includes('text_size')", arg=APPARAAT)
    return apparaat(t.pg)


def wis_alles(t):
    win = t.settings("network")
    win.get_by_role("button", name="Delete my VM data").click()
    win.get_by_role("button", name="Delete it all").click()
    t.pg.locator(".os-toast", has_text="Your VM data is deleted").wait_for()
    assert apparaat(t.pg) == {}


def test_een_venster_in_een_tweede_tab_wist_geen_bewaarde_instelling(tab):
    t = tab()
    ander = twee_tabs_die_bewaren(t)
    voor = grote_tekst(t)
    sleep(ander, ander.app("Files"), 50, 30)
    na = apparaat(t.pg)
    assert na["windows.places"]["files"], na
    assert {k: v for k, v in na.items() if k in voor} == voor


def test_na_delete_my_vm_data_zet_een_andere_tab_niets_terug(tab):
    t = tab()
    ander = twee_tabs_die_bewaren(t)
    sleep(ander, ander.app("Files"), 40, 30)
    wis_alles(t)
    ander.pg.wait_for_timeout(1000)
    sleep(ander, ander.win("files"), 20, 20)
    ander.pg.wait_for_timeout(300)
    assert apparaat(t.pg) == {}
    ander.pg.close()
    t.pg.wait_for_timeout(300)
    assert apparaat(t.pg) == {}


def test_na_delete_zet_een_andere_tab_niets_terug_ook_als_er_niets_in_de_browser_stond(tab):
    """Een browser waar niets staat, heeft bij het wissen niets te vertellen. De andere tab moet het toch horen."""
    t = tab()
    ander = twee_tabs_die_bewaren(t)
    ander.app("Files")
    assert apparaat(t.pg) == {}
    wis_alles(t)
    ander.pg.locator(".os-toast", has_text="deleted on another device").wait_for()
    sleep(ander, ander.win("files"), 20, 20)
    ander.pg.wait_for_timeout(300)
    assert t.pg.evaluate("() => localStorage.length") == 0


def test_terug_naar_de_standaard_in_de_ene_tab_is_geen_wissing_in_de_andere(tab):
    """Ook dan is de browser daarna leeg. De andere tab neemt dat over en blijft gewoon bewaren."""
    t = tab()
    ander = twee_tabs_die_bewaren(t)
    grote_tekst(t)
    t.settings("personalisation").get_by_role("radio", name="Medium").check()
    t.pg.wait_for_function("(k) => !(localStorage.getItem(k) || '').includes('text_size')", arg=APPARAAT)
    sleep(ander, ander.app("Files"), 30, 20)
    assert ander.pg.locator(".os-toast", has_text="deleted on another device").count() == 0
    na = apparaat(t.pg)
    assert "files" in na["windows.places"] and "personalisation.text_size" not in na, na


def test_na_delete_zet_een_andere_tab_niets_terug_ook_als_de_server_niet_antwoordt(tab):
    t = tab()
    ander = twee_tabs_die_bewaren(t)
    sleep(ander, ander.app("Files"), 40, 30)
    ander.pg.route("**/api/vm/storage*", lambda route: route.abort())
    wis_alles(t)
    ander.pg.wait_for_timeout(1000)
    sleep(ander, ander.win("files"), 20, 20)
    ander.pg.wait_for_timeout(300)
    assert apparaat(t.pg) == {}


def test_een_bron_die_je_in_de_ene_tab_uitzet_blijft_uit_als_je_in_de_andere_kiest(tab):
    t = tab()
    ander = twee_tabs_die_bewaren(t)
    kopie_knop(t).click()
    paneel = centrum(t)
    paneel.get_by_text("Sources").click()
    paneel.get_by_role("switch", name="Banners from BuckyCode").click()
    dicht(t)
    kopieer_pad(ander, "readme.txt")
    ander.pg.locator(".os-toast").first.wait_for()
    paneel = centrum(ander)
    paneel.get_by_text("Sources").click()
    paneel.get_by_role("switch", name="Banners from Files").click()
    assert sorted(apparaat(t.pg)["notifications.muted"]) == ["buckycode", "files"]


def test_alsnog_bewaren_in_een_gasttab_wist_geen_instelling_van_de_andere(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    gast = tweede_tab(t)
    gast.binnen()
    t.bewaar()
    voor = grote_tekst(t)
    win = gast.settings("account")
    vink = win.get_by_label("I am 16 or older")
    if vink.count():
        vink.check()
    win.get_by_role("button", name="Save my workstation").click()
    gast.pg.locator(".os-toast", has_text="Saving is on").wait_for()
    assert {k: v for k, v in apparaat(t.pg).items() if k in voor} == voor


# --------------------------------------------------------------------------- #
# Klein uit de review W-3: K1 tot K4
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("maat", ["telefoon", "computer"])
def test_wat_binnenkomt_terwijl_het_centrum_openstaat_achter_het_slot_is_ongelezen(tab, maat):
    t = tab(390, 844, touch=True) if maat == "telefoon" else tab()
    pg = t.bewaar()
    t.stand.vast["/api/vm/files"] = (500, "{}")
    t.stand.traag["/api/vm/files"] = 1.5
    t.app("Terminal")
    t.term("echo x > ~/Documents/plan.txt")
    if maat == "telefoon":
        pg.locator('.os-tabs [data-tab="home"]').click()
        pg.locator(".os-huisknoppen").get_by_role("button", name=re.compile("^Notifications")).click()
    else:
        pg.locator(".os-klokknop").click()
    # Na zoveel minuten niets doen gaat het slot er vanzelf op, met het centrum nog open. pageshow doet hetzelfde.
    pg.evaluate("() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")
    pg.wait_for_selector("#os[data-stand=lock]")
    pg.wait_for_function("() => document.querySelector('.os-klokknop').dataset.aantal === '1'")


@pytest.mark.parametrize("breedte, schaal", [(600, 1), (768, 1.25)])
def test_de_onderbalk_past_op_een_smalle_tablet(tab, breedte, schaal):
    t = tab(breedte, 1024, touch=True)
    pg = t.binnen()
    t.app("Files")
    pg.evaluate("(s) => document.querySelector('#os').style.setProperty('--schaal', s)", schaal)
    # De drukste stand van de klok: Do not disturb aan, en iets ongelezen.
    paneel = centrum(t)
    paneel.get_by_role("switch", name="Do not disturb").click()
    dicht(t)
    kopie_knop(t).click()
    assert pg.locator(".os-klokknop").get_attribute("data-aantal") == "1"
    t.rust()
    # De teller staat boven of naast de tijd, nooit eroverheen.
    assert pg.evaluate("""(s) => { const k = document.querySelector('.os-klokknop'), r = k.getBoundingClientRect();
      const t = k.querySelector('.os-clock').getBoundingClientRect(), b = getComputedStyle(k, '::before');
      const onder = r.top + (parseFloat(b.top) + parseFloat(b.height)) * s, links = r.right - (parseFloat(b.right) + parseFloat(b.width)) * s;
      return t.top >= onder - 1 || t.right <= links + 1; }""", schaal)
    maten = pg.evaluate("""() => [...document.querySelectorAll('.os-bar button, .os-bar button *')].filter(e => e.checkVisibility())
      .map(e => [e.getAttribute('aria-label') || e.className.baseVal || e.className, e.getBoundingClientRect().right])""")
    buiten = [(n, round(r - breedte)) for n, r in maten if r > breedte + .5]
    assert buiten == []
    assert pg.locator(".os-bar button[data-id=files]").bounding_box()["width"] >= 44


@pytest.mark.parametrize("hoe", ["kruisje", "clear"])
def test_na_wissen_op_het_klembord_valt_er_niets_meer_te_plakken(tab, hoe):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="More for readme.txt").click()
    pg.get_by_role("menuitem", name="Cut").click()
    paneel = klem(t)
    if hoe == "kruisje":
        paneel.get_by_role("button", name=re.compile("^Remove")).click()
    else:
        paneel.get_by_role("button", name="Clear").click()
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="More for Documents").click()
    assert pg.get_by_role("menuitem", name="Paste into").count() == 0
    pg.keyboard.press("Escape")


def test_het_klembord_noemt_de_naam_die_een_bestand_nu_heeft(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="More for readme.txt").click()
    pg.get_by_role("menuitem", name="Copy", exact=True).click()
    t.app("Terminal")
    t.term("mv ~/readme.txt ~/uitleg.txt")
    tekst = klem(t).inner_text()
    assert "Copied: uitleg.txt" in tekst and "readme.txt" not in tekst


# --------------------------------------------------------------------------- #
# Telefoon en tablet
# --------------------------------------------------------------------------- #
def test_op_een_telefoon_is_elk_onderdeel_een_scherm_vanaf_home(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    knoppen = pg.locator(".os-huisknoppen")
    for naam in ("Search", "Notifications", "Clipboard"):
        assert knoppen.get_by_role("button", name=re.compile(naam)).is_visible()
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)

    knoppen.get_by_role("button", name="Search").click()
    veld = pg.get_by_role("combobox", name="Search apps and files")
    assert veld.evaluate("(e) => e === document.activeElement")
    veld.fill("brightness")
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    pg.get_by_role("option", name=re.compile("^Brightness")).click()
    t.win("settings").get_by_role("heading", name="Display").wait_for()

    pg.locator('.os-tabs [data-tab="home"]').click()
    knoppen.get_by_role("button", name=re.compile("^Notifications")).click()
    pg.get_by_role("heading", name="Notifications").wait_for()
    assert pg.get_by_role("switch", name="Do not disturb").is_visible()
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    pg.keyboard.press("Escape")
    assert knoppen.is_visible()
    assert pg.evaluate("() => document.activeElement.dataset.scherm") == "meldingen"


def test_op_een_telefoon_gaat_insert_terug_naar_de_app(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    code = t.app("BuckyCode")
    veld = code.get_by_label("Text")
    veld.fill("one two")
    veld.evaluate("(e) => { e.focus(); e.setSelectionRange(0, 3); }")
    code.get_by_role("button", name="Copy").click()
    # Zoals een speler: eerst weer in het veld, dan pas staat de cursor ergens anders.
    veld.evaluate("(e) => { e.focus(); e.setSelectionRange(7, 7); }")
    # Een melding staat op een telefoon bovenaan, over de terugknop.
    pg.locator(".os-toast").get_by_role("button", name="Dismiss").click()
    pg.locator(".os-title .os-back:visible").click()
    pg.locator(".os-huisknoppen").get_by_role("button", name="Clipboard").click()
    pg.get_by_role("button", name="Insert").click()
    t.rust()
    assert veld.is_visible() and veld.input_value() == "one twoone"


def test_de_teller_dekt_de_tijd_niet_en_niets_wordt_afgekapt(tab):
    # Computer: de teller staat naast de tijd, niet eroverheen.
    t = tab()
    pg = t.binnen()
    kopie_knop(t).click()
    t.rust()
    knop = pg.locator(".os-klokknop")
    assert knop.get_attribute("data-aantal") == "1"
    tijd = knop.locator(".os-clock").bounding_box()
    vak = knop.bounding_box()
    # De teller is 16 px breed en staat 3 px van de rechterrand.
    assert tijd["x"] + tijd["width"] <= vak["x"] + vak["width"] - 19

    # In het klembord staat het kruisje van een knipsel op de regel van de uitleg.
    files = t.app("Files")
    files.get_by_role("button", name="More for readme.txt").click()
    pg.get_by_role("menuitem", name="Cut").click()
    pg.locator(".os-bar").get_by_role("button", name="Clipboard").click()
    klem = pg.locator(".os-p-klem")
    uitleg = klem.get_by_text("Ready: use Paste in Files.").bounding_box()
    kruis = klem.get_by_role("button", name="Remove Cut: readme.txt").bounding_box()
    assert abs((uitleg["y"] + uitleg["height"] / 2) - (kruis["y"] + kruis["height"] / 2)) < 10

    # Telefoon: de drie knoppen op Home tonen hun hele naam.
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    namen = pg.locator(".os-huisknoppen span")
    assert namen.all_inner_texts() == ["Search", "Notifications", "Clipboard"]
    assert namen.evaluate_all("e => e.every(x => x.scrollWidth <= x.clientWidth)")


def test_op_een_tablet_past_de_balk(tab):
    t = tab(820, 1180)
    pg = t.binnen()
    for naam in ("Files", "Terminal"):
        t.app(naam)
    geen_overloop(pg)
    balk = pg.locator(".os-bar").bounding_box()
    for knop in pg.locator(".os-bar button:visible").all():
        r = knop.bounding_box()
        assert r["x"] >= 0 and r["x"] + r["width"] <= balk["width"] + 0.5, knop.get_attribute("aria-label")
    paneel = centrum(t)
    assert paneel.is_visible() and doelen_te_klein(pg, 24) == []
    dicht(t)
    assert klem(t).is_visible()
    geen_overloop(pg)
