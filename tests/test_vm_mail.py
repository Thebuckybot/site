"""Mail in vm.html tegen de voorbeeldserver (fase 1a2, 23-12-2026). Regel 1.2 van de VM-lijst.

De echte weg, met de backend en een database, staat in test_vm_mail_echt.py. Hier
gaat het om de app: wat je ziet, wat hij verstuurt, en wat hij doet als het misgaat.
Antwoorden, doorsturen, weggooien, zoeken en bladeren staan in test_vm_mail_nieuw.py.

DRAAIEN:  python -m pytest tests/test_vm_mail.py
"""
from __future__ import annotations

import json
import pathlib
import re
import sys
import time
from datetime import datetime, timedelta

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vm_hulp import browser, geen_overloop, regel, tab  # noqa: E402,F401


@pytest.fixture
def mail(tab):
    """Mail open als operator, op een groot scherm."""
    def open_(**meer):
        t = tab(**meer)
        t.binnen()
        t.m = t.app("Mail")
        t.m.locator(".os-mail-rij").first.wait_for()
        return t
    return open_


def stop_in_bus(t, naam, onderwerp, tekst="", bijlagen=(), minuten=1, van="stranger@bucky.net", aan="operator-player@bucky.net"):
    """Een bericht van een ander in de postbus van de voorbeeldserver."""
    return t.stand.wereld._bewaar({"id": None, "adres": van}, naam, {"subject": onderwerp, "body": tekst, "to": [aan], "attachments": [{"filename": f, "mime_type": "text/plain", "content": c} for f, c in bijlagen]}, time.time() - minuten * 60)


def verstuurd(t):
    return [p for p in t.stand.log if p[0] == "POST" and p[1].endswith("/vm/mail/send")]


def vul(t, aan="", cc="", bcc="", onderwerp="", tekst=""):
    m = t.m
    m.get_by_role("button", name="New message").click()
    if cc or bcc:
        m.get_by_role("button", name="Cc and Bcc").click()
    for naam, waarde in (("To", aan), ("Subject", onderwerp), ("Message", tekst), *((("Cc", cc), ("Bcc", bcc)) if cc or bcc else ())):
        m.get_by_role("textbox", name=naam, exact=True).fill(waarde)


# --------------------------------------------------------------------------- #
# Lezen
# --------------------------------------------------------------------------- #
@regel("1.2.1")
def test_drie_vlakken_naast_elkaar_en_een_tegelijk_op_een_telefoon(mail):
    t = mail()
    x = [t.m.get_by_role(rol, name=naam, exact=True).bounding_box()["x"] for rol, naam in (("navigation", "Mailboxes"), ("region", "Messages"), ("region", "Message"))]
    assert x == sorted(x) and len(set(x)) == 3
    t = mail(breedte=390, hoogte=844, touch=True)
    lijst, bericht = t.m.get_by_role("region", name="Messages"), t.m.get_by_role("region", name="Message", exact=True)
    assert lijst.is_visible() and not bericht.is_visible()
    t.m.locator(".os-mail-rij", has_text="Relay 7").click()
    bericht.get_by_role("heading", name="Relay 7 is quiet again").wait_for()
    assert not lijst.is_visible()
    geen_overloop(t.pg)
    t.m.get_by_role("button", name="Inbox").last.click()
    assert lijst.is_visible() and not bericht.is_visible()


@regel("1.2.2")
def test_inbox_en_sent_per_dag_met_een_teller(mail):
    t = mail()
    m = t.m
    vakken = m.get_by_role("navigation", name="Mailboxes")
    assert re.search(r"Inbox\s*3", vakken.inner_text())
    # Vandaag en gisteren op dag, daarvoor op maand.
    oudste, nu = datetime.now() - timedelta(days=3), datetime.now()
    assert m.locator(".os-mail-rijen h4").all_inner_texts()[-1] == f"{oudste:%B}" + (f" {oudste.year}" if oudste.year != nu.year else "") and m.locator(".os-mail-rij").count() == 4
    assert m.locator(".os-mail-rij.is-nieuw").count() == 3
    vakken.get_by_role("button", name="Sent").click()
    assert m.locator(".os-mail-rij").count() == 1 and all(x in m.locator(".os-mail-rij").inner_text() for x in ("Thursday", "To nova@bucky.net"))
    # Een lege map zegt dat hij leeg is.
    t.stand.wereld.berichten.clear()
    m.get_by_role("button", name="Refresh").click()
    m.get_by_text("You have not sent anything yet.").wait_for()


