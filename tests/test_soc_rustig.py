"""Browsertest van de rustigere regelbouwer (js/security/pages/rulebuilder2.js).

Vast:
  * een (i) opent met een tik (iPad, Chromium en WebKit) en met het toetsenbord (Tab, Enter, spatie, Escape),
    blijft open over een hertekening heen en werkt ook in "alleen kijken" (uitgeschakelde fieldset);
  * de lange uitleg staat standaard niet op het scherm, de ondertitel onder When en de regel over het
    afbeeldingsbudget (zolang het niet aan staat) zijn weg; "Event" en "+ Add filter";
  * zichtbaar blijven: Log only/Enforce met hun zin, het slot, de grenzen, "rules used", het plafond, de brede
    filterwaarschuwing en foutmeldingen;
  * de rand van elk veld en elke knop haalt 3:1 tegen de achtergrond binnen en buiten, licht en donker.

DRAAIEN:   SOC_BACKEND_DIR=<backend met trigger_filter> python tests/test_soc_rustig.py
"""
from __future__ import annotations

import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import LINK, g  # noqa: E402

FOUTEN: list[str] = []
AANTAL = [0]

IPAD = {"viewport": {"width": 834, "height": 1194}, "has_touch": True}
COMPUTER = {"viewport": {"width": 1280, "height": 900}}
TELEFOON = {"viewport": {"width": 390, "height": 844}, "has_touch": True}

# Teksten die niet meer (of niet meer meteen) op het scherm horen te staan.
ACHTER_DE_I = [
    "This rule does nothing in these places",
    "Bucky ignores every event that does not pass",
    "Build a SOC rule from conditions",
    "This is written from the rule itself",
    "What happens when the rule matches",
    "Try a made-up sample",
    "The rule matches when these conditions are true",
    "Start with one condition",
]
WEG = [
    "Name the rule and pick the event",
    "Name the rule, pick the event",
    "Image scanning budget",
    "Nothing is skipped.",
    "Every event is checked.",
    "+ Only when",
]
KANALEN = [{"id": "223456789012345678", "name": "general", "type": "text"}]


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


def nieuwe_pagina(browser, venster=COMPUTER, thema="donker"):
    ctx = browser.new_context(reduced_motion="reduce", **venster)
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    return page


def met_directory(page):
    """Een kanalenlijst, zodat de keuzeknop (.rb2-pick-btn) er staat in plaats van het id-veld."""
    def route_(route):
        kop = H._cors(route.request.headers.get("origin"))
        if route.request.method == "OPTIONS":
            route.fulfill(status=204, headers=kop)
            return
        route.fulfill(status=200, content_type="application/json", headers=kop,
                      body=json.dumps({"kind": "channel", "items": KANALEN, "stale": False, "as_of": "2026-12-07T20:00:00Z"}))
    page.route(re.compile(rf".*/api/security/{H.GID}/directory\?.*"), route_)


def open_bouwer(page, hash_="rulebuilder2", weergave="rows", directory=False, **opties):
    H.installeer_routes(page, **opties)
    if directory:
        met_directory(page)
    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#{hash_}", wait_until="domcontentloaded")
    page.wait_for_selector("#rb2-view-rows", timeout=20000)
    H.kies_weergave(page, weergave)
    page.wait_for_selector("#rb2-name" if weergave != "text" else "#rb2-expression", timeout=10000)


def zichtbare_tekst(page):
    return page.locator("#sec-content").inner_text()


def knop(page, sleutel):
    return page.locator(f"[data-fk='help:{sleutel}']")


def paneel(page, sleutel):
    return page.locator(f"#rb2-help-{sleutel}")


def actief(page):
    return page.evaluate("() => document.activeElement && document.activeElement.dataset.fk || ''")


