"""De terugknop van de telefoon zoals Chrome hem zelf doet (review 1e, H1, 29-12-2026).

`page.go_back()` van Playwright gaat altijd precies een regel terug. De echte knop slaat regels over die een pagina legde zonder nieuwe
aanraking. `chrome.tabs.goBack` in een testextensie gaat langs dezelfde weg als de knop, dus daar gaan deze toetsen langs. Tussen twee
drukken door vragen ze de pagina niets: Playwright geeft bij elke `evaluate` een aanraking mee, en dan is de fout niet te zien.

DRAAIEN:  python -m pytest tests/test_vm_terugknop_echt.py
"""
from __future__ import annotations

import json
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vm_hulp import GEDULD, Tab, playwright_api  # noqa: E402
import vm_preview_server as vps  # noqa: E402

VM, ERVOOR = "/vm.html", "/site-version.json"


@pytest.fixture
def telefoon(tmp_path):
    ext = tmp_path / "ext"
    ext.mkdir()
    (ext / "manifest.json").write_text(json.dumps({"manifest_version": 3, "name": "terug", "version": "1", "permissions": ["tabs"],
                                                   "background": {"service_worker": "sw.js"}}), encoding="utf-8")
    (ext / "sw.js").write_text("self.klaar = true;", encoding="utf-8")
    srv, stand, adres = vps.start(vlag=True, altijd_ingelogd=True)
    with playwright_api.sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp_path / "profiel"), channel="chromium", headless=True, viewport={"width": 390, "height": 844},
                                                   has_touch=True, reduced_motion="reduce",
                                                   args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}",
                                                         "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
        t = Tab(ctx, adres, stand)
        t.avatars()

        def knop():
            """Een druk op de terugknop. Geeft het pad van de pagina die er dan staat."""
            return sw.evaluate("""async (ms) => { const mijn = async () => (await chrome.tabs.query({})).find((x) => x.url.includes('127.0.0.1'));
              await chrome.tabs.goBack((await mijn()).id); await new Promise((r) => setTimeout(r, ms)); return new URL((await mijn()).url).pathname; }""",
                               500 * GEDULD)
        t.knop = knop
        t.pg.goto(adres + ERVOOR)                          # een pagina ervoor, zoals bij wie ergens vandaan komt
        yield t
        ctx.close()
    stand.klaar.set()
    srv.shutdown()
    srv.server_close()


def tik(t, *kiezers):
    for k in kiezers:
        t.pg.locator(k).first.tap()
        t.pg.wait_for_timeout(300 * GEDULD)


def test_twee_keer_terug_zonder_aanraking_gaat_naar_home_en_pas_de_derde_keer_de_pagina_uit(telefoon):
    t = telefoon
    t.binnen()
    tik(t, '.os-icons [data-id="settings"]', '.os-set-cats button[data-cat="display"]')
    assert [t.knop(), t.knop()] == [VM, VM]
    assert t.pg.locator(".os-icons").is_visible() and t.win("settings").count() == 0
    # Kijken gaf net een aanraking zonder toets of tik: de knop gaat gewoon verder waar hij was.
    assert t.knop() == ERVOOR


def test_twee_mappen_diep_drie_keer_terug_en_na_een_nieuwe_tik_weer(telefoon):
    t = telefoon
    t.binnen()
    tik(t, '.os-icons [data-id="files"]', '.os-win[data-app="files"] .os-files-naam', '.os-win[data-app="files"] .os-files-naam')
    assert [t.knop(), t.knop(), t.knop()] == [VM, VM, VM]
    assert t.pg.locator(".os-icons").is_visible()
    # Na terug weer tikken en weer twee keer terug: ook dan blijft het binnen.
    tik(t, '.os-icons [data-id="settings"]', '.os-set-cats button[data-cat="display"]')
    assert [t.knop(), t.knop()] == [VM, VM]
    assert t.pg.locator(".os-icons").is_visible()
    assert t.knop() == ERVOOR


def test_na_herladen_doet_de_terugknop_op_het_slot_meteen_iets(telefoon):
    t = telefoon
    t.binnen()
    tik(t, '.os-icons [data-id="files"]')
    t.pg.reload()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    t.pg.touchscreen.tap(195, 20)
    assert t.knop() == ERVOOR


def test_na_uitloggen_is_een_keer_terug_genoeg(telefoon):
    t = telefoon
    t.binnen()
    tik(t, '.os-tabs [data-tab="profile"]')
    t.pg.get_by_role("button", name="Sign out").tap()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    t.pg.wait_for_timeout(500 * GEDULD)
    assert t.knop() == ERVOOR
