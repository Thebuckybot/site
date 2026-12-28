"""Sessie 29 (spoor A): regelbouwer-UX, volgnummers en de keuzelijst voor rollen en kanalen, in Chromium en WebKit.

  * A1: een veld met een operator toont die als tekst; een veld met meer operatoren opent de lijst meteen;
  * A2: een halve rij heeft een waarschuwingsrand, een hint met >= 4,5:1 en aria-invalid; Save zegt "1 row is incomplete"
    en springt erheen;
  * A3: onder de zin "Reads as" staat elke voorwaarde en elke actie op een eigen regel;
  * A4: `number` wordt getoond, zonder `number` een streep en nooit het id; URL's en aanroepen houden `id`;
  * A5: de keuzelijst tegen het contract van GET /api/security/<gid>/directory, met fixtures (ook de grens van 50 items);
  * het testpaneel zegt bij ban, unban en kick dat testen daar nog niet kan.
Elke motor draait bureaublad licht en donker en een telefoon van 390 px (aanraking). SHOTS_DIR=... bewaart beelden.
De registry en de opslag komen van tests/soc_bouwer_server.py; de directory, incidenten en tickets zijn vaste antwoorden.
"""
from __future__ import annotations

import json
import os
import re
import sys
from urllib.parse import parse_qs, urlparse

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
import welcome_previews as WP  # noqa: E402
from soc_bouwer_hulp import GID, g  # noqa: E402
from test_soc_bouwer_webkit import _rgb, contrast  # noqa: E402

FOUTEN: list[str] = []
AANTAL = [0]
SHOTS = os.environ.get("SHOTS_DIR", "")

VENSTERS = {
    "bureau": dict(viewport={"width": 1280, "height": 900}),
    "telefoon": dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2),
}

MOD_A, MOD_B, BOOSTER, WEG = "111111111111111111", "222222222222222222", "333333333333333333", "999999999999999999"
KANAAL = "444444444444444444"
ROLLEN = [
    {"id": BOOSTER, "name": "Server Booster", "position": 2, "managed": True},
    {"id": MOD_A, "name": "Moderator", "position": 5, "managed": False},
    {"id": MOD_B, "name": "Moderator", "position": 4, "managed": False},
]
KANALEN = [{"id": KANAAL, "name": "general", "position": 1, "type": "text"}]


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


def nieuwe_pagina(browser, venster, thema):
    ctx = browser.new_context(reduced_motion="reduce", **VENSTERS[venster])
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    return page


def stuur(route, status, body):
    kop = H._cors(route.request.headers.get("origin"))
    if route.request.method == "OPTIONS":
        route.fulfill(status=204, headers=kop)
    else:
        route.fulfill(status=status, content_type="application/json", headers=kop, body=json.dumps(body))


def directory(page, modus="ok", gezien=None):
    """De directory van het contract. modus: ok | stale | weg (503)."""
    def route_(route):
        q = parse_qs(urlparse(route.request.url).query, keep_blank_values=True)
        kind, zoek = q["kind"][0], q.get("q", [""])[0].lower()
        if gezien is not None and route.request.method == "GET":
            gezien.append((kind, zoek))
        if modus == "weg":
            stuur(route, 503, {"error": "directory_unavailable"})
            return
        items = [i for i in (ROLLEN if kind == "role" else KANALEN) if zoek in i["name"].lower()]
        stuur(route, 200, {"kind": kind, "items": items, "stale": modus == "stale", "as_of": "2026-12-07T20:00:00Z"})
    page.route(re.compile(rf".*/api/security/{GID}/directory\?.*"), route_)


def open_bouwer(page, hash_="rulebuilder2", weergave="rows", modus="ok", gezien_dir=None, **kw):
    H.installeer_routes(page, **kw)
    directory(page, modus, gezien_dir)
    page.goto(f"{H.BASIS}/security.html?guild_id={GID}#{hash_}", wait_until="domcontentloaded")
    page.wait_for_selector("#rb2-view-rows", timeout=20000)
    H.kies_weergave(page, weergave)


def rij(page, i):
    return page.locator(".rb2-root .rb2-row").nth(i)