# ---------------------------------------------------------------------------------------------------
def test_tik(browser, naam):
    print(f"(i) met een tik op iPad ({naam})")
    page = nieuwe_pagina(browser, IPAD)
    H.reset()
    open_bouwer(page)
    skip = knop(page, "skip")
    check(f"{naam}: de uitleg van Skip is eerst dicht", not paneel(page, "skip").is_visible() and skip.get_attribute("aria-expanded") == "false")
    skip.tap()
    check(f"{naam}: een tik opent de uitleg", paneel(page, "skip").is_visible() and skip.get_attribute("aria-expanded") == "true")
    check(f"{naam}: de tekst staat erin", "This rule does nothing in these places" in paneel(page, "skip").inner_text())
    check(f"{naam}: de andere uitleg blijft dicht", not paneel(page, "filter").is_visible())
    skip.tap()
    check(f"{naam}: nog een tik sluit hem", not paneel(page, "skip").is_visible() and skip.get_attribute("aria-expanded") == "false")
    # het raakvlak is 44 px: een tik 20 px naast het midden raakt nog de knop
    knop(page, "filter").scroll_into_view_if_needed()
    box = knop(page, "filter").bounding_box()
    midden = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    raak = page.evaluate("([x, y]) => [[0,0],[20,0],[0,-20],[0,20]].map(([dx, dy]) => { const e = document.elementFromPoint(x + dx, y + dy); return !!(e && e.closest(\"[data-fk='help:filter']\")); })", list(midden))
    check(f"{naam}: het raakvlak is 44 px", all(raak), str(raak))
    page.touchscreen.tap(midden[0] + 20, midden[1])
    check(f"{naam}: een tik op de rand van het raakvlak opent hem", paneel(page, "filter").is_visible())
    check(f"{naam}: geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_toetsenbord(browser, naam):
    print(f"(i) met het toetsenbord ({naam})")
    page = nieuwe_pagina(browser)
    H.reset()
    open_bouwer(page)
    page.locator("#rb2-severity").focus()
    # WebKit slaat bij Tab links over, niet knoppen met een tabindex: de (i) komt na Severity.
    page.keyboard.press("Tab")
    check(f"{naam}: Tab komt op de (i) van Skip", actief(page) == "help:skip", actief(page))
    check(f"{naam}: de focusring is zichtbaar", page.evaluate(
        "() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; }"))
    page.keyboard.press("Enter")
    check(f"{naam}: Enter opent", paneel(page, "skip").is_visible())
    page.keyboard.press("Enter")
    check(f"{naam}: Enter sluit", not paneel(page, "skip").is_visible())
    page.keyboard.press("Space")
    check(f"{naam}: de spatiebalk opent", paneel(page, "skip").is_visible())
    page.keyboard.press("Escape")
    check(f"{naam}: Escape sluit en de focus blijft op de (i)", not paneel(page, "skip").is_visible() and actief(page) == "help:skip", actief(page))
    check(f"{naam}: de (i) is gekoppeld aan zijn tekst", knop(page, "skip").get_attribute("aria-controls") == "rb2-help-skip"
          and knop(page, "skip").get_attribute("aria-label") == "About Skip" and knop(page, "skip").get_attribute("role") == "button")
    # open blijven over een hertekening van de kaart
    page.keyboard.press("Enter")
    page.locator("#rb2-exc-kind").select_option("role")
    check(f"{naam}: na een hertekening staat de uitleg nog open", paneel(page, "skip").is_visible() and knop(page, "skip").get_attribute("aria-expanded") == "true")
    page.context.close()


def test_alleen_kijken(browser, naam):
    print(f"(i) in alleen kijken ({naam})")
    page = nieuwe_pagina(browser, IPAD)
    H.reset(rules=[H.VOLLE_REGEL], schrijven=False)
    open_bouwer(page, "rulebuilder2/1", can_edit=False)
    check(f"{naam}: de fieldset staat uit", page.locator("fieldset.rb2-fieldset").get_attribute("disabled") is not None)
    knop(page, "if").tap()
    check(f"{naam}: de (i) opent toch met een tik", paneel(page, "if").is_visible())
    knop(page, "if").focus()
    page.keyboard.press("Enter")
    check(f"{naam}: en met het toetsenbord", not paneel(page, "if").is_visible())
    check(f"{naam}: de melding 'Look only' blijft zichtbaar", page.locator(".sec-alert", has_text="Look only").is_visible())
    page.context.close()


def test_elke_i(browser):
    print("elke (i) in elke weergave opent een tekst")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL])
    open_bouwer(page, "rulebuilder2/1")
    gezien = set()
    for weergave, stappen in (("rows", [None]), ("text", [None]), ("steps", [0, 1, 2, 3, 4])):
        H.kies_weergave(page, weergave)
        for stap in stappen:
            if stap is not None:
                page.locator(f"[data-fk='step:{stap}']").click()
            for b in page.locator("#sec-content .rb2-more").all():
                if not b.is_visible():
                    continue
                sleutel = b.get_attribute("data-fk")[len("help:"):]
                gezien.add(sleutel)
                if b.get_attribute("aria-expanded") == "false":
                    b.click()
                p = paneel(page, sleutel)
                if not (p.is_visible() and len(p.inner_text().strip()) > 10):
                    check(f"(i) {sleutel} opent een tekst", False, weergave)
                b.click()
                if p.is_visible():
                    check(f"(i) {sleutel} gaat weer dicht", False, weergave)
    check("alle blokken met uitleg zijn langsgekomen",
          {"page", "skip", "filter", "if", "reads", "then", "test", "blocks", "fine", "review"} <= gezien, str(sorted(gezien)))
    page.context.close()


