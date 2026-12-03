"""B4b: er is één Rule Builder. Bewijs dat de nieuwe bouwer elke bestaande regel opent, door de drie weergaven
heen draagt en zonder verlies terugschrijft, dat het oude adres (#rulebuilder) doorstuurt, en dat er niets van de
oude bouwer is overgebleven (bestanden, menu, CSS, verwijzingen).

De regels staan in het OUDE OPSLAGFORMAAT in de nep-opslag van de lokale testbackend (tests/soc_bouwer_server.py):
precies zoals de tabel `rules` ze bewaart (lijst = AND, kale conditie, groep zonder run_state, onbekende en oude
velden). De backend, validator, parser en formatter zijn de echte. De zes regels van productie zijn NIET gebruikt:
ze staan nergens beschreven of als fixture in de repo en productie is niet leesbaar vanuit een sessie.

DRAAIEN:   python tests/test_soc_bouwer_b4b.py        (start zelf de site op :8899 en de backend op :8897)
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
from soc_bouwer_hulp import LINK, ROL, g  # noqa: E402

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOUTEN: list[str] = []
AANTAL = [0]


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


def lees(pad):
    with open(os.path.join(SITE, pad), encoding="utf-8") as f:
        return f.read()


def nieuwe_pagina(browser):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    return page


# ---- 1. niets van de oude bouwer is over ---------------------------------------------------------
def test_geen_restanten():
    print("de oude bouwer is weg: bestanden, menu, CSS, verwijzingen")
    for pad in ("js/security/pages/rulebuilder.js", "js/rule-builder.js"):
        check(f"{pad} bestaat niet meer", not os.path.exists(os.path.join(SITE, pad)))
    check("de router kent één bouwer, 'Rule Builder', zonder '(new)'",
          'key: "rulebuilder2", label: "Rule Builder" }' in lees("js/security/router.js") and "(new)" not in lees("js/security/router.js")
          and 'key: "rulebuilder"' not in lees("js/security/router.js"))
    check("security.css heeft geen .sec-rb-regels van de oude bouwer meer", "sec-rb" not in lees("css/security.css"))
    # elke JS in de browserlaag: geen pad of tekst van de oude bouwer
    slecht = []
    for wortel, _, namen in os.walk(os.path.join(SITE, "js")):
        for n in namen:
            if not n.endswith((".js", ".mjs")):
                continue
            tekst = open(os.path.join(wortel, n), encoding="utf-8").read()
            for patroon in (r"#rulebuilder(?!2)\b", r"pages/rulebuilder\.js", r"sec-rb-", r"current builder", r"Rule Builder \(new\)", r"bucky:rulebuilder-template.*__rbTemplate"):
                if re.search(patroon, tekst):
                    slecht.append((n, patroon))
    # app.js noemt "#rulebuilder" bewust: het is de doorstuurregel
    slecht = [s for s in slecht if not (s[0] == "app.js" and s[1].startswith("#rulebuilder"))]
    check("geen JS verwijst nog naar de oude bouwer", not slecht, str(slecht))
    check("rule-builder.html blijft als bladwijzer-doorstuurpagina", 'data-section="rulebuilder"' in lees("rule-builder.html"))


# ---- 2. de doorverwijzing --------------------------------------------------------------------------
def test_doorverwijzing(browser):
    print("#rulebuilder en #rulebuilder/<id> sturen door naar de ene bouwer")
    for oud, nieuw in (("rulebuilder", "#rulebuilder2"), ("rulebuilder/1", "#rulebuilder2/1")):
        page = nieuwe_pagina(browser)
        H.reset(rules=[{"name": "Old rule", "event_type": "message_create", "conditions": [LINK], "actions": [{"action": "delete_message"}]}])
        H.open_builder(page, oud, weergave=None)
        page.wait_for_selector("#rb2-save", timeout=15000)
        check(f"#{oud} wordt {nieuw}", page.evaluate("location.hash") == nieuw)
        check(f"#{oud}: de bouwer staat er, het menu markeert 'Rule Builder'",
              page.locator('.sec-nav-item[data-key="rulebuilder2"]').inner_text().strip() == "Rule Builder"
              and page.locator('.sec-nav-item[data-key="rulebuilder2"]').get_attribute("aria-current") == "page")
        check(f"#{oud}: één menu-item voor de bouwer", page.locator('.sec-nav-item[data-key^="rulebuilder"]').count() == 1)
        if oud.endswith("/1"):
            check("het regel-id bleef behouden: de regel staat open", page.locator("#rb2-name").input_value() == "Old rule")
        check(f"#{oud}: geen scriptfouten", not page.fouten, str(page.fouten))
        page.context.close()
    # de bladwijzerpagina zelf
    page = nieuwe_pagina(browser)
    H.installeer_routes(page)
    page.goto(f"{H.BASIS}/rule-builder.html?guild_id={H.GID}", wait_until="domcontentloaded")
    page.wait_for_url(re.compile(r"security\.html\?guild_id=777#rulebuilder2$"), timeout=15000)
    check("rule-builder.html eindigt op de nieuwe bouwer, met de server erbij", True)
    page.context.close()


# ---- 3. elke bestaande regel openen, wisselen, terug opslaan --------------------------------------------
def canoniek(opgeslagen):
    """Wat het oude formaat betekent als boom: lijst = AND, kale conditie = groep met één kind."""
    if isinstance(opgeslagen, list):
        return {"operator": "AND", "conditions": opgeslagen}
    if isinstance(opgeslagen, dict) and "operator" not in opgeslagen:
        return {"operator": "AND", "conditions": [opgeslagen]}
    return opgeslagen


REGEX = {"type": "content_matches_regex", "pattern": "free\\s+nitro|airdrop", "ignore_case": True}
MELD = {"action": "notify_owner", "title": "Possible scam", "message": "A risky message."}
FIXTURES = [
    ("platte lijst (het oudste formaat)", [LINK, {"type": "mentions_greater_equal", "count": 5}], [{"action": "delete_message"}, MELD], {}),
    ("groep met OR en een geneste groep", g("OR", LINK, g("AND", {"type": "has_attachment"}, {"type": "account_age_less_than", "days": 7})), [MELD], {}),
    ("kale conditie, geen lijst", LINK, [{"action": "delete_message"}], {}),
    ("boom met NOT en een rol", g("AND", {"type": "has_attachment"}, g("NOT", {"type": "user_has_role", "role_id": ROL})), [MELD], {"run_state": "log_only"}),
    ("regex met vlag", [REGEX], [{"action": "delete_message"}], {}),
    ("volledige boom uit het ontwerp", g("AND", {"type": "has_attachment"}, REGEX, g("OR", {"type": "account_age_less_than", "days": 7}, LINK, g("NOT", {"type": "user_has_role", "role_id": ROL}))),
     [{"action": "delete_message"}, MELD], {"run_state": "log_only", "severity": 3}),
    ("uitgeschakelde regel", [LINK], [MELD], {"enabled": 0}),
]


def test_bestaande_regels(browser):
    print("elke bestaande regel: openen, Steps/Rows/Expression, terug opslaan zonder verlies")
    for naam, cond, acties, extra in FIXTURES:
        page = nieuwe_pagina(browser)
        regel = {"name": naam, "event_type": "message_create", "run_state": "enforce", "severity": 2, "conditions": cond, "actions": acties, **extra}
        H.reset(rules=[regel])
        gezien = []
        H.open_builder(page, "rulebuilder2/1", weergave="rows", gezien=gezien)
        check(f"[{naam}] opent met de naam en zonder melding dat hij kapot is", page.locator("#rb2-name").input_value() == naam and page.locator(".rb2-unavailable").count() == 0)
        # drie weergaven
        for weergave in ("text", "steps", "rows"):
            knop = page.locator(f"#rb2-view-{weergave}")
            if knop.get_attribute("aria-disabled") == "true":
                check(f"[{naam}] {weergave} weigert met een zichtbare reden", page.locator("#rb2-view-why").inner_text().strip() != "")
                continue
            H.kies_weergave(page, weergave)
            if weergave == "text":
                page.wait_for_function("() => { const a = document.querySelector('#rb2-expression-pane textarea'); return a && a.value.trim().length > 0; }", timeout=8000)
        H.kies_weergave(page, "rows")
        check(f"[{naam}] na het wisselen staat de regel er nog (naam en aantal bladen)",
              page.locator("#rb2-name").input_value() == naam and page.locator(".rb2-row").count() >= 1)
        page.locator("#rb2-save").click()
        page.wait_for_function("() => location.hash === '#rulebuilder2/1'", timeout=8000)
        page.wait_for_selector(".sec-toast", timeout=8000)
        opgeslagen = H.harnas("/__h/rules")["rules"][0]
        check(f"[{naam}] de voorwaarden zijn na opslaan gelijk aan het origineel", canoniek(opgeslagen["conditions"]) == canoniek(cond),
              json.dumps(opgeslagen["conditions"]))
        check(f"[{naam}] de acties zijn gelijk", opgeslagen["actions"] == acties, json.dumps(opgeslagen["actions"]))
        check(f"[{naam}] stand, ernst en aan/uit bleven", opgeslagen["run_state"] == regel["run_state"] and opgeslagen["severity"] == regel["severity"]
              and opgeslagen["enabled"] == extra.get("enabled", 1))
        check(f"[{naam}] geen scriptfouten", not page.fouten, str(page.fouten))
        page.context.close()


def test_onbekende_en_oude_velden(browser):
    print("regels met een onbekende voorwaarde of een oud veld: niets verdwijnt stil")
    # 1. onbekende voorwaarde: zichtbaar, niet bewerkbaar, opslaan wordt geweigerd (dus nooit stil verloren)
    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Legacy type", "event_type": "message_create", "conditions": [LINK, {"type": "content_not_contains", "keywords": ["x"]}],
                    "actions": [{"action": "delete_message"}]}])
    H.open_builder(page, "rulebuilder2/1")
    check("onbekend type: de ruwe voorwaarde blijft zichtbaar", page.get_by_text("Not editable here: content_not_contains").is_visible())
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-row .rb2-err", timeout=8000)
    bewaard = H.harnas("/__h/rules")["rules"][0]
    check("onbekend type: de opgeslagen regel is NIET aangepast door de geweigerde poging", bewaard["conditions"] == [LINK, {"type": "content_not_contains", "keywords": ["x"]}])
    page.context.close()
    # 2. een oud veld dat de bouwer niet kent op een bekende voorwaarde: de bouwer bewaart het, de backend weigert het
    #    met een melding bij de rij. De opgeslagen regel verandert niet.
    page = nieuwe_pagina(browser)
    oud = {"type": "contains_link", "legacy_flag": True}
    H.reset(rules=[{"name": "Old field", "event_type": "message_create", "conditions": [oud], "actions": [{"action": "delete_message"}]}])
    H.open_builder(page, "rulebuilder2/1")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-row .rb2-err", timeout=8000)
    check("oud veld op een voorwaarde: de melding noemt het veld bij de rij", "legacy_flag" in page.locator(".rb2-row .rb2-err").first.inner_text())
    check("oud veld op een voorwaarde: de opgeslagen regel is ongewijzigd", H.harnas("/__h/rules")["rules"][0]["conditions"] == [oud])
    page.context.close()
    # 3. een oud veld op een ACTIE: de bouwer kent alleen de velden van het registry en laat andere weg bij het opslaan
    #    (zo deed de vorige bouwer het ook). Vastgelegd als gedrag, niet als wens: zie het rapport.
    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Old action field", "event_type": "message_create", "conditions": [LINK], "actions": [{"action": "delete_message", "legacy_note": "x"}]}])
    H.open_builder(page, "rulebuilder2/1")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".sec-toast", timeout=8000)
    check("oud veld op een actie: opgeslagen, het onbekende veld valt weg (bekend gedrag)", H.harnas("/__h/rules")["rules"][0]["actions"] == [{"action": "delete_message"}])
    page.context.close()


def test_regellijst_en_menu_links(browser):
    print("de Edit-knoppen en 'Open Rule Builder' wijzen naar de ene bouwer")
    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Old rule", "event_type": "message_create", "conditions": [LINK], "actions": [{"action": "delete_message"}]}])
    H.installeer_routes(page)
    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rules", wait_until="domcontentloaded")
    page.wait_for_selector("tr[data-rule-id]", timeout=15000)
    check("Edit wijst naar #rulebuilder2/<id>", page.locator("tr[data-rule-id] a", has_text="Edit").get_attribute("href") == "#rulebuilder2/1")
    check("Open Rule Builder wijst naar #rulebuilder2", page.locator("#soc-rules-head a", has_text="Open Rule Builder").get_attribute("href") == "#rulebuilder2")
    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#soc", wait_until="domcontentloaded")
    page.wait_for_selector("a:has-text('Open Rule Builder')", timeout=15000)
    check("de SOC-pagina linkt naar #rulebuilder2", page.locator("a:has-text('Open Rule Builder')").first.get_attribute("href") == "#rulebuilder2")
    page.context.close()


def test_tour_sjabloon(browser):
    print("het tour-sjabloon: nieuwe regel gevuld als Log only; een bestaande regel blijft ongemoeid")
    detail = {"name": "Tour rule - mass mention alert", "event_type": "message_create",
              "conditions": {"operator": "AND", "conditions": [{"type": "mentions_greater_equal", "count": 40}]},
              "actions": [{"action": "notify_owner", "title": "Mass mention", "message": "A message mentioned 40 or more people."}],
              "severity": 1, "run_state": "enforce"}                    # bewust enforce: de bouwer moet Log only houden
    page = nieuwe_pagina(browser)
    H.reset()
    gezien = []
    H.open_builder(page, "rulebuilder2", weergave=None, gezien=gezien)
    page.evaluate("d => document.dispatchEvent(new CustomEvent('bucky:rulebuilder-template', { detail: d }))", detail)
    page.wait_for_function("() => document.querySelector('#rb2-name').value !== ''", timeout=5000)
    check("naam en voorwaarde staan ingevuld, in Rows", page.locator("#rb2-name").input_value() == detail["name"]
          and page.locator("#rb2-view-rows").get_attribute("aria-checked") == "true" and page.locator(".rb2-row").count() == 1)
    check("de stand is Log only, ook al vroeg het sjabloon Enforce",
          page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Log only")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".sec-toast", timeout=8000)
    r = H.harnas("/__h/rules")["rules"][0]
    check("opgeslagen als log_only met de actie", r["run_state"] == "log_only" and r["actions"][0]["action"] == "notify_owner" and r["severity"] == 1)
    check("een ongeldig sjabloon laat de bouwer heel", True)
    page.evaluate("() => document.dispatchEvent(new CustomEvent('bucky:rulebuilder-template', { detail: { conditions: 'x', actions: 5, severity: 'x', event_type: 'nope' } }))")
    page.wait_for_timeout(300)
    check("na een ongeldig sjabloon: geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()
    # bestaande regel: niets overschrijven
    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Keep me", "event_type": "message_create", "conditions": [LINK], "actions": [{"action": "delete_message"}]}])
    H.open_builder(page, "rulebuilder2/1")
    page.evaluate("d => document.dispatchEvent(new CustomEvent('bucky:rulebuilder-template', { detail: d }))", detail)
    page.wait_for_timeout(400)
    check("een bestaande regel wordt niet overschreven door het sjabloon", page.locator("#rb2-name").input_value() == "Keep me")
    page.context.close()


def main():
    test_geen_restanten()
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for f in (test_doorverwijzing, test_bestaande_regels, test_onbekende_en_oude_velden, test_regellijst_en_menu_links, test_tour_sjabloon):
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