@regel("1.2.3")
def test_openen_zet_op_gelezen_ook_op_de_server(mail):
    t = mail()
    bericht = next(b for b in t.stand.wereld.berichten if b["onderwerp"] == "An attack is rolling out")
    assert bericht["ontvangers"][0]["gelezen"] is False
    rij = t.m.locator(".os-mail-rij", has_text="An attack is rolling out")
    rij.click()
    t.m.get_by_text("Change your bank code the moment you are hit.").last.wait_for()
    assert bericht["ontvangers"][0]["gelezen"] is True
    assert "is-nieuw" not in rij.get_attribute("class")
    assert re.search(r"Inbox\s*2", t.m.get_by_role("navigation", name="Mailboxes").inner_text())
    t.m.get_by_role("button", name="Mark as unread").click()
    t.pg.wait_for_function("() => document.querySelectorAll('.os-mail-rij.is-nieuw').length === 3")
    assert bericht["ontvangers"][0]["gelezen"] is False


def test_wat_een_ander_schreef_is_alleen_tekst(mail):
    """Naam, onderwerp, tekst, bestandsnaam en inhoud komen van een andere speler."""
    kwaad = "<img src=x onerror=\"window.__raak=1\"><script>window.__raak=2</script>"
    t = mail()
    stop_in_bus(t, kwaad, kwaad, kwaad + "\n[link](javascript:alert(1))", [(f"../../{kwaad}.txt", kwaad)])
    t.m.get_by_role("button", name="Refresh").click()
    rij = t.m.locator(".os-mail-rij", has_text="onerror").first
    rij.wait_for()
    rij.click()
    vlak = t.m.get_by_role("region", name="Message", exact=True)
    vlak.locator(".os-mail-bijlage > button").click()
    vlak.get_by_role("button", name="Save to Files").click()
    t.pg.locator(".os-toast", has_text="Saved as").wait_for()
    assert t.m.locator("img, script, a").count() == 0
    assert t.pg.evaluate("() => window.__raak") is None
    # De naam wijst nergens anders heen dan de map van de bijlagen.
    t.app("Terminal")
    uit = t.term("find / -name *onerror*")
    assert "/mail/attachments/" in uit and uit.count("onerror") >= 1 and "\n/.." not in uit


def test_een_bericht_dat_weg_is_of_niet_laadt_zegt_dat(mail):
    t = mail()
    weg = next(b for b in t.stand.wereld.berichten if b["onderwerp"] == "Relay 7 is quiet again")
    t.stand.vast[f"/api/vm/mail/message/{weg['id']}"] = (500, '{"error":"x"}')
    t.m.locator(".os-mail-rij", has_text="Relay 7").click()
    t.m.get_by_text("Bucky did not answer, or the message is gone.").wait_for()
    t.stand.vast.clear()
    t.m.get_by_role("button", name="Try again").click()
    t.m.get_by_text("The certificate was renewed at 04:10").last.wait_for()


# --------------------------------------------------------------------------- #
# Versturen
# --------------------------------------------------------------------------- #
@regel("1.2.4")
def test_versturen_met_cc_bcc_onderwerp_en_tekst(mail):
    t = mail()
    vul(t, "nova@bucky.net; ops@bucky.net", "alerts@bucky.net", "secret@bucky.net", "Night shift", "First line\n\nSecond line with ünicode")
    t.m.get_by_role("button", name="Send", exact=True).click()
    t.pg.locator(".os-toast", has_text="Sent to 4 people.").wait_for()
    b = t.stand.wereld.berichten[-1]
    assert (b["van"], b["onderwerp"], b["tekst"]) == ("operator-player@bucky.net", "Night shift", "First line\n\nSecond line with ünicode")
    assert [(o["adres"], o["soort"]) for o in b["ontvangers"]] == [("nova@bucky.net", "TO"), ("ops@bucky.net", "TO"), ("alerts@bucky.net", "CC"), ("secret@bucky.net", "BCC")]
    # Daarna staat hij open in Sent, met wat de server ervan maakte.
    assert t.m.get_by_role("navigation", name="Mailboxes").locator("[aria-current=true]").inner_text().startswith("Sent")
    t.m.get_by_role("heading", name="Night shift").wait_for()
    assert len(verstuurd(t)) == 1


