"""De prullenbak en verhuizen, met opslag aan: niets kwijt na herladen, op twee apparaten, bij een volle opslag of een tab die dichtgaat (V-2).

De rekenkant staat in vm/tests/opslag_sim.mjs en opslag_net_sim.mjs (willekeurige reeksen op twee apparaten), de regels van de server in de
backend. Hier gaat het om wat iemand ziet, en wat er daarna bij de nagebootste server staat.

DRAAIEN:  python -m pytest tests/test_vm_prullenbak_opslag.py
"""
from __future__ import annotations

import json
import pathlib
import re
import sys
import time

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as data  # noqa: E402
from test_vm_files import TERUG, menu, namen, plek  # noqa: E402
from test_vm_opslag import APPARAAT, _om, bewaard, draai, leeg_de_bak, lees, schrijf, voet, wacht, weggegooid  # noqa: E402
from test_vm_prullenbak import bak, knop, rij, toast  # noqa: E402
from vm_hulp import browser, tab  # noqa: E402,F401


def in_de_bak(t):
    """Hoeveel losse dingen er bij de server in de prullenbak liggen, met inhoud: gesorteerd, en dubbele tellen dubbel."""
    rijen = t.stand.wereld.kluis(t.stand.gebruiker)["rijen"].values()
    return sorted((r["original_path"], r["content"].removesuffix("\n")) for r in rijen if r.get("original_path"))


