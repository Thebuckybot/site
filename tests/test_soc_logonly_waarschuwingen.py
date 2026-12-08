"""Regelbouwer: voorlopig alleen Log only (ban, unban, kick, quarantine_user), de 409 van de backend en de
waarschuwingen na opslaan, in Rows, Steps en Expression.

DRAAIEN:   python tests/test_soc_logonly_waarschuwingen.py [chromium] [webkit]
Nodig: SOC_BACKEND_DIR en SOC_BOT_DIR van backend 1.1.0 of nieuwer (de waarschuwingen komen uit de echte route).
"""
from __future__ import annotations

import os
import sys

HIER = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HIER)

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import g  # noqa: E402
from test_soc_bouwer_s29 import geen_zijscroll, kleur_op, nieuwe_pagina, open_bouwer, stuur  # noqa: E402
from test_soc_bouwer_webkit import contrast  # noqa: E402

AANTAL, FOUTEN = [0], []
KANAAL = "999999999999999999"
LEEG = {"roles": [], "channels": [], "threads": [], "stale": False}       # de server kent geen enkel kanaal
WAARSCHUWING = "#rb2-save-warnings"
ENFORCE = ".rb2-mode [data-fk='mode:enforce']"


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


def regel(naam="Wrong channel", run_state="log_only", acties=("notify_owner",), niet=False):
    blad = {"type": "channel_equals", "channel_id": KANAAL}
    return {"name": naam, "event_type": "message_create", "severity": 2, "run_state": run_state,
            "conditions": g("AND", g("NOT", blad) if niet else blad), "actions": [{"action": a} for a in acties]}


def fouten(page):
    # WebKit meldt dit bij het wisselen van event ook zonder deze wijziging; het is een melding, geen fout in de pagina.
    return [f for f in page.fouten if "ResizeObserver loop" not in f]


def tekst(page, selector):
    return page.locator(selector).first.inner_text() if page.locator(selector).count() else ""


def naar_review(page):
    page.locator("[data-fk='step:4']").click()


def opgeslagen():
    return H.harnas("/__h/rules")


def kies_actie(page, naam):
    page.locator("[data-fk='addaction']").click()
    page.locator(".rb2-arow select").last.select_option(naam)


# ---- 1: Enforce wordt niet aangeboden ------------------------------------------------------------------------
def test_events(browser, tag):
    page = nieuwe_pagina(browser, "bureau", "donker")
    H.reset()
    open_bouwer(page)
    check(f"{tag} een bericht-event biedt Enforce aan", page.locator(ENFORCE).count() == 1)
    for event in ("member_ban", "member_unban", "member_kick"):
        page.select_option("#rb2-event", "message_create")
        page.click(ENFORCE)
        page.select_option("#rb2-event", event)
        check(f"{tag} {event}: geen Enforce", page.locator(ENFORCE).count() == 0)
        check(f"{tag} {event}: met uitleg", "Log only for now" in tekst(page, "#rb2-mode-why"), tekst(page, "#rb2-mode-why"))
        check(f"{tag} {event}: de knop zegt Log only", tekst(page, "#rb2-save") == "Save rule (Log only)", tekst(page, "#rb2-save"))
    H.kies_weergave(page, "steps")
    naar_review(page)
    check(f"{tag} Steps, Review: geen Enforce, wel uitleg", page.locator(ENFORCE).count() == 0 and "Log only for now" in tekst(page, "#rb2-mode-why"))
    H.kies_weergave(page, "text")
    check(f"{tag} Expression: geen Enforce, wel uitleg", page.locator(ENFORCE).count() == 0 and "Log only for now" in tekst(page, "#rb2-mode-why"))
    H.kies_weergave(page, "rows")
    page.select_option("#rb2-event", "message_create")
    check(f"{tag} terug naar een bericht: Enforce is er weer, met de eerdere keuze",
          page.locator(ENFORCE).count() == 1 and page.get_attribute(ENFORCE, "aria-checked") == "true" and page.locator("#rb2-mode-why").count() == 0)
    check(f"{tag} geen scriptfouten", not fouten(page), str(page.fouten))
    page.context.close()


