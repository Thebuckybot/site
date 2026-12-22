"""Browsertest van de Flow-weergave van de SOC-regelbouwer (1.8.0, D2): de vierde weergave van dezelfde boom.

Tweede ronde (feedback van de eigenaar): een canvas zoals de NIEUWE Power Automate-designer. Vast: leeg begin met
"Add a trigger", een triggerkiezer met groepen en zoeken, kleine kaarten met een plus ertussen, het plusmenu
(Add a condition / Add an action), een actiekiezer met zoeken en uitleg, de Condition met If true / If false
("Nothing happens", zonder plus), een paneel met de echte rijen en de teller, Test mode / Active, zoom, en elke
wijziging meteen in de andere weergaven. Toetsenbord (pijlen, Enter, Escape), focus, contrast in licht en donker,
op 390 px een bladpaneel van onder zonder horizontaal scrollen, en geen CSP-melding of JavaScript-fout.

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

SHOTS = os.environ.get("SOC_SHOTS_FLOW", r"C:\work\bucky-logboek\inbox\reviews\flow-schermen")
AGE = {"type": "account_age_less_than", "days": 7}
ROLE = {"type": "user_has_role", "role_id": ROL}
KANAAL = "723456789012345678"
REGEL = {"name": "Scam from a new account", "event_type": "message_create", "severity": 3, "run_state": "log_only",
         "conditions": g("AND", LINK, g("OR", AGE, g("NOT", ROLE))),
         "actions": [{"action": "delete_message"}, {"action": "deny_channel_access", "channel_id": KANAAL, "duration_seconds": 3600},
                     {"action": "notify_owner"}]}
GEMAAKT = []


def open_regel(page, gezien=None):
    H.reset(rules=[REGEL])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)
    H.kies_weergave(page, "flow")


def open_leeg(page, gezien=None):
    H.reset(rules=[])
    H.open_builder(page, hash_="rulebuilder2", weergave="rows", gezien=gezien)
    H.kies_weergave(page, "flow")


def reads(page):
    return page.inner_text("#rb2-reads")


def actief(page):
    return page.evaluate("() => { const a = document.activeElement; return a ? (a.dataset.fk || a.id || a.tagName) : null; }")


def kaarten(page):
    return page.locator("#rb2-fl-stage .rb2-fl-card .rb2-fl-title").all_inner_texts()


def schoot(page, naam):
    os.makedirs(SHOTS, exist_ok=True)
    pad = os.path.join(SHOTS, naam)
    page.wait_for_timeout(120)
    page.locator("#rb2-flow-pane").scroll_into_view_if_needed()
    page.screenshot(path=pad)
    GEMAAKT.append(pad)


RAND_JS = """(sel) => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r:d[0], g:d[1], b:d[2], a: d.length>3?d[3]:1}; };
  const over = (b, o) => ({r: b.r*b.a + o.r*(1-b.a), g: b.g*b.a + o.g*(1-b.a), b: b.b*b.a + o.b*(1-b.a), a: 1});
  const lum = (c) => { const f = (v) => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); };
  const bg = (e) => { const l = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { l.push(c); if (c.a >= .999) break; } } let k = {r:255,g:255,b:255,a:1}; for (let i = l.length-1; i>=0; i--) k = over(l[i], k); return k; };
  const e = document.querySelector(sel);
  const x = lum(parse(getComputedStyle(e).borderTopColor)), y = lum(bg(e.parentElement));
  return Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*100)/100; }"""


def test_leeg_en_kiezers(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"leeg beginnen en de kiezers ({thema}, {breedte})")
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    open_leeg(page, gezien)
    n = len(gezien)
    tag = f"{breedte}-{thema}"
    check("Flow is de vierde weergave", page.evaluate("() => [...document.querySelectorAll('.rb2-viewsw [role=radio]')].map(b => b.textContent).join()") == "Steps,Rows,Expression,Flow")
    check("leeg: alleen de kaart Add a trigger", kaarten(page) == ["Add a trigger"], str(kaarten(page)))
    check("leeg: nog geen plusje", page.locator(".rb2-fl-plus").count() == 0)
    check("de balk heeft de regelnaam en Test mode / Active",
          page.is_visible("#rb2-fl-name") and page.locator(".rb2-fl-mode [role=radio]").all_inner_texts() == ["Test mode", "Active"])
    check("Test mode is de standaard", page.get_attribute("[data-fk='fl:mode:log_only']", "aria-checked") == "true")
    check("zoom in de hoek: in, uit, passend", all(page.is_visible(f"[data-fk='fl:{k}']") for k in ("zoomin", "zoomout", "fit")))
    schoot(page, f"1-leeg-{tag}.png")

    page.click("[data-fk='fl:addtrigger']")
    check("Add a trigger opent het paneel", page.is_visible("#rb2-fl-panel") and page.inner_text("#rb2-fl-ph") == "Add a trigger")
    check("de focus staat in de zoekbalk", actief(page) == "fl:search", str(actief(page)))
    groepen = page.locator(".rb2-fl-pgroup").all_inner_texts()
    check("de events in groepen, in vaste volgorde", [x.lower() for x in groepen[:6]] == ["messages", "members", "roles", "channels", "webhooks", "reactions"], str(groepen))
    check("de kaart Add a trigger is gemarkeerd", "rb2-fl-sel" in (page.get_attribute("[data-fk='fl:addtrigger']", "class") or ""))
    schoot(page, f"4-kiezer-trigger-{tag}.png")
    page.fill("[data-fk='fl:search']", "reaction")
    check("zoeken filtert de groepen", [x.lower() for x in page.locator(".rb2-fl-pgroup").all_inner_texts()] == ["reactions"])
    page.keyboard.press("Escape")
    check("Escape sluit het paneel en zet de focus terug op de kaart", page.is_hidden("#rb2-fl-panel") and actief(page) == "fl:addtrigger", str(actief(page)))

    page.click("[data-fk='fl:addtrigger']")
    page.click("[data-fk='fl:ev:message_create']")
    check("na kiezen: de triggerkaart en eronder een plus", kaarten(page)[:1] == ["When message is sent"] and page.locator(".rb2-fl-plus").count() == 1, str(kaarten(page)))
    check("de trigger staat ook in de andere weergaven", page.input_value("#rb2-event") == "message_create")
    page.keyboard.press("Escape")
    schoot(page, f"2-met-trigger-{tag}.png")

    # de plus: een klein menu
    page.click("[data-fk='fl:plus:0']")
    menu = page.locator(".rb2-fl-menu [role=menuitem]").all_inner_texts()
    check("de plus opent Add a condition / Add an action", menu == ["Add a condition", "Add an action"], str(menu))
    check("de focus staat op het eerste menu-item", page.evaluate("() => document.activeElement.textContent") == "Add a condition")
    page.keyboard.press("ArrowDown")
    check("pijl omlaag in het menu", page.evaluate("() => document.activeElement.textContent") == "Add an action")
    page.keyboard.press("Escape")
    check("Escape sluit het menu en de focus gaat terug naar de plus", page.locator(".rb2-fl-menu").count() == 0 and actief(page) == "fl:plus:0", str(actief(page)))
    page.keyboard.press("Enter")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    check("Add an action opent de actiekiezer met zoeken", page.inner_text("#rb2-fl-ph") == "Add an action" and actief(page) == "fl:search", str(actief(page)))
    uitleg = page.locator(".rb2-fl-pick .rb2-fl-sub").all_inner_texts()
    check("elke actie heeft een korte uitleg", bool(uitleg) and all(len(u) > 10 for u in uitleg), str(uitleg[:3]))
    page.fill("[data-fk='fl:search']", "channel access")
    check("zoeken vindt Deny channel access", page.locator(".rb2-fl-pick").count() == 1)
    schoot(page, f"4-kiezer-actie-{tag}.png")
    page.click("[data-fk='fl:pick:deny_channel_access']")
    check("de actiekaart: Deny channel access, 1 hour", "Deny channel access" in kaarten(page) and "1 hour" in page.inner_text("#rb2-fl-stage"), str(kaarten(page)))
    check("het paneel toont de instellingen van de actie", page.inner_text("#rb2-fl-ph") == "Deny channel access" and page.is_visible("#rb2-fl-panel input"))
    page.fill("[data-fk='fl:f:duration_seconds']", "5400")
    check("een wijziging in het paneel staat meteen op de kaart", "1 hour 30 minutes" in page.inner_text("#rb2-fl-stage"))
    check("en in Reads as", "eny channel access" in reads(page), reads(page)[:200])
    if breedte <= 400:
        r = page.evaluate("() => { const b = document.querySelector('#rb2-fl-panel').getBoundingClientRect(); return [Math.round(b.left), Math.round(b.bottom), innerHeight, Math.round(b.width)]; }")
        check(f"{thema} 390: het paneel is een blad van onder", r[0] == 0 and abs(r[1] - r[2]) <= 1 and r[3] >= 380, str(r))
        schoot(page, f"5-blad-actie-{tag}.png")
    page.keyboard.press("Escape")
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen van de pagina ({breed} px)", breed <= breedte)
    check("er gaat niets naar de server", not [x for x in gezien[n:] if x[0] in ("POST", "PUT", "DELETE")], str(gezien[n:]))
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def test_voorwaarde(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"de voorwaarde met twee takken ({thema}, {breedte})")
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    open_regel(page, gezien)
    tag = f"{breedte}-{thema}"
    n = len(gezien)
    voor = reads(page)
    check("trigger, Condition, drie acties en Nothing happens als kaarten",
          kaarten(page) == ["When message is sent", "Condition", "Delete message", "Deny channel access", "Notify owner", "Nothing happens"], str(kaarten(page)))
    check("de Condition-kaart telt de rijen", "3 rows" in page.inner_text("[data-fk='fl:cond']"))
    check("twee takken: If true en If false", page.inner_text(".rb2-fl-pill-yes") == "If true" and page.inner_text(".rb2-fl-pill-no") == "Everything else")
    ja = page.evaluate("() => document.querySelector('.rb2-fl-yes').getBoundingClientRect().toJSON()")
    nee = page.evaluate("() => document.querySelector('.rb2-fl-no').getBoundingClientRect().toJSON()")
    check("de takken staan naast elkaar (links waar, rechts onwaar)", ja["right"] <= nee["left"] + 1 and abs(ja["top"] - nee["top"]) < 2, f"{ja} {nee}")
    # 1.9.0: de If false-tak heeft een eigen plus (de backend biedt hem aan); zonder actie staat er Nothing happens.
    # Zonder kolom 0156 (of tegen 1.8.1) geen plus: tests/test_soc_flow_else.py.
    check("If false: een plus en een gedimde kaart Nothing happens",
          page.locator(".rb2-fl-no .rb2-fl-plus").count() == 1 and page.locator(".rb2-fl-no .rb2-fl-dim").count() == 1)
    check("de acties staan in If true", page.locator(".rb2-fl-yes .rb2-fl-k-action").count() == 3)
    check("de lijnen splitsen en komen weer samen", page.locator(".rb2-fl-split").count() == 1 and page.locator(".rb2-fl-end").count() == 1)
    check("geen Edit-knop per regel", "Edit" not in page.inner_text("#rb2-fl-stage"))
    schoot(page, f"3-voorwaarde-twee-takken-{tag}.png")

    page.click("[data-fk='fl:cond']")
    check("de Condition opent in het paneel de groepen met de rijen",
          page.locator("#rb2-fl-panel .rb2-row").count() == 3 and page.locator("#rb2-fl-panel .rb2-group").count() >= 2)
    check("de teller staat in het paneel", "3 of 12 conditions" in page.inner_text("#rb2-fl-panel .rb2-meter"))
    check("de kaart is gemarkeerd", page.get_attribute("[data-fk='fl:cond']", "aria-pressed") == "true")
    schoot(page, f"6-paneel-voorwaarde-{tag}.png")
    # een wijziging in het paneel: de binnenste groep van "any" naar "all"
    sw = page.locator("#rb2-fl-panel .rb2-group .rb2-group [role=radio][aria-checked=false]").first
    check("de binnenste groep heeft een keuzeschakelaar", sw.count() == 1)
    if sw.count():
        sw.click()
        page.wait_for_timeout(150)
        na = reads(page)
        check("een wijziging in het paneel verandert Reads as", na != voor)
        page.keyboard.press("Escape")
        H.kies_weergave(page, "rows")
        check("Rows toont dezelfde regel (Reads as gelijk)", reads(page) == na)
        H.kies_weergave(page, "flow")
    check("de Flow verstuurt niets", not [x for x in gezien[n:] if x[0] in ("POST", "PUT", "DELETE")], str(gezien[n:]))

    # Test mode / Active
    page.click("[data-fk='fl:mode:enforce']")
    check("Active is gekozen", page.get_attribute("[data-fk='fl:mode:enforce']", "aria-checked") == "true")
    H.kies_weergave(page, "rows")
    check("en Rows staat op Enforce", page.get_attribute("[data-fk='mode:enforce']", "aria-checked") == "true")
    H.kies_weergave(page, "flow")
    page.click("[data-fk='fl:mode:log_only']")

    # toetsenbord op het canvas
    page.focus("[data-fk='fl:trigger']")
    page.keyboard.press("ArrowDown")
    check("pijl omlaag gaat naar de plus onder de trigger", (actief(page) or "").startswith("fl:plus"), str(actief(page)))
    page.keyboard.press("ArrowDown")
    check("en dan naar de Condition", actief(page) == "fl:cond", str(actief(page)))
    page.keyboard.press("End")
    check("End gaat naar de laatste stap", (actief(page) or "").startswith(("fl:plus", "fl:act", "fl:eplus")), str(actief(page)))
    page.focus("[data-fk='fl:trigger']")
    page.keyboard.press("Enter")
    check("Enter op een kaart opent het paneel met de focus op de kop", page.is_visible("#rb2-fl-panel") and actief(page) == "rb2-fl-ph", str(actief(page)))
    page.keyboard.press("Escape")
    check("Escape zet de focus terug op de kaart", actief(page) == "fl:trigger" and page.is_hidden("#rb2-fl-panel"), str(actief(page)))
    page.keyboard.press("ArrowDown")
    ring = page.evaluate("() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, s.outlineWidth]; }")
    check("de focus is zichtbaar", ring[0] == "solid" and ring[1] in ("2px", "3px"), str(ring))

    # zoom
    page.click("[data-fk='fl:zoomin']")
    check("zoom in", "rb2-fl-z110" in (page.get_attribute(".rb2-fl-zoombox", "class") or "") and page.inner_text(".rb2-fl-zval") == "110%")
    page.click("[data-fk='fl:zoomout']")
    page.click("[data-fk='fl:zoomout']")
    check("zoom uit", page.inner_text(".rb2-fl-zval") == "90%")
    page.click("[data-fk='fl:fit']")
    check("passend maken kiest een stand", page.inner_text(".rb2-fl-zval").endswith("%"))
    page.click("[data-fk='fl:zoomin']") if page.inner_text(".rb2-fl-zval") != "100%" else None

    laag = cm.meet(page, wortel="#rb2-flow-pane")
    check(f"{thema}: alle tekst in de flow haalt AA", not laag, json.dumps(laag)[:300])
    for sel, wat in ((".rb2-fl-plus", "de plus"), (".rb2-fl-card", "een kaart")):
        rand = page.evaluate(RAND_JS, sel)
        check(f"{thema}: de rand van {wat} is minstens 3:1 ({rand}:1)", rand >= 3.0)
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen van de pagina ({breed} px)", breed <= breedte)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ronden = [(f, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))
                      for f in (test_leeg_en_kiezers, test_voorwaarde)]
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