def test_de_prullenbak_is_er_na_herladen_nog(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/a.txt", "van mij")
    t.term("mkdir ~/w/diep", "echo binnen > ~/w/diep/b.txt", "chmod +x ~/w/diep/b.txt", "rm -r ~/w", "rm ~/a.txt ~/mission.txt")
    wacht(t, lambda: weggegooid(t) == {"~/a.txt": "van mij", "~/w": None, "~/mission.txt": False})
    assert bewaard(t) == {"~/mission.txt": False}
    t.binnen()
    assert sorted(bak(t)) == [["a.txt", "Home"], ["mission.txt", "Home"], ["w", "Home"]]
    win = t.win("files")
    assert re.fullmatch(r"\d\d:\d\d", win.locator("tbody td").first.inner_text().strip()), "van vandaag staat er de tijd, van eerder de dag"
    # Er ligt een map in: terugzetten zet alles terug, ook wat eraan ingesteld was. Een beginbestand telt daarna weer als onaangeraakt.
    for naam in ("w", "mission.txt"):
        rij(win, naam).click()
        knop(win, "Restore").click()
    t.app("Terminal")
    assert lees(t, "~/w/diep/b.txt") == "binnen" and "Objective" in lees(t, "~/mission.txt")
    wacht(t, lambda: bewaard(t) == {"~/w": None, "~/w/diep": None, "~/w/diep/b.txt": "binnen"} and weggegooid(t) == {"~/a.txt": "van mij"})
    assert t.stand.wereld.kluis(data.OPERATOR)["rijen"]["~/w/diep/b.txt"]["executable"] is True
    # Voorgoed is ook bij de server voorgoed.
    leeg_de_bak(t)
    wacht(t, lambda: weggegooid(t) == {} and "Saved." in voet(t).inner_text())
    t.binnen()
    assert bak(t) == []


def test_na_dertig_dagen_is_het_weg(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/oud.txt", "oud")
    t.term("rm ~/oud.txt")
    wacht(t, lambda: weggegooid(t))
    t.stand.wereld.klok = lambda: time.time() + 20 * 86400
    schrijf(t, "~/jong.txt", "jong")
    t.term("rm ~/jong.txt")
    wacht(t, lambda: len(weggegooid(t)) == 2)
    t.stand.wereld.klok = lambda: time.time() + 31 * 86400
    t.binnen()
    assert bak(t) == [["jong.txt", "Home"]]
    assert t.win("files").get_by_text("30 days").count() >= 1, "het staat erbij"


def test_twee_apparaten_delen_een_prullenbak(tab):
    a = tab()
    a.bewaar()
    schrijf(a, "~/a.txt", "samen")
    wacht(a, lambda: bewaard(a))
    b = tab(390, 844, touch=True, bij=a)
    b.binnen()
    a.term("rm ~/a.txt")
    wacht(a, lambda: weggegooid(a) == {"~/a.txt": "samen"})
    b.app("Files")
    b.pg.evaluate(TERUG, 1)
    wacht(b, lambda: "a.txt" not in namen(b.win("files")))
    assert bak(b) == [["a.txt", ""]] or bak(b)[0][0] == "a.txt"
    win = b.win("files")
    rij(win, "a.txt").tap(position={"x": 60, "y": 20})
    win.locator(".os-files.is-kijk").get_by_role("button", name="Restore").tap()
    toast(b.pg, "a.txt is back in Home.")
    wacht(b, lambda: bewaard(b) == {"~/a.txt": "samen"} and weggegooid(b) == {})
    assert len(bak(a)) == 1
    a.pg.evaluate(TERUG, 1)
    wacht(a, lambda: bak(a) == [])
    plek(a.win("files"), "Home")
    assert "a.txt" in namen(a.win("files"))


# --------------------------------------------------------------------------- #
# Tegelijk, uit twee tabbladen
# --------------------------------------------------------------------------- #
def twee(tab):
    a = tab()
    a.bewaar()
    schrijf(a, "~/a.txt", "samen")
    a.term("mkdir ~/w", "echo een > ~/w/een.txt")
    wacht(a, lambda: set(bewaard(a)) == {"~/a.txt", "~/w", "~/w/een.txt"})
    b = tab(bij=a)
    b.binnen()
    b.app("Terminal")
    return a, b


@pytest.mark.parametrize("keuze", ["Keep mine", "Use the other"])
@pytest.mark.parametrize("wie_gooit_weg", ["de eerste", "de tweede"])
def test_de_een_gooit_weg_terwijl_de_ander_schrijft(tab, keuze, wie_gooit_weg):
    """Alle teksten die er ooit stonden, zijn er na elke keuze nog: op hun plek of in de prullenbak."""
    a, b = twee(tab)
    if wie_gooit_weg == "de eerste":
        a.term("rm ~/a.txt")
        wacht(a, lambda: weggegooid(a))
        schrijf(b, "~/a.txt", "nieuw")
    else:
        schrijf(a, "~/a.txt", "nieuw")
        wacht(a, lambda: bewaard(a)["~/a.txt"] == "nieuw")
        b.term("rm ~/a.txt")
    balk = b.pg.locator(".os-botsing")
    balk.wait_for()
    assert "The version you do not pick goes to the Trash." in balk.inner_text()
    balk.get_by_role("button", name=keuze).click()
    balk.wait_for(state="hidden")
    wacht(b, lambda: "Saved." in voet(b).inner_text())
    blijft = (keuze == "Keep mine") == (wie_gooit_weg == "de eerste")
    assert bewaard(b).get("~/a.txt") == ("nieuw" if blijft else None)
    assert in_de_bak(b) == ([("~/a.txt", "samen")] if blijft else [("~/a.txt", "nieuw"), ("~/a.txt", "samen")])
    # En na herladen, in allebei.
    for t in (a, b):
        t.binnen()
        assert len(bak(t)) == len(in_de_bak(b))


def test_allebei_hetzelfde_weggooien_geeft_geen_vraag(tab):
    a, b = twee(tab)
    a.term("rm ~/a.txt", "rm -r ~/w")
    wacht(a, lambda: len(in_de_bak(a)) == 2)
    b.term("rm ~/a.txt", "rm -r ~/w")
    wacht(b, lambda: len(in_de_bak(b)) == 4 and "Saved." in voet(b).inner_text())
    assert not b.pg.locator(".os-botsing").is_visible() and bewaard(b) == {}
    b.pg.evaluate(TERUG, 1)
    wacht(b, lambda: len(bak(b)) == 4)


def test_een_map_verhuist_terwijl_de_ander_er_iets_in_zet(tab):
    a, b = twee(tab)
    a.term("mv ~/w ~/werk")
    wacht(a, lambda: "~/werk/een.txt" in bewaard(a) and "~/w" not in bewaard(a))
    b.term("echo twee > ~/w/twee.txt", "mv ~/w/een.txt ~/een.txt")
    wacht(b, lambda: "~/w/twee.txt" in bewaard(b))
    balk = b.pg.locator(".os-botsing")
    b.pg.wait_for_timeout(300)
    if balk.is_visible():
        balk.get_by_role("button", name="Keep mine").click()
    wacht(b, lambda: "Saved." in voet(b).inner_text())
    alles = bewaard(b)
    assert alles["~/werk/een.txt"] == "een" and alles["~/w/twee.txt"] == "twee" and alles["~/een.txt"] == "een"


def test_weg_op_het_ene_en_leeggemaakt_op_het_andere_apparaat(tab):
    """Wie de prullenbak leegt, leegt wat hij ziet. Wat er intussen bij kwam, blijft."""
    a, b = twee(tab)
    a.term("rm ~/a.txt")
    wacht(a, lambda: weggegooid(a))
    b.pg.evaluate(TERUG, 1)
    wacht(b, lambda: len(bak(b)) == 1)
    a.term("rm ~/mission.txt")
    wacht(a, lambda: len(in_de_bak(a)) == 2)
    leeg_de_bak(b)
    wacht(b, lambda: in_de_bak(b) == [("~/mission.txt", "")])
    # Wat de ander wiste, is hier na het bijlopen ook weg: Undo zegt dat eerlijk en maakt niets half.
    a.pg.evaluate(TERUG, 1)
    wacht(a, lambda: [n for n, _ in bak(a)] == ["mission.txt"])
    a.pg.keyboard.press("Control+z")
    toast(a.pg, "mission.txt is back in Home.")
    plek(a.win("files"), "Home")
    a.win("files").get_by_role("button", name="readme.txt", exact=True).focus()
    a.pg.keyboard.press("Control+z")
    a.pg.locator(".os-toast", has_text="that is no longer in the Trash").wait_for(timeout=3000)
    assert "a.txt" not in namen(a.win("files"))


# --------------------------------------------------------------------------- #
# Net misgaan
# --------------------------------------------------------------------------- #
def test_dichtdoen_vlak_na_het_weggooien(tab):
    t = tab()
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "een")
    t.term("mkdir ~/w", "echo in > ~/w/b.txt")
    wacht(t, lambda: "~/w/b.txt" in bewaard(t))
    t.term("rm -r ~/w ~/a.txt")
    pg.goto("about:blank")
    wacht(t, lambda: in_de_bak(t) == [("~/a.txt", "een"), ("~/w", "")])
    assert bewaard(t) == {}
    t.binnen()
    assert sorted(n for n, _ in bak(t)) == ["a.txt", "w"]


def test_een_antwoord_dat_kwijtraakt_bij_het_weggooien(tab):
    """De server bewaarde het, maar de browser hoorde dat niet: geen vraag, niets dubbel en niets weg."""
    t = tab()
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "een")
    wacht(t, lambda: bewaard(t))
    herstel = _om(t, ("POST", "files"), lambda echt: (echt(), (503, {}))[1])
    t.term("rm ~/a.txt")
    pg.get_by_text("Your last changes are not saved yet.").wait_for()
    t.term("mkdir ~/w")
    herstel()
    pg.evaluate("() => window.dispatchEvent(new Event('online'))")
    wacht(t, lambda: bewaard(t) == {"~/w": None} and "Saved." in voet(t).inner_text())
    assert in_de_bak(t) == [("~/a.txt", "een")] and pg.locator(".os-botsing").is_hidden()


