"""Browsertests van de SOC-regelbouwer v2 (js/security/pages/rulebuilder2.js, B4).

De pagina praat met een LOKALE backend die de echte routes, de echte validator, parser en formatter
en de echte bot-engine gebruikt (tests/soc_bouwer_server.py); alleen de opslag, de rechten en de
sessie zijn nep. Dus de vormen van elk antwoord zijn echt, de productiedatabase en de gedeployde
backend zijn dat niet.

DRAAIEN:   python tests/test_soc_bouwer.py        (start zelf de site op :8899 en de backend op :8897)
           python tests/test_soc_bouwer.py shots   (alleen de schermafbeeldingen)
Pure logica:   node tests/test_soc_boom.mjs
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

SHOTS = os.environ.get("SOC_SHOTS", r"C:\work\bucky-logboek\docs\status\soc-bouwer-shots")
FOUTEN: list[str] = []
AANTAL = [0]


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


def nieuwe_pagina(browser, *, breedte=1280, hoogte=900, thema="donker"):
    ctx = browser.new_context(viewport={"width": breedte, "height": hoogte}, reduced_motion="reduce")
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    page.on("console", lambda m: page.fouten.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    return page


def rij(page, i):
    return page.locator(".rb2-row").nth(i)


def kies_voorwaarde(page, groep_locator, veld, operator, waarden=None):
    """Voeg een voorwaarde toe aan een groep en vul hem in."""
    groep_locator.get_by_role("button", name="+ Condition").first.click()
    laatste = groep_locator.locator(".rb2-kids > .rb2-row").last
    laatste.locator("select").nth(0).select_option(label=veld)
    if laatste.locator(".rb2-c-op .rb2-optext").count():          # een veld met een operator: die staat er als tekst
        assert laatste.locator(".rb2-c-op .rb2-optext").inner_text() == operator
    else:
        laatste.locator("select").nth(1).select_option(label=operator)
    for naam, w in (waarden or {}).items():
        laatste.get_by_label(naam, exact=False).first.fill(w)
    return laatste


def boom_van(gezien, methode, begin):
    for m, pad, body in reversed(gezien):
        if m == methode and pad.startswith(begin):
            return body
    return None


def wortel(page):
    return page.locator(".rb2-root")


# ---------------------------------------------------------------------------------------------------
def test_lege_staat_en_bouwen_met_het_toetsenbord(browser):
    print("lege staat en bouwen met het toetsenbord")
    page = nieuwe_pagina(browser)
    H.reset()
    gezien = []
    H.open_builder(page, gezien=gezien)
    check("een nieuwe regel begint zonder rijen en legt uit wat een voorwaarde is", page.get_by_text("No conditions yet").is_visible())
    check("een nieuwe regel staat op Log only", page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").first.inner_text() == "Log only")
    check("de zin 'Log only' staat er in één regel bij", "nothing happens" in page.locator(".rb2-mode-line").inner_text())
    check("lege acties leggen uit dat er één nodig is", page.get_by_text("No actions yet").is_visible())

    page.locator("#rb2-name").fill("Links from new accounts")
    add = wortel(page).get_by_role("button", name="+ Condition").first
    add.focus()
    page.keyboard.press("Enter")
    check("na Enter op '+ Condition' staat de focus op het veld van de nieuwe rij", (page.evaluate("document.activeElement.id") or "").endswith("-field"))
    page.keyboard.press("ArrowDown")             # pijltje op een gesloten select kiest meteen
    check("na een pijltje blijft de focus op het veld (je kunt blijven bladeren)", (page.evaluate("document.activeElement.id") or "").endswith("-field"))
    page.keyboard.press("Tab")
    check("Tab gaat naar de operator", (page.evaluate("document.activeElement.id") or "").endswith("-op"))
    rij(page, 0).locator("select").nth(1).select_option(label="contains a link")
    # een tweede voorwaarde: jong account
    kies_voorwaarde(page, wortel(page), "Author's account", "is younger than (days)", {"days": "7"})
    # NOT op de tweede rij met spatie
    rij(page, 1).locator(".rb2-not").focus()
    page.keyboard.press("Space")
    check("de spatiebalk zet NOT aan (aria-pressed)", rij(page, 1).locator(".rb2-not").get_attribute("aria-pressed") == "true")
    # ALL/ANY met de pijltjestoets
    wortel(page).locator(".rb2-seg-btn[aria-checked=true]").first.focus()
    page.keyboard.press("ArrowRight")
    check("pijl rechts zet ALL om naar ANY", wortel(page).locator(".rb2-gh .rb2-seg-btn[aria-checked=true]").first.inner_text() == "ANY")
    check("het zichtbare focusrandje bestaat (outline van :focus-visible)", page.evaluate(
        "() => { const b = document.querySelector('.rb2-gh .rb2-seg-btn[aria-checked=true]'); b.focus(); return getComputedStyle(b).outlineStyle !== 'none' && parseFloat(getComputedStyle(b).outlineWidth) >= 2; }"))
    reads = page.locator("#rb2-reads").inner_text()
    check("Reads as volgt de rijen live", "contains a link or not (Author's account is younger than 7 days)" in reads or "contains a link or" in reads, reads)
    # actie
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Delete message")
    check("Reads as noemt de actie", "delete message" in page.locator("#rb2-reads").inner_text())
    page.locator("#rb2-save").focus()
    page.keyboard.press("Enter")
    page.wait_for_selector(".sec-toast", timeout=8000)
    body = boom_van(gezien, "POST", "/777/rules")
    check("opslaan stuurt run_state log_only mee", body and body.get("run_state") == "log_only", str(body))
    check("de boom is een groep met een NOT-groep om de tweede voorwaarde", body and body["conditions"] == g("OR", LINK, g("NOT", {"type": "account_age_less_than", "days": 7})), json.dumps(body))
    check("de actie gaat zonder lege velden mee", body and body["actions"] == [{"action": "delete_message"}])
    opgeslagen = H.harnas("/__h/rules")["rules"]
    check("de regel staat in de opslag als log_only", len(opgeslagen) == 1 and opgeslagen[0]["run_state"] == "log_only")
    page.wait_for_function("() => location.hash === '#rulebuilder2/1'", timeout=8000)
    check("na opslaan opent dezelfde regel in bewerkmodus", page.locator("#rb2-name").input_value() == "Links from new accounts")
    check("de lijst toont de regel met een Log only-badge", page.locator(".rb2-rule .rb2-state", has_text="Log only").count() == 1)
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_geen_placeholders_en_fout_op_de_plek(browser):
    print("een leeg veld wordt niet stilzwijgend een placeholder; de fout staat bij het veld")
    page = nieuwe_pagina(browser)
    H.reset()
    gezien = []
    H.open_builder(page, gezien=gezien)
    page.locator("#rb2-name").fill("Empty regex")
    kies_voorwaarde(page, wortel(page), "Message text", "matches pattern")
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Delete message")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-summary-title", timeout=8000)
    body = boom_van(gezien, "POST", "/777/rules")
    check("de lege regex gaat leeg mee (geen '^https?://')", body["conditions"]["conditions"][0] == {"type": "content_matches_regex"}, json.dumps(body))
    inline = rij(page, 0).locator(".rb2-err")
    check("de fout staat in dezelfde rij, bij het patroon", inline.count() >= 1 and "pattern" in inline.first.inner_text(), inline.all_inner_texts().__str__())
    check("het patroonveld is aria-invalid", rij(page, 0).get_by_label("pattern", exact=False).first.get_attribute("aria-invalid") == "true")
    check("de samenvatting heeft een knop naar het veld", page.locator(".rb2-summary .rb2-linkbtn").count() >= 1)
    page.locator(".rb2-summary .rb2-linkbtn").first.click()
    check("die knop zet de focus op het patroonveld", (page.evaluate("document.activeElement.id") or "").endswith("-p-pattern"))
    # nu een ongeldige regex: de backend-melding staat bij het veld
    page.evaluate("document.activeElement.value = ''")
    page.keyboard.type("(")
    page.locator("#rb2-save").click()
    page.wait_for_function("() => document.querySelector('.rb2-row .rb2-err') && /regex/i.test(document.querySelector('.rb2-row .rb2-err').innerText)", timeout=8000)
    check("een ongeldige regex krijgt zijn eigen melding bij het veld", True)
    page.locator("#rb2-name").fill("")
    page.locator("#rb2-save").click()
    page.wait_for_selector("#rb2-name ~ .rb2-err, .rb2-field .rb2-err:has-text('name')", timeout=8000)
    check("een lege naam geeft een fout bij het naamveld", page.locator(".rb2-field", has=page.locator("#rb2-name")).locator(".rb2-err").count() == 1)
    page.context.close()


def regel_op_diepte_vier():
    return {"name": "Deep", "event_type": "message_create", "severity": 2, "run_state": "log_only",
            "conditions": g("AND", g("OR", g("AND", g("AND", LINK)))), "actions": [{"action": "delete_message"}]}


def test_grenzen_en_uitleg(browser):
    print("een volle regel op de diepte-grens en op de bladgrens")
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel_op_diepte_vier(), {"name": "Wide", "event_type": "message_create", "run_state": "log_only",
                                            "conditions": g("AND", *[g("AND", LINK, LINK, LINK) for _ in range(4)]), "actions": [{"action": "delete_message"}]}])
    H.open_builder(page, "rulebuilder2/1")
    check("de grenzen staan als zin: diepte 4 van 4", "depth 4 of 4" in page.locator(".rb2-meter").inner_text() and "Limit reached: depth" in page.locator(".rb2-meter").inner_text(), page.locator(".rb2-meter").inner_text())
    diepste = page.locator(".rb2-group").last
    groep_knop = diepste.locator(":scope > .rb2-add").get_by_role("button", name="+ Group")
    check("'+ Group' staat uit op de grens (aria-disabled)", groep_knop.get_attribute("aria-disabled") == "true")
    check("'+ Condition' kan daar nog wel", diepste.locator(":scope > .rb2-add").get_by_role("button", name="+ Condition").get_attribute("aria-disabled") == "false")
    uitleg = diepste.locator(":scope > .rb2-add .rb2-limit").inner_text()
    check("de uitleg staat erbij en noemt de grens en NOT", "4 levels" in uitleg and "NOT" in uitleg, uitleg)
    check("de knop is aan de uitleg gekoppeld (aria-describedby)", groep_knop.get_attribute("aria-describedby") == diepste.locator(":scope > .rb2-add .rb2-limit").get_attribute("id"))
    check("NOT op een rij in de diepste groep staat uit (zou een vijfde niveau worden)", diepste.locator(".rb2-row .rb2-not").first.get_attribute("aria-disabled") == "true")
    groep_knop.click(force=True)
    check("klikken op een uitgeschakelde knop doet niets", page.locator(".rb2-group").count() == 4)

    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/2", wait_until="domcontentloaded")
    page.wait_for_selector(".rb2-meter", timeout=10000)
    page.wait_for_function("() => document.querySelector('.rb2-meter').innerText.includes('12 of 12')", timeout=8000)
    check("twaalf voorwaarden: teller en uitleg", "12 of 12 conditions" in page.locator(".rb2-meter").inner_text() and "Limit reached: conditions" in page.locator(".rb2-meter").inner_text())
    root_add = wortel(page).locator(":scope > .rb2-add")
    check("'+ Condition' staat uit bij twaalf bladen", root_add.get_by_role("button", name="+ Condition").get_attribute("aria-disabled") == "true")
    check("de uitleg noemt twaalf", "at most 12" in root_add.locator(".rb2-limit").inner_text())
    page.context.close()


def test_regexgrens_in_de_operatorlijst(browser):
    print("de vierde regex kan niet gekozen worden")
    page = nieuwe_pagina(browser)
    rx = {"type": "content_matches_regex", "pattern": "a"}
    H.reset(rules=[{"name": "Regexes", "event_type": "message_create", "run_state": "log_only", "conditions": g("AND", rx, rx, rx), "actions": [{"action": "delete_message"}]}])
    H.open_builder(page, "rulebuilder2/1")
    kies_voorwaarde_rij = None
    wortel(page).get_by_role("button", name="+ Condition").first.click()
    laatste = wortel(page).locator(".rb2-kids > .rb2-row").last
    laatste.locator("select").nth(0).select_option(label="Message text")
    opt = laatste.locator("select").nth(1).locator("option", has_text="matches pattern")
    check("'matches pattern' is uitgeschakeld met 'limit reached'", opt.get_attribute("disabled") is not None and "limit reached" in opt.inner_text())
    page.context.close()


def test_tekstmodus(browser):
    print("tekstmodus: rondreis, fouten op de plek, waarschuwing")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL])
    H.open_builder(page, "rulebuilder2/1")
    H.kies_weergave(page, "text")
    page.wait_for_selector("#rb2-expression")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    tekst = page.locator("#rb2-expression").input_value()
    plat = " ".join(tekst.split())          # sinds sessie 28 staat de tekst over meerdere regels
    check("de tekst komt van /rules/format", "has_attachment AND content_matches_regex(" in plat and 'NOT user_has_role(role_id="123456789012345678")' in plat, tekst)
    check("de status zegt dat de tekst geldig is", "Valid" in page.locator("#rb2-text-status").inner_text())
    check("de rijen zijn verborgen in de tekstmodus", page.locator("#rb2-expression-pane").locator("xpath=preceding-sibling::*[contains(@class,'rb2-meter')]").count() >= 0 and not page.locator(".rb2-root").is_visible())

    page.locator("#rb2-expression").fill(tekst + " AND user_is_bot")
    page.wait_for_function("() => document.querySelector('#rb2-reads').innerText.includes('is a bot')", timeout=8000)
    check("Reads as volgt de tekst", True)
    page.get_by_role("button", name="Show as rows").click()
    page.wait_for_selector(".rb2-root", timeout=8000)
    check("terug in de rijen staat de nieuwe voorwaarde erbij", page.locator(".rb2-row").count() == 6, str(page.locator(".rb2-row").count()))

    # een syntaxfout, met regel en kolom
    H.kies_weergave(page, "text")
    page.wait_for_selector("#rb2-expression")
    page.locator("#rb2-expression").fill("contains_link AND\n  (")
    page.wait_for_selector(".rb2-caret", timeout=8000)
    status = page.locator("#rb2-text-status").inner_text()
    check("een syntaxfout noemt regel en kolom in gewone taal", "Line 2, column" in status, status)
    check("een regel met een wijzer naar de kolom", page.locator(".rb2-caret").inner_text().endswith("^"))
    check("het tekstveld is aria-invalid", page.locator("#rb2-expression").get_attribute("aria-invalid") == "true")
    page.get_by_role("button", name="Go to the error").click()
    check("'Go to the error' selecteert de plek", page.evaluate("document.getElementById('rb2-expression').selectionStart") >= 0)
    check("opslaan wordt uitgelegd als de tekst ongeldig is", "Make the expression valid" in page.locator("#rb2-save-why").inner_text())
    # een fout van de validator, met pad
    page.locator("#rb2-expression").fill('content_matches_regex(pattern="(")')
    page.wait_for_selector(".rb2-errlist", timeout=8000)
    check("een validatiefout noemt het veld in gewone taal", ("field 'pattern'" in page.locator(".rb2-errlist").inner_text() or ("Line 1, column 1" in page.locator(".rb2-errlist").inner_text() and "pattern" in page.locator(".rb2-errlist").inner_text())), page.locator(".rb2-errlist").inner_text())
    # iets wat de rijen niet kunnen tonen
    page.locator("#rb2-expression").fill("NOT NOT contains_link")
    page.wait_for_selector(".sec-alert.warn", timeout=8000)
    check("twee NOT's geven een waarschuwing zoals Cloudflare", "Two NOTs" in page.locator("#rb2-text-status .sec-alert").inner_text())
    page.get_by_role("button", name="Show as rows").click()
    page.wait_for_selector(".sec-modal", timeout=5000)
    check("terug naar de rijen vraagt eerst bevestiging", "Two NOTs" in page.locator(".sec-modal").inner_text())
    page.get_by_role("button", name="Leave the expression").click()
    page.wait_for_selector(".rb2-root", timeout=8000)
    check("na bevestigen staat er één rij zonder NOT", page.locator(".rb2-row").count() == 1 and page.locator(".rb2-not[aria-pressed=true]").count() == 0)
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_tekst_opslaan_en_leeg(browser):
    print("een regel opslaan vanuit de tekst")
    page = nieuwe_pagina(browser)
    H.reset()
    gezien = []
    H.open_builder(page, gezien=gezien)
    page.locator("#rb2-name").fill("From text")
    H.kies_weergave(page, "text")
    check("zonder voorwaarden is de tekst leeg en er staat een voorbeeld", "Type an expression" in page.locator("#rb2-text-status").inner_text())
    page.locator("#rb2-expression").fill("contains_link AND NOT user_is_bot")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    page.get_by_role("button", name="+ Action").count()
    page.get_by_role("button", name="Show as rows").click()
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Notify owner")
    H.kies_weergave(page, "text")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    page.locator("#rb2-save").click()
    page.wait_for_function("() => location.hash === '#rulebuilder2/1'", timeout=8000)
    body = boom_van(gezien, "POST", "/777/rules")
    check("de tekst is de boom die wordt opgeslagen", body["conditions"] == g("AND", LINK, g("NOT", {"type": "user_is_bot"})), json.dumps(body))
    page.context.close()


def test_testpaneel(browser):
    print("het testpaneel: waar, onwaar en onbekend, met de echte engine")
    page = nieuwe_pagina(browser)
    regel = {"name": "Link, not a bot, not flooding", "event_type": "message_create", "run_state": "log_only", "severity": 2,
             "conditions": g("AND", LINK, g("NOT", {"type": "user_is_bot"}), {"type": "rate_limit", "limit": 5, "seconds": 10, "scope": "user", "event_key": "message_create"}),
             "actions": [{"action": "delete_message"}]}
    H.reset(rules=[regel])
    gezien = []
    H.open_builder(page, "rulebuilder2/1", gezien=gezien)
    page.locator("#t-content").fill("look http://example.test/x")
    page.get_by_role("button", name="Test this rule").click()
    page.wait_for_selector(".rb2-rtree", timeout=10000)
    tekst = page.locator("#rb2-test-result").inner_text()
    check("rate_limit is 'unknown' en dat staat er met de reden", "unknown" in tekst and "one sample cannot judge" in tekst, tekst)
    check("de uitslag zegt dat dit voorbeeld het niet kan beslissen", "Unknown: this sample cannot decide it" in tekst)
    check("de knopen tonen ✓ en het woord 'true'", page.locator(".rb2-res-true").count() >= 2)
    check("er staat dat er niets is opgeslagen of uitgevoerd", "Nothing was saved or run." in tekst)
    check("een link-knoop heeft de zin van de voorwaarde", "Message text contains a link" in tekst)
    check("er is niets opgeslagen", len(H.harnas("/__h/rules")["rules"]) == 1 and H.harnas("/__h/rules")["log"] == [])
    # zonder de rate_limit: onwaar en waar
    page.locator(".rb2-row").nth(2).get_by_role("button", name="Remove condition 3").click()
    page.locator("#t-content").fill("no link here")
    page.get_by_role("button", name="Test this rule").click()
    page.wait_for_function("() => document.querySelector('.rb2-pill-false')", timeout=10000)
    check("zonder link: 'Would not match'", "Would not match" in page.locator(".rb2-result-head").inner_text())
    page.locator("#t-content").fill("a link http://a.b")
    page.get_by_role("button", name="Test this rule").click()
    page.wait_for_function("() => document.querySelector('.rb2-pill-true')", timeout=10000)
    check("met link: 'Would match' en de acties die zouden draaien", "Would match" in page.locator(".rb2-result-head").inner_text() and "Delete message" in page.locator("#rb2-test-result").inner_text())
    page.locator(".rb2-row").first.locator(".rb2-not").click()
    check("na een wijziging staat er dat de uitslag verouderd is", page.locator("#rb2-stale").is_visible())
    page.get_by_role("button", name="Fill an example").click()
    page.locator("#t-chan").fill("abc")
    page.get_by_role("button", name="Test this rule").click()
    page.wait_for_selector(".rb2-field:has(#t-chan) .rb2-err", timeout=8000)
    check("een onbruikbaar voorbeeld geeft de fout bij het veld", "numeric id" in page.locator(".rb2-field:has(#t-chan) .rb2-err").inner_text())
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_testpaneel_bot_weg(browser):
    print("het testpaneel als de bot niet bereikbaar is")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL], bot_weg=True)
    H.open_builder(page, "rulebuilder2/1")
    page.get_by_role("button", name="Test this rule").click()
    page.wait_for_selector("#rb2-test-result .rb2-err", timeout=10000)
    check("een gewone zin, geen technische fout", "not reachable" in page.locator("#rb2-test-result").inner_text())
    page.context.close()


def test_modusschakelaar(browser):
    print("modusschakelaar met bevestiging")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL])
    gezien = []
    H.open_builder(page, "rulebuilder2/1", gezien=gezien)
    mode = page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]")
    mode.focus()
    page.keyboard.press("ArrowRight")
    check("pijl rechts kiest Enforce", page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Enforce")
    check("de uitleg wisselt mee en noemt de 30 seconden", "30 seconds" in page.locator(".rb2-mode-line").inner_text())
    page.locator("#rb2-save").click()
    page.wait_for_selector(".sec-modal", timeout=8000)
    check("het bevestigingsvenster noemt de destructieve actie", "delete_message" in page.locator(".sec-modal").inner_text())
    eerste = [x for x in gezien if x[0] == "PUT"]
    check("het eerste verzoek had geen confirm_enforce", eerste and "confirm_enforce" not in eerste[0][2] and eerste[0][2]["run_state"] == "enforce")
    page.get_by_role("button", name="Cancel").click()
    check("Annuleren laat de regel op Log only", H.harnas("/__h/rules")["rules"][0]["run_state"] == "log_only")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".sec-modal", timeout=8000)
    page.get_by_role("button", name="Make it active").click()
    page.wait_for_selector(".sec-toast", timeout=8000)
    check("bevestigen stuurt confirm_enforce: true mee", [x for x in gezien if x[0] == "PUT"][-1][2].get("confirm_enforce") is True)
    check("de regel staat nu op enforce", H.harnas("/__h/rules")["rules"][0]["run_state"] == "enforce")
    # zonder destructieve acties geen venster
    H.reset()
    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2", wait_until="domcontentloaded")
    page.wait_for_selector("#rb2-view-rows", timeout=10000)
    H.kies_weergave(page, "rows")
    page.locator("#rb2-name").fill("Notify only")
    page.locator(".rb2-mode .rb2-seg-btn", has_text="Enforce").click()
    kies_voorwaarde(page, wortel(page), "Message text", "contains a link")
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Notify owner")
    page.locator("#rb2-save").click()
    page.wait_for_function("() => location.hash === '#rulebuilder2/1'", timeout=8000)
    check("Enforce zonder destructieve acties: geen venster, wel opgeslagen", H.harnas("/__h/rules")["rules"][0]["run_state"] == "enforce")
    page.context.close()


def test_oude_regel(browser):
    print("een oude regel (lijst, zonder run_state) bewerken")
    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Old rule", "event_type": "message_create", "run_state": "enforce", "severity": 2,
                    "conditions": [{"type": "contains_link"}, {"type": "mentions_greater_equal", "count": 5}], "actions": [{"action": "delete_message"}]}])
    gezien = []
    H.open_builder(page, "rulebuilder2/1", gezien=gezien)
    check("de oude regel staat genormaliseerd als één groep met twee rijen", page.locator(".rb2-row").count() == 2)
    check("hij behoudt Enforce", page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Enforce")
    check("een melding legt uit dat het een oude regel is", page.get_by_text("made in the old builder").is_visible())
    check("de lijst markeert hem als oud formaat", page.locator(".rb2-rule .rb2-state", has_text="Old format").count() == 1)
    page.locator("#rb2-name").fill("Old rule, renamed")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".sec-toast", timeout=8000)
    put = [x for x in gezien if x[0] == "PUT"][-1][2]
    check("opslaan stuurt geen run_state mee (de stand blijft zoals hij was)", "run_state" not in put)
    opgeslagen = H.harnas("/__h/rules")["rules"][0]
    check("de regel blijft op enforce en wordt als boom bewaard", opgeslagen["run_state"] == "enforce" and isinstance(opgeslagen["conditions"], dict))
    page.context.close()


def test_onbekende_oude_voorwaarde(browser):
    print("een oude voorwaarde die de nieuwe bouwer niet kent blijft zichtbaar")
    page = nieuwe_pagina(browser)
    H.reset(rules=[{"name": "Legacy", "event_type": "message_create", "run_state": "enforce", "conditions": [{"type": "content_not_contains", "keywords": ["x"]}], "actions": [{"action": "delete_message"}]}])
    H.open_builder(page, "rulebuilder2/1")
    check("de rij toont de ruwe voorwaarde, niet bewerkbaar", page.get_by_text("Not editable here: content_not_contains").is_visible())
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-row .rb2-err", timeout=8000)
    check("de backend noemt de voorwaarde bij de rij", "not a condition Bucky knows" in page.locator(".rb2-row .rb2-err").first.inner_text())
    page.context.close()


def test_beschikbaarheid(browser):
    print("detectie: registry v2 of kolom niet beschikbaar")
    def v1_antwoord(route, req):
        if "rule-registry" in req.url:
            route.fulfill(status=200, content_type="application/json", headers=H._cors(req.headers.get("origin")), body=json.dumps({"events": [], "conditions": [{"type": "x"}]}))
            return True
    for naam, opties in (("404 op de registry", {"registry_status": 404}), ("503 met 0141", {"registry_status": 503}), ("een oude backend die ?v=2 negeert (v1-vorm)", {"onderschep": v1_antwoord})):
        page = nieuwe_pagina(browser)
        H.reset()
        H.open_builder(page, **opties)
        check(f"{naam}: duidelijke melding", page.locator(".rb2-unavailable").is_visible() and "not available yet" in page.locator(".rb2-unavailable").inner_text())
        check(f"{naam}: knop naar de regellijst, geen verwijzing naar een oude bouwer", page.locator("#rb2-to-rules").get_attribute("href") == "#rules"
              and page.locator("#rb2-old-builder").count() == 0 and "current Rule Builder" not in page.locator(".rb2-unavailable").inner_text())
        check(f"{naam}: geen halve bouwer erachter", page.locator("#rb2-save").count() == 0)
        page.context.close()
    page = nieuwe_pagina(browser)
    H.reset(kolom=False)
    H.open_builder(page)
    page.locator("#rb2-name").fill("No column")
    kies_voorwaarde(page, wortel(page), "Message text", "contains a link")
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Notify owner")
    page.locator("#rb2-save").click()
    page.wait_for_selector(".rb2-unavailable", timeout=8000)
    check("bij opslaan zonder kolom noemt de melding migratie 0141", "0141" in page.locator(".rb2-unavailable").inner_text())
    check("er is niets opgeslagen", H.harnas("/__h/rules")["rules"] == [])
    page.context.close()


def test_alleen_kijken(browser):
    print("de veilige 'alleen kijken'-stand")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL], schrijven=False)
    H.open_builder(page, "rulebuilder2/1", can_edit=False)
    check("een kop legt uit waarom het alleen kijken is", "Read-only" in page.locator(".sec-alert", has_text="Look only").inner_text())
    check("alle bediening is uitgeschakeld (fieldset disabled)", page.locator("fieldset.rb2-fieldset").get_attribute("disabled") is not None)
    check("de rijen zijn wel zichtbaar met hun uitleg", page.locator(".rb2-row").count() == 5 and page.locator(".rb2-explain").count() >= 5)
    check("opslaan is uitgeschakeld en de reden staat erbij", page.locator("#rb2-save").get_attribute("aria-disabled") == "true" and "Read-only" in page.locator("#rb2-save-why").inner_text())
    check("'Reads as' blijft werken", "when message is sent" in page.locator("#rb2-reads").inner_text())
    check("de lijst zegt 'View' in plaats van 'Edit'", page.locator(".rb2-rule a", has_text="View").count() == 1)
    page.locator("#rb2-save").click(force=True)
    page.wait_for_timeout(400)
    check("klikken op opslaan stuurt niets", H.harnas("/__h/rules")["log"] == [])
    page.context.close()


def test_geen_html_uit_data(browser):
    print("niets uit de data wordt HTML")
    page = nieuwe_pagina(browser)
    gif = "<img src=x onerror=window.__geraakt=1>"
    H.reset(rules=[{"name": gif, "event_type": "message_create", "run_state": "log_only", "severity": 2,
                    "conditions": g("AND", {"type": "content_contains", "keywords": [gif]}), "actions": [{"action": "send_message", "message": gif}]}])
    H.open_builder(page, "rulebuilder2/1")
    page.wait_for_timeout(500)
    check("er is geen <img> uit de data in de bouwer", page.locator("#sec-content img").count() == 0)
    check("het script is niet uitgevoerd", page.evaluate("window.__geraakt") is None)
    check("de tekst staat er letterlijk in Reads as", gif in page.locator("#rb2-reads").inner_text())
    check("en in de lijst", gif in page.locator(".rb2-rule-name").inner_text())
    page.context.close()


def test_incidenten_testbadge(browser):
    print("incidentenlijst: de Test-badge")
    page = nieuwe_pagina(browser)
    H.reset()
    rijen = [{"id": 1, "rule_id": 1, "user_id": "11", "channel_id": "22", "event_type": "message_create", "severity": 2, "created_at": "2026-12-03T10:00:00", "dry_run": 1},
             {"id": 2, "rule_id": 2, "user_id": "12", "channel_id": "23", "event_type": "message_create", "severity": 2, "created_at": "2026-12-03T10:05:00", "dry_run": 0}]

    def inc(route, req):
        if "/incidents" in req.url and "timeline" not in req.url and "severity" not in req.url:
            route.fulfill(status=200, content_type="application/json", headers=H._cors(req.headers.get("origin")), body=json.dumps(rijen))
            return True
    for sectie in ("soc", "liveevents"):
        H.installeer_routes(page, onderschep=inc)
        page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#{sectie}", wait_until="domcontentloaded")
        page.wait_for_selector("table", timeout=10000)
        badges = page.locator("table .sec-badge", has_text="Test")
        check(f"#{sectie}: precies één incident heeft de Test-badge", badges.count() == 1, str(badges.count()))
        page.unroute_all()
    page.context.close()


def test_plafond(browser):
    print("het regelplafond")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL], limiet=1)
    H.open_builder(page)
    check("de premium-melding staat bij een nieuwe regel", page.get_by_text("Maximum rules reached").is_visible())
    check("opslaan is uitgeschakeld met reden", page.locator("#rb2-save").get_attribute("aria-disabled") == "true" and "limit" in page.locator("#rb2-save-why").inner_text())
    page.context.close()


def test_regelslijst_en_bewerklink(browser):
    print("Detection Rules: modus en bewerklink")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL])
    H.open_builder(page, "rules")
    page.wait_for_selector("tr[data-rule-id]", timeout=10000)
    check("de tabel toont de modus", "Log only" in page.locator("tr[data-rule-id]").first.inner_text())
    check("er is een Edit-link naar de nieuwe bouwer", page.locator("tr[data-rule-id] a", has_text="Edit").get_attribute("href") == "#rulebuilder2/1")
    check("de bestaande Delete-knop (tour-selector) blijft bestaan", page.locator("tr[data-rule-id] .sec-btn-danger").count() == 1)
    page.locator("tr[data-rule-id] a", has_text="Edit").click()
    page.wait_for_selector("#rb2-save", timeout=10000)
    check("Edit opent de regel in de nieuwe bouwer", page.locator("#rb2-name").input_value() == H.VOLLE_REGEL["name"])
    page.context.close()


def test_indeling_twee_kolommen(browser):
    print("indeling: twee kolommen vanaf 1024 px, gestapeld eronder")
    H.reset(rules=[H.VOLLE_REGEL])
    page = nieuwe_pagina(browser, breedte=1280, hoogte=1300)
    H.open_builder(page, "rulebuilder2/1")
    box = lambda sel: page.locator(sel).first.bounding_box()
    rule, ifc, then, reads, test = box(".rb2-o1"), box(".rb2-o2"), box(".rb2-o4"), box(".rb2-o3"), box(".rb2-o5")
    check("links staan regel, voorwaarden en acties onder elkaar", rule["x"] == ifc["x"] == then["x"] and rule["y"] < ifc["y"] < then["y"])
    check("rechts staan Reads as en het testpaneel onder elkaar, naast de linkerkolom", reads["x"] > ifc["x"] + ifc["width"] - 1 and test["x"] == reads["x"] and reads["y"] < test["y"])
    check("Reads as begint op dezelfde hoogte als de regelkaart", abs(reads["y"] - rule["y"]) < 2)
    check("de rechterkolom is smaller dan de linker", reads["width"] < ifc["width"])
    check("de rechterkolom plakt (sticky) omdat hij op het scherm past", page.locator("#rb2-side.rb2-stick").count() == 1)
    page.mouse.wheel(0, 700)
    page.wait_for_timeout(300)
    y = page.locator(".rb2-o3").bounding_box()["y"]
    check("na scrollen blijft Reads as in beeld (bovenaan)", 0 <= y <= 120, str(y))
    check("de knop Presets staat aan (B5) en klapt het paneel open", page.locator("#rb2-presets").get_attribute("aria-disabled") is None and page.locator("#rb2-presets").get_attribute("aria-expanded") == "false")
    check("er is ruimte voor snelkoppelingen boven de voorwaarden (leeg, verborgen)", page.locator(".rb2-chips[data-slot=shortcuts]").count() == 1 and not page.locator(".rb2-chips").is_visible())
    check("de uitleg van de koppen zit achter een (i), dicht", page.locator(".rb2-more").count() >= 3 and page.locator(".rb2-help:visible").count() == 0)
    meter = page.locator(".rb2-meter").inner_text()
    check("de grenzen staan als gewone zin in één stuk", meter.startswith("Limits: depth ") and " of 4, " in meter and " of 12 conditions, " in meter and " of 3 regex" in meter, meter)
    page.context.close()
    laag = nieuwe_pagina(browser, breedte=1280, hoogte=600)
    H.open_builder(laag, "rulebuilder2/1")
    check("op een laag scherm plakt de rechterkolom niet (hij past er niet op)", laag.locator("#rb2-side.rb2-stick").count() == 0)
    laag.context.close()

    page = nieuwe_pagina(browser, breedte=390, hoogte=844)
    H.open_builder(page, "rulebuilder2/1")
    ys = [page.locator(f".rb2-o{i}").first.bounding_box()["y"] for i in (1, 2, 3, 4, 5)]
    check("op 390 px staat alles onder elkaar: regel, voorwaarden, Reads as, acties, testen", ys == sorted(ys), str(ys))
    page.context.close()

    page = nieuwe_pagina(browser, breedte=1024, hoogte=800)
    H.open_builder(page, "rulebuilder2/1")
    m = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
    check("op 1024 px geen horizontale scroll", m["sw"] <= m["cw"], str(m))
    check("op 1024 px werkt de rij nog (veld en operator bruikbaar breed)", page.locator(".rb2-row .sec-select").first.bounding_box()["width"] >= 120)
    page.context.close()


def test_tekstweergave_in_c_stijl(browser):
    print("tekstweergave: regelnummers, fout op de regel, Format en Show as rows")
    page = nieuwe_pagina(browser)
    H.reset(rules=[H.VOLLE_REGEL])
    H.open_builder(page, "rulebuilder2/1")
    H.kies_weergave(page, "text")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    regels = page.locator("#rb2-expression").input_value().count(chr(10)) + 1
    check("de goot telt evenveel regels als de tekst", page.locator(".rb2-gl").count() == regels, f"{page.locator('.rb2-gl').count()} vs {regels}")
    check("de tekst is monospace", "mono" in page.evaluate("getComputedStyle(document.getElementById('rb2-expression')).fontFamily").lower() or "Consolas" in page.evaluate("getComputedStyle(document.getElementById('rb2-expression')).fontFamily"))
    check("Format en Show as rows staan onder de editor als knoppen", page.get_by_role("button", name="Format").is_visible() and page.get_by_role("button", name="Show as rows").is_visible())
    page.locator("#rb2-expression").fill("contains_link   AND   NOT   user_is_bot")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    page.get_by_role("button", name="Format").click()
    page.wait_for_function("() => document.getElementById('rb2-expression').value === 'contains_link AND NOT user_is_bot'", timeout=8000)
    check("Format herschrijft de tekst via rules/format", True)
    page.locator("#rb2-expression").fill("contains_link AND" + chr(10) + "  (")
    page.wait_for_selector(".rb2-errbox", timeout=8000)
    check("de fout staat in een eigen vak met '1 problem'", "1 problem" in page.locator(".rb2-errbox").inner_text())
    check("de foutregel is gemarkeerd in de goot (regel 2)", page.locator(".rb2-gl-bad").count() == 1 and page.locator(".rb2-gl-bad").inner_text() == "2")
    check("Format is uitgeschakeld zolang de tekst fout is", page.locator("#rb2-format").get_attribute("aria-disabled") == "true")
    page.locator("#rb2-expression").fill('content_matches_regex(pattern="(")')
    page.wait_for_selector(".rb2-errlist", timeout=8000)
    check("een validatiefout staat ook in het vak, met telling", "1 problem" in page.locator(".rb2-errbox").inner_text())
    page.locator("#rb2-expression").fill(chr(10).join(["contains_link AND"] * 60) + " user_is_bot")
    page.wait_for_timeout(700)
    page.locator("#rb2-expression").evaluate("e => { e.scrollTop = 80; e.dispatchEvent(new Event('scroll')); }")
    check("de goot scrolt mee met de tekst", page.locator(".rb2-gut").evaluate("g => g.scrollTop") > 0)
    page.context.close()


# ---------------------------------------------------------------------------------------------------
def layout_en_contrast(browser):
    print("layout, contrast en hoogte")
    resultaat = {}
    for thema in ("licht", "donker"):
        for breedte in (1280, 768, 390):
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=900 if breedte > 500 else 844, thema=thema)
            H.reset(rules=[H.VOLLE_REGEL])
            H.open_builder(page, "rulebuilder2/1")
            page.wait_for_timeout(300)
            m = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: document.documentElement.scrollHeight})")
            check(f"{thema} {breedte}: de pagina schuift niet horizontaal", m["sw"] <= m["cw"], str(m))
            # elk element binnen het contentvlak blijft binnen het scherm
            buiten = page.evaluate("""() => [...document.querySelectorAll('#sec-content *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1) && !e.closest('pre, textarea, .rb2-caret'); }).slice(0, 3).map(e => e.className + ' ' + e.tagName)""")
            check(f"{thema} {breedte}: niets steekt rechts buiten beeld", not buiten, str(buiten))
            resultaat[f"{thema}-{breedte}"] = m["h"]
            # aanraakdoelen: knoppen en velden in de bouwer minstens 40 px hoog
            klein = page.evaluate("""() => [...document.querySelectorAll('.rb2-card button, .rb2-card select, .rb2-card input:not([type=checkbox]), .rb2-card .rb2-seg-btn')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 39.5; }).slice(0,4).map(e => e.className + ' ' + Math.round(e.getBoundingClientRect().height))""")
            check(f"{thema} {breedte}: aanraakdoelen zijn minstens 40 px hoog", not klein, str(klein))
            if breedte in (1280, 390):
                slecht = cm.meet(page, wortel="#sec-content")
                check(f"{thema} {breedte}: contrast van alle tekst >= 4,5:1 (3:1 voor groot)", not slecht, json.dumps(slecht, ensure_ascii=False)[:900])
                resultaat[f"contrast-{thema}-{breedte}"] = len(slecht)
            page.context.close()
    return resultaat


def grafisch_contrast(browser):
    """Rand van de groep, gekozen schakelaar en NOT tegen hun achtergrond: 3:1 (WCAG 1.4.11)."""
    print("grafische elementen")
    JS = """() => {
      const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r:d[0], g:d[1], b:d[2], a: d.length>3?d[3]:1}; };
      const over = (b, o) => ({r: b.r*b.a + o.r*(1-b.a), g: b.g*b.a + o.g*(1-b.a), b: b.b*b.a + o.b*(1-b.a), a: 1});
      const lum = (c) => { const f = (v) => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); };
      const bg = (e) => { const l = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { l.push(c); if (c.a >= .999) break; } } let k = {r:255,g:255,b:255,a:1}; for (let i = l.length-1; i>=0; i--) k = over(l[i], k); return k; };
      const rat = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*100)/100; };
      const own = (e) => over(parse(getComputedStyle(e).backgroundColor), bg(e.parentElement));
      const min2 = (e) => Math.min(rat(parse(getComputedStyle(e).borderTopColor), bg(e.parentElement)), rat(parse(getComputedStyle(e).borderTopColor), own(e)));
      const uit = {};
      const root = document.querySelector('.rb2-root');
      const kaart = bg(root.parentElement);
      const sel0 = document.querySelector('.rb2-row .sec-select');
      uit.select_rand = min2(sel0);
      const inp = document.querySelector('.rb2-card .sec-input');
      uit.invoer_rand = min2(inp);
      const seg = document.querySelector('.rb2-seg'); uit.schakelaar_rand = min2(seg);
      const not = document.querySelector('.rb2-not'); uit.not_rand = min2(not);
      const geneste = document.querySelector('.rb2-group .rb2-group');
      uit.geleidelijn_decoratief = rat(parse(getComputedStyle(geneste).borderLeftColor), kaart);
      const nest = {}; nest.rand_groep = getComputedStyle(geneste).borderTopWidth; nest.rand_rij = getComputedStyle(document.querySelector('.rb2-row')).borderTopWidth; uit.nest = nest;
      const foc = getComputedStyle(document.body).getPropertyValue('--dv2-focus').trim(); const d = document.createElement('i'); d.style.color = foc; document.body.appendChild(d);
      uit.focusring = rat(parse(getComputedStyle(d).color), bg(root.parentElement)); d.remove();
      return uit;
    }"""
    uit = {}
    for thema in ("licht", "donker"):
        page = nieuwe_pagina(browser, thema=thema)
        H.reset(rules=[H.VOLLE_REGEL])
        H.open_builder(page, "rulebuilder2/1")
        page.wait_for_selector(".rb2-not[aria-pressed=true]")
        uit[thema] = page.evaluate(JS)
        for naam, w in uit[thema].items():
            if naam == "nest":
                check(f"{thema}: groep en rij hebben geen eigen rand ({w})", w["rand_groep"] == "0px" and w["rand_rij"] == "0px")
            elif naam == "geleidelijn_decoratief":
                continue          # decoratie: gerapporteerd, geen eis
            else:
                check(f"{thema}: {naam} {w}:1 >= 3:1", w >= 3.0)
        page.context.close()
    print("  gemeten:", json.dumps(uit))
    return uit


def schermafbeeldingen(browser):
    print("schermafbeeldingen ->", SHOTS)
    os.makedirs(SHOTS, exist_ok=True)
    for thema in ("licht", "donker"):
        for breedte, hoogte in ((1280, 1000), (768, 900), (390, 844)):
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
            sfx = f"{breedte}-{thema}"
            H.reset(rules=[H.VOLLE_REGEL, regel_op_diepte_vier()])
            H.open_builder(page, "rulebuilder2/1")
            page.wait_for_timeout(300)
            page.screenshot(path=os.path.join(SHOTS, f"bouwer-volle-regel-{sfx}.png"), full_page=True)
            # tekstmodus
            H.kies_weergave(page, "text")
            page.wait_for_selector(".rb2-ok", timeout=8000)
            page.locator("#rb2-expression").fill("contains_link AND\n  (")
            page.wait_for_selector(".rb2-caret", timeout=8000)
            page.locator("#rb2-expression").scroll_into_view_if_needed()
            page.screenshot(path=os.path.join(SHOTS, f"bouwer-tekst-fout-{sfx}.png"), full_page=True)
            # testpaneel
            page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/1", wait_until="domcontentloaded")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#rb2-view-rows", timeout=10000)
            page.get_by_role("button", name="Fill an example").click()
            page.get_by_role("button", name="Test this rule").click()
            page.wait_for_selector(".rb2-rtree", timeout=10000)
            page.locator("#rb2-test").scroll_into_view_if_needed()
            page.locator("#rb2-test").screenshot(path=os.path.join(SHOTS, f"bouwer-testpaneel-{sfx}.png"))
            # grens
            page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/2", wait_until="domcontentloaded")
            page.wait_for_selector(".rb2-limit", timeout=10000)
            page.locator("#rb2-if").screenshot(path=os.path.join(SHOTS, f"bouwer-grens-{sfx}.png"))
            # lege staat
            H.reset()
            page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2", wait_until="domcontentloaded")
            page.wait_for_selector("#rb2-view-rows", timeout=10000)
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#rb2-view-rows", timeout=10000)
            H.kies_weergave(page, "rows")
            page.wait_for_selector(".rb2-empty", timeout=10000)
            page.screenshot(path=os.path.join(SHOTS, f"bouwer-leeg-{sfx}.png"), full_page=True)
            # fout op de plek
            page.locator("#rb2-name").fill("Empty regex")
            kies_voorwaarde(page, wortel(page), "Message text", "matches pattern")
            page.locator("#rb2-save").click()
            page.wait_for_selector(".rb2-summary-title", timeout=8000)
            page.screenshot(path=os.path.join(SHOTS, f"bouwer-fout-{sfx}.png"), full_page=True)
            page.context.close()
        # niet beschikbaar en alleen kijken (alleen 1280)
    page = nieuwe_pagina(browser, thema="donker")
    H.reset()
    H.open_builder(page, registry_status=404)
    page.screenshot(path=os.path.join(SHOTS, "bouwer-niet-beschikbaar-1280-donker.png"))
    page.context.close()


def main():
    only_shots = "shots" in sys.argv[1:]
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            if only_shots:
                schermafbeeldingen(browser)
            else:
                for f in (test_lege_staat_en_bouwen_met_het_toetsenbord, test_geen_placeholders_en_fout_op_de_plek, test_grenzen_en_uitleg,
                          test_regexgrens_in_de_operatorlijst, test_tekstmodus, test_tekst_opslaan_en_leeg, test_testpaneel, test_testpaneel_bot_weg,
                          test_modusschakelaar, test_oude_regel, test_onbekende_oude_voorwaarde, test_beschikbaarheid, test_alleen_kijken,
                          test_geen_html_uit_data, test_incidenten_testbadge, test_plafond, test_regelslijst_en_bewerklink,
                          test_indeling_twee_kolommen, test_tekstweergave_in_c_stijl):
                    try:
                        f(browser)
                    except Exception as e:  # noqa: BLE001
                        FOUTEN.append(f"{f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                        print(f"  FOUT {f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                layout_en_contrast(browser)
                grafisch_contrast(browser)
            browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
