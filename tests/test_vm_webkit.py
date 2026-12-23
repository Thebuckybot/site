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


def test_bewaren_werkt_in_webkit(tab):
    """Op een iPhone: kiezen om te bewaren, iets maken, meteen weg uit de tab, en later staat het er weer."""
    t = tab(390, 844, touch=True, is_mobile=True)
    t.verwacht += ('Viewport argument key "interactive-widget"',)
    pg = t.bewaar()
    t.app("Terminal")
    t.term("echo first > ~/a.txt")
    pg.get_by_role("button", name="Home").first.click()
    t.app("Settings").get_by_text("Saved.").wait_for()
    t.app("Terminal")
    t.term("echo second > ~/a.txt")
    pg.goto("about:blank")                       # zonder te wachten: het laatste verzoek gaat mee terwijl de pagina sluit
    pg = t.lock()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    t.app("Terminal")
    assert "second" in t.term("cat ~/a.txt")