def test_een_volle_opslag_neemt_niets_weg(tab):
    """Honderd bestanden bewaard. Hernoemen en weggooien kan nog gewoon; wat er nieuw bij komt niet, en er staat hoe je plaats maakt."""
    t = tab()
    pg = t.bewaar()
    draai(t, 'for i in range(99):\n    files.write("~/v/f" + str(100 + i) + ".txt", "x" + str(i))')
    wacht(t, lambda: sum(v is not None for v in bewaard(t).values()) == 100)
    t.app("Terminal")
    t.term("mv ~/v ~/vol", "rm ~/vol/f100.txt")
    wacht(t, lambda: in_de_bak(t) == [("~/v/f100.txt", "x0")] or in_de_bak(t) == [("~/vol/f100.txt", "x0")])
    assert sum(v is not None for v in bewaard(t).values()) == 99 and bewaard(t)["~/vol/f198.txt"] == "x98"
    schrijf(t, "~/nieuw.txt", "past niet")
    pg.locator(".os-toast", has_text="nieuw.txt is only kept in this tab. Your storage is full (100 files). Emptying the Trash gives room.").wait_for()
    # Het nieuwe bestand gaat ook de prullenbak in, en dat staat bij dat bestand. Wat al bewaard was blijft bewaard.
    t.term("rm ~/nieuw.txt")
    win = t.app("Files")
    plek(win, "Trash")
    rij(win, "nieuw.txt").click()
    win.locator("aside").get_by_text("Your storage is full (100 files). Emptying the Trash gives room.").wait_for()
    assert in_de_bak(t) == [("~/vol/f100.txt", "x0")]
    leeg_de_bak(t)
    schrijf(t, "~/nieuw.txt", "past wel")
    wacht(t, lambda: bewaard(t).get("~/nieuw.txt") == "past wel" and "Saved." in voet(t).inner_text())
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/vol/f198.txt") == "x98" and lees(t, "~/nieuw.txt") == "past wel"


