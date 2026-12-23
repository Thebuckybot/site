"""De login van vm.html, streng (fase 1a2, 23-12-2026).

Wie is er binnen, wie is er uit, en wat gebeurt er als de server hapert, traag is
of halverwege stilvalt. Twee regels lopen door alles heen:

  1. Alleen een duidelijk "uitgelogd" van de server zet iemand eruit. Een storing
     kost nooit je werk (review 1a, M1).
  2. Wie uitlogt of wisselt, laat niets achter: geen naam, geen bestand, geen
     gegevens in een module (review 1a, M2).

DRAAIEN:  python -m pytest tests/test_vm_login.py
"""
from __future__ import annotations

import json
import pathlib
import sys
from urllib.parse import parse_qs, urlsplit

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as data  # noqa: E402
from vm_hulp import browser, regel, tab  # noqa: E402,F401

#: Zo ziet een 401 van /api/me eruit als alleen Discord even niet antwoordt (backend/api/auth.py). De sessie is dan goed.
HAPERING = (401, json.dumps({"logged_in": False, "error": "Could not fetch user data"}))
#: De drie manieren waarop de backend zegt dat je echt niet ingelogd bent.
UITGELOGD = {
    "geen-sessie": (401, json.dumps({"error": "Unauthorized", "code": "not_signed_in"})),
    "sessie-voorbij": (401, json.dumps({"error": "Your session has ended. Sign in again.", "code": "session_invalid"})),
    "geen-token": (401, json.dumps({"logged_in": False})),
}
STORING = {
    "hapering-discord": HAPERING,
    "fout-in-de-route": (500, json.dumps({"logged_in": False, "error": "An error occurred fetching data"})),
    "database-weg": (503, json.dumps({"error": "Try again in a moment.", "code": "unavailable"})),
    "te-druk": (429, "{}"),
    "geen-json": (200, "geen json"),
    "in-zonder-naam": (200, json.dumps({"logged_in": True})),
    "html": (503, "<html>"),
    "401-zonder-uitleg": (401, "{}"),
    "401-html": (401, "<html>"),
}


def _startknop(pg, naam):
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.locator(".os-start").get_by_role("button", name=naam).click()


def _vergrendel(pg):
    _startknop(pg, "Lock")
    pg.wait_for_selector("#os[data-stand=lock]")


def _later_terug(pg):
    """Meer dan een minuut weg, en dan weer naar deze tab kijken."""
    pg.clock.fast_forward(61000)
    pg.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")


# --------------------------------------------------------------------------- #
# Inloggen
# --------------------------------------------------------------------------- #
@regel("1.1.lock")
@pytest.mark.parametrize("vorm", list(UITGELOGD))
def test_elke_vorm_van_uitgelogd_geeft_de_knop_naar_discord(tab, vorm):
    t = tab(ingelogd=False)
    t.stand.me = UITGELOGD[vorm]
    pg = t.lock()
    assert pg.title() == "Bucky VM"
    slot = pg.locator(".os-lock")
    knop = slot.get_by_role("link", name="Sign in with Discord")
    assert knop.get_attribute("href") == f"{t.adres}/login?redirect=vm.html"
    assert "Your workstation is ready" in slot.inner_text() and "Bucky never sees your Discord password." in slot.inner_text()
    assert pg.locator("input, textarea, select, form").count() == 0, "geen enkel invoerveld op het lockscherm"
    assert slot.locator(".os-primary").count() == 1
    assert pg.locator(".os-clock").inner_text().count(":") == 1
    # Achter het slot is niets: geen bureaublad in de boom, dus ook niet met Tab bereikbaar.
    assert pg.locator(".os-bar, .os-win").count() == 0


@regel("1.1.lock")
def test_inloggen_brengt_je_terug_en_daarna_naar_binnen(tab):
    t = tab(ingelogd=False)
    pg = t.lock()
    pg.get_by_role("link", name="Sign in with Discord").click()
    pg.get_by_role("button", name="Enter workstation").wait_for()
    assert urlsplit(pg.url).path == "/vm.html"
    tekst = pg.locator(".os-lock").inner_text()
    assert "Welcome back" in tekst and "operator" in tekst
    # Tot 1a2 stond hier "Nothing you make here is saved". Mail blijft nu wel bewaard, dus dat klopt niet meer.
    assert "Files you make here are not saved yet." in tekst and "Mail stays." in tekst
    assert pg.evaluate("() => document.activeElement.textContent.trim()") == "Enter workstation"
    pg.keyboard.press("Enter")
    pg.wait_for_selector("#os[data-stand=desk]")
    assert pg.locator(".os-lock").count() == 0
    assert pg.locator(".os-bar").is_visible()