def test_weg_en_achter_de_i(browser):
    print("wat weg is en wat achter de (i) zit")
    for weergave in ("steps", "rows"):
        page = nieuwe_pagina(browser)
        H.reset()
        open_bouwer(page, weergave=weergave)
        tekst = zichtbare_tekst(page)
        check(f"{weergave}: de weggehaalde regels staan er niet", not [t for t in WEG if t in tekst], str([t for t in WEG if t in tekst]))
        check(f"{weergave}: de lange uitleg staat niet op het scherm", not [t for t in ACHTER_DE_I if t in tekst], str([t for t in ACHTER_DE_I if t in tekst]))
        check(f"{weergave}: het veld heet Event", page.get_by_label("Event", exact=True).get_attribute("id") == "rb2-event")
        labels = [t.strip() for t in page.locator("#sec-content label").all_inner_texts()]
        check(f"{weergave}: er is geen veld dat When heet", "When" not in labels and "Event" in labels, str(labels))
        check(f"{weergave}: de knop heet '+ Add filter'", page.get_by_role("button", name="+ Add filter").is_visible())
        koppen = page.evaluate("() => [...document.querySelectorAll('#sec-content .rb2-card')].filter(c => c.offsetParent).map(c => !!c.querySelector('.rb2-tile svg'))")
        check(f"{weergave}: elke kaart heeft een icoon bij de kop", koppen and all(koppen), str(koppen))
        page.get_by_role("button", name="+ Add filter").click()
        check(f"{weergave}: '+ Add filter' voegt een voorwaarde toe", page.locator(".rb2-filter-item").count() == 1)
        page.context.close()


def test_blijft_zichtbaar(browser):
    print("waarschuwingen, limieten, Log only/Enforce en foutmeldingen blijven zichtbaar")
    page = nieuwe_pagina(browser)
    H.reset()
    open_bouwer(page)
    check("Log only en Enforce staan er als knoppen", page.locator("[data-fk='mode:log_only']").is_visible() and page.locator("[data-fk='mode:enforce']").is_visible())
    check("de zin bij Log only staat erbij", "nothing happens" in page.locator(".rb2-mode-line").inner_text())
    check("de zin 'New rules start as Log only.' staat er", page.locator(".rb2-lead").is_visible())
    check("de grenzen staan er", page.locator(".rb2-meter").is_visible() and "0 of 12 conditions" in page.locator(".rb2-meter").inner_text(), page.locator(".rb2-meter").inner_text())
    check("'rules used' staat er", "rules used" in page.locator(".rb2-usage").first.inner_text())
    check("de testkaart zegt dat er niets wordt uitgevoerd", "Nothing is saved or run." in page.locator("#rb2-test").inner_text())
    page.locator("[data-fk='mode:enforce']").click()
    check("Enforce zegt wat het doet en wanneer", "30 seconds" in page.locator(".rb2-mode-line").inner_text())
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-summary-title", timeout=8000)
    check("na opslaan zonder naam is de samenvatting zichtbaar", page.locator(".rb2-summary-title").is_visible())
    check("en de fout bij het naamveld", page.locator(".rb2-field", has=page.locator("#rb2-name")).locator(".rb2-err").is_visible())
    page.context.close()

    page = nieuwe_pagina(browser)
    H.reset(rules=[{**H.VOLLE_REGEL, "actions": [{"action": "quarantine_user"}]}])
    open_bouwer(page, "rulebuilder2/1")
    check("het slot op Enforce staat er met reden", page.locator("#rb2-mode-why").is_visible() and "Log only for now" in page.locator("#rb2-mode-why").inner_text())
    page.context.close()

    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Only links", "event_type": "message_create", "run_state": "log_only", "conditions": g("AND", LINK),
                    "actions": [{"action": "notify_owner"}], "else_actions": [{"action": "send_message", "message": "Only links here."}]}])
    open_bouwer(page, "rulebuilder2/1")
    check("de brede filterwaarschuwing staat er zonder tik", page.locator("#rb2-filter-broad").is_visible())
    page.context.close()

    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL], limiet=1)
    open_bouwer(page)
    check("het plafond staat er", page.get_by_text("Maximum rules reached").is_visible())
    page.context.close()

    def budget(route, req):
        if "/rules/usage" in req.url:
            route.fulfill(status=200, content_type="application/json", headers=H._cors(req.headers.get("origin")), body=json.dumps(
                {"used": 2, "limit": 10, "ocr_enabled": True, "ocr_used_today": 3, "ocr_daily_budget": 50}))
            return True
        return False
    page = nieuwe_pagina(browser)
    H.reset()
    open_bouwer(page, onderschep=budget)
    check("staat het afbeeldingsbudget aan, dan wel de regel", "3 of 50 today" in page.locator("#rb2-ocr-budget").inner_text())
    page.context.close()


