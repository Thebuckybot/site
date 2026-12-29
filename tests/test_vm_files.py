"""De nieuwe Files in vm.html (stap V-1, 23-12-2026): lijst, tegels, details, sorteren, filteren, zoeken, contextmenu, tabs en het voorbeeld.

De rekenkant (soorten, volgorde, filters, zoeken) zit in vm/tests/files_sim.mjs. Hier gaat het om wat iemand ziet en doet, met muis, toetsen en
vinger. Wat Files al kon staat in test_vm_bestanden.py (regels 1.3.1 tot en met 1.3.5).

DRAAIEN:  python -m pytest tests/test_vm_files.py
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys
import time

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contrast_meting as cm  # noqa: E402
from vm_hulp import GEDULD, SITE, browser, doelen_te_klein, geen_overloop, tab  # noqa: E402,F401

APPARAAT = "bucky.vm.device.v1"
ACTIEF = "() => { const a = document.activeElement; return a.getAttribute('aria-label') || a.textContent.trim(); }"


def wacht(t, klopt, s=6.0):
    einde = time.monotonic() + s
    while not (uit := klopt()):
        assert time.monotonic() < einde, "het gebeurde niet op tijd"
        t.pg.wait_for_timeout(40)
    return uit


#: Terug in beeld na meer dan een minuut: dan haalt de pagina op wat een ander apparaat bewaarde. `n` telt op, want hij onthoudt wanneer hij keek.
TERUG = "(n) => { const echt = Date.now; Date.now = () => echt() + n * 61000; document.dispatchEvent(new Event('visibilitychange')); Date.now = echt; }"


def script(t, *regels, naam="maak.py"):
    """Een script typen in de terminal en draaien. Files staat daarna weer vooraan, als het open was."""
    if not t.win("terminal").count():
        t.app("Terminal")
    t.term(*[f"echo '{r}' {'>' if i == 0 else '>>'} ~/{naam}" for i, r in enumerate(regels)], f"run ~/{naam}")
    t.pg.wait_for_function("() => document.querySelector('.os-term-ps').innerText.trim().endsWith('$')", timeout=30000)


def plek(win, naam):
    if not win.get_by_role("navigation", name="Places").is_visible():
        win.get_by_role("button", name="Locations").click()
    win.get_by_role("navigation", name="Places").get_by_role("button", name=naam, exact=True).click()


def namen(win):
    return [n.strip() for n in win.locator(".os-files-lijst .os-files-naam").all_inner_texts()]


def kies(win, knop, keuze):
    """Een keuze in het menu "Sort by", "View" of "Filter"."""
    win.get_by_role("button", name=knop + ("" if knop == "Sort by" else ": ")).click()
    win.page.get_by_role("menuitemradio", name=keuze, exact=True).click()


def menu(win, naam):
    """Rechts klikken op een rij; geeft de namen in het menu."""
    win.locator(".os-files-rij", has=win.page.get_by_role("button", name=naam, exact=True)).click(button="right")
    return [m.strip() for m in win.page.locator(".os-menu [role^=menuitem]").all_inner_texts()]


# --------------------------------------------------------------------------- #
# Rekenen
# --------------------------------------------------------------------------- #
def test_de_rekenkant_klopt():
    r = subprocess.run(["node", "vm/tests/files_sim.mjs"], cwd=SITE, capture_output=True, text=True, encoding="utf-8", timeout=120 * GEDULD)
    assert r.returncode == 0 and "16 goed" in r.stdout, r.stdout + r.stderr


# --------------------------------------------------------------------------- #
# Weergave en volgorde
# --------------------------------------------------------------------------- #
def test_details_is_een_echte_tabel_en_een_kop_sorteert(tab):
    t = tab()
    t.binnen()
    win = t.app("Files")
    plek(win, "Projects")
    kop = lambda n: win.get_by_role("columnheader", name=n)
    assert win.get_by_role("table", name="projects").get_by_role("row").count() == 8, "de kop, zes mappen en een bestand"
    assert kop("Name").get_attribute("aria-sort") == "ascending" and kop("Size").get_attribute("aria-sort") is None
    oplopend = namen(win)
    assert oplopend == ["archives", "data", "examples", "exports", "reports", "scripts", "README.md"]
    kop("Name").get_by_role("button").click()
    assert kop("Name").get_attribute("aria-sort") == "descending"
    assert namen(win) == [*reversed(oplopend[:-1]), "README.md"], "mappen blijven vooraan"
    win.locator(".os-files-naam", has_text="scripts").dblclick()
    kop("Size").get_by_role("button").click()
    maten = [float(n) * {"B": 1, "KB": 1024}[e] for n, e in (m.split() for m in win.locator("tbody td:nth-of-type(3)").all_inner_texts())]
    assert kop("Size").get_attribute("aria-sort") == "descending" and len(maten) > 4 and maten == sorted(maten, reverse=True) and maten[0] > maten[-1]
    assert win.get_by_role("button", name="Sort by Size").inner_text().strip() == "Size"


def test_sorteren_en_weergave_kies_je_ook_in_de_menus(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    kies(win, "Sort by", "Size")
    assert namen(win)[2:] == ["readme.txt", "mission.txt"], "het grootste eerst"
    kies(win, "Sort by", "Smallest first")
    assert namen(win)[2:] == ["mission.txt", "readme.txt"]
    win.get_by_role("button", name="Sort by").click()
    aan = pg.locator(".os-menu [aria-checked=true]")
    assert [a.strip() for a in aan.all_inner_texts()] == ["Size", "Smallest first"]
    pg.keyboard.press("Escape")
    kies(win, "View", "Tiles")
    vakken = win.locator("ul.is-tegels > li")
    a, b = vakken.nth(0).bounding_box(), vakken.nth(1).bounding_box()
    assert a["y"] == b["y"] and b["x"] >= a["x"] + a["width"]
    assert "244 B" in vakken.last.inner_text() and "1 item" in vakken.nth(1).inner_text()
    kies(win, "View", "List")
    assert win.locator(".os-files-lijst > ul:not(.is-tegels) > li").count() == 4


def test_een_keuze_blijft_staan_bij_wie_bewaart_en_gaat_niet_naar_de_server(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    # Bij het kiezen voor bewaren gaat het thema mee, en dat mag. Daarna gaat er niets meer over instellingen heen.
    naar_de_server = lambda: [p for m, p in t.stand.log if m != "GET" and "/api/vm/settings" in p]
    vooraf = len(naar_de_server())
    win = t.app("Files")
    kies(win, "View", "Tiles")
    kies(win, "Sort by", "Modified")
    win.get_by_role("button", name="Preview pane").click()
    assert not win.locator("aside").is_visible()
    assert json.loads(pg.evaluate("(k) => localStorage.getItem(k)", APPARAAT))["s"] == {"files.view": "tiles", "files.sort": "modified-desc", "files.preview": False}
    t.binnen()
    win = t.app("Files")
    assert win.locator("ul.is-tegels").count() == 1 and win.get_by_role("button", name="Sort by Modified").count() == 1
    assert win.get_by_role("button", name="Preview pane").get_attribute("aria-pressed") == "false" and not win.locator("aside").is_visible()
    # Terug naar de standaard: dan staat er niets meer in de browser.
    kies(win, "View", "Details")
    kies(win, "Sort by", "Name")
    win.get_by_role("button", name="Preview pane").click()
    assert pg.evaluate("(k) => localStorage.getItem(k)", APPARAAT) is None
    assert len(naar_de_server()) == vooraf and not [k for k in t.stand.wereld.kluis(t.stand.gebruiker)["s"] if k.startswith("files.")]


@pytest.mark.parametrize("rommel", ['{"v":1,"s":{"files.view":"toString","files.sort":"name-up","files.preview":"nee"}}', '{"v":1,"s":{"files.view":["tiles"],"files.sort":7}}'])
def test_rommel_in_de_browser_is_gewoon_de_standaard(tab, rommel):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [APPARAAT, rommel])
    t.binnen()
    win = t.app("Files")
    assert win.get_by_role("table").count() == 1 and win.get_by_role("button", name="Sort by Name").count() == 1 and win.locator("aside").is_visible()


# --------------------------------------------------------------------------- #
# Filteren
# --------------------------------------------------------------------------- #
def test_filteren_laat_zien_dat_er_iets_verborgen_is(tab):
    t = tab()
    t.binnen()
    win = t.app("Files")
    plek(win, "Projects")
    kies(win, "Filter", "Folders")
    assert "README.md" not in namen(win) and "6 of 7 items." in win.locator(".os-files-voet").inner_text()
    kies(win, "Filter", "Modified today")
    assert win.get_by_text("Nothing here matches this filter.").is_visible(), "de beginbestanden zijn niet van vandaag"
    t.app("Terminal")
    t.term("touch /projects/fresh.txt")
    win.get_by_role("button", name="fresh.txt", exact=True).wait_for()
    t.app("Files")
    kies(win, "Filter", "Scripts")
    win.get_by_role("button", name="Show everything").click()
    assert len(namen(win)) == 8 and win.get_by_role("button", name="Filter: All types").count() == 1
    # Een filter hoort bij de map waar je hem koos.
    kies(win, "Filter", "Scripts")
    plek(win, "Home")
    assert len(namen(win)) == 4 and win.get_by_role("button", name="Filter: All types").count() == 1


# --------------------------------------------------------------------------- #
# Zoeken
# --------------------------------------------------------------------------- #
def test_zoeken_vindt_namen_en_tekst_in_alles_eronder(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/Documents/case/deep", "echo 'the needle is in line two' > ~/Documents/case/deep/notes.txt", "touch ~/Documents/needle.md",
           "echo 'İİ is before the thread' > ~/Documents/turkish.txt")
    win = t.app("Files")
    veld = win.get_by_role("searchbox", name="Search this folder")
    veld.fill("thread")
    win.get_by_text("1 result.").wait_for()
    assert win.locator("mark").inner_text() == "thread", "review V-1, K4: na een Turkse İ schoof het gemerkte stuk op"
    veld.fill("NEEDLE")
    win.get_by_text("2 results.").wait_for()
    assert namen(win) == ["needle.md", "notes.txt"], "eerst wat zo heet, dan wat het erin heeft staan"
    rij = win.locator(".os-files-rij", has_text="notes.txt")
    assert "in ~/Documents/case/deep" in rij.inner_text() and "the needle is in line two" in rij.inner_text()
    assert rij.locator("mark").inner_text() == "needle"
    assert "2 results." in pg.locator("[role=status]").inner_text(), "een schermlezer hoort het ook"
    # Kiezen toont het voorbeeld, het menu brengt je naar de map.
    rij.locator(".os-files-naam").click()
    assert "the needle is in line two" in win.get_by_role("group", name="Contents").inner_text()
    assert "Show in folder" in menu(win, "notes.txt")
    pg.get_by_role("menuitem", name="Show in folder").click()
    assert win.locator(".os-kruimels").inner_text().split() == ["Home", "Documents", "case", "deep"]
    assert pg.evaluate(ACTIEF) == "notes.txt" and win.locator(".is-gekozen").count() == 1 and veld.input_value() == ""


def test_zoeken_kan_helemaal_met_toetsen(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.locator(".os-files-naam").first.focus()
    pg.keyboard.press("/")
    assert pg.evaluate(ACTIEF) == "Search this folder"
    pg.keyboard.type("mission.t")
    win.get_by_text("1 result.").wait_for()
    pg.keyboard.press("ArrowDown")
    assert pg.evaluate(ACTIEF) == "mission.txt"
    pg.keyboard.press("Escape")
    assert namen(win) == ["Desktop", "Documents", "mission.txt", "readme.txt"] and pg.evaluate(ACTIEF) == "Search this folder"
    pg.keyboard.type("zzz")
    win.get_by_text('Nothing found for "zzz".').wait_for()
    pg.keyboard.press("Escape")
    assert len(namen(win)) == 4


def test_treffers_lopen_mee_met_wat_er_verandert(tab):
    t = tab()
    t.binnen()
    win = t.app("Files")
    win.get_by_role("searchbox").fill("ticket")
    win.get_by_text('Nothing found for "ticket".').wait_for()
    t.app("Terminal")
    t.term("touch ~/ticket-1.txt")
    wacht(t, lambda: namen(win) == ["ticket-1.txt"])
    t.term("echo 'ticket 7 is open' > ~/log.txt")
    wacht(t, lambda: namen(win) == ["ticket-1.txt", "log.txt"])
    t.term("echo 'ticket 7 is closed' > ~/log.txt", "rm ~/ticket-1.txt")
    wacht(t, lambda: namen(win) == ["log.txt"] and "ticket 7 is closed" in win.locator(".os-files-rij").inner_text())
    t.term("rm ~/log.txt")
    wacht(t, lambda: namen(win) == [])


def test_hernoemen_vanuit_de_treffers_gaat_eerst_naar_de_map(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/Documents/case", "touch ~/Documents/case/old-name.txt")
    win = t.app("Files")
    win.get_by_role("searchbox").fill("old-name")
    win.get_by_text("1 result.").wait_for()
    menu(win, "old-name.txt")
    pg.get_by_role("menuitem", name="Rename").click()
    win.get_by_role("textbox", name="Name").fill("new-name.txt")
    pg.keyboard.press("Enter")
    assert namen(win) == ["new-name.txt"] and win.locator(".os-kruimels").inner_text().split() == ["Home", "Documents", "case"]


# --------------------------------------------------------------------------- #
# Contextmenu
# --------------------------------------------------------------------------- #
def test_het_menu_noemt_alleen_wat_hier_iets_doet(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    assert menu(win, "readme.txt") == ["Open", "Preview", "Cut", "Copy", "Rename", "Move to...", "Move to Trash", "Copy path", "Properties"]
    assert win.locator(".is-gekozen").inner_text().startswith("readme.txt")
    pg.keyboard.press("Escape")
    assert pg.evaluate(ACTIEF) == "readme.txt", "de focus gaat terug naar het bestand"
    assert menu(win, "Documents") == ["Open", "Open in new tab", "Open in Terminal", "Cut", "Copy", "Rename", "Move to...", "Move to Trash", "Copy path", "Properties"]
    pg.keyboard.press("Escape")
    plek(win, "Projects")
    win.locator(".os-files-naam", has_text="scripts").dblclick()
    assert "Run in Terminal" in menu(win, "menu.py")
    pg.keyboard.press("Escape")
    lijst = win.locator(".os-files-lijst")
    r = lijst.bounding_box()
    plek(win, "Home")
    pg.mouse.click(r["x"] + 60, r["y"] + r["height"] - 20, button="right")
    assert [m.strip() for m in pg.locator(".os-menu [role=menuitem]").all_inner_texts()] == ["New folder", "New file", "Sort by", "View", "Select all", "Open in Terminal", "Properties"]
    pg.get_by_role("menuitem", name="Sort by").click()
    pg.get_by_role("menuitemradio", name="Z to A").click()
    assert namen(win) == ["Documents", "Desktop", "readme.txt", "mission.txt"]
    plek(win, "System")
    pg.mouse.click(r["x"] + 60, r["y"] + r["height"] - 20, button="right")
    assert "New folder" not in pg.locator(".os-menu").inner_text(), "in System kan niets nieuws"


def test_wat_van_het_systeem_is_heeft_geen_hernoemen_en_verwijderen(tab):
    """In het menu staan ze er niet, en met de toetsen hoor je waarom er niets gebeurt."""
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    assert menu(win, "Desktop") == ["Open", "Open in new tab", "Open in Terminal", "Copy", "Copy path", "Properties"]
    assert pg.locator(".os-menu [role=separator]").count() == 2, "geen twee lijnen achter elkaar"
    pg.keyboard.press("Escape")
    for toets in ("F2", "Delete"):
        pg.keyboard.press(toets)
        pg.locator(".os-toast", has_text="Desktop belongs to the system.").wait_for(timeout=2000)
        pg.get_by_role("button", name="Dismiss").click()
        win.get_by_role("button", name="Desktop", exact=True).last.focus()
    assert namen(win) == ["Desktop", "Documents", "mission.txt", "readme.txt"] and win.get_by_role("textbox", name="Name").count() == 0


def test_het_menu_met_de_menutoets_hoort_bij_de_naam(tab):
    """Bij de menutoets of Shift+F10 geeft een browser geen bruikbare plek mee."""
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    naam = win.get_by_role("button", name="mission.txt", exact=True)
    naam.focus()
    naam.evaluate("(e) => e.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }))")
    m, n = pg.locator(".os-menu").bounding_box(), naam.bounding_box()
    assert abs(m["x"] - n["x"]) < 4 and 0 <= m["y"] - (n["y"] + n["height"]) < 12
    pg.keyboard.press("Escape")
    assert pg.evaluate(ACTIEF) == "mission.txt"


def test_de_menutoets_werkt_na_een_aanraking_elke_keer(tab):
    """Een tablet met een toetsenbord eraan: na een tik opende de menutoets het menu maar een keer, tot je weer tikte."""
    t = tab(1024, 768, touch=True)
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="Preview pane").tap()
    win.get_by_role("button", name="mission.txt", exact=True).focus()
    for keer in range(3):
        pg.keyboard.press("Shift+F10")
        pg.wait_for_timeout(100)
        assert pg.locator(".os-menu").count() == 1, f"keer {keer + 1}"
        pg.keyboard.press("Escape")
        assert pg.locator(".os-menu").count() == 0


def test_open_in_terminal_run_in_terminal_en_het_pad_kopieren(tab):
    t = tab(permissions=["clipboard-read", "clipboard-write"])
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir '~/Documents/my case'")
    win = t.app("Files")
    plek(win, "Documents")
    menu(win, "my case")
    pg.get_by_role("menuitem", name="Copy path").click()
    pg.get_by_text("Copied ~/Documents/my case").wait_for()
    assert pg.evaluate("() => navigator.clipboard.readText()") == "~/Documents/my case"
    menu(win, "my case")
    pg.get_by_role("menuitem", name="Open in Terminal").click()
    term = t.win("terminal")
    assert '$ cd "~/Documents/my case"' in term.inner_text()
    assert "/users/operator/home/Documents/my case" in t.term("pwd")
    t.app("Files")
    plek(win, "Projects")
    win.locator(".os-files-naam", has_text="examples").dblclick()
    menu(win, "help_demo.py")
    pg.get_by_role("menuitem", name="Run in Terminal").click()
    wacht(t, lambda: "$ run /projects/examples/help_demo.py" in term.inner_text() and "PID" in term.inner_text())


def test_properties_zegt_wat_de_vm_weet(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="readme.txt", exact=True).focus()
    pg.keyboard.press("Alt+Enter")
    paneel = pg.get_by_role("dialog", name="Properties of readme.txt")
    tekst = " ".join(paneel.inner_text().split())
    for deel in ("Type Text", "Where ~", "Size 244 B", "Modified 1 December 2026 at", "Owner system", "Saving Only kept in this tab.", "Who can see this You, and no other player."):
        assert deel in tekst, deel
    pg.keyboard.press("Escape")
    assert paneel.count() == 0 and pg.evaluate(ACTIEF) == "readme.txt"
    menu(win, "Desktop")
    pg.get_by_role("menuitem", name="Properties").click()
    paneel = pg.get_by_role("dialog", name="Properties of Desktop")
    assert "Contains" in paneel.inner_text() and " files, " in paneel.inner_text()
    paneel.get_by_role("button", name="Close properties").click()
    assert paneel.count() == 0


# --------------------------------------------------------------------------- #
# Tabs, het pad en terug
# --------------------------------------------------------------------------- #
def test_elke_tab_heeft_zijn_eigen_map_en_geschiedenis(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    strook = win.get_by_role("navigation", name="Open folders")
    knoppen = lambda: [k.strip() for k in strook.locator("li > button:first-child").all_inner_texts()]
    assert knoppen() == ["Home"] and strook.get_by_role("button", name="Close").count() == 0, "een enkele tab sluit je niet"
    menu(win, "Documents")
    pg.get_by_role("menuitem", name="Open in new tab").click()
    assert knoppen() == ["Home", "Documents"] and namen(win) == ["shortcuts.txt"]
    assert win.get_by_role("button", name="Previous folder").is_disabled(), "een nieuwe tab begint opnieuw"
    plek(win, "Projects")
    strook.get_by_role("button", name="Home", exact=True).click()
    assert namen(win)[0] == "Desktop" and strook.locator("[aria-current=page]").inner_text().strip() == "Home"
    strook.get_by_role("button", name="projects", exact=True).click()
    win.get_by_role("button", name="Previous folder").click()
    assert knoppen() == ["Home", "Documents"]
    strook.get_by_role("button", name="Close Documents").click()
    assert knoppen() == ["Home"] and namen(win)[0] == "Desktop"
    for _ in range(9):
        strook.get_by_role("button", name="New tab").click()
    assert len(knoppen()) == 8 and "8 folders open" in pg.locator(".os-toast").last.inner_text()


def test_een_pad_typen_gaat_ernaartoe_of_blijft_waar_je_was(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    typ = lambda: (win.get_by_role("button", name="Type a path").click(), win.get_by_role("textbox", name="Path"))[1]
    veld = typ()
    assert veld.input_value() == "~"
    veld.fill("/projects/nope")
    pg.keyboard.press("Enter")
    pg.get_by_text("There is nothing at /projects/nope.").wait_for()
    assert veld.is_visible() and namen(win)[0] == "Desktop"
    veld.fill("/projects/scripts/menu.py")
    pg.keyboard.press("Enter")
    assert win.locator(".os-kruimels").inner_text().split() == ["Bucky", "VM", "projects", "scripts"] and win.locator(".is-gekozen").inner_text().startswith("menu.py")
    typ().press("Escape")
    assert win.locator(".os-kruimels").is_visible() and pg.evaluate(ACTIEF) == "Type a path"


def test_terug_naar_boven_wijst_aan_waar_je_vandaan_komt(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    plek(win, "Projects")
    win.locator(".os-files-naam", has_text="reports").dblclick()
    assert win.get_by_text("This folder is empty.").first.is_visible()
    win.get_by_role("button", name="Parent folder").click()
    assert win.locator(".is-gekozen").inner_text().startswith("reports")
    win.get_by_role("button", name="reports", exact=True).focus()
    pg.keyboard.press("Backspace")
    assert win.locator(".is-gekozen").inner_text().startswith("projects") and pg.evaluate(ACTIEF) == "projects"


# --------------------------------------------------------------------------- #
# Toetsen en focus
# --------------------------------------------------------------------------- #
def test_pijltjes_lopen_langs_de_rijen_en_tab_gaat_er_een_keer_langs(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    plek(win, "Projects")
    assert win.locator(".os-files-lijst [data-pad][tabindex='0']").count() == 1
    win.locator(".os-files-naam").first.focus()
    ruimte = win.locator(".os-files-naam").first.evaluate("e => e.firstChild.getBoundingClientRect().x - e.getBoundingClientRect().x")
    assert ruimte >= 4, "de focusrand loopt niet over de eerste letter"
    pg.keyboard.press("ArrowDown")
    pg.keyboard.press("ArrowDown")
    assert pg.evaluate(ACTIEF) == "examples" and win.locator(".is-gekozen").inner_text().startswith("examples")
    pg.keyboard.press("End")
    assert pg.evaluate(ACTIEF) == "README.md"
    pg.keyboard.press("ArrowDown")
    assert pg.evaluate(ACTIEF) == "README.md", "onderaan blijft hij staan"
    pg.keyboard.press("Tab")
    assert pg.evaluate(ACTIEF) == "More for README.md"
    pg.keyboard.press("Tab")
    assert not pg.evaluate("() => !!document.activeElement.closest('.os-files-lijst')"), "een tab verder ben je de lijst uit"
    pg.keyboard.press("Shift+Tab")
    pg.keyboard.press("Shift+Tab")
    assert pg.evaluate(ACTIEF) == "README.md"
    kies(win, "View", "Tiles")
    win.locator(".os-files-naam").first.focus()
    pg.keyboard.press("ArrowRight")
    assert pg.evaluate(ACTIEF) == "data"
    pg.keyboard.press("ArrowDown")
    onder = win.locator(".os-files-rij").nth(1).bounding_box()
    nu = win.locator(".is-gekozen").bounding_box()
    assert nu["y"] > onder["y"] and abs(nu["x"] - onder["x"]) < 2 or nu["y"] == onder["y"]


def test_spatie_opent_een_groot_voorbeeld_en_enter_opent(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.get_by_role("button", name="readme.txt", exact=True).focus()
    pg.keyboard.press("Space")
    kijk = win.locator("aside")
    lijf, groot = win.locator(".os-files").bounding_box(), kijk.bounding_box()
    assert abs(groot["width"] - lijf["width"]) < 2 and "Welcome operator." in kijk.inner_text()
    assert pg.evaluate(ACTIEF) == "Close preview"
    pg.keyboard.press("Tab")
    pg.keyboard.press("Tab")
    pg.keyboard.press("Tab")
    assert not pg.evaluate("() => !!document.activeElement.closest('.os-files-lijst, .os-files-balk')"), "wat eronder ligt doet niet mee"
    kijk.get_by_role("button", name="Close preview").focus()
    pg.keyboard.press("Space")
    assert kijk.bounding_box()["width"] < lijf["width"] / 2 and pg.evaluate(ACTIEF) == "readme.txt"
    assert t.win("buckycode").count() == 0
    pg.keyboard.press("Enter")
    t.win("buckycode").wait_for()


def test_de_focus_en_een_open_menu_blijven_als_een_ander_apparaat_iets_bewaart(tab):
    t = tab()
    pg = t.bewaar()
    telefoon = tab(390, 844, touch=True, bij=t)
    telefoon.binnen()
    telefoon.app("Terminal")
    win = t.app("Files")
    rij = win.get_by_role("button", name="readme.txt", exact=True)
    rij.click()
    win.get_by_role("button", name="More for readme.txt").click()
    bij_de_server = lambda: {r["path"] for r in t.stand.wereld.kluis(t.stand.gebruiker)["rijen"].values()}
    for n, nieuw in enumerate(("a-first.txt", "b-second.txt"), 1):
        telefoon.term(f"echo hello > ~/{nieuw}")
        wacht(telefoon, lambda: f"~/{nieuw}" in bij_de_server())
        pg.evaluate(TERUG, n)
        wacht(t, lambda: nieuw in namen(win))
        if n == 1:
            assert pg.locator(".os-menu").count() == 1, "het menu bleef open"
            pg.keyboard.press("Escape")
            assert pg.evaluate(ACTIEF) == "More for readme.txt"
            rij.focus()
    assert pg.evaluate(ACTIEF) == "readme.txt" and win.locator(".is-gekozen").inner_text().startswith("readme.txt")


def test_na_verwijderen_ga_je_verder_bij_de_volgende(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/Documents/a.txt", "touch ~/Documents/b.txt", "touch ~/Documents/c.txt")
    win = t.app("Files")
    plek(win, "Documents")
    win.get_by_role("button", name="b.txt", exact=True).focus()
    pg.keyboard.press("Delete")
    assert pg.evaluate(ACTIEF) == "c.txt" and "b.txt" not in namen(win)
    pg.locator(".os-toast").get_by_role("button", name="Undo").click()
    win.get_by_role("button", name="b.txt", exact=True).wait_for()


def test_undo_in_een_volle_vm_zegt_waarom_en_kan_daarna_nog_eens(tab):
    """Review V-1, K2: van de 50 bestanden kwamen er 9 terug, Files zei dat de map weg was, en Undo was op."""
    t = tab()
    pg = t.binnen()
    script(t, "for i in range(50):", '  files.write("~/Documents/werk/f" + str(i) + ".txt", str(i))')
    for naam, doe in (("vol", 'files.write("/vol/w" + str(i), "")'), ("leeg", 'files.delete("/vol/w" + str(i))')):
        t.term(f"echo 'for i in range(42):' > ~/{naam}.py", f"echo '  {doe}' >> ~/{naam}.py")
    script(t, "for i in range(1000):", '  files.write("/vol/v" + str(i), "")')
    assert "the disk is full" in t.term()
    klaar = lambda: pg.wait_for_function("() => document.querySelector('.os-term-ps').innerText.trim().endsWith('$')", timeout=30000)
    win = t.app("Files")
    plek(win, "Documents")
    win.get_by_role("button", name="werk", exact=True).focus()
    pg.keyboard.press("Delete")
    t.app("Terminal")
    t.term("run ~/vol.py")
    klaar()
    pg.locator(".os-toast").get_by_role("button", name="Undo").first.click()
    mis = pg.locator(".os-toast", has_text="full")
    mis.wait_for()
    assert t.term("clear", "ls ~/Documents").split()[-1] == "shortcuts.txt", "er staat een half teruggezette map"
    t.term("run ~/leeg.py")
    klaar()
    mis.get_by_role("button", name="Undo").click()
    wacht(t, lambda: t.term("clear", "ls ~/Documents/werk").count(".txt") == 50)


def test_een_andere_naam_is_geen_andere_datum(tab):
    """Review V-1, K3: na hernoemen of Undo stond alles op vandaag, ook wat er in de map zat."""
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    plek(win, "Projects")
    datum = lambda naam: win.locator(".os-files-rij", has=pg.get_by_role("button", name=naam, exact=True)).locator("td").first.inner_text().strip()
    assert datum("scripts") == datum("README.md") == "01 Dec"
    win.get_by_role("button", name="scripts", exact=True).focus()
    pg.keyboard.press("F2")
    win.get_by_role("textbox", name="Name").fill("tools")
    pg.keyboard.press("Enter")
    assert datum("tools") == "01 Dec"
    win.get_by_role("button", name="README.md", exact=True).click()
    pg.keyboard.press("Delete")
    pg.locator(".os-toast", has_text="Moved README.md to the Trash.").get_by_role("button", name="Undo").click()
    win.get_by_role("button", name="README.md", exact=True).wait_for()
    assert datum("README.md") == "01 Dec"
    kies(win, "Filter", "Modified today")
    assert namen(win) == []


def test_heel_veel_mappen_vullen_de_zijbalk_niet(tab):
    """Review V-1, K5: met 500 mappen in Bucky VM kwamen er 510 knoppen in de zijbalk en stond de pagina een halve seconde stil."""
    t = tab()
    t.binnen()
    win = t.app("Files")
    plekken = win.get_by_role("navigation", name="Places")
    vooraf = plekken.get_by_role("button").count()
    script(t, "for i in range(80):", '  files.mkdir("/a" + str(100 + i))')
    t.app("Files")
    plekken.get_by_text("and 50 more in Bucky VM").wait_for()
    knoppen = [k.strip() for k in plekken.get_by_role("button").all_inner_texts()]
    assert len(knoppen) == vooraf + 30 and {"A100", "A129", "Targets", "System"} <= set(knoppen) and knoppen[-1] == "Bucky VM"
    plek(win, "Bucky VM")
    assert len([n for n in namen(win) if n.startswith("a1")]) == 80, "in de map zelf staan ze allemaal"


# --------------------------------------------------------------------------- #
# Het voorbeeld
# --------------------------------------------------------------------------- #
def test_json_staat_ingesprongen_en_een_lang_nummer_blijft_heel(tab):
    t = tab()
    t.binnen()
    script(t, 'files.write("~/user.json", "{\\"id\\":123456789012345678901,\\"tags\\":[\\"a\\",\\"b\\"]}")')
    win = t.app("Files")
    win.get_by_role("button", name="user.json", exact=True).click()
    tekst = win.get_by_role("group", name="Contents").inner_text()
    assert '{\n  "id": 123456789012345678901,\n  "tags": [\n    "a",' in tekst
    assert "JSON" in win.locator("aside dl").inner_text()


def test_een_opsomming_in_markdown_leest_gewoon_door(tab):
    """De stijl voor de namen in een map gold ook voor een opsomming in een bestand: elk stukje zin kwam in een eigen kolom van een paar letters."""
    t = tab(1440, 900)
    pg = t.binnen()
    win = t.app("Files")
    plek(win, "Projects")
    rij = win.get_by_role("button", name="README.md", exact=True)
    rij.click()
    for groot in (False, True):
        if groot:
            rij.focus()
            pg.keyboard.press("Space")
        punten = win.get_by_role("group", name="Contents").get_by_role("listitem")
        assert punten.count() > 1 and punten.first.locator("strong").inner_text() == "examples/"
        assert punten.first.evaluate("(e) => getComputedStyle(e).display") == "list-item"
        assert punten.first.locator("strong").bounding_box()["height"] < 30, "een kort woord staat op een regel"
    win.get_by_role("button", name="Close preview").click()
    # De namen in een map houden hun teken ervoor.
    win.get_by_role("button", name="scripts", exact=True).click()
    naam = win.get_by_role("group", name="Contents").get_by_role("listitem").first
    teken, tekst = naam.locator("svg").bounding_box(), naam.locator("span").bounding_box()
    assert teken["x"] + teken["width"] < tekst["x"] and abs(teken["y"] + teken["height"] / 2 - tekst["y"] - tekst["height"] / 2) < 3


def test_een_heel_lang_bestand_toont_alleen_het_begin(tab):
    t = tab()
    pg = t.binnen()
    script(t, 'files.write("~/lang.txt", "regel vol tekst " * 60000)')
    win = t.app("Files")
    begin = time.monotonic()
    win.get_by_role("button", name="lang.txt", exact=True).click()
    win.get_by_text("This file is long. Here are the first 200 thousand characters.").wait_for()
    assert time.monotonic() - begin < 5
    assert pg.evaluate("() => document.querySelector('.os-kijk-inhoud pre').textContent.length") == 200000


def test_een_naam_of_een_bestand_wordt_nooit_opmaak(tab):
    """U63: een script kan een bestand elke naam geven. Nergens in Files mag dat HTML worden: rij, tegel, treffer, pad, tab, voorbeeld, menu, melding."""
    t = tab()
    pg = t.binnen()
    pg.evaluate("() => { window.__raak = 0; }")
    boos = "<img src=x onerror=window.__raak=1>"
    script(t, f'files.mkdir("~/Documents/{boos}")', f'files.write("~/Documents/{boos}.md", "# kop\\n{boos}\\n[klik](javascript:window.__raak=1) <script>window.__raak=1</script>")')
    win = t.app("Files")
    plek(win, "Documents")
    wacht(t, lambda: len(namen(win)) == 3)
    assert boos in namen(win)
    win.get_by_role("button", name=f"{boos}.md", exact=True).click()
    win.get_by_role("group", name="Contents").wait_for()
    for vorm in ("Tiles", "List", "Details"):
        kies(win, "View", vorm)
    win.get_by_role("searchbox").fill("<img")
    win.get_by_text("2 results.").wait_for()
    menu(win, f"{boos}.md")
    pg.get_by_role("menuitem", name="Properties").click()
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="Clear search").click()
    menu(win, boos)
    pg.get_by_role("menuitem", name="Open in new tab").click()
    assert boos in win.locator(".os-kruimels").inner_text()
    win.get_by_role("button", name="Parent folder").click()
    menu(win, f"{boos}.md")
    pg.get_by_role("menuitem", name="Move to Trash").click()
    plek(win, "Trash")
    assert namen(win) == [f"{boos}.md"]
    win.get_by_role("button", name=f"{boos}.md", exact=True).click()
    win.get_by_role("group", name="Contents").wait_for()
    pg.wait_for_timeout(200)
    assert pg.evaluate("() => [window.__raak, document.querySelectorAll('.os-files img, .os-toast img, .os-paneel img, .os-files a[href^=javascript]').length]") == [0, 0]


#: Namen die op elk gewoon object van JavaScript al iets zijn. Zoekt de VM een naam van de speler op in zo'n object, dan gaat het mis.
VAN_JS = ("constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "__defineGetter__")


def test_een_naam_uit_javascript_is_gewoon_een_naam(tab):
    """Review V-1, K1: na een map met de naam constructor tekende Files niets meer, en kon je hem ook niet meer openen."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term(*[f"mkdir /{n} ~/Documents/{n}" for n in VAN_JS], *[f"echo {n} > ~/Documents/a.{n}" for n in VAN_JS])
    win = t.app("Files")
    plekken = [k.strip() for k in win.get_by_role("navigation", name="Places").get_by_role("button").all_inner_texts()]
    for n in VAN_JS:
        naam = n[0].upper() + n[1:]
        assert naam in plekken
        plek(win, naam)
        assert win.locator(".os-kruimels").inner_text().split() == ["Bucky", "VM", n] and namen(win) == []
    plek(win, "Documents")
    assert set(VAN_JS) | {f"a.{n}" for n in VAN_JS} | {"shortcuts.txt"} == set(namen(win))
    for vorm in ("Tiles", "List", "Details"):
        kies(win, "View", vorm)
    for n in VAN_JS:
        assert menu(win, f"a.{n}") == ["Open", "Preview", "Cut", "Copy", "Rename", "Move to...", "Move to Trash", "Copy path", "Properties"], "geen script, dus geen Run"
        pg.get_by_role("menuitem", name="Properties").click()
        assert "Type File" in " ".join(pg.get_by_role("dialog", name=f"Properties of a.{n}").inner_text().split())
        pg.keyboard.press("Escape")
        assert win.get_by_role("group", name="Contents").inner_text().strip() == n
        assert menu(win, n)[0] == "Open"
        pg.get_by_role("menuitem", name="Open", exact=True).click()
        assert win.locator(".os-kruimels").inner_text().split()[-1] == n
        plek(win, "Documents")
    assert "command not found" in t.term(*VAN_JS), "ook als opdracht is het geen bestaande"