def test_quarantine(browser, tag):
    page = nieuwe_pagina(browser, "telefoon", "licht")
    H.reset(rules=[regel(run_state="enforce", acties=("notify_owner",))])
    gezien = []
    open_bouwer(page, "rulebuilder2/1", gezien=gezien)
    check(f"{tag} een Enforce-regel zonder quarantine houdt Enforce", page.get_attribute(ENFORCE, "aria-checked") == "true")
    kies_actie(page, "quarantine_user")
    check(f"{tag} quarantine_user: geen Enforce", page.locator(ENFORCE).count() == 0)
    check(f"{tag} quarantine_user: uitleg bij Mode en bij de acties",
          "Quarantine user" in tekst(page, "#rb2-mode-why") and "Log only for now" in tekst(page, "#rb2-then .rb2-action-why"))
    check(f"{tag} quarantine_user: de stand verandert bij opslaan", "The mode changes when you save" in tekst(page, ".rb2-mode-line"))
    check(f"{tag} geen zijscroll", geen_zijscroll(page))
    page.click("#rb2-save")
    page.wait_for_timeout(1200)
    puts = [b for m, p, b in gezien if m == "PUT"]
    check(f"{tag} opslaan stuurt log_only en lukt", len(puts) == 1 and puts[0].get("run_state") == "log_only"
          and opgeslagen()["rules"][0]["run_state"] == "log_only", str(puts))
    page.locator("[aria-label='Remove action 2']").click()
    check(f"{tag} zonder quarantine is Enforce er weer", page.locator(ENFORCE).count() == 1)
    check(f"{tag} geen scriptfouten", not fouten(page), str(page.fouten))
    page.context.close()


def test_409(browser, tag):
    """Een backend die meer weigert dan de site weet: een melding, geen kapotte pagina."""
    melding = "Rules like this can only run in Log only for now. Save this rule as Log only."

    def weiger(route, request):
        if request.method != "PUT":
            return False
        stuur(route, 409, {"error": melding, "errors": [{"path": "run_state", "message": melding}]})
        return True

    for weergave in ("rows", "steps", "text"):
        page = nieuwe_pagina(browser, "bureau", "licht")
        H.reset(rules=[regel(run_state="enforce")])
        open_bouwer(page, "rulebuilder2/1", weergave, onderschep=weiger)
        if weergave == "steps":
            naar_review(page)
        if weergave == "text":
            page.wait_for_selector(".rb2-ok", timeout=10000)
        page.click("#rb2-save")
        page.wait_for_timeout(800)
        check(f"{tag} 409 in {weergave}: de melding staat er", melding in tekst(page, ".rb2-summary"), tekst(page, ".rb2-summary"))
        check(f"{tag} 409 in {weergave}: de pagina blijft werken", page.locator("#rb2-save").is_visible() and not fouten(page), str(page.fouten))
        page.context.close()


