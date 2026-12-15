"""Browsertest van de Flow-weergave van de SOC-regelbouwer (1.8.0, D2): de vierde weergave van dezelfde boom.

Vast: dezelfde regel als Rows (er wordt niets herschreven of verstuurd), drie stappen van boven naar beneden met
een lijn ertussen (Trigger, Only if, Then), geen "False"/"No"-tak, Edit brengt je naar de echte knop, toetsenbord
en focus, contrast in licht en donker, op 390 px een verticale lijst zonder horizontaal scrollen, en geen
CSP-melding of JavaScript-fout.

Zelfde opzet als tests/test_soc_bouwer_b5.py (lokale backend met de echte routes; SOC_BACKEND_DIR wijst naar
de backend van de tak met de nieuwe actie).
DRAAIEN:   python tests/test_soc_flow.py          (schermafbeeldingen in SOC_SHOTS_FLOW)
Pure logica:   node tests/test_soc_flow.mjs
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
from soc_bouwer_hulp import LINK, ROL, g  # noqa: E402
from test_soc_bouwer import AANTAL, FOUTEN, check, nieuwe_pagina  # noqa: E402

SHOTS = os.environ.get("SOC_SHOTS_FLOW", r"C:\work\bucky-logboek\docs\status\soc-bouwer-shots\flow")
AGE = {"type": "account_age_less_than", "days": 7}
ROLE = {"type": "user_has_role", "role_id": ROL}
KANAAL = "723456789012345678"
REGEL = {"name": "Scam from a new account", "event_type": "message_create", "severity": 3, "run_state": "log_only",
         "conditions": g("AND", LINK, g("OR", AGE, g("NOT", ROLE))),
         "actions": [{"action": "delete_message"}, {"action": "deny_channel_access", "channel_id": KANAAL, "duration_seconds": 3600},
                     {"action": "notify_owner"}]}


def open_regel(page, gezien=None):
    H.reset(rules=[REGEL])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)


def reads(page):
    return page.inner_text("#rb2-reads")


def actief(page):
    return page.evaluate("() => { const a = document.activeElement; return a ? (a.id || a.dataset.fk || a.tagName) : null; }")


def test_flow(browser):
    print("de Flow-weergave")
    gezien = []
    page = nieuwe_pagina(browser)
    open_regel(page, gezien)
    voor = reads(page)
    n = len(gezien)
    H.kies_weergave(page, "flow")
    check("Flow is de vierde radio van de schakelaar", page.evaluate("() => [...document.querySelectorAll('.rb2-viewsw [role=radio]')].map(b => b.textContent).join()") == "Steps,Rows,Expression,Flow")
    check("de kop van de weergave heet Flow", page.inner_text("#rb2-h-if") == "Flow")
    check("de rijen en de tekst zijn verborgen, de flow is zichtbaar", page.is_visible("#rb2-flow") and not page.is_visible(".rb2-root .rb2-group.rb2-root") and not page.is_visible("#rb2-expression-pane textarea"))
    stappen = page.locator("#rb2-flow > li")
    check("drie stappen in een geordende lijst", stappen.count() == 3)
    check("Trigger, Only if, Then", [stappen.nth(i).locator(".rb2-flow-label").inner_text().lower() for i in range(3)] == ["trigger", "only if", "then"])
    check("de trigger is de gebeurtenis van de regel", "When message is sent" in stappen.nth(0).inner_text())
    teksten = page.locator(".rb2-flow-if .rb2-flow-cond .rb2-flow-text").all_inner_texts()
    check("elke voorwaarde staat erin, ook onder de groep en met NOT", len(teksten) == 3 and teksten[2].startswith("Not: "), str(teksten))
    check("de groep heeft een eigen kop", "At least one of these is true" in page.inner_text(".rb2-flow-if"))
    acties = page.locator(".rb2-flow-then .rb2-flow-cond .rb2-flow-text").all_inner_texts()
    check("de drie acties, ook Deny channel access", len(acties) == 3 and acties[1].startswith("Deny channel access"), str(acties))
    check("de modus staat onder de acties", "Log only" in page.inner_text(".rb2-flow-mode"))
    tekst = page.inner_text("#rb2-flow").lower()
    check("geen False-, No- of Else-tak", not any(w in tekst for w in ("false", "else", "otherwise", " no:")))
    check("er is een verbindingslijn tussen de stappen (CSS, geen afbeelding)",
          page.evaluate("() => getComputedStyle(document.querySelector('#rb2-flow > li'), '::after').borderLeftStyle") == "solid")
    check("dezelfde regel: Reads as is gelijk", reads(page) == voor)
    check("de Flow-weergave verstuurt niets", not [x for x in gezien[n:] if x[0] in ("POST", "PUT", "DELETE")], str(gezien[n:]))
    check("de keuze wordt onthouden", page.evaluate("() => localStorage.getItem('bucky_soc_view')") == "flow")

    # wat je op de pagina verandert, staat meteen in de flow
    page.select_option("#rb2-event", "message_edit")
    page.wait_for_timeout(150)
    check("een andere gebeurtenis staat meteen op de triggerkaart", "When message is edited" in page.inner_text(".rb2-flow-trigger"))
    page.select_option("#rb2-event", "message_create")
    page.wait_for_timeout(150)

    # Edit
    page.click(".rb2-flow-trigger .rb2-flow-edit")
    check("Edit op de trigger zet de focus op de gebeurtenis", actief(page) == "rb2-event", str(actief(page)))
    page.locator(".rb2-flow-then .rb2-flow-edit").nth(1).click()
    check("Edit op een actie zet de focus op die actie", (actief(page) or "").startswith("act-"), str(actief(page)))
    page.locator(".rb2-flow-if .rb2-flow-cond .rb2-flow-edit").nth(0).click()
    page.wait_for_timeout(300)
    check("Edit op een voorwaarde opent Rows met de focus op die rij", page.get_attribute("#rb2-view-rows", "aria-checked") == "true" and (actief(page) or "").endswith("-field"), str(actief(page)))
    check("en de regel is nog steeds dezelfde", reads(page) == voor)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def test_toetsenbord(browser):
    print("toetsenbord en focus")
    page = nieuwe_pagina(browser)
    open_regel(page)
    page.focus("#rb2-view-rows")
    page.keyboard.press("End")
    page.wait_for_timeout(300)
    check("End op de schakelaar kiest Flow", page.get_attribute("#rb2-view-flow", "aria-checked") == "true" and actief(page) == "rb2-view-flow")
    knoppen = page.locator("#rb2-flow .rb2-flow-edit").count()
    page.focus(".rb2-flow-trigger .rb2-flow-edit")
    bereikt = 1
    for _ in range(knoppen + 6):
        page.keyboard.press("Tab")
        if (page.evaluate("() => document.activeElement.classList.contains('rb2-flow-edit')")):
            bereikt += 1
    check("elke Edit-knop is met Tab bereikbaar", bereikt >= knoppen, f"{bereikt}/{knoppen}")
    page.focus(".rb2-flow-trigger .rb2-flow-edit")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Tab")
    ring = page.evaluate("() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, s.outlineWidth]; }")
    check("de focus is zichtbaar (2 px omlijning)", ring == ["solid", "2px"], str(ring))
    namen = page.evaluate("() => [...document.querySelectorAll('#rb2-flow .rb2-flow-edit')].map(b => b.getAttribute('aria-label'))")
    check("elke Edit-knop zegt wat hij bewerkt", all(n and n.startswith(("Edit the", "Edit action", "Add")) for n in namen), str(namen))
    page.keyboard.press("Enter")
    check("Enter op Edit (trigger) zet de focus op de gebeurtenis", actief(page) == "rb2-event", str(actief(page)))
    page.context.close()


def test_contrast_en_telefoon(browser):
    print("contrast en telefoon")
    for thema in ("licht", "donker"):
        page = nieuwe_pagina(browser, thema=thema)
        open_regel(page)
        H.kies_weergave(page, "flow")
        laag = cm.meet(page, wortel="#rb2-flow-pane")
        check(f"{thema}: alle tekst in de flow haalt AA", not laag, json.dumps(laag)[:300])
        rand = page.evaluate("""() => {
          const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r:d[0], g:d[1], b:d[2], a: d.length>3?d[3]:1}; };
          const over = (b, o) => ({r: b.r*b.a + o.r*(1-b.a), g: b.g*b.a + o.g*(1-b.a), b: b.b*b.a + o.b*(1-b.a), a: 1});
          const lum = (c) => { const f = (v) => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); };
          const bg = (e) => { const l = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { l.push(c); if (c.a >= .999) break; } } let k = {r:255,g:255,b:255,a:1}; for (let i = l.length-1; i>=0; i--) k = over(l[i], k); return k; };
          const e = document.querySelector('.rb2-flow-edit');
          const x = lum(parse(getComputedStyle(e).borderTopColor)), y = lum(bg(e.parentElement));
          return Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*100)/100; }""")
        check(f"{thema}: de rand van Edit is minstens 3:1 ({rand}:1)", rand >= 3.0)
        check(f"{thema}: geen fouten", not page.fouten, str(page.fouten))
        page.context.close()

        page = nieuwe_pagina(browser, breedte=390, hoogte=844, thema=thema)
        open_regel(page)
        H.kies_weergave(page, "flow")
        breed = page.evaluate("() => document.documentElement.scrollWidth")
        check(f"{thema} 390: geen horizontaal scrollen ({breed} px)", breed <= 390)
        links = page.evaluate("() => [...document.querySelectorAll('#rb2-flow > li')].map(l => Math.round(l.getBoundingClientRect().left))")
        boven = page.evaluate("() => [...document.querySelectorAll('#rb2-flow > li')].map(l => Math.round(l.getBoundingClientRect().top))")
        check(f"{thema} 390: een verticale lijst (zelfde linkerkant, onder elkaar)", len(set(links)) == 1 and boven == sorted(boven), f"{links} {boven}")
        knop = page.evaluate("() => { const r = document.querySelector('.rb2-flow-edit').getBoundingClientRect(); return [r.width, r.height]; }")
        check(f"{thema} 390: Edit is groot genoeg om te tikken ({knop})", knop[0] >= 24 and knop[1] >= 24)
        page.context.close()


def schermafbeeldingen(browser):
    os.makedirs(SHOTS, exist_ok=True)
    paden = []
    for thema in ("licht", "donker"):
        for breedte, hoogte in ((1280, 1000), (390, 844)):
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
            open_regel(page)
            H.kies_weergave(page, "flow")
            pad = os.path.join(SHOTS, f"flow-{breedte}-{thema}.png")
            page.locator("#rb2-if").screenshot(path=pad)
            paden.append(pad)
            page.context.close()
    print("  schermafbeeldingen:", *paden, sep="\n    ")


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for f in (test_flow, test_toetsenbord, test_contrast_en_telefoon, schermafbeeldingen):
                try:
                    f(browser)
                except Exception as e:  # noqa: BLE001
                    FOUTEN.append(f"{f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                    print(f"  FOUT {f.__name__}: {type(e).__name__}: {str(e)[:300]}")
            browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
