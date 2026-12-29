"""Bewaren in vm.html (fase 1b, 23-12-2026): de keuze, het werk dat na herladen terug is, twee apparaten, grenzen, downloaden en wissen.

De regels van de server zelf staan in de backend (tests/test_vm_opslag_*.py daar), de rekenkant in vm/tests/opslag_sim.mjs.
Hier gaat het om wat een speler ziet en wat de browser verstuurt. `bewaard(t)` is wat er bij de nagebootste server staat.

DRAAIEN:  python -m pytest tests/test_vm_opslag.py
"""
from __future__ import annotations

import json
import pathlib
import sys
import time

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as data  # noqa: E402
from vm_hulp import browser, doelen_te_klein, geen_overloop, tab  # noqa: E402,F401

APPARAAT = "bucky.vm.device.v1"
BEWAAR, GAST = "Save my workstation", "Use as guest"


def wacht(t, klopt, s=6.0):
    """Tot het klopt; geeft terug wat `klopt` gaf."""
    einde = time.monotonic() + s
    while not (uit := klopt()):
        assert time.monotonic() < einde, "het gebeurde niet op tijd"
        t.pg.wait_for_timeout(40)
    return uit


def bewaard(t):
    """Wat er nu bij de server staat: pad -> inhoud (`None` voor een map, `False` voor een weggegooid beginbestand). `echo` zet er een enter achter."""
    rijen = t.stand.wereld.kluis(t.stand.gebruiker)["rijen"].values()
    return {r["path"]: {"text": r["content"].removesuffix("\n"), "dir": None, "gone": False}[r["kind"]] for r in rijen if not r["path"].startswith("trash/")}


def weggegooid(t):
    """Wat er bij de server in de prullenbak ligt: waar het stond -> inhoud (`None` voor een map, `False` voor een beginbestand)."""
    rijen = t.stand.wereld.kluis(t.stand.gebruiker)["rijen"].values()
    return {r["original_path"]: {"text": r["content"].removesuffix("\n"), "dir": None, "start": False}[r["kind"]] for r in rijen if r.get("original_path")}


def schrijf(t, pad, tekst):
    """Met `echo` in de terminal. Er wordt niet naar het antwoord gekeken: soms gaat meteen daarna het slot dicht."""
    if not t.win("terminal").count():
        t.app("Terminal")
    veld = t.win("terminal").locator(".os-term-rij input")
    veld.fill(f"echo '{tekst}' > {pad}")
    veld.press("Enter")


def leeg_de_bak(t):
    """Trash leegmaken in Files. Pas dan is er weer plaats: wat erin ligt telt mee."""
    win = t.app("Files")
    win.get_by_role("navigation", name="Places").get_by_role("button", name="Trash").click()
    win.get_by_role("button", name="Empty Trash").click()
    t.pg.get_by_role("alertdialog", name="Empty the Trash?").get_by_role("button", name="Empty Trash").click()


def draai(t, bron, kop="Output"):
    """Een script in BuckyCode typen en draaien, zoals een speler dat doet. Het script staat daarna in ~/maak.py. Geeft het venster."""
    if not t.win("terminal").count():
        t.app("Terminal")
    t.term("edit ~/maak.py")
    win = t.win("buckycode")
    win.get_by_label("Text").fill(bron)
    win.get_by_label("Text").press("Control+Enter")
    win.get_by_role("heading", name=kop).wait_for(timeout=20000)
    return win


def lees(t, pad):
    t.term("clear")
    return t.term(f"cat {pad}").split("\n", 1)[1].strip()


def voet(t):
    """De regel onderaan Files."""
    return (t.win("files") if t.win("files").count() else t.app("Files")).locator(".os-files-voet")


def verzoeken(t):
    """Wat er naar de opslag ging, zonder de vraag of bewaren aanstaat."""
    return [(m, p) for m, p in t.stand.log if p.startswith(("/api/vm/storage", "/api/vm/files", "/api/vm/settings"))
            and (m, p) not in (("GET", "/api/vm/storage"), ("GET", "/api/vm/settings/register"))]


# --------------------------------------------------------------------------- #
# De keuze
# --------------------------------------------------------------------------- #
def test_een_gast_bewaart_niets(tab):
    t = tab()
    pg = t.binnen()
    schrijf(t, "~/a.txt", "van een gast")
    t.settings("personalisation").get_by_role("radio", name="Light").check()
    t.settings("account").get_by_text("You are a guest, so your files are gone when you close this tab.").wait_for()
    assert "Only kept in this tab." in voet(t).inner_text()
    pg.wait_for_timeout(2500)
    assert verzoeken(t) == [] and bewaard(t) == {}
    t.binnen()
    t.app("Terminal")
    assert "No such file" in t.term("cat ~/a.txt")


def test_de_twee_keuzes_wegen_even_zwaar_en_enter_kiest_niets(tab):
    t = tab(rustig=True)
    pg = t.lock()
    a, b = (pg.get_by_role("button", name=n) for n in (BEWAAR, GAST))
    stijl = "e => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.border, s.font, e.offsetWidth, e.offsetHeight]; }"
    assert a.evaluate(stijl) == b.evaluate(stijl)
    assert pg.evaluate("() => document.activeElement.textContent") == "Welcome back"
    pg.keyboard.press("Enter")
    pg.wait_for_timeout(200)
    assert pg.locator("#os").get_attribute("data-stand") == "lock"
    tekst = pg.locator(".os-lock-kaart").inner_text()
    for wat in ("files and folders you make or change, and your settings", "No other player can see them", "Do not put real passwords", "Download or delete everything in Settings", "After 12 months without opening the VM it is deleted", "gone when you close this tab"):
        assert wat in tekst, wat
    assert pg.get_by_role("link", name="Privacy policy").evaluate("e => new URL(e.href).pathname") == "/privacy.html"
    assert verzoeken(t) == []


def test_zonder_vinkje_wordt_er_niets_bewaard(tab):
    t = tab()
    pg = t.lock()
    pg.get_by_role("button", name=BEWAAR).click()
    assert "Tick the box first" in pg.locator(".os-keuze [role=alert]").inner_text()
    assert pg.evaluate("() => document.activeElement.type") == "checkbox"
    assert pg.locator("#os").get_attribute("data-stand") == "lock" and verzoeken(t) == []
    pg.keyboard.press("Space")
    pg.get_by_role("button", name=BEWAAR).click()
    pg.wait_for_selector("#os[data-stand=desk]")
    assert ("PUT", "/api/vm/storage") in verzoeken(t)
    # De volgende keer is er niets meer te kiezen.
    pg = t.lock()
    assert pg.get_by_role("button", name=GAST).count() == 0
    assert "Your files are saved with your Bucky account." in pg.locator(".os-lock").inner_text()


