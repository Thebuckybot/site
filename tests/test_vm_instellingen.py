"""vm.html, stap 1d: de Instellingen-app (S-2 en S-3). Thema, accent, achtergrond, tekst, scherm, meldingen, sloten en gegevens.

De rekenkant (contrast, zoeken, winkel) staat in vm/tests/instellingen_sim.mjs. Gereedschap: vm_hulp.py.

DRAAIEN:  python -m pytest tests/test_vm_instellingen.py
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contrast_meting as cm  # noqa: E402
from test_vm_schil import EISEN  # noqa: E402
import vm_preview_data as data  # noqa: E402
from vm_hulp import BINNEN, GEDULD, SITE, browser, doelen_te_klein, geen_overloop, playwright_api, tab  # noqa: E402,F401

APPARAAT = "bucky.vm.device.v1"
CATEGORIEEN = ["Account", "Personalisation", "Display", "System", "Apps and software", "Network and privacy", "Security", "Tasks and automation", "About and help"]


def wacht(t, voorwaarde, ms=6000):
    for _ in range(int(ms * GEDULD / 50)):
        if voorwaarde():
            return True
        t.pg.wait_for_timeout(50)
    raise AssertionError("niet gebeurd")


def os_waarde(pg, naam):
    return pg.evaluate("(n) => getComputedStyle(document.querySelector('#os')).getPropertyValue(n).trim()", naam)


def attr(pg, naam):
    return pg.locator("#os").get_attribute(naam)


def kluis(t):
    return t.stand.wereld.kluis(data.OPERATOR)


# --------------------------------------------------------------------------- #
# Het register en de pagina
# --------------------------------------------------------------------------- #
def test_elke_instelling_van_het_register_staat_op_precies_een_plek():
    """files.* horen bij Files zelf en help.* bij de rondleiding (opnieuw beginnen doe je in Help); alles anders heeft precies een rij in Settings."""
    pad = data.register_pad()
    if not pad:
        pytest.skip("geen backend naast deze site")
    sleutels = [s["key"] for s in json.loads(pad.read_text(encoding="utf-8"))["settings"] if not s["key"].startswith(("files.", "help."))]
    rijen = (SITE / "vm" / "settings" / "rijen.js").read_text(encoding="utf-8")
    in_rijen = [k for blok in re.findall(r"sleutels: \[([^\]]*)\]", rijen) for k in re.findall(r'"([^"]+)"', blok)]
    assert sorted(in_rijen) == sorted(sleutels)


def test_negen_categorieen_en_elke_pagina_opent_zonder_fout(tab):
    t = tab()
    t.binnen()
    win = t.settings()
    assert [k.strip() for k in win.locator(".os-set-catnaam").all_inner_texts()] == CATEGORIEEN
    for cat in ("account", "personalisation", "display", "system", "apps", "network", "security", "tasks", "about"):
        t.settings(cat)
        assert win.locator(".os-set-detail h2").inner_text() and win.locator(".os-set-rij").count() >= 1, cat
        assert win.locator(f'.os-set-cats button[data-cat="{cat}"]').get_attribute("aria-current") == "page"


def test_pijltjes_in_de_zijbalk(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("account")
    win.locator('.os-set-cats button[data-cat="account"]').focus()
    pg.keyboard.press("ArrowDown")
    assert pg.evaluate("() => document.activeElement.dataset.cat") == "personalisation"
    pg.keyboard.press("End")
    assert pg.evaluate("() => document.activeElement.dataset.cat") == "about"
    pg.keyboard.press("ArrowDown")
    assert pg.evaluate("() => document.activeElement.dataset.cat") == "account"


def test_zoeken_vindt_ook_nederlands_en_zet_de_focus_op_de_bediening(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("account")
    veld = win.get_by_role("combobox", name="Search settings")
    pg.keyboard.press("Control+k")
    assert pg.evaluate("() => document.activeElement.getAttribute('aria-label')") == "Search settings"
    veld.fill("dimmer")
    opties = win.get_by_role("listbox", name="Results").get_by_role("option")
    assert "Brightness" in opties.first.inner_text() and veld.get_attribute("aria-expanded") == "true"
    assert opties.first.get_attribute("aria-selected") == "true" and veld.get_attribute("aria-activedescendant") == opties.first.get_attribute("id")
    veld.press("Enter")
    assert win.locator(".os-set-detail h2").inner_text() == "Display"
    assert pg.evaluate("() => document.activeElement.getAttribute('aria-label')") == "Brightness"
    assert win.locator('[data-rij="brightness"].is-gevonden').count() == 1
    veld.fill("tijdzone")
    veld.press("ArrowDown")
    veld.press("ArrowUp")
    veld.press("Enter")
    assert win.locator(".os-set-detail h2").inner_text() == "System"
    veld.fill("zzzz")
    assert "No settings match" in opties.inner_text() and opties.get_attribute("aria-disabled") == "true"
    veld.press("Escape")
    assert veld.get_attribute("aria-expanded") == "false" and veld.input_value() == "zzzz"
    veld.press("Escape")
    assert veld.input_value() == "" and t.win("settings").count() == 1, "Escape in het zoekveld sluit niet het venster"
    pg.locator(".os-set-detail").click()
    pg.keyboard.press("/")
    assert pg.evaluate("() => document.activeElement.getAttribute('aria-label')") == "Search settings" and veld.input_value() == ""


# --------------------------------------------------------------------------- #
# Uiterlijk
# --------------------------------------------------------------------------- #
def test_achtergrond_accent_en_tekst_werken_voor_een_gast_zonder_iets_op_te_slaan(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("personalisation")
    assert attr(pg, "data-wp") == "crystal" and "Guest mode: your settings live in this tab only." in win.inner_text()
    win.locator('[data-rij="wallpaper"]').get_by_role("radio", name="Ember").check()
    assert attr(pg, "data-wp") == "ember" and "gradient" in pg.evaluate("() => getComputedStyle(document.querySelector('.os-wall')).backgroundImage")
    win.get_by_role("radio", name="Azure").check()
    knop = lambda: pg.evaluate("() => getComputedStyle(document.querySelector('.os-startknop')).color")
    blauw = knop()
    assert blauw not in ("rgb(255, 107, 124)", "rgb(190, 12, 37)"), blauw
    voor = pg.evaluate("() => parseFloat(getComputedStyle(document.querySelector('.os-set-label')).fontSize)")
    win.get_by_role("radio", name="Large").check()
    assert os_waarde(pg, "--tx") == "1.15"
    assert pg.evaluate("() => parseFloat(getComputedStyle(document.querySelector('.os-set-label')).fontSize)") > voor * 1.1
    # Reset: de knop staat er alleen bij wat afwijkt, en daarna is het weer als voorheen.
    accent = win.locator('[data-rij="accent"]')
    assert accent.get_by_role("button", name="Reset Accent colour").is_visible()
    accent.get_by_role("button", name="Reset Accent colour").click()
    assert not accent.get_by_role("button", name="Reset Accent colour").is_visible()
    assert knop() != blauw and accent.get_by_role("radio", name="Crimson").is_checked()
    win.get_by_role("button", name="Reset this page to defaults").click()
    assert attr(pg, "data-wp") == "crystal" and os_waarde(pg, "--tx") == "1"
    assert not win.get_by_role("button", name="Reset this page to defaults").is_visible()
    assert pg.evaluate("() => localStorage.length") == 0


def test_het_nagemaakte_netwerk_zegt_een_keer_dat_het_niet_echt_is(tab):
    t = tab()
    t.binnen()
    tekst = t.settings("network").inner_text()
    assert "192.0.2.23" in tekst and tekst.count("This is not your real network.") == 1


def test_met_grote_tekst_blijven_de_namen_op_het_bureaublad_heel(tab):
    """Het vakje van een pictogram groeit mee met de tekst: niets afgeknipt, en een gewone naam breekt niet midden in het woord."""
    t = tab()
    pg = t.binnen()
    namen = """() => [...document.querySelectorAll('.os-icon .os-op-beeld')].map(s => [s.textContent,
      s.scrollHeight - s.clientHeight, Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight))])"""
    voor = pg.evaluate("() => document.querySelector('.os-icon').getBoundingClientRect().width")
    assert voor == 96
    t.settings("personalisation").get_by_role("radio", name="Large").check()
    lijst = pg.evaluate(namen)
    assert [n for n, over, _ in lijst if over > 1] == [], lijst
    assert {n: regels for n, _, regels in lijst}["Organization"] == 1, lijst


def test_een_eigen_kleur_en_een_verloop(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("personalisation")
    win.get_by_label("Own colour").fill("#336699")
    assert attr(pg, "data-wp") == "eigen" and os_waarde(pg, "--wp-a") == "#336699" == os_waarde(pg, "--wp-b")
    win.get_by_label("Gradient, first colour").fill("#112233")
    win.get_by_label("Gradient, second colour").fill("#445566")
    win.get_by_label("Gradient angle").select_option("90")
    assert (os_waarde(pg, "--wp-a"), os_waarde(pg, "--wp-b"), os_waarde(pg, "--wp-hoek")) == ("#112233", "#445566", "90deg")


@pytest.mark.parametrize("thema", ["dark", "light"])
def test_wat_je_kiest_staat_er_na_herladen_weer(tab, thema):
    t = tab(thema=thema)
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    win = t.settings("personalisation")
    win.locator('[data-rij="wallpaper"]').get_by_role("radio", name="Nebula").check()
    win.get_by_role("radio", name="Violet").check()
    win.get_by_role("radio", name="Solid").check()
    assert "Guest mode" not in win.inner_text()
    t.settings("display")
    win.get_by_role("slider", name="Brightness").fill("80")
    win.get_by_role("radio", name="High").check()
    wacht(t, lambda: kluis(t)["s"].get("personalisation.accent") == "violet" and kluis(t)["s"].get("personalisation.wallpaper") == "nebula"
          and kluis(t)["s"].get("personalisation.window_style") == "solid")
    assert "display.brightness" not in kluis(t)["s"], "een apparaatkeuze gaat niet naar de server"
    assert json.loads(pg.evaluate(f"() => localStorage.getItem('{APPARAAT}')"))["s"] == {"display.brightness": 80, "display.contrast": "high"}
    pg.reload()
    t.binnen()
    wacht(t, lambda: attr(pg, "data-wp") == "nebula" and attr(pg, "data-stijl") == "solid")
    assert attr(pg, "data-contrast") == "high" and pg.locator(".os-dimmer").is_visible()
    assert os_waarde(pg, "--accent") != "#DA0A1F"
    # Op een ander apparaat wel de accountkeuzes, niet de helderheid.
    ander = tab(thema=thema, bij=t)
    ander.binnen()
    wacht(ander, lambda: attr(ander.pg, "data-wp") == "nebula")
    assert not ander.pg.locator(".os-dimmer").is_visible()


def test_rommel_van_de_server_wordt_niet_toegepast(tab):
    t = tab()
    k = kluis(t)
    k["leeftijd"], k["sinds"] = True, "2026-12-01T00:00:00Z"
    k["s"] = {"personalisation.wallpaper": "c:#000000;}body{display:none}", "personalisation.accent": "<img src=x>", "system.timezone": "Mars/Olympus", "account.device_name": "x-y"}
    t.mag_opslaan = {APPARAAT}
    pg = t.binnen()
    wacht(t, lambda: attr(pg, "data-wp") == "crystal")
    win = t.settings("account")
    assert win.locator(".os-set-naam").inner_text() == "amber-falcon"
    assert pg.evaluate("() => getComputedStyle(document.body).display") != "none" and os_waarde(pg, "--accent") != "<img src=x>"


def test_zonder_register_werkt_thema_wel_en_kun_je_opnieuw_proberen(tab):
    t = tab()
    t.stand.vast["/api/vm/settings/register"] = (500, json.dumps({"error": "x"}))
    pg = t.binnen()
    win = t.settings("personalisation")
    win.get_by_role("radio", name="Light").check()
    assert pg.locator("html").get_attribute("data-thema") == "licht" and win.get_by_role("radio", name="Ember").count() == 0
    assert "Some settings did not load." in win.inner_text()
    del t.stand.vast["/api/vm/settings/register"]
    win.get_by_role("button", name="Try again").click()
    win.locator('[data-rij="wallpaper"]').get_by_role("radio", name="Ember").check()
    assert attr(pg, "data-wp") == "ember"


# --------------------------------------------------------------------------- #
# Scherm
# --------------------------------------------------------------------------- #
def test_dimmer_nachtstand_en_de_knop_in_de_balk(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("display")
    balk = pg.locator(".os-bar .os-helder")
    assert balk.is_hidden()
    schuif = win.get_by_role("slider", name="Brightness")
    assert (schuif.get_attribute("min"), schuif.get_attribute("max")) == ("60", "100")
    schuif.fill("65")
    assert pg.locator(".os-dimmer").is_visible() and abs(float(pg.evaluate("() => getComputedStyle(document.querySelector('.os-dimmer')).opacity")) - 0.35) < 0.01
    assert attr(pg, "data-gedimd") == "" and pg.evaluate("() => getComputedStyle(document.querySelector('.os-dimmer')).pointerEvents") == "none"
    assert balk.inner_text().strip() == "Brightness 65%"
    win.locator('[data-rij="night"] .os-wissel-woord').click()           # het woord Off hoort bij de knop
    assert pg.locator(".os-nacht").is_visible() and win.get_by_role("switch", name="Night mode").get_attribute("aria-checked") == "true"
    assert win.locator('[data-rij="night"] .os-wissel-woord').inner_text() == "On"
    pg.locator(".os-bar").get_by_role("button", name="Files").click()
    balk.click()
    assert t.win("settings").locator(".os-set-detail h2").inner_text() == "Display"
    # Het slot heeft de dimmer ook, en je kunt er gewoon uit.
    t.settings("account")
    t.win("settings").get_by_role("button", name="Lock", exact=True).click()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert pg.locator(".os-dimmer").is_visible()
    pg.locator(".os-lock .os-primary").click()
    pg.wait_for_selector("#os[data-stand=desk]")


@pytest.mark.parametrize("breedte,hoogte", [(1440, 900), (1024, 700), (390, 844)])
def test_schaal_en_tekst_groot_geven_geen_overloop(tab, breedte, hoogte):
    t = tab(breedte, hoogte, touch=breedte < 600)
    t.mag_opslaan = {APPARAAT}
    pg = t.binnen()
    win = t.settings("display")
    win.get_by_role("combobox", name="Scale").select_option("125")
    t.settings("personalisation")
    win.get_by_role("radio", name="Large").check()
    geen_overloop(pg)
    assert pg.evaluate("() => [...document.querySelectorAll('.os-set-detail, .os-set-zij')].every(e => e.scrollWidth <= e.clientWidth + 1)")
    # Een menu komt nog steeds binnen het scherm.
    if breedte >= 1024:
        pg.locator(".os-bar").get_by_role("button", name="Files").click()
        pg.locator(".os-bar").get_by_role("button", name="Files").click(button="right")
        r = pg.locator(".os-menu").bounding_box()
        assert r["x"] >= 0 and r["y"] >= 0 and r["x"] + r["width"] <= breedte and r["y"] + r["height"] <= hoogte, r


def test_taakbalk_boven_en_in_het_midden(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.binnen()
    win = t.settings("personalisation")
    win.get_by_role("radio", name="Top").check()
    assert pg.locator(".os-bar").bounding_box()["y"] == 0
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    start = pg.locator(".os-start").bounding_box()
    assert start["y"] >= 50 and start["y"] + start["height"] <= 900
    pg.keyboard.press("Escape")
    links = pg.locator(".os-bar .os-startknop").bounding_box()["x"]
    win.get_by_role("radio", name="Centre").check()
    assert pg.locator(".os-bar .os-startknop").bounding_box()["x"] > links + 100


def test_beweging_volledig_gaat_voor_het_apparaat_en_uit_is_uit(tab):
    t = tab(rustig=True)
    t.mag_opslaan = {APPARAAT}
    pg = t.binnen()
    win = t.settings("display")
    # Het bolletje van de schakelaar is de enige beweging in dit venster.
    duur = lambda: pg.evaluate("() => getComputedStyle(document.querySelector('.os-schakel i'), '::after').transitionDuration")
    assert win.get_by_role("switch", name="Reduce effects").get_attribute("aria-checked") == "true" and duur() == "0s"
    win.get_by_role("radio", name="Full").check()
    assert attr(pg, "data-beweging") == "vol" and win.get_by_role("switch", name="Reduce effects").get_attribute("aria-checked") == "false"
    assert duur() != "0s"
    win.get_by_role("radio", name="Reduced").check()
    assert attr(pg, "data-beweging") == "rustig" and duur() == "0s"


# --------------------------------------------------------------------------- #
# Systeem, apps, veiligheid
# --------------------------------------------------------------------------- #
def test_de_klok_volgt_de_tijdzone(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("system")
    win.get_by_role("combobox", name="Time zone").select_option("Asia/Tokyo")
    tokyo = pg.evaluate("() => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' }).format(new Date())")
    assert pg.locator(".os-klokknop .os-clock").inner_text() == tokyo


def test_banners_uit_verbergt_gewone_meldingen(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("system")
    win.get_by_role("switch", name="Banners").click()
    assert win.get_by_role("switch", name="Banners").get_attribute("aria-checked") == "false"
    files = t.app("Files")
    files.locator(".os-files-naam", has_text="readme.txt").click(button="right")
    pg.locator(".os-menu").get_by_role("menuitem", name="Copy path").click()
    pg.wait_for_timeout(300)
    assert pg.locator(".os-toast").count() == 0
    pg.locator(".os-klokknop").click()
    assert re.search(r"Copied|did not allow copying", pg.locator(".os-p-rechts").inner_text())


@pytest.mark.parametrize("minuten", [5, 15])
def test_automatisch_vergrendelen(tab, minuten):
    t = tab()
    pg = t.ctx.pages[0]
    pg.clock.install()
    t.binnen()
    t.settings("security").get_by_role("radio", name=f"{minuten} minutes", exact=True).check()
    pg.clock.run_for((minuten - 1) * 60000)
    assert attr(pg, "data-stand") == "desk"
    pg.mouse.move(400, 300)                      # een teken van leven begint de telling opnieuw
    pg.clock.run_for((minuten - 1) * 60000)
    assert attr(pg, "data-stand") == "desk"
    pg.clock.run_for(90000)
    assert attr(pg, "data-stand") == "lock"


def test_nooit_vergrendelen_is_de_standaard(tab):
    t = tab()
    pg = t.ctx.pages[0]
    pg.clock.install()
    t.binnen()
    assert t.settings("security").get_by_role("radio", name="Never").is_checked()
    pg.clock.run_for(2 * 3600000)
    assert attr(pg, "data-stand") == "desk"


def test_sessies_en_overal_uitloggen(tab):
    t = tab()
    pg = t.binnen()
    win = t.settings("security")
    lijst = win.locator(".os-set-sessies li")
    wacht(t, lambda: lijst.count() == 2)
    assert "Firefox on Windows" in lijst.nth(0).inner_text() and "This session" in lijst.nth(0).inner_text()
    win.get_by_role("button", name="Sign out everywhere").click()
    assert "including this one" in pg.evaluate("() => document.activeElement.textContent")
    win.get_by_role("button", name="Cancel").click()
    assert not any(p == "/api/v1/auth/logout-all" for _, p in t.stand.log)
    win.get_by_role("button", name="Sign out everywhere").click()
    win.get_by_role("button", name="Sign out everywhere").click()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert ("POST", "/api/v1/auth/logout-all") in t.stand.log
    assert t.stand.altijd_ingelogd is False
    assert attr(pg, "data-wp") is None and attr(pg, "data-beweging") is None, "het slot van een uitgelogde speler is weer gewoon"


def test_overal_uitloggen_met_een_mailkladje_vraagt_het_eerst(tab):
    """Het kladje van Mail leeft alleen in deze tab; ook "Sign out everywhere" mag het niet zomaar weggooien (MAIL-herstel, K5)."""
    t = tab()
    pg = t.binnen()
    post = t.app("Mail")
    post.get_by_text("Checked at").wait_for()
    post.get_by_role("button", name="New message").click()
    post.get_by_role("textbox", name="Subject", exact=True).fill("Half written")
    win = t.settings("security")
    win.get_by_role("button", name="Sign out everywhere").click()
    win.get_by_role("button", name="Sign out everywhere").click()
    door = pg.get_by_role("button", name="Sign out anyway")
    door.wait_for()
    assert not any(p == "/api/v1/auth/logout-all" for _, p in t.stand.log) and attr(pg, "data-stand") == "desk"
    door.click()
    pg.wait_for_selector("#os[data-stand=lock]")
    assert ("POST", "/api/v1/auth/logout-all") in t.stand.log


def test_markdown_opent_in_files_tot_je_anders_kiest(tab):
    t = tab()
    pg = t.binnen()
    bureaublad = pg.locator(".os-icons").get_by_role("button", name="welcome.md")
    bureaublad.dblclick()
    files = t.win("files")
    files.locator(".os-files-kijk .os-kijk-inhoud").wait_for()
    assert t.win("buckycode").count() == 0
    files.get_by_role("button", name="Open in BuckyCode").click()
    t.win("buckycode").wait_for()
    t.win("buckycode").get_by_role("button", name="Close", exact=True).click()
    files.get_by_role("button", name="Close preview").click()
    t.settings("apps").locator('[data-rij="assocmd"]').get_by_role("radio", name="BuckyCode").check()
    # Nu doet de lijst in Files wat eerst alleen de knop deed.
    t.app("Files")
    assert t.win("buckycode").count() == 0
    files.locator(".os-files-naam", has_text="welcome.md").dblclick()
    t.win("buckycode").wait_for()
    assert t.win("buckycode").get_by_label("Text").input_value().strip()


def test_computernaam_en_wat_er_nog_niet_is_staat_er_eerlijk_uit(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    win = t.settings("account")
    win.get_by_role("combobox", name="Computer name, first word").select_option("lunar")
    win.get_by_role("combobox", name="Computer name, second word").select_option("raven")
    wacht(t, lambda: kluis(t)["s"].get("account.device_name") == "lunar-raven")
    kaart = win.get_by_role("switch", name="Show my workstation on my Discord profile card")
    assert kaart.get_attribute("aria-disabled") == "true" and kaart.get_attribute("aria-checked") == "false"
    kaart.click(force=True)
    assert "account.show_workstation" not in kluis(t)["s"]
    wacht(t, lambda: "Member of" in win.inner_text())
    t.settings("system")
    assert "lunar-raven" in win.inner_text()


def test_namen_van_de_server_blijven_tekst(tab):
    """Alles wat Settings van de server toont (naam, organisatie, apparaat) gaat als tekst in de pagina."""
    lading = '<img src=x onerror="document.body.dataset.gehackt=1">'
    t = tab()
    t.stand.gebruiker = {**data.OPERATOR, "username": lading}
    t.stand.vast["/api/player/organization/me"] = (200, json.dumps({"available": True, "item": {"name": lading, "color": lading}}))
    t.stand.vast["/api/v1/auth/sessions"] = (200, json.dumps({"ok": True, "data": {"items": [{"id": lading, "client": lading, "device": lading, "last_seen_at": lading, "current": False}]}}))
    pg = t.binnen()
    win = t.settings("account")
    wacht(t, lambda: "Member of " + lading in win.inner_text())
    t.settings("security")
    wacht(t, lambda: win.locator(".os-set-sessies li").count() == 1)
    assert lading in win.inner_text()
    assert win.locator("img").count() == 0 and pg.evaluate("() => document.body.dataset.gehackt") is None


# --------------------------------------------------------------------------- #
# Telefoon en leesbaarheid
# --------------------------------------------------------------------------- #
def test_op_een_telefoon_eerst_de_lijst_dan_de_pagina(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    t.app("Settings")
    win = t.win("settings")
    assert win.locator(".os-set-zij").is_visible() and not win.locator(".os-set-detail").is_visible()
    assert "Profile, computer name" in win.locator('.os-set-cats button[data-cat="account"]').inner_text()
    assert doelen_te_klein(pg, 44) == []
    win.locator('.os-set-cats button[data-cat="personalisation"]').click()
    assert win.locator(".os-set-detail h2").inner_text() == "Personalisation" and not win.locator(".os-set-zij").is_visible()
    balk = win.locator('[data-rij="barpos"]')
    assert "Desktop and tablet only." in balk.inner_text() and balk.get_by_role("radio", name="Top").is_disabled()
    assert win.locator('[data-rij="baralign"]').get_by_role("radio", name="Centre").is_disabled()
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    win.get_by_role("button", name="All settings").click()
    assert pg.evaluate("() => document.activeElement.dataset.cat") == "personalisation"
    for cat in ("display", "security", "network"):
        t.settings(cat)
        assert doelen_te_klein(pg, 44) == [], cat
        geen_overloop(pg)


@pytest.mark.parametrize("breedte,hoogte,raak", [(390, 844, 44), (1440, 900, 24)])
def test_elke_pagina_haalt_de_vaste_eisen_van_de_schil(tab, breedte, hoogte, raak):
    """Dezelfde eisen als voor elke app (test_vm_schil), maar dan op alle negen pagina's: namen, id's, raakvlakken en breedte."""
    t = tab(breedte, hoogte, touch=raak == 44)
    t.avatars()
    pg = t.binnen()
    mis = {}
    for cat in ("account", "personalisation", "display", "system", "apps", "network", "security", "tasks", "about"):
        t.settings(cat)
        pg.wait_for_timeout(250)
        r = pg.evaluate(EISEN)
        fout = {k: v for k, v in r.items() if v and k not in ("mains", "status")}
        if (r["mains"], r["status"]) != (1, 1):
            fout["mains/status"] = (r["mains"], r["status"])
        if klein := doelen_te_klein(pg, raak):
            fout["raakvlak"] = klein
        if fout:
            mis[cat] = fout
    assert mis == {}


@pytest.mark.parametrize("thema", ["dark", "light"])
def test_contrast_met_elk_accent_en_elke_achtergrond(tab, thema):
    t = tab(thema=thema)
    t.mag_opslaan = {APPARAAT}
    pg = t.binnen()
    win = t.settings("personalisation")
    for accent in ("Ember", "Amber", "Moss", "Teal", "Azure", "Violet", "Rose", "Crimson"):
        win.locator('[data-rij="accent"]').get_by_role("radio", name=accent).check()
        assert cm.meet(pg, wortel="#os") == [], accent
    for bg in ("Ember", "Midnight", "Graphite", "Dawn", "Black", "Cream", "Prism", "Nebula", "Crimson crystals"):
        win.locator('[data-rij="wallpaper"]').get_by_role("radio", name=bg, exact=True).check()
        assert cm.meet(pg, wortel="#os") == [], bg
    for cat in ("account", "display", "system", "apps", "network", "security", "tasks", "about"):
        t.settings(cat)
        assert cm.meet(pg, wortel="#os") == [], cat


# --------------------------------------------------------------------------- #
# Herstel na de review van 1d: S1, P1, P2 en P3
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("storing", [503, 429, "geen verbinding"])
def test_zonder_antwoord_zegt_your_data_niet_dat_bucky_niets_bewaart(tab, storing):
    """S1: wie wel iets bewaard heeft, ging bij een storing als gast naar binnen. Geen antwoord is niet "niets"."""
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    t.app("Terminal")
    t.term("echo hallo > ~/mijn.txt")
    wacht(t, lambda: "~/mijn.txt" in str(kluis(t)))
    weg = "**/api/vm/storage?*"
    if storing == "geen verbinding":
        pg.route(weg, lambda r: r.abort())
    else:
        t.stand.vast["/api/vm/storage"] = (storing, "{}")
    pg.reload()
    pg.get_by_role("button", name="Use as guest").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    rij = t.settings("network").locator('[data-rij="yourdata"]')
    playwright_api.expect(rij).to_contain_text("Could not check what Bucky keeps for your VM.")
    assert "keeps nothing" not in rij.inner_text()
    assert rij.get_by_role("button", name="Reset desktop settings").is_visible()
    if storing == "geen verbinding":
        pg.unroute(weg)
    else:
        del t.stand.vast["/api/vm/storage"]
    rij.get_by_role("button", name="Try again").click()
    playwright_api.expect(rij).to_contain_text("Bucky keeps a saved workstation for you")
    assert "Reload the page" in rij.inner_text() and "keeps nothing" not in rij.inner_text()
    assert pg.evaluate("() => !!document.activeElement.closest('[data-rij=yourdata]')"), "de focus is weg na Try again"


def test_een_echte_gast_hoort_dat_bucky_niets_bewaart(tab):
    t = tab()
    t.binnen()
    rij = t.settings("network").locator('[data-rij="yourdata"]')
    playwright_api.expect(rij).to_contain_text("You are a guest, so Bucky keeps nothing of your VM.")
    assert rij.get_by_role("button", name="Try again").count() == 0


def test_een_lange_titel_duwt_de_sluitknop_niet_uit_beeld(tab):
    """P1: tekst Large met schaal 125 op een telefoon."""
    t = tab(390, 844, touch=True)
    t.avatars()
    pg = t.binnen()
    t.settings("personalisation").get_by_role("radio", name="Large", exact=True).check()
    t.settings("display").get_by_role("combobox", name="Scale").select_option("125")
    win = t.app("Organization")
    pg.wait_for_timeout(500)
    for sel in (".os-win-vlak", ".os-win-lijf"):
        assert win.locator(sel).bounding_box()["width"] <= 391, sel
    knop = win.get_by_role("button", name="Close", exact=True).first.bounding_box()
    assert knop["x"] + knop["width"] <= 391, knop


@pytest.mark.parametrize("wat", ["wissen", "downloaden", "uitloggen"])
def test_een_mislukte_actie_komt_in_beeld_ook_met_banners_uit(tab, wat):
    """P2: met banners uit stond een mislukking alleen achter de klok."""
    t = tab()
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    t.settings("system").get_by_role("switch", name="Banners").click()
    if wat == "uitloggen":
        t.stand.logout = 500
        t.settings("account").get_by_role("button", name="Sign out").click()
        zin = "Could not sign out"
    else:
        rij = t.settings("network").locator('[data-rij="yourdata"]')
        pad = "/api/vm/storage" if wat == "wissen" else "/api/vm/storage/export"
        t.stand.vast[pad] = (500, '{"error": "preview"}')
        if wat == "wissen":
            rij.get_by_role("button", name="Delete my VM data").click()
            rij.get_by_role("button", name="Delete it all").click()
        else:
            rij.get_by_role("button", name="Download my VM data").click()
        zin = "preview"
    playwright_api.expect(pg.locator(".os-toast", has_text=zin)).to_be_visible()


@pytest.mark.parametrize("schaal", ["90", "125"])
def test_het_sleeplabel_blijft_bij_de_muis_bij_elke_schaal(tab, schaal):
    """P3: de muis telt in schermpixels, het vak van Files niet."""
    t = tab()
    pg = t.binnen()
    t.settings("display").get_by_role("combobox", name="Scale").select_option(schaal)
    t.app("Terminal")
    t.term("touch ~/a.txt")
    win = t.app("Files")
    a = win.get_by_role("button", name="a.txt", exact=True).last.bounding_box()
    vak = win.locator(".os-files-naam").first.bounding_box()
    x, y = a["x"] + 90, vak["y"] + vak["height"] + 40
    pg.mouse.move(a["x"] + 10, a["y"] + a["height"] / 2)
    pg.mouse.down()
    pg.mouse.move(a["x"] + 24, a["y"] + a["height"] / 2 + 8)
    pg.mouse.move(x, y, steps=4)
    blok = win.locator(".os-files-sleep").bounding_box()
    pg.mouse.up()
    f = int(schaal) / 100
    assert abs(blok["x"] - (x + 14 * f)) <= 4 and abs(blok["y"] - (y + 14 * f)) <= 4, (blok, x, y)