def test_een_map_die_niet_in_haar_geheel_mee_kan_komt_terug_op_haar_plek(tab):
    """In de map zit een bestand dat te groot is om te bewaren. Half in de prullenbak zou stil werk kosten: dan blijft bij de server alles staan."""
    t = tab()
    pg = t.bewaar()
    draai(t, 'files.write("~/w/klein.txt", "klein")\nfiles.write("~/w/groot.txt", "x" * 30000)')
    wacht(t, lambda: "~/w/klein.txt" in bewaard(t))
    t.app("Terminal")
    t.term("rm -r ~/w")
    pg.locator(".os-toast", has_text="w in the Trash is only kept in this tab.").wait_for()
    assert "After a reload it is back in its old place." in pg.locator(".os-toasts").inner_text()
    assert bewaard(t)["~/w/klein.txt"] == "klein" and in_de_bak(t) == []
    t.pg.on("dialog", lambda d: d.accept())
    t.binnen()
    t.app("Terminal")
    assert lees(t, "~/w/klein.txt") == "klein" and bak(t) == []


@pytest.mark.parametrize("in_bak", [False, True])
def test_sluiten_en_uitloggen_vragen_het_als_iets_alleen_in_deze_tab_staat(tab, in_bak):
    """Te groot om te bewaren, op zijn plek of in de prullenbak. Zonder vraag was het bij het sluiten weg, en niemand zei iets."""
    t = tab()
    pg = t.bewaar()
    vragen = []
    pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    draai(t, 'files.write("~/a.txt", "past wel")\nfiles.write("~/groot.txt", "x" * 30000)')
    if in_bak:
        t.app("Terminal")
        t.term("rm ~/groot.txt")
    wacht(t, lambda: "Saved, except 1 item." in voet(t).inner_text() and bewaard(t).get("~/a.txt") == "past wel")
    t.app("Settings").get_by_role("button", name="Sign out").click()
    toast(pg, "Some of your work is not saved. Sign out now and it is gone.")
    assert ("POST", "/logout") not in t.stand.log
    pg.reload()
    assert vragen == ["beforeunload"]
    # Wat er nu staat is allemaal bewaard: dan valt er niets te vragen.
    t.binnen()
    assert "Saved." in voet(t).inner_text() and bewaard(t).get("~/a.txt") == "past wel"
    pg.reload()
    assert vragen == ["beforeunload"]