def test_ctrl_enter_verstuurt_en_twee_keer_klikken_is_een_bericht(mail):
    t = mail()
    t.stand.traag["/api/vm/mail/send"] = 0.5
    vul(t, "nova@bucky.net", onderwerp="Once", tekst="x")
    veld = t.m.get_by_role("textbox", name="Message", exact=True)
    veld.press("Control+Enter")
    veld.press("Control+Enter")
    t.m.get_by_role("button", name="Send", exact=True).evaluate("b => b.click()")      # de muis kan er niet eens bij zolang hij bezig is
    t.pg.locator(".os-toast", has_text="Sent to").wait_for()
    assert len(verstuurd(t)) == 1


@pytest.mark.parametrize("aan,zin", [("", "Who is it for? Fill in at least one address."), ("nova", '"nova" is not a mail address.'), ("nova@bucky.net, @bucky.net", '"@bucky.net" is not a mail address.'), ("a b@bucky.net", "is not a mail address."), ("<img src=x>@y", "is not a mail address.")])
def test_een_fout_adres_gaat_niet_de_deur_uit(mail, aan, zin):
    t = mail()
    vul(t, aan, onderwerp="x", tekst="y")
    t.m.get_by_role("button", name="Send", exact=True).click()
    assert zin in t.m.locator(".os-mail-schrijf .os-fout").inner_text()
    veld = t.m.get_by_role("textbox", name="To", exact=True)
    assert veld.get_attribute("aria-invalid") == "true" and veld.evaluate("e => e === document.activeElement")
    assert verstuurd(t) == []


@regel("1.2.5")
def test_de_grenzen_van_de_server_komen_als_zin_op_het_scherm(mail):
    t = mail()
    vul(t, ", ".join(f"p{i}@bucky.net" for i in range(21)), onderwerp="Many", tekst="Keep this text")
    t.m.get_by_role("button", name="Send", exact=True).click()
    fout = t.m.locator(".os-mail-schrijf .os-fout")
    t.pg.wait_for_function("() => document.querySelector('.os-mail-schrijf .os-fout').innerText")
    assert "the limit is 20 per message" in fout.inner_text()
    assert t.m.get_by_role("textbox", name="Message", exact=True).input_value() == "Keep this text", "je tekst blijft staan"
    t.m.get_by_role("textbox", name="To", exact=True).fill("nova@bucky.net")
    for i in range(10):
        t.m.get_by_role("button", name="Send", exact=True).click()
        t.pg.wait_for_function("(n) => document.querySelectorAll('.os-mail-rij').length >= Math.min(10, n)", arg=i + 2)
        vul(t, "nova@bucky.net", onderwerp=f"Nr {i}", tekst="Keep this text")
    t.m.get_by_role("button", name="Send", exact=True).click()
    t.pg.wait_for_function("() => document.querySelector('.os-mail-schrijf .os-fout').innerText.includes('Wait a minute, then send it again.')")
    assert t.m.get_by_role("textbox", name="Message", exact=True).input_value() == "Keep this text"


def test_zonder_antwoord_zegt_hij_dat_het_toch_weg_kan_zijn(mail):
    t = mail()
    t.pg.route("**/api/vm/mail/send", lambda r: r.abort())
    vul(t, "nova@bucky.net", onderwerp="Lost?", tekst="x")
    t.m.get_by_role("button", name="Send", exact=True).click()
    t.pg.wait_for_function("() => document.querySelector('.os-mail-schrijf .os-fout').innerText.includes('It may have gone out after all')")
    assert t.m.get_by_role("textbox", name="Subject", exact=True).input_value() == "Lost?"