def test_wie_al_zei_dat_hij_16_is_krijgt_geen_vinkje(tab):
    t = tab()
    t.stand.wereld.kluis(data.OPERATOR)["leeftijd"] = True
    t.lock()
    assert t.pg.get_by_role("checkbox").count() == 0
    t.bewaar()


def test_onder_16_kan_alles_behalve_bewaren(tab):
    t = tab()
    t.stand.wereld.kluis(data.OPERATOR)["leeftijd"] = False
    pg = t.lock()
    assert pg.get_by_role("button", name=BEWAAR).count() == 0 and pg.get_by_role("checkbox").count() == 0
    assert "Saving your workstation is for players aged 16 or older." in pg.locator(".os-lock").inner_text()
    pg.get_by_role("button", name="Enter workstation").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    schrijf(t, "~/a.txt", "x")
    settings = t.app("Settings")
    settings.get_by_text("for players aged 16 or older").wait_for()
    assert settings.get_by_role("button", name=BEWAAR).count() == 0
    pg.wait_for_timeout(500)
    assert verzoeken(t) == []


def test_een_gast_kan_er_later_alsnog_voor_kiezen(tab):
    t = tab()
    pg = t.binnen()
    schrijf(t, "~/a.txt", "eerst als gast")
    t.settings("personalisation").get_by_role("radio", name="Light").check()
    settings = t.settings("account")
    settings.get_by_label("I am 16 or older").check()
    settings.get_by_role("button", name=BEWAAR).click()
    settings.get_by_text("You are saving as a player aged 16 or older.").wait_for()
    t.settings("network").get_by_role("button", name="Download my VM data").wait_for()
    assert "Saving is on. What you made in this tab is saved too." in pg.locator(".os-toasts").inner_text()
    wacht(t, lambda: bewaard(t) == {"~/a.txt": "eerst als gast"} and t.stand.wereld.kluis(data.OPERATOR)["s"] == {"personalisation.mode": "light"})
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/a.txt") == "eerst als gast"
    assert pg.locator("html").get_attribute("data-thema") == "licht", "het thema hoort nu bij het account"


def test_enter_ingedrukt_houden_kiest_en_wist_maar_een_keer(tab):
    """De muis komt niet twee keer op een knop die bezig is, het toetsenbord wel."""
    t = tab()
    t.mag_even = {APPARAAT}
    pg = t.binnen()
    schrijf(t, "~/a.txt", "van de gast")
    settings = t.app("Settings")
    settings.get_by_label("I am 16 or older").check()
    t.stand.traag["/api/vm/storage"] = 0.5

    def houd_in(naam):
        t.stand.log.clear()
        settings.get_by_role("button", name=naam).focus()
        for _ in range(6):
            pg.keyboard.press("Enter")

    houd_in(BEWAAR)
    settings.get_by_text("You are saving as a player aged 16 or older.").wait_for()
    wacht(t, lambda: bewaard(t) == {"~/a.txt": "van de gast"})
    assert [m for m, _p in t.stand.log].count("PUT") == 1
    t.settings("network").get_by_role("button", name="Delete my VM data").click()
    houd_in("Delete it all")
    t.pg.get_by_text("Your VM data is deleted. You are a guest now.").wait_for()
    t.settings("account").get_by_role("button", name=BEWAAR).wait_for()
    assert [m for m, _p in t.stand.log].count("DELETE") == 1 and bewaard(t) == {}


# --------------------------------------------------------------------------- #
# Het werk is er weer
# --------------------------------------------------------------------------- #
def test_alles_staat_er_na_herladen_weer(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/notes.txt", "eerste regel")
    schrijf(t, "~/readme.txt", "een beginbestand, nu van mij")
    t.term("mkdir ~/work/plans", "touch ~/work/plans/empty.txt", "rm ~/mission.txt", "mv ~/notes.txt ~/work/notes.txt", "chmod +x ~/work/notes.txt", "touch /projects/exports/klaar.txt")
    wacht(t, lambda: "/projects/exports/klaar.txt" in bewaard(t))
    assert bewaard(t) == {"~/work": None, "~/work/plans": None, "~/work/plans/empty.txt": "", "~/work/notes.txt": "eerste regel", "~/readme.txt": "een beginbestand, nu van mij",
                           "~/mission.txt": False, "/projects/exports/klaar.txt": ""}
    assert weggegooid(t) == {"~/mission.txt": False}
    assert t.stand.wereld.kluis(data.OPERATOR)["rijen"]["~/work/notes.txt"]["executable"] is True
    wacht(t, lambda: "Saved." in voet(t).inner_text())
    aantal = len(verzoeken(t))
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/work/notes.txt") == "eerste regel" and lees(t, "~/readme.txt") == "een beginbestand, nu van mij"
    assert "No such file" in t.term("cat ~/mission.txt") and "empty.txt" in t.term("ls ~/work/plans")
    t.pg.wait_for_timeout(600)
    assert [v for v in verzoeken(t)[aantal:] if v[0] == "POST"] == [], "vlak na het laden valt er niets te bewaren"


def test_een_andere_naam_bij_discord_kost_geen_werk(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "van mij")
    wacht(t, lambda: bewaard(t))
    t.stand.gebruiker = {**data.OPERATOR, "username": "nieuwe.naam"}
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/a.txt") == "van mij"


def test_een_map_hernoemen_gaat_in_een_keer(tab):
    t = tab()
    t.bewaar()
    draai(t, 'for i in range(20):\n    bucky.files.write("/users/operator/home/oud/f" + str(i) + ".txt", str(i))')
    wacht(t, lambda: len(bewaard(t)) == 22)
    stapels = []
    echt = t.stand.wereld._opslag
    t.stand.wereld._opslag = lambda m, p, v, lichaam, w: (stapels.append(len(lichaam["changes"])) if m == "POST" else None, echt(m, p, v, lichaam, w))[1]
    t.term("mv ~/oud ~/nieuw")
    wacht(t, lambda: "~/nieuw/f19.txt" in bewaard(t))
    assert stapels == [42], "20 bestanden en een map, weg en weer terug, in een verzoek"
    assert len(bewaard(t)) == 22 and "~/oud" not in bewaard(t)


def test_een_tab_die_crasht_kost_geen_bewaard_werk(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "vlak voor de klap")
    wacht(t, lambda: bewaard(t))
    t.crash()
    t2 = tab(bij=t)
    t2.binnen()
    t2.app("Terminal")
    assert lees(t2, "~/a.txt") == "vlak voor de klap"


def test_een_script_gaat_pas_draaien_als_het_onderweg_is_naar_de_server(tab):
    """Loopt een tab vast op een script, dan staat dat script er al. Dit script draait door tot de klok het na 3 seconden stopt."""
    t = tab()
    t.bewaar()
    aankomst = []
    echt = t.stand.wereld._opslag
    t.stand.wereld._opslag = lambda m, *a: (aankomst.append(time.monotonic()) if m == "POST" else None, echt(m, *a))[1]
    t.app("Terminal")
    t.term("edit ~/vast.py")
    win = t.win("buckycode")
    bron = "s = 'ab' * 500000\nwhile True:\n  n = s.count('a')"
    win.get_by_label("Text").fill(bron)
    win.get_by_label("Text").press("Control+Enter")
    win.get_by_role("heading", name="Run failed").wait_for()
    einde = time.monotonic()
    assert bewaard(t)["~/vast.py"] == bron
    assert einde - aankomst[-1] > 2, "het bewaren kwam pas aan toen het script klaar was"


def test_dichtdoen_direct_na_het_bewaren(tab):
    """Het laatste verzoek gaat mee terwijl de tab al dicht is."""
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "een")
    wacht(t, lambda: bewaard(t))
    schrijf(t, "~/a.txt", "twee, meteen dicht")          # binnen de twee seconden na de vorige keer
    t.pg.goto("about:blank")
    wacht(t, lambda: bewaard(t)["~/a.txt"] == "twee, meteen dicht")