# --------------------------------------------------------------------------- #
# Veel bestanden
# --------------------------------------------------------------------------- #
STIL = "() => { window.__stil = 0; let v = performance.now(); window.__klok = setInterval(() => { const n = performance.now(); window.__stil = Math.max(window.__stil, n - v); v = n; }, 5); }"
#: Een vast stuk werk in dezelfde pagina: 850 rijen neerzetten en opmeten. Op een rustige laptop kost dat 75 ms. Is de laptop druk, dan duurt dit
#: net zo goed langer.
IJK = """() => { const t = performance.now(); const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;left:-2000px;width:900px';
  for (let i = 0; i < 850; i += 1) {
    const r = d.appendChild(document.createElement('div')); r.style.cssText = 'display:grid;grid-template-columns:3fr 1fr 1fr 1fr';
    for (const x of [`note-${i}.txt`, '120 B', 'Text', '24 Dec 2026']) r.appendChild(document.createElement('span')).textContent = x; }
  document.body.append(d); d.getBoundingClientRect(); d.remove(); return performance.now() - t; }"""


#: Hoeveel rijen er per keer in de lijst komen. Dat hangt niet af van hoe druk de laptop is.
TEL = """() => { window.__per = []; const rijen = (n) => (n.nodeType !== 1 ? 0 : n.matches('[data-rij]') ? 1 : n.querySelectorAll('[data-rij]').length);
  new MutationObserver((l) => { const n = l.flatMap((m) => [...m.addedNodes]).reduce((s, x) => s + rijen(x), 0); if (n) window.__per.push(n); })
    .observe(document.querySelector('.os-files-lijst'), { childList: true, subtree: true }); }"""


