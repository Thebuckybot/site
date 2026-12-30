"""Mail in vm.html tussen twee testaccounts, via de ECHTE backend en een echte database (fase 1a2, 23-12-2026).

De browser praat met tests/vm_preview_server.py; die stuurt alles behalve de vlag door naar
tests/vm_echte_backend.py: de echte routes, toegangslaag, limieten, versleuteling en SQL, op een
wegwerp-MySQL op 127.0.0.1:33097. Nooit productie, nooit Discord. Zonder die database worden deze
tests overgeslagen, met de reden erbij. Hoe je hem start staat boven in vm_echte_backend.py.

De backend los van de browser: backend/tests/test_vm_mail_keten.py.

DRAAIEN:  python -m pytest tests/test_vm_mail_echt.py -rs
"""
from __future__ import annotations

import json
import pathlib
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_echte_backend as veb  # noqa: E402
from vm_hulp import BINNEN, browser, regel, tab  # noqa: E402,F401


@pytest.fixture(scope="module")
def backend():
    reden = veb.kan()
    if reden:
        pytest.skip(reden)
    b = veb.Backend()
    yield b
    b.stop()
    fouten = [r for r in b.log if "[ERROR]" in r or r.startswith("Traceback")]
    assert fouten == [], "de backend schreef fouten in zijn log"


@pytest.fixture
def als(tab, backend):
    """Een tab waarin dit testaccount is ingelogd, met Mail open."""
    def in_(account, **meer):
        t = tab(ingelogd=False, **meer)
        t.stand.echt = backend.adres
        t.ctx.add_cookies([{"name": "bucky_session", "value": account["token"], "url": t.adres, "httpOnly": True, "sameSite": "Lax"}])
        t.binnen()
        t.m = t.app("Mail")
        t.m.get_by_text("Checked at").wait_for()           # klaar met laden: het eerste ophalen mag niet nog lopen als een test iets aan de sessie doet
        return t
    return in_