def test_tekst_die_nog_in_geen_bestand_staat_gaat_niet_zomaar_weg(tab):
    t = tab()
    pg = t.binnen()
    vragen = []
    pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    t.app("BuckyCode").get_by_label("Text").fill("nog nergens")
    pg.reload()
    assert vragen == ["beforeunload"]
    t.binnen()
    t.app("BuckyCode")
    pg.reload()
    assert vragen == ["beforeunload"], "zonder tekst valt er niets te vragen"


# --------------------------------------------------------------------------- #
# Nooit het werk van een ander
# --------------------------------------------------------------------------- #
def test_twee_spelers_na_elkaar_in_dezelfde_browser(tab):
    t = tab(ingelogd=False)
    t.stand.kies = True

    def als(naam):
        t.lock()
        t.pg.get_by_role("link", name="Sign in with Discord").click()
        t.pg.get_by_role("link", name=f"Sign in as {naam}").click()
        t.pg.wait_for_selector("#os[data-stand=lock]")
        t.stand.gebruiker = data.ACCOUNTS[naam]

    def uit():
        t.settings("account").get_by_role("button", name="Sign out").click()
        t.pg.get_by_role("link", name="Sign in with Discord").wait_for()

    als("operator")
    t.bewaar()
    schrijf(t, "~/geheim.txt", "van operator")
    uit()                                                # zonder te wachten: uitloggen bewaart eerst
    assert bewaard(t) == {"~/geheim.txt": "van operator"}
    als("nova")
    assert bewaard(t) == {}
    t.bewaar()
    t.app("Terminal")
    assert "geheim" not in t.term("ls -R ~", "ls ~") and "No such file" in t.term("cat ~/geheim.txt")
    schrijf(t, "~/geheim.txt", "van nova")
    uit()
    als("operator")
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/geheim.txt") == "van operator"


def test_logt_in_een_andere_tab_iemand_anders_in_dan_bewaart_deze_tab_niets_bij_die_ander(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "van operator")
    wacht(t, lambda: bewaard(t))
    nova = t.stand.wereld.kluis(data.NOVA)
    nova.update(sinds="2026-12-01T10:00:00Z", hier=True)
    t.stand.gebruiker = dict(data.NOVA)
    schrijf(t, "~/b.txt", "ook van operator")
    t.pg.wait_for_selector("#os[data-stand=lock]")
    assert "nova" in t.pg.locator(".os-lock").inner_text()
    assert nova["rijen"] == {}, "werk van operator staat bij nova"
    t.pg.get_by_role("button", name="Enter workstation").click()
    t.pg.wait_for_selector("#os[data-stand=desk]")
    t.app("Terminal")
    assert "No such file" in t.term("cat ~/a.txt")


@pytest.mark.parametrize("net_iets_gedaan", [False, True])
def test_na_een_verlopen_sessie_zegt_het_slot_wat_er_nog_is(tab, net_iets_gedaan):
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "x")
    wacht(t, lambda: bewaard(t))
    t.stand.altijd_ingelogd = False
    if net_iets_gedaan:
        schrijf(t, "~/b.txt", "deze kan niet meer weg")
    else:
        t.app("Mail")
    t.pg.wait_for_selector(".os-lock[data-slot=verlopen]")
    assert ("Your saved files are still there, but your last change is not." if net_iets_gedaan else "Your saved files are still there.") in t.pg.locator(".os-lock").inner_text()


