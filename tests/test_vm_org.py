"""Organization in vm.html (fase 1a2, 23-12-2026). Regel 1.6 van de VM-lijst.

De app zelf is die van de arcade (vm/apps/OrgApp.js); hier staat hij in het nieuwe
venster. De speler is operator, officer van CyTek; nova heeft geen organisatie.

DRAAIEN:  python -m pytest tests/test_vm_org.py
"""
from __future__ import annotations

import copy
import json
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as vd  # noqa: E402
from vm_hulp import browser, geen_overloop, regel, tab  # noqa: E402,F401


@pytest.fixture
def org(tab):
    def open_(wie=None, klok=False, **meer):
        t = tab(**meer)
        t.avatars()
        if wie:
            t.stand.gebruiker = wie
        if klok:
            t.pg.clock.install()
        t.binnen()
        t.o = t.app("Organization")
        t.o.locator(".og-body").wait_for()
        t.lijf = t.o.locator("[data-org-body], .og-body").first
        return t
    return open_


def naar(t, tab_, tekst):
    t.o.locator(f"[data-org-tab={tab_}]").click()
    t.o.get_by_text(tekst).first.wait_for()
    return re.sub(r"[\u00a0\u202f ]+", " ", t.o.locator(".og-body").inner_text())


@regel("1.6.1")
def test_overview(org):
    t = org()
    uit = naar(t, "overview", "Latest announcement")
    for stuk in ("CyTek Industries", "Engineer the next layer of the Grid.", "61 200", "9 / 14", "#1 / 4", "49 days left", "New relay for sector 9", "1 284 500", "Two shifts each this week", "League table", "Null Division", "64%"):
        assert stuk in uit, stuk
    assert t.o.locator(".og-body img, .og-body [style*=background], .og-banner").count() >= 1
    assert t.o.locator(".os-title").inner_text().startswith("Organization") and "CyTek" in t.o.locator(".os-winkop, header").first.inner_text()


@regel("1.6.2")
def test_feed_lezen_plaatsen_antwoorden_verwijderen_en_melden(org):
    t = org()
    uit = naar(t, "feed", "House rules")
    assert "Who takes the night shift on Thursday?" in uit and "I can do until 03:00." in uit
    veld = t.o.get_by_label("Message to your organization")
    veld.fill("I take <b>Thursday</b>")
    t.o.get_by_role("button", name="Post").click()
    t.o.get_by_text("I take <b>Thursday</b>").wait_for()
    assert t.stand.wereld.feed[-1]["body"] == "I take <b>Thursday</b>" and t.stand.wereld.feed[-1]["reply_to"] is None
    # Antwoorden: het toetsenbord staat meteen in het veld, en het antwoord hangt aan het juiste bericht.
    t.o.locator("[data-org-reply='1']").click()
    assert veld.evaluate("e => e === document.activeElement")
    t.pg.keyboard.type("Until dawn")
    t.o.get_by_role("button", name="Post").click()
    t.o.get_by_text("Until dawn").wait_for()
    assert t.stand.wereld.feed[-1]["reply_to"] == 1
    # Verwijderen kan alleen bij je eigen bericht.
    assert t.o.locator("[data-org-delete='1']").count() == 0
    t.o.locator("[data-org-delete='4']").click()
    t.o.get_by_text("I take <b>Thursday</b>").wait_for(state="detached")
    t.o.locator("[data-org-report='1']").click()
    t.pg.wait_for_timeout(200)
    assert t.stand.wereld.feed[0]["reports"] == 1


@regel("1.6.2")
def test_de_feed_ververst_elke_15_seconden_en_laat_je_met_rust(org):
    t = org(klok=True)
    naar(t, "feed", "House rules")
    veld = t.o.get_by_label("Message to your organization")
    veld.click()
    t.pg.keyboard.type("half a thought")
    t.stand.wereld.feed.append({"id": 90, "author_id": "100000000000000431", "author_rank": "council", "reply_to": None, "body": "Fresh from the relay", "created_at": vd._geleden(seconds=1), "reports": 0})
    voor = [p for p in t.stand.log if p[1].startswith("/api/org/feed")]
    t.pg.clock.run_for(16000)
    t.o.get_by_text("Fresh from the relay").wait_for()
    assert len([p for p in t.stand.log if p[1].startswith("/api/org/feed")]) > len(voor)
    veld = t.o.get_by_label("Message to your organization")
    assert veld.input_value() == "half a thought" and veld.evaluate("e => e === document.activeElement"), "je typt gewoon door"
    # Ligt er iets anders voor, dan vraagt hij niets meer.
    t.app("Files")
    n = len(t.stand.log)
    t.pg.clock.run_for(40000)
    assert [p for p in t.stand.log[n:] if p[1].startswith("/api/org/")] == []


