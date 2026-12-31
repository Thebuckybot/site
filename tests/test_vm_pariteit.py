"""Alles wat de VM in de arcade kan, kan vm.html ook: de schil, de lijst van apps en de vangrail zelf (fase 1a2).

De lijst staat in vm_pariteit.py. De andere apps: test_vm_bestanden.py (Files,
Terminal, BuckyCode), test_vm_mail.py, test_vm_net.py (Browser) en test_vm_org.py.

DRAAIEN:  python -m pytest tests/test_vm_pariteit.py
"""
from __future__ import annotations

import pathlib
import re
import shutil
import subprocess
import sys
import threading
from urllib.parse import urlsplit

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_pariteit as vp  # noqa: E402
from vm_hulp import BINNEN, SITE, browser, geen_overloop, regel, tab  # noqa: E402,F401


# --------------------------------------------------------------------------- #
# De vangrail
# --------------------------------------------------------------------------- #
@regel("1.10.3")
def test_elke_regel_van_de_lijst_heeft_een_test():
    b = vp.bewijs()
    assert set(b) == set(vp.REGELS), "een test noemt een regel die niet bestaat"
    assert [r for r, tests in b.items() if not tests and r not in vp.ELDERS] == []


@regel("1.10.1")
@pytest.mark.parametrize("naam", ["sandbox_escapes", "xss_surfaces", "warroom_leaks", "phase45b_regression"])
def test_de_nodetests_van_de_vm_blijven_groen(naam):
    node = shutil.which("node")
    assert node
    r = subprocess.run([node, f"{naam}.mjs"], cwd=SITE / "vm" / "tests", capture_output=True, text=True, encoding="utf-8", timeout=180)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-500:]
    assert "FAIL" not in r.stdout


@regel("1.10.2")
def test_de_tests_van_de_arcade_en_de_oude_vm_zijn_er_nog():
    """Ze draaien los; sommige willen een eigen server op 8899. test_arcade_pagina verving de stapeltoets: de vastgezette kaart is weg."""
    for naam in ("test_vm_start", "test_vm_challenges", "test_vm_vensterknoppen", "test_arcade_poort", "test_arcade_pagina"):
        assert (SITE / "tests" / f"{naam}.py").stat().st_size > 1000, naam


@regel("1.9.3")
def test_het_woordspel_en_de_vrije_spellen_blijven_in_de_arcade():
    html = (SITE / "arcade.html").read_text(encoding="utf-8")
    assert 'id="wordle-root"' in html and 'id="minigames"' in html
    # De oude VM is uit de arcade (31-12-2026); in zijn plaats staat de deur naar vm.html.
    assert 'id="bucky-vm-root"' not in html and "data-vm-ingang" in html


# --------------------------------------------------------------------------- #
# Schil en bureaublad
# --------------------------------------------------------------------------- #
@regel("1.1.1")
def test_er_is_een_opstartscherm(tab):
    t = tab()
    gezien = threading.Event()                                    # geen vaste tijd: op een drukke computer is hij dan alweer weg
    t.stand.traag["/api/me"] = lambda: gezien.wait(20)
    pg = t.open()
    assert "Bucky VM" in pg.locator(".os-boot").inner_text()
    gezien.set()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert pg.locator(".os-boot").count() == 0


@regel("1.1.3")
@pytest.mark.parametrize("breedte", [320, 390, 767])
def test_onder_768_werkt_de_vm_gewoon(tab, breedte):
    """De oude VM zei hier "Bucky VM Locked"."""
    t = tab(breedte, 780, touch=True)
    pg = t.binnen()
    assert "Locked" not in pg.locator("#os").inner_text()
    if t.pocket:
        assert pg.locator(".os-icons button").count() >= 11
    for naam in ("Mail", "Terminal"):
        t.app(naam).wait_for()
    geen_overloop(pg)