# --------------------------------------------------------------------------- #
# Twee apparaten
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("knop, wint", [("Keep mine", "van de laptop"), ("Use the other", "van de telefoon")])
def test_op_twee_apparaten_hetzelfde_bestand(tab, knop, wint):
    laptop = tab()
    laptop.bewaar()
    schrijf(laptop, "~/plan.txt", "samen")
    wacht(laptop, lambda: bewaard(laptop))
    telefoon = tab(390, 844, bij=laptop)
    telefoon.binnen()
    schrijf(telefoon, "~/plan.txt", "van de telefoon")
    schrijf(telefoon, "~/ander.txt", "alleen hier")
    wacht(telefoon, lambda: "~/ander.txt" in bewaard(telefoon))
    # De laptop weet daar nog niets van, en schrijft in hetzelfde bestand.
    schrijf(laptop, "~/plan.txt", "van de laptop")
    balk = laptop.pg.locator(".os-botsing")
    balk.wait_for()
    laptop.settings("account").get_by_role("button", name="Sign out").click()
    laptop.pg.get_by_role("button", name="Sign out anyway").wait_for()         # zonder keuze gaat een van de twee versies verloren
    assert "Changed here and on another device: plan.txt." in balk.inner_text() and balk.get_attribute("role") == "alert"
    assert bewaard(laptop)["~/plan.txt"] == "van de telefoon", "zonder keuze verandert er niets bij de server"
    assert lees(laptop, "~/plan.txt") == "van de laptop", "en hier ook niet"
    assert lees(laptop, "~/ander.txt") == "alleen hier", "wat niet botst, is wel vast overgenomen"
    balk.get_by_role("button", name=knop).click()
    balk.wait_for(state="hidden")
    assert laptop.pg.evaluate("() => document.activeElement !== document.body")
    wacht(laptop, lambda: bewaard(laptop)["~/plan.txt"] == wint)
    assert lees(laptop, "~/plan.txt") == wint


@pytest.mark.parametrize("er_staat_een_vraag", [False, True])
def test_dichtdoen_met_een_botsing_houdt_allebei_de_versies(tab, er_staat_een_vraag):
    """De telefoon bewaarde net iets in hetzelfde bestand. Als de tab weg is kan niemand meer kiezen. Alleen een vraag die er al stond, houdt
    het sluiten tegen; wie dan toch gaat, houdt ze ook allebei."""
    laptop = tab()
    laptop.bewaar()
    schrijf(laptop, "~/plan.txt", "samen")
    wacht(laptop, lambda: bewaard(laptop))
    telefoon = tab(390, 844, bij=laptop)
    telefoon.binnen()
    schrijf(telefoon, "~/plan.txt", "van de telefoon")
    wacht(telefoon, lambda: bewaard(telefoon)["~/plan.txt"] == "van de telefoon")
    vragen = []
    laptop.pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    if er_staat_een_vraag:
        schrijf(laptop, "~/plan.txt", "van de laptop")
        laptop.pg.locator(".os-botsing").wait_for()
    else:
        schrijf(laptop, "~/los.txt", "eerst dit")
        wacht(laptop, lambda: "~/los.txt" in bewaard(laptop))
        schrijf(laptop, "~/plan.txt", "van de laptop")          # binnen de twee seconden daarna, dus dit ligt er nog als de tab dichtgaat
    laptop.pg.goto("about:blank")
    wacht(telefoon, lambda: "~/plan (2).txt" in bewaard(telefoon))
    assert vragen == (["beforeunload"] if er_staat_een_vraag else [])
    laptop.binnen()
    laptop.app("Terminal")
    assert (lees(laptop, "~/plan.txt"), lees(laptop, "'~/plan (2).txt'")) == ("van de telefoon", "van de laptop")
    assert laptop.pg.locator(".os-botsing").is_hidden() and "~/plan (3).txt" not in bewaard(laptop)


def test_het_andere_apparaat_loopt_bij_als_je_ernaar_terugkeert(tab):
    a = tab()
    a.bewaar()
    b = tab(bij=a)
    b.binnen()
    schrijf(a, "~/nieuw.txt", "van a")
    a.term("rm ~/mission.txt")
    wacht(a, lambda: "~/mission.txt" in bewaard(a))
    files = b.app("Files")
    assert "nieuw.txt" not in files.inner_text()
    b.pg.evaluate("() => { const echt = Date.now; Date.now = () => echt() + 61000; document.dispatchEvent(new Event('visibilitychange')); }")
    files.get_by_role("button", name="nieuw.txt", exact=True).wait_for()
    assert "mission.txt" not in files.inner_text()


def test_elders_gewist_is_hier_ook_gast(tab):
    t = tab()
    t.mag_even = {APPARAAT}
    t.bewaar()
    schrijf(t, "~/a.txt", "x")
    wacht(t, lambda: bewaard(t))
    t.stand.wereld.kluis(data.OPERATOR).update(sinds=None, hier=False, rijen={}, s={})
    schrijf(t, "~/b.txt", "y")
    t.pg.get_by_text("Your saved data was deleted on another device.").wait_for()
    assert "Only kept in this tab." in voet(t).inner_text()
    assert bewaard(t) == {}, "wat gewist is, komt niet vanzelf terug"


# --------------------------------------------------------------------------- #
# Geen antwoord
# --------------------------------------------------------------------------- #
def test_zonder_antwoord_staat_dat_er_en_blijft_hij_het_proberen(tab):
    t = tab()
    pg = t.bewaar()
    t.stand.vast["/api/vm/files"] = (503, "{}")
    schrijf(t, "~/a.txt", "nog niet weg")
    pg.get_by_text("Your last changes are not saved yet. We keep trying, so leave this tab open.").wait_for()
    assert "Not saved yet. We keep trying." in voet(t).inner_text()
    vragen = []
    pg.on("dialog", lambda d: (vragen.append(d.type), d.dismiss()))
    with pytest.raises(Exception):
        pg.reload(timeout=1500)
    assert vragen == ["beforeunload"], "weggaan kost hier werk, dus vraagt de browser het"
    del t.stand.vast["/api/vm/files"]
    pg.evaluate("() => window.dispatchEvent(new Event('online'))")
    wacht(t, lambda: bewaard(t) == {"~/a.txt": "nog niet weg"})
    pg.get_by_text("Everything is saved again.").wait_for()
    assert "Saved." in voet(t).inner_text()


def test_uitloggen_met_werk_dat_niet_weg_kan_vraagt_het_eerst(tab):
    t = tab()
    pg = t.bewaar()
    t.stand.vast["/api/vm/files"] = (503, "{}")
    schrijf(t, "~/a.txt", "x")
    t.settings("account").get_by_role("button", name="Sign out").click()
    toch = pg.get_by_role("button", name="Sign out anyway")
    toch.wait_for()
    assert ("POST", "/logout") not in t.stand.log and pg.locator("#os").get_attribute("data-stand") == "desk"
    toch.click()
    pg.get_by_role("link", name="Sign in with Discord").wait_for()


