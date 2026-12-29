"""Hernoemen, verplaatsen, kopieren en weggooien in Files en Terminal, met de prullenbak (stappen V-2 en T-1, 24-12-2026).

Wat de dienst erachter belooft (niets kwijt, niets vervangen, alles of niets) wordt nagespeeld in vm/tests/handelingen_sim.mjs. Hier gaat het om
wat iemand ziet en doet, met muis, toetsen en vinger, en of het er na het herladen nog zo staat.

DRAAIEN:  python -m pytest tests/test_vm_prullenbak.py
"""
from __future__ import annotations

import pathlib
import re
import subprocess
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contrast_meting as cm  # noqa: E402
from test_vm_bestanden import antwoord as uit  # noqa: E402
from test_vm_files import ACTIEF, menu, namen, plek, script, wacht  # noqa: E402
from vm_hulp import GEDULD, SITE, browser, doelen_te_klein, geen_overloop, tab  # noqa: E402,F401

APPARAAT = "bucky.vm.device.v1"


def rij(win, naam):
    return win.locator(".os-files-rij", has=win.page.get_by_role("button", name=naam, exact=True))


def knop(win, naam):
    """Een knop in de balk met gereedschap."""
    return win.get_by_role("group", name="Folder tools").get_by_role("button", name=naam, exact=True)


def gekozen(win):
    return [n.strip() for n in win.locator(".is-gekozen .os-files-naam").all_inner_texts()]


def toast(pg, tekst, klik=None):
    """Wacht op een melding. Met `klik` druk je op de knop erin, en anders gaat hij dicht."""
    t = pg.locator(".os-toast", has_text=tekst)
    t.wait_for(timeout=4000)
    t.get_by_role("button", name=klik or "Dismiss").click()


def bak(t):
    """Wat er in de prullenbak van dit apparaat staat, zoals Files het laat zien: naam en waar het stond."""
    win = t.app("Files")
    plek(win, "Trash")
    return [[c.strip() for c in r.locator("th .os-files-naam, td:nth-of-type(2)").all_inner_texts()] for r in win.locator("tbody .os-files-rij").all()]


# --------------------------------------------------------------------------- #
# Rekenen
# --------------------------------------------------------------------------- #
def test_de_dienst_erachter_klopt():
    r = subprocess.run(["node", "vm/tests/handelingen_sim.mjs"], cwd=SITE, capture_output=True, text=True, encoding="utf-8", timeout=120 * GEDULD)
    assert r.returncode == 0 and r.stdout.rstrip().endswith("goed"), r.stdout + r.stderr


# --------------------------------------------------------------------------- #
# Weggooien en terugzetten in Files
# --------------------------------------------------------------------------- #
def test_weggooien_ligt_in_de_prullenbak_en_komt_terug(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="mission.txt", exact=True).click()
    pg.keyboard.press("Delete")
    assert namen(win) == ["Desktop", "Documents", "readme.txt"]
    assert pg.evaluate(ACTIEF) == "readme.txt", "de focus gaat naar wie erna komt"
    toast(pg, "Moved mission.txt to the Trash.")
    rij(win, "Documents").click()
    knop(win, "Move to Trash").click()
    assert bak(t) == [["Documents", "Home"], ["mission.txt", "Home"]], "het laatst weggegooide bovenaan"
    assert [k.strip() for k in win.get_by_role("columnheader").all_inner_texts()][:4] == ["Name", "Deleted", "Was in", "Size"]
    assert win.locator(".os-kruimels").inner_text().strip() == "Trash" and win.locator(".os-files-voet").inner_text().startswith("2 items.")
    for uit in ("Cut", "Paste", "New"):
        assert not knop(win, uit).is_visible() or knop(win, uit).is_disabled(), uit
    # Je kijkt erin, maar er opent niets.
    rij(win, "mission.txt").dblclick()
    groot = win.locator(".os-files.is-kijk")
    groot.wait_for()
    assert "Objective: keep the arcade node warm." in win.inner_text() and pg.locator('.os-win[data-app="buckycode"]').count() == 0
    pg.keyboard.press("Escape")
    assert menu(win, "mission.txt") == ["Restore", "Preview", "Delete permanently", "Properties"]
    pg.get_by_role("menuitem", name="Restore").click()
    toast(pg, "mission.txt is back in Home.")
    # Intussen kwam er iets met dezelfde naam: niets wordt vervangen.
    t.app("Terminal")
    t.term("mkdir ~/Documents", "touch ~/Documents/other.txt")
    win = t.app("Files")
    rij(win, "Documents").click()
    knop(win, "Restore").click()
    toast(pg, "Documents is back in Home as Documents (2), because that name was taken.")
    assert win.get_by_text("Trash is empty.").is_visible() and win.get_by_text("What you delete stays here until you close this tab.").is_visible()
    plek(win, "Home")
    assert namen(win) == ["Desktop", "Documents", "Documents (2)", "mission.txt", "readme.txt"]


