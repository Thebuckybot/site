"""De nieuwe VM in WebKit, de motor van Safari en van elke browser op een iPhone (stap 1a2, 23-12-2026).

Een ronde langs alle apps, van de login tot een verstuurde mail, op een computer en op een telefoon. De andere VM-tests draaien in Chromium;
deze bewaakt alleen dat er niets in zit wat WebKit niet kan. Een echte iPhone vervangt dit niet: het toetsenbord en het aanraken zijn nagebootst.

DRAAIEN:  python -m pytest tests/test_vm_webkit.py -rs     (zonder WebKit van Playwright wordt dit overgeslagen)
"""
from __future__ import annotations

import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_vm_w3 import apparaat, twee_tabs_die_bewaren, wis_alles  # noqa: E402
from vm_hulp import BINNEN, tab  # noqa: E402,F401


@pytest.fixture(scope="module")
def browser():
    """Dezelfde naam als in vm_hulp: `tab` opent zijn tabbladen dan in WebKit."""
    from playwright.sync_api import Error, sync_playwright
    with sync_playwright() as p:
        try:
            b = p.webkit.launch()
        except Error as e:
            pytest.skip(f"WebKit start niet: {str(e).splitlines()[0]}")
        yield b
        b.close()


@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (390, 844)])
def test_alle_apps_werken_in_webkit(tab, breedte, hoogte):
    t = tab(breedte, hoogte, ingelogd=False, touch=breedte < 600, **({"is_mobile": True} if breedte < 600 else {}))
    t.verwacht += ('Viewport argument key "interactive-widget"',)        # een wens in de viewport die WebKit niet kent
    t.avatars()
    pg = t.lock()
    pg.get_by_role("link", name="Sign in with Discord").click()
    pg.get_by_role("button", name=BINNEN).click()
    pg.wait_for_selector("#os[data-stand=desk]")

    assert "readme.txt" in t.app("Files").inner_text()
    t.app("Terminal")
    t.term("echo print(6*7) > ~/x.py", "run ~/x.py")
    pg.wait_for_function("() => /^42$/m.test(document.querySelector('.os-term-uit').innerText)")

    mail = t.app("Mail")
    mail.locator(".os-mail-rij").first.wait_for()
    mail.get_by_role("button", name="New message").click()
    for naam, waarde in (("To", "nova@bucky.net"), ("Subject", "Hello"), ("Message", "From another engine")):
        mail.get_by_role("textbox", name=naam, exact=True).fill(waarde)
    mail.get_by_role("button", name="Send", exact=True).click()
    pg.locator(".os-toast", has_text="Sent to nova@bucky.net.").wait_for()

    code = t.app("BuckyCode")
    code.get_by_label("Text").fill("print('hi')")
    assert code.locator(".os-code-stand").inner_text() == "Unsaved changes"
    t.app("Organization").get_by_text("League table").first.wait_for()
    web = t.app("Browser")
    web.locator("input").first.fill("bucky://leaks")
    pg.keyboard.press("Enter")
    web.get_by_text("Relay 7 credential spill").first.wait_for()
    for naam in ("Mission Hub", "Settings", "Apps"):
        t.app(naam)
    # Niets opgeslagen, geen CSP-melding, geen fout in de console: dat kijkt `tab` na elke test na.