@regel("1.6.3")
def test_challenges(org):
    t = org()
    uit = naar(t, "challenges", "Finished")
    for stuk in ("1 of 3 finished", "Steady hands", "3 / 3 shifts", "20 000 / 20 000 shards", "4 000 shards · 40 REP", "Code review", "18 000 shards · 160 REP · 1 chest", "Grid sweep", "34 / 120 scans", "7 took part"):
        assert stuk in uit, stuk
    assert t.o.locator("[role=progressbar], progress").count() >= 3


@pytest.mark.parametrize("zone", ["Europe/Amsterdam", "America/Los_Angeles", "Asia/Tokyo"])
def test_de_afteller_klopt_in_elke_tijdzone(tab, zone):
    """De server geeft UTC zonder zone erachter. De app las dat als lokale tijd, en dan was een dag hier een uur te kort en in Tokio negen."""
    t = tab(timezone_id=zone)
    t.avatars()
    t.binnen()
    t.o = t.app("Organization")
    assert "8h left" in naar(t, "challenges", "Finished")
    # Dezelfde afteller op BuckyNet.
    net = t.app("Browser")
    net.get_by_label("Address or search").fill("bucky://bucky/challenges")
    net.get_by_label("Address or search").press("Enter")
    net.get_by_text("Steady hands").first.wait_for()
    assert re.search(r"closes in 8h \d+m", net.locator(".os-net-vlak").inner_text())


@regel("1.6.4")
def test_upgrades_per_categorie_met_prijzen(org):
    t = org()
    uit = naar(t, "upgrades", "Firewall mesh")
    assert "Level 2 / 3" in uit and "3 credits" in uit and "Tripwire" in uit
    cats = t.o.locator("[data-org-cat]")
    assert cats.count() == 3
    cats.nth(1).click()
    t.o.get_by_text("Firewall mesh").wait_for(state="detached")
    assert "Level" in t.o.locator(".og-body").inner_text() and "credit" in t.o.locator(".og-body").inner_text()
    # Kopen gebeurt in Discord; hier staat geen koopknop.
    assert "The Leader buys in Discord." in t.o.locator(".og-body").inner_text()
    assert t.o.get_by_role("button", name=re.compile("buy", re.I)).count() == 0


@regel("1.6.5")
def test_war(org):
    t = org()
    uit = naar(t, "war", "Peace")
    for stuk in ("Null Division", "5 of 14 members reached", "+setbankcode", "Vanta Collective", "4 of 12 members reached", "Earlier", "11 hit", "Not bought"):
        assert stuk in uit, stuk
    assert re.search(r"Ends \d+ Dec|Ends \d+ [A-Z][a-z]+", uit), "datums in het Engels, wat je browser ook spreekt"


@regel("1.6.6")
def test_treasury(org):
    t = org()
    uit = naar(t, "treasury", "Recent movements")
    for stuk in ("1 284 500", "Top donors", "520 000", "Transfer from the org bank", "150 000", "402 300", "Base interest", "1.50%", "3.15%"):
        assert stuk in uit, stuk
    assert [p for p in t.stand.log if p[0] != "GET" and "/org/" in p[1]] == [], "kijken verplaatst niets"


@regel("1.6.7")
def test_election(org):
    uit = naar(org(), "election", "Voting happens in Discord")
    assert "Candidates for term 2" in uit and "3 days left" in uit and "31 000" in uit and "63%" in uit


@regel("1.6.8")
def test_members(org):
    uit = naar(org(), "members", "Rank follows contribution")
    for stuk in ("Leader", "Council", "Officer", "Recruit", "210 400", "300"):
        assert stuk in uit, stuk


