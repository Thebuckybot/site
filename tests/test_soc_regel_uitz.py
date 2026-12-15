"""Browsertest van punt 4 van 1.9.0 in de bouwer: uitzonderingen per regel (Skip) en waarschuwingen als regels elkaar
in de weg zitten.

Vast:
  * de regelkaart heeft Skip: wat de regel overslaat, met toevoegen (soort + kanaal/rol of geplakt id) en verwijderen;
    opslaan stuurt `exceptions` en de backend bewaart ze; een ongeldig id geeft een melding bij het veld;
  * zonder kolom 0157 (of tegen 1.8.1) geen Skip en geen veld in het verzoek;
  * Then noemt de regels die in de weg kunnen zitten (zelfde voorwaarden, ook verwijderen, ook straffen), met een
    link naar elk; de Flow-balk heeft dezelfde lijst ingeklapt, en de triggerkaart zegt hoeveel er wordt overgeslagen;
  * contrast (AA), geen horizontaal scrollen, geen JavaScript-fouten, op 1280 en 390, licht en donker.
DRAAIEN:   SOC_BACKEND_DIR=C:\\work\\bucky-1-9-0\\backend python tests/test_soc_regel_uitz.py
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
from test_soc_flow import GEMAAKT, SHOTS, actief, schoot  # noqa: E402


def schoot_bij(page, sel, naam):
    """Een schermafbeelding met `sel` in beeld (de helper van test_soc_flow scrolt naar de Flow)."""
    os.makedirs(SHOTS, exist_ok=True)
    pad = os.path.join(SHOTS, naam)
    page.locator(sel).scroll_into_view_if_needed()
    page.wait_for_timeout(120)
    page.screenshot(path=pad)
    GEMAAKT.append(pad)

KANAAL = "723456789012345678"
ROL = "323456789012345678"
R1 = {"name": "Links", "event_type": "message_create", "severity": 2, "run_state": "log_only", "conditions": g("AND", LINK),
      "actions": [{"action": "delete_message"}], "exceptions": [{"target_type": "channel", "ref_id": KANAAL}]}
R2 = {"name": "Same links", "event_type": "message_create", "severity": 2, "run_state": "log_only", "conditions": g("AND", LINK),
      "actions": [{"action": "delete_message"}]}
R3 = {"name": "Files", "event_type": "message_create", "severity": 2, "run_state": "log_only",
      "conditions": g("AND", {"type": "has_attachment"}), "actions": [{"action": "notify_owner"}]}


def test_skip_en_botsingen(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"Skip en botsende regels ({thema}, {breedte})")
    tag = f"{breedte}-{thema}"
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[R1, R2, R3])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)
    check("de regelkaart heeft Skip met de opgeslagen uitzondering", page.locator("#rb2-exc").count() == 1 and KANAAL in page.inner_text("#rb2-exc"))
    # een rol erbij
    page.select_option("#rb2-exc-kind", "role")
    page.wait_for_timeout(200)
    page.fill("#rb2-exc-pick", "12")
    page.click("[data-fk='exc:add']")
    check("een ongeldig id geeft een melding bij het veld", page.locator("#rb2-exc-err[role=alert]").count() == 1)
    page.fill("#rb2-exc-pick", ROL)
    page.click("[data-fk='exc:add']")
    items = page.locator(".rb2-exc-item").all_inner_texts()
    check("de rol staat erbij", len(items) == 2 and any(ROL in x and "Role" in x for x in items), str(items))
    check("na toevoegen staat de focus op + Skip", actief(page) == "exc:add", str(actief(page)))
    # botsingen
    tekst = page.inner_text("#rb2-conflicts") if page.locator("#rb2-conflicts").count() else ""
    soorten = page.locator("#rb2-conflicts [data-conflict]").evaluate_all("(xs) => xs.map((x) => x.dataset.conflict)") if tekst else []
    check("Then noemt de regel met dezelfde voorwaarden en dezelfde verwijdering", "Same links" in tekst and soorten == ["same", "delete"], f"{soorten} {tekst[:200]}")
    check("met een link naar die regel", page.locator("#rb2-conflicts a[href='#rulebuilder2/2']").count() == 2)
    check("de kop telt regels, niet waarschuwingen", "another rule" in page.inner_text("#rb2-conflicts-h"))
    check("en niet de regel die niets deelt", "Files" not in tekst)
    schoot_bij(page, "#rb2-exc", f"11-skip-{tag}.png")
    schoot_bij(page, "#rb2-conflicts", f"11-botsing-then-{tag}.png")
    # opslaan
    n = len(gezien)
    page.click("#rb2-save")
    page.wait_for_timeout(800)
    puts = [x for x in gezien[n:] if x[0] == "PUT"]
    check("opslaan stuurt de uitzonderingen", bool(puts) and (puts[-1][2] or {}).get("exceptions") == [
        {"target_type": "channel", "ref_id": KANAAL}, {"target_type": "role", "ref_id": ROL}], str(puts[-1:])[:300])
    r1 = [r for r in H.harnas("/__h/rules")["rules"] if r["id"] == 1][0]
    check("de backend bewaart ze", r1.get("exceptions") == [{"target_type": "channel", "ref_id": KANAAL}, {"target_type": "role", "ref_id": ROL}], json.dumps(r1)[:300])
    page.wait_for_timeout(500)
    # verwijderen
    page.click("[data-fk='exc:remove:0']")
    check("verwijderen haalt alleen die weg", len(page.locator(".rb2-exc-item").all_inner_texts()) == 1)
    # Flow
    H.kies_weergave(page, "flow")
    check("de triggerkaart zegt hoeveel er wordt overgeslagen", "skips 1" in page.inner_text("[data-fk='fl:trigger']"))
    check("de Flow-balk heeft de botsingen ingeklapt", page.locator("#rb2-fl-conflicts summary").count() == 1 and "1 other rule" in page.inner_text("#rb2-fl-conflicts summary"),
          page.inner_text("#rb2-fl-conflicts summary") if page.locator("#rb2-fl-conflicts summary").count() else "")
    page.click("#rb2-fl-conflicts summary")
    check("uitgeklapt staan ze er", "Same links" in page.inner_text("#rb2-fl-conflicts"))
    schoot(page, f"11-botsing-flow-{tag}.png")
    laag = cm.meet(page, wortel="#sec-content")
    check(f"{thema}: alle tekst haalt AA", not laag, json.dumps(laag)[:300])
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen ({breed} px)", breed <= breedte)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def test_zonder_kolom(browser, thema="licht", breedte=1280, hoogte=900):
    print("zonder kolom 0157")
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[R2], uitz_kolom=False)
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)
    check("geen Skip", page.locator("#rb2-exc").count() == 0)
    H.kies_weergave(page, "flow")
    check("zonder botsingen geen blok en geen tekst null in de Flow-balk", page.locator("#rb2-fl-conflicts").count() == 0
          and "null" not in page.inner_text(".rb2-fl-bar"), page.inner_text(".rb2-fl-bar"))
    H.kies_weergave(page, "rows")
    n = len(gezien)
    page.click("#rb2-save")
    page.wait_for_timeout(800)
    puts = [x for x in gezien[n:] if x[0] == "PUT"]
    check("opslaan stuurt het veld niet", bool(puts) and "exceptions" not in (puts[-1][2] or {}), str(puts[-1:])[:200])
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ronden = [(test_skip_en_botsingen, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))]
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