@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (390, 844)])
def test_files_werkt_in_webkit(tab, breedte, hoogte):
    """De weergaven, zoeken, het menu, het voorbeeld en een naam typen. Safari geeft een knop waar je op klikt geen focus, en een iPhone meldt
    vasthouden niet als rechts klikken: allebei zit hier in."""
    telefoon = breedte < 600
    t = tab(breedte, hoogte, touch=telefoon, **({"is_mobile": True} if telefoon else {}))
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/Documents/case", "echo 'the needle' > ~/Documents/case/notes.md")
    win = t.app("Files")
    for vorm in ("Tiles", "List", "Details"):
        win.get_by_role("button", name="View: ").click()
        pg.get_by_role("menuitemradio", name=vorm).click()
        assert win.locator(".os-files-naam").all_inner_texts() == ["Desktop", "Documents", "mission.txt", "readme.txt"]
    if telefoon:
        win.get_by_role("button", name="Search", exact=True).click()
    win.get_by_role("searchbox").fill("needle")
    naam = win.get_by_role("button", name="notes.md", exact=True)
    naam.wait_for()
    assert "the needle" in win.locator(".os-files-rij").inner_text()
    if telefoon:
        r = naam.bounding_box()
        naam.evaluate("(e, [x, y]) => e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch', clientX: x, clientY: y }))", [r["x"] + 30, r["y"] + 10])
        pg.locator(".os-menu").wait_for()
        naam.evaluate("(e) => e.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true, pointerType: 'touch' }))")
    else:
        naam.click(button="right")
    pg.get_by_role("menuitem", name="Show in folder").click()
    assert win.locator(".os-kruimels").inner_text().split() == ["Home", "Documents", "case"]
    win.get_by_role("button", name="More for notes.md").click()
    pg.get_by_role("menuitem", name="Preview").click()
    assert "the needle" in win.get_by_role("group", name="Contents").inner_text()
    win.get_by_role("button", name="Close preview").click()
    win.get_by_role("button", name="More for notes.md").click()
    pg.get_by_role("menuitem", name="Properties").click()
    pg.get_by_role("dialog", name="Properties of notes.md").get_by_role("button", name="Close properties").click()
    win.get_by_role("button", name="New", exact=True).click()
    pg.get_by_role("menuitem", name="New folder").click()
    win.get_by_role("textbox", name="Name").fill("evidence")
    win.get_by_role("button", name="Save").click()
    assert win.locator(".os-files-naam").all_inner_texts() == ["evidence", "notes.md"]


@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (390, 844)])
def test_verplaatsen_en_de_prullenbak_werken_in_webkit(tab, breedte, hoogte):
    """Met vinkjes kiezen, "Move to...", Undo in de melding, terugzetten, en aanvullen in de terminal. Met een muis ook slepen."""
    from playwright.sync_api import expect
    telefoon = breedte < 600
    t = tab(breedte, hoogte, touch=telefoon, **({"is_mobile": True} if telefoon else {}))
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    pg = t.bewaar()
    veld = t.app("Terminal").locator(".os-term-rij input")
    t.term("mkdir ~/w", "touch ~/a.txt ~/b.txt")
    veld.fill("cat mis")
    if telefoon:
        t.win("terminal").get_by_role("button", name="Tab, complete a name").tap()
    else:
        veld.press("Tab")
    expect(veld).to_have_value("cat mission.txt ")
    expect(veld).to_be_focused()                 # anders klapt het toetsenbord van een telefoon dicht
    veld.fill("")
    win = t.app("Files")
    knop = lambda n: win.get_by_role("group", name="Folder tools").get_by_role("button", name=n, exact=True)
    rij = lambda n: win.locator(".os-files-rij", has=pg.get_by_role("button", name=n, exact=True))
    gekozen = lambda: win.locator(".is-gekozen .os-files-naam").all_inner_texts()
    melding = lambda tekst: pg.locator(".os-toast", has_text=tekst)
    knop("Select").click()
    for n in ("a.txt", "b.txt"):
        rij(n).click(position={"x": 60, "y": 16})
    assert gekozen() == ["a.txt", "b.txt"]
    knop("Move to...").click()
    pg.get_by_role("dialog", name="Move 2 items to").get_by_role("button", name="Documents", exact=True).click()
    melding("Moved 2 items to Documents.").get_by_role("button", name="Undo").click()
    melding("2 items are back in Home.").get_by_role("button", name="Dismiss").click()
    assert gekozen() == ["a.txt", "b.txt"]
    if telefoon:
        knop("Select").click()                   # na een verplaatsing staan de vinkjes uit; wat terugkwam is nog gekozen
        knop("Move to Trash").click()
    else:
        a, w = rij("a.txt").bounding_box(), win.get_by_role("navigation", name="Places").get_by_role("button", name="Trash").bounding_box()
        pg.mouse.move(a["x"] + 60, a["y"] + 14)
        pg.mouse.down()
        pg.mouse.move(a["x"] + 80, a["y"] + 20)
        pg.mouse.move(w["x"] + 40, w["y"] + 10, steps=4)
        assert win.locator(".os-files-sleep").inner_text() == "Move 2 items to Trash"
        pg.mouse.up()
    melding("Moved 2 items to the Trash.").get_by_role("button", name="Dismiss").click()
    if telefoon:
        win.get_by_role("button", name="Locations").click()
    win.get_by_role("navigation", name="Places").get_by_role("button", name="Trash", exact=True).click()
    assert win.locator(".os-files-naam").all_inner_texts() == ["a.txt", "b.txt"]
    knop("Select").click()
    knop("Select all").click()
    knop("Restore").click()
    melding("2 items are back in Home.").wait_for()
    assert win.locator(".os-files-naam").count() == 0