# --------------------------------------------------------------------------- #
# Alleen van jezelf
# --------------------------------------------------------------------------- #
def test_een_ander_in_dezelfde_browser_ziet_een_lege_prullenbak(tab):
    t = tab()
    t.bewaar()
    schrijf(t, "~/geheim.txt", "van operator")
    t.term("rm ~/geheim.txt")
    wacht(t, lambda: weggegooid(t))
    t.stand.gebruiker = dict(data.NOVA)
    t.bewaar()
    assert bak(t) == [] and "geheim" not in t.pg.locator("body").inner_text()
    t.pg.keyboard.press("Control+z")
    assert weggegooid(t) == {}
    t.stand.gebruiker = dict(data.OPERATOR)
    t.binnen()
    assert bak(t) == [["geheim.txt", "Home"]]


def test_een_gast_houdt_de_prullenbak_in_deze_tab(tab):
    t = tab()
    pg = t.binnen()
    schrijf(t, "~/a.txt", "gast")
    t.term("rm ~/a.txt")
    assert bak(t) == [["a.txt", "Home"]]
    assert t.stand.wereld.kluis(data.OPERATOR)["rijen"] == {}
    # Kiest hij alsnog voor bewaren, dan gaat ook de prullenbak mee.
    settings = t.app("Settings")
    settings.get_by_role("checkbox").check()
    settings.get_by_role("button", name="Save my workstation").click()
    wacht(t, lambda: weggegooid(t) == {"~/a.txt": "gast"})
    assert pg.locator(".os-botsing").is_hidden()


def test_downloaden_en_wissen_gaan_ook_over_de_prullenbak(tab):
    t = tab()
    t.mag_even = {APPARAAT}
    pg = t.bewaar()
    schrijf(t, "~/a.txt", "weggegooid")
    t.term("rm ~/a.txt")
    settings = t.settings("network")
    with pg.expect_download() as d:
        settings.get_by_role("button", name="Download my VM data").click()
    alles = json.loads(pathlib.Path(d.value.path()).read_text(encoding="utf-8"))
    assert [(f["original_path"], f["content"]) for f in alles["files"]] == [("~/a.txt", "weggegooid\n")] and alles["files"][0]["trashed_at"]
    settings.get_by_role("button", name="Delete my VM data").click()
    settings.get_by_role("button", name="Delete it all").click()
    pg.get_by_text("Your VM data is deleted. You are a guest now.").wait_for()
    assert t.stand.wereld.kluis(data.OPERATOR)["rijen"] == {}


def test_menu_en_uitleg_kloppen_met_opslag_aan(tab):
    t = tab()
    t.bewaar()
    win = t.app("Files")
    plek(win, "Trash")
    assert win.get_by_text("What you delete stays here for 30 days").is_visible()
    schrijf(t, "~/a.txt", "x")
    t.term("rm ~/a.txt")
    win = t.app("Files")
    assert menu(win, "a.txt") == ["Restore", "Preview", "Delete permanently", "Properties"]
    t.pg.get_by_role("menuitem", name="Properties").click()
    paneel = " ".join(t.pg.get_by_role("dialog", name="Properties of a.txt").inner_text().split())
    assert "Was in Home" in paneel, paneel
    assert "Deleted" in paneel, paneel