@regel("1.1.link")
def test_een_link_met_een_app_overleeft_de_login(tab):
    t = tab(ingelogd=False)
    t.avatars()
    pg = t.lock("/vm.html?app=org&maximize=1")
    doel = pg.get_by_role("link", name="Sign in with Discord").get_attribute("href")
    assert parse_qs(urlsplit(doel).query) == {"redirect": ["vm.html?app=org&maximize=1"]}
    pg.get_by_role("link", name="Sign in with Discord").click()
    pg.get_by_role("button", name="Enter workstation").click()
    win = t.win("org")
    win.wait_for()
    assert win.bounding_box()["width"] == 1440, "maximize=1"
    assert pg.locator(".os-win").count() == 1


@pytest.mark.parametrize("vraag", ["app=//evil.example", "app=javascript:alert(1)", "app=__proto__", "app=constructor", "app=<img src=x>",
                                   "app=terminal&regel=rm%20-r%20/projects&script=/projects/scripts/menu.py", "redirect=https://evil.example"])
def test_een_vreemde_link_doet_niets_extra(tab, vraag):
    """Alleen Organization en maximize komen door de link heen (vm/core/launch.js): geen andere app, geen opdracht, geen ander adres."""
    t = tab(ingelogd=False)
    pg = t.lock("/vm.html?" + vraag)
    doel = parse_qs(urlsplit(pg.get_by_role("link", name="Sign in with Discord").get_attribute("href")).query)["redirect"][0]
    assert doel == "vm.html"
    t.stand.altijd_ingelogd = True
    pg = t.binnen("/vm.html?" + vraag)
    assert pg.locator(".os-win").count() == 0
    t.app("Terminal")
    assert "README.md" in t.term("ls /projects"), "er is niets weggegooid"


def test_een_naam_is_tekst_en_een_vreemde_avatar_wordt_genegeerd(tab):
    t = tab()
    t.stand.gebruiker = {"id": "1/../../x", "username": "<img src=x onerror=alert(1)>", "avatar": "../../evil"}
    pg = t.lock()
    assert "<img src=x onerror=alert(1)>" in pg.locator(".os-lock").inner_text()
    assert pg.locator(".os-lock img[src*='cdn.discordapp']").count() == 0
    assert pg.locator("img[src=x]").count() == 0


def test_een_echte_avatar_komt_van_discord_en_valt_terug_op_een_letter(tab):
    t = tab()
    t.stand.gebruiker = {"id": "100000000000000001", "username": "Operator", "avatar": "a" * 32}
    pg = t.lock()
    pg.wait_for_function("() => document.querySelector('.os-lock .os-avatar').textContent.trim() === 'O'")
    assert [urlsplit(u).hostname for u in t.buiten] == ["cdn.discordapp.com"]
    assert "/avatars/100000000000000001/" + "a" * 32 in t.buiten[0]
    t.buiten.clear()


# --------------------------------------------------------------------------- #
# Een server die hapert, traag is of stilvalt
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("vorm", list(STORING))
def test_een_storing_is_niet_hetzelfde_als_uitgelogd(tab, vorm):
    t = tab()
    t.stand.me = STORING[vorm]
    pg = t.lock()
    slot = pg.locator(".os-lock")
    assert "Bucky is not answering" in slot.inner_text()
    assert slot.get_by_role("link", name="Sign in with Discord").count() == 0, "opnieuw inloggen helpt dan niet"
    t.stand.me = None
    slot.get_by_role("button", name="Try again").click()
    pg.get_by_role("button", name="Enter workstation").wait_for()