def map_met(t, n):
    """Files staat open in Documents, met `n` bestanden: note-0.txt en verder, en shortcuts.txt van de VM zelf."""
    win = t.app("Files")
    plek(win, "Documents")
    script(t, f"for i in range({n}):", '  files.write("~/Documents/note-" + str(i) + ".txt", "tekst " * 20)')
    t.app("Files")
    wacht(t, lambda: f"{n + 1} items." in win.locator(".os-files-voet").inner_text(), 20)
    wacht(t, lambda: win.locator(".os-files-rij").count() == n + 1)
    return win


def in_beeld(win, rij):
    """Staat deze rij in het stuk van de lijst dat je nu ziet?"""
    vak, r = win.locator(".os-files-lijst").bounding_box(), win.locator(rij).bounding_box()
    return r["y"] >= vak["y"] - 1 and r["y"] + r["height"] <= vak["y"] + vak["height"] + 1


def test_een_grote_map_komt_in_stukken_en_komt_helemaal_af(tab):
    """850 rijen in een keer neerzetten hield de pagina een of twee seconden vast, bij elke andere weergave of volgorde."""
    t = tab()
    pg = t.binnen()
    win = map_met(t, 130)
    goed = [f"note-{i}.txt" for i in range(130)] + ["shortcuts.txt"]
    assert namen(win) == goed
    pg.evaluate(TEL)
    for knop, keuze in (("View", "Tiles"), ("View", "List"), ("View", "Details"), ("Sort by", "Z to A")):
        pg.evaluate("() => { window.__per.length = 0; }")
        kies(win, knop, keuze)
        wacht(t, lambda: pg.evaluate("() => window.__per.reduce((a, b) => a + b, 0)") >= 130)
        per = pg.evaluate("() => window.__per")
        assert max(per) <= 40 and sum(per) <= 131, f"{keuze}: {per}"
        assert namen(win) == (goed[::-1] if keuze == "Z to A" else goed), keuze
    # Wie meteen naar het eind gaat, wacht niet tot de rest er is.
    pg.get_by_role("button", name="View: Details").click()
    uit = pg.evaluate("""() => { [...document.querySelectorAll('.os-menu [role=menuitemradio]')].find((b) => b.textContent.trim() === 'List').click();
      const eerst = document.querySelectorAll('.os-files-rij').length; const n = document.querySelector('.os-files-naam'); n.focus();
      n.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      return [eerst, document.activeElement.textContent, document.querySelectorAll('.os-files-rij').length]; }""")
    assert uit == [40, "note-0.txt", 131] and in_beeld(win, ".is-gekozen")
    pg.wait_for_timeout(200)
    assert namen(win) == goed[::-1]


