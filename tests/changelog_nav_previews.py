"""Schermafdrukken van de navigatie met en zonder het item "Changelog" (ingelogd / uitgelogd), naar _previews-changelog/nav/.

    python tests/changelog_nav_previews.py

Per breedte (1280, 1032, 390; op 390 ook met het menu open), thema (licht, donker) en staat. Nagebootste API, geen netwerk.
"""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright

from changelog_nep import SITE, NepApi, Tab, start_server

UIT = SITE / "_previews-changelog" / "nav"
GEBRUIKER = {"id": "123456789012345678", "username": "tester", "global_name": "Tester", "avatar": None}


def main() -> int:
    UIT.mkdir(parents=True, exist_ok=True)
    srv, basis = start_server()
    fouten = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for thema in ("licht", "donker"):
            for breed, hoog in ((1280, 700), (1032, 700), (390, 844)):
                for staat in ("ingelogd", "uitgelogd"):
                    for menu in (False, True) if breed < 1200 else (False,):
                        api = NepApi()
                        api.me = GEBRUIKER if staat == "ingelogd" else None
                        t = Tab(browser, basis, api=api, breed=breed, hoog=hoog, thema=thema)
                        t.page.goto(f"{basis}/v2/changelog.html", wait_until="domcontentloaded")
                        t.page.wait_for_selector("#cl-releases .cl-release")
                        t.page.wait_for_load_state("networkidle")
                        if menu:
                            t.page.locator(".nav-toggle").click()
                            t.page.wait_for_timeout(300)
                        item = t.page.locator('.nav-links a[href="changelog.html"]')
                        if (menu or breed >= 1200) and item.is_visible() != (staat == "ingelogd"):
                            fouten.append(f"{staat} {breed} {thema} menu={menu}: item zichtbaar={item.is_visible()}")
                        naam = f"nav-{staat}-{breed}-{thema}{'-menu' if menu else ''}.png"
                        t.page.screenshot(path=str(UIT / naam), clip=None if menu else {"x": 0, "y": 0, "width": breed, "height": 120})
                        fouten += t.fouten
                        t.sluit()
        browser.close()
    srv.shutdown()
    for f in fouten:
        print("FOUT", f)
    print(len(list(UIT.glob("*.png"))), "beelden")
    return 1 if fouten else 0


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    raise SystemExit(main())
