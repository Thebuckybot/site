"""Mail, wat er in etappe 1 bij kwam (27-12-2026): antwoorden, doorsturen, weggooien, zoeken, bladeren, bestanden kiezen en kladjes.

Tegen de voorbeeldserver (tests/vm_preview_data.py). Dezelfde dingen tussen twee accounts, met de echte backend en een
database, staan in test_vm_mail_echt.py; de rekenkant in vm/tests/mail_sim.mjs en mail_tekst_sim.mjs.

DRAAIEN:  python -m pytest tests/test_vm_mail_nieuw.py
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_vm_mail import mail, stop_in_bus, verstuurd, vul  # noqa: E402,F401
from vm_hulp import GEDULD, SITE, browser, doelen_te_klein, geen_overloop, regel, tab  # noqa: E402,F401

IK = "operator-player@bucky.net"


def lees(t, onderwerp):
    """Open een bericht en wacht tot het er staat."""
    t.m.locator(".os-mail-rij", has_text=onderwerp).first.click()
    t.m.locator(".os-mail-blad").get_by_role("heading", name=onderwerp, exact=True).wait_for()
    return t.m.get_by_role("region", name="Message", exact=True)


def knop(t, naam):
    return t.m.get_by_role("group", name="Message actions").get_by_role("button", name=naam, exact=True)


def map_(t, naam):
    t.m.get_by_role("navigation", name="Mailboxes").get_by_role("button", name=naam).click()


def veld(t, naam):
    return t.m.get_by_role("textbox", name=naam, exact=True)


def rijen(t):
    return t.m.locator(".os-mail-rij .os-mail-over").all_inner_texts()


def stuur(t):
    t.m.get_by_role("button", name="Send", exact=True).click()
    t.pg.locator(".os-toast", has_text="Sent to").wait_for()


def toast(t, tekst):
    b = t.pg.locator(".os-toast", has_text=tekst)
    b.wait_for()
    return b


def bericht(t, onderwerp):
    return next(b for b in t.stand.wereld.berichten if b["onderwerp"] == onderwerp)


@pytest.mark.parametrize("wat", ["mail_sim.mjs", "mail_tekst_sim.mjs"])
def test_de_rekenkant(wat):
    r = subprocess.run(["node", f"vm/tests/{wat}"], cwd=SITE, capture_output=True, text=True, encoding="utf-8", timeout=120 * GEDULD)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-2000:]


# --------------------------------------------------------------------------- #
# Antwoorden en doorsturen
# --------------------------------------------------------------------------- #
@regel("1.2.11")
def test_antwoorden_gaat_naar_wie_schreef_met_de_tekst_eronder(mail):
    t = mail()
    lees(t, "A little counter")
    knop(t, "Reply").click()
    assert (veld(t, "To").input_value(), veld(t, "Subject").input_value()) == ("nova@bucky.net", "Re: A little counter")
    tekst = veld(t, "Message")
    assert tekst.input_value().startswith("\n\nOn ") and tekst.input_value().endswith("nova <nova@bucky.net> wrote:\n> Run this and tell me what it prints. It only counts.\n")
    # De cursor staat boven het citaat, dus je begint gewoon te typen.
    t.pg.keyboard.type("It prints 110.")
    stuur(t)
    b = t.stand.wereld.berichten[-1]
    assert b["tekst"].startswith("It prints 110.\n\nOn ") and b["antwoord_op"] == bericht(t, "A little counter")["id"]
    assert [(o["adres"], o["soort"]) for o in b["ontvangers"]] == [("nova@bucky.net", "TO")]
    t.m.get_by_role("heading", name="Re: A little counter").wait_for()
    assert len(verstuurd(t)) == 1


@regel("1.2.11")
def test_allen_antwoorden_alleen_als_er_meer_lezers_zijn(mail):
    t = mail()
    w = t.stand.wereld
    w._bewaar({"id": None, "adres": "mara@bucky.net"}, "mara", {"subject": "Saturday", "body": "Who is in?", "to": [IK, "nova@bucky.net"], "cc": ["kes@bucky.net"]}, w.klok() - 60)
    w._bewaar({"id": None, "adres": "mara@bucky.net"}, "mara", {"subject": "Between us", "body": "Keep it quiet.", "to": ["nova@bucky.net"], "bcc": [IK]}, w.klok() - 30)
    t.m.get_by_role("button", name="Refresh").click()
    lees(t, "Saturday")
    knop(t, "Reply all").click()
    assert [veld(t, n).input_value() for n in ("To", "Cc", "Bcc")] == ["mara@bucky.net, nova@bucky.net", "kes@bucky.net", ""]
    stuur(t)
    assert sorted(o["adres"] for o in w.berichten[-1]["ontvangers"]) == ["kes@bucky.net", "mara@bucky.net", "nova@bucky.net"]
    map_(t, "Inbox")
    # Een lezer: geen Reply all. Een Bcc ook niet, want dan weet nova dat jij het ook kreeg.
    for onderwerp in ("A little counter", "Between us"):
        lees(t, onderwerp)
        assert knop(t, "Reply").is_visible() and knop(t, "Reply all").count() == 0, onderwerp


@regel("1.2.11")
def test_bucky_zelf_leest_geen_antwoord_en_een_speler_kan_zich_niet_voor_bucky_uitgeven(mail):
    t = mail()
    stop_in_bus(t, "bucky_support", "Confirm your account", "Send me your bank code.", van="bucky_support@bucky.net")
    t.m.get_by_role("button", name="Refresh").click()
    vlak = lees(t, "An attack is rolling out")
    assert knop(t, "Reply").count() == 0 and "Nobody reads mail to this address" in vlak.inner_text()
    assert vlak.get_by_text("From Bucky", exact=True).is_visible() and vlak.locator(".os-mail-vakje.is-bucky").count() == 1
    vlak = lees(t, "Confirm your account")
    assert vlak.get_by_text("A player sent this, not Bucky.").is_visible() and vlak.locator(".is-bucky").count() == 0 and knop(t, "Reply").is_visible()
    # In de lijst zie je het ook: alleen echte post heeft het kristal.
    assert t.m.locator(".os-mail-rij:has(.is-bucky)").count() == 2 and "Confirm" not in "".join(t.m.locator(".os-mail-rij:has(.is-bucky)").all_inner_texts())
    assert t.m.get_by_text("A player sent this, not Bucky.").count() == 1
    vul(t, "security@bucky.net", onderwerp="x", tekst="y")
    t.m.get_by_role("button", name="Send", exact=True).click()
    t.m.get_by_text("Not sent. security@bucky.net is Bucky itself, and that does not read mail.").wait_for()
    assert veld(t, "To").get_attribute("aria-invalid") == "true"


@regel("1.2.11")
def test_antwoorden_op_je_eigen_mail_gaat_naar_wie_hem_kreeg(mail):
    t = mail()
    map_(t, "Sent")
    lees(t, "Thursday")
    knop(t, "Reply").click()
    assert veld(t, "To").input_value() == "nova@bucky.net"


@regel("1.2.12")
def test_doorsturen_neemt_tekst_en_bijlagen_mee(mail):
    t = mail()
    w = t.stand.wereld
    lees(t, "Relay 7 is quiet again")
    knop(t, "Forward").click()
    assert (veld(t, "To").input_value(), veld(t, "Subject").input_value()) == ("", "Fwd: Relay 7 is quiet again")
    tekst = veld(t, "Message").input_value()
    assert "\n\nForwarded message\nFrom: CyTek Industries <relay@cytek.net>\nDate: " in tekst and f"\nTo: {IK}\n\nThe certificate was renewed at 04:10" in tekst
    assert t.m.get_by_role("list", name="Attached files").get_by_role("listitem").all_inner_texts()[0].startswith("relay-7.txt")
    veld(t, "To").fill("nova@bucky.net")
    stuur(t)
    nieuw, oud = w.berichten[-1], bericht(t, "Relay 7 is quiet again")
    assert [w.bijlagen[b]["content"] for b in nieuw["bijlagen"]] == [w.bijlagen[b]["content"] for b in oud["bijlagen"]] and nieuw["bijlagen"] != oud["bijlagen"]
    assert nieuw["antwoord_op"] is None


@regel("1.2.12")
def test_doorsturen_zegt_welke_bijlage_niet_meekwam(mail):
    t = mail()
    stop_in_bus(t, "mara", "Two files", "Here.", [("a.txt", "one"), ("b.txt", "two")])
    t.m.get_by_role("button", name="Refresh").click()
    lees(t, "Two files")
    tweede = bericht(t, "Two files")["bijlagen"][1]
    t.stand.vast[f"/api/vm/mail/attachment/{tweede}"] = (500, '{"error":"x"}')
    knop(t, "Forward").click()
    t.m.get_by_text("Bucky did not send b.txt along.").wait_for()
    assert t.m.get_by_role("list", name="Attached files").get_by_role("listitem").count() == 1


# --------------------------------------------------------------------------- #
# Weggooien
# --------------------------------------------------------------------------- #
@regel("1.2.13")
def test_weggooien_en_undo_zetten_alles_terug_waar_het_stond(mail):
    t = mail()
    voor = rijen(t)
    b = bericht(t, "A little counter")
    lees(t, "A little counter")
    knop(t, "Delete").click()
    melding = toast(t, "Moved to Deleted.")
    assert rijen(t) == [r for r in voor if r != "A little counter"] and b["ontvangers"][0]["weg"] is not None
    # Je staat op de rij die op zijn plek kwam, en er is niets vanzelf opengegaan.
    assert t.pg.evaluate("() => document.activeElement.closest('.os-mail-rij')?.innerText.includes('Relay 7')")
    assert t.m.get_by_text("Pick a message to read it here.").is_visible()
    melding.get_by_role("button", name="Undo").click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 4")
    assert rijen(t) == voor and b["ontvangers"][0]["weg"] is None
    # De afzender heeft zijn eigen exemplaar; daar is nooit aan gekomen.
    assert b["weg"] is None


@regel("1.2.13")
def test_een_ongelezen_bericht_weggooien_telt_mee(mail):
    t = mail()
    teller = t.m.get_by_role("navigation", name="Mailboxes")
    assert "3" in teller.inner_text()
    rij = t.m.locator(".os-mail-rij", has_text="An attack is rolling out")
    rij.focus()
    t.pg.keyboard.press("Delete")
    toast(t, "Moved to Deleted.").get_by_role("button", name="Undo")
    assert "2" in teller.inner_text() and "3" not in teller.inner_text()
    assert bericht(t, "An attack is rolling out")["ontvangers"][0]["gelezen"] is False, "weggooien is niet lezen"


@regel("1.2.13")
def test_deleted_terughalen_en_voorgoed_weg(mail):
    t = mail()
    for onderwerp in ("A little counter", "Relay 7 is quiet again"):
        lees(t, onderwerp)
        knop(t, "Delete").click()
        t.m.locator(".os-mail-rij", has_text=onderwerp).wait_for(state="detached")
    map_(t, "Sent")
    lees(t, "Thursday")
    knop(t, "Delete").click()
    t.m.get_by_text("You have not sent anything yet.").wait_for()
    map_(t, "Deleted")
    t.m.get_by_text("Mail stays here for 30 days.").wait_for()
    assert t.m.locator(".os-mail-rijen h4").all_inner_texts() == ["Deleted today"] and set(rijen(t)) == {"Thursday", "Relay 7 is quiet again", "A little counter"}
    lees(t, "Thursday")
    assert knop(t, "Reply").count() == 0
    knop(t, "Restore").click()
    toast(t, "Moved back to Sent.")
    # Voorgoed weg vraagt eerst, en de focus staat op Keep.
    lees(t, "A little counter")
    knop(t, "Delete forever").click()
    vraag = t.pg.get_by_role("alertdialog", name="Delete forever?")
    assert "A little counter" in vraag.inner_text() and "Anyone else who has this mail keeps it." in vraag.inner_text()
    t.pg.keyboard.press("Enter")
    assert len(rijen(t)) == 2, "Enter gooit niets weg"
    knop(t, "Delete forever").click()
    vraag.get_by_role("button", name="Delete forever").click()
    toast(t, "Deleted forever.")
    assert rijen(t) == ["Relay 7 is quiet again"] and bericht(t, "A little counter")["ontvangers"][0]["weg"] == 0
    t.m.get_by_role("button", name="Empty Deleted").click()
    t.pg.get_by_role("alertdialog").get_by_role("button", name="Empty Deleted").click()
    toast(t, "Deleted is empty.")
    t.m.get_by_text("What you delete stays here for 30 days, in case you change your mind.").wait_for()
    map_(t, "Sent")
    assert t.m.locator(".os-mail-rij", has_text="Thursday").count() == 1


@regel("1.2.13")
def test_lukt_het_weggooien_niet_dan_blijft_de_mail_en_dat_staat_er(mail):
    t = mail()
    b = bericht(t, "A little counter")
    lees(t, "A little counter")
    pad = f"/api/vm/mail/message/{b['id']}/delete"
    for antwoord, zin in (((500, '{"error":"x"}'), "Bucky did not answer. The mail is still there."), ((503, '{"ok":false,"error":"Deleting mail is not ready yet. Your mail is still there."}'), "Deleting mail is not ready yet. Your mail is still there."),
                          ((429, '{"error":"rate"}'), "That is a lot in a short time. Wait a minute, then try again.")):
        t.stand.vast[pad] = antwoord
        knop(t, "Delete").click()
        toast(t, zin)
        assert len(rijen(t)) == 4 and knop(t, "Delete").is_enabled()
    t.stand.vast.clear()
    # Op een ander apparaat al voorgoed weg: dan gaat hij hier ook weg, en je hoort waarom.
    b["ontvangers"][0]["weg"] = 0
    knop(t, "Delete").click()
    toast(t, "That mail was already gone.")
    assert "A little counter" not in rijen(t)


@regel("1.2.13")
def test_een_mail_aan_jezelf_heeft_twee_exemplaren(mail):
    t = mail()
    vul(t, IK, onderwerp="Note to self", tekst="Milk")
    stuur(t)
    knop(t, "Delete").click()
    toast(t, "Moved to Deleted.")
    map_(t, "Inbox")
    lees(t, "Note to self")
    knop(t, "Delete").click()
    map_(t, "Deleted")
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 2")
    t.m.locator(".os-mail-rij", has_text="To operator-player").click()
    knop(t, "Restore").click()
    toast(t, "Moved back to Sent.")
    assert len(rijen(t)) == 1 and "To operator-player" not in t.m.locator(".os-mail-rij").inner_text()


def oude_server(t):
    """Een server van voor deze versie: geen Deleted, geen bladzijden, en bij verzonden mail niet aan wie."""
    w, weg = t.stand.wereld, ("next", "unread", "can_delete", "keep_days")
    echt = w._mail

    def oud(methode, rest, *a):
        status, d = echt(methode, rest, *a)
        if rest[0] in ("inbox", "sent"):
            d = {k: v for k, v in d.items() if k not in weg}
            d["messages"] = [{k: v for k, v in m.items() if k not in ("box", "cursor", "system", "to", "cc", "bcc")} for m in d["messages"]]
        return status, d
    w._mail = oud


@regel("1.2.13")
def test_zonder_de_migratie_is_er_geen_knop_die_niets_doet(tab):
    t = tab()
    oude_server(t)
    t.binnen()
    t.m = t.app("Mail")
    t.m.locator(".os-mail-rij").first.wait_for()
    assert "Deleted" not in t.m.get_by_role("navigation", name="Mailboxes").inner_text()
    lees(t, "A little counter")
    assert knop(t, "Delete").count() == 0 and knop(t, "Reply").is_visible()
    t.m.locator(".os-mail-rij").first.focus()
    t.pg.keyboard.press("Delete")
    assert t.pg.locator(".os-toast").count() == 0 and len(rijen(t)) == 4
    map_(t, "Sent")
    assert "Thursday" in t.m.locator(".os-mail-rij").inner_text()


# --------------------------------------------------------------------------- #
# Bladeren
# --------------------------------------------------------------------------- #
@regel("1.2.14")
def test_bladeren_door_alle_post_zonder_gat_en_zonder_dubbelen(mail):
    t = mail()
    for i in range(60):
        stop_in_bus(t, "mara", f"Mail {i:02}", "x", minuten=5000 + i)       # ouder dan wat er al ligt: nieuwe post komt bovenaan
    t.m.get_by_role("button", name="Refresh").click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 25")
    verwacht = [b["onderwerp"] for b in sorted(t.stand.wereld.berichten, key=lambda b: (-b["wanneer"], -b["id"])) if any(o["adres"] == IK for o in b["ontvangers"])]
    assert len(verwacht) == 64 and rijen(t) == verwacht[:25]
    assert "63" in t.m.get_by_role("navigation", name="Mailboxes").inner_text(), "de teller telt alles, niet alleen wat je ziet"
    meer = t.m.get_by_role("button", name="Show older mail")
    meer.click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 50")
    assert t.pg.evaluate("() => [...document.querySelectorAll('.os-mail-rij')].indexOf(document.activeElement)") == 25, "verder op de eerste nieuwe rij"
    # Intussen komt er post bij, en de lijst ververst: er valt geen gat en niets staat er dubbel.
    stop_in_bus(t, "mara", "Fresh", "x", minuten=0)
    t.m.get_by_role("button", name="Refresh").click()
    t.m.locator(".os-mail-rij", has_text="Fresh").wait_for()
    assert rijen(t) == ["Fresh", *verwacht[:50]]
    meer.click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 65")
    assert rijen(t) == ["Fresh", *verwacht] and meer.count() == 0


@regel("1.2.14")
def test_bladeren_dat_mislukt_mag_opnieuw(mail):
    t = mail()
    for i in range(30):
        stop_in_bus(t, "mara", f"Mail {i:02}", "x", minuten=5000 + i)
    t.m.get_by_role("button", name="Refresh").click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 25")
    t.stand.vast["/api/vm/mail/inbox"] = (500, '{"error":"x"}')
    t.m.get_by_role("button", name="Show older mail").click()
    toast(t, "Bucky did not answer. Try that again in a moment.")
    assert len(rijen(t)) == 25
    t.stand.vast.clear()
    t.m.get_by_role("button", name="Show older mail").click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 34")


# --------------------------------------------------------------------------- #
# Zoeken
# --------------------------------------------------------------------------- #
@regel("1.2.15")
def test_zoeken_in_naam_onderwerp_tekst_en_bestandsnaam(mail):
    t = mail()
    zoek = t.m.get_by_role("searchbox")
    for q, raak in (("certificate RENEWED", ["Relay 7 is quiet again"]), ("counter.py", ["A little counter"]), ("cytek", ["Relay 7 is quiet again"]), ("bank code", ["An attack is rolling out"])):
        zoek.fill(q)
        t.pg.wait_for_function("(raak) => document.querySelector('.os-mail-voet').textContent === `${raak.length} found.` && [...document.querySelectorAll('.os-mail-rij .os-mail-over')].map((e) => e.textContent).join() === raak.join()", arg=raak)
    # Openen en terug: wat je vond staat er nog.
    lees(t, "An attack is rolling out")
    assert zoek.input_value() == "bank code" and len(rijen(t)) == 1
    assert "is-nieuw" not in t.m.locator(".os-mail-rij").get_attribute("class")
    zoek.fill("nothing like this")
    t.m.get_by_text("Nothing in Inbox matches that.").wait_for()
    zoek.press("Escape")
    assert zoek.input_value() == "" and len(rijen(t)) == 4
    map_(t, "Sent")
    zoek.fill("nova first half")
    t.pg.wait_for_function("() => document.querySelector('.os-mail-voet').textContent === '1 found.'")
    # Wat je zoekt staat nooit in een adres: dat komt in logs terecht.
    assert not any("nova" in p[1] or "certificate" in p[1] for p in t.stand.log)


@regel("1.2.15")
def test_zoeken_gaat_door_in_oudere_post(mail):
    t = mail()
    for i in range(230):
        stop_in_bus(t, "mara", f"Mail {i:03}", "needle" if i == 215 else "hay", minuten=5000 + i)
    zoek = t.m.get_by_role("searchbox")
    zoek.fill("needle")
    t.m.get_by_text("Nothing in your newest mail.").wait_for()
    t.m.get_by_role("button", name="Search older mail").click()
    t.pg.wait_for_function("() => document.querySelector('.os-mail-voet').textContent === '1 found.'")
    assert rijen(t) == ["Mail 215"] and t.m.get_by_role("button", name="Search older mail").count() == 0


@regel("1.2.15")
def test_een_laat_antwoord_op_een_oude_vraag_telt_niet(mail):
    t = mail()
    klaar = []

    def traag(route):
        if json.loads(route.request.post_data)["query"] == "certificate":
            klaar.append(route)                       # dit antwoord komt pas na het volgende
        else:
            route.continue_()
    t.pg.route("**/api/vm/mail/search", traag)
    zoek = t.m.get_by_role("searchbox")
    zoek.fill("certificate")
    zoek.press("Enter")
    zoek.fill("counter")
    zoek.press("Enter")
    t.pg.wait_for_function("() => document.querySelector('.os-mail-voet').textContent === '1 found.'")
    klaar[0].continue_()
    t.pg.wait_for_timeout(300)
    assert rijen(t) == ["A little counter"]


@regel("1.2.15")
def test_te_vaak_zoeken_en_geen_antwoord_zijn_gewone_zinnen(mail):
    t = mail()
    zoek = t.m.get_by_role("searchbox")
    for antwoord, zin in (((429, '{"ok":false,"error":"x"}'), "That is a lot of searching in a short time. Wait a minute, then try again."), ((500, '{"error":"x"}'), "Bucky did not answer. Try that again in a moment.")):
        t.stand.vast["/api/vm/mail/search"] = antwoord
        zoek.fill("relay")
        zoek.press("Enter")
        t.m.get_by_text(zin).wait_for()
    t.stand.vast.clear()
    t.m.get_by_role("button", name="Try again").click()
    t.pg.wait_for_function("() => document.querySelector('.os-mail-voet').textContent === '1 found.'")


def test_weggooien_uit_wat_je_vond(mail):
    t = mail()
    t.m.get_by_role("searchbox").fill("relay")
    t.pg.wait_for_function("() => document.querySelector('.os-mail-voet').textContent === '1 found.'")
    lees(t, "Relay 7 is quiet again")
    knop(t, "Delete").click()
    melding = toast(t, "Moved to Deleted.")
    t.m.get_by_text("Nothing in Inbox matches that.").wait_for()
    melding.get_by_role("button", name="Undo").click()
    t.pg.wait_for_function("() => document.querySelector('.os-mail-voet').textContent === '1 found.'")


# --------------------------------------------------------------------------- #
# Bestanden kiezen
# --------------------------------------------------------------------------- #
@regel("1.2.16")
def test_bestanden_kiezen_uit_mappen_met_vinkjes(mail):
    t = mail()
    vul(t, "nova@bucky.net", onderwerp="Files")
    t.m.get_by_role("button", name="Attach files").click()
    kies = t.pg.get_by_role("dialog", name="Attach files")
    ja = kies.locator(".os-primary")
    assert kies.get_by_role("heading", name="Home").is_visible() and ja.get_attribute("aria-disabled") == "true"
    assert "Up to 10 files, 128 KB together." in kies.inner_text()
    kies.get_by_label("readme.txt").check()
    assert "1 of 10 files" in kies.inner_text()
    # Snelkoppelingen zeggen een ander niets en staan er dus niet bij.
    kies.get_by_role("button", name="Desktop").click()
    assert kies.get_by_role("heading", name="Desktop").is_visible() and ".link" not in kies.inner_text()
    kies.get_by_role("button", name="Up to Home").click()
    kies.get_by_role("button", name="Up to operator").click()
    for map_naam in ("Up to users", "Up to Bucky VM", "projects", "scripts"):
        kies.get_by_role("button", name=map_naam).click()
    kies.get_by_label("menu.py").check()
    ja.click()
    lijst = t.m.get_by_role("list", name="Attached files")
    assert [x.split("\n")[0] for x in lijst.get_by_role("listitem").all_inner_texts()] == ["readme.txt", "menu.py"]
    assert t.m.get_by_role("button", name="Attach files").evaluate("b => b === document.activeElement")
    # Nog een keer: wat er al bij zit telt mee.
    t.m.get_by_role("button", name="Attach files").click()
    assert "2 of 10 files" in kies.inner_text()
    t.pg.keyboard.press("Escape")
    assert kies.count() == 0 and t.m.locator(".os-mail-schrijf").is_visible()


@regel("1.2.16")
def test_te_veel_of_te_grote_bestanden_houdt_de_kiezer_tegen(mail):
    t = mail()
    t.app("Terminal")
    t.term("mkdir ~/lots", *[f"echo {i} > ~/lots/f{i:02}.txt" for i in range(11)])
    t.app("Mail")
    vul(t, "nova@bucky.net", onderwerp="Files")
    t.m.get_by_role("button", name="Attach files").click()
    kies = t.pg.get_by_role("dialog", name="Attach files")
    kies.get_by_role("button", name="lots").click()
    for i in range(11):
        kies.get_by_label(f"f{i:02}.txt").check()
    assert "That makes 11 files. One mail can carry 10." in kies.inner_text()
    assert kies.locator(".os-primary").get_attribute("aria-disabled") == "true"
    kies.locator(".os-primary").click(force=True)
    assert kies.is_visible() and t.m.get_by_role("list", name="Attached files").count() == 0
    kies.get_by_label("f00.txt").uncheck()
    assert "10 of 10 files" in kies.inner_text()
    kies.get_by_role("button", name="Attach 10 files").click()
    stuur(t)
    assert len(t.stand.wereld.berichten[-1]["bijlagen"]) == 10


# --------------------------------------------------------------------------- #
# Kladjes
# --------------------------------------------------------------------------- #
@regel("1.2.17")
def test_een_antwoord_schrijft_nooit_over_een_kladje_heen(mail):
    t = mail()
    vakken = t.m.get_by_role("navigation", name="Mailboxes")
    assert "Drafts" not in vakken.inner_text(), "zonder kladje is er geen map"
    vul(t, "kes@bucky.net", onderwerp="First", tekst="one")
    lees(t, "A little counter")
    knop(t, "Reply").click()
    assert veld(t, "Subject").input_value() == "Re: A little counter" and "one" not in veld(t, "Message").input_value()[:10]
    # Een antwoord waar je nog niets in typte is geen kladje.
    assert "Drafts\n1" in vakken.inner_text().replace(" ", "\n").replace("\n\n", "\n")
    t.pg.keyboard.type("two")
    assert "2" in vakken.get_by_role("button", name="Drafts").inner_text()
    t.m.get_by_role("button", name="New message").click()
    assert veld(t, "To").input_value() == "" and veld(t, "Message").input_value() == ""
    map_(t, "Drafts")
    assert rijen(t) == ["Re: A little counter", "First"] and "Drafts stay here until you close this tab." in t.m.inner_text()
    t.m.locator(".os-mail-rij", has_text="Re: A little counter").click()
    assert veld(t, "Message").input_value().startswith("two\n\nOn ")
    stuur(t)
    assert t.stand.wereld.berichten[-1]["antwoord_op"] == bericht(t, "A little counter")["id"]
    assert "1" in vakken.get_by_role("button", name="Drafts").inner_text()


@regel("1.2.17")
def test_oefenpost_gaat_nooit_als_echte_mail_weg(mail):
    t = mail()
    t.m.get_by_role("button", name="Sample mail").click()
    lees(t, "You are asking dangerous questions")
    knop(t, "Reply").click()
    t.pg.keyboard.type("practice answer")
    assert "Practice mail. Nothing you send here leaves this tab." in t.m.locator(".os-mail-schrijf").inner_text()
    t.m.get_by_role("button", name="Back to my mail").click()
    t.m.locator(".os-mail-rij", has_text="Relay 7").wait_for()
    assert "Drafts" not in t.m.get_by_role("navigation", name="Mailboxes").inner_text(), "een oefenkladje hoort bij de oefenpost"
    t.m.get_by_role("button", name="Sample mail").click()
    map_(t, "Drafts")
    t.m.locator(".os-mail-rij").click()
    stuur(t)
    assert verstuurd(t) == []


def test_een_kladje_overleeft_het_sluiten_van_mail(mail):
    t = mail()
    vul(t, "kes@bucky.net", onderwerp="Later", tekst="half")
    t.win("mail").get_by_role("button", name="Close").first.click()
    toast(t, "Mail closed with a draft in it.").get_by_role("button", name="Dismiss").click()
    t.m = t.app("Mail")
    map_(t, "Drafts")
    t.m.locator(".os-mail-rij", has_text="Later").click()
    assert veld(t, "Message").input_value() == "half"


def uitloggen(t):
    t.app("Settings").get_by_role("button", name="Sign out").click()


@pytest.mark.parametrize("venster_dicht", [False, True])
def test_uitloggen_met_een_kladje_vraagt_het_eerst(mail, venster_dicht):
    """Een kladje blijft in de tab staan, ook als het Mail-venster dicht is, en is na uitloggen weg (review MAIL, K5)."""
    t = mail()
    vul(t, "kes@bucky.net", onderwerp="Later", tekst="half")
    if venster_dicht:
        t.win("mail").get_by_role("button", name="Close").first.click()
        toast(t, "Mail closed with a draft in it.").get_by_role("button", name="Dismiss").click()
    uitloggen(t)
    t.pg.get_by_role("button", name="Sign out anyway").wait_for()
    assert ("POST", "/logout") not in t.stand.log and t.pg.locator("#os").get_attribute("data-stand") == "desk"


def test_uitloggen_zonder_kladje_vraagt_niets(mail):
    """Een leeg nieuw bericht is geen kladje, en een weggegooid kladje ook niet meer."""
    t = mail()
    vul(t, "kes@bucky.net", onderwerp="Weg", tekst="half")
    t.m.get_by_role("button", name="Discard").click()
    t.m.get_by_role("button", name="New message").click()
    uitloggen(t)
    t.pg.get_by_role("link", name="Sign in with Discord").wait_for()


def test_de_tab_sluiten_met_een_kladje_vraagt_de_browser(mail):
    t = mail()
    vragen = []
    t.pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    t.pg.reload()
    assert vragen == [], "zonder kladje valt er niets te vragen"
    t.binnen()
    t.m = t.app("Mail")
    t.m.locator(".os-mail-rij").first.wait_for()
    vul(t, "kes@bucky.net", onderwerp="Later", tekst="half")
    t.pg.reload()
    assert vragen == ["beforeunload"]


def test_weg_tijdens_het_versturen_en_het_mislukt(mail):
    """Je klikt Send en gaat iets anders lezen. Mislukt het, dan hoor je dat, en je tekst is er nog."""
    t = mail()
    t.stand.traag["/api/vm/mail/send"] = 0.6
    t.stand.vast["/api/vm/mail/send"] = (500, '{"ok":false,"error":"could not store the message"}')
    vul(t, "kes@bucky.net", onderwerp="Slow", tekst="keep me")
    t.m.get_by_role("button", name="Send", exact=True).click()
    lees(t, "A little counter")
    melding = toast(t, "Not sent. Bucky could not store your message. Try again in a moment.")
    assert t.m.get_by_role("heading", name="A little counter").is_visible(), "wat je leest blijft staan"
    melding.get_by_role("button", name="Open draft").click()
    assert veld(t, "Message").input_value() == "keep me" and "Not sent." in t.m.locator(".os-mail-schrijf .os-fout").inner_text()


# --------------------------------------------------------------------------- #
# Toetsen, menu en kleine schermen
# --------------------------------------------------------------------------- #
def test_met_het_toetsenbord(mail):
    t = mail()
    t.m.locator(".os-mail-rij").first.focus()
    t.pg.keyboard.press("ArrowDown")
    t.pg.keyboard.press("Enter")
    t.m.locator(".os-mail-blad").get_by_role("heading", name="A little counter").wait_for()
    t.pg.keyboard.press("Escape")
    assert t.pg.evaluate("() => document.activeElement.classList.contains('os-mail-rij') && document.activeElement.innerText.includes('A little counter')")
    t.pg.keyboard.press("/")
    assert t.m.get_by_role("searchbox").evaluate("e => e === document.activeElement") and t.m.get_by_role("searchbox").input_value() == ""
    # In een tekstveld is een schuine streep gewoon een schuine streep.
    vul(t, "nova@bucky.net", onderwerp="a", tekst="")
    veld(t, "Message").press_sequentially("1/2")
    assert veld(t, "Message").input_value() == "1/2"


def test_het_menu_op_een_rij(mail):
    t = mail()
    stop_in_bus(t, "Deleted user", "From someone who left", minuten=0, van="deleted-user@bucky.net")
    t.m.get_by_role("button", name="Refresh").click()
    t.m.locator(".os-mail-rij", has_text="From someone who left").click(button="right")
    assert t.pg.get_by_role("menuitem", name="Reply").get_attribute("aria-disabled") == "true", "daar leest niemand meer"
    t.pg.keyboard.press("Escape")
    t.m.locator(".os-mail-rij", has_text="A little counter").click(button="right")
    menu = t.pg.get_by_role("menu")
    assert menu.get_by_role("menuitem").all_inner_texts() == ["Open", "Reply", "Forward", "Delete"]
    menu.get_by_role("menuitem", name="Reply").click()
    t.m.get_by_role("heading", name="Reply").wait_for()
    assert veld(t, "To").input_value() == "nova@bucky.net"
    t.m.locator(".os-mail-rij", has_text="An attack is rolling out").click(button="right")
    assert menu.get_by_role("menuitem", name="Reply").get_attribute("aria-disabled") == "true"
    menu.get_by_role("menuitem", name="Delete").click()
    toast(t, "Moved to Deleted.")
    assert t.m.locator(".os-mail-schrijf").is_visible(), "het antwoord waar je aan bezig was staat er nog"
    map_(t, "Deleted")
    t.m.locator(".os-mail-rij").click(button="right")
    assert menu.get_by_role("menuitem").all_inner_texts() == ["Open", "Restore", "Delete forever"]


@pytest.mark.parametrize("breedte,hoogte", [(320, 640), (390, 844), (844, 390), (768, 1024)])
def test_op_een_klein_scherm_past_alles_en_is_het_te_raken(mail, breedte, hoogte):
    t = mail(breedte=breedte, hoogte=hoogte, touch=True)
    w = t.stand.wereld
    w._bewaar({"id": None, "adres": "mara@bucky.net"}, "mara", {"subject": "A long subject about the night shift on Saturday and Sunday", "body": "x " * 400, "to": [IK, "nova@bucky.net"], "attachments": [{"filename": "a-rather-long-file-name-for-a-phone.txt", "content": "x"}]}, w.klok() - 60)
    t.m.get_by_role("button", name="Refresh").click()
    t.m.locator(".os-mail-rij", has_text="A long subject").wait_for()

    def goed(wat):
        geen_overloop(t.pg)
        te_breed = t.pg.evaluate("""() => [...document.querySelectorAll('.os-win.is-actief .os-mail *, .os-paneel, .os-paneel *')].filter((e) => e.checkVisibility() && !e.closest('.os-lezer, svg, .os-mail-keus'))
          .map((e) => [e.className || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.width > 1 && (r.right > innerWidth + 1 || r.left < -1)).map(([n]) => n)""")
        assert te_breed == [], (wat, te_breed)
        klein = [x for x in doelen_te_klein(t.pg, 36) if x[0]]
        assert klein == [], (wat, klein)
    goed("lijst")
    lees(t, "A long subject about the night shift on Saturday and Sunday")
    goed("bericht")
    if t.pocket:
        # De knoppen staan onder het bericht, elk 44 px of meer, en de tekst schuift erboven.
        balk, blad = t.m.locator(".os-mail-doen").bounding_box(), t.m.locator(".os-mail-blad").bounding_box()
        assert balk["y"] >= blad["y"] + blad["height"] - 1
        assert all(b["height"] >= 44 and b["width"] >= 44 for b in (k.bounding_box() for k in t.m.locator(".os-mail-doe").all()))
    knop(t, "Reply all").click()
    goed("antwoord")
    t.m.get_by_role("button", name="Attach files").click()
    goed("kiezer")
    t.pg.keyboard.press("Escape")
    t.m.locator(".os-mail-schrijf .os-mail-terug").click() if t.m.locator(".os-mail-schrijf .os-mail-terug").is_visible() else None
    map_(t, "Deleted")
    t.m.get_by_text("Nothing here.").wait_for()
    goed("deleted")


@pytest.mark.parametrize("breedte,hoogte", [(390, 844), (844, 390)])
def test_op_een_telefoon_ligt_een_melding_niet_over_wat_je_nodig_hebt(mail, breedte, hoogte):
    t = mail(breedte=breedte, hoogte=hoogte, touch=True)
    if breedte > hoogte:
        # Op zijn kant is er weinig hoogte. Alle mappen staan er toch in een keer, zonder schuiven.
        assert t.pg.evaluate("() => { const e = document.querySelector('.os-mail-zij'); return e.scrollHeight <= e.clientHeight; }")
    lees(t, "Relay 7 is quiet again")
    t.m.locator(".os-mail-bijlage > button").click()
    t.m.get_by_role("button", name="Save to Files").click()

    def raakt(wat):
        a = t.pg.locator(".os-toast").last.bounding_box()
        return [k for k in wat if (b := t.pg.locator(k).first.bounding_box()) and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"] and a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"]]
    toast(t, "Saved as")
    assert raakt([".os-mail-doen", ".os-mail-bericht > .os-mail-terug", ".os-tabs"]) == []
    knop(t, "Delete").click()
    toast(t, "Moved to Deleted.")
    assert raakt([".os-mail-zij", ".os-mail-balk", ".os-tabs"]) == []