# De rand van elk bediend element tegen de achtergrond buiten en binnen (WCAG 1.4.11). Uitgeschakeld telt niet mee.
RANDEN = r"""() => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r: d[0], g: d[1], b: d[2], a: d.length > 3 ? d[3] : 1}; };
  const over = (b, o) => ({r: b.r * b.a + o.r * (1 - b.a), g: b.g * b.a + o.g * (1 - b.a), b: b.b * b.a + o.b * (1 - b.a), a: 1});
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bg = (e) => { const l = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { l.push(c); if (c.a >= .999) break; } }
    let k = document.documentElement.getAttribute('data-thema') === 'licht' ? {r: 255, g: 255, b: 255, a: 1} : {r: 0, g: 0, b: 0, a: 1};
    for (let i = l.length - 1; i >= 0; i--) k = over(l[i], k); return k; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const sel = '#sec-content .sec-input, #sec-content .sec-select, #sec-content textarea.sec-input, #sec-content .rb2-ed, #sec-content .rb2-pick-btn, '
    + '#sec-content .rb2-seg, #sec-content .rb2-not, #sec-content .rb2-stepbtn, #sec-content .rb2-card .sec-btn:not(.sec-btn-primary):not(.sec-btn-danger), #sec-content .rb2-more';
  const uit = [];
  for (const e of document.querySelectorAll(sel)) {
    if (!e.getClientRects().length || e.matches(':disabled') || e.getAttribute('aria-disabled') === 'true') continue;
    const s = getComputedStyle(e);
    const buiten = bg(e.parentElement);
    const binnen = over(parse(s.backgroundColor), buiten);
    const rand = over(parse(s.borderTopColor), binnen);
    const r = Math.min(ratio(rand, buiten), ratio(rand, binnen));
    const breed = parseFloat(s.borderTopWidth) >= 1 && s.borderTopStyle !== 'none';
    uit.push({wat: (e.id || e.getAttribute('data-fk') || e.className), r: Math.round(r * 100) / 100, breed});
  }
  return uit;
}"""


def test_randen(browser):
    print("veldranden in licht en donker")
    for thema in ("licht", "donker"):
        for naam, venster in (("computer", COMPUTER), ("telefoon", TELEFOON)):
            page = nieuwe_pagina(browser, venster, thema)
            H.reset(rules=[H.VOLLE_REGEL])
            open_bouwer(page, "rulebuilder2/1", directory=True)
            alles = []
            for weergave in ("rows", "steps", "text"):
                H.kies_weergave(page, weergave)
                if weergave == "text":
                    page.wait_for_selector(".rb2-ok", timeout=8000)
                if weergave == "rows":
                    page.wait_for_selector("#rb2-exc .rb2-pick-btn", timeout=8000)
                    page.locator("[data-fk='flt:add']").click()
                page.mouse.move(0, 0)
                alles += [{**v, "waar": weergave} for v in page.evaluate(RANDEN)]
            zwak = [v for v in alles if v["r"] < 3.0 or not v["breed"]]
            namen = {v["wat"] for v in alles}
            check(f"{thema} {naam}: naam, event, severity, skip en de keuzeknop zijn gemeten",
                  {"rb2-name", "rb2-event", "rb2-severity", "rb2-exc-kind", "rb2-exc-pick", "rb2-expression"} - namen <= {"rb2-expression"}, str(sorted(namen))[:600])
            check(f"{thema} {naam}: alle {len(alles)} randen halen 3:1 (laagste {min(v['r'] for v in alles)})", not zwak, json.dumps(zwak[:6]))
            page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            motoren = {"chromium": pw.chromium.launch(), "webkit": pw.webkit.launch()}
            stappen = []
            for naam, b in motoren.items():
                stappen += [(test_tik, b, naam), (test_toetsenbord, b, naam), (test_alleen_kijken, b, naam)]
            c = motoren["chromium"]
            stappen += [(test_elke_i, c), (test_weg_en_achter_de_i, c), (test_blijft_zichtbaar, c), (test_randen, c), (test_randen, motoren["webkit"])]
            for f, *args in stappen:
                try:
                    f(*args)
                except Exception as e:  # noqa: BLE001
                    FOUTEN.append(f"{f.__name__}: {type(e).__name__}: {str(e)[:400]}")
                    print(f"  FOUT {f.__name__}: {type(e).__name__}: {str(e)[:400]}")
            for b in motoren.values():
                b.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
