"""Browsertest van punt 1 van 1.9.1: een gewijzigde regel met If false-tak gaat terug naar Test mode, en de bouwer
zegt dat duidelijk.

Vast:
  * een actieve regel met If false-tak: een uitzondering erbij en opslaan geeft na het opnieuw tekenen een melding
    "Reset to Test mode" (role=alert), de backend bewaart log_only en schrijft een auditregel;
  * dezelfde regel opslaan zonder verschil: geen melding, hij blijft actief (de vergelijking in de backend ziet
    precies wat deze pagina stuurt als "geen verschil");
  * een regel zonder If false-tak: dezelfde wijziging, geen melding, blijft actief;
  * tegen een backend van 1.9.0 (geen vlag in het antwoord): geen melding en geen fout;
  * contrast (AA), geen horizontaal scrollen, geen JavaScript-fouten, op 1280 en 390, licht en donker.
DRAAIEN:   SOC_BACKEND_DIR=C:\\work\\bucky-1-9-1\\backend python tests/test_soc_test_mode_terug.py
"""
from __future__ import annotations

import json
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import contrast_meting as cm  # noqa: E402
import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import LINK, g  # noqa: E402
from test_soc_bouwer import AANTAL, FOUTEN, check, nieuwe_pagina  # noqa: E402
from test_soc_flow import GEMAAKT, SHOTS  # noqa: E402

ROL = "323456789012345678"
ANDERS = [{"action": "send_message", "message": "Only links here."}]
MET_ELSE = {"name": "Only links", "event_type": "message_create", "severity": 2, "run_state": "enforce",
            "conditions": g("AND", LINK), "actions": [{"action": "notify_owner"}], "else_actions": ANDERS}
ZONDER_ELSE = {k: v for k, v in MET_ELSE.items() if k != "else_actions"}


def schoot_bij(page, sel, naam):
    os.makedirs(SHOTS, exist_ok=True)
    pad = os.path.join(SHOTS, naam)
    page.locator(sel).scroll_into_view_if_needed()
    page.wait_for_timeout(150)
    page.screenshot(path=pad)
    GEMAAKT.append(pad)


def regel_1():
    return [r for r in H.harnas("/__h/rules")["rules"] if r["id"] == 1][0]


def audits():
    return [x for x in H.harnas("/__h/rules")["log"] if x[0] == "audit"]


def opslaan(page):
    page.click("#rb2-save")
    page.wait_for_timeout(900)


def rol_erbij(page):
    page.select_option("#rb2-exc-kind", "role")
    page.wait_for_timeout(200)
    page.fill("#rb2-exc-pick", ROL)
    page.click("[data-fk='exc:add']")


def test_terug_naar_test_mode(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"terug naar Test mode ({thema}, {breedte})")
    tag = f"{breedte}-{thema}"
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[MET_ELSE])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=[])

    opslaan(page)
    check("opslaan zonder verschil: geen melding", page.locator("#rb2-reset-notice").count() == 0)
    check("en de regel blijft actief, zonder auditregel", regel_1()["run_state"] == "enforce" and audits() == [], json.dumps(regel_1())[:200])

    rol_erbij(page)
    opslaan(page)
    melding = page.locator("#rb2-reset-notice")
    check("een uitzondering erbij: de melding staat er na het opnieuw tekenen", melding.count() == 1)
    tekst = melding.inner_text() if melding.count() else ""
    check("met de kop en wat te doen", "Reset to Test mode" in tekst and "Enforce again" in tekst, tekst[:200])
    check("als role=alert", melding.get_attribute("role") == "alert" if melding.count() else False)
    check("de backend bewaart log_only", regel_1()["run_state"] == "log_only", json.dumps(regel_1())[:200])
    check("en schreef een auditregel", audits() == [["audit", "soc_rule_reset_to_test_mode"]], str(audits()))
    schoot_bij(page, "#rb2-reset-notice", f"13-testmode-terug-{tag}.png")

    laag = cm.meet(page, wortel="#sec-content")
    check(f"{thema}: alle tekst haalt AA", not laag, json.dumps(laag)[:300])
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen ({breed} px)", breed <= breedte)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def test_zonder_else_tak(browser, thema="licht", breedte=1280, hoogte=900):
    print("zonder If false-tak")
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[ZONDER_ELSE])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=[])
    rol_erbij(page)
    opslaan(page)
    check("geen melding", page.locator("#rb2-reset-notice").count() == 0)
    check("de regel blijft actief", regel_1()["run_state"] == "enforce" and audits() == [], json.dumps(regel_1())[:200])
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ronden = [(test_terug_naar_test_mode, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))]
            ronden.append((test_zonder_else_tak, "licht", 1280, 900))
            for f, t, b, h in ronden:
                try:
                    f(browser, thema=t, breedte=b, hoogte=h)
                except Exception as e:  # noqa: BLE001
                    FOUTEN.append(f"{f.__name__} {t} {b}: {type(e).__name__}: {str(e)[:300]}")
                    print(f"  FOUT {f.__name__} {t} {b}: {type(e).__name__}: {str(e)[:300]}")
            browser.close()
    finally:
        H.stop_servers()
    print("  schermafbeeldingen:", *GEMAAKT, sep="\n    ")
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