# ---- 2: waarschuwingen na opslaan ----------------------------------------------------------------------------
def test_waarschuwingen(browser, tag, weergave, thema, venster):
    page = nieuwe_pagina(browser, venster, thema)
    H.reset(rules=[regel(niet=weergave != "steps"), regel("Second")], directory=LEEG)
    open_bouwer(page, "rulebuilder2/1", weergave)
    waar = f"{tag} {weergave}/{venster}/{thema}"
    if weergave == "steps":
        naar_review(page)
    if weergave == "text":
        page.wait_for_selector(".rb2-ok", timeout=10000)
    check(f"{waar}: voor het opslaan geen waarschuwing", page.locator(WAARSCHUWING).count() == 0)
    page.click("#rb2-save")
    try:
        page.wait_for_selector(WAARSCHUWING, timeout=6000)
    except Exception:
        check(f"{waar}: de waarschuwing verschijnt", False)
        page.context.close()
        return
    page.wait_for_timeout(600)                       # de pagina is opnieuw getekend en blijft staan
    inhoud = tekst(page, WAARSCHUWING)
    check(f"{waar}: titel en tekst van de backend", "Rule saved, with 1 warning" in inhoud and KANAAL in inhoud and "cannot find a channel" in inhoud, inhoud)
    check(f"{waar}: role=alert en boven in beeld", page.get_attribute(WAARSCHUWING, "role") == "alert"
          and page.eval_on_selector(WAARSCHUWING, "e => e.getBoundingClientRect().top < window.innerHeight"))
    for deel in (".sec-alert-title", "li span"):
        fg, bg = kleur_op(page, f"{WAARSCHUWING} {deel}")
        check(f"{waar}: contrast {deel} minstens 4,5", contrast(fg, bg) >= 4.5, f"{contrast(fg, bg):.2f}")
    check(f"{waar}: geen zijscroll", geen_zijscroll(page))
    page.evaluate("() => { location.hash = '#rulebuilder2/2'; }")
    page.wait_for_function("() => document.querySelector('.rb2-rule-current[data-rule-id=\"2\"]')", timeout=10000)
    check(f"{waar}: een andere regel toont de oude waarschuwing niet", page.locator(WAARSCHUWING).count() == 0)
    check(f"{waar}: geen scriptfouten", not fouten(page), str(page.fouten))
    page.context.close()


def test_nieuwe_regel_en_tekst(browser, tag):
    """Een nieuwe regel (POST), meer dan een waarschuwing, en API-tekst blijft tekst."""
    def antwoord(route, request):
        if request.method != "POST" or not request.url.endswith("/rules"):
            return False
        stuur(route, 200, {"success": True, "id": 1, "run_state": "log_only", "warnings": [
            {"rule": "x", "path": "conditions.conditions[0].channel_id", "message": "<img src=x onerror=alert(1)> first"},
            {"rule": "x", "path": "elsewhere", "message": "Second warning."}]})
        return True

    page = nieuwe_pagina(browser, "bureau", "donker")
    H.reset(rules=[regel()])
    open_bouwer(page, onderschep=antwoord)
    page.click("#rb2-save")
    try:
        page.wait_for_selector(WAARSCHUWING, timeout=6000)
    except Exception:
        check(f"{tag} nieuwe regel: de waarschuwing verschijnt", False)
        page.context.close()
        return
    inhoud = tekst(page, WAARSCHUWING)
    check(f"{tag} nieuwe regel: twee waarschuwingen", "with 2 warnings" in inhoud and "Second warning." in inhoud, inhoud)
    check(f"{tag} API-tekst wordt geen HTML", "<img" in inhoud and page.locator(f"{WAARSCHUWING} img").count() == 0)
    check(f"{tag} geen scriptfouten", not fouten(page), str(page.fouten))
    page.context.close()


def main():
    motoren = (sys.argv[1:] or ["chromium", "webkit"])
    H.start_servers()
    try:
        with sync_playwright() as p:
            for motor in motoren:
                browser = getattr(p, motor).launch()
                tag = f"[{motor}]"
                gevallen = [(t, (browser, tag)) for t in (test_events, test_quarantine, test_409, test_nieuwe_regel_en_tekst)]
                gevallen += [(test_waarschuwingen, (browser, tag, w, thema, venster))
                             for w in ("rows", "steps", "text") for thema, venster in (("donker", "bureau"), ("licht", "telefoon"))]
                for test, args in gevallen:
                    print(f"\n== {test.__name__} {' '.join(args[1:])}")
                    try:
                        test(*args)
                    except Exception as e:                       # een kapotte stap mag de rest niet verbergen
                        check(f"{tag} {test.__name__} {' '.join(args[2:])}", False, f"{type(e).__name__}: {e}"[:600])
                browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    return 1 if FOUTEN else 0


if __name__ == "__main__":
    sys.exit(main())
