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
    for naam, waarde in (("To", aan), ("Cc", cc), ("Bcc", bcc), ("Subject", onderwerp), ("Message", tekst)):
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
    a.m.get_by_role("textbox", name="Attach", exact=True).fill("~/ports.txt")
    a.m.get_by_role("button", name="Attach", exact=True).click()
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
    assert f"mara <{mara['adres']}>" in inhoud and joris["adres"] in inhoud and sanne["adres"] in inhoud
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
    assert "security <security@bucky.net>" in vlak.inner_text()


def test_uitloggen_trekt_de_sessie_op_de_server_in(als, backend):
    gijs = backend.account("gijs")
    t = als(gijs)
    assert rechtstreeks(backend, gijs, "/api/vm/mail/inbox")[0] == 200
    t.app("Settings")
    t.win("settings").get_by_role("button", name="Sign out").first.click()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    t.pg.get_by_role("link", name="Sign in with Discord").or_(t.pg.get_by_role("button", name="Sign in with Discord")).wait_for()
    assert rechtstreeks(backend, gijs, "/api/vm/mail/inbox") == (401, {"error": "Your session has ended. Sign in again.", "code": "session_invalid"})
    assert backend.rijen("SELECT revoked_at IS NOT NULL AS ja FROM sessions WHERE user_id = %s", gijs["id"]) == [{"ja": 1}]
    # Met de oude cookie terug op de pagina: nog steeds het slot.
    t.lock()
    assert t.pg.get_by_role("button", name=BINNEN).count() == 0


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
        t.app("Settings").get_by_role("button", name="Lock").click()
        pg.get_by_role("button", name="Unlock").click()
        pg.get_by_role("button", name="Try again").wait_for()
        assert "Bucky is not answering" in pg.locator(".os-lock").inner_text() and pg.get_by_role("link", name="Sign in with Discord").count() == 0
    finally:
        backend.discord(True)
    pg.get_by_role("button", name="Try again").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    assert t.win("mail").get_by_role("textbox", name="Message", exact=True).input_value() == "Do not lose this"