def test_uitloggen_met_losse_tekst_vraagt_het_ook(tab):
    t = tab()
    pg = t.bewaar()
    t.app("BuckyCode").get_by_label("Text").fill("nog nergens")
    t.settings("account").get_by_role("button", name="Sign out").click()
    pg.get_by_role("button", name="Sign out anyway").wait_for()
    assert ("POST", "/logout") not in t.stand.log
    t.app("BuckyCode").get_by_label("Text").fill("")
    t.settings("account").get_by_role("button", name="Sign out").click()
    pg.get_by_role("link", name="Sign in with Discord").wait_for()


def test_laadt_het_werk_niet_dan_gaat_het_slot_niet_open(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "er nog")
    wacht(t, lambda: bewaard(t))
    pg = t.lock()
    t.stand.vast["/api/vm/files"] = (500, "{}")
    pg.get_by_role("button", name="Enter workstation").click()
    pg.get_by_text("Your saved files did not load.").wait_for()
    assert pg.locator("#os").get_attribute("data-stand") == "lock"
    del t.stand.vast["/api/vm/files"]
    pg.get_by_role("button", name="Try again").click()
    pg.wait_for_selector("#os[data-stand=desk]")
    t.app("Terminal")
    assert lees(t, "~/a.txt") == "er nog"


def test_geen_antwoord_over_bewaren_laat_je_als_gast_binnen(tab):
    t = tab()
    t.stand.vast["/api/vm/storage"] = (503, "{}")
    pg = t.lock()
    assert "Bucky is not answering about your saved files." in pg.locator(".os-lock").inner_text()
    pg.get_by_role("button", name=GAST).click()
    pg.wait_for_selector("#os[data-stand=desk]")
    schrijf(t, "~/a.txt", "x")
    pg.wait_for_timeout(400)
    assert verzoeken(t) == []


# --------------------------------------------------------------------------- #
# Wat er niet bewaard kan worden
# --------------------------------------------------------------------------- #
def test_wat_niet_kan_staat_er_met_de_reden_en_de_rest_gaat_door(tab):
    t = tab()
    pg = t.bewaar()
    draai(t, 'p = "/users/operator/home/"\nbucky.files.write(p + "goed.txt", "ja")\nbucky.files.write(p + "caf\u00e9.txt", "x")\nbucky.files.write(p + "groot.txt", "x" * 24577)\nbucky.files.write("/eigen/map.txt", "x")')
    wacht(t, lambda: "~/goed.txt" in bewaard(t))
    assert set(bewaard(t)) == {"~/goed.txt", "~/maak.py"}
    assert "only kept in this tab." in pg.locator(".os-toasts").inner_text()
    regel = voet(t)
    wacht(t, lambda: "Saved, except 4 items." in regel.inner_text())
    files = t.win("files")
    files.get_by_role("button", name="groot.txt", exact=True).click()
    assert "A saved file can be 24 KB at most." in files.locator(".os-files-kijk dl").inner_text()
    files.get_by_role("button", name="goed.txt", exact=True).click()
    assert "Not saved" not in files.locator(".os-files-kijk dl").inner_text()


def test_buckycode_zegt_eerlijk_dat_een_bestand_alleen_in_deze_tab_staat(tab):
    """"Saved" naast de melding dat het niet bewaard wordt, zet een speler op het verkeerde been."""
    t = tab()
    t.bewaar()
    t.app("Terminal")
    t.term("edit ~/groot.txt")
    win = t.win("buckycode")
    veld, stand = win.get_by_label("Text"), win.locator(".os-code-stand")
    # Het lege bestand dat `edit` maakt, wordt wel bewaard. Wat niet past, laat bij de server de vorige versie staan.
    for tekst, zin, server in (("x" * 24577, "Only kept in this tab", ""), ("klein", "Saved", "klein"), ("y" * 24577, "Only kept in this tab", "klein")):
        veld.fill(tekst)
        assert stand.inner_text() == "Unsaved changes"
        veld.press("Control+s")
        wacht(t, lambda: stand.inner_text() == zin and bewaard(t).get("~/groot.txt") == server)


def test_vol_is_vol_en_de_prullenbak_legen_maakt_plaats(tab):
    t = tab()
    t.bewaar()
    draai(t, 'for i in range(101):\n    bucky.files.write("/projects/exports/f" + str(100 + i) + ".txt", "x")')
    regel = voet(t)
    wacht(t, lambda: "Saved, except 2 items." in regel.inner_text())
    assert len(bewaard(t)) == 100, "100 bestanden, het script meegeteld"
    t.app("Terminal")
    t.term("rm /projects/exports/f100.txt", "rm /projects/exports/f101.txt")
    wacht(t, lambda: weggegooid(t) == {"/projects/exports/f100.txt": "x", "/projects/exports/f101.txt": "x"})
    wacht(t, lambda: "Saved, except 2 items." in regel.inner_text())
    assert len(bewaard(t)) == 98, "in de prullenbak telt het nog mee"
    leeg_de_bak(t)
    wacht(t, lambda: "Saved." in regel.inner_text())
    assert len(bewaard(t)) == 100 and "/projects/exports/f200.txt" in bewaard(t) and weggegooid(t) == {}


def test_een_script_dat_de_schijf_volschrijft_legt_de_tab_niet_stil(tab):
    """Zonder grens stond de pagina minuten stil: Files tekende dan negentigduizend regels. Wat past wordt bewaard, en opruimen kan."""
    t = tab()
    pg = t.bewaar()
    t.app("Files").get_by_role("button", name="Documents").first.click()
    begin = time.monotonic()
    code = draai(t, 'for i in range(90000):\n    files.write("~/Documents/n" + str(i), "x")', "Run failed")
    assert "the disk is full" in code.get_by_role("log").inner_text()
    t.app("Terminal")
    assert "touch: the disk is full" in t.term("touch ~/extra.txt")
    assert time.monotonic() - begin < 15
    pg.locator(".os-werk").click(button="right", position={"x": 700, "y": 4})
    pg.get_by_role("menuitem", name="New folder").click()
    pg.get_by_text("New folder was not made: the disk is full.").wait_for()
    wacht(t, lambda: sum(v is not None for v in bewaard(t).values()) == 100)
    wacht(t, lambda: "Saved, except" in voet(t).inner_text())
    assert "Your storage is full (100 files)." in t.win("files").inner_text() or pg.get_by_text("only kept in this tab").count()
    # De map past niet in haar geheel in de prullenbak van de server. Tot hij hier leeg is, blijft daar staan wat er stond.
    t.term("rm -r ~/Documents", "touch ~/extra.txt")
    wacht(t, lambda: "Saved, except" in voet(t).inner_text())
    assert sum(v is not None for v in bewaard(t).values()) == 100 and weggegooid(t) == {}
    leeg_de_bak(t)
    wacht(t, lambda: "~/extra.txt" in bewaard(t) and "Saved." in voet(t).inner_text())
    assert not any(p.startswith("~/Documents/n") for p in bewaard(t))