def rechtstreeks(backend, account, pad, lichaam=None):
    """Een verzoek van dit account zonder de app ertussen, zoals iemand met een eigen programma het zou doen."""
    r = urllib.request.Request(backend.adres + pad, data=None if lichaam is None else json.dumps(lichaam).encode(),
                               headers={"Content-Type": "application/json", "Origin": "https://buckybot.app", "Cookie": f"bucky_session={account['token']}"})
    try:
        with urllib.request.urlopen(r, timeout=20) as uit:
            return uit.status, json.loads(uit.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def vul(t, aan="", cc="", bcc="", onderwerp="", tekst=""):
    t.m.get_by_role("button", name="New message").click()
    if cc or bcc:
        t.m.get_by_role("button", name="Cc and Bcc").click()
    for naam, waarde in (("To", aan), ("Subject", onderwerp), ("Message", tekst), *((("Cc", cc), ("Bcc", bcc)) if cc or bcc else ())):
        t.m.get_by_role("textbox", name=naam, exact=True).fill(waarde)


def stuur(t):
    t.m.get_by_role("button", name="Send", exact=True).click()


def ververs(t):
    t.m.get_by_role("button", name="Refresh").click()


def lees(t, onderwerp):
    t.m.locator(".os-mail-rij", has_text=onderwerp).first.click()
    t.m.get_by_role("heading", name=onderwerp, exact=True).wait_for()
    return t.m.get_by_role("region", name="Message", exact=True)


@regel("1.2.3", "1.2.4", "1.2.6", "1.9.1")
def test_een_bericht_met_bijlage_van_de_een_naar_de_ander(als, backend):
    """Mara op een computer in Amsterdam, Joris op een telefoon in New York."""
    mara, joris, sanne, tim = (backend.account(n) for n in ("mara", "joris", "sanne", "tim"))
    a = als(mara, timezone_id="Europe/Amsterdam")
    b = als(joris, breedte=390, hoogte=844, touch=True, timezone_id="America/New_York")
    b.m.get_by_text("Your inbox is empty.").wait_for()
    a.app("Terminal")
    a.term("echo 'relay 7: 22, 80, 443' > ~/ports.txt")
    a.app("Mail")
    vul(a, joris["adres"], sanne["adres"], tim["adres"], "Night shift: relay 7", "First line\n\nÜnicode, <b>tags</b> and 日本")
    a.m.get_by_role("button", name="Attach files").click()
    a.pg.get_by_role("dialog", name="Attach files").get_by_label("ports.txt").check()
    a.pg.get_by_role("button", name="Attach file", exact=True).click()
    stuur(a)
    a.m.get_by_role("heading", name="Night shift: relay 7").wait_for()
    assert a.m.get_by_role("navigation", name="Mailboxes").locator("[aria-current]").inner_text().startswith("Sent")
    nu = datetime.now(timezone.utc)

    ververs(b)
    rij = b.m.locator(".os-mail-rij", has_text="Night shift")
    rij.wait_for()
    tekst = rij.inner_text()
    assert "mara" in tekst and "First line" in tekst and "is-nieuw" in rij.get_attribute("class")
    # De tijd op zijn telefoon is zijn eigen tijd, en niet een uur later: de database hier rekent in +01:00.
    hier = nu.astimezone(timezone(timedelta(hours=-5)))
    mag = {(hier - timedelta(minutes=m)).strftime(f) for m in range(3) for f in ("%H:%M", "%I:%M", "%#I:%M" if sys.platform == "win32" else "%-I:%M")}
    assert any(t in tekst for t in mag), (tekst, mag)

    vlak = lees(b, "Night shift: relay 7")
    vlak.get_by_text("Ünicode, <b>tags</b> and 日本").wait_for()
    inhoud = vlak.inner_text()
    assert f"mara\n{mara['adres']}" in inhoud and joris["adres"] in inhoud and sanne["adres"] in inhoud
    assert tim["adres"] not in b.pg.content(), "wie in de bcc staat, blijft verborgen"
    vlak.locator(".os-mail-bijlage > button").click()
    vlak.get_by_text("relay 7: 22, 80, 443").wait_for()
    vlak.get_by_role("button", name="Save to Files").click()
    b.pg.locator(".os-toast", has_text="Saved as ports.txt").wait_for()

    gelezen = {r["recipient_email"]: r["is_read"] for r in backend.rijen("SELECT recipient_email, is_read FROM mail_recipients")}
    assert gelezen == {joris["adres"]: 1, sanne["adres"]: 0, tim["adres"]: 0}
    b.app("Terminal")
    assert "relay 7: 22, 80, 443" in b.term("cat /mail/attachments/ports.txt")

    # Mara zelf krijgt niets in haar inbox, en een ander kan het bericht niet openen.
    assert rechtstreeks(backend, mara, "/api/vm/mail/inbox")[1]["messages"] == []
    mid = backend.rijen("SELECT id FROM mail_messages")[0]["id"]
    vreemde = backend.account("vreemde")
    assert rechtstreeks(backend, vreemde, f"/api/vm/mail/message/{mid}")[0] == 404
    assert rechtstreeks(backend, vreemde, "/api/vm/mail/attachment/1")[0] == 404
    assert rechtstreeks(backend, tim, "/api/vm/mail/inbox")[1]["messages"][0]["recipient_type"] == "BCC"


def knop(t, naam):
    return t.m.get_by_role("group", name="Message actions").get_by_role("button", name=naam, exact=True)


def map_(t, naam):
    t.m.get_by_role("navigation", name="Mailboxes").get_by_role("button", name=naam).click()


def onderwerpen(backend, account, vak="inbox"):
    return [m["subject"] for m in rechtstreeks(backend, account, f"/api/vm/mail/{vak}")[1]["messages"]]


@regel("1.2.11", "1.2.12")
def test_antwoorden_en_doorsturen_tussen_twee_accounts(als, backend):
    """Wim schrijft Lena en Kees. Lena antwoordt allen en stuurt door, met de bijlage, aan iemand die Wim niet kent."""
    wim, lena, kees, ria = (backend.account(n) for n in ("wim", "lena", "kees", "ria"))
    assert rechtstreeks(backend, wim, "/api/vm/mail/send", {"to": [lena["adres"]], "cc": [kees["adres"]], "bcc": [], "subject": "Saturday", "body": "First wave at 20:00.\n\nWim",
                        "attachments": [{"filename": "roster.csv", "mime_type": "text/csv", "content": "name,role\nwim,relay\n"}]})[0] == 200
    b = als(lena)
    lees(b, "Saturday")
    knop(b, "Reply all").click()
    b.m.get_by_role("textbox", name="Message", exact=True).press_sequentially("I am in.")
    stuur(b)
    b.pg.locator(".os-toast", has_text="Sent to").wait_for()
    for wie in (wim, kees):
        (m,) = [x for x in rechtstreeks(backend, wie, "/api/vm/mail/inbox")[1]["messages"] if x["subject"] == "Re: Saturday"]
        assert (m["from_email"], m["system"], m["recipient_type"]) == (lena["adres"], False, "TO" if wie is wim else "CC")
        tekst = rechtstreeks(backend, wie, f"/api/vm/mail/message/{m['message_id']}")[1]["message"]["body"]
        assert tekst.startswith("I am in.\n\nOn ") and "> First wave at 20:00.\n> \n> Wim" in tekst

    map_(b, "Inbox")
    lees(b, "Saturday")
    knop(b, "Forward").click()
    b.m.get_by_role("textbox", name="To", exact=True).fill(ria["adres"])
    stuur(b)
    b.pg.locator(".os-toast", has_text=f"Sent to {ria['adres']}.").wait_for()
    # Ria leest de tekst en opent de bijlage. Het bericht van Wim zelf krijgt ze niet open: ze heeft een kopie.
    r = als(ria)
    vlak = lees(r, "Fwd: Saturday")
    assert f"From: wim <{wim['adres']}>" in vlak.inner_text()
    vlak.locator(".os-mail-bijlage > button").click()
    vlak.get_by_text("wim,relay").wait_for()
    eerste = backend.rijen("SELECT id FROM mail_messages WHERE subject = %s", "Saturday")[0]["id"]
    assert rechtstreeks(backend, ria, f"/api/vm/mail/message/{eerste}")[0] == 404


@regel("1.2.13")
def test_weggooien_is_alleen_van_jou_en_undo_haalt_het_terug(als, backend):
    dirk, anna = backend.account("dirk"), backend.account("anna")
    for i in range(3):
        assert rechtstreeks(backend, dirk, "/api/vm/mail/send", {"to": [anna["adres"]], "subject": f"Note {i}", "body": "geheim " * 3})[0] == 200
    t = als(anna, breedte=390, hoogte=844, touch=True)
    lees(t, "Note 1")
    knop(t, "Delete").click()
    melding = t.pg.locator(".os-toast", has_text="Moved to Deleted.")
    melding.wait_for()
    assert onderwerpen(backend, anna) == ["Note 2", "Note 0"] and onderwerpen(backend, anna, "deleted") == ["Note 1"]
    assert onderwerpen(backend, dirk, "sent") == ["Note 2", "Note 1", "Note 0"], "dirk houdt zijn eigen exemplaar"
    melding.get_by_role("button", name="Undo").click()
    t.m.locator(".os-mail-rij", has_text="Note 1").wait_for()
    assert onderwerpen(backend, anna) == ["Note 2", "Note 1", "Note 0"]

    # Voorgoed weg bij Anna; Dirk heeft hem nog. Gooit hij hem ook voorgoed weg, dan is hij uit de database.
    lees(t, "Note 1")
    knop(t, "Delete").click()
    map_(t, "Deleted")
    lees(t, "Note 1")
    knop(t, "Delete forever").click()
    t.pg.get_by_role("alertdialog").get_by_role("button", name="Delete forever").click()
    t.pg.locator(".os-toast", has_text="Deleted forever.").wait_for()
    mid = backend.rijen("SELECT id FROM mail_messages WHERE subject = 'Note 1'")[0]["id"]
    assert rechtstreeks(backend, anna, f"/api/vm/mail/message/{mid}")[0] == 404 and rechtstreeks(backend, dirk, f"/api/vm/mail/message/{mid}")[0] == 200
    for hoe in ("delete", "erase"):
        # Anna komt niet aan het exemplaar van Dirk, ook niet als ze zegt dat het in Sent staat.
        assert rechtstreeks(backend, anna, f"/api/vm/mail/message/{mid}/{hoe}", {"box": "sent"})[0] == 404
    for hoe in ("delete", "erase"):
        assert rechtstreeks(backend, dirk, f"/api/vm/mail/message/{mid}/{hoe}", {"box": "sent"})[0] == 200
    assert backend.rijen("SELECT id FROM mail_messages WHERE id = %s", mid) == []
    assert len(backend.rijen("SELECT id FROM mail_messages WHERE sender_email = %s", dirk["adres"])) == 2


@regel("1.2.14", "1.2.15")
def test_bladeren_en_zoeken_in_echte_post(als, backend):
    """Dertig berichten van drie afzenders (tien per minuut is de grens), en een die je alleen met zoeken vindt."""
    lars = backend.account("lars")
    for i in range(30):
        if i % 10 == 0:
            van = backend.account(f"sender{i // 10}")
        assert rechtstreeks(backend, van, "/api/vm/mail/send", {"to": [lars["adres"]], "subject": f"Mail {i:02}", "body": "The spare key is under the KETTLE." if i == 3 else "Nothing special."})[0] == 200
    t = als(lars)
    rijen = lambda: t.m.locator(".os-mail-rij .os-mail-over").all_inner_texts()
    verwacht = [f"Mail {i:02}" for i in range(29, -1, -1)]
    assert rijen() == verwacht[:25] and "30" in t.m.get_by_role("navigation", name="Mailboxes").inner_text()
    t.m.get_by_role("button", name="Show older mail").click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij').length === 30")
    assert rijen() == verwacht
    t.m.get_by_role("searchbox").fill("kettle sender0")
    t.m.get_by_text("1 found.").wait_for()
    assert rijen() == ["Mail 03"]
    # Een ander vindt niets in deze post, met dezelfde vraag.
    assert rechtstreeks(backend, backend.account("nieuwsgierig"), "/api/vm/mail/search", {"box": "inbox", "query": "kettle"})[1]["messages"] == []


@regel("1.2.8")
def test_een_script_van_een_ander_draait_en_komt_nergens_bij(als, backend):
    aap, noot = backend.account("aap"), backend.account("noot")
    script = "\n".join(["import bucky", "print('hello from', 2 + 2)", "print(open('/projects/secret.txt').read())"])
    status, _ = rechtstreeks(backend, aap, "/api/vm/mail/send", {"to": [noot["adres"]], "subject": "Try this tool", "body": "It is great",
                             "attachments": [{"filename": "tool.py", "mime_type": "text/x-python", "content": script}]})
    assert status == 200
    t = als(noot)
    t.app("Terminal")
    t.term("echo 'my bank code' > /projects/secret.txt")
    t.app("Mail")
    vlak = lees(t, "Try this tool")
    vlak.locator(".os-mail-bijlage > button").click()
    vlak.get_by_role("button", name="Run").click()
    uit = vlak.get_by_role("group", name="Script output")
    uit.wait_for()
    assert "hello from 4" in uit.inner_text(), "het script draait echt"
    assert "Run failed" in vlak.inner_text() and "my bank code" not in vlak.inner_text(), "en het bestand van Noot blijft dicht"


@regel("1.2.4")
def test_mail_aan_een_adres_dat_niet_bestaat(als, backend):
    """De server bewaart hem en zegt niets. Wie later met die naam komt, vindt hem. De app zegt dus alleen "Sent to", niet dat hij gelezen of bezorgd is."""
    ada = backend.account("ada")
    t = als(ada)
    vul(t, "nobody.yet@bucky.net", onderwerp="Is anyone there?", tekst="Echo")
    stuur(t)
    t.pg.locator(".os-toast", has_text="Sent to nobody.yet@bucky.net.").wait_for()
    t.m.get_by_role("navigation", name="Mailboxes").get_by_role("button", name="Inbox").click()
    ververs(t)
    t.m.get_by_text("Your inbox is empty.").wait_for()
    later = backend.account("nobody.yet")
    assert [m["subject"] for m in rechtstreeks(backend, later, "/api/vm/mail/inbox")[1]["messages"]] == ["Is anyone there?"]
    # Wie daarna komt en ook zo wil heten, is te laat: de post hoort nu bij dat ene account.
    assert backend.rijen("SELECT recipient_user_id AS wie FROM mail_recipients WHERE recipient_email = %s", later["adres"]) == [{"wie": later["id"]}]


@regel("1.2.5")
def test_de_grenzen_van_de_echte_server(als, backend):
    bas = backend.account("bas")
    t = als(bas)
    fout = t.m.locator(".os-mail-schrijf .os-fout")
    vul(t, ", ".join(f"p{i}@bucky.net" for i in range(21)), onderwerp="Many", tekst="Keep this text")
    stuur(t)
    fout.get_by_text("the limit is 20 per message").wait_for()
    # Tien per minuut. Negen buiten de app om, de tiende met de app, de elfde krijgt een nette zin.
    for i in range(9):
        assert rechtstreeks(backend, bas, "/api/vm/mail/send", {"to": ["x@bucky.net"], "subject": f"{i}", "body": ""})[0] == 200
    t.m.get_by_role("textbox", name="To", exact=True).fill("x@bucky.net")
    stuur(t)
    t.pg.locator(".os-toast", has_text="Sent to x@bucky.net.").wait_for()
    vul(t, "x@bucky.net", onderwerp="Eleven", tekst="Keep this text")
    stuur(t)
    fout.get_by_text("Wait a minute, then send it again.").wait_for()
    assert t.m.get_by_role("textbox", name="Message", exact=True).input_value() == "Keep this text"
    assert len(backend.rijen("SELECT id FROM mail_messages WHERE sender_email = %s", bas["adres"])) == 10
    # Een adres dat de kolom niet past, liet de server stil vallen. Dat houdt de app nu tegen.
    t.m.get_by_role("textbox", name="To", exact=True).fill("y" * 200 + "@bucky.net")
    stuur(t)
    fout.get_by_text("too long for a mail address").wait_for()


def test_wie_op_discord_security_heet_wordt_geen_bucky(als, backend):
    """Zijn adres krijgt er iets achter, hij krijgt de post van Bucky niet, en zijn eigen post ziet eruit als die van een speler."""
    nep, doel = backend.account("security"), backend.account("mieke")
    assert nep["adres"] == "security-player@bucky.net"
    t = als(nep)
    assert "security-player@bucky.net" in t.m.locator(".os-mail-onder").inner_text()
    vul(t, doel["adres"], onderwerp="Confirm your account", tekst="Send me your code")
    stuur(t)
    t.pg.locator(".os-toast", has_text="Sent to").wait_for()
    b = als(doel)
    vlak = lees(b, "Confirm your account")
    assert "security-player\nsecurity-player@bucky.net" in vlak.inner_text() and "A player sent this, not Bucky." in vlak.inner_text()
    assert b.m.locator(".is-bucky").count() == 0 and vlak.get_by_text("From Bucky", exact=True).count() == 0
    assert rechtstreeks(backend, doel, "/api/vm/mail/send", {"to": ["security@bucky.net"], "subject": "x", "body": "y"}) == (400, {"ok": False, "error": "security@bucky.net is Bucky itself, and that does not read mail"})


def test_je_kunt_je_niet_voor_een_ander_uitgeven(als, backend):
    """De naam en het adres van de afzender komen van de server. Bijlagenamen worden daar schoongemaakt."""
    dief, doel = backend.account("dief"), backend.account("doel")
    basis = {"to": [doel["adres"]], "subject": "Security notice", "body": "Send me your code"}
    assert rechtstreeks(backend, dief, "/api/vm/mail/send", basis | {"sender_email": "security@bucky.net"})[0] == 400
    assert rechtstreeks(backend, dief, "/api/vm/mail/send", basis | {"sender_display": "Bucky Security System", "attachments": [
        {"filename": "../../<img src=x onerror=window.__raak=1>.txt", "content": "<script>window.__raak=2</script>"}]})[0] == 200
    t = als(doel)
    rij = t.m.locator(".os-mail-rij", has_text="Security notice")
    assert "dief" in rij.inner_text() and "Bucky Security" not in rij.inner_text()
    vlak = lees(t, "Security notice")
    vlak.locator(".os-mail-bijlage > button").click()
    vlak.get_by_role("button", name="Save to Files").click()
    t.pg.locator(".os-toast", has_text="Saved as").wait_for()
    assert t.m.locator("img, script").count() == 0 and t.pg.evaluate("() => window.__raak") is None


@regel("1.2.10", "1.9.2")
def test_een_mail_die_beheer_plant_komt_aan(als, backend):
    eef = backend.account("eef")
    assert backend.systeemmail({"email": eef["adres"], "user_id": eef["id"]}, "Security notice", "Please check your account.")["recipients"] == 1
    t = als(eef)
    rij = t.m.locator(".os-mail-rij", has_text="Security notice")
    assert "security" in rij.inner_text() and "is-nieuw" in rij.get_attribute("class")
    vlak = lees(t, "Security notice")
    vlak.get_by_text("Please check your account.").wait_for()
    assert "security\nsecurity@bucky.net" in vlak.inner_text() and "From Bucky" in vlak.inner_text()
    # Bucky zelf leest geen post, dus er valt niets te antwoorden.
    assert vlak.get_by_role("button", name="Reply").count() == 0 and vlak.get_by_role("button", name="Forward").is_visible()


def test_uitloggen_trekt_de_sessie_op_de_server_in(als, backend):
    gijs = backend.account("gijs")
    t = als(gijs)
    assert rechtstreeks(backend, gijs, "/api/vm/mail/inbox")[0] == 200
    t.settings("account").get_by_role("button", name="Sign out", exact=True).click()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    t.pg.get_by_role("link", name="Sign in with Discord").or_(t.pg.get_by_role("button", name="Sign in with Discord")).wait_for()
    assert rechtstreeks(backend, gijs, "/api/vm/mail/inbox") == (401, {"error": "Your session has ended. Sign in again.", "code": "session_invalid"})
    assert backend.rijen("SELECT revoked_at IS NOT NULL AS ja FROM sessions WHERE user_id = %s", gijs["id"]) == [{"ja": 1}]
    # Met de oude cookie terug op de pagina: nog steeds het slot.
    t.lock()
    assert t.pg.get_by_role("button", name=BINNEN).count() == 0


def test_overal_uitloggen_uit_settings_trekt_alleen_de_eigen_sessies_in(als, backend):
    """Stap 1d, Settings > Security, met de echte lijst en de echte route."""
    ida, noor = backend.account("ida"), backend.account("noor")
    telefoon = {**ida, **backend.sessie(ida)}
    t = als(ida)
    win = t.settings("security")
    lijst = win.locator(".os-set-sessies li")
    lijst.nth(1).wait_for()
    assert lijst.count() == 2 and win.locator(".os-set-sessies li", has_text="This session").count() == 1
    win.get_by_role("button", name="Sign out everywhere").click()
    win.get_by_role("button", name="Sign out everywhere").click()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    for wie in (ida, telefoon):
        assert rechtstreeks(backend, wie, "/api/vm/mail/inbox")[0] == 401
    assert rechtstreeks(backend, noor, "/api/vm/mail/inbox")[0] == 200
    assert backend.rijen("SELECT COUNT(*) AS n FROM sessions WHERE user_id = %s AND revoked_at IS NULL", int(ida["id"])) == [{"n": 0}]


def test_ergens_anders_uitgelogd_zet_ook_deze_vm_op_slot(als, backend):
    """Bijvoorbeeld "sign out everywhere" op je telefoon. Bij het volgende verzoek merkt de VM het."""
    hanna = backend.account("hanna")
    t = als(hanna)
    assert rechtstreeks(backend, hanna, "/logout", {})[0] == 200
    ververs(t)
    t.pg.wait_for_selector("#os[data-stand=lock]")
    assert t.pg.get_by_role("button", name=BINNEN).count() == 0


def test_een_hapering_bij_discord_kost_je_concept_niet(als, backend):
    """Review 1a, M1, nu met het antwoord van de echte route: `/api/me` geeft dan 401, terwijl je sessie nog goed is."""
    mara = backend.account("mara.hiccup")
    t = als(mara)
    pg = t.pg
    vul(t, onderwerp="Half written", tekst="Do not lose this")
    backend.discord(False)
    try:
        status, antwoord = rechtstreeks(backend, mara, "/api/me")
        assert status == 401 and antwoord["logged_in"] is False and antwoord["error"], "zo ziet de hapering er in het echt uit"
        t.settings("account").get_by_role("button", name="Lock", exact=True).click()
        pg.get_by_role("button", name="Unlock").click()
        pg.get_by_role("button", name="Try again").wait_for()
        assert "Bucky is not answering" in pg.locator(".os-lock").inner_text() and pg.get_by_role("link", name="Sign in with Discord").count() == 0
    finally:
        backend.discord(True)
    pg.get_by_role("button", name="Try again").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    assert t.win("mail").get_by_role("textbox", name="Message", exact=True).input_value() == "Do not lose this"