def test_voorgoed_verwijderen_vraagt_het_eerst(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/a.txt ~/b.txt ~/c.txt", "rm ~/a.txt ~/b.txt ~/c.txt")
    win = t.app("Files")
    plek(win, "Trash")
    rij(win, "a.txt").click()
    pg.keyboard.press("Delete")
    vraag = pg.get_by_role("alertdialog", name="Delete permanently?")
    assert "a.txt is gone for good after this. There is no way back." in vraag.inner_text()
    assert pg.evaluate(ACTIEF) == "Keep", "Enter wist niets"
    pg.keyboard.press("Enter")
    assert vraag.count() == 0 and len(namen(win)) == 3
    pg.keyboard.press("Delete")
    pg.keyboard.press("Escape")
    assert len(namen(win)) == 3
    knop(win, "Delete permanently").click()
    vraag.get_by_role("button", name="Delete", exact=True).click()
    toast(pg, "Deleted a.txt for good.")
    assert sorted(namen(win)) == ["b.txt", "c.txt"]
    knop(win, "Empty Trash").click()
    leeg = pg.get_by_role("alertdialog", name="Empty the Trash?")
    assert "2 items are gone for good after this." in leeg.inner_text()
    leeg.get_by_role("button", name="Empty Trash").click()
    assert namen(win) == [] and knop(win, "Empty Trash").is_disabled()
    # Undo haalt het laatste terug dat nog terug kan, en zegt anders dat het weg is.
    plek(win, "Home")
    pg.keyboard.press("Control+z")
    pg.locator(".os-toast", has_text="Could not undo that: that is no longer in the Trash.").wait_for(timeout=3000)
    assert "a.txt" not in namen(win)


def test_undo_met_de_toets_de_knop_en_de_melding(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    voor = namen(win)
    win.get_by_role("button", name="readme.txt", exact=True).click()
    pg.keyboard.press("F2")
    win.get_by_role("textbox", name="Name").fill("lees mij.txt")
    pg.keyboard.press("Enter")
    toast(pg, "Renamed readme.txt to lees mij.txt.")
    assert pg.evaluate(ACTIEF) == "lees mij.txt", "een melding wegklikken neemt de focus niet mee"
    pg.keyboard.press("Delete")
    toast(pg, "Moved lees mij.txt to the Trash.")
    pg.keyboard.press("Control+z")
    toast(pg, "lees mij.txt is back in Home.")
    assert pg.evaluate(ACTIEF) == "lees mij.txt"
    knop(win, "Undo").click()
    assert namen(win) == voor and gekozen(win) == ["readme.txt"]
    assert knop(win, "Undo").is_disabled()
    pg.keyboard.press("Control+z")
    pg.locator(".os-toast", has_text="Nothing to undo.").wait_for(timeout=3000)
    # In een veld blijft Ctrl + Z van het veld.
    pg.keyboard.press("F2")
    veld = win.get_by_role("textbox", name="Name")
    veld.press_sequentially("x")
    pg.keyboard.press("Control+z")
    assert veld.input_value() == "readme.txt"


# --------------------------------------------------------------------------- #
# Meer tegelijk
# --------------------------------------------------------------------------- #
def test_meer_kiezen_met_muis_en_toetsen(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/w", *[f"echo {'x' * n} > ~/w/{n}.txt" for n in range(1, 7)])
    win = t.app("Files")
    win.locator(".os-files-naam", has_text="w").first.dblclick()
    een = lambda n: win.get_by_role("button", name=f"{n}.txt", exact=True)
    een(2).click()
    een(4).click(modifiers=["Shift"])
    assert gekozen(win) == ["2.txt", "3.txt", "4.txt"]
    een(6).click(modifiers=["Control"])
    een(3).click(modifiers=["Control"])
    assert gekozen(win) == ["2.txt", "4.txt", "6.txt"]
    assert " ".join(win.locator(".os-files-voet").inner_text().split()).startswith("6 items. 3 selected, 15 B.")
    assert win.locator(".os-files-kijk").inner_text().count("3 items") == 1, "het voorbeeld zegt hoeveel het er zijn"
    assert een(2).get_attribute("aria-describedby") and een(1).get_attribute("aria-describedby") is None
    assert knop(win, "Rename").is_disabled() and knop(win, "Cut").is_enabled()
    assert menu(win, "4.txt") == ["Cut", "Copy", "Move to...", "Move to Trash"], "rechts klikken op een van de drie houdt ze gekozen"
    pg.keyboard.press("Escape")
    assert menu(win, "1.txt")[0] == "Open" and gekozen(win) == ["1.txt"]
    pg.keyboard.press("Escape")
    # Alleen met het toetsenbord.
    een(2).focus()
    pg.keyboard.press("ArrowDown")
    pg.keyboard.press("Shift+ArrowDown")
    pg.keyboard.press("Shift+ArrowDown")
    assert gekozen(win) == ["3.txt", "4.txt", "5.txt"] and pg.evaluate(ACTIEF) == "5.txt"
    pg.keyboard.press("Shift+ArrowUp")
    pg.keyboard.press("Control+ArrowUp")
    pg.keyboard.press("Control+ArrowUp")
    pg.keyboard.press("Control+ArrowUp")
    pg.keyboard.press("Control+Space")
    assert gekozen(win) == ["1.txt", "3.txt", "4.txt"], "met Ctrl loop je zonder te kiezen"
    pg.keyboard.press("Escape")
    assert gekozen(win) == []
    pg.keyboard.press("Control+a")
    assert len(gekozen(win)) == 6
    pg.keyboard.press("Delete")
    toast(pg, "Moved 6 items to the Trash.", klik="Undo")
    assert sorted(gekozen(win)) == [f"{n}.txt" for n in range(1, 7)], "samen terug, en weer gekozen"


def test_met_iets_van_het_systeem_erbij_gebeurt_er_niets(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="readme.txt", exact=True).click()
    pg.keyboard.press("Control+a")
    voor = namen(win)
    for uit in ("Cut", "Move to...", "Move to Trash", "Rename"):
        assert knop(win, uit).is_disabled(), uit
    assert knop(win, "Copy").is_enabled()
    for toets in ("Delete", "Control+x"):
        pg.keyboard.press(toets)
        toast(pg, "Desktop belongs to the system.")
        win.get_by_role("button", name="readme.txt", exact=True).focus()
    assert namen(win) == voor and bak(t) == []


def test_naar_een_map_met_het_venster_en_met_het_klembord(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/w/diep ~/w2", "echo een > ~/w/a.txt", "echo twee > ~/w2/a.txt")
    win = t.app("Files")
    rij(win, "w").click()
    knop(win, "Move to...").click()
    kiezer = pg.get_by_role("dialog", name="Move w to")
    dicht = [k.strip() for k in kiezer.locator("button[aria-disabled]").all_inner_texts()]
    assert dicht == ["Home", "w", "diep"], "niet waar het al staat, en niet in zichzelf"
    assert "system" not in kiezer.inner_text()
    kiezer.get_by_label("Find a folder").fill("proj")
    pg.keyboard.press("Enter")
    toast(pg, "Moved w to projects.", klik="Undo")
    toast(pg, "w is back in Home.")
    assert kiezer.count() == 0 and gekozen(win) == ["w"]
    # Knippen en plakken met toetsen, naar een map waar de naam al is.
    win.locator(".os-files-naam", has_text=re.compile("^w$")).dblclick()
    win.get_by_role("button", name="a.txt", exact=True).click()
    pg.keyboard.press("Control+x")
    toast(pg, "a.txt moves when you paste it.")
    assert "a.txt" in namen(win), "er is nog niets veranderd"
    pg.keyboard.press("Backspace")
    assert menu(win, "w2") == ["Open", "Open in new tab", "Open in Terminal", "Pin to sidebar", "Cut", "Copy", "Paste into", "Rename", "Move to...", "Move to Trash", "Copy path", "Properties"]
    pg.get_by_role("menuitem", name="Paste into").click()
    toast(pg, "Moved a.txt to w2 as a (2).txt, because that name was taken.")
    assert knop(win, "Paste").is_disabled(), "wat geknipt was, plak je een keer"
    win.locator(".os-files-naam", has_text="w2").dblclick()
    pg.keyboard.press("Control+a")
    pg.keyboard.press("Control+c")
    pg.keyboard.press("Control+v")
    assert sorted(gekozen(win)) == ["a (2) (2).txt", "a (3).txt"], "wat er net bij kwam is gekozen"
    assert len(namen(win)) == 4
    # Tekst kopieren uit het voorbeeld blijft van de browser.
    win.get_by_role("button", name="a.txt", exact=True).click()
    tekst = win.get_by_role("group", name="Contents")
    tekst.click(click_count=3)
    pg.keyboard.press("Control+c")
    assert pg.locator(".os-toast", has_text="a.txt is ready").count() == 0


def test_slepen_naar_een_map_een_plek_en_de_prullenbak(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/a.txt ~/b.txt ~/c.txt")
    win = t.app("Files")

    def sleep(van, doel, toets=None, los=True):
        a, b = win.get_by_role("button", name=van, exact=True).last.bounding_box(), doel.bounding_box()
        if toets:
            pg.keyboard.down(toets)
        pg.mouse.move(a["x"] + 10, a["y"] + a["height"] / 2)
        pg.mouse.down()
        pg.mouse.move(a["x"] + 24, a["y"] + a["height"] / 2 + 8)
        pg.mouse.move(b["x"] + min(60, b["width"] / 2), b["y"] + b["height"] / 2, steps=4)
        blok = win.locator(".os-files-sleep").inner_text()
        if los:
            pg.mouse.up()
        if toets:
            pg.keyboard.up(toets)
        return blok
    plekken = win.get_by_role("navigation", name="Places")
    assert sleep("a.txt", rij(win, "Documents")) == "Move a.txt to Documents"
    toast(pg, "Moved a.txt to Documents.")
    assert "a.txt" not in namen(win) and win.locator(".is-doel, .is-sleep").count() == 0
    win.get_by_role("button", name="b.txt", exact=True).click()
    win.get_by_role("button", name="c.txt", exact=True).click(modifiers=["Shift"])
    assert sleep("b.txt", plekken.get_by_role("button", name="Downloads"), "Control") == "Copy 2 items to downloads"
    toast(pg, "Copied 2 items to downloads.")
    assert {"b.txt", "c.txt"} <= set(namen(win))
    # Kan het daar niet, dan staat er alleen de naam en gebeurt er niets. Escape stopt het slepen.
    assert sleep("b.txt", plekken.get_by_role("button", name="System")) == "2 items"
    assert sleep("Desktop", plekken.get_by_role("button", name="Trash")) == "Desktop"
    sleep("c.txt", rij(win, "Documents"), los=False)
    pg.keyboard.press("Escape")
    pg.mouse.up()
    assert {"b.txt", "c.txt", "Desktop"} <= set(namen(win)) and pg.locator(".os-toast").count() == 0
    # Een klik na het slepen opent of kiest niets, en een gewone klik werkt daarna weer.
    assert sleep("c.txt", plekken.get_by_role("button", name="Trash")) == "Move c.txt to Trash"
    toast(pg, "Moved c.txt to the Trash.")
    win.get_by_role("button", name="b.txt", exact=True).click()
    assert gekozen(win) == ["b.txt"]
    win.get_by_role("button", name="New tab").click()
    plek(win, "Projects")
    assert sleep("README.md", win.get_by_role("navigation", name="Open folders").locator("li").first) == "Move README.md to Home"
    toast(pg, "Moved README.md to Home.")


# --------------------------------------------------------------------------- #
# Vastzetten
# --------------------------------------------------------------------------- #
def groep(win, kop):
    """De namen onder een kop in de zijbalk."""
    vak = win.get_by_role("navigation", name="Places").locator("div", has=win.page.get_by_role("heading", name=kop, exact=True))
    return [n.strip() for n in vak.get_by_role("button").all_inner_texts()]


def test_een_map_vastzetten_in_de_zijbalk(tab):
    t = tab()
    pg = t.bewaar()
    t.app("Terminal")
    t.term("mkdir ~/w/diep")
    win = t.app("Files")
    assert groep(win, "Pinned") == []
    for vast_ in ("Documents", "Desktop"):
        assert "Pin to sidebar" not in menu(win, vast_), "die staat er al"
        pg.keyboard.press("Escape")
    menu(win, "w")
    pg.get_by_role("menuitem", name="Pin to sidebar").click()
    assert groep(win, "Pinned") == ["w"] and pg.evaluate(ACTIEF) == "w"
    rij(win, "w").dblclick()
    menu(win, "diep")
    pg.get_by_role("menuitem", name="Pin to sidebar").click()
    assert groep(win, "Pinned") == ["w", "diep"]
    bij_de_server = lambda: t.stand.wereld.kluis(t.stand.gebruiker)["s"].get("files.pins")
    wacht(t, lambda: bij_de_server() == ["~/w", "~/w/diep"])
    # Hernoemen in Terminal terwijl Files dicht is: de vastgezette mappen lopen mee, en staan er na herladen weer.
    win.get_by_role("button", name="Close", exact=True).last.click()
    t.app("Terminal")
    t.term("mv ~/w ~/werk")
    wacht(t, lambda: bij_de_server() == ["~/werk", "~/werk/diep"])
    t.binnen()
    win = t.app("Files")
    assert groep(win, "Pinned") == ["werk", "diep"]
    plek(win, "diep")
    assert win.locator(".os-kruimels").inner_text().split() == ["Home", "werk", "diep"]
    # Ook hierop kun je iets laten vallen, en losmaken kan op de plek zelf.
    plekken = win.get_by_role("navigation", name="Places")
    plekken.get_by_role("button", name="diep", exact=True).click(button="right")
    assert [m.strip() for m in pg.locator(".os-menu [role=menuitem]").all_inner_texts()] == ["Open", "Open in new tab", "Unpin from sidebar"]
    pg.get_by_role("menuitem", name="Unpin from sidebar").click()
    assert groep(win, "Pinned") == ["werk"]
    # In de prullenbak staat hij er even niet; terug is terug. De map waar je uit komt is al gekozen. In een groot venster krijgen de andere
    # plekken geen menu.
    plek(win, "Home")
    assert gekozen(win) == ["werk"]
    pg.keyboard.press("Delete")
    assert groep(win, "Pinned") == []
    pg.keyboard.press("Control+z")
    assert groep(win, "Pinned") == ["werk"]
    # Wie zijn werkplek bewaart, krijgt ook het grote venster onthouden op dit apparaat (W-3).
    t.mag_opslaan = {APPARAAT}
    win.get_by_role("button", name="Maximise").click()
    plekken.get_by_role("button", name="Projects", exact=True).click(button="right")
    assert pg.locator(".os-menu").count() == 0
    # Een ander in dezelfde browser ziet ze niet.
    t.stand.gebruiker = {**t.stand.gebruiker, "id": "200000000000000009", "username": "mira"}
    t.binnen()
    assert groep(t.app("Files"), "Pinned") == []


def test_hoogstens_tien_vastgezet_en_een_gast_neemt_ze_mee(tab):
    t = tab()
    pg = t.binnen()
    script(t, "for i in range(11):", '  files.mkdir("~/Documents/m" + str(10 + i))')
    win = t.app("Files")
    plek(win, "Documents")
    for i in range(10, 21):
        menu(win, f"m{i}")
        pg.get_by_role("menuitem", name="Pin to sidebar").click()
    toast(pg, "You can pin 10 folders at most.")
    assert groep(win, "Pinned") == [f"m{i}" for i in range(10, 20)]
    settings = t.app("Settings")
    settings.get_by_role("checkbox").check()
    settings.get_by_role("button", name="Save my workstation").click()
    wacht(t, lambda: t.stand.wereld.kluis(t.stand.gebruiker)["s"].get("files.pins") == [f"~/Documents/m{i}" for i in range(10, 20)])


# --------------------------------------------------------------------------- #
# Telefoon
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("breed", [320, 390])
def test_een_melding_op_de_telefoon_laat_de_balk_van_files_vrij(tab, breed):
    """Review V-2, K5: de melding met Undo lag 14 seconden over de titel en het pad."""
    t = tab(breed, 844, touch=True)
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/a.txt")
    win = t.app("Files")
    rij(win, "a.txt").get_by_role("button", name="More for a.txt").tap()
    pg.get_by_role("menuitem", name="Move to Trash").tap()
    melding = pg.locator(".os-toast", has_text="Moved a.txt to the Trash.")
    melding.wait_for(timeout=4000)

    def vak(plek):
        b = plek.bounding_box()
        return b["y"], b["y"] + b["height"]

    boven, onder = vak(melding)
    assert boven > vak(win.get_by_role("group", name="Folder tools"))[1], "onder de balken van Files"
    assert onder <= vak(pg.get_by_role("navigation", name="Workstation"))[0], "boven de tabs"
    win.get_by_role("button", name="Locations").tap(timeout=2000)
    assert melding.is_visible()
    win.get_by_role("button", name="Locations").tap(timeout=2000)
    # Een paneel schuift van onderen in: dan gaat de melding weer naar boven, en ligt niet over de knoppen.
    rij(win, "Documents").get_by_role("button", name="More for Documents").tap()
    pg.get_by_role("menuitem", name="Move to...").tap()
    paneel = pg.get_by_role("dialog", name=re.compile("^Move"))
    paneel.wait_for(timeout=3000)
    assert vak(melding)[1] <= vak(paneel)[0]


def test_op_een_telefoon_met_vinkjes(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/a.txt ~/b.txt ~/c.txt")
    win = t.app("Files")
    assert not knop(win, "Cut").is_visible() and not knop(win, "Paste").is_visible()
    knop(win, "Select").tap()
    assert knop(win, "Select").get_attribute("aria-pressed") == "true"
    for n in ("a.txt", "b.txt"):
        rij(win, n).tap(position={"x": 60, "y": 20})
    win.get_by_role("checkbox", name="Select c.txt").check(force=True)
    assert gekozen(win) == ["a.txt", "b.txt", "c.txt"] and "3 selected" in win.locator(".os-files-voet").inner_text()
    assert pg.locator('.os-win[data-app="buckycode"]').count() == 0, "een tik kiest nu, en opent niets"
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    knop(win, "Cut").tap()
    toast(pg, "3 items move when you paste them.")
    assert knop(win, "Select").get_attribute("aria-pressed") == "false" and win.get_by_role("checkbox").count() == 0
    rij(win, "Documents").tap(position={"x": 60, "y": 20})
    knop(win, "Paste").tap()
    toast(pg, "Moved 3 items to Documents.")
    assert sorted(namen(win)) == ["a.txt", "b.txt", "c.txt", "shortcuts.txt"]
    knop(win, "Select").tap()
    knop(win, "Select all").tap()
    knop(win, "Move to Trash").tap()
    toast(pg, "Moved 4 items to the Trash.")
    plek(win, "Trash")
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    rij(win, "b.txt").tap(position={"x": 60, "y": 20})
    win.locator(".os-files.is-kijk").get_by_role("button", name="Restore").tap()
    toast(pg, "b.txt is back in Documents.")
    knop(win, "Select").tap()
    knop(win, "Select all").tap()
    knop(win, "Delete permanently").tap()
    vraag = pg.get_by_role("alertdialog")
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    vraag.get_by_role("button", name="Keep").tap()
    assert len(namen(win)) == 3
    # Met een vinger schuift de lijst: er wordt niets versleept.
    assert win.locator(".os-files-sleep").is_hidden()


# --------------------------------------------------------------------------- #
# Terminal
# --------------------------------------------------------------------------- #
def test_dezelfde_regels_in_terminal(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/w ~/leeg", "echo een > ~/w/a.txt", "echo twee > ~/a.txt", 'echo x > "~/twee woorden.txt"')
    for r, mis in (
            ("rm w", "rm: w: Is a directory. Use rm -r to move a folder to the Trash"),
            ("rm nope a.txt", "rm: nope: No such file or directory\nNothing changed."),
            ("rm -r ~", "rm: ~: that belongs to the system"),
            ("rm -r /projects", "rm: /projects: that belongs to the system"),
            ("rm /system/version.sys", "rm: /system/version.sys: that belongs to the system"),
            ("rm", "rm: missing name"),
            ('rm ""', "rm: : No such file or directory"),
            ("rmdir w", "rmdir: w: Directory not empty. Use rm -r to move it with everything in it"),
            ("rmdir a.txt", "rmdir: a.txt: Not a directory"),
            ("mv a.txt w/a.txt", "mv: w/a.txt: That name is already taken here."),
            ("mv a.txt nergens/", "mv: nergens/: No such file or directory"),
            ("mv a.txt readme.txt nergens", "mv: nergens: No such file or directory"),
            ("mv a.txt readme.txt mission.txt", "mv: mission.txt: Not a directory"),
            ("mv w w/diep", "mv: ~/w: a folder cannot move into itself"),
            ("mv a.txt /system/x", "mv: /system/x: this folder is read only"),
            ("mv a.txt 'b?.txt'", "mv: b?.txt: Names can have letters, numbers, spaces and . _ - ( )."),
            ("cp w w2", "cp: w: Is a directory. Use cp -r to copy a folder"),
            ("cp a.txt mission.txt", "cp: mission.txt: That name is already taken here."),
            ("cp -r w w", "cp: ~/w: a folder cannot be copied into itself"),
            ("cp a.txt", "cp: usage: cp [-r] <from> <to>")):
        assert uit(t, r) == mis, r
    assert bak(t) == [], "wat niet mag, verandert niets"
    t.app("Terminal")
    assert uit(t, "rm -f nope") == ""
    assert uit(t, "mv a.txt w") == "moved ~/a.txt to ~/w/a (2).txt"
    toast(pg, "Moved a.txt to w as a (2).txt, because that name was taken.")
    assert uit(t, "mv w/a.txt b.txt") == "moved ~/w/a.txt to ~/b.txt"
    assert uit(t, "cp -r w w3") == "copied ~/w to ~/w3" and uit(t, "ls w3") == "a (2).txt"
    assert uit(t, "rmdir leeg") == "moved to the Trash: ~/leeg"
    assert uit(t, 'rm -rf "twee woorden.txt" w3 b.txt').split("\n") == ["moved to the Trash: ~/twee woorden.txt", "moved to the Trash: ~/w3", "moved to the Trash: ~/b.txt"]
    toast(pg, "Moved 3 items to the Trash.", klik="Undo")
    assert set(uit(t, "ls").split("\n")) == {"Desktop/", "Documents/", "w/", "w3/", "b.txt", "mission.txt", "readme.txt", "twee woorden.txt"}
    assert bak(t) == [["leeg", "Home"]], "wat Terminal weggooit staat in de prullenbak van Files"
    # En andersom: Undo in Files gaat over het laatste dat er gebeurde, ook als dat in Terminal was.
    win = t.win("files")
    plek(win, "Home")
    pg.keyboard.press("Control+z")
    toast(pg, "leeg is back in Home.")


def test_de_map_waar_terminal_staat_loopt_mee(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/w/diep", "cd ~/w/diep")
    assert uit(t, "rm -r ~/w") == "rm: ~/w: you are in this folder"
    win = t.app("Files")
    rij(win, "w").click()
    pg.keyboard.press("F2")
    win.get_by_role("textbox", name="Name").fill("werk")
    pg.keyboard.press("Enter")
    term = t.app("Terminal")
    assert uit(t, "pwd") == "/users/operator/home/werk/diep" and term.locator(".os-term-waar").inner_text() == "~/werk/diep"
    win = t.app("Files")
    assert gekozen(win) == ["werk"], "wat je net hernoemde is nog gekozen"
    knop(win, "Move to Trash").click()
    t.app("Terminal")
    assert term.locator(".os-term-waar").inner_text() == "~" and "~/werk is gone. You are in ~ now." in term.inner_text()


def test_tab_vult_aan_in_terminal(tab):
    t = tab()
    pg = t.binnen()
    term = t.app("Terminal")
    t.term('mkdir "~/My folder"', 'echo hallo > "~/My folder/notes one.txt"', "touch ~/report-1.txt ~/report-2.txt")
    veld = term.locator(".os-term-rij input")

    def typ(tekst, *toetsen):
        veld.fill(tekst)
        for k in toetsen:
            veld.press(k)
        return veld.input_value()
    assert typ("cat my", "Tab", "Tab") == 'cat "My folder/notes one.txt" '
    veld.press("Enter")
    assert term.locator(".os-term-uit").inner_text().rstrip().endswith("hallo")
    assert typ("rm rep", "Tab") == "rm report-"
    assert term.locator(".os-term-uit .is-lijst").last.inner_text().split() == ["report-1.txt", "report-2.txt"]
    # Midden in de regel: wat erachter staat blijft staan.
    veld.fill("cp mis x.txt")
    veld.evaluate("(e) => e.setSelectionRange(6, 6)")
    veld.press("Tab")
    assert veld.input_value() == "cp mission.txt x.txt" and veld.evaluate("(e) => e.selectionStart") == len("cp mission.txt")
    # Past er niets, of staat er niets, dan gaat Tab gewoon verder. Terug kan altijd.
    typ("cat zzz", "Tab")
    assert not veld.evaluate("(e) => e === document.activeElement")
    veld.focus()
    typ("", "Tab")
    assert not veld.evaluate("(e) => e === document.activeElement")
    # Dezelfde toets op een telefoon.
    p = tab(390, 844, touch=True)
    p.binnen()
    term = p.app("Terminal")
    term.locator(".os-term-rij input").fill("cat mis")
    term.get_by_role("button", name="Tab, complete a name").tap()
    assert term.locator(".os-term-rij input").input_value() == "cat mission.txt "


def test_wat_een_script_weggooit_ligt_in_de_prullenbak(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("echo werk > ~/mijn.txt")
    script(t, 'files.write("tijdelijk.txt", "x")', 'files.delete("tijdelijk.txt")', 'files.delete("mijn.txt")', 'files.move("mission.txt", "Documents/mission.txt")', 'print("klaar")')
    assert "klaar" in t.win("terminal").inner_text()
    assert bak(t) == [["mijn.txt", "Home"]], "wat het script zelf maakte en wat het verplaatste niet"
    t.app("Terminal")
    script(t, 'files.delete("/projects")', naam="weg.py")
    assert "that belongs to the system" in t.win("terminal").inner_text()
    assert pg.locator(".os-toast").count() == 0
    # Hetzelfde in BuckyCode.
    t.term("open ~/weg.py")
    code = t.win("buckycode")
    code.get_by_role("textbox", name="Text").fill('files.delete("readme.txt")')
    code.get_by_role("button", name="Run").click()
    code.get_by_text("complete", exact=False).first.wait_for()
    assert bak(t)[0] == ["readme.txt", "Home"]


# --------------------------------------------------------------------------- #
# Een open bestand
# --------------------------------------------------------------------------- #
def test_buckycode_loopt_mee_met_de_prullenbak(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit ~/notes.txt")
    code = t.win("buckycode")
    veld = code.get_by_role("textbox", name="Text")
    veld.fill("eerste versie")
    pg.keyboard.press("Control+s")
    t.app("Terminal")
    t.term("rm ~/notes.txt")
    stand = code.locator(".os-code-stand")
    wacht(t, lambda: stand.inner_text() == "This file was deleted. Save puts it back.")
    toast(pg, "Moved notes.txt to the Trash.", klik="Undo")
    wacht(t, lambda: stand.inner_text() == "Saved")
    assert veld.input_value() == "eerste versie"
    # Opnieuw bewaren nadat het weg is: dan staat het er twee keer, en is er niets vervangen.
    t.term("rm ~/notes.txt")
    t.app("BuckyCode")
    code.get_by_role("button", name="Save", exact=True).click()
    assert bak(t) == [["notes.txt", "Home"]]
    knop(t.win("files"), "Empty Trash").wait_for()
    rij(t.win("files"), "notes.txt").click()
    knop(t.win("files"), "Restore").click()
    toast(pg, "notes.txt is back in Home as notes (2).txt, because that name was taken.")


def test_een_ander_bestand_op_de_plek_van_een_open_bestand(tab):
    """Weg, en er komt iets anders met dezelfde naam. Dat overschrijft BuckyCode niet zomaar, ook niet met Run (dat eerst bewaart)."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("echo 'print(1)' > ~/a.py", "echo 'print(2)' > ~/b.py", "edit ~/a.py")
    code, veld = t.win("buckycode"), t.win("buckycode").get_by_role("textbox", name="Text")
    stand, let_op = code.locator(".os-code-stand"), code.locator(".os-code-let-op")
    # Er is hier niets getypt: dan staat het andere bestand er gewoon.
    t.app("Terminal")
    t.term("rm ~/a.py", "mv ~/b.py ~/a.py")
    wacht(t, lambda: veld.input_value() == "print(2)\n" and stand.inner_text() == "Saved")
    assert let_op.is_hidden()
    # Er is wel iets getypt: dan staat er dat er iets veranderde, en kies je zelf.
    t.app("BuckyCode")
    veld.fill("print(3)")
    script(t, 'files.write("nieuw.py", "print(4)")', 'files.move("nieuw.py", "a.py")')
    wacht(t, lambda: let_op.is_visible())
    assert "Something else changed this file. Saving overwrites that." in let_op.inner_text() and veld.input_value() == "print(3)"
    t.app("BuckyCode")
    laad = code.get_by_role("button", name="Load the other version")
    veld.press("Control+Enter")
    assert laad.evaluate("e => e === document.activeElement") and code.locator(".os-code-uit").is_hidden(), "Run kiest niet voor je"
    t.app("Terminal")
    assert "print(4)" in t.term("clear", "cat ~/a.py")
    t.app("BuckyCode")
    laad.click()
    assert veld.input_value() == "print(4)" and stand.inner_text() == "Saved" and let_op.is_hidden()
    # Weg terwijl de vraag er staat: er is dan niets anders om te laden, en wat je typte blijft staan.
    veld.fill("print(5)")
    t.app("Terminal")
    t.term("echo 'print(6)' > ~/a.py")
    wacht(t, lambda: let_op.is_visible())
    t.term("rm ~/a.py")
    wacht(t, lambda: let_op.is_hidden() and stand.inner_text() == "This file was deleted. Save puts it back.")
    assert veld.input_value() == "print(5)"
    assert {n for n, _ in bak(t)} == {"a.py"} and len(bak(t)) == 3, "wat weggegooid of door een ander bestand vervangen is, ligt in de prullenbak"


def test_heropenen_neemt_niets_van_een_ander_weg(tab):
    """Dicht zonder te bewaren, en daarna veranderde het bestand, of het staat alweer open. Dan is er geen tekst die stil wegvalt."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("echo een > ~/a.txt", "edit ~/a.txt")
    codes = t.win("buckycode")
    code, veld = codes.first, codes.first.get_by_role("textbox", name="Text")
    dicht = lambda: code.get_by_role("button", name="Close", exact=True).click()
    veld.fill("van mij")
    dicht()
    t.term("echo twee > ~/a.txt")
    toast(pg, "Closed a.txt without saving.", klik="Reopen")
    code.get_by_text("Something else changed this file. Saving overwrites that.").wait_for()
    assert veld.input_value() == "van mij"
    # Het bestand staat alweer open, zonder iets erin getypt: de tekst komt gewoon terug. De vraag was nog niet beantwoord, dus die ook.
    dicht()
    t.term("edit ~/a.txt")
    assert veld.input_value() == "twee\n"
    toast(pg, "Closed a.txt without saving.", klik="Reopen")
    assert codes.count() == 1 and veld.input_value() == "van mij" and code.locator(".os-code-let-op").is_visible()
    # Eenmaal bewaard is er niets meer te kiezen, ook niet na nog eens dicht en open.
    veld.press("Control+s")
    assert code.locator(".os-code-let-op").is_hidden()
    veld.fill("van mij")
    veld.press("End")
    pg.keyboard.type("!")
    dicht()
    toast(pg, "Closed a.txt without saving.", klik="Reopen")
    assert veld.input_value() == "van mij!" and code.locator(".os-code-let-op").is_hidden()
    # Er is intussen ook iets anders getypt: dan staan ze er allebei.
    dicht()
    t.term("edit ~/a.txt")
    veld.fill("iets anders")
    toast(pg, "Closed a.txt without saving.", klik="Reopen")
    assert sorted(codes.nth(i).get_by_role("textbox", name="Text").input_value() for i in range(codes.count())) == ["iets anders", "van mij!"]


# --------------------------------------------------------------------------- #
# Leesbaar en te bedienen
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("thema", ["dark", "light"])
def test_contrast_van_wat_er_nieuw_is(tab, thema):
    t = tab(thema=thema)
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/a.txt ~/b.txt", "rm ~/a.txt", "echo x > ~/lang.txt")
    win = t.app("Files")
    win.get_by_role("button", name="b.txt", exact=True).click()
    pg.keyboard.press("Control+a")
    assert cm.meet(pg, wortel="#os") == []
    knop(win, "Select").click()
    rij(win, "b.txt").click()
    assert cm.meet(pg, wortel="#os") == []
    plek(win, "Trash")
    rij(win, "a.txt").click()
    knop(win, "Delete permanently").click()
    assert cm.meet(pg, wortel="#os") == [] and doelen_te_klein(pg, 24) == []