@regel("1.1.4")
def test_het_bureaublad_is_de_map_desktop(tab):
    t = tab()
    pg = t.binnen()
    icons = pg.locator(".os-icons")
    namen = icons.get_by_role("button").all_inner_texts()
    assert {"Files", "Terminal", "BuckyCode", "Browser", "Mail", "Mission Hub", "Organization", "Settings", "Apps", "projects", "welcome.md"} == {n.strip() for n in namen}
    t.app("Terminal")
    t.term("touch ~/Desktop/notes.txt", "mkdir ~/Desktop/intel")
    pg.locator(".os-bar").get_by_role("button", name="Terminal").click()      # weg ermee: het ligt over de pictogrammen
    icons.get_by_role("button", name="intel", exact=True).dblclick()
    files = t.win("files")
    files.wait_for()
    assert "intel" in files.locator(".os-kruimels").inner_text()
    files.get_by_role("button", name="Close").first.click()
    icons.get_by_role("button", name="notes.txt", exact=True).dblclick()
    t.win("buckycode").locator(".os-title", has_text="notes.txt").wait_for()          # het venster staat er even eerder dan de naam


@regel("1.1.5")
def test_een_klik_kiest_en_een_tweede_opent(tab):
    t = tab()
    pg = t.binnen()
    knop = pg.locator(".os-icons").get_by_role("button", name="Files", exact=True)
    knop.click()
    assert "is-gekozen" in knop.get_attribute("class")
    pg.wait_for_timeout(700)                       # langer dan een dubbelklik: het gaat om "nog een keer", niet om snel
    assert pg.locator(".os-win").count() == 0
    knop.click()
    t.win("files").wait_for()


@regel("1.1.5")
def test_tikken_opent_een_pictogram(tab):
    t = tab(1100, 800, touch=True)
    pg = t.binnen()
    pg.locator(".os-icons").get_by_role("button", name="Files", exact=True).tap()
    t.win("files").wait_for()


@regel("1.1.6")
def test_een_venster_komt_naar_voren_als_je_erop_klikt(tab):
    t = tab()
    pg = t.binnen()
    a, b = t.app("Files"), t.app("Terminal")
    assert "is-actief" in b.get_attribute("class")
    va, vb = a.bounding_box(), b.bounding_box()
    # Een plek die wel in Files valt en niet in Terminal.
    x = va["x"] + 6 if va["x"] < vb["x"] else va["x"] + va["width"] - 6
    pg.mouse.click(x, va["y"] + va["height"] - 30)
    assert "is-actief" in a.get_attribute("class") and "is-actief" not in b.get_attribute("class")
    midden = (max(va["x"], vb["x"]) + 10, max(va["y"], vb["y"]) + 60)
    assert pg.evaluate("([x, y]) => document.elementFromPoint(x, y).closest('.os-win').dataset.app", list(midden)) == "files"