def test_wat_al_goed_staat_blijft_staan(tab):
    """Ging er bovenaan een rij uit, dan werden alle rijen eronder een voor een verplaatst."""
    t = tab()
    pg = t.binnen()
    win = map_met(t, 60)
    pg.evaluate(TEL)
    erbij = lambda: pg.evaluate("() => { const n = window.__per.reduce((a, b) => a + b, 0); window.__per.length = 0; return n; }")
    win.get_by_role("button", name="note-0.txt", exact=True).focus()
    pg.keyboard.press("F2")
    pg.keyboard.press("Escape")
    assert erbij() <= 1 and pg.evaluate(ACTIEF) == "note-0.txt"
    pg.keyboard.press("F2")
    win.get_by_role("textbox", name="Name").fill("zz.txt")
    pg.keyboard.press("Enter")
    assert erbij() <= 1 and pg.evaluate(ACTIEF) == "zz.txt" and namen(win)[-1] == "zz.txt"
    kies(win, "Sort by", "Size")
    assert erbij() <= 2 and namen(win)[0] == "shortcuts.txt", "alleen het grootste bestand gaat naar boven"
    kies(win, "Sort by", "Name")
    assert erbij() <= 2 and namen(win)[0] == "note-1.txt" and namen(win)[-2:] == ["shortcuts.txt", "zz.txt"]