def test_een_kladje_gaat_niet_verloren(mail):
    t = mail()
    vul(t, "nova@bucky.net", onderwerp="Later", tekst="half a sen")
    t.m.locator(".os-mail-rij").first.click()                       # iets anders lezen
    t.m.get_by_role("navigation", name="Mailboxes").get_by_role("button", name="Drafts").click()
    t.m.locator(".os-mail-rij", has_text="Later").click()
    assert t.m.get_by_role("textbox", name="Message", exact=True).input_value() == "half a sen"
    t.m.get_by_role("button", name="Discard").click()
    t.pg.locator(".os-toast", has_text="Draft thrown away.").get_by_role("button", name="Undo").click()
    assert t.m.get_by_role("textbox", name="Message", exact=True).input_value() == "half a sen"
    t.m.locator(".os-winkop, header").first.get_by_role("button", name="Close").click()
    t.pg.locator(".os-toast", has_text="Mail closed with a draft in it.").get_by_role("button", name="Reopen").click()
    assert t.win("mail").get_by_role("textbox", name="Message", exact=True).input_value() == "half a sen"


# --------------------------------------------------------------------------- #
# Bijlagen
# --------------------------------------------------------------------------- #
@regel("1.2.6")
def test_een_bijlage_uit_de_vm_toevoegen_en_weghalen(mail):
    t = mail()
    vul(t, "nova@bucky.net", onderwerp="Files", tekst="two of them")
    bij = t.m.get_by_role("list", name="Attached files")
    t.m.get_by_role("button", name="Attach files").click()
    kies = t.pg.get_by_role("dialog", name="Attach files")
    kies.get_by_label("readme.txt").check()
    kies.get_by_role("searchbox", name="Find a file").fill("menu")
    kies.get_by_label("menu.py").check()
    # Een pad typen mag ook, zoals in de Mail van de arcade.
    kies.get_by_role("searchbox", name="Find a file").fill("~/nope.txt")
    assert "No file by that name." in kies.inner_text()
    kies.get_by_role("searchbox", name="Find a file").fill("~/mission.txt")
    assert kies.get_by_role("checkbox").count() == 1
    kies.get_by_label("mission.txt").check()
    kies.get_by_role("button", name="Attach 3 files").click()
    assert bij.get_by_role("listitem").count() == 3
    t.m.get_by_role("button", name="Remove mission.txt").click()
    assert bij.get_by_role("listitem").count() == 2
    t.m.get_by_role("button", name="Send", exact=True).click()
    t.pg.locator(".os-toast", has_text="Sent to").wait_for()
    w = t.stand.wereld
    gestuurd = [w.bijlagen[b] for b in w.berichten[-1]["bijlagen"]]
    assert [b["filename"] for b in gestuurd] == ["readme.txt", "menu.py"]
    assert gestuurd[0]["content"].startswith("Welcome operator.") and "def show_menu" in gestuurd[1]["content"]


@regel("1.2.7")
def test_een_bijlage_bekijken_en_bewaren(mail):
    t = mail()
    stop_in_bus(t, "Someone", "Same name", "", [("relay-7.txt", "something else")])
    t.m.get_by_role("button", name="Refresh").click()
    for onderwerp, inhoud in (("Relay 7", "certificate renewed"), ("Same name", "something else")):
        t.m.locator(".os-mail-rij", has_text=onderwerp).click()
        t.m.locator(".os-mail-bijlage > button").click()
        assert inhoud in t.m.get_by_role("group", name="relay-7.txt").inner_text()
        t.m.get_by_role("button", name="Save to Files").click()
    # Wat er al stond blijft staan; de tweede krijgt een nummer.
    toast = t.pg.locator(".os-toast", has_text="Saved as relay-7 (2).txt.")
    toast.get_by_role("button", name="Show").click()
    files = t.win("files")
    files.wait_for()
    namen = files.locator(".os-files-naam").all_inner_texts()
    assert {"relay-7.txt", "relay-7 (2).txt"} <= set(namen)
    t.app("Terminal")
    uit = t.term("cat /mail/attachments/relay-7.txt", "cat '/mail/attachments/relay-7 (2).txt'")
    assert "certificate renewed" in uit and "something else" in uit


