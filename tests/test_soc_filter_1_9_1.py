"""Browsertest van de aanvulling op 1.9.1: "Only run when", "Everything else" en de bevestiging met cijfers.

Vast:
  * een Everything else-tak op een brede trigger zonder filter: een zichtbare waarschuwing (role=note), weg zodra er
    een filter is;
  * Rows: "+ Add filter", een voorwaarde uit de lijst van de trigger (zonder tellers en regex), opslaan; de backend
    bewaart de veilige vorm (filter AND voorwaarden, else-tak verpakt) en geeft het filter als eigen veld terug;
  * hetzelfde filter staat in Steps (stap 1), Expression en Flow (op de triggerkaart, "only when 1", en in het
    triggerpaneel); de tak heet overal "Everything else";
  * Enforce op een regel waarvan Everything else straft: eerst de bekende bevestiging, dan een tweede met de cijfers
    uit Test mode; pas met die code gaat de regel op Enforce, met een auditregel; annuleren laat hem in Test mode;
  * tegen een backend van 1.9.0 (geen trigger_filter in de registry): geen filterkaart en geen fout;
  * contrast (AA), geen horizontaal scrollen, geen JavaScript-fouten, op 1280 en 390, licht en donker.
DRAAIEN:   SOC_BACKEND_DIR=C:\\work\\bucky-1-9-1\\backend python tests/test_soc_filter_1_9_1.py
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

ANDERS = [{"action": "send_message", "message": "Only links here."}]
MET_ELSE = {"name": "Only links", "event_type": "message_create", "severity": 2, "run_state": "log_only",
            "conditions": g("AND", LINK), "actions": [{"action": "notify_owner"}], "else_actions": ANDERS}
JONG = {"type": "account_age_less_than", "days": 7}
FILTER = {"operator": "AND", "conditions": [JONG]}
# zoals 1.9.1 hem opslaat (soc_boom.opslag)
MET_FILTER_BAN = {**MET_ELSE, "conditions": {"operator": "AND", "trigger_filter": 1, "conditions": [FILTER, g("AND", LINK)]},
                  "else_actions": {"trigger_filter": 1, "actions": [{"action": "ban_user"}]}}
TELLING = {"evaluated": 200, "matched": 4, "else": 150, "unknown": 0, "examples": [], "days": 7, "windows": 3, "else_percent": 75.0}


def schoot_bij(page, sel, naam):
    os.makedirs(SHOTS, exist_ok=True)
    pad = os.path.join(SHOTS, naam)
    page.locator(sel).first.scroll_into_view_if_needed()
    page.wait_for_timeout(150)
    page.screenshot(path=pad)
    GEMAAKT.append(pad)


def regel_1():
    return [r for r in H.harnas("/__h/rules")["rules"] if r["id"] == 1][0]


def audits():
    return [x for x in H.harnas("/__h/rules")["log"] if x[0] == "audit"]


def kan_filter():
    return "trigger_filter" in json.dumps(H.harnas("/api/security/soc/rule-registry?v=2"))


def algemeen(page, thema, breedte):
    laag = cm.meet(page, wortel="#sec-content")
    check(f"{thema}: alle tekst haalt AA", not laag, json.dumps(laag)[:300])
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen ({breed} px)", breed <= breedte)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))


def test_filter_in_alle_weergaven(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"Only run when ({thema}, {breedte})")
    tag = f"{breedte}-{thema}"
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[MET_ELSE])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=[])
    if not kan_filter():
        check("backend zonder filter: geen filterkaart", page.locator("#rb2-filter").count() == 0)
        check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
        page.context.close()
        return

    w = page.locator("#rb2-filter-broad")
    check("brede trigger, Everything else, geen filter: de waarschuwing staat er", w.count() == 1 and w.is_visible())
    check("als role=note met de uitleg", w.count() == 1 and w.get_attribute("role") == "note" and "almost everyone" in w.inner_text())
    schoot_bij(page, "#rb2-filter", f"14-filter-waarschuwing-{tag}.png")
    note = page.locator("#rb2-elsenote").inner_text()
    check("de tak heet Everything else", "Everything else: Send message" in note or "Everything else:" in note, note)

    page.click("[data-fk='flt:add']")
    page.select_option("[data-fk='flt:type:0']", "account_age_less_than")
    page.locator("#rb2-filter input").first.fill("7")
    check("de waarschuwing verdwijnt met een filter", page.locator("#rb2-filter-broad").count() == 0)
    opties = page.eval_on_selector("[data-fk='flt:type:0']", "s => [...s.options].map(o => o.value)")
    check("de lijst heeft geen tellers en geen regex", not {"rate_limit", "duplicate_message", "content_matches_regex"} & set(opties), str(opties))
    page.click("#rb2-save")
    page.wait_for_timeout(900)
    r = regel_1()
    check("de backend bewaart de veilige vorm", r["conditions"].get("trigger_filter") == 1
          and r["conditions"]["conditions"][0] == FILTER and r["else_actions"] == {"trigger_filter": 1, "actions": ANDERS}, json.dumps(r)[:300])
    page.wait_for_selector("[data-fk='flt:type:0']", timeout=8000)
    check("na het opnieuw tekenen staat het filter er weer", page.eval_on_selector("[data-fk='flt:type:0']", "s => s.value") == "account_age_less_than")
    schoot_bij(page, "#rb2-filter", f"14-filter-rows-{tag}.png")

    H.kies_weergave(page, "steps")
    check("Steps: het filter staat in stap 1", page.locator("#rb2-filter [data-fk='flt:type:0']").count() == 1)
    H.kies_weergave(page, "text")
    check("Expression: het filter staat erbij", page.locator("#rb2-filter [data-fk='flt:type:0']").count() == 1)
    H.kies_weergave(page, "flow")
    sub = page.locator("[data-fk='fl:trigger']").inner_text()
    check("Flow: de triggerkaart zegt only when 1", "only when 1" in sub, sub)
    check("Flow: de tak heet Everything else", page.locator(".rb2-fl-pill-no").inner_text() == "Everything else")
    page.click("[data-fk='fl:trigger']")
    page.wait_for_selector("#rb2-fl-panel #rb2-filter", timeout=5000)
    check("Flow: het filter staat in het triggerpaneel, een keer op de pagina", page.locator("#rb2-filter").count() == 1)
    schoot_bij(page, "#rb2-fl-panel", f"14-filter-flow-{tag}.png")
    algemeen(page, thema, breedte)
    page.context.close()


def test_bevestiging_met_cijfers(browser, thema="licht", breedte=1280, hoogte=900):
    print(f"bevestiging met cijfers ({thema}, {breedte})")
    tag = f"{breedte}-{thema}"
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[MET_FILTER_BAN], telling=TELLING)
    gezien = []
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)
    if not kan_filter():
        check("backend zonder filter: geen tweede bevestiging nodig", True)
        page.context.close()
        return
    page.locator(".rb2-mode .rb2-seg-btn", has_text="Enforce").click()
    page.click("#rb2-save")
    page.wait_for_selector(".sec-modal", timeout=8000)
    page.get_by_role("button", name="Make it active").click()
    page.wait_for_selector(".sec-modal:has-text('Everything else')", timeout=8000)
    tekst = page.locator(".sec-modal").inner_text()
    check("de tweede bevestiging noemt de cijfers en de straf", "200 events" in tekst and "150" in tekst and "75" in tekst and "Ban" in tekst, tekst[:300])
    schoot_bij(page, ".sec-modal", f"14-bevestig-cijfers-{tag}.png")
    page.get_by_role("button", name="Cancel").click()
    page.wait_for_timeout(300)
    check("annuleren: de regel blijft in Test mode", regel_1()["run_state"] == "log_only")
    page.click("#rb2-save")
    page.wait_for_selector(".sec-modal", timeout=8000)
    page.get_by_role("button", name="Make it active").click()
    page.wait_for_selector(".sec-modal:has-text('Everything else')", timeout=8000)
    page.get_by_role("button", name="Make it active").click()
    page.wait_for_timeout(900)
    put = [x for x in gezien if x[0] == "PUT"][-1][2]
    check("bevestigen stuurt de code mee", isinstance(put.get("confirm_else"), str) and len(put["confirm_else"]) >= 16, json.dumps(put)[:200])
    check("de regel staat op Enforce", regel_1()["run_state"] == "enforce")
    check("met een auditregel", ["audit", "soc_rule_enforce_else_confirmed"] in audits(), str(audits()))
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ronden = [(test_filter_in_alle_weergaven, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))]
            ronden += [(test_bevestiging_met_cijfers, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))]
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