def test_zoeken_en_een_andere_weergave_beginnen_bovenaan(tab):
    t = tab()
    pg = t.binnen()
    win = map_met(t, 60)
    lijst = win.locator(".os-files-lijst")
    lijst.evaluate("(e) => { e.scrollTop = 9999; }")
    win.get_by_role("searchbox").fill("note")
    win.get_by_text("60 results.").wait_for()
    assert lijst.evaluate("(e) => e.scrollTop") == 0, "het beste staat bovenaan"
    lijst.evaluate("(e) => { e.scrollTop = 9999; }")
    pg.keyboard.press("Escape")
    assert lijst.evaluate("(e) => e.scrollTop") == 0
    # Is er iets gekozen, dan zie je dat.
    win.get_by_role("button", name="note-55.txt", exact=True).click()
    for keuze in ("Tiles", "List"):
        kies(win, "View", keuze)
        assert in_beeld(win, ".is-gekozen"), keuze


def test_wie_een_naam_typt_houdt_de_focus_als_een_ander_apparaat_iets_bewaart(tab):
    """Een bestand erboven dat naar onderen ging, nam de rij waarin je typte mee: dan was je de focus kwijt."""
    t = tab()
    t.mag_opslaan = {APPARAAT}      # de volgorde die hij kiest
    pg = t.bewaar()
    telefoon = tab(390, 844, touch=True, bij=t)
    telefoon.binnen()
    telefoon.app("Terminal")
    telefoon.term("echo a > ~/a.txt", "echo b > ~/b.txt", "echo c > ~/c.txt")
    bij_de_server = lambda: {r["path"]: r["content"] for r in t.stand.wereld.kluis(t.stand.gebruiker)["rijen"].values()}
    wacht(telefoon, lambda: "~/c.txt" in bij_de_server())
    win = t.app("Files")
    pg.evaluate(TERUG, 1)
    wacht(t, lambda: "c.txt" in namen(win))
    kies(win, "Sort by", "Modified")
    kies(win, "Sort by", "Oldest first")
    assert namen(win)[-3:] == ["a.txt", "b.txt", "c.txt"]
    win.get_by_role("button", name="b.txt", exact=True).focus()
    pg.keyboard.press("F2")
    pg.keyboard.type("halfway")
    telefoon.term("echo changed > ~/a.txt")
    wacht(telefoon, lambda: "changed" in bij_de_server()["~/a.txt"])
    pg.evaluate(TERUG, 2)
    wacht(t, lambda: namen(win)[-1] == "a.txt")
    assert pg.evaluate(ACTIEF) == "Name" and win.get_by_role("textbox", name="Name").input_value() == "halfway"
    pg.keyboard.type(".txt")
    pg.keyboard.press("Enter")
    wacht(t, lambda: "halfway.txt" in namen(win) and "b.txt" not in namen(win))