def voeg_rij(page, veld):
    page.locator(".rb2-root > .rb2-add").get_by_role("button", name="+ Condition").click()
    laatste = page.locator(".rb2-root .rb2-row").last
    if veld:
        laatste.locator(".rb2-c-field select").select_option(label=veld)
    return laatste


def kleur_op(page, selector):
    """(voorgrond, effectieve achtergrond) van een element."""
    fg, lagen = page.eval_on_selector(selector, """e => { const l = []; for (let n = e; n; n = n.parentElement) l.push(getComputedStyle(n).backgroundColor);
        return [getComputedStyle(e).color, l]; }""")
    bg = [255.0, 255.0, 255.0, 1.0]
    for laag in reversed(lagen):
        c = _rgb(laag)
        bg = [c[i] * c[3] + bg[i] * (1 - c[3]) for i in range(3)] + [1.0]
    return _rgb(fg), bg


def past(page, selector):
    return page.eval_on_selector(selector, "e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5; }")


def geen_zijscroll(page):
    return page.evaluate("() => document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def beeld(page, naam, selector=None):
    if not SHOTS:
        return
    os.makedirs(SHOTS, exist_ok=True)
    pad = os.path.join(SHOTS, naam + ".png")
    if selector:
        page.locator(selector).first.screenshot(path=pad)
    else:
        page.screenshot(path=pad)


# ---- A1 + A2 + A3 ------------------------------------------------------------------------------------------
def test_rijen(browser, tag, venster, thema):
    page = nieuwe_pagina(browser, venster, thema)
    H.reset()
    gezien = []
    open_bouwer(page, gezien=gezien)

    r = voeg_rij(page, None)
    check(f"{tag} een net toegevoegde rij is nog niet 'half'", "rb2-half" not in r.get_attribute("class"))
    r.locator(".rb2-c-field select").select_option(label="Activity")
    check(f"{tag} A1 een operator: als tekst, zonder keuzelijst", r.locator(".rb2-c-op select").count() == 0
          and r.locator(".rb2-c-op .rb2-optext").inner_text() == "happens more often than")
    check(f"{tag} A1 en er springt geen lijst open", page.locator(".rb2-opmenu").count() == 0)

    r2 = voeg_rij(page, "Message text")
    menu = page.locator(".rb2-opmenu")
    check(f"{tag} A1 meer operatoren: de lijst staat meteen open", menu.is_visible() and menu.locator("[role=option]").count() >= 3)
    check(f"{tag} A1 de focus staat in de lijst", page.evaluate("() => !!document.activeElement.closest('.rb2-opmenu')"))
    check(f"{tag} A1 de lijst past op het scherm", past(page, ".rb2-opmenu"))

    beeld(page, f"{tag.strip('[]').replace('/', '-')}-operatorlijst", "#rb2-if")

    # half: veld gekozen, nog geen operator
    check(f"{tag} A2 de rij is herkenbaar half", "rb2-half" in r2.get_attribute("class"))
    page.keyboard.press("Escape")
    check(f"{tag} A1 Escape sluit de lijst en zet de focus op de operator", menu.count() == 0 and page.evaluate("() => document.activeElement.id.endsWith('-op')"))
    check(f"{tag} A2 aria-invalid op de operator", r2.locator(".rb2-c-op select").get_attribute("aria-invalid") == "true")
    check(f"{tag} A2 de hint zegt wat er mist", r2.locator(".rb2-halfhint").inner_text() == "Incomplete: choose an operator.")
    fg, bg = kleur_op(page, ".rb2-root .rb2-row:nth-child(2) .rb2-halfhint")
    check(f"{tag} A2 de hint haalt 4,5:1", contrast(fg, bg) >= 4.5, f"{contrast(fg, bg):.2f}")
    rand = r2.evaluate("e => [getComputedStyle(e).outlineColor, getComputedStyle(e).outlineStyle]")
    check(f"{tag} A2 rand in de waarschuwingskleur", rand[1] == "solid" and _rgb(rand[0])[:3] == fg[:3] and contrast(_rgb(rand[0]), bg) >= 3, str(rand))
    beeld(page, f"{tag.strip('[]').replace('/', '-')}-halve-rij", "#rb2-if")

    # kiezen uit de lijst
    r2.locator(".rb2-c-field select").select_option(label="Choose a field…")
    r2.locator(".rb2-c-field select").select_option(label="Message text")
    page.locator(".rb2-opmenu").get_by_role("option", name="matches pattern", exact=True).click()
    check(f"{tag} A1 kiezen in de lijst zet de operator", r2.locator(".rb2-c-op select").input_value() == "content_matches_regex" and page.locator(".rb2-opmenu").count() == 0)
    patroon = r2.locator("[data-fk$=':p:pattern']")
    check(f"{tag} A2 een lege verplichte waarde is ook half", "rb2-half" in r2.get_attribute("class") and patroon.get_attribute("aria-invalid") == "true")
    patroon.fill("nitro")
    check(f"{tag} A2 ingevuld: de markering gaat weg tijdens het typen", "rb2-half" not in r2.get_attribute("class")
          and patroon.get_attribute("aria-invalid") is None and r2.locator(".rb2-halfhint").count() == 0)
    patroon.fill("")

    # Save met precies een halve rij
    rij(page, 0).locator("[data-fk$=':p:limit']").fill("5")
    rij(page, 0).locator("[data-fk$=':p:seconds']").fill("10")
    page.locator("#rb2-name").fill("Half")
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Delete message")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-summary-title", timeout=8000)
    eerste = page.locator(".rb2-summary .rb2-linkbtn").first
    check(f"{tag} A2 Save meldt '1 row is incomplete'", eerste.inner_text() == "1 row is incomplete", eerste.inner_text())
    check(f"{tag} A2 en springt naar die rij", page.evaluate("() => document.activeElement.id.endsWith('-p-pattern')"))
    check(f"{tag} A2 die rij is in beeld", rij(page, 1).evaluate("e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }"))
    check(f"{tag} A2 niets opgeslagen", not H.harnas("/__h/rules")["rules"])

    # A3
    patroon = rij(page, 1).locator("[data-fk$=':p:pattern']")
    patroon.fill("nitro")
    regels = page.locator("#rb2-reads-list li").all_inner_texts()
    check(f"{tag} A3 de groep als kop met elke voorwaarde op een eigen regel", len(regels) == 4 and regels[0].startswith("All of these:")
          and "Activity happens more often than 5" in regels[1] and "matches pattern “nitro”" in regels[2] and regels[3] == "delete message", str(regels))
    zin = page.locator("#rb2-reads").inner_text()
    check(f"{tag} A3 de lijst zegt wat de zin zegt", all(x in zin for x in regels[1:]), zin)
    check(f"{tag} geen zijwaartse scroll", geen_zijscroll(page))
    beeld(page, f"{tag.strip('[]').replace('/', '-')}-reads-as", ".rb2-o3")
    check(f"{tag} geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_toetsenbord_op_het_veld(browser, tag):
    page = nieuwe_pagina(browser, "bureau", "donker")
    H.reset()
    open_bouwer(page)
    r = voeg_rij(page, None)
    veld = r.locator(".rb2-c-field select")
    veld.focus()
    # WebKit verandert een gesloten select niet met pijltjes; het event zoals een bladerende toets het geeft:
    veld.dispatch_event("keydown", {"key": "ArrowDown"})
    veld.select_option(label="Message text")
    check(f"{tag} A1 bladeren met pijltjes opent geen lijst (de focus blijft op het veld)", page.locator(".rb2-opmenu").count() == 0
          and page.evaluate("() => document.activeElement.id.endsWith('-field')"))
    page.keyboard.press("Enter")
    check(f"{tag} A1 Enter opent hem dan", page.locator(".rb2-opmenu").is_visible())
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    check(f"{tag} A1 pijl en Enter kiezen een operator", rij(page, 0).locator(".rb2-c-op select").input_value() != "" and page.locator(".rb2-opmenu").count() == 0)
    page.context.close()


# ---- A5 ----------------------------------------------------------------------------------------------------
# Not the "channel to skip" picker under the exceptions.
KNOP = "button.rb2-pick-btn:not(#rb2-exc-pick)"
ROLREGEL = {"name": "Rol", "event_type": "message_create", "run_state": "log_only",
            "conditions": g("AND", {"type": "user_has_role", "role_id": WEG}), "actions": [{"action": "delete_message"}]}


def test_keuzelijst(browser, tag, venster, thema):
    page = nieuwe_pagina(browser, venster, thema)
    touch = venster == "telefoon"
    H.reset(rules=[ROLREGEL])
    gezien, dir_gezien = [], []
    open_bouwer(page, "rulebuilder2/1", gezien=gezien, gezien_dir=dir_gezien)
    knop = page.locator(KNOP)
    knop.wait_for(timeout=8000)
    warn = page.locator(".rb2-pick-warn")
    check(f"{tag} A5 een verdwenen rol geeft een waarschuwing", warn.inner_text() == "Warning: this role no longer exists on this server.")
    fg, bg = kleur_op(page, ".rb2-pick-warn")
    check(f"{tag} A5 de waarschuwing is geel/amber en haalt 4,5:1", fg[0] > fg[2] and fg[1] > fg[2] and contrast(fg, bg) >= 4.5, f"{fg} {contrast(fg, bg):.2f}")
    check(f"{tag} A5 en blokkeert niets (geen aria-invalid, niet half)", knop.get_attribute("aria-invalid") is None and page.locator(".rb2-half").count() == 0)
    page.locator("#rb2-save").click()
    page.wait_for_selector(".sec-toast", timeout=8000)
    check(f"{tag} A5 opslaan met het verdwenen id lukt", any(m == "PUT" and b["conditions"]["conditions"][0]["role_id"] == WEG for m, _, b in gezien), str(gezien[-3:]))

    page.wait_for_selector(KNOP, timeout=8000)
    knop.tap() if touch else knop.click()
    opties = page.locator(".rb2-pick-list [role=option]")
    namen = page.locator(".rb2-pick-list .rb2-pick-name").all_inner_texts()
    check(f"{tag} A5 hoogste rol eerst, gelijke namen apart", namen == ["Moderator", "Moderator", "Server Booster"], str(namen))
    check(f"{tag} A5 elk met een klein id", page.locator(".rb2-pick-list .rb2-pick-id").all_inner_texts() == [MOD_A, MOD_B, BOOSTER])
    check(f"{tag} A5 de lijst past op het scherm", past(page, ".rb2-pick-pop"))
    check(f"{tag} A5 de focus staat in het zoekveld", page.evaluate("() => document.activeElement.classList.contains('rb2-pick-search')"))
    beeld(page, f"{tag.strip('[]').replace('/', '-')}-keuzelijst")
    opties.nth(1).tap() if touch else opties.nth(1).click()
    check(f"{tag} A5 de tweede 'Moderator' is apart te kiezen", knop.get_attribute("data-value") == MOD_B and warn.count() == 0)

    knop.focus()
    page.keyboard.press("ArrowDown")
    page.keyboard.type("boost")
    check(f"{tag} A5 zoeken op naam", opties.count() == 1)
    page.wait_for_timeout(400)
    check(f"{tag} A5 de zoektekst gaat als q naar de server", ("role", "boost") in dir_gezien, str(dir_gezien))
    page.keyboard.press("Escape")
    check(f"{tag} A5 Escape sluit, de waarde blijft, de focus terug", page.locator(".rb2-pick-pop").count() == 0 and knop.get_attribute("data-value") == MOD_B
          and page.evaluate("() => document.activeElement.classList.contains('rb2-pick-btn')"))
    page.keyboard.press("Enter")
    page.keyboard.type(MOD_A[:6])
    page.keyboard.press("Enter")
    check(f"{tag} A5 zoeken op id en kiezen met Enter", knop.get_attribute("data-value") == MOD_A)
    knop.click()
    page.locator("#rb2-name").click()
    check(f"{tag} A5 een klik ernaast sluit", page.locator(".rb2-pick-pop").count() == 0)
    check(f"{tag} A5 de zin houdt het id", MOD_A in page.locator("#rb2-reads").inner_text())

    H.kies_weergave(page, "steps")
    page.locator("[data-fk='step:1']").click()
    stapknop = page.locator(".rb2-sline button.rb2-pick-btn")
    check(f"{tag} A5 dezelfde keuzelijst in Steps", stapknop.get_attribute("data-value") == MOD_A)
    stapknop.click()
    check(f"{tag} A5 en daar past hij ook", past(page, ".rb2-pick-pop"))
    page.locator(".rb2-pick-list [role=option]").nth(2).click()
    check(f"{tag} A5 kiezen in Steps", stapknop.get_attribute("data-value") == BOOSTER)
    check(f"{tag} geen zijwaartse scroll", geen_zijscroll(page))
    check(f"{tag} geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_steps_halve_regel(browser, tag):
    page = nieuwe_pagina(browser, "telefoon", "licht")
    H.reset()
    open_bouwer(page, weergave="steps")
    page.locator("[data-fk='step:1']").click()
    page.select_option("#rb2-more", label="Message text matches pattern")
    zin = page.locator(".rb2-sline").first
    veld = zin.locator("[data-fk$=':p:pattern']")
    check(f"{tag} A2 Steps: halve regel met aria-invalid en hint", "rb2-half" in zin.get_attribute("class") and veld.get_attribute("aria-invalid") == "true"
          and zin.locator(".rb2-halfhint").inner_text() == "Incomplete: fill in pattern.")
    fg, bg = kleur_op(page, ".rb2-sline .rb2-halfhint")
    check(f"{tag} A2 Steps: de hint haalt 4,5:1", contrast(fg, bg) >= 4.5, f"{contrast(fg, bg):.2f}")
    veld.fill("nitro")
    check(f"{tag} A2 Steps: ingevuld is niet half", "rb2-half" not in zin.get_attribute("class"))
    page.context.close()


def test_terugval_en_kanaal(browser, tag):
    for modus, woord in (("weg", "not available"), ("stale", "out of date")):
        page = nieuwe_pagina(browser, "bureau", "licht")
        H.reset(rules=[ROLREGEL])
        open_bouwer(page, "rulebuilder2/1", modus=modus)
        page.wait_for_selector(".rb2-pick-why", timeout=8000)
        veld = page.locator(".rb2-pick input:not(#rb2-exc-pick)")
        check(f"{tag} A5 {modus}: een plakveld met het opgeslagen id en een uitleg", veld.input_value() == WEG
              and woord in page.locator(".rb2-pick:not(:has(#rb2-exc-pick)) .rb2-pick-why").inner_text() and page.locator(".rb2-pick-warn").count() == 0)
        veld.fill(MOD_B)
        check(f"{tag} A5 {modus}: plakken werkt", MOD_B in page.locator("#rb2-reads").inner_text())
        page.context.close()

    page = nieuwe_pagina(browser, "bureau", "donker")
    H.reset()
    open_bouwer(page)
    r = voeg_rij(page, "Channel")
    knop = r.locator(KNOP)
    knop.wait_for(timeout=8000)
    check(f"{tag} A2 een kanaal dat nog niet gekozen is: aria-invalid en een hint", knop.get_attribute("aria-invalid") == "true"
          and r.locator(".rb2-halfhint").inner_text() == "Incomplete: choose a channel.")
    knop.click()
    check(f"{tag} A5 kanaal met # en soort", page.locator(".rb2-pick-list .rb2-pick-name").all_inner_texts() == ["#general"]
          and page.locator(".rb2-pick-meta").all_inner_texts() == ["text"])
    page.locator(".rb2-pick-list [role=option]").first.click()
    check(f"{tag} A5 kanaal gekozen, markering weg", knop.get_attribute("data-value") == KANAAL and knop.get_attribute("aria-invalid") is None)
    page.context.close()


def test_volle_pagina(browser, tag):
    """De backend geeft hooguit 50 items: een id daarbuiten is niet 'verdwenen', en q vindt het op naam."""
    veel = [{"id": str(500000000000000000 + i), "name": f"role{i:02d}", "position": 100 - i, "managed": False} for i in range(60)]
    page = nieuwe_pagina(browser, "bureau", "donker")
    H.reset(rules=[ROLREGEL])
    open_bouwer(page, "rulebuilder2/1")

    def vol(route):
        zoek = parse_qs(urlparse(route.request.url).query, keep_blank_values=True).get("q", [""])[0].lower()
        stuur(route, 200, {"kind": "role", "items": [i for i in veel if zoek in i["name"]][:50], "stale": False, "as_of": "2026-12-07T20:00:00+00:00"})
    page.route(re.compile(rf".*/api/security/{GID}/directory\?.*"), vol)
    page.reload(wait_until="domcontentloaded")
    knop = page.locator(KNOP)
    knop.wait_for(timeout=20000)
    check(f"{tag} A5 volle pagina: geen 'no longer exists'", page.locator(".rb2-pick-warn").count() == 0
          and "not among the first 50" in page.locator(".rb2-pick:not(:has(#rb2-exc-pick)) .rb2-pick-why").inner_text())
    knop.click()
    check(f"{tag} A5 volle pagina: de lijst zegt dat er meer is", page.locator(".rb2-pick-note").inner_text() == "Showing the first 50. Type a name to find others.")
    page.keyboard.type("role55")
    page.locator(".rb2-pick-list [role=option]").first.wait_for(timeout=8000)
    page.keyboard.press("Enter")
    check(f"{tag} A5 volle pagina: zoeken haalt een rol buiten de eerste 50 op", knop.get_attribute("data-value") == veel[55]["id"]
          and knop.locator(".rb2-pick-name").inner_text() == "role55")
    page.context.close()


# ---- testpaneel ------------------------------------------------------------------------------------------------
def test_testpaneel(browser, tag):
    page = nieuwe_pagina(browser, "telefoon", "licht")
    H.reset()
    gezien = []
    open_bouwer(page, gezien=gezien)
    paneel = page.locator("#rb2-test")
    for waarde, label in (("member_ban", "banned"), ("member_unban", "unbanned"), ("member_kick", "kicked")):
        page.select_option("#rb2-event", waarde)
        tekst = paneel.inner_text()
        check(f"{tag} testpaneel {waarde}: zegt dat testen nog niet kan, zonder invoer of knop",
              "Testing is not possible yet" in tekst and label in tekst.lower() and paneel.locator("input, textarea, #rb2-run-test").count() == 0, tekst)
    H.kies_weergave(page, "steps")
    page.locator("[data-fk='step:3']").click()
    check(f"{tag} testpaneel: dezelfde melding in de stap Test", paneel.locator(".rb2-test-off").is_visible())
    H.kies_weergave(page, "rows")
    page.select_option("#rb2-event", "message_create")
    check(f"{tag} testpaneel: bij een bericht weer gewoon te testen", paneel.locator("#rb2-run-test").count() == 1 and paneel.locator(".rb2-test-off").count() == 0)
    check(f"{tag} testpaneel: niets naar /rules/test gestuurd", not any("/rules/test" in str(x) for x in gezien), str(gezien[-3:]))
    check(f"{tag} geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


# ---- A4 ----------------------------------------------------------------------------------------------------
def incident(i, nummer):
    d = {"id": i, "event_type": "message_create", "module_key": "anti_spam", "severity": 3, "actor_id": MOD_A, "details": {}, "created_at": "2026-12-04T10:00:00",
         "rule": None, "dry_run": False, "reason": "x", "conditions": [], "actions": [], "actions_kind": "unknown"}
    if nummer is not None:
        d["number"] = nummer
    return d


def test_nummers(browser, tag):
    items = [incident(9041, 12), incident(9040, None)]
    page = nieuwe_pagina(browser, "bureau", "donker")
    H.installeer_routes(page)
    paden = []

    def incidenten(route):
        pad = urlparse(route.request.url).path
        paden.append(pad)
        stuur(route, 200, {"ok": True, "data": items[0] if pad.endswith("/9041") else {"items": items}})
    page.route(re.compile(rf".*/api/security/{GID}/incidents.*"), incidenten)
    page.route(re.compile(rf".*/api/security/soc/{GID}/incidents.*"), lambda route: stuur(route, 200, items))

    page.goto(f"{H.BASIS}/security.html?guild_id={GID}#incidents", wait_until="domcontentloaded")
    page.wait_for_selector("tr.inc-row", timeout=15000)
    cellen = page.locator("tr.inc-row td:first-child").all_inner_texts()
    check(f"{tag} A4 lijst: number, anders een streep (nooit het id)", cellen == ["12", "-"], str(cellen))
    page.locator("tr.inc-row").first.click()
    page.wait_for_selector(".inc-dl", timeout=8000)
    check(f"{tag} A4 detailkop: #12", page.locator("#inc-d-title").inner_text() == "Incident #12")
    check(f"{tag} A4 de aanroep blijft op id", f"/api/security/{GID}/incidents/9041" in paden, str(paden))
    for hash_ in ("soc", "liveevents"):
        page.goto(f"{H.BASIS}/security.html?guild_id={GID}#{hash_}", wait_until="domcontentloaded")
        page.wait_for_selector("#sec-content table tbody tr", timeout=15000)
        cellen = page.locator("#sec-content table tbody tr td:first-child").all_inner_texts()
        check(f"{tag} A4 {hash_}: dezelfde nummers", cellen == ["12", "-"], str(cellen))
    page.context.close()

    for ticket, verwacht in (({"id": 901, "number": 12}, "Ticket #12"), ({"id": 901}, "Ticket -")):
        page = nieuwe_pagina(browser, "bureau", "donker")
        H.installeer_routes(page)
        gevraagd = []

        def transcript(route, request, t=ticket):
            gevraagd.append(urlparse(request.url).path)
            stuur(route, 200, {"ok": True, "data": {"ticket": t, "messages": [], "view": "owner"}})
        page.route("**/api/tickets/transcripts/*", transcript)
        page.goto(f"{H.BASIS}/transcript.html?id=901", wait_until="domcontentloaded")
        page.wait_for_selector(".tr-head h1", timeout=15000)
        check(f"{tag} A4 transcript: kop en tabtitel '{verwacht}'", page.locator(".tr-head h1").inner_text() == verwacht and page.title() == f"{verwacht} · Bucky", page.title())
        check(f"{tag} A4 transcript wordt op id opgehaald", "/api/tickets/transcripts/901" in gevraagd, str(gevraagd))
        page.context.close()

    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.add_init_script("localStorage.setItem('bucky_active_guild', JSON.stringify({id: '%s', name: 'Bucky HQ', icon: null}));" % WP.GID)
    WP.stub(page, WP.welcome_antwoord("welcome", {"v": 1, "accent": 0x5865F2, "blocks": []}))
    data = {"settings": {"enabled": True, "max_open_tickets": 3, "close_delay": 10}, "types": [], "channels": [], "roles": [],
            "open": [{"id": 901, "number": 12, "type": "support", "owner_id": MOD_A}, {"id": 902, "type": "bug", "owner_id": MOD_B}]}
    page.route(f"**/api/server/{WP.GID}/tickets", lambda r: WP.antwoord(r, data))
    page.goto(f"{H.BASIS}/server.html?guild_id={WP.GID}#tickets", wait_until="domcontentloaded")
    page.wait_for_selector("text=Open tickets", timeout=15000)
    page.wait_for_selector(".sec-table tbody tr", timeout=8000)
    cellen = page.locator(".sec-table tbody tr td:first-child").all_inner_texts()
    check(f"{tag} A4 open tickets: #12 en een streep", cellen == ["#12", "-"], str(cellen))
    page.close()


def main():
    motoren = (sys.argv[1:] or ["chromium", "webkit"])
    H.start_servers()
    try:
        with sync_playwright() as p:
            for motor in motoren:
                browser = getattr(p, motor).launch()
                for venster in ("bureau", "telefoon"):
                    for thema in ("donker", "licht"):
                        tag = f"[{motor}/{venster}/{thema}]"
                        for test in (test_rijen, test_keuzelijst):
                            print(f"\n== {test.__name__} {tag}")
                            try:
                                test(browser, tag, venster, thema)
                            except Exception as e:                       # een kapotte stap mag de rest niet verbergen
                                check(f"{tag} {test.__name__}", False, f"{type(e).__name__}: {e}"[:1500])
                for test in (test_toetsenbord_op_het_veld, test_steps_halve_regel, test_terugval_en_kanaal, test_volle_pagina, test_testpaneel, test_nummers):
                    print(f"\n== {test.__name__} [{motor}]")
                    try:
                        test(browser, f"[{motor}]")
                    except Exception as e:
                        check(f"[{motor}] {test.__name__}", False, f"{type(e).__name__}: {e}"[:1500])
                browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    return 1 if FOUTEN else 0


if __name__ == "__main__":
    sys.exit(main())