def test_een_script_met_heel_grote_bestanden_zet_het_tabblad_niet_stil(tab):
    """Wat op zijn lengte al niet bewaard kan worden, hoeft niet eerst naar bytes. Dat kostte bij elke wijziging opnieuw seconden (review 1b, M1)."""
    t = tab()
    pg = t.bewaar()
    pg.set_default_timeout(90000)
    pg.evaluate("""() => { window.__stil = []; new PerformanceObserver((l) => window.__stil.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ type: "longtask" }); }""")
    draai(t, 's = "\u00e9" * 1000000\nfor i in range(850):\n    files.write("/projects/f" + str(i), s)')
    wacht(t, lambda: "~/maak.py" in bewaard(t), 60)
    schrijf(t, "~/klein.txt", "past wel")
    wacht(t, lambda: bewaard(t).get("~/klein.txt") == "past wel", 60)
    stil = pg.evaluate("() => new Promise((klaar) => setTimeout(() => klaar(window.__stil), 300))")
    assert max(stil, default=0) < 1000, f"de pagina stond stil (ms): {sorted(stil)[-5:]}"
    assert "Saved, except 850 items." in voet(t).inner_text()


def test_een_echt_geheim_gaat_niet_mee_en_de_vorige_versie_blijft(tab):
    t = tab()
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "gewoon")
    wacht(t, lambda: bewaard(t))
    schrijf(t, "~/a.txt", "-----BEGIN PRIVATE KEY-----")
    pg.get_by_text("a.txt is only kept in this tab. This looks like a real secret. Remove it before saving.").wait_for()
    schrijf(t, "~/b.txt", "gaat gewoon door")
    wacht(t, lambda: "~/b.txt" in bewaard(t))
    assert bewaard(t)["~/a.txt"] == "gewoon"
    schrijf(t, "~/a.txt", "weer zonder")
    wacht(t, lambda: bewaard(t)["~/a.txt"] == "weer zonder")


def test_niet_meer_16_dan_blijft_wat_er_staat_en_komt_er_niets_bij(tab):
    t = tab()
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "van eerder")
    wacht(t, lambda: bewaard(t))
    t.stand.wereld.kluis(data.OPERATOR)["leeftijd"] = False
    schrijf(t, "~/b.txt", "x")
    pg.get_by_text("What you change from now on is gone when you close this tab.").wait_for()
    assert bewaard(t) == {"~/a.txt": "van eerder"}
    pg = t.lock()
    assert "What you saved before stays for 30 days." in pg.locator(".os-lock").inner_text()
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/a.txt") == "van eerder"
    settings = t.settings("network")
    assert settings.get_by_role("button", name="Download my VM data").is_visible() and settings.get_by_role("button", name="Delete my VM data").is_visible()


# --------------------------------------------------------------------------- #
# Instellingen, downloaden en wissen
# --------------------------------------------------------------------------- #
def test_het_thema_hoort_bij_het_account_en_minder_beweging_bij_dit_apparaat(tab):
    t = tab(thema="light", rustig=False)
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    thema = lambda: pg.locator("html").get_attribute("data-thema")
    kluis = t.stand.wereld.kluis(data.OPERATOR)
    wacht(t, lambda: kluis["s"] == {"personalisation.mode": "system"})
    assert thema() == "licht", "kiezen om te bewaren verandert niet wat je ziet"
    t.settings("personalisation").get_by_role("radio", name="Dark").check()
    t.settings("display").get_by_role("switch", name="Reduce effects").click()
    wacht(t, lambda: kluis["s"] == {})                   # donker is de standaard, dus die staat er niet apart
    assert json.loads(pg.evaluate(f"() => localStorage.getItem('{APPARAAT}')")) == {"v": 1, "s": {"display.reduce_effects": True}}
    t.lock()
    assert thema() == "licht", "het slot hoort bij de site"
    t.binnen()
    assert thema() == "donker" and pg.locator("#os").get_attribute("data-effecten") == "uit"
    # Een ander apparaat: wel het thema, niet de beweging.
    ander = tab(thema="light", rustig=False, bij=t)
    ander.binnen()
    assert ander.pg.locator("html").get_attribute("data-thema") == "donker" and ander.pg.locator("#os").get_attribute("data-effecten") == "aan"


def test_rommel_in_de_browseropslag_breekt_niets(tab):
    t = tab()
    t.mag_opslaan = {APPARAAT}
    t.ctx.add_init_script(f"if (location.pathname === '/vm.html') Object.getPrototypeOf(localStorage).setItem.call(localStorage, '{APPARAAT}', '[1,2')")
    pg = t.bewaar()
    t.binnen()
    assert pg.locator("#os").get_attribute("data-effecten") == "aan"


def test_downloaden_geeft_alles(tab):
    t = tab(rustig=False)
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "mee")
    t.settings("display").get_by_role("switch", name="Reduce effects").click()
    settings = t.settings("network")
    with pg.expect_download() as d:                      # het laatste werk gaat eerst nog weg
        settings.get_by_role("button", name="Download my VM data").click()
    assert d.value.suggested_filename == "bucky-vm-data.json"
    alles = json.loads(pathlib.Path(d.value.path()).read_text(encoding="utf-8"))
    assert [(f["path"], f["content"]) for f in alles["files"]] == [("~/a.txt", "mee\n")]
    assert alles["this_device"] == {"display.reduce_effects": True} and alles["saving"]["since"]