@regel("1.6.9")
def test_you(org):
    t = org()
    naar(t, "card", "Cipher balance")
    t.o.get_by_text("#3 / 6").wait_for()                      # ook als je Members nog nooit opende
    uit = naar(t, "card", "Cipher balance")
    for stuk in ("Officer", "9 100", "48 200", "#3 / 6", "Next rank: Commander", "cipher", "3.15%", "Available"):
        assert stuk in uit, stuk


@regel("1.6.9")
def test_you_zonder_cipher_als_premium_uit_staat(org):
    """De server zegt `show_cipher: false` zolang premium uit staat: dan staat er geen Cipher op je kaart, de rest wel."""
    t = org()

    def zonder(route):
        antwoord = route.fetch()
        data = antwoord.json()
        data["item"]["show_cipher"] = False
        route.fulfill(response=antwoord, json=data)
    t.pg.route("**/api/org/card", zonder)
    uit = naar(t, "card", "Next rank: Commander")
    assert not re.search(r"cipher|premium", uit, re.I), uit
    assert "Officer" in uit and "Available" in uit


@regel("1.6.10")
@pytest.mark.parametrize("breedte", [1440, 390])
def test_wie_geen_org_heeft_ziet_de_ranglijst_en_hoe_je_meedoet(org, breedte):
    t = org(wie=vd.NOVA, breedte=breedte, touch=breedte < 600, permissions=["clipboard-read", "clipboard-write"])
    t.o.get_by_text("Members only").wait_for()
    # Zonder menu ook geen lege kolom op de plek van het menu.
    schil, lijf = (t.o.locator(k).bounding_box() for k in (".og-shell", ".og-body"))
    assert (lijf["x"], lijf["width"]) == (schil["x"], schil["width"])
    uit = t.o.inner_text()
    for naam in ("CyTek Industries", "Null Division", "Aether Systems", "Vanta Collective"):
        assert naam in uit
    assert t.o.locator("[data-org-tab]").count() == 0 and "1 284 500" not in uit, "geen kas van een ander"
    t.o.locator("[data-org-join]").click()
    t.pg.locator(".os-toast", has_text="Paste +chooseorg in Discord.").wait_for()
    assert t.pg.evaluate("() => navigator.clipboard.readText()") == "+chooseorg"
    geen_overloop(t.pg)


@regel("1.6.11")
def test_elke_org_heeft_zijn_eigen_kleuren_en_textuur(tab):
    """Dezelfde app met het thema van twee organisaties: andere kleur, en de textuur ligt eronder."""
    gezien = {}
    for i in (0, 1):
        t = tab()
        t.avatars()
        o = vd._ORGS[i]
        code, uit = t.stand.wereld.antwoord("GET", "/api/org/treasury", {}, {}, vd.OPERATOR)
        uit = copy.deepcopy(uit)
        uit["item"].update(slug=o[1], name=o[2], emblem=o[3], theme=vd._thema(o))
        t.stand.vast["/api/org/treasury"] = (code, json.dumps(uit))
        t.binnen()
        t.o = t.app("Organization")
        naar(t, "overview", "Latest announcement")
        kleuren = t.o.locator(".vm-orgapp").evaluate("e => [...e.style].filter(n => n.startsWith('--')).map(n => n + ':' + e.style.getPropertyValue(n)).join(';')")
        assert len(kleuren) > 40 and t.o.locator(".og-texture").evaluate("e => e.checkVisibility()")
        gezien[o[1]] = kleuren
    assert len(set(gezien.values())) == 2


def test_op_een_telefoon_passen_alle_tabs(org):
    t = org(breedte=390, hoogte=844, touch=True)
    for k in ("overview", "feed", "challenges", "upgrades", "war", "treasury", "election", "members", "card"):
        t.o.locator(f"[data-org-tab={k}]").click()
        t.pg.wait_for_timeout(120)
        assert t.o.locator(".og-body").evaluate("e => e.scrollWidth - e.clientWidth") <= 0, k
        assert t.o.locator(f"[data-org-tab={k}]").evaluate("e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }"), k
    geen_overloop(t.pg)
