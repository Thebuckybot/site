"""De Browser en BuckyNet in vm.html (fase 1a2, 23-12-2026). Regel 1.7 van de VM-lijst.

Elk adres van de oude VM staat in PAGINAS, met wat er dan te zien moet zijn. Alles
wat van de server of van een andere speler komt gaat langs vm/shell/brug.js.

DRAAIEN:  python -m pytest tests/test_vm_net.py
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vm_hulp import browser, geen_overloop, regel, tab  # noqa: E402,F401

#: adres -> (kop van de pagina, een tekst die er staat, hoeveel interne links er minstens zijn)
PAGINAS = {
    "search": ("PulseSearch", "Search the Grid.", 3),
    "bucky": ("Bucky, the official platform", "lives inside your Discord server", 8),
    "bucky/challenges": ("Bucky challenges", "Code challenge of the day", 3),
    "wiki": ("BuckyWiki", "Threats", 8),
    "wiki/bucky": ("", "Bucky", 1),
    "tube": ("BuckTube", "6 videos", 6),
    "dev": ("Bucky Dev", "Patch notes", 2),
    "news": ("Bucky News", "Announcements", 3),
    "incidents": ("Bucky Incidents", "Live incident lifecycle", 2),
    "maintenance": ("Bucky Maintenance", "maintenance windows", 1),
    "leaks": ("Leak Database", "Exposed operators", 10),
    "leaks/incident/LEAK-0002": ("", "LEAK-0002", 1),
    "community": ("Bucky Community", "Members", 2),
    "profile": ("Operator Profile", "Economy", 2),
    "profile/100000000000000002": ("", "Public projection of an operator", 1),
    "organizations": ("Grid Organisations", "CyTek Industries", 4),
    "organizations/cytek": ("CyTek Industries", "Engineer the next layer of the Grid.", 1),
    "leaderboards": ("Grid Leaderboards", "Richest", 8),
    "pulse": ("PulseNet", "Live incidents", 5),
    "warroom": ("War Room", "What your organisation has taken", 1),
    "docs": ("Coding Reference", "Modules (27)", 27),
    "docs/economy": ("bucky.economy", "balance()", 1),
    "hidden/sector-9": ("", "not indexed by PulseSearch", 1),
    "hidden/cold-room": ("", "not indexed by PulseSearch", 1),
    "archive/transmission-0": ("Archived: Transmission 0", "Transcript fragment", 1),
}


class Net:
    """De Browser-app met een adresbalk."""

    def __init__(self, t):
        self.t, self.pg = t, t.pg
        self.w = t.app("Browser")
        self.balk = self.w.get_by_label("Address or search")
        self.balk.wait_for()
        self.vlak = self.w.locator(".os-net-vlak")

    def ga(self, adres):
        self.balk.fill(adres if ":" in adres or " " in adres else f"bucky://{adres}")
        self.balk.press("Enter")
        return self

    def staat(self, tekst):
        self.vlak.get_by_text(tekst).first.wait_for()
        return self.vlak.inner_text()


@pytest.fixture
def net(tab):
    def open_(**meer):
        t = tab(**meer)
        t.avatars()
        t.binnen()
        return Net(t)
    return open_


# --------------------------------------------------------------------------- #
# De app
# --------------------------------------------------------------------------- #
@regel("1.7.1")
def test_terug_vooruit_herladen_en_tabbladen(net):
    n = net()
    w = n.w
    terug, verder = w.get_by_role("button", name="Back"), w.get_by_role("button", name="Forward")
    assert terug.is_disabled() and verder.is_disabled()
    n.ga("wiki").staat("Threats")
    n.ga("tube").staat("6 videos")
    terug.click()
    n.staat("Threats")
    assert n.balk.input_value() == "bucky://wiki"
    verder.click()
    n.staat("6 videos")
    assert verder.is_disabled()
    n.balk.press("Alt+ArrowLeft")                       # de echte browser mag hier niet mee terug
    n.staat("Threats")
    assert "/vm.html" in n.pg.url
    w.get_by_role("button", name="New tab").click()
    strook = w.get_by_role("list", name="Tabs")
    assert strook.get_by_role("listitem").count() == 2 and n.balk.input_value() == "bucky://search"
    n.ga("news").staat("Announcements")
    strook.get_by_role("button", name="BuckyWiki", exact=True).click()
    n.staat("Threats")
    strook.get_by_role("button", name="Close Bucky News").click()
    assert strook.get_by_role("listitem").count() <= 1
    # Herladen haalt de pagina opnieuw op, en laat je staan waar je was.
    n.vlak.evaluate("e => { e.scrollTop = 300; }")
    w.get_by_role("button", name="Reload").click()
    assert n.vlak.evaluate("e => e.scrollTop") == 300


@regel("1.7.1")
def test_de_adresbalk_zoekt_ook(net):
    n = net()
    n.ga("null division")
    n.staat("Null Division")
    assert n.balk.input_value() == "bucky://search?q=null%20division" or "q=null" in n.balk.input_value()
    n.vlak.locator("[data-bucky-link]", has_text="Null Division").first.click()
    n.pg.wait_for_function("() => !document.querySelector('.os-net-adres input').value.includes('search')")
    n.ga("news").staat("Announcements")                  # een kaal woord met een adres ervoor is een adres
    n.w.get_by_role("button", name="Back").click()
    # Zoeken op de pagina zelf kan ook, en onthoudt wat je zocht.
    n.ga("search")
    n.vlak.locator("input").first.fill("relay")
    n.vlak.locator("input").first.press("Enter")
    n.pg.wait_for_function("() => document.querySelector('.os-net-adres input').value.includes('q=relay')")


@regel("1.7.2")
def test_bladwijzers(net):
    n = net()
    n.ga("maintenance").staat("maintenance windows")
    n.w.get_by_role("button", name="Bookmark this page").click()
    n.w.get_by_role("button", name="Remove bookmark").wait_for()
    n.ga("tube").staat("6 videos")
    lijst = n.w.get_by_role("button", name="Bookmarks", exact=True)
    lijst.click()
    blad = n.w.get_by_role("region", name="Bookmarks")
    assert "bucky://wiki" in blad.inner_text(), "dezelfde bladwijzers waar de oude Browser mee begon"
    blad.get_by_role("button", name="Bucky Maintenance bucky://maintenance").click()
    n.staat("maintenance windows")
    lijst.click()
    blad.get_by_role("button", name="Remove Bucky Maintenance").click()
    assert "Maintenance" not in blad.inner_text()
    n.pg.keyboard.press("Escape")
    assert blad.is_hidden() and lijst.evaluate("e => e === document.activeElement")


@regel("1.7.2")
def test_niet_gevonden_en_een_pagina_die_stukgaat(net):
    n = net()
    n.ga("nope/at/all").staat("Node not found on the Grid")
    n.w.get_by_role("button", name="Return to PulseSearch").click()
    n.staat("Search the Grid.")
    n.t.verwacht += ("BuckyNet page",)
    n.pg.evaluate("""async () => { const m = await import('/vm/apps/browser/buckynet.js');
      m.getBuckyNet().register({ url: 'bucky://boom', title: 'Boom', render() { throw new Error('boom'); } }); }""")
    n.ga("boom").staat("This page broke while loading")
    n.ga("wiki").staat("Threats")


# --------------------------------------------------------------------------- #
# De adressen
# --------------------------------------------------------------------------- #
@regel("1.7/search", "1.7/bucky", "1.7/challenges", "1.7/wiki", "1.7/tube", "1.7/dev", "1.7/news", "1.7/incidents", "1.7/maintenance", "1.7/leaks", "1.7/community", "1.7/profile",
       "1.7/organizations", "1.7/leaderboards", "1.7/pulse", "1.7/warroom", "1.7/docs", "1.7/hidden")
@pytest.mark.parametrize("breedte,thema", [(1440, "light"), (390, "dark")])
def test_elk_adres_van_de_oude_vm_doet_het(net, breedte, thema):
    n = net(breedte=breedte, hoogte=900, thema=thema, touch=breedte < 600)
    mis = []
    for adres, (kop, tekst, links) in PAGINAS.items():
        n.ga(adres)
        try:
            alles = n.staat(tekst)
        except Exception:                                # noqa: BLE001 - alles aan het eind in een keer
            mis.append((adres, "tekst ontbreekt", n.vlak.inner_text()[:160]))
            continue
        titel = n.vlak.get_attribute("aria-label")
        if kop and titel != kop:
            mis.append((adres, "kop", titel))
        try:                                             # wat van de server komt is er net iets later
            n.pg.wait_for_function("(m) => document.querySelectorAll('.os-net-vlak [data-bucky-link]').length >= m", arg=links, timeout=2000)
        except Exception:                                # noqa: BLE001
            mis.append((adres, "links", n.vlak.locator("[data-bucky-link]").count()))
        if "node not found" in alles.lower() or "undefined" in alles or "[object" in alles or "NaN" in alles:
            mis.append((adres, "rommel in de tekst"))
        if re.search(r"Phase \d", alles):
            mis.append((adres, "bouwtaal", re.search(r".{40}Phase \d.{20}", alles, re.S).group(0)))
        if n.vlak.evaluate("e => e.scrollWidth - e.clientWidth") > 0:
            mis.append((adres, "te breed"))
    assert mis == [], mis
    assert n.pg.evaluate("async () => (await import('/vm/shell/brug.js')).geweigerd") == [], "de brug heeft iets van een eigen pagina weggegooid"
    geen_overloop(n.pg)


@regel("1.7/docs")
def test_elke_module_heeft_uitleg_uit_de_code_zelf(net):
    n = net()
    n.ga("docs").staat("Modules (27)")
    links = n.vlak.locator("[data-bucky-link^='bucky://docs/']").evaluate_all("e => [...new Set(e.map(x => x.dataset.buckyLink))]")
    assert len(links) == 27
    for a in links:
        n.ga(a)
        n.staat("capability:")
        assert n.vlak.get_attribute("aria-label").startswith("bucky."), a


@regel("1.7/hidden")
def test_verborgen_paginas_staan_niet_in_de_zoekmachine(net):
    n = net()
    for woord in ("cold room", "sector 9", "transmission 0"):
        n.ga(f"bucky://search?q={woord.replace(' ', '%20')}")
        n.pg.wait_for_timeout(120)
        doelen = n.vlak.locator("[data-bucky-link]").evaluate_all("e => e.map(x => x.dataset.buckyLink)")
        assert not [d for d in doelen if "hidden" in d or "transmission-0" in d], woord


@regel("1.7/leaderboards")
def test_vier_ranglijsten(net):
    n = net()
    for soort in ("richest", "level", "org-reputation", "most-leaked"):
        n.ga(f"leaderboards/{soort}")
        n.pg.wait_for_function("() => document.querySelectorAll('.os-net-vlak [data-bucky-link]').length > 4")
        assert "Node not found" not in n.vlak.inner_text(), soort


@regel("1.7/leaks")
def test_de_lekdatabase_zoekt_en_filtert_zonder_je_plek_te_verliezen(net):
    n = net()
    n.ga("leaks").staat("Exposed operators")
    veld = n.vlak.locator("[data-inpage-act=search]").first
    voor = n.vlak.inner_text()
    veld.click()
    n.pg.keyboard.type("nova")
    n.pg.wait_for_timeout(200)
    na = n.vlak.inner_text()
    assert na != voor and "nova" in na.lower()
    assert n.vlak.locator("[data-inpage-act=search]").first.evaluate("e => e === document.activeElement && e.value === 'nova'"), "je typt gewoon door"


@regel("1.7/profile")
def test_je_eigen_profiel_en_dat_van_een_ander(net):
    n = net()
    n.ga("profile").staat("Economy")
    eigen = n.vlak.inner_text()
    assert "48,210" in eigen
    n.ga("profile/100000000000000002").staat("Public projection of an operator")
    ander = n.vlak.inner_text()
    assert "48,210" not in ander and "Wallet" not in ander, "van een ander zie je geen saldo"


@regel("1.7/profile")
@pytest.mark.parametrize("aan", [True, False])
def test_customise_alleen_met_de_vlag_van_de_kaarteditor(tab, aan):
    t = tab()
    t.avatars()
    t.stand.features = (200, json.dumps({"features": {"vm_pagina": True, "kaart_editor": aan}, "site": {"version": "v2"}}))
    t.binnen()
    n = Net(t)
    n.ga("profile").staat("Economy")
    n.pg.wait_for_timeout(200)
    link = n.vlak.get_by_role("link", name="Customise your cards")
    assert link.count() == int(aan)
    if aan:
        assert link.get_attribute("href").endswith("v2/cards.html") and link.get_attribute("target") == "_blank" and "noopener" in link.get_attribute("rel")
        n.ga("profile/100000000000000002").staat("Public projection of an operator")
        assert link.count() == 0, "niet bij een ander"


@regel("1.7/challenges")
def test_de_code_opgave_kijkt_de_server_na(net):
    n = net()
    n.ga("bucky/challenges").staat("Code challenge of the day")
    antwoord = n.vlak.locator("[data-chal=answer]")
    assert "148" not in n.vlak.inner_text(), "het antwoord staat niet op de pagina"
    antwoord.fill("7")
    n.vlak.locator("[data-inpage-act=submit]").click()
    n.staat("Not it. 4 attempts left today.")
    antwoord.fill("148")
    n.vlak.locator("[data-inpage-act=submit]").click()
    n.pg.wait_for_function("() => !document.querySelector('.os-net-vlak [data-chal=answer]')")
    posts = [p for p in n.t.stand.log if p[0] == "POST" and "coding" in p[1]]
    assert len(posts) == 2


@regel("1.7/warroom")
def test_de_war_room_is_van_je_eigen_org(net):
    n = net()
    n.ga("warroom")
    n.vlak.get_by_role("region", name="Leaked codes").wait_for()
    assert n.vlak.locator("table tbody tr").count() > 0


# --------------------------------------------------------------------------- #
# Wat van een ander komt
# --------------------------------------------------------------------------- #
GIF = "<img src=x onerror=\"window.__raak=1\"><script>window.__raak=2</script><a href=\"javascript:window.__raak=3\">x</a>\"'><svg onload=window.__raak=4>"
VAN_ANDEREN = {"title", "summary", "body", "handle", "name", "tagline", "description", "equipped_title", "username", "display", "author", "author_name", "note", "blurb", "philosophy", "security_ideology", "masked_credential", "masked_code", "label", "text", "message", "motto"}


def vergiftig(v, sleutel=None):
    if isinstance(v, dict):
        return {k: vergiftig(x, k) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [vergiftig(x, sleutel) for x in v]
    return v + GIF if isinstance(v, str) and sleutel in VAN_ANDEREN else v


@pytest.mark.parametrize("app", ["browser", "org"])
def test_html_van_de_server_wordt_nooit_uitgevoerd(tab, app):
    """Elke naam, titel en tekst van de server met HTML erin: hij staat er als tekst, of niet."""
    t = tab()
    t.avatars()
    w = t.stand.wereld
    echt = w.antwoord

    def kwaad(methode, pad, *rest):
        code, uit = echt(methode, pad, *rest)
        return code, uit if pad.endswith("/me") and "player" not in pad and "org" not in pad else vergiftig(uit)
    w.antwoord = kwaad
    t.binnen()
    if app == "browser":
        n = Net(t)
        for adres in PAGINAS:
            n.ga(adres)
            n.pg.wait_for_timeout(120)
        wortel = n.vlak
    else:
        wortel = t.app("Organization")
        wortel.locator("[data-org-tab]").first.wait_for()
        for i in range(wortel.locator("[data-org-tab]").count()):
            wortel.locator("[data-org-tab]").nth(i).click()
            t.pg.wait_for_timeout(120)
    assert t.pg.evaluate("() => window.__raak") is None
    fout = t.pg.evaluate("""() => [...document.querySelectorAll('#os *')].filter(e => e.localName === 'script' || [...e.attributes].some(a => /^on/i.test(a.name)) || /^javascript:/i.test(e.getAttribute('href') || '')).map(e => e.outerHTML.slice(0, 120))""")
    assert fout == []