def test_wissen_vraagt_het_eerst_en_daarna_is_alles_weg(tab):
    t = tab(rustig=False)
    t.mag_opslaan = {APPARAAT}
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "weg ermee")
    wacht(t, lambda: bewaard(t))
    t.settings("display").get_by_role("switch", name="Reduce effects").click()
    settings = t.settings("network")
    settings.get_by_role("button", name="Delete my VM data").click()
    assert "There is no way back." in pg.evaluate("() => document.activeElement.textContent")
    settings.get_by_role("button", name="Keep it").click()
    assert pg.evaluate("() => document.activeElement.textContent") == "Delete my VM data" and bewaard(t)
    pg.keyboard.press("Enter")
    settings.get_by_role("button", name="Delete it all").click()
    pg.get_by_text("Your VM data is deleted. You are a guest now.").wait_for()
    kluis = t.stand.wereld.kluis(data.OPERATOR)
    assert (kluis["sinds"], kluis["rijen"], kluis["s"]) == (None, {}, {})
    assert pg.evaluate("() => localStorage.length") == 0
    # In deze tab staat het nog, en er gaat niets meer naar de server.
    t.app("Terminal")
    assert lees(t, "~/a.txt") == "weg ermee"
    schrijf(t, "~/b.txt", "x")
    pg.wait_for_timeout(600)
    assert verzoeken(t)[-1] == ("DELETE", "/api/vm/storage")
    t.settings("account").get_by_role("button", name=BEWAAR).wait_for()
    pg = t.lock()
    assert pg.get_by_role("button", name=BEWAAR).count() == 1


# --------------------------------------------------------------------------- #
# Hoe het eruitziet
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("breedte, hoogte", [(1440, 900), (1366, 650), (820, 1180), (390, 844), (320, 568), (844, 390)])
def test_de_keuze_past_op_elk_scherm(tab, breedte, hoogte):
    t = tab(breedte, hoogte)
    pg = t.lock()
    klok, kaart = pg.locator(".os-lock-klok").bounding_box(), pg.locator(".os-lock-kaart").bounding_box()
    assert klok["y"] >= 0 and kaart["y"] >= klok["y"] + klok["height"], "de kaart ligt over de klok"
    assert kaart["x"] >= 0 and kaart["x"] + kaart["width"] <= breedte
    assert doelen_te_klein(pg, 44) == []
    geen_overloop(pg)
    # Alles is te bereiken, ook als het scherm te laag is voor de hele kaart.
    uit = pg.get_by_role("button", name="Sign out")
    uit.scroll_into_view_if_needed()
    assert uit.bounding_box()["y"] + uit.bounding_box()["height"] <= hoogte


@pytest.mark.parametrize("breedte, hoogte", [(1440, 900), (820, 1180), (390, 844)])
def test_de_vraag_bij_een_botsing_ligt_niet_over_het_werk(tab, breedte, hoogte):
    t = tab(breedte, hoogte)
    t.bewaar()
    schrijf(t, "~/plan.txt", "samen")
    wacht(t, lambda: bewaard(t))
    kluis = t.stand.wereld.kluis(data.OPERATOR)
    kluis["rijen"]["~/plan.txt"] = {**kluis["rijen"]["~/plan.txt"], "content": "van daar", "rev": 1500}
    schrijf(t, "~/plan.txt", "van hier")
    balk = t.pg.locator(".os-botsing")
    balk.wait_for()
    b, werk = balk.bounding_box(), t.pg.locator(".os-werk").bounding_box()
    assert b["y"] + b["height"] <= werk["y"] + 1 or b["y"] >= werk["y"] + werk["height"] - 1
    win = t.win("terminal").bounding_box()
    assert win["y"] >= werk["y"] - 1 and win["y"] + win["height"] <= werk["y"] + werk["height"] + 1
    geen_overloop(t.pg)
    assert [d for d in doelen_te_klein(t.pg, 36) if d[0] in ("Keep mine", "Use the other")] == []
    tekst, icoon = balk.locator("p").bounding_box(), balk.locator(".os-ic").bounding_box()
    assert icoon["x"] + icoon["width"] <= tekst["x"] and tekst["y"] <= icoon["y"] + icoon["height"] / 2 <= tekst["y"] + tekst["height"], "het driehoekje staat los van de tekst"


@pytest.mark.parametrize("app", ["Files", "Mail"])
@pytest.mark.parametrize("breedte, hoogte", [(320, 640), (390, 844), (844, 390)])
def test_op_een_telefoon_ligt_een_melding_niet_over_de_keuze(tab, breedte, hoogte, app):
    """Herreview V-2, N1: de vraag staat daar onderaan, en een melding van Files lag er precies overheen."""
    t = tab(breedte, hoogte, touch=True)
    t.bewaar()
    schrijf(t, "~/plan.txt", "samen")
    schrijf(t, "~/weg.txt", "mag weg")
    wacht(t, lambda: set(bewaard(t)) == {"~/plan.txt", "~/weg.txt"})
    kluis = t.stand.wereld.kluis(data.OPERATOR)
    kluis["rijen"]["~/plan.txt"] = {**kluis["rijen"]["~/plan.txt"], "content": "van daar", "rev": 1500}
    schrijf(t, "~/plan.txt", "van hier")
    balk = t.pg.locator(".os-botsing")
    balk.wait_for()
    w = t.app(app)
    if app == "Files":
        w.get_by_role("button", name="weg.txt", exact=True).click(button="right")
        t.pg.get_by_role("menuitem", name="Move to Trash").click()
    else:
        w.locator(".os-mail-rij", has_text="A little counter").click()
        w.get_by_role("button", name="Delete", exact=True).click()
    melding = t.pg.locator(".os-toast").last
    melding.wait_for()
    t.rust()
    m = melding.bounding_box()
    for naam in ("Keep mine", "Use the other"):
        k = balk.get_by_role("button", name=naam).bounding_box()
        assert m["y"] + m["height"] <= k["y"] or k["y"] + k["height"] <= m["y"], (naam, k, m)
    balk.get_by_role("button", name="Keep mine").click()          # Playwright klikt alleen als er niets overheen ligt
    balk.wait_for(state="hidden")


@pytest.mark.parametrize("breedte, hoogte", [(1440, 900), (390, 844), (320, 568)])
def test_een_melding_met_een_lange_knop_houdt_plaats_voor_zijn_tekst(tab, breedte, hoogte):
    t = tab(breedte, hoogte)
    t.bewaar()
    t.app("BuckyCode").get_by_label("Text").fill("print('nog niet bewaard')")
    if breedte < 768:
        t.pg.get_by_role("button", name="Home").first.click()
        t.settings("account").get_by_role("button", name="Sign out").click()
    else:
        t.pg.locator(".os-bar").get_by_role("button", name="Start").click()
        t.pg.locator(".os-start").get_by_role("button", name="Sign out").click()
    toast = t.pg.locator(".os-toast")
    toast.get_by_role("button", name="Sign out anyway").wait_for()
    vak, tekst, kruis = toast.bounding_box(), toast.locator("p").bounding_box(), toast.get_by_role("button", name="Dismiss").bounding_box()
    assert tekst["width"] >= 0.55 * (vak["width"] - 26), "de tekst zit in een smal kolommetje"
    assert kruis["x"] + kruis["width"] <= vak["x"] + vak["width"] and vak["x"] + vak["width"] <= breedte
    geen_overloop(t.pg)