def test_een_hapering_bij_discord_kost_je_werk_niet(tab):
    """Review 1a, M1: de hapering kwam binnen als "Your session ended", en alles wat open stond was weg."""
    t = tab()
    t.pg.clock.install()
    pg = t.binnen()
    t.app("Terminal")
    t.term("mkdir ~/Documents/case-7")
    t.stand.me = HAPERING
    n = t.stand.paden().count("/api/me")
    with pg.expect_response("**/api/me"):
        _later_terug(pg)
    pg.wait_for_timeout(150)
    assert t.stand.paden().count("/api/me") == n + 1
    assert pg.locator("#os").get_attribute("data-stand") == "desk", "midden in je werk gebeurt er niets"
    # Ook via het slot blijft het werk staan, en er wordt niet gevraagd om opnieuw in te loggen.
    _vergrendel(pg)
    pg.get_by_role("button", name="Unlock").click()
    pg.get_by_role("button", name="Try again").wait_for()
    assert "Bucky is not answering" in pg.locator(".os-lock").inner_text()
    assert "nothing was closed" in pg.locator(".os-lock").inner_text()
    t.stand.me = None
    pg.get_by_role("button", name="Try again").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    assert "case-7" in t.term("ls ~/Documents")


def test_tijdens_het_wachten_op_de_vlag_staat_er_iets(tab):
    """Review 1a, K2: de pagina bleef leeg zolang de vlagvraag liep."""
    t = tab()
    t.stand.traag["/api/site/features"] = 1.6
    pg = t.open()
    assert pg.locator("#vm-wait").is_hidden(), "niet meteen: bij een snel antwoord zou het een flits zijn"
    pg.locator("#vm-wait").wait_for(state="visible", timeout=1500)
    assert pg.locator("body").inner_text().strip() == "Loading…"
    pg.wait_for_selector("#os[data-stand=lock]")
    assert pg.locator("#vm-wait").count() == 0


@pytest.mark.parametrize("pad,tekst", [("/api/site/features", "This page is not open."), ("/api/me", "Bucky is not answering")])
def test_een_antwoord_dat_halverwege_stopt_laat_de_pagina_niet_hangen(tab, pad, tekst):
    """Review 1a, K2: de tijdslimiet gold alleen voor de kop. Viel de rest stil, dan bleef de pagina voor altijd leeg."""
    t = tab()
    t.haast()
    t.stand.half.add(pad)
    pg = t.open()
    pg.get_by_text(tekst).wait_for(timeout=4000)


# --------------------------------------------------------------------------- #
# Uitloggen
# --------------------------------------------------------------------------- #
def test_uitloggen_is_een_eigen_actie(tab):
    t = tab()
    pg = t.binnen()
    _startknop(pg, "Sign out")
    pg.get_by_role("link", name="Sign in with Discord").wait_for()
    assert ("POST", "/logout") in t.stand.log
    assert pg.locator(".os-desk").count() == 0
    assert "operator" not in pg.locator("#os").inner_text()


def test_mislukt_uitloggen_doet_niet_alsof(tab):
    t = tab()
    t.stand.logout = 500
    pg = t.binnen()
    _startknop(pg, "Sign out")
    pg.locator(".os-toast").wait_for()
    assert "still signed in" in pg.locator(".os-toast").inner_text()
    assert pg.locator("#os").get_attribute("data-stand") == "desk"


@pytest.mark.parametrize("vanaf,verwerkt", [("bureau", False), ("slot", False), ("slot", True)])
def test_uitloggen_dat_blijft_hangen_zegt_dat_eerlijk(tab, vanaf, verwerkt):
    """Review 1a, K1: de knop bleef voor altijd op bezig, zonder melding, en Unlock deed niets meer.

    `verwerkt`: de server heeft je wel uitgelogd, alleen kwam zijn antwoord niet. Daarom staat er "may".
    """
    t = tab()
    t.haast()
    t.stand.traag["/logout"] = 3
    t.stand.logout = 200 if verwerkt else 500
    pg = t.binnen()
    if vanaf == "slot":
        _vergrendel(pg)
        pg.get_by_role("button", name="Sign out").click()
        assert pg.get_by_role("button", name="Unlock").is_disabled(), "zolang het loopt is te zien dat de rest wacht"
    else:
        _startknop(pg, "Sign out")
    pg.locator(".os-toast").wait_for(timeout=2500)
    assert "Bucky did not answer. You may still be signed in, so try again." in pg.locator(".os-toast").inner_text()
    assert pg.locator("[aria-busy]").count() == 0
    if vanaf == "slot":
        pg.get_by_role("button", name="Unlock").click()
    if verwerkt:
        pg.get_by_role("link", name="Sign in with Discord").wait_for()
        assert pg.locator(".os-desk").count() == 0
    else:
        pg.wait_for_selector("#os[data-stand=desk]")