def test_een_map_met_850_bestanden_blijft_vlot(tab):
    t = tab()
    pg = t.binnen()
    win = map_met(t, 850)
    assert namen(win)[:4] == ["note-0.txt", "note-1.txt", "note-2.txt", "note-3.txt"], "note-2 voor note-10"
    ijk = lambda: min(pg.evaluate(IJK) for _ in range(3))
    keer = []
    for _ in range(3):      # een enkele meting zegt op een drukke laptop niets: echt traag is elke keer traag
        voor = ijk()
        pg.evaluate(STIL)
        kies(win, "Sort by", "Size")
        kies(win, "View", "Tiles")
        win.get_by_role("searchbox").fill("note-84")
        win.get_by_text("11 results.").wait_for()
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(100)
        stil = pg.evaluate("() => { clearInterval(window.__klok); return window.__stil; }")
        keer.append(round(2 * stil / (voor + ijk()), 1))
        kies(win, "View", "Details")
        kies(win, "Sort by", "Name")
    assert min(keer) < 12, f"zo lang stond de pagina stil, in keren het vaste stuk werk (12 is op een rustige laptop 900 ms): {keer}"


# --------------------------------------------------------------------------- #
# Met een vinger, en in een smal venster
# --------------------------------------------------------------------------- #
def vinger(pg):
    """Een echte vinger, via Chromium zelf: `raak("touchStart", x, y)`, `raak("touchMove", x, y)`, `raak("touchEnd")`."""
    cdp = pg.context.new_cdp_session(pg)
    return lambda soort, x=None, y=None: cdp.send("Input.dispatchTouchEvent", {"type": soort, "touchPoints": [] if x is None else [{"x": x, "y": y}]})