# --------------------------------------------------------------------------- #
# Antwoorden die door elkaar lopen
# --------------------------------------------------------------------------- #
TERUG = "() => { const echt = Date.now; Date.now = () => echt() + 61000; document.dispatchEvent(new Event('visibilitychange')); Date.now = echt; }"


def _om(t, soort, doe):
    """Laat `doe` beslissen wat er met een verzoek van deze soort gebeurt; `echt()` is het gewone antwoord."""
    echt = t.stand.wereld._opslag
    t.stand.wereld._opslag = lambda m, p, *a: doe(lambda: echt(m, p, *a)) if (m, p) == soort else echt(m, p, *a)
    return lambda: setattr(t.stand.wereld, "_opslag", echt)


def test_een_oude_lijst_zet_nieuw_werk_niet_terug(tab):
    """Terug naar de tab haalt op wat er staat. Bewaart de speler intussen iets, dan is die lijst al oud als hij binnenkomt."""
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "oud")
    wacht(t, lambda: bewaard(t) == {"~/a.txt": "oud"})
    t.pg.wait_for_timeout(2100)                          # zodat de volgende wijziging meteen weg mag

    def traag(echt):
        uit = echt()
        time.sleep(1.5)
        return uit
    _om(t, ("GET", "files"), traag)
    t.pg.evaluate(TERUG)
    schrijf(t, "~/a.txt", "nieuw")
    wacht(t, lambda: bewaard(t) == {"~/a.txt": "nieuw"})
    t.pg.wait_for_timeout(1700)
    assert lees(t, "~/a.txt") == "nieuw" and bewaard(t) == {"~/a.txt": "nieuw"}


def test_een_antwoord_dat_onderweg_kwijtraakt_is_geen_botsing(tab):
    """De server bewaarde het, maar de browser hoorde dat niet. Wat er dan staat, kwam van hemzelf."""
    t = tab()
    pg = t.bewaar()
    herstel = _om(t, ("POST", "files"), lambda echt: (echt(), (503, {}))[1])
    schrijf(t, "~/a.txt", "een")
    pg.get_by_text("Your last changes are not saved yet.").wait_for()
    schrijf(t, "~/a.txt", "twee")
    herstel()
    pg.evaluate("() => window.dispatchEvent(new Event('online'))")
    wacht(t, lambda: bewaard(t) == {"~/a.txt": "twee"} and "Saved." in voet(t).inner_text())
    assert pg.locator(".os-botsing").is_hidden() and lees(t, "~/a.txt") == "twee"


@pytest.mark.parametrize("wacht_op_de_server", [(2, 2), (3, 0)])
def test_dichtdoen_terwijl_het_vorige_nog_onderweg_is(tab, wacht_op_de_server):
    """Wat al onderweg is komt aan, en wat daarna veranderde gaat bij het sluiten in een eigen verzoek mee. Er gaat dus niets weg, en dan vraagt
    de browser niets. Komt het eerste verzoek als laatste aan, dan zet het niets terug."""
    t = tab()
    pg = t.bewaar()
    vragen, traag = [], list(wacht_op_de_server)
    pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    _om(t, ("POST", "files"), lambda echt: (time.sleep(traag.pop(0) if traag else 0), echt())[1])
    schrijf(t, "~/a.txt", "onderweg")
    wacht(t, lambda: ("POST", "/api/vm/files") in t.stand.log)
    schrijf(t, "~/a.txt", "de laatste")
    schrijf(t, "~/b.txt", "ook nog")
    pg.goto("about:blank")
    assert vragen == []
    alles = {"~/a.txt": "de laatste", "~/b.txt": "ook nog"}
    wacht(t, lambda: bewaard(t) == alles, 8)
    pg.wait_for_timeout(3200)
    assert bewaard(t) == alles


ZICHT = """(aan) => {
    for (const [wat, is] of [["visibilityState", aan ? "visible" : "hidden"], ["hidden", !aan]]) Object.defineProperty(document, wat, { configurable: true, get: () => is });
    document.dispatchEvent(new Event("visibilitychange"));
}"""


def test_een_open_vraag_is_opgelost_als_je_naar_een_andere_tab_gaat(tab):
    """Een telefoon gooit een tab die uit beeld is soms weg, zonder iets te zeggen. Een vraag die nog openstond kost dan niets: allebei de versies
    blijven. De melding daarover wacht tot je terug bent."""
    t = tab()
    t.pg.clock.install()
    pg = t.bewaar()
    schrijf(t, "~/plan.txt", "samen")
    wacht(t, lambda: bewaard(t))
    kluis = t.stand.wereld.kluis(data.OPERATOR)
    kluis["rijen"]["~/plan.txt"] = {**kluis["rijen"]["~/plan.txt"], "content": "van daar", "rev": 1500}
    schrijf(t, "~/plan.txt", "van hier")
    pg.locator(".os-botsing").wait_for()
    pg.evaluate(ZICHT, False)
    wacht(t, lambda: bewaard(t) == {"~/plan.txt": "van daar", "~/plan (2).txt": "van hier"})
    pg.locator(".os-botsing").wait_for(state="hidden")
    melding = pg.locator(".os-toast", has_text="plan.txt changed on another device too. Your version is plan (2).txt.")
    for _ in range(3):
        pg.clock.fast_forward(8000)
        assert melding.is_visible()
    pg.evaluate(ZICHT, True)
    pg.clock.fast_forward(3000)                                 # een melding blijft standaard 5 seconden (register)
    assert melding.is_visible(), "de tijd gaat pas in als je terug bent"
    pg.clock.fast_forward(3000)
    melding.wait_for(state="detached")
    assert (lees(t, "~/plan.txt"), lees(t, "'~/plan (2).txt'")) == ("van daar", "van hier")