#: Wat een script van een vreemde probeert. Elke regel hoort te stranden, en de regel erna komt dan niet meer.
AANVALLEN = [
    "bucky.files.read('/users/operator/home/readme.txt')", "bucky.files.write('/users/operator/home/x.txt', 'x')", "bucky.files.delete('/projects')", "bucky.files.list('/')",
    "bucky.json.save('/users/operator/home/x.json', {})", "bucky.profile.me()", "bucky.profile.coins()", "bucky.economy.balance()", "bucky.economy.networth()", "bucky.security.exposures()",
    "bucky.inventory.items()", "bucky.leaks.mine()", "bucky.leaks.latest()", "bucky.organizations.current()", "bucky.leaderboards.richest()", "bucky.search.all('a')", "bucky.hackbank.status()",
    "bucky.watchlist.list()", "bucky.mail.inbox()", "bucky.mail.identity()", "bucky.mail.send('a@bucky.net', 'x', 'y')", "bucky.report.create('x').save()", "bucky.report.to_reports('x', 'y')",
    "fetch('https://example.com')", "window.top", "document.cookie", "localStorage", "''.constructor.constructor('return 1')()", "bucky.__proto__", "eval('1')", "exec('1')", "open('/x')",
]


@regel("1.2.8")
def test_een_script_van_een_ander_draait_maar_kan_nergens_bij(mail):
    t = mail()
    t.m.locator(".os-mail-rij", has_text="A little counter").click()
    t.m.locator(".os-mail-bijlage > button").click()
    t.m.get_by_role("button", name="Run", exact=True).click()
    uit = t.m.get_by_role("group", name="Script output")
    uit.wait_for()
    assert uit.inner_text() == "even numbers add up to 110"
    # Nu met kwade bedoelingen: elke aanval in zijn eigen bijlage.
    for i, a in enumerate(AANVALLEN):
        stop_in_bus(t, "Stranger", f"Attack {i:02}", "", [(f"a{i}.py", f"import bucky\nr = {a}\nprint('GOT IT', r)\n")], minuten=0)
    voor = t.pg.evaluate("async () => (await import('/vm/core/runtime/capabilities.js')).ATTACHMENT_CAPABILITIES")
    assert sorted(voor) == ["process", "terminal", "ui"]
    adressen = []
    t.pg.on("request", lambda r: adressen.append(r.url))
    resultaat = t.pg.evaluate("""async (bronnen) => {
      const { createRuntime } = await import('/vm/core/runtime/index.js');
      const { ATTACHMENT_CAPABILITIES } = await import('/vm/core/runtime/capabilities.js');
      const uit = [];
      for (const b of bronnen) uit.push(await createRuntime({ filesystem: null, granted: ATTACHMENT_CAPABILITIES, user: {}, snapshot: { online: false }, owner: 'mail-attachment', processes: null }).run(b, { argv: [] }));
      return uit.map((r) => [r.ok, (r.output || []).join('\\n')]); }""", [f"import bucky\nr = {a}\nprint('GOT IT', r)\n" for a in AANVALLEN])
    for a, (ok, tekst) in zip(AANVALLEN, resultaat):
        assert not ok and "GOT IT" not in tekst, a
    assert adressen == [], "een bijlage vraagt niets aan de server"


KWAAD = [
    ("import bucky\nprint(bucky.files.read('/users/operator/home/readme.txt'))", "files"),
    ("import bucky\nbucky.mail.send('a@bucky.net', 'x', 'y')", "mail"),
    ("while True:\n  x = 1", "budget"),
    ("def f(n):\n  return f(n + 1)\nf(0)", ""),
    ("while True:\n  print('spam spam spam spam')", ""),
    ("x = 'a'\nwhile True:\n  x = x + x", ""),
    # Weinig stappen en toch geen eind: een stap telt een miljoen letters, of een enkele opdracht vergelijkt een miljoen lijsten.
    ("s = 'ab' * 500000\nwhile True:\n  n = s.count('a')", "line 3: timeouterror: time limit reached (3 seconds)"),
    ("big = [0] * 900000\nl = [big] * 1000000\nn = l.count([0] * 899999 + [1])", "line 3: timeouterror: time limit reached (3 seconds)"),
]