@regel("1.1.7")
def test_de_windowstoets_schikt_maar_niet_tijdens_het_typen(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    los = win.bounding_box()
    pg.keyboard.press("Meta+ArrowLeft")
    assert (win.bounding_box()["x"], win.bounding_box()["width"]) == (0, 720)
    pg.keyboard.press("Meta+ArrowRight")
    assert (win.bounding_box()["x"], win.bounding_box()["width"]) == (720, 720)
    pg.keyboard.press("Meta+ArrowUp")
    assert win.bounding_box()["width"] == 1440
    pg.keyboard.press("Meta+ArrowDown")
    assert win.bounding_box() == los
    term = t.app("Terminal")
    voor = term.bounding_box()
    term.get_by_role("textbox").fill("two words")
    pg.keyboard.press("Meta+ArrowLeft")
    assert term.bounding_box() == voor, "in een tekstveld is het een gewone toets"


@regel("1.1.8")
def test_de_taakbalk_toont_wat_open_staat_wie_je_bent_en_hoe_laat_het_is(tab):
    t = tab()
    pg = t.binnen()
    balk = pg.locator(".os-bar")
    assert "operator" in balk.inner_text() and re.search(r"\d\d:\d\d", balk.inner_text())
    assert balk.locator(".os-avatar").inner_text() == "O"
    knop = balk.locator('button[data-id="files"]')
    assert knop.get_attribute("aria-expanded") != "true"
    win = t.app("Files")
    t.app("Terminal")
    assert "running" in (knop.get_attribute("aria-label") or "") or "is-open" in knop.get_attribute("class")
    assert balk.get_by_role("button", name="Windows, 2 open").is_visible()
    knop.click()
    assert "is-actief" in win.get_attribute("class")
    knop.click()
    assert win.is_hidden(), "nog een klik legt het weg"
    # De verzonnen meters van de oude balk zijn weg (keuze 5).
    assert "89%" not in balk.inner_text() and "NET" not in balk.inner_text()


@regel("1.1.9")
def test_hoogstens_twee_meldingen_en_ze_gaan_vanzelf_weg(tab):
    t = tab()
    t.pg.clock.install()
    pg = t.binnen()
    win = t.app("Files")
    t.app("Terminal")
    t.term("touch a.txt", "touch b.txt", "touch c.txt")
    t.app("Files")
    for n in "abc":
        win.get_by_role("button", name=f"More for {n}.txt").click()
        pg.get_by_role("menuitem", name="Move to Trash").click()
    toasts = pg.locator(".os-toast")
    assert toasts.count() == 2
    assert "c.txt" in toasts.last.inner_text() and "a.txt" not in pg.locator(".os-toasts").inner_text()
    pg.mouse.move(5, 5)
    pg.clock.fast_forward(15000)
    pg.wait_for_function("() => !document.querySelector('.os-toast')")


@regel("1.1.10")
def test_de_vm_is_de_hele_pagina(tab):
    t = tab()
    pg = t.binnen()
    assert pg.locator("#os").bounding_box() == {"x": 0, "y": 0, "width": 1440, "height": 900}
    geen_overloop(pg)


@regel("1.1.11")
def test_een_oude_link_stuurt_door_naar_de_nieuwe_pagina(tab):
    t = tab()
    t.avatars()
    t.verwacht += ("apiFetch", "Arcade stats load failed")      # de arcade wordt midden in het laden verlaten
    t.mag_buiten += ("https://api.buckybot.app/",)              # vaste adressen in scripts van de arcade; de testbrowser kan er niet bij
    pg = t.pg
    pg.goto(t.adres + "/arcade.html?app=org&maximize=1#the-vm")
    pg.wait_for_url("**/vm.html?app=org&maximize=1")
    pg.get_by_role("button", name=BINNEN).click()
    win = t.win("org")
    win.wait_for()
    assert win.bounding_box()["width"] == 1440
    # De arcade zelf bewaart je naam voor de balk van de site; dat deed hij al. vm.html voegt er niets aan toe.
    assert pg.evaluate("() => window.__opslag") == []
    pg.evaluate("() => { sessionStorage.clear(); localStorage.clear(); }")


@regel("1.1.11")
def test_met_de_vlag_uit_zegt_de_vm_pagina_dat_ze_dicht_is(tab):
    """De oude VM is weg, dus een oude link kan alleen naar vm.html; met de vlag uit zegt die pagina dat ze niet open is."""
    t = tab(vlag=False)
    t.avatars()
    t.mag_buiten += ("https://api.buckybot.app/",)       # vaste adressen in scripts van de arcade; de testbrowser kan er niet bij
    pg = t.pg
    pg.goto(t.adres + "/arcade.html?app=org&maximize=1#the-vm")
    pg.wait_for_url("**/vm.html?app=org&maximize=1")
    pg.get_by_text("This page is not open").wait_for()
    # Wie nieuw naar de VM wijst, wijst meteen naar vm.html.
    assert '"../vm.html?app=org&maximize=1"' in (SITE / "v2" / "js" / "orgs.js").read_text(encoding="utf-8")


@regel("1.1.12")
def test_een_app_die_vastloopt_blijft_in_zijn_eigen_venster(tab):
    t = tab()
    t.verwacht += ("did not start",)
    stuk = {"mail": True}
    t.pg.route("**/vm/shell/apps/mail.js", lambda r: r.fulfill(status=200, content_type="text/javascript", body="export function maak() { throw new Error('boom'); }") if stuk["mail"] else r.continue_())
    pg = t.binnen()
    files = t.app("Files")
    mail = t.app("Mail")
    mail.get_by_text("Mail did not start").wait_for()
    assert mail.get_by_role("button", name="Try again").is_visible()
    # De rest draait door, en het kapotte venster is gewoon een venster.
    t.app("Terminal")
    assert "readme.txt" in t.term("ls")
    pg.locator(".os-bar").get_by_role("button", name="Mail").click()
    mail.get_by_role("button", name="Close").click()
    assert mail.count() == 0 and files.count() == 1


@regel("1.1.12")
def test_een_app_die_niet_laadt_lukt_bij_een_tweede_poging(tab):
    """Wifi weg op het verkeerde moment: Try again moet het echt opnieuw ophalen."""
    t = tab()
    t.verwacht += ("did not start", "Failed to fetch dynamically imported module")
    weg = {"aan": True}
    t.pg.route("**/vm/shell/apps/mail.js*", lambda r: r.abort() if weg["aan"] else r.continue_())
    t.binnen()
    mail = t.app("Mail")
    mail.get_by_text("Mail did not start").wait_for()
    weg["aan"] = False
    mail.get_by_role("button", name="Try again").click()
    mail.locator(".os-mail-rij").first.wait_for()


@regel("1.1.13")
def test_van_browser_en_buckycode_kunnen_er_meer_open_van_de_rest_een(tab):
    t = tab()
    pg = t.binnen()
    for naam, id_, aantal in (("Browser", "browser", 2), ("BuckyCode", "buckycode", 2), ("Terminal", "terminal", 1), ("Mail", "mail", 1), ("Files", "files", 1)):
        for _ in range(2):
            pg.locator(".os-bar").get_by_role("button", name="Start").click()
            pg.locator(".os-start").get_by_role("button", name=naam).first.click()
        pg.wait_for_timeout(150)
        assert pg.locator(f".os-win[data-app={id_}]").count() == aantal, naam


# --------------------------------------------------------------------------- #
# Apps en de plekken waar nog niets achter zit
# --------------------------------------------------------------------------- #
@regel("1.8.1")
def test_apps_is_een_lijst_met_een_zoekveld(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Apps")
    rijen = win.locator(".os-applijst li")
    assert rijen.count() == 12
    veld = win.get_by_role("searchbox", name="Search apps")
    veld.fill("buckynet")
    assert [r.split("\n")[0] for r in rijen.all_inner_texts()] == ["Browser"], "zoekt ook in de uitleg"
    veld.fill("zzz")
    assert rijen.count() == 0 and "Nothing by that name." in win.inner_text()
    veld.fill("mail")
    pg.keyboard.press("Enter")
    t.win("mail").wait_for()


@regel("1.8.2")
def test_mission_hub_staat_op_slot_met_hetzelfde_scherm(tab):
    t = tab()
    t.binnen()
    win = t.app("Mission Hub")
    zin = "Mission Hub is offline while the arc missions and the 3D world are being built."
    assert zin in win.inner_text() and zin in (SITE / "vm" / "core" / "vmRuntime.js").read_text(encoding="utf-8")
    assert win.locator("canvas").count() == 0
    assert [p for p in t.stand.paden() if "MissionHub" in p or "assetCache" in p] == []


@regel("1.8.3")
@pytest.mark.parametrize("naam,zin", [("Database", "Database viewer under construction."), ("OSINT", "Investigation toolkit under construction.")])
def test_wat_nog_gebouwd_wordt_blijft_zichtbaar(tab, naam, zin):
    t = tab()
    t.binnen()
    assert zin in t.app(naam).inner_text()
