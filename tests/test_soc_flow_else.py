"""Browsertest van de If false-tak in de Flow-weergave (1.9.0, punt 2).

Vast:
  * met kolom 0156 (registry v2 `else_branch.available`): If false heeft een eigen plus, het menu biedt alleen
    "Add an action", de gekozen actie wordt een echte kaart in de rechterkolom, met de waarschuwing dat hij draait
    op gebeurtenissen die NIET matchen;
  * het plafond telt over beide takken (3 in If true + 2 in If false = 5, de zesde is uit);
  * Steps, Rows en Expression tonen de tak (Rows: een regel onder Then; Steps: een rij "If false" op Review) en
    na wisselen tussen alle weergaven is de tak er nog (geen dataverlies);
  * een nieuwe else-actie zet de regel in Test mode (Active is uit, met de reden);
  * opslaan stuurt `else_actions` en de backend bewaart hem; de regel staat in log_only;
  * zonder kolom (of tegen 1.8.1, dat geen `else_branch` kent): geen plus, "Nothing happens", en opslaan stuurt het
    veld NIET (1.8.1 zou het stil laten vallen);
  * toetsenbord, contrast (AA) en geen horizontaal scrollen, op 1280 en 390, licht en donker.
DRAAIEN:   SOC_BACKEND_DIR=C:\\work\\bucky-1-9-0\\backend python tests/test_soc_flow_else.py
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
from test_soc_bouwer import AANTAL, FOUTEN, check, nieuwe_pagina  # noqa: E402
from test_soc_flow import GEMAAKT, REGEL as _R, actief, kaarten, schoot  # noqa: E402

# Dezelfde voorwaarde als in test_soc_flow, met drie acties zonder kanaal (de nep-backend kan geen kanalen
# controleren, en daar gaat deze test niet over).
REGEL = dict(_R, actions=[{"action": "delete_message"}, {"action": "timeout_user", "duration_seconds": 600},
                          {"action": "increase_risk_score", "amount": 10}])


def open_regel(page, gezien, **cfg):
    H.reset(rules=[REGEL], **cfg)
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)
    H.kies_weergave(page, "flow")


def else_kaarten(page):
    return page.locator(".rb2-fl-no .rb2-fl-k-action .rb2-fl-title").all_inner_texts()


def voeg_else_toe(page, actie, plus="fl:eplus:0"):
    page.click(f"[data-fk='{plus}']")
    page.click(".rb2-fl-menu [role=menuitem]")
    page.click(f"[data-fk='fl:pick:{actie}']")
    page.keyboard.press("Escape")


def test_else_tak(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"de If false-tak ({thema}, {breedte})")
    tag = f"{breedte}-{thema}"
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    open_regel(page, gezien)
    check("If false heeft een eigen plus", page.locator(".rb2-fl-no [data-fk='fl:eplus:0']").count() == 1)
    check("de waarschuwing staat in de kolom", "reached this step and does not match" in page.inner_text(".rb2-fl-no .rb2-fl-elsewarn"))
    page.click("[data-fk='fl:eplus:0']")
    menu = page.locator(".rb2-fl-menu [role=menuitem]").all_inner_texts()
    check("het menu van If false biedt alleen Add an action", menu == ["Add an action"], str(menu))
    page.keyboard.press("Enter")
    check("de kiezer zegt dat het om If false gaat", page.inner_text("#rb2-fl-ph") == "Add an action to Everything else" and actief(page) == "fl:search", str(actief(page)))
    check("en waarschuwt voor gebeurtenissen die niet matchen", "do NOT match" in page.inner_text("#rb2-fl-panel"))
    page.click("[data-fk='fl:pick:notify_owner']")
    check("de actie wordt een echte kaart in If false", else_kaarten(page) == ["Notify owner"], str(else_kaarten(page)))
    check("If true is onveranderd", page.locator(".rb2-fl-yes .rb2-fl-k-action").count() == 3)
    check("het paneel zegt If false", page.inner_text("#rb2-fl-panel .rb2-fl-psub").startswith("Everything else"))
    check("Nothing happens is weg uit If false", page.locator(".rb2-fl-no .rb2-fl-dim").count() == 0)
    page.keyboard.press("Escape")
    check("Escape zet de focus terug op de else-kaart", (actief(page) or "").startswith("fl:else:"), str(actief(page)))
    check("een nieuwe else-actie: Active is uit, met de reden",
          page.get_attribute("[data-fk='fl:mode:enforce']", "aria-disabled") == "true" and "Test mode first" in page.inner_text(".rb2-fl-bar"))
    voeg_else_toe(page, "delete_message", plus="fl:eplus:1")
    check("twee kaarten in If false", else_kaarten(page) == ["Notify owner", "Delete message"], str(else_kaarten(page)))
    # het plafond: 3 + 2 = 5
    page.click("[data-fk='fl:eplus:2']")
    page.keyboard.press("Enter")
    why = page.locator("#rb2-fl-panel .rb2-fl-why").all_inner_texts()
    check("het plafond telt beide takken", bool(why) and all("together" in w or "Already" in w for w in why), str(why[:3]))
    page.keyboard.press("Escape")
    schoot(page, f"9-else-tak-{tag}.png")

    # geen dataverlies bij wisselen
    for v in ("rows", "text", "steps", "rows"):
        H.kies_weergave(page, v)
        if v == "rows":
            note = page.inner_text("#rb2-elsenote")
            check(f"{v}: de tak staat onder Then", "Everything else: Notify owner, Delete message" in note, note)
    H.kies_weergave(page, "steps")
    page.click("[data-fk='step:4']")
    review = page.inner_text(".rb2-review")
    check("Steps: Review heeft een rij If false met de acties", "everything else" in review.lower() and "notify owner, delete message" in review.lower(), review[:300])
    page.click("[data-fk='step:2']")
    check("Steps: de stap Then toont de tak", "Everything else: Notify owner, Delete message" in page.inner_text("#rb2-elsenote"))
    H.kies_weergave(page, "flow")
    check("terug in Flow: de tak is er nog", else_kaarten(page) == ["Notify owner", "Delete message"], str(else_kaarten(page)))

    # opslaan
    n = len(gezien)
    H.kies_weergave(page, "rows")
    page.click("#rb2-save")
    page.wait_for_timeout(800)
    puts = [x for x in gezien[n:] if x[0] == "PUT"]
    check("opslaan stuurt else_actions", bool(puts) and [a["action"] for a in (puts[-1][2] or {}).get("else_actions", [])] == ["notify_owner", "delete_message"], str(puts[-1:])[:300])
    regels = H.harnas("/__h/rules")["rules"]
    check("de backend bewaart de tak en de regel staat in Test mode",
          regels and [a["action"] for a in (regels[0].get("else_actions") or [])] == ["notify_owner", "delete_message"] and regels[0]["run_state"] == "log_only",
          json.dumps(regels)[:300])
    page.wait_for_timeout(600)
    H.kies_weergave(page, "flow")
    check("na opnieuw laden staat de tak er weer", else_kaarten(page) == ["Notify owner", "Delete message"], str(else_kaarten(page)))
    schoot(page, f"9-else-opgeslagen-{tag}.png")

    # verwijderen
    page.click(".rb2-fl-no .rb2-fl-k-action >> nth=1")
    page.click("[data-fk='fl:removeact']")
    check("verwijderen haalt alleen die else-kaart weg", else_kaarten(page) == ["Notify owner"], str(else_kaarten(page)))
    check("en de focus staat op een plus van If false", (actief(page) or "").startswith("fl:eplus:"), str(actief(page)))

    laag = cm.meet(page, wortel="#rb2-flow-pane")
    check(f"{thema}: alle tekst in de flow haalt AA", not laag, json.dumps(laag)[:300])
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen van de pagina ({breed} px)", breed <= breedte)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def test_zonder_kolom(browser, thema="licht", breedte=1280, hoogte=900):
    print(f"zonder kolom 0156 ({thema}, {breedte})")
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    open_regel(page, gezien, else_kolom=False)
    check("geen plus in If false", page.locator(".rb2-fl-no .rb2-fl-plus").count() == 0)
    check("If false: Nothing happens, gedimd", page.locator(".rb2-fl-no .rb2-fl-dim").count() == 1 and "Nothing happens" in kaarten(page))
    check("geen else-melding onder Then", page.locator("#rb2-elsenote").count() == 0)
    n = len(gezien)
    H.kies_weergave(page, "rows")
    page.click("#rb2-save")
    page.wait_for_timeout(800)
    puts = [x for x in gezien[n:] if x[0] == "PUT"]
    check("opslaan stuurt het veld else_actions niet", bool(puts) and "else_actions" not in (puts[-1][2] or {}), str(puts[-1:])[:300])
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ronden = [(test_else_tak, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))]
            ronden.append((test_zonder_kolom, "licht", 1280, 900))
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
