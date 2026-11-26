"""Schermafdrukken van de changelog, van de tijdlijn (variant C, de gekozen), met de VOORBEELDBERICHTEN uit changelog_nep.py (verzonnen, geen echte data).

    python tests/changelog_previews.py

Schrijft naar site/_previews-changelog/c/ (die map staat in .git/info/exclude, niet in de repo). Per breedte
(1280, 1032 iPad staand, 390) en thema (licht, donker): de lijst, een gefilterde lijst, een bericht, en de staten laden, leeg en
fout. Meet ook horizontaal schuiven, tekstcontrast (de AA-meting van test_v2_pagina) en meldt schermfouten. Geen netwerk.
"""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright

from changelog_nep import SITE, NepApi, Tab, start_server
from test_v2_pagina import _AA

UIT = SITE / "_previews-changelog"
BREEDTES = ((1280, 900), (1032, 1376), (390, 844))
#: naam: (pad, wat er klaar moet staan, storing, hele pagina)
SCHERMEN = {
    "lijst": ("", "#cl-releases .cl-release", {}, True),
    "gefilterd": ("?kind=added&tag=orgs", "#cl-releases .cl-release", {}, True),
    "bericht": ("#payout-history", ".cl-buren:not([hidden])", {}, True),
    "laden": ("", "#cl-laden:not([hidden])", {"lijst": ["hang"]}, False),
    "leeg": ("?kind=security&tag=orgs", "#cl-wis-leeg", {}, False),
    "fout": ("", "#cl-opnieuw", {"lijst": [503]}, False),
}


def maak(varianten: list[str]) -> int:   # blijft een lijst: de map heet naar de variant
    srv, basis = start_server()
    fouten, laagste = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for variant in varianten:
            (UIT / variant).mkdir(parents=True, exist_ok=True)
            for thema in ("licht", "donker"):
                for breed, hoog in BREEDTES:
                    for naam, (pad, wacht, storing, heel) in SCHERMEN.items():
                        api = NepApi()
                        api.storing = {k: list(v) for k, v in storing.items()}
                        t = Tab(browser, basis, api=api, breed=breed, hoog=hoog, thema=thema)
                        t.open(f"/v2/changelog.html{pad}", wacht=wacht)
                        t.page.wait_for_selector("footer [data-platform-versie]:not([hidden])")
                        t.page.evaluate("() => document.fonts.ready")
                        t.page.evaluate("() => window.scrollTo({top: 0, behavior: 'instant'})")
                        if naam == "bericht":
                            t.page.evaluate("() => document.activeElement.blur()")
                        t.page.wait_for_timeout(350)
                        if naam in ("leeg", "fout", "laden") and breed == 390:
                            t.page.locator("#cl-filters").evaluate("n => window.scrollTo({top: n.getBoundingClientRect().top + scrollY - 80, behavior: 'instant'})")
                            t.page.wait_for_timeout(200)
                        bestand = UIT / variant / f"{naam}-{breed}-{thema}.png"
                        t.page.screenshot(path=str(bestand), full_page=heel)
                        aa = t.page.evaluate(_AA)
                        laagste.append((bestand.name, aa["geteld"], len(aa["fout"])))
                        fouten += [f"{variant}/{bestand.name}: {f}" for f in aa["fout"] + t.fouten]
                        if not t.page.evaluate("document.documentElement.scrollWidth <= innerWidth"):
                            fouten.append(f"{variant}/{bestand.name}: horizontaal schuiven")
                        t.sluit()
                print("klaar", variant, thema, flush=True)
        browser.close()
    srv.shutdown()
    print(f"{len(laagste)} beelden, {sum(n for _b, n, _f in laagste)} tekstelementen op contrast gemeten")
    for f in fouten:
        print("FOUT", f)
    return 1 if fouten else 0


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    raise SystemExit(maak(["c"]))
