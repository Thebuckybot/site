"""Screenshots voor/na van sessie 26 (WebKit, iPad en bureaublad, licht en donker).

  SHOTS_DIR=<map> SHOTS_TAG=voor|na [SITE_POORT=8890] python tests/maak_screenshots_s26.py

Werkt op elke versie van de site: "voor" draait vanuit een uitgecheckte oude boom (git archive), "na" vanuit deze.
De tooltip wordt met focus() geopend: dat werkt voor het oude (alleen hover/focus) en het nieuwe onderdeel.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import GID  # noqa: E402
from test_soc_bouwer_webkit import VENSTERS, zet_routes, nieuwe_pagina, start_blok_servers  # noqa: E402

MAP = os.environ.get("SHOTS_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
TAG = os.environ.get("SHOTS_TAG", "na")
TEKST = ('contains_link AND (account_age_less_than(days=7) OR has_attachment OR content_matches_regex(pattern="free\\\\s+nitro|airdrop|claim\\\\s+your\\\\s+gift", ignore_case=true)) '
         'AND NOT user_has_role(role_id="123456789012345678")')


def start_blok_servers():
    """Zoals H.start_servers, maar met de backend van B6 (soc_blok_server.py): die kent ook Export/Import block."""
    import subprocess, time
    if not H._leeft(H.BASIS + "/security.html"):
        H._kinderen.append(subprocess.Popen([sys.executable, "-m", "http.server", str(H.SITE_POORT), "--bind", "127.0.0.1", "--directory", H.SITE],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    if not H._leeft(H.HARNAS + "/__h/rules"):
        H._kinderen.append(subprocess.Popen([sys.executable, os.path.join(H.HIER, "soc_blok_server.py"), str(H.BACKEND_POORT)],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(80):
        if H._leeft(H.BASIS + "/security.html") and H._leeft(H.HARNAS + "/__h/rules"):
            return
        time.sleep(0.5)
    raise RuntimeError("de site of de lokale backend start niet")


def main():
    os.makedirs(MAP, exist_ok=True)
    start_blok_servers()
    try:
        with sync_playwright() as pw:
            b = pw.webkit.launch()
            for venster in ("ipad", "bureau"):
                for thema in ("licht", "donker"):
                    page = nieuwe_pagina(b, venster, thema)
                    for pagina, naam in (("modules", "tooltip-modules"), ("punishments", "tooltip-punishments")):
                        zet_routes(page)
                        page.goto(f"{H.BASIS}/security.html?guild_id={GID}#{pagina}", wait_until="domcontentloaded")
                        page.wait_for_selector("#sec-content .sec-info", timeout=15000)
                        k = page.locator("#sec-content .sec-info").nth(1 if pagina == "modules" else 0)
                        k.scroll_into_view_if_needed()
                        k.focus()
                        page.wait_for_timeout(250)
                        page.screenshot(path=os.path.join(MAP, f"{naam}-{venster}-{thema}-{TAG}.png"))
                    H.reset(rules=[{"name": "Keep me", "event_type": "message_create", "conditions": [{"type": "contains_link"}], "actions": [{"action": "delete_message"}]}])
                    H.harnas("/__h/blok", {"keys": True})
                    H.open_builder(page, "rulebuilder2", weergave="text")
                    page.fill("#rb2-expression", TEKST)
                    page.wait_for_timeout(900)
                    if page.query_selector("#rb2-format"):
                        page.click("#rb2-format")
                        page.wait_for_timeout(500)
                    page.locator("#rb2-if").scroll_into_view_if_needed()
                    page.locator("#rb2-if").screenshot(path=os.path.join(MAP, f"expression-{venster}-{thema}-{TAG}.png"))
                    page.context.close()
            b.close()
    finally:
        H.stop_servers()
    print("klaar:", MAP)


if __name__ == "__main__":
    main()