@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (390, 844)])
def test_instellingen_in_webkit(tab, breedte, hoogte):
    """Stap 1d: elke pagina, een achtergrond, de dimmer en het zoeken."""
    t = tab(breedte, hoogte, touch=breedte < 600, **({"is_mobile": True} if breedte < 600 else {}))
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    pg = t.binnen()
    for cat in ("account", "personalisation", "display", "system", "apps", "network", "security", "tasks", "about"):
        win = t.settings(cat)
        assert win.locator(".os-set-rij").count() >= 1, cat
    t.settings("personalisation").locator('[data-rij="wallpaper"]').get_by_role("radio", name="Ember", exact=True).check()
    assert pg.locator("#os").get_attribute("data-wp") == "ember"
    win = t.settings("display")
    win.get_by_role("slider", name="Brightness").fill("70")
    assert pg.locator(".os-dimmer").is_visible()
    veld = win.get_by_role("combobox", name="Search settings")
    if not veld.is_visible():
        win.get_by_role("button", name="All settings").click()
    veld.fill("tijdzone")
    veld.press("Enter")
    assert win.locator(".os-set-detail h2").inner_text() == "System"


def test_bewaren_werkt_in_webkit(tab):
    """Op een iPhone: kiezen om te bewaren, iets maken, meteen weg uit de tab, en later staat het er weer."""
    t = tab(390, 844, touch=True, is_mobile=True)
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    pg = t.bewaar()
    t.app("Terminal")
    t.term("echo first > ~/a.txt")
    pg.get_by_role("button", name="Home").first.click()
    t.settings("system").get_by_text("Saved.").wait_for()
    t.app("Terminal")
    t.term("echo second > ~/a.txt")
    pg.goto("about:blank")                       # zonder te wachten: het laatste verzoek gaat mee terwijl de pagina sluit
    pg = t.lock()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    t.app("Terminal")
    assert "second" in t.term("cat ~/a.txt")


def test_een_andere_tab_hoort_in_webkit_dat_alles_gewist_is(tab):
    """Dat er gewist is staat maar heel even in de browser, en is dan weer weg (vm/shell/opslag.js). Ook Safari moet het de andere tab vertellen."""
    t = tab()
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    ander = twee_tabs_die_bewaren(t)
    assert apparaat(t.pg) == {}
    wis_alles(t)
    ander.pg.locator(".os-toast", has_text="deleted on another device").wait_for()
    assert ander.pg.evaluate("() => localStorage.length") == 0


def test_na_delete_met_de_muis_sta_je_op_de_volgende_mail(tab):
    """Safari geeft een knop waar je op klikt geen focus: die gaat naar het venster eromheen, en dan moet de lijst hem terugkrijgen,
    anders doen de pijltjes niets (review MAIL, K6)."""
    t = tab()
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    pg = t.binnen()
    mail = t.app("Mail")
    mail.locator(".os-mail-rij", has_text="A little counter").click()
    mail.locator(".os-mail-blad").get_by_role("heading", name="A little counter").wait_for()
    mail.get_by_role("group", name="Message actions").get_by_role("button", name="Delete", exact=True).click()
    pg.locator(".os-toast", has_text="Moved to Deleted.").wait_for()
    assert pg.evaluate("() => Boolean(document.activeElement.closest('.os-mail-rij'))"), "de rij die op zijn plek kwam"
    voor = pg.evaluate("() => document.activeElement.dataset.id")
    pg.keyboard.press("ArrowDown")
    assert pg.evaluate("() => document.activeElement.dataset.id") != voor