def test_een_laat_antwoord_zet_je_na_uitloggen_niet_terug(tab):
    """Review 1a, M2: /api/me was nog onderweg bij het uitloggen, en zette daarna "Welcome back" met de naam neer."""
    t = tab()
    t.pg.clock.install()
    pg = t.binnen()
    t.stand.traag["/api/me"] = 1.2
    with pg.expect_response("**/api/me") as laat:
        _later_terug(pg)
        _startknop(pg, "Sign out")
        pg.get_by_role("link", name="Sign in with Discord").wait_for()
        t.stand.me = None
    assert laat.value.status in (200, 401)
    pg.wait_for_timeout(200)
    tekst = pg.locator("#os").inner_text()
    assert "Welcome back" not in tekst and "operator" not in tekst
    assert pg.get_by_role("link", name="Sign in with Discord").is_visible()
    assert pg.locator(".os-desk").count() == 0


def test_een_oud_ja_na_uitloggen_telt_niet(tab):
    """Hetzelfde, met een server die de late vraag nog met "ingelogd" beantwoordt. Dat is het geval van de reviewer."""
    t = tab()
    t.pg.clock.install()
    pg = t.binnen()
    ja = json.dumps({"logged_in": True, "user": data.OPERATOR, "guilds": []})
    t.stand.me = (200, ja)
    t.stand.traag["/api/me"] = 1.2
    with pg.expect_response("**/api/me") as laat:
        _later_terug(pg)
        _startknop(pg, "Sign out")
        pg.get_by_role("link", name="Sign in with Discord").wait_for()
    assert laat.value.json()["logged_in"] is True, "anders bewijst deze test niets"
    pg.wait_for_timeout(200)
    assert "operator" not in pg.locator("#os").inner_text()
    assert pg.get_by_role("button", name="Enter workstation").count() == 0
    assert pg.get_by_role("link", name="Sign in with Discord").is_visible()


# --------------------------------------------------------------------------- #
# Een sessie die ondertussen eindigt of wisselt
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("vorm", list(UITGELOGD))
def test_een_verlopen_sessie_valt_terug_op_het_lockscherm(tab, vorm):
    t = tab()
    pg = t.binnen()
    _vergrendel(pg)
    t.stand.me = UITGELOGD[vorm]
    pg.get_by_role("button", name="Unlock").click()
    pg.get_by_role("link", name="Sign in with Discord").wait_for()
    assert "Your session ended" in pg.locator(".os-lock").inner_text()
    assert pg.locator(".os-desk").count() == 0, "de werkplek van de vorige sessie is weg"


def test_terug_met_de_browserknop_begint_achter_het_slot(tab):
    """Een pagina uit het geheugen van de browser staat er meteen weer. Intussen kan er uitgelogd zijn, dus eerst het slot."""
    t = tab()
    pg = t.binnen()
    t.app("Files")
    t.stand.altijd_ingelogd = False
    t.stand.traag["/api/me"] = 0.6
    pg.evaluate("() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")
    assert pg.locator("#os").get_attribute("data-stand") == "lock", "nog voor de server antwoordt"
    assert pg.locator(".os-desk").is_hidden()
    pg.get_by_role("link", name="Sign in with Discord").wait_for()
    assert pg.locator(".os-desk").count() == 0


def test_een_app_die_geweigerd_wordt_trekt_het_slot_erop(tab):
    """Zegt de server tegen Mail dat je er niet in mag, dan kijkt de schil na of de sessie er nog is."""
    t = tab()
    pg = t.binnen()
    mail = t.app("Mail")
    mail.locator(".os-mail-rij").first.wait_for()
    t.stand.altijd_ingelogd = False
    mail.get_by_role("button", name="Refresh").click()
    pg.get_by_role("link", name="Sign in with Discord").wait_for()
    assert "Your session ended" in pg.locator(".os-lock").inner_text()
    assert pg.locator(".os-win").count() == 0


