"""De weg terug van de VM naar de site: "Back to buckybot.app" (31-12-2026).

Op het lockscherm (ook op tablet en telefoon), in het startmenu, in het accountpaneel en op de profielpagina van de telefoon.
Niet bewaard werk geeft dezelfde vraag als bij Sign out, en je blijft ingelogd.

DRAAIEN:  python -m pytest tests/test_vm_terug.py
"""
from __future__ import annotations

from urllib.parse import urlsplit

import pytest

from vm_hulp import BINNEN, browser, geen_overloop, tab  # noqa: F401
from test_vm_opslag import schrijf, wacht  # noqa: F401

NAAM = "Back to buckybot.app"
MATEN = [(1440, 900, False), (820, 1180, True), (390, 844, True), (320, 640, True)]


def thuis(t):
    """De voorpagina zelf hoort niet bij deze test: een lege pagina volstaat."""
    t.pg.route("**/index.html", lambda r: r.fulfill(body="<!doctype html><title>Home</title><p>Home</p>", content_type="text/html"))
    return t


def terug(pg):
    return pg.get_by_role("link", name=NAAM)


def is_thuis(t):
    t.pg.wait_for_url("**/index.html")
    assert urlsplit(t.pg.url).path == "/index.html"


def uitgelogd_werd(t):
    return [u for u in t.verzoeken if "/logout" in u]


@pytest.fixture
def t_(tab):
    def maak(*a, **kw):
        t = thuis(tab(*a, **kw))
        t.verzoeken = []
        t.pg.on("request", lambda r: t.verzoeken.append(r.url))
        return t
    return maak


@pytest.mark.parametrize("breedte, hoogte, touch", MATEN)
@pytest.mark.parametrize("ingelogd", [True, False])
def test_op_het_lockscherm_staat_de_weg_terug(t_, breedte, hoogte, touch, ingelogd):
    t = t_(breedte, hoogte, touch=touch, ingelogd=ingelogd)
    pg = t.lock()
    link = terug(pg)
    assert link.count() == 1 and link.is_visible()
    vak = link.bounding_box()
    assert vak["y"] + vak["height"] <= hoogte and vak["x"] >= 0 and vak["x"] + vak["width"] <= breedte, vak
    if touch:
        assert vak["height"] >= 44, vak
    assert link.get_attribute("href").endswith("/index.html")
    link.click()
    is_thuis(t)
    assert not uitgelogd_werd(t)


@pytest.mark.parametrize("breedte, hoogte, touch", MATEN[:2])
def test_in_het_startmenu_en_bij_het_account(t_, breedte, hoogte, touch):
    t = t_(breedte, hoogte, touch=touch)
    pg = t.binnen()
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    assert terug(pg.locator(".os-start")).is_visible()
    pg.keyboard.press("Escape")
    pg.locator(".os-wieknop").click()
    link = terug(pg.locator(".os-p-rechts"))
    assert link.is_visible()
    geen_overloop(pg)
    link.click()
    is_thuis(t)
    assert not uitgelogd_werd(t)


@pytest.mark.parametrize("breedte, hoogte", [(390, 844), (320, 640)])
def test_op_de_telefoon_staat_hij_op_de_profielpagina(t_, breedte, hoogte):
    t = t_(breedte, hoogte, touch=True)
    pg = t.binnen()
    pg.locator('.os-tabs [data-tab="profile"]').click()
    link = terug(pg)
    link.scroll_into_view_if_needed()
    assert link.is_visible() and link.bounding_box()["height"] >= 44
    link.click()
    is_thuis(t)


def test_niet_bewaarde_tekst_vraagt_eerst(t_):
    t = t_()
    pg = t.binnen()
    vragen = []
    pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    t.app("BuckyCode").get_by_label("Text").fill("nog nergens")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    terug(pg.locator(".os-start")).click()
    melding = pg.locator(".os-toast")
    melding.get_by_text("Some of your work is not saved. Leave now and it is gone.").wait_for()
    pg.wait_for_timeout(300)
    assert urlsplit(pg.url).path == "/vm.html" and not vragen
    assert t.win("buckycode").get_by_label("Text").input_value() == "nog nergens"
    melding.get_by_role("button", name="Leave anyway").click()
    is_thuis(t)
    assert not vragen, "de vraag is al gesteld; de browser hoeft hem niet nog een keer te stellen"
    assert not uitgelogd_werd(t)


def test_werk_dat_de_server_nog_niet_heeft_vraagt_ook_eerst(t_):
    t = t_()
    pg = t.bewaar()
    t.stand.vast["/api/vm/files"] = (503, "{}")
    schrijf(t, "~/a.txt", "nog niet weg")
    pg.get_by_text("Your last changes are not saved yet. We keep trying, so leave this tab open.").wait_for()
    pg.locator(".os-wieknop").click()
    terug(pg.locator(".os-p-rechts")).click()
    pg.locator(".os-toast").get_by_role("button", name="Leave anyway").wait_for()
    assert urlsplit(pg.url).path == "/vm.html"
    del t.stand.vast["/api/vm/files"]


def test_zonder_werk_ga_je_meteen(t_):
    t = t_()
    pg = t.binnen()
    vragen = []
    pg.on("dialog", lambda d: (vragen.append(d.type), d.accept()))
    t.app("Files")
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    terug(pg.locator(".os-start")).click()
    is_thuis(t)
    assert not vragen
    # Terug met de browser: de VM staat weer op het lockscherm of het bureaublad, en de knop werkt nog.
    pg.go_back()
    pg.wait_for_selector("#os[data-stand]")
    if pg.locator("#os[data-stand=lock]").count():
        pg.get_by_role("button", name=BINNEN).click()
    pg.wait_for_selector("#os[data-stand=desk]")