def test_vasthouden_opent_het_menu_en_niet_het_bestand(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Files")
    r = win.get_by_role("button", name="readme.txt", exact=True).bounding_box()
    x, y = r["x"] + 40, r["y"] + r["height"] / 2
    raak = vinger(pg)
    raak("touchStart", x, y)
    pg.locator(".os-menu").wait_for(timeout=1500)
    raak("touchEnd")
    pg.wait_for_timeout(300)
    assert pg.locator(".os-menu").count() == 1 and t.win("buckycode").count() == 0, "loslaten kiest niets"
    assert "Open in new tab" not in pg.locator(".os-menu").inner_text()
    pg.get_by_role("menuitem", name="Properties").tap()
    pg.get_by_role("dialog", name="Properties of readme.txt").wait_for()
    pg.get_by_role("button", name="Close properties").tap()
    # Schuiven is geen vasthouden.
    raak("touchStart", x, y)
    raak("touchMove", x, y - 40)
    pg.wait_for_timeout(700)
    assert pg.locator(".os-menu").count() == 0
    raak("touchEnd")
    # En een gewone tik opent.
    win.get_by_role("button", name="readme.txt", exact=True).tap()
    t.win("buckycode").wait_for()


def test_op_een_telefoon_zitten_de_plekken_en_het_zoeken_achter_een_knop(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Files")
    assert not win.get_by_role("navigation", name="Open folders").is_visible(), "geen tabs op een telefoon"
    knop = win.get_by_role("button", name="Locations")
    knop.click()
    assert knop.get_attribute("aria-expanded") == "true"
    win.get_by_role("navigation", name="Places").get_by_role("button", name="Projects").click()
    assert knop.get_attribute("aria-expanded") == "false" and "Folder, 01 Dec" in win.locator(".os-files-rij").first.inner_text()
    win.get_by_role("button", name="scripts", exact=True).tap()
    plek(win, "Home")
    knop.click()
    recent = win.get_by_role("navigation", name="Places")
    assert recent.get_by_role("heading").all_inner_texts() == ["Recent", "Quick access", "This VM"]
    recent.get_by_role("button", name="scripts", exact=True).click()
    assert "menu.py" in namen(win)
    win.get_by_role("button", name="Search", exact=True).click()
    assert pg.evaluate(ACTIEF) == "Search this folder"
    pg.keyboard.type("menu")
    win.get_by_text("1 result.").or_(win.get_by_text("2 results.")).first.wait_for()
    assert doelen_te_klein(pg, 44) == []
    win.get_by_role("button", name="Clear search").click()
    assert pg.evaluate(ACTIEF) == "Search" and "menu.py" in namen(win)
    menu_ = win.get_by_role("button", name="More for menu.py")
    menu_.click()
    pg.get_by_role("menuitem", name="Preview").click()
    assert win.locator("aside").bounding_box()["width"] == 390
    win.get_by_role("button", name="Close preview").click()
    assert not win.locator("aside").is_visible()


def test_op_een_telefoon_op_zijn_kant_blijft_er_een_lijst_over(tab):
    """Breed genoeg voor plekken, tabs en een voorbeeld, maar niet hoog genoeg: dan bleef er een halve rij over."""
    t = tab(844, 390, touch=True)
    pg = t.binnen()
    win = t.app("Files")
    lijst = win.locator(".os-files-lijst").bounding_box()
    assert lijst["height"] > 170 and lijst["width"] == 844
    assert not win.get_by_role("navigation", name="Open folders").is_visible() and not win.locator("aside").is_visible()
    assert win.get_by_role("columnheader").all_inner_texts()[:4] == ["Name", "Modified", "Type", "Size"], "er is breedte genoeg voor de kolommen"
    pg.set_viewport_size({"width": 390, "height": 844})
    pg.wait_for_function("() => document.querySelector('.os-files-lijst').clientWidth === 390")
    assert [k.strip() for k in win.get_by_role("columnheader").all_inner_texts()] == ["Name", "More"]


def test_een_nieuw_venster_laat_de_pictogrammen_vrij_als_dat_kan(tab):
    t = tab(1440, 900)
    pg = t.binnen()
    win = t.app("Files")
    rechts = max(b["x"] + b["width"] for b in (i.bounding_box() for i in pg.locator(".os-icons > li").all()))
    assert rechts > 200, "twee rijen pictogrammen"
    assert win.bounding_box()["x"] >= rechts and win.bounding_box()["x"] + win.bounding_box()["width"] <= 1440
    assert win.get_by_role("navigation", name="Places").evaluate("(e) => e.scrollHeight <= e.clientHeight"), "alle plekken zijn te zien zonder schuiven"
    plek(win, "Bucky VM")
    assert win.locator(".os-title").inner_text().split() == ["Files", "Bucky", "VM"]


#: Teksten die door elkaar heen staan, per rij of balk: [tekst, tekst]. En of het voorbeeld door de voetregel heen loopt.
OVER_ELKAAR = """() => { const uit = [], n = 2;
  const vak = (e) => { const r = document.createRange(); r.selectNodeContents(e); const a = r.getBoundingClientRect(), b = e.getBoundingClientRect();
    return { l: Math.max(a.left, b.left), r: Math.min(a.right, b.right), t: Math.max(a.top, b.top), b: Math.min(a.bottom, b.bottom), e }; };
  for (const bak of document.querySelectorAll('.os-files-rij, .os-files-voet, .os-files-balk, .os-files-tools, .os-files-kijk dl, .os-kijk-kop')) {
    const t = [...bak.querySelectorAll('*')].filter((e) => e.checkVisibility() && !e.children.length && e.textContent.trim() && !e.closest('svg')).map(vak).filter((v) => v.r - v.l > n && v.b - v.t > n);
    t.forEach((a, i) => t.slice(i + 1).forEach((b) => { if (a.l < b.r - n && b.l < a.r - n && a.t < b.b - n && b.t < a.b - n) uit.push([a.e.textContent.slice(0, 40), b.e.textContent.slice(0, 40)]); })); }
  const k = document.querySelector('.os-files:not(.is-kijk) > .os-files-kijk'), v = document.querySelector('.os-files-voet');
  if (k && k.checkVisibility() && k.scrollHeight > k.clientHeight + 1) uit.push(['voorbeeld', 'voet']);
  return uit; }"""


@pytest.mark.parametrize("thema", ["light", "dark"])
@pytest.mark.parametrize("breedte,hoogte", [(320, 640), (390, 844), (844, 390), (600, 900), (768, 1024), (1440, 900)])
def test_elke_stand_past_en_is_te_lezen(tab, breedte, hoogte, thema):
    """Elke weergave, het zoeken, de plekken, een menu, Properties en het grote voorbeeld: niets valt eraf, alles is te raken en te lezen."""
    vinger_ = breedte < 1024
    t = tab(breedte, hoogte, touch=vinger_, thema=thema)
    pg = t.binnen()
    t.app("Terminal")
    t.term("touch ~/Documents/a-rather-long-name-for-a-file-that-does-not-fit-anywhere-x.txt", "mkdir ~/Documents/one/two/three/four")
    win = t.app("Files")
    plek(win, "Documents")
    mis = {}

    def keur(naam):
        fout = {"klein": doelen_te_klein(pg, 44 if vinger_ else 24), "contrast": cm.meet(pg, wortel="#os"), "over elkaar": pg.evaluate(OVER_ELKAAR),
                "breder": pg.evaluate("() => [...document.querySelectorAll('.os-files, .os-files-lijst, .os-files-balk, .os-files-tools')].filter(e => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1).map(e => [e.className, e.scrollWidth, e.clientWidth])")}
        geen_overloop(pg)
        if any(fout.values()):
            mis[naam] = {k: v for k, v in fout.items() if v}

    for vorm in ("List", "Tiles", "Details"):
        kies(win, "View", vorm)
        keur(vorm)
    win.get_by_role("button", name="Filter").click()
    keur("menu")
    pg.get_by_role("menuitemradio", name="Scripts").click()
    keur("filter")
    win.get_by_role("button", name="Show everything").click()
    if win.get_by_role("button", name="Search", exact=True).is_visible():
        win.get_by_role("button", name="Locations").click()
        keur("plekken")
        win.get_by_role("button", name="Locations").click()
        win.get_by_role("button", name="Search", exact=True).click()
    win.get_by_role("searchbox").fill("bucky")
    win.locator(".os-files-voet", has_text="result").wait_for()
    keur("zoeken")
    win.get_by_role("button", name="Clear search").click()
    win.get_by_role("button", name="More for shortcuts.txt").click()
    pg.get_by_role("menuitem", name="Properties").click()
    keur("properties")
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="More for shortcuts.txt").click()
    pg.get_by_role("menuitem", name="Preview").click()
    keur("voorbeeld")
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="New", exact=True).click()
    pg.get_by_role("menuitem", name="New folder").click()
    keur("naam typen")
    pg.keyboard.press("Escape")
    win.get_by_role("button", name="one", exact=True).focus()
    for naam in ("one", "two", "three"):
        win.get_by_role("button", name=naam, exact=True).last.focus()
        pg.keyboard.press("Enter")
    keur("diep")
    assert mis == {}, json.dumps(mis)