def test_een_app_die_geweigerd_wordt_terwijl_je_sessie_goed_is_verandert_niets(tab):
    t = tab()
    pg = t.binnen()
    mail = t.app("Mail")
    mail.locator(".os-mail-rij").first.wait_for()
    n = t.stand.paden().count("/api/me")
    t.stand.vast["/api/vm/mail/inbox"] = (401, json.dumps({"error": "Unauthorized", "code": "not_signed_in"}))
    with pg.expect_response("**/api/me"):
        mail.get_by_role("button", name="Refresh").click()
    pg.wait_for_timeout(200)
    assert t.stand.paden().count("/api/me") == n + 1, "een keer nakijken, niet blijven vragen"
    assert pg.locator("#os").get_attribute("data-stand") == "desk"
    assert mail.is_visible()


def _maak_sporen(t):
    """Laat operator overal iets achterlaten: een bestand, mail, een organisatie, een profiel, een zoekopdracht en een proces."""
    pg = t.pg
    t.avatars()
    t.app("Terminal")
    t.term("touch ~/Documents/geheim.txt", "run /projects/scripts/menu.py")
    t.win("terminal").get_by_role("button", name="Stop").wait_for()
    t.app("Mail").locator(".os-mail-rij").first.wait_for()
    t.app("Organization").get_by_text("CyTek").first.wait_for()
    net = t.app("Browser")
    for adres in ("bucky://profile", "geheime zoekopdracht"):
        net.get_by_label("Address or search").fill(adres)
        pg.keyboard.press("Enter")
        pg.wait_for_timeout(300)


def _niets_van_operator(t):
    pg = t.pg
    assert pg.locator(".os-win").count() == 0
    t.app("Terminal")
    uit = t.term("ls ~/Documents", "ps")
    assert "geheim" not in uit and "menu.py" not in uit, uit
    mail = t.app("Mail")
    mail.locator(".os-mail-rij").first.wait_for()
    aan = lambda adres: {m["onderwerp"] for m in t.stand.wereld.berichten if any(o["adres"] == adres for o in m["ontvangers"])}  # noqa: E731
    van_operator = aan("operator@bucky.net") - aan("nova@bucky.net")
    assert len(van_operator) == 3
    assert [o for o in van_operator if o in mail.inner_text()] == [], "post van de vorige"
    org = t.app("Organization")
    org.get_by_text("Members only").first.wait_for()
    net = t.app("Browser")
    assert "geheime zoekopdracht" not in net.inner_text()
    net.get_by_label("Address or search").fill("bucky://profile")
    pg.keyboard.press("Enter")
    pg.wait_for_timeout(300)
    assert data.OPERATOR["id"] not in net.inner_text() and data.NOVA["id"] in net.inner_text()


def test_een_andere_gebruiker_krijgt_een_lege_werkplek(tab):
    """Achter het slot is er intussen iemand anders ingelogd (een ander tabblad van dezelfde browser)."""
    t = tab(hoogte=1000)
    pg = t.binnen()
    _maak_sporen(t)
    _vergrendel(pg)
    t.stand.gebruiker = dict(data.NOVA)
    pg.get_by_role("button", name="Unlock").click()
    pg.get_by_role("button", name="Enter workstation").wait_for()
    assert "nova" in pg.locator(".os-lock").inner_text() and "operator" not in pg.locator("#os").inner_text()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    _niets_van_operator(t)


def test_uitloggen_en_als_ander_inloggen_begint_schoon(tab):
    """De gewone weg op een gedeelde computer: Sign out, en de volgende logt in."""
    t = tab(ingelogd=False, hoogte=1000)
    t.stand.kies = True
    pg = t.lock()
    pg.get_by_role("link", name="Sign in with Discord").click()
    pg.get_by_role("link", name="Sign in as operator").click()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    _maak_sporen(t)
    _startknop(pg, "Sign out")
    pg.get_by_role("link", name="Sign in with Discord").click()
    pg.get_by_role("link", name="Sign in as nova").click()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    _niets_van_operator(t)