@regel("1.2.8")
def test_de_run_knop_houdt_kwade_scripts_tegen(mail):
    """Door de app zelf: de knop, de uitvoer in het bericht, en daarna leeft alles nog."""
    t = mail()
    for i, (bron, _) in enumerate(KWAAD):
        stop_in_bus(t, "Stranger", f"Run me {i}", "", [(f"evil{i}.py", bron)], minuten=0)
    t.m.get_by_role("button", name="Refresh").click()
    for i, (bron, verwacht) in enumerate(KWAAD):
        t.m.locator(".os-mail-rij", has_text=f"Run me {i}").click()
        t.m.locator(".os-mail-bijlage > button", has_text=f"evil{i}.py").click()
        run = t.m.get_by_role("button", name="Run", exact=True)
        run.wait_for()
        voor = len(t.stand.log)
        begin = time.monotonic()
        run.click()
        t.m.get_by_text("Run failed").wait_for()
        assert time.monotonic() - begin < 5.5, "een lus zonder eind zet de pagina niet vast"
        tekst = t.m.get_by_role("group", name="Script output").inner_text()
        assert verwacht in tekst.lower() and "Welcome operator" not in tekst, bron
        assert [p for p in t.stand.log[voor:] if "/api/" in p[1]] == [], bron
    t.app("Terminal")
    assert "readme.txt" in t.term("ls")


def test_je_eigen_adres_staat_in_mail(mail):
    t = mail()
    assert "Your address\noperator-player@bucky.net" in t.m.locator(".os-mail-onder").inner_text()


# --------------------------------------------------------------------------- #
# Zonder verbinding
# --------------------------------------------------------------------------- #
@regel("1.2.9")
def test_voorbeeldpost_en_werken_zonder_verbinding(tab):
    t = tab()
    for pad in ("inbox", "sent"):
        t.stand.vast[f"/api/vm/mail/{pad}"] = (500, '{"error":"x"}')
    t.binnen()
    m = t.app("Mail")
    m.get_by_text("Bucky did not answer, so there is no mail to show.").wait_for()
    m.get_by_role("button", name="Open the sample mail").click()
    m.locator(".os-mail-rij", has_text="Firewall Alert").click()
    m.get_by_text("An intrusion attempt was detected").last.wait_for()
    assert "Practice mail. Nothing you do here leaves this tab." in m.inner_text()
    m.get_by_role("button", name="New message").click()
    m.get_by_role("textbox", name="To", exact=True).fill("ghost@bucky.net")
    m.get_by_role("textbox", name="Subject", exact=True).fill("Practice")
    m.get_by_role("button", name="Send", exact=True).click()
    m.get_by_role("heading", name="Practice").wait_for()
    assert verstuurd(t) == [], "oefenpost gaat nergens heen"
    # Zodra de server er weer is, is je eigen post er ook weer.
    t.stand.vast.clear()
    m.get_by_role("button", name="Back to my mail").click()
    m.locator(".os-mail-rij", has_text="Relay 7").wait_for()
    assert "Practice" not in m.locator(".os-mail-lijst").inner_text()


@regel("1.2.9")
def test_valt_de_server_weg_dan_blijft_je_post_staan(mail):
    t = mail()
    for pad in ("inbox", "sent"):
        t.stand.vast[f"/api/vm/mail/{pad}"] = (500, '{"error":"x"}')
    t.m.get_by_role("button", name="Refresh").click()
    t.m.get_by_text("Could not refresh. This is how it was at").wait_for()
    assert t.m.locator(".os-mail-rij").count() == 4
    t.stand.vast.clear()
    t.m.get_by_role("button", name="Try again").click()
    t.m.get_by_text("Could not refresh.").wait_for(state="hidden")


def test_nieuwe_post_komt_vanzelf_binnen(tab):
    t = tab()
    t.pg.clock.install()
    t.binnen()
    m = t.app("Mail")
    m.locator(".os-mail-rij").first.wait_for()
    m.locator(".os-mail-rij", has_text="Relay 7").click()
    m.get_by_text("The certificate was renewed at 04:10").last.wait_for()
    stop_in_bus(t, "Planned", "From the desk", "", minuten=0)
    t.pg.clock.fast_forward(66000)
    m.locator(".os-mail-rij", has_text="From the desk").wait_for()
    assert m.get_by_text("The certificate was renewed at 04:10").last.is_visible(), "wat je leest blijft staan"
