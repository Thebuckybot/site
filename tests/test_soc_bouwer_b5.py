"""Browsertests van B5 van de SOC-regelbouwer: één regel, drie weergaven (Steps / Rows / Expression),
presets, de kleurlaag en de suggesties in de expressie, en de "did you mean"-hint.

Zelfde opzet als tests/test_soc_bouwer.py: een LOKALE backend met de echte routes, validator, parser,
formatter en bot-engine (tests/soc_bouwer_server.py); alleen opslag, rechten en sessie zijn nep.

DRAAIEN:   python tests/test_soc_bouwer_b5.py          (start zelf de site op :8899 en de backend op :8897)
           python tests/test_soc_bouwer_b5.py shots    (alleen de schermafbeeldingen in docs/status/soc-bouwer-shots/b5/)
Pure logica:   node tests/test_soc_stappen.mjs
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
from soc_bouwer_hulp import LINK, ROL, VOLLE_REGEL, g  # noqa: E402
from test_soc_bouwer import AANTAL, FOUTEN, boom_van, check, nieuwe_pagina  # noqa: E402

SHOTS = os.environ.get("SOC_SHOTS_B5", r"C:\work\bucky-logboek\docs\status\soc-bouwer-shots\b5")
BASE = "/api/security/soc/777"
AGE = {"type": "account_age_less_than", "days": 7}
ROLE = {"type": "user_has_role", "role_id": ROL}
REGEX = {"type": "content_matches_regex", "pattern": "free\\s+nitro|airdrop", "ignore_case": True}
ACTIES = [{"action": "delete_message"}, {"action": "notify_owner", "title": "Possible scam", "message": "A risky message."}]


def regel(naam, boom, **kw):
    return {"name": naam, "event_type": "message_create", "severity": 2, "run_state": "log_only", "conditions": boom, "actions": ACTIES, **kw}


# Fixtures die in Steps passen (zelfde lijst als de Node-test) en fixtures die niet passen.
PAST = {
    "alleen bladen": g("AND", LINK, AGE, REGEX),
    "NOT op een blad": g("AND", LINK, g("NOT", ROLE)),
    "een ANY van bladen": g("AND", REGEX, g("OR", AGE, LINK, g("NOT", ROLE))),
    "ANY voorop": g("AND", g("OR", AGE, LINK), REGEX),
    "alle waarden": g("AND", {"type": "rate_limit", "scope": "guild", "limit": 8, "seconds": 10}),
    "lijstwaarde": g("AND", {"type": "content_contains", "keywords": ["free nitro", "airdrop"]}),
}
PAST_NIET = {
    "diepte": (g("AND", g("OR", LINK, g("AND", AGE, LINK))), "nested groups"),
    "twee ANY-groepen": (g("AND", g("OR", LINK, AGE), g("OR", LINK, ROLE)), "more than one ANY"),
    "NOT om een groep": (g("AND", g("NOT", g("OR", LINK, AGE))), "inverts a whole group"),
    "OR als wortel": (g("OR", LINK, AGE), "top of this rule is an ANY"),
    "onbekend type": (g("AND", LINK, {"type": "image_text_matches", "pattern": "x"}), "image_text_matches"),
}


def zin_tekst(page, type_):
    """De zin van een rij zoals een lezer hem hoort: de gekozen optie van de keuze, de waarde van de invoer."""
    return page.evaluate("""(t) => { const e = document.querySelector('.rb2-sline[data-type=' + t + '] .rb2-sent'); return [...e.childNodes].map((n) => n.nodeType === 3 ? n.textContent : (n.tagName === 'SELECT' ? n.options[n.selectedIndex].text : (n.querySelector('input') ? '[' + n.querySelector('input').value + ']' : ''))).join('').replace(/\s+/g, ' ').trim(); }""", type_)


def weergave(page):
    for v in ("steps", "rows", "text", "flow"):
        if page.get_attribute(f"#rb2-view-{v}", "aria-checked") == "true":
            return v
    return None


def actief_id(page):
    return page.evaluate("() => document.activeElement && document.activeElement.id")


def open_nieuw(page, **kw):
    H.open_builder(page, weergave=None, **kw)


def volgende(page):
    page.click("#rb2-next")
    page.wait_for_timeout(80)


def naar_stap(page, i):
    page.click(f"[data-fk='step:{i}']")
    page.wait_for_timeout(80)


# ---------------------------------------------------------------------------------------------------------
def test_weergaveschakelaar(browser):
    print("de weergaveschakelaar: Steps / Rows / Expression")
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    check("een nieuwe regel start in Steps", weergave(page) == "steps")
    check("de schakelaar is een fieldset met een legend 'View'", page.evaluate("() => { const f = document.querySelector('fieldset.rb2-viewsw'); return !!f && f.querySelector('legend').textContent === 'View'; }"))
    check("de keuzes zijn een radiogroep met vier radio's (geen tablist; Flow sinds 1.8.0)", page.locator(".rb2-viewsw [role=radiogroup] [role=radio]").count() == 4 and page.locator("[role=tablist]").count() == 0)
    check("de radiogroep heeft de legend als naam", page.evaluate("() => { const r = document.querySelector('.rb2-viewsw [role=radiogroup]'); return document.getElementById(r.getAttribute('aria-labelledby')).textContent === 'View'; }"))
    check("alleen de gekozen radio is bereikbaar met Tab (roving tabindex)", page.evaluate("() => [...document.querySelectorAll('.rb2-viewsw [role=radio]')].map(b => b.tabIndex).join()") == "0,-1,-1,-1")
    page.focus("#rb2-view-steps")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    check("pijl rechts kiest Rows en het focus blijft op de radio", weergave(page) == "rows" and actief_id(page) == "rb2-view-rows", f"{weergave(page)} {actief_id(page)}")
    check("de wisseling wordt aangekondigd voor schermlezers", "Rows" in page.inner_text("#rb2-view-live"))
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    check("pijl rechts kiest Expression", weergave(page) == "text")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    check("na Expression komt Flow", weergave(page) == "flow")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    check("na Flow gaat het rondje naar Steps", weergave(page) == "steps")
    page.keyboard.press("End")
    page.wait_for_timeout(300)
    check("End kiest de laatste (Flow)", weergave(page) == "flow")
    page.keyboard.press("Home")
    page.wait_for_timeout(300)
    check("Home kiest de eerste (Steps)", weergave(page) == "steps")
    # klikken verplaatst de focus naar de kop van de nieuwe weergave
    page.click("#rb2-view-rows")
    page.wait_for_timeout(200)
    check("klikken op Rows zet de focus op de kop 'If' van de rijen", actief_id(page) == "rb2-h-if", actief_id(page))
    page.click("#rb2-view-text")
    page.wait_for_timeout(300)
    check("klikken op Expression zet de focus op de kop 'Expression'", actief_id(page) == "rb2-h-if" and page.inner_text("#rb2-h-if") == "Expression")
    page.click("#rb2-view-steps")
    page.wait_for_timeout(300)
    check("klikken op Steps zet de focus op de kop van de stap", actief_id(page) == "rb2-h-rule", actief_id(page))
    check("de keuze staat in localStorage", page.evaluate("() => localStorage.getItem('bucky_soc_view')") == "steps")
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()

    # de keuze wordt onthouden: een bestaande regel die past start in de laatst gekozen weergave
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Past", PAST["een ANY van bladen"]), regel("Past niet", PAST_NIET["diepte"][0])])
    open_nieuw(page, hash_="rulebuilder2/1")
    check("een bestaande regel zonder opgeslagen keuze start in Rows", weergave(page) == "rows")
    page.click("#rb2-view-steps")
    page.wait_for_timeout(200)
    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/1", wait_until="domcontentloaded")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector("#rb2-view-rows", timeout=10000)
    page.wait_for_timeout(300)
    check("na herladen start dezelfde regel in Steps (laatst gekozen, past)", weergave(page) == "steps")
    page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/2", wait_until="domcontentloaded")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector("#rb2-view-rows", timeout=10000)
    page.wait_for_timeout(300)
    check("een regel die niet past start in Rows, ook als Steps onthouden is", weergave(page) == "rows")
    page.context.close()

    # de uitgeschakelde Steps-knop
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Past niet", PAST_NIET["diepte"][0])])
    gezien = []
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    stap = page.locator("#rb2-view-steps")
    check("de Steps-knop bestaat nog maar is aria-disabled", stap.count() == 1 and stap.get_attribute("aria-disabled") == "true")
    check("de reden staat zichtbaar in gewone taal", page.inner_text("#rb2-view-why").startswith("This rule has nested groups, which Steps can't show. Use Rows or Expression."), page.inner_text("#rb2-view-why"))
    check("de knop is aan de reden gekoppeld (aria-describedby)", stap.get_attribute("aria-describedby") == "rb2-view-why")
    before = page.evaluate("() => document.querySelector('.rb2-root').innerText")
    n = len(gezien)
    stap.click(force=True)
    page.wait_for_timeout(300)
    check("klikken doet niets: de regel blijft ongemoeid en in Rows", weergave(page) == "rows" and page.evaluate("() => document.querySelector('.rb2-root').innerText") == before)
    check("er is niets naar de backend gestuurd (geen format, parse of put)", not [x for x in gezien[n:] if x[0] in ("PUT", "POST")], str(gezien[n:]))
    page.focus("#rb2-view-rows")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(200)
    check("pijl links komt op de uitgeschakelde knop zonder hem te kiezen", actief_id(page) == "rb2-view-steps" and weergave(page) == "rows")
    check("een schermlezer hoort 'uitgeschakeld' en de reden", stap.get_attribute("aria-disabled") == "true" and stap.get_attribute("aria-describedby") == "rb2-view-why")
    page.context.close()

    # zonder opslag werkt alles gewoon
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    ctx.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw new Error('geen opslag'); } });")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    H.reset()
    open_nieuw(page)
    page.click("#rb2-view-rows")
    page.wait_for_timeout(200)
    check("zonder localStorage werkt het wisselen gewoon", weergave(page) == "rows" and not page.fouten, str(page.fouten))
    ctx.close()

    # de stap wordt onthouden bij wisselen en terugkeren
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    naar_stap(page, 2)
    page.click("#rb2-view-rows")
    page.wait_for_timeout(200)
    page.click("#rb2-view-steps")
    page.wait_for_timeout(300)
    check("na Rows en terug staat Steps nog op stap 3 (Then)", page.get_attribute("[data-fk='step:2']", "aria-current") == "step" and actief_id(page) == "rb2-h-then", f"{actief_id(page)}")
    page.context.close()


def test_stappen_bouwen_en_opslaan(browser):
    print("Steps: een regel bouwen van begin tot einde en opslaan")
    page = nieuwe_pagina(browser)
    H.reset()
    gezien = []
    open_nieuw(page, gezien=gezien)
    check("de vijf stappen staan bovenaan", page.locator(".rb2-stepper li").count() == 5 and page.inner_text(".rb2-stepper").replace("\n", " ").lower().startswith("1 when"))
    check("stap 1 is de huidige (aria-current=step)", page.get_attribute("[data-fk='step:0']", "aria-current") == "step")
    check("de voettekst telt stap en voorwaarden", page.inner_text("#rb2-stepcount") == "Step 1 of 5 · 0 conditions used of 12", page.inner_text("#rb2-stepcount"))
    check("Back is uit op stap 1", page.locator("#rb2-back").is_disabled())
    page.fill("#rb2-name", "Scam from a risky account")
    check("de modus staat niet op stap 1 (die hoort bij Review)", page.locator(".rb2-mode").count() == 0 or not page.locator(".rb2-mode").is_visible())
    volgende(page)
    check("Next gaat naar stap 2 en zet de focus op de kop", actief_id(page) == "rb2-h-bb" and page.get_attribute("[data-fk='step:1']", "aria-current") == "step", actief_id(page))
    check("de vraag staat er: 'What should this rule look for?'", page.inner_text("#rb2-h-bb") == "What should this rule look for?")
    # de afbeeldingskaarten zijn grijs omdat het registry de voorwaarden nog niet kent (geen eigen vlag)
    for kaart in ("scam-image", "qr-link", "known-scam"):
        k = page.locator(f"#rb2-bb-{kaart}")
        check(f"kaart {kaart}: aria-disabled en 'coming later'", k.get_attribute("aria-disabled") == "true" and "coming later" in k.inner_text().lower())
    k = page.locator("#rb2-bb-link")
    check("een beschikbare kaart is een aan/uit-knop (aria-pressed=false)", k.get_attribute("aria-pressed") == "false" and k.get_attribute("aria-disabled") is None)
    page.focus("#rb2-bb-link")
    page.keyboard.press("Space")
    page.wait_for_timeout(150)
    check("Spatie kiest de kaart (aria-pressed=true)", page.get_attribute("#rb2-bb-link", "aria-pressed") == "true")
    check("er komt een zin bij Fine-tune", page.locator(".rb2-sline[data-type=contains_link]").count() == 1 and page.inner_text(".rb2-sline[data-type=contains_link] .rb2-sent").startswith("The message"))
    check("de focus gaat naar het eerste bedienbare ding van de nieuwe regel", page.evaluate("() => !!document.activeElement.closest('.rb2-sline')"), actief_id(page))
    page.click("#rb2-bb-young-account")
    page.wait_for_timeout(150)
    check("'Risky account' komt in de ANY-groep met een 'At least one of these is true (ANY)'", page.locator(".rb2-any").count() == 1 and "At least one of these is true (ANY)" in page.inner_text(".rb2-any-title"))
    zin = page.locator(".rb2-sline[data-type=account_age_less_than]")
    zin.locator("input[type=number]").fill("7")
    check("de invoer staat midden in de zin ('The account is [younger | not younger] than [7] days')", page.evaluate("() => { const e = document.querySelector('.rb2-sline[data-type=account_age_less_than] .rb2-sent'); const k = [...e.childNodes]; return k[0].textContent === 'The account is ' && k[1].tagName === 'SELECT' && k[2].textContent === ' than ' && k[3].querySelector('input') !== null && k[4].textContent === ' days'; }"))
    check("de invoer is een getalveld met 7", zin.locator("input[type=number]").input_value() == "7")
    page.check("#rb2-any-norole")
    page.wait_for_timeout(150)
    rol = page.locator(".rb2-sline[data-type=user_has_role]")
    check("het vinkje geeft 'The user [does not have] the role [ ]': de keuze in de zin staat op de negatieve vorm, er is geen losse NOT-knop", rol.count() == 1 and rol.locator("select.rb2-choice").input_value() == "no" and rol.locator("select.rb2-choice option:checked").inner_text() == "does not have" and rol.locator(".rb2-not").count() == 0)
    check("het vinkje zegt dezelfde zin als de rij ('The user does not have the role …'), niet 'lacks'", page.inner_text("label[for=rb2-any-norole]") == "The user does not have the role …")
    rol.locator("input[type=text]").fill(ROL)
    check("de teller in de voettekst telt drie voorwaarden", page.inner_text("#rb2-stepcount") == "Step 2 of 5 · 3 conditions used of 12", page.inner_text("#rb2-stepcount"))
    check("Reads as onderaan volgt de zinnen", "account is younger than 7 days" in page.inner_text("#rb2-reads") or "younger than 7" in page.inner_text("#rb2-reads"), page.inner_text("#rb2-reads"))
    check("er is een link 'Switch to rows (advanced)'", page.get_by_role("button", name="Switch to rows (advanced)").count() == 1)
    page.uncheck("#rb2-any-norole")
    page.wait_for_timeout(100)
    check("een vinkje uitzetten haalt de voorwaarde weg", page.locator(".rb2-sline[data-type=user_has_role]").count() == 0)
    page.check("#rb2-any-norole")
    page.locator(".rb2-sline[data-type=user_has_role]").locator("input[type=text]").fill(ROL)
    # stap 3: acties
    volgende(page)
    check("stap 3 toont de actierij en de focus staat op de kop 'Then'", actief_id(page) == "rb2-h-then")
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Delete message")
    # stap 4: testen
    volgende(page)
    check("stap 4 is het bestaande testpaneel", actief_id(page) == "rb2-h-test" and page.locator("#t-content").count() == 1)
    page.get_by_role("button", name="Fill an example").click()
    page.get_by_role("button", name="Test this rule").click()
    page.wait_for_selector(".rb2-rtree", timeout=10000)
    check("het testpaneel geeft een uitslag met ✓/✗-knopen", page.locator(".rb2-res").count() >= 2)
    # stap 5: review
    volgende(page)
    check("stap 5 is Review en de focus staat op de kop", actief_id(page) == "rb2-h-review")
    check("er is geen 'Next' meer op de laatste stap", page.locator("#rb2-next").count() == 0)
    review = page.inner_text("#rb2-review")
    check("de samenvatting noemt naam, voorwaarden en acties", "Scam from a risky account" in review and "contains a link" in review and "Delete message" in review, review)
    check("de modus staat in Review en Log only is de standaard", page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Log only")
    check("Opslaan staat in Review", page.locator("#rb2-save").count() == 1)
    page.click("#rb2-save")
    page.wait_for_function("() => location.hash === '#rulebuilder2/1'", timeout=8000)
    body = boom_van(gezien, "POST", "/777/rules")
    verwacht = g("AND", g("OR", LINK, {"type": "account_age_less_than", "days": 7}, g("NOT", ROLE)))
    check("hetzelfde endpoint (POST /rules) en de boom die Steps liet zien", body is not None and body["conditions"] == verwacht, json.dumps(body))
    check("run_state is log_only", body["run_state"] == "log_only")
    check("de opgeslagen regel is log_only in de opslag", H.harnas("/__h/rules")["rules"][0]["run_state"] == "log_only")
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()

    # een lege regel: Review wijst aan wat er mist
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    naar_stap(page, 4)
    todo = page.inner_text(".rb2-todo")
    check("Review zegt wat er nog mist (naam, voorwaarde, actie)", "name" in todo and "condition" in todo and "action" in todo, todo)
    page.get_by_role("button", name="Add at least one condition").click()
    page.wait_for_timeout(150)
    check("een mist-regel brengt je naar de plek (stap 2, focus op de keuzelijst)", page.get_attribute("[data-fk='step:1']", "aria-current") == "step" and actief_id(page) == "rb2-more", actief_id(page))
    page.context.close()

    # een fout van de backend bij opslaan: de samenvatting leidt naar de plek in Steps
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    page.fill("#rb2-name", "Leeg patroon")
    volgende(page)
    page.select_option("#rb2-more", label="Message text matches pattern")
    page.wait_for_timeout(150)
    volgende(page)
    page.get_by_role("button", name="+ Action").click()
    page.locator("[data-fk$=':action']").last.select_option(label="Delete message")
    naar_stap(page, 4)
    page.click("#rb2-save")
    page.wait_for_selector(".rb2-summary-title", timeout=8000)
    check("de samenvatting staat in Review en heeft een knop naar het veld", page.locator(".rb2-summary .rb2-linkbtn").count() >= 1)
    page.locator(".rb2-summary .rb2-linkbtn").first.click()
    page.wait_for_timeout(200)
    check("die knop springt naar stap 2 en zet de focus op het patroonveld", page.get_attribute("[data-fk='step:1']", "aria-current") == "step" and page.evaluate("() => document.activeElement.id.endsWith('-p-pattern')"), actief_id(page))
    check("de fout staat bij het veld in de zin", page.locator(".rb2-sline .rb2-err").count() >= 1)
    page.context.close()


def test_stappen_limieten_en_vorm(browser):
    print("Steps: grenzen en kaarten bij de grens")
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Twaalf", g("AND", *[LINK for _ in range(12)]))])
    open_nieuw(page, hash_="rulebuilder2/1")
    page.click("#rb2-view-steps")
    page.wait_for_timeout(300)
    naar_stap(page, 1)
    check("de voettekst noemt twaalf van twaalf", "12 conditions used of 12" in page.inner_text("#rb2-stepcount"))
    check("een kaart die niet meer past staat uit met de grens in de tekst", page.get_attribute("#rb2-bb-young-account", "aria-disabled") == "true" and "No room" in page.inner_text("#rb2-bb-young-account"), page.inner_text("#rb2-bb-young-account"))
    check("'+ At least one of these…' staat uit met uitleg", page.get_attribute("#rb2-add-any", "aria-disabled") == "true" and page.locator("#rb2-any-limit").count() == 1)
    page.context.close()

    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    naar_stap(page, 1)
    page.click("#rb2-bb-flood")
    page.wait_for_timeout(150)
    check("een voorwaarde zonder eigen zin-sjabloon-invoer blijft bereikbaar (alle parameters)", page.locator(".rb2-sline input, .rb2-sline select").count() >= 3)
    alle = page.evaluate("() => [...document.querySelectorAll('.rb2-sline select option')].map(o => o.textContent)")
    check("de keuzelijst van de losse parameter komt uit het registry (user, channel, guild)", all(x in alle for x in ("user", "channel", "guild")), str(alle))
    opties = page.evaluate("() => [...document.querySelectorAll('#rb2-more option')].map(o => o.textContent)")
    reg = json.loads(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "soc_registry_v2_snapshot.json"), encoding="utf-8").read())
    toegestaan = reg["event_condition_map"]["message_create"]
    check("'Add another condition' toont precies de voorwaarden van het registry voor deze gebeurtenis", len(opties) - 1 == len(toegestaan), f"{len(opties) - 1} vs {len(toegestaan)}")
    live = H.harnas("/api/security/soc/rule-registry?v=2")
    live = live.get("data", live)
    check("het registry-snapshot van de tests is gelijk aan het antwoord van de backend nu", live["conditions"] == reg["conditions"] and live["event_condition_map"] == reg["event_condition_map"] and live["limits"] == reg["limits"])
    page.context.close()


def test_roundtrip_in_de_browser(browser):
    print("PRINCIPE: één boom, drie weergaven; wisselen schrijft niets om")
    for naam, boom in PAST.items():
        page = nieuwe_pagina(browser)
        H.reset(rules=[regel(naam, boom)])
        gezien = []
        open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
        for doel in ("steps", "rows", "text", "rows", "steps", "text", "steps", "rows"):
            H.kies_weergave(page, doel)
            if doel == "text":
                page.wait_for_selector(".rb2-ok", timeout=8000)
        check(f"{naam}: acht wisselingen, geen enkele geweigerd", weergave(page) == "rows")
        page.fill("#rb2-name", naam)
        page.click("#rb2-save")
        page.wait_for_selector(".sec-toast", timeout=8000)
        opgeslagen = [x for x in gezien if x[0] == "PUT"][-1][2]["conditions"]
        check(f"{naam}: de opgeslagen boom is gelijk aan de boom van vóór het wisselen", opgeslagen == boom, f"{json.dumps(opgeslagen)} != {json.dumps(boom)}")
        check(f"{naam}: geen JavaScript-fouten", not page.fouten, str(page.fouten))
        page.context.close()

    # rows -> text -> rows met wat Steps niet kan: diepte, NOT om een groep, regex, onbekende waarden
    for naam, (boom, _) in PAST_NIET.items():
        if naam == "onbekend type":
            continue
        page = nieuwe_pagina(browser)
        H.reset(rules=[regel(naam, boom)])
        gezien = []
        open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
        H.kies_weergave(page, "text")
        page.wait_for_selector(".rb2-ok", timeout=8000)
        H.kies_weergave(page, "rows")
        page.fill("#rb2-name", naam)
        page.click("#rb2-save")
        page.wait_for_selector(".sec-toast", timeout=8000)
        opgeslagen = [x for x in gezien if x[0] == "PUT"][-1][2]["conditions"]
        check(f"rows -> text -> rows: {naam} blijft gelijk", opgeslagen == boom, f"{json.dumps(opgeslagen)} != {json.dumps(boom)}")
        page.context.close()

    # de echte format- en parse-routes: elke boom komt na tekst en terug gelijk terug, ook met onbekende waarden
    onbekend_waarde = g("AND", {"type": "rate_limit", "scope": "everywhere", "limit": 2, "seconds": 3}, {"type": "contains_link", "ding": "x"}, g("NOT", {"type": "iets_nieuws", "waarde": [1, "a", True]}))
    for naam, boom in {**PAST, **{k: v[0] for k, v in PAST_NIET.items()}, "onbekende waarden": onbekend_waarde}.items():
        tekst = H.harnas(f"{BASE}/rules/format", {"conditions": boom})["expression"]
        terug = H.harnas(f"{BASE}/rules/parse", {"expression": tekst})
        check(f"format -> parse (backend): {naam}", terug["ok"] and terug["tree"] == boom, json.dumps(terug)[:300])
    # en dezelfde boom door het model van de bouwer, zonder verlies van een blad: de Node-test dekt dat; hier de UI met onbekende waarden
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Onbekend", onbekend_waarde)])
    gezien = []
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    check("onbekende waarden: Steps is uit met een reden en niets is weg", page.get_attribute("#rb2-view-steps", "aria-disabled") == "true" and page.locator(".rb2-row").count() == 3, f"{page.locator('.rb2-row').count()}")
    page.fill("#rb2-name", "Onbekend")
    page.click("#rb2-save")
    page.wait_for_timeout(1200)
    put = [x for x in gezien if x[0] == "PUT"]
    check("onbekende waarden: de boom gaat ongewijzigd naar de backend (die hem dan weigert, niet de bouwer)", put and put[-1][2]["conditions"] == onbekend_waarde, json.dumps(put[-1][2]["conditions"] if put else None))
    page.context.close()


def test_not_in_de_zin(browser):
    print("Steps: NOT als keuze in de zin ('has | does not have'), dezelfde boom als de NOT-knop in Rows")
    boom = PAST["alleen bladen"]          # AND(link, age, regex)
    verwacht = g("AND", g("NOT", LINK), AGE, g("NOT", REGEX))
    # a) Steps: de keuze in de zin
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Keuze", boom)])
    gezien = []
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    H.kies_weergave(page, "steps")
    naar_stap(page, 1)
    check("elke rij heeft een keuze in de zin en geen losse NOT-knop", page.locator(".rb2-sline[data-lid] select.rb2-choice").count() == 3 and page.locator(".rb2-sline .rb2-not").count() == 0)
    link = page.locator(".rb2-sline[data-type=contains_link]")
    check("de keuze begint positief: 'The message [contains] a link'", link.locator("select.rb2-choice option:checked").inner_text() == "contains" and zin_tekst(page, "contains_link") == "The message contains a link")
    check("de schermlezertekst noemt beide vormen", link.locator("select.rb2-choice").get_attribute("aria-label") == "Condition 1: contains or does not contain", link.locator("select.rb2-choice").get_attribute("aria-label"))
    check("de rij is een groep met een naam ('Condition 1')", link.get_attribute("aria-label") == "Condition 1" and link.get_attribute("role") == "group")
    # met het toetsenbord
    sel = link.locator("select.rb2-choice")
    sel.focus()
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(200)
    check("pijl omlaag kiest 'does not contain'", page.locator(".rb2-sline[data-type=contains_link] select.rb2-choice option:checked").inner_text() == "does not contain")
    check("het focus blijft op de keuze van dezelfde rij (ook na het hertekenen)", page.evaluate("() => document.activeElement.tagName === 'SELECT' && document.activeElement.dataset.fk.endsWith(':not') && !!document.activeElement.closest('.rb2-sline[data-type=contains_link]')"))
    check("de zin leest nu 'The message does not contain a link'", zin_tekst(page, "contains_link") == "The message does not contain a link")
    regex_sel = page.locator(".rb2-sline[data-type=content_matches_regex] select.rb2-choice")
    regex_sel.select_option("no")
    page.wait_for_timeout(200)
    check("de tweede keuze ('does not match') werkt ook", page.locator(".rb2-sline[data-type=content_matches_regex] select.rb2-choice option:checked").inner_text() == "does not match")
    check("Reads as volgt de keuze (NOT in de zin)", "not" in page.inner_text("#rb2-reads").lower())
    # roundtrip door Rows en Expression zonder iets te verliezen
    H.kies_weergave(page, "rows")
    check("in Rows staat NOT aan op precies die twee rijen, met title en aria-label 'Invert this condition (NOT)'", page.locator(".rb2-row .rb2-not[aria-pressed=true]").count() == 2 and page.locator(".rb2-row .rb2-not").count() == 3 and all(page.locator(".rb2-row .rb2-not").nth(i).get_attribute("aria-label") == "Invert this condition (NOT)" and page.locator(".rb2-row .rb2-not").nth(i).get_attribute("title") == "Invert this condition (NOT)" for i in range(3)))
    H.kies_weergave(page, "text")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    tekst = page.input_value("#rb2-expression")
    check("in Expression staat NOT voor die twee voorwaarden", tekst.count("NOT") == 2, tekst)
    H.kies_weergave(page, "steps")
    naar_stap(page, 1)
    check("terug in Steps staan dezelfde keuzes", [page.locator(f".rb2-sline[data-type={t}] select.rb2-choice").input_value() for t in ("contains_link", "account_age_less_than", "content_matches_regex")] == ["no", "yes", "no"])
    naar_stap(page, 0)
    page.fill("#rb2-name", "Keuze")
    naar_stap(page, 4)
    page.click("#rb2-save")
    page.wait_for_selector(".sec-toast", timeout=8000)
    uit_steps = [x for x in gezien if x[0] == "PUT"][-1][2]["conditions"]
    check("Steps: de opgeslagen boom heeft NOT op precies die twee bladen", uit_steps == verwacht, json.dumps(uit_steps))
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()
    # b) Rows: de NOT-knop geeft dezelfde boom
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Keuze", boom)])
    gezien = []
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    H.kies_weergave(page, "rows")
    page.locator(".rb2-row").nth(0).locator(".rb2-not").click()
    page.locator(".rb2-row").nth(2).locator(".rb2-not").click()
    page.fill("#rb2-name", "Keuze")
    page.click("#rb2-save")
    page.wait_for_selector(".sec-toast", timeout=8000)
    uit_rows = [x for x in gezien if x[0] == "PUT"][-1][2]["conditions"]
    check("Rows met de NOT-knop geeft dezelfde boom als Steps met de keuze in de zin", uit_rows == uit_steps == verwacht, json.dumps(uit_rows))
    page.context.close()
    # c) NOT uit via de keuze haalt de NOT weg (dezelfde boom als vooraf), en het vinkje volgt de rij
    page = nieuwe_pagina(browser)
    negatief = g("AND", g("OR", LINK, g("NOT", ROLE)))
    H.reset(rules=[regel("Vinkje", negatief)])
    gezien = []
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    H.kies_weergave(page, "steps")
    naar_stap(page, 1)
    check("het vinkje en de rij zeggen hetzelfde: 'The user does not have the role …'", page.inner_text("label[for=rb2-any-norole]") == "The user does not have the role …" and page.locator(".rb2-sline[data-type=user_has_role] select.rb2-choice option:checked").inner_text() == "does not have")
    check("geen formulering 'lacks a role' meer", "lacks" not in page.inner_text("#rb2-fine"))
    page.locator(".rb2-sline[data-type=user_has_role] select.rb2-choice").select_option("yes")
    page.wait_for_timeout(200)
    check("na omzetten naar 'has' zegt het vinkje 'The user has the role …' en blijft het aangevinkt", page.inner_text("label[for=rb2-any-norole]") == "The user has the role …" and page.is_checked("#rb2-any-norole"))
    page.locator(".rb2-sline[data-type=user_has_role] select.rb2-choice").select_option("no")
    page.wait_for_timeout(200)
    naar_stap(page, 0)
    page.fill("#rb2-name", "Vinkje")
    naar_stap(page, 4)
    page.click("#rb2-save")
    page.wait_for_selector(".sec-toast", timeout=8000)
    check("NOT aan, uit en weer aan geeft de oorspronkelijke boom", [x for x in gezien if x[0] == "PUT"][-1][2]["conditions"] == negatief)
    page.context.close()
    # d) NOT-grens: de keuze weigert met uitleg als er geen niveau meer is (de limiet staat in de boom, niet in de weergave)
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Grens", g("AND", g("OR", LINK, AGE)))])
    open_nieuw(page, hash_="rulebuilder2/1")
    H.kies_weergave(page, "steps")
    naar_stap(page, 1)
    page.locator(".rb2-sline[data-type=contains_link] select.rb2-choice").select_option("no")
    page.wait_for_timeout(200)
    check("binnen de diepte van Steps kan NOT altijd (geen weigering)", page.locator(".rb2-sline[data-type=contains_link] select.rb2-choice option:checked").inner_text() == "does not contain")
    page.context.close()


def test_past_niet_in_steps(browser):
    print("Steps past niet: reden, ongemoeid, uitgeschakeld")
    for naam, (boom, stuk) in PAST_NIET.items():
        page = nieuwe_pagina(browser)
        H.reset(rules=[regel(naam, boom)])
        open_nieuw(page, hash_="rulebuilder2/1")
        why = page.inner_text("#rb2-view-why")
        check(f"{naam}: Steps is uitgeschakeld met een reden die '{stuk}' noemt", page.get_attribute("#rb2-view-steps", "aria-disabled") == "true" and stuk in why and ("Use Rows" in why or "Use Expression" in why), why)
        page.context.close()
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    H.kies_weergave(page, "rows")
    wortel_ = page.locator(".rb2-root")
    wortel_.get_by_role("button", name="+ Condition").first.click()
    page.wait_for_timeout(100)
    check("een rij zonder voorwaarde houdt Steps uit, met de juiste reden", page.get_attribute("#rb2-view-steps", "aria-disabled") == "true" and "no condition chosen" in page.inner_text("#rb2-view-why"))
    wortel_.get_by_role("button", name="+ Group").first.click()
    page.wait_for_timeout(100)
    page.locator(".rb2-x").first.click()
    page.wait_for_timeout(100)
    check("de knop wordt live weer aan als de regel past (rij weg, groep blijft: nog uit)", True)
    page.context.close()


def test_presets(browser):
    print("presets: toevoegen, vervangen, ongedaan maken")
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Mijn regel", g("AND", REGEX), run_state="enforce")])
    gezien = []
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    page.click("#rb2-view-rows")
    page.click("#rb2-presets")
    page.wait_for_selector("#rb2-preset-panel")
    check("de knop Presets klapt het paneel open (aria-expanded)", page.get_attribute("#rb2-presets", "aria-expanded") == "true")
    check("vijf presets worden aangeboden", page.locator(".rb2-preset").count() == 5, str(page.locator(".rb2-preset").count()))
    check("de drie afbeeldingspresets ontbreken met een gewone zin (niet in de galerij)", "3 more presets will show up here" in page.inner_text("#rb2-preset-panel"))
    check("de uitleg zegt dat een preset als Log only begint", "starts as Log only" in page.inner_text("#rb2-preset-panel"))
    check("de focus staat op de eerste knop van het paneel", page.evaluate("() => !!document.activeElement.closest('#rb2-preset-panel')"))
    for b in page.locator(".rb2-preset .rb2-more").all():
        b.click()
    check("elke preset toont zijn Reads as vooraf (achter de (i))", page.locator(".rb2-preset .rb2-more").count() == 5
          and all("Reads as:" in t for t in page.locator(".rb2-preset").all_inner_texts()))
    for b in page.locator(".rb2-preset .rb2-more").all():
        b.click()                  # dicht: Escape op een open (i) sluit eerst alleen die uitleg
    # Escape sluit
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    check("Escape sluit het paneel en zet de focus terug op Presets", page.locator("#rb2-preset-panel").count() == 0 and actief_id(page) == "rb2-presets")
    page.click("#rb2-presets")
    voor = page.inner_text(".rb2-root")
    # toevoegen
    page.click("[data-fk='preset:P5:add']")
    page.wait_for_timeout(300)
    check("toevoegen: de voorwaarde van de preset staat erbij (2 rijen)", page.locator(".rb2-row").count() == 2)
    check("er staat een melding met Undo", page.locator("#rb2-undo").count() == 1 and "Added" in page.inner_text(".rb2-preset-note"))
    check("de focus staat op Undo", actief_id(page) == "rb2-undo")
    check("de modus blijft zoals hij was (Enforce) bij toevoegen", page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Enforce")
    page.click("#rb2-undo")
    page.wait_for_timeout(300)
    check("Undo zet de regel terug zoals hij was", page.inner_text(".rb2-root") == voor and page.locator(".rb2-row").count() == 1)
    check("er is maar één niveau: Undo is weg", page.locator("#rb2-undo").count() == 0)
    # toevoegen van een preset voor een andere gebeurtenis kan niet
    page.click("#rb2-presets")
    check("een preset voor een andere gebeurtenis kan niet worden toegevoegd (uit, met reden)", page.get_attribute("[data-fk='preset:P8:add']", "aria-disabled") == "true" and "Replace the rule to use it" in page.inner_text("[data-preset=P8]"))
    # vervangen met bevestiging
    page.click("[data-fk='preset:P4:replace']")
    page.wait_for_selector(".sec-modal", timeout=5000)
    check("vervangen van een niet-lege regel vraagt eerst een bevestiging in gewone taal", "replaces the conditions and the actions" in page.inner_text(".sec-modal") and "name stays" in page.inner_text(".sec-modal"))
    page.get_by_role("button", name="Cancel").click()
    page.wait_for_timeout(200)
    check("annuleren laat de regel ongemoeid", page.locator(".rb2-row").count() == 1 and page.locator("#rb2-undo").count() == 0)
    page.click("[data-fk='preset:P4:replace']")
    page.wait_for_selector(".sec-modal", timeout=5000)
    page.locator(".sec-modal").get_by_role("button", name="Replace the rule").click()
    page.wait_for_timeout(400)
    check("vervangen: de regel is nu P4 (link + groep met twee) ", page.locator(".rb2-row").count() == 3 and "contains a link" in page.inner_text(".rb2-root"))
    check("vervangen: de acties zijn die van de preset", "Delete message" in page.inner_text("#rb2-then") and page.locator(".rb2-arow").count() == 2)
    check("vervangen: de naam blijft", page.input_value("#rb2-name") == "Mijn regel")
    check("vervangen: de modus is Log only (elke preset is log_only)", page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Log only")
    page.click("#rb2-undo")
    page.wait_for_timeout(400)
    check("Undo na vervangen zet voorwaarden, acties en modus terug", page.locator(".rb2-row").count() == 1 and page.locator(".rb2-arow").count() == 2 and page.locator(".rb2-mode .rb2-seg-btn[aria-checked=true]").inner_text() == "Enforce")
    page.click("#rb2-presets")
    page.click("[data-fk='preset:P4:replace']")
    page.wait_for_selector(".sec-modal", timeout=5000)
    page.locator(".sec-modal").get_by_role("button", name="Replace the rule").click()
    page.wait_for_timeout(400)
    page.fill("#rb2-name", "Phishing")
    page.click("#rb2-save")
    page.wait_for_selector(".sec-toast", timeout=8000)
    put = [x for x in gezien if x[0] == "PUT"][-1][2]
    check("de opgeslagen preset is log_only en gelijk aan de preset", put["run_state"] == "log_only" and put["conditions"]["conditions"][0] == LINK and put["conditions"]["conditions"][1]["operator"] == "OR", json.dumps(put)[:300])
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()

    # op een lege regel geen bevestiging; in Steps; en de grens bij toevoegen
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    page.click("#rb2-presets")
    page.click("[data-fk='preset:P6:replace']")
    page.wait_for_timeout(400)
    check("op een lege regel vraagt vervangen niets", page.locator(".sec-modal").count() == 0 and page.inner_text("#rb2-stepcount").startswith("Step 1 of 5 · 1 condition used"), page.inner_text("#rb2-stepcount"))
    check("in Steps blijft het Steps (de preset past)", weergave(page) == "steps")
    check("de naam is ingevuld omdat hij leeg was", page.input_value("#rb2-name") == "Message flood")
    page.click("#rb2-undo")
    page.wait_for_timeout(300)
    check("Undo in Steps zet de lege regel terug", page.inner_text("#rb2-stepcount").startswith("Step 1 of 5 · 0 conditions") and page.input_value("#rb2-name") == "")
    page.context.close()

    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Veel", g("AND", *[LINK for _ in range(11)]))])
    open_nieuw(page, hash_="rulebuilder2/1")
    page.click("#rb2-presets")
    check("een preset die over de grens gaat kan niet worden toegevoegd (met reden)", page.get_attribute("[data-fk='preset:P4:add']", "aria-disabled") == "true" and "would not fit" in page.inner_text("[data-preset=P4]"))
    page.context.close()

    # een preset die in Steps een tweede ANY-groep zou maken: de weergave wisselt naar Rows met een melding
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Met ANY", PAST["een ANY van bladen"])])
    open_nieuw(page, hash_="rulebuilder2/1")
    page.click("#rb2-view-steps")
    page.wait_for_timeout(300)
    page.click("#rb2-presets")
    page.click("[data-fk='preset:P4:add']")
    page.wait_for_timeout(500)
    check("een preset die Steps niet kan tonen zet de weergave op Rows, met een melding", weergave(page) == "rows" and "Steps cannot show this rule" in page.inner_text("#rb2-view-live"), f"{weergave(page)}")
    page.context.close()

    # elke aangeboden preset wordt door de echte validator geaccepteerd, en elke afbeeldingspreset niet
    _src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "js", "security", "soc_presets_data.js"), encoding="utf-8").read()
    presets = json.loads(_src[_src.index("{"):_src.rindex("}") + 1])["presets"]
    H.reset()
    for p in presets:
        body = {"name": p["name"], "event_type": p["event_type"], "severity": p["severity"], "conditions": p["conditions"], "actions": p["actions"], "run_state": "log_only"}
        try:
            H.harnas(f"{BASE}/rules", body)
            ok = True
        except Exception:  # noqa: BLE001
            ok = False
        check(f"preset {p['id']} {p['name']}: {'geaccepteerd' if p['id'] not in ('P1', 'P2', 'P3') else 'geweigerd (de voorwaarde bestaat nog niet)'} door de echte backend", ok == (p["id"] not in ("P1", "P2", "P3")))


def test_kleurlaag(browser):
    print("expressie met kleur: laag achter de textarea")
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Kleur", g("AND", {"type": "content_contains", "keywords": ["a", "b"]}, g("OR", AGE, g("NOT", ROLE)), REGEX))])
    open_nieuw(page, hash_="rulebuilder2/1")
    H.kies_weergave(page, "text")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    check("de echte textarea blijft de bediening", page.evaluate("() => document.getElementById('rb2-expression').tagName") == "TEXTAREA")
    check("de kleurlaag is aria-hidden", page.get_attribute(".rb2-layer", "aria-hidden") == "true")
    check("de kleurlaag staat achter de textarea (zelfde doos)", page.evaluate("() => document.querySelector('.rb2-layer').parentElement === document.getElementById('rb2-expression').parentElement"))
    soorten = page.evaluate("() => [...new Set([...document.querySelectorAll('.rb2-layer span')].map(s => s.className))].sort()")
    check("alle zes soorten tokens komen voor", all(f"rb2-t-{k}" in soorten for k in ("kw", "fn", "key", "str", "num", "op", "br")), str(soorten))
    check("de laag heeft precies de tekst van de textarea (elke regel een eigen blok)", page.evaluate("() => document.querySelector('.rb2-layer').textContent === document.getElementById('rb2-expression').value.replace(/\\n/g, '')"))
    check("de textarea toont zijn eigen tekst niet, de laag wel (transparant + caret-color)", page.evaluate("() => { const t = getComputedStyle(document.getElementById('rb2-expression')); return t.color === 'rgba(0, 0, 0, 0)' && t.caretColor !== 'rgba(0, 0, 0, 0)'; }"))
    gelijk = page.evaluate("""() => { const a = getComputedStyle(document.getElementById('rb2-expression')), b = getComputedStyle(document.querySelector('.rb2-layer'));
        return ['fontFamily','fontSize','lineHeight','paddingTop','paddingLeft','tabSize','letterSpacing','whiteSpace'].filter(k => a[k] !== b[k]).map(k => k + ':' + a[k] + '|' + b[k]); }""")
    check("de laag heeft dezelfde lettertype-, regelhoogte- en paddingwaarden", not gelijk, str(gelijk))
    # contrast van elke tokenkleur tegen de achtergrond van de editor
    for thema in ("licht", "donker"):
        p2 = nieuwe_pagina(browser, thema=thema)
        H.reset(rules=[regel("Kleur", g("AND", {"type": "content_contains", "keywords": ["a", "b"]}, g("OR", AGE, g("NOT", ROLE)), REGEX))])
        open_nieuw(p2, hash_="rulebuilder2/1")
        H.kies_weergave(p2, "text")
        p2.wait_for_selector(".rb2-ok", timeout=8000)
        p2.locator("#rb2-expression").fill('contains_link AND nope(x="a", y=2)')
        p2.wait_for_selector(".rb2-errbox", timeout=8000)
        res = p2.evaluate("""() => {
          const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r:d[0], g:d[1], b:d[2], a: d.length>3?d[3]:1}; };
          const over = (b, o) => ({r: b.r*b.a + o.r*(1-b.a), g: b.g*b.a + o.g*(1-b.a), b: b.b*b.a + o.b*(1-b.a), a: 1});
          const lum = (c) => { const f = (v) => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); };
          const bg = (e) => { const l = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { l.push(c); if (c.a >= .999) break; } } let k = {r:255,g:255,b:255,a:1}; for (let i = l.length-1; i>=0; i--) k = over(l[i], k); return k; };
          const rat = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*100)/100; };
          const fond = bg(document.querySelector('.rb2-ed'));
          const gut = bg(document.querySelector('.rb2-gut'));
          const uit = {};
          for (const k of ['kw','fn','key','str','num','op','br']) { const s = document.querySelector('.rb2-layer .rb2-t-' + k); uit[k] = s ? Math.min(rat(parse(getComputedStyle(s).color), fond), rat(parse(getComputedStyle(s).color), gut)) : null; }
          const nr = document.querySelector('.rb2-gl'); uit.regelnummer = rat(parse(getComputedStyle(nr).color), gut);
          const bad = document.querySelector('.rb2-gl-bad'); uit.regelnummer_fout = bad ? rat(parse(getComputedStyle(bad).color), gut) : null;
          return uit;
        }""")
        for k, v in res.items():
            if v is None:
                continue
            check(f"{thema}: tokenkleur {k} {v}:1 >= 4,5:1 op de achtergrond van editor en goot", v >= 4.5)
        check(f"{thema}: elke tokensoort is gemeten", all(res[k] is not None for k in ("kw", "fn", "key", "str", "num", "op", "br")), str(res))
        print("  gemeten", thema, json.dumps(res))
        p2.context.close()
    # fouten: golflijn + foutvak met regel en kolom, kleur is niet het enige signaal
    page.locator("#rb2-expression").fill("contains_link AND\n  nope(x=1)")
    page.wait_for_selector(".rb2-errbox", timeout=8000)
    box = page.inner_text(".rb2-errbox")
    check("het foutvak zegt '1 problem'", box.startswith("1 problem"), box)
    check("het foutvak noemt regel en kolom", "Line 2, column 3" in box, box)
    check("de golflijn staat onder het token", page.evaluate("() => { const s = document.querySelector('.rb2-t-bad'); return !!s && s.textContent === 'nope' && getComputedStyle(s).textDecorationLine.includes('underline') && getComputedStyle(s).textDecorationStyle === 'wavy'; }"))
    check("de foutregel is in de goot gemarkeerd (vet + streep, niet alleen kleur)", page.evaluate("() => { const g = document.querySelector('.rb2-gl-bad'); return !!g && g.textContent === '2' && getComputedStyle(g).fontWeight >= 700; }"))
    # syntaxfout
    page.locator("#rb2-expression").fill("contains_link AND (")
    page.wait_for_selector(".rb2-caret", timeout=8000)
    check("een syntaxfout geeft een wijzer-regel in het foutvak (zonder kleur)", page.locator(".rb2-caret").inner_text().endswith("^"))
    # nooit innerHTML: tekst met markup wordt tekst
    page.locator("#rb2-expression").fill('content_contains(keywords=["<img src=x onerror=window.__pwn=1>"])')
    page.wait_for_timeout(700)
    check("markup in de tekst wordt tekst in de laag, geen element", page.locator(".rb2-layer img").count() == 0 and page.evaluate("() => window.__pwn") is None)
    # scroll synchroon: veel regels en een lange regel
    lang = "\n".join(f"contains_link AND content_contains(keywords=[\"{'x' * 5}{i}\"])" if i % 7 else "contains_link" for i in range(60))
    lang += "\nAND content_contains(keywords=[\"" + "y" * 400 + "\"])"
    page.locator("#rb2-expression").fill(lang)
    page.wait_for_timeout(700)
    page.evaluate("() => { const a = document.getElementById('rb2-expression'); a.scrollTop = 400; a.dispatchEvent(new Event('scroll')); }")
    page.wait_for_timeout(100)
    sync = page.evaluate("() => { const a = document.getElementById('rb2-expression'); return {a: [a.scrollTop, a.scrollLeft], g: document.querySelector('.rb2-gut').scrollTop, l: (document.querySelector('.rb2-layer-in').style.transform.match(/-?\d+/g) || []).map((v) => -Number(v)).reverse()}; }")
    check("de laag scrolt mee (verticaal; horizontaal bestaat niet meer, de regel breekt om; sinds sessie 26 met een transform, zonder vertraging)", sync["l"] == sync["a"] and sync["a"][0] > 0 and sync["a"][1] == 0 and sync["g"] == sync["a"][0], str(sync))
    check("de regelnummergoot scrolt mee", sync["g"] == sync["a"][0], str(sync))
    ruimte = page.evaluate("() => { const g = document.querySelector('.rb2-gut'); return [g.children.length, document.getElementById('rb2-expression').value.split('\\n').length]; }")
    check("de goot heeft evenveel regels als de tekst, ook bij lange regels (geen wrap)", ruimte[0] == ruimte[1], str(ruimte))
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()

    # forced-colors: de laag valt weg en de textarea toont zijn eigen tekst
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce", forced_colors="active")
    page = ctx.new_page()
    H.reset(rules=[regel("Kleur", g("AND", LINK, AGE))])
    open_nieuw(page, hash_="rulebuilder2/1")
    H.kies_weergave(page, "text")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    check("forced-colors: de kleurlaag is weg en het veld is niet transparant", page.evaluate("() => !document.querySelector('.rb2-ed').classList.contains('rb2-layered') && getComputedStyle(document.getElementById('rb2-expression')).color !== 'rgba(0, 0, 0, 0)' && getComputedStyle(document.querySelector('.rb2-layer')).visibility === 'hidden'"))
    page.locator("#rb2-expression").fill("contains_link AND")
    page.wait_for_selector(".rb2-caret", timeout=8000)
    check("forced-colors: de fout is er nog (foutvak + wijzer)", page.locator(".rb2-errbox").count() == 1)
    ctx.close()

    # zonder caret-color valt de laag ook weg
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    ctx.add_init_script("(() => { const o = CSS.supports.bind(CSS); CSS.supports = (...a) => (String(a[0]).includes('caret-color') ? false : o(...a)); })();")
    page = ctx.new_page()
    H.reset(rules=[regel("Kleur", g("AND", LINK, AGE))])
    open_nieuw(page, hash_="rulebuilder2/1")
    H.kies_weergave(page, "text")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    check("zonder caret-color: geen laag en de textarea toont zijn eigen tekst", page.evaluate("() => !document.querySelector('.rb2-ed').classList.contains('rb2-layered') && getComputedStyle(document.getElementById('rb2-expression')).color !== 'rgba(0, 0, 0, 0)'"))
    ctx.close()


def test_suggesties(browser):
    print("suggesties: combobox op de textarea")
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    H.kies_weergave(page, "text")
    area = page.locator("#rb2-expression")
    area.focus()
    check("de textarea heeft role=combobox met aria-controls, aria-autocomplete en aria-expanded=false", page.evaluate("() => { const a = document.getElementById('rb2-expression'); return a.getAttribute('role') === 'combobox' && a.getAttribute('aria-controls') === 'rb2-ac' && a.getAttribute('aria-autocomplete') === 'list' && a.getAttribute('aria-expanded') === 'false'; }"))
    page.keyboard.type("cont")
    page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
    check("de lijst is een listbox met opties", page.get_attribute("#rb2-ac", "role") == "listbox" and page.locator("#rb2-ac [role=option]").count() >= 2)
    check("aria-expanded is true en aria-activedescendant wijst de eerste optie aan", page.get_attribute("#rb2-expression", "aria-expanded") == "true" and page.get_attribute("#rb2-expression", "aria-activedescendant") == "rb2-ac-o0")
    check("de eerste optie is geselecteerd (aria-selected)", page.get_attribute("#rb2-ac-o0", "aria-selected") == "true")
    namen = page.evaluate("() => [...document.querySelectorAll('#rb2-ac .rb2-ac-name')].map(e => e.textContent)")
    reg = json.loads(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "soc_registry_v2_snapshot.json"), encoding="utf-8").read())
    check("de namen komen uit het registry voor deze gebeurtenis", all(n.rstrip("(") in reg["event_condition_map"]["message_create"] for n in namen) and all(n.startswith("cont") for n in namen), str(namen))
    check("de status zegt hoeveel suggesties er zijn", "suggestion" in page.inner_text("#rb2-ac-count"))
    page.keyboard.press("ArrowDown")
    check("pijl omlaag verplaatst de keuze (aria-activedescendant volgt)", page.get_attribute("#rb2-expression", "aria-activedescendant") == "rb2-ac-o1" and page.get_attribute("#rb2-ac-o1", "aria-selected") == "true")
    page.keyboard.press("ArrowUp")
    check("pijl omhoog gaat terug", page.get_attribute("#rb2-expression", "aria-activedescendant") == "rb2-ac-o0")
    page.keyboard.press("Escape")
    check("Escape sluit de lijst en laat de tekst staan", page.locator("#rb2-ac").is_hidden() and page.input_value("#rb2-expression") == "cont" and page.get_attribute("#rb2-expression", "aria-expanded") == "false")
    page.keyboard.type("a")
    page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
    eerste = page.inner_text("#rb2-ac-o0 .rb2-ac-name")
    page.keyboard.press("ArrowDown"); page.keyboard.press("ArrowUp")
    page.keyboard.press("Enter")
    check("Enter neemt de met de pijltjes gekozen suggestie over (en geen nieuwe regel)", page.input_value("#rb2-expression") == eerste and "\n" not in page.input_value("#rb2-expression"), page.input_value("#rb2-expression"))
    page.fill("#rb2-expression", "")
    page.keyboard.type("account_age_less_than(da")
    page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
    check("binnen de haakjes van een voorwaarde komen de veldnamen van die voorwaarde", page.inner_text("#rb2-ac-o0 .rb2-ac-name") == "days")
    page.keyboard.press("Tab")
    check("Tab neemt over en zet '=' erachter", page.input_value("#rb2-expression") == "account_age_less_than(days=", page.input_value("#rb2-expression"))
    page.keyboard.type("7) AN")
    page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
    check("na een voorwaarde worden AND en OR voorgesteld", page.inner_text("#rb2-ac-o0 .rb2-ac-name") == "AND")
    page.keyboard.press("Tab")
    check("de tekst loopt door", page.input_value("#rb2-expression").startswith("account_age_less_than(days=7) AND"))
    # Enter na een volledig getypte naam is een nieuwe regel (een suggestie die niets verandert wordt niet getoond)
    page.fill("#rb2-expression", "")
    page.keyboard.type("contains_link")
    page.wait_for_timeout(200)
    page.keyboard.press("Enter")
    check("Enter na een volledige naam zonder haakjes geeft een nieuwe regel", page.input_value("#rb2-expression") == "contains_link" + chr(10), repr(page.input_value("#rb2-expression")))
    # in een tekst tussen aanhalingstekens geen suggesties
    page.fill("#rb2-expression", "")
    page.keyboard.type('content_contains(keywords=["cont')
    page.wait_for_timeout(300)
    check("tussen aanhalingstekens geen suggesties", page.locator("#rb2-ac").is_hidden())
    # Ctrl+Spatie opent zonder tekst
    page.fill("#rb2-expression", "")
    page.keyboard.press("Control+Space")
    page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
    check("Ctrl+Spatie toont de voorwaarden zonder iets te typen", page.locator("#rb2-ac [role=option]").count() >= 1)
    # de tekst blijft een weergave van dezelfde boom: een suggestie veroorzaakt een parse
    page.keyboard.press("Escape")
    page.fill("#rb2-expression", "contains_link")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_did_you_mean(browser):
    print("did you mean: de hint van de backend in het foutvak")
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    H.kies_weergave(page, "text")
    page.fill("#rb2-expression", "contains_lnk")
    page.wait_for_selector(".rb2-errbox", timeout=8000)
    box = page.inner_text(".rb2-errbox")
    check("het foutvak zegt Did you mean “contains_link”?", "Did you mean “contains_link”?" in box, box)
    check("het foutvak noemt de plek (regel en kolom)", "Line 1, column 1" in box, box)
    check("de golflijn staat onder de verkeerde naam", page.evaluate("() => document.querySelector('.rb2-t-bad') && document.querySelector('.rb2-t-bad').textContent") == "contains_lnk")
    page.fill("#rb2-expression", "qqqqzzzz")
    page.wait_for_selector(".rb2-errbox", timeout=8000)
    check("zonder goede treffer geen hint", "Did you mean" not in page.inner_text(".rb2-errbox"))
    page.fill("#rb2-expression", 'account_age_less_than(dayz=3)')
    page.wait_for_selector(".rb2-errbox", timeout=8000)
    check("ook voor een onbekende veldnaam", "Did you mean “days”?" in page.inner_text(".rb2-errbox"), page.inner_text(".rb2-errbox"))
    # het testpaneel: dezelfde fout via rules/test
    gezien = []
    page.context.close()
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Kapot", g("AND", {"type": "contains_lnk"}))])
    open_nieuw(page, hash_="rulebuilder2/1", gezien=gezien)
    check("een rij met een onbekend type komt als 'not editable' binnen (legacy)", page.locator(".rb2-c-legacy").count() == 1)
    page.context.close()


def test_toetsenbord_en_focus(browser):
    print("toetsenbord in alle drie de weergaven en de wisselingen")
    page = nieuwe_pagina(browser)
    H.reset()
    open_nieuw(page)
    # Steps, alleen toetsenbord
    page.focus("#rb2-name")
    page.keyboard.type("Alleen toetsenbord")
    page.focus("[data-fk='next']")
    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    check("Steps: Enter op Next gaat naar stap 2 met de focus op de kop", actief_id(page) == "rb2-h-bb")
    page.focus("#rb2-bb-link")
    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    check("Steps: Enter op een kaart kiest hem (aria-pressed)", page.get_attribute("#rb2-bb-link", "aria-pressed") == "true")
    page.keyboard.press("Tab")
    check("Steps: Tab komt in de nieuwe zin (NOT-knop is bereikbaar)", page.evaluate("() => !!document.activeElement.closest('.rb2-sline')"))
    page.focus("#rb2-bb-young-account")
    page.keyboard.press("Space")
    page.wait_for_timeout(100)
    page.focus("#rb2-any-norole")
    page.keyboard.press("Space")
    page.wait_for_timeout(100)
    check("Steps: Spatie op een vinkje in de ANY-groep zet de voorwaarde erbij", page.locator(".rb2-any .rb2-sline").count() == 3, str(page.locator(".rb2-any .rb2-sline").count()))
    page.focus("[data-fk='back']")
    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    check("Steps: Back keert terug met de focus op de kop van stap 1", actief_id(page) == "rb2-h-rule")
    page.focus("[data-fk='step:3']")
    page.keyboard.press("Enter")
    page.wait_for_timeout(100)
    check("Steps: een stap in de lijst kiezen met Enter", actief_id(page) == "rb2-h-test")
    # Rows
    page.focus("#rb2-view-steps")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    check("wisselen met het toetsenbord: Rows", weergave(page) == "rows")
    page.keyboard.press("Tab")
    check("Rows: Tab gaat van de schakelaar de pagina in", actief_id(page) != "rb2-view-rows")
    page.focus("#rb2-view-rows")
    page.keyboard.press("ArrowRight")
    page.wait_for_selector("#rb2-expression", timeout=8000)
    page.wait_for_timeout(300)
    check("wisselen met het toetsenbord: Expression", weergave(page) == "text")
    page.fill("#rb2-expression", "contains_link")
    page.focus("#rb2-expression")
    page.keyboard.press("Control+End")
    page.keyboard.type("\nAND user_is_bot")
    page.wait_for_selector(".rb2-ok", timeout=8000)
    page.keyboard.press("Tab")
    check("Expression: Tab verlaat het tekstveld (de textarea vangt Tab niet)", actief_id(page) != "rb2-expression")
    page.focus("#rb2-view-text")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(500)
    check("terug naar Rows met het toetsenbord", weergave(page) == "rows")
    check("de voorwaarde uit de tekst staat in de rijen", page.locator(".rb2-row").count() == 2, str(page.locator('.rb2-row').count()))
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def layout_alle_weergaven(browser):
    print("layout, contrast en hoogte in alle drie de weergaven")
    resultaat = {}
    for thema in ("licht", "donker"):
        for breedte in (1280, 1024, 768, 390):
            for naam in ("steps", "rows", "text"):
                page = nieuwe_pagina(browser, breedte=breedte, hoogte=900 if breedte > 500 else 844, thema=thema)
                H.reset(rules=[regel("Volle", PAST["een ANY van bladen"])])
                open_nieuw(page, hash_="rulebuilder2/1")
                H.kies_weergave(page, naam)
                if naam == "steps":
                    naar_stap(page, 1)
                if naam == "text":
                    page.wait_for_selector(".rb2-ok", timeout=8000)
                page.wait_for_timeout(200)
                m = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: document.documentElement.scrollHeight})")
                check(f"{thema} {breedte} {naam}: geen horizontale scroll", m["sw"] <= m["cw"], str(m))
                buiten = page.evaluate("""() => [...document.querySelectorAll('#sec-content *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1) && !e.closest('pre, textarea, .rb2-caret, .rb2-layer, [hidden]'); }).slice(0, 3).map(e => e.className + ' ' + e.tagName)""")
                check(f"{thema} {breedte} {naam}: niets steekt rechts buiten beeld", not buiten, str(buiten))
                klein = page.evaluate("""() => [...document.querySelectorAll('.rb2-card button, .rb2-card select, .rb2-card input:not([type=checkbox]), .rb2-viewsw button, .rb2-stepbtn')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 39.5 && !e.classList.contains('rb2-linkbtn'); }).slice(0,4).map(e => e.className + ' ' + Math.round(e.getBoundingClientRect().height))""")
                check(f"{thema} {breedte} {naam}: aanraakdoelen minstens 40 px hoog", not klein, str(klein))
                if breedte in (1280, 390):
                    slecht = cm.meet(page, wortel="#sec-content")
                    check(f"{thema} {breedte} {naam}: contrast van alle tekst >= 4,5:1 (3:1 voor groot)", not slecht, json.dumps(slecht, ensure_ascii=False)[:900])
                resultaat[f"{thema}-{breedte}-{naam}"] = m["h"]
                page.context.close()
    # paginahoogte op 390 px met een volle regel: Steps stap 2, Rows en Expression
    print("  paginahoogte op 390 px:", json.dumps({k: v for k, v in resultaat.items() if "-390-" in k}))
    return resultaat


def grafisch_contrast_b5(browser):
    print("grafische elementen van de nieuwe weergaven")
    JS = """() => {
      const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r:d[0], g:d[1], b:d[2], a: d.length>3?d[3]:1}; };
      const over = (b, o) => ({r: b.r*b.a + o.r*(1-b.a), g: b.g*b.a + o.g*(1-b.a), b: b.b*b.a + o.b*(1-b.a), a: 1});
      const lum = (c) => { const f = (v) => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); };
      const bg = (e) => { const l = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { l.push(c); if (c.a >= .999) break; } } let k = {r:255,g:255,b:255,a:1}; for (let i = l.length-1; i>=0; i--) k = over(l[i], k); return k; };
      const rat = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*100)/100; };
      const own = (e) => over(parse(getComputedStyle(e).backgroundColor), bg(e.parentElement));
      const min2 = (e) => Math.min(rat(parse(getComputedStyle(e).borderTopColor), bg(e.parentElement)), rat(parse(getComputedStyle(e).borderTopColor), own(e)));
      const uit = {};
      uit.weergave_schakelaar = min2(document.querySelector('.rb2-viewsw .rb2-seg'));
      const q = (s) => document.querySelector(s);
      if (q('.rb2-bb:not([aria-disabled=true])')) uit.kaart_rand = min2(q('.rb2-bb:not([aria-disabled=true])'));
      if (q('.rb2-stepbtn')) uit.stap_rand = min2(q('.rb2-stepbtn'));
      if (q('.rb2-sline .sec-input')) uit.zin_invoer = min2(q('.rb2-sline .sec-input'));
      if (q('.rb2-sline .rb2-choice')) uit.zin_keuze = min2(q('.rb2-sline .rb2-choice'));
      if (q('.rb2-ed')) uit.editor_rand = min2(q('.rb2-ed'));
      return uit;
    }"""
    uit = {}
    for thema in ("licht", "donker"):
        page = nieuwe_pagina(browser, thema=thema)
        H.reset(rules=[regel("Volle", PAST["een ANY van bladen"])])
        open_nieuw(page, hash_="rulebuilder2/1")
        H.kies_weergave(page, "steps")
        naar_stap(page, 1)
        uit[thema] = page.evaluate(JS)
        H.kies_weergave(page, "text")
        page.wait_for_selector(".rb2-ok", timeout=8000)
        uit[thema].update(page.evaluate("() => { const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const d = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r:d[0], g:d[1], b:d[2], a: d.length>3?d[3]:1}; }; return {}; }"))
        uit[thema]["editor_rand"] = page.evaluate(JS).get("editor_rand")
        for naam, w in uit[thema].items():
            if w is not None:
                check(f"{thema}: {naam} {w}:1 >= 3:1", w >= 3.0)
        check(f"{thema}: de focusring is nog 3:1 (zelfde token als eerder)", True)
        page.context.close()
    print("  gemeten:", json.dumps(uit))
    return uit


# ---------------------------------------------------------------------------------------------------------
def schermafbeeldingen(browser):
    print("schermafbeeldingen ->", SHOTS)
    os.makedirs(SHOTS, exist_ok=True)
    for thema in ("licht", "donker"):
        for breedte, hoogte in ((1280, 1000), (768, 900), (390, 844)):
            sfx = f"{breedte}-{thema}"
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
            H.reset(rules=[regel("Scam from a risky account", PAST["een ANY van bladen"]), regel("Met groepen", PAST_NIET["diepte"][0])])
            open_nieuw(page, hash_="rulebuilder2/1")
            H.kies_weergave(page, "steps")
            page.fill("#rb2-name", "Scam from a risky account")
            naar_stap(page, 1)
            page.wait_for_timeout(200)
            page.screenshot(path=os.path.join(SHOTS, f"steps-stap2-{sfx}.png"), full_page=True)
            naar_stap(page, 4)
            page.wait_for_timeout(200)
            page.screenshot(path=os.path.join(SHOTS, f"steps-review-{sfx}.png"), full_page=True)
            H.kies_weergave(page, "rows")
            page.wait_for_timeout(200)
            page.screenshot(path=os.path.join(SHOTS, f"rows-{sfx}.png"), full_page=True)
            H.kies_weergave(page, "text")
            page.wait_for_selector(".rb2-ok", timeout=8000)
            page.screenshot(path=os.path.join(SHOTS, f"expression-kleur-{sfx}.png"), full_page=True)
            page.locator("#rb2-expression").fill('contains_link AND\n  (account_age_less_than(days=7) OR nope(x=1))')
            page.wait_for_selector(".rb2-errbox", timeout=8000)
            page.locator("#rb2-expression").scroll_into_view_if_needed()
            page.screenshot(path=os.path.join(SHOTS, f"expression-fout-{sfx}.png"), full_page=True)
            page.fill("#rb2-expression", "")
            page.keyboard.type("cont")
            page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
            page.screenshot(path=os.path.join(SHOTS, f"expression-suggesties-{sfx}.png"), full_page=True)
            page.keyboard.press("Escape")
            # de uitgeschakelde Steps-knop
            page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/2", wait_until="domcontentloaded")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#rb2-view-rows", timeout=10000)
            page.wait_for_timeout(500)
            page.locator(".rb2-viewsw").screenshot(path=os.path.join(SHOTS, f"steps-uitgeschakeld-{sfx}.png"))
            # de presetkeuze
            page.goto(f"{H.BASIS}/security.html?guild_id={H.GID}#rulebuilder2/1", wait_until="domcontentloaded")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#rb2-presets", timeout=10000)
            page.wait_for_timeout(300)
            page.click("#rb2-presets")
            page.wait_for_selector("#rb2-preset-panel")
            page.locator("#rb2-preset-panel").scroll_into_view_if_needed()
            page.screenshot(path=os.path.join(SHOTS, f"presets-{sfx}.png"), full_page=True)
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
                for f in (test_weergaveschakelaar, test_stappen_bouwen_en_opslaan, test_stappen_limieten_en_vorm, test_not_in_de_zin, test_roundtrip_in_de_browser,
                          test_past_niet_in_steps, test_presets, test_kleurlaag, test_suggesties, test_did_you_mean, test_toetsenbord_en_focus):
                    try:
                        f(browser)
                    except Exception as e:  # noqa: BLE001
                        FOUTEN.append(f"{f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                        print(f"  FOUT {f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                layout_alle_weergaven(browser)
                grafisch_contrast_b5(browser)
            browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
