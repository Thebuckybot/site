"""Browsertest van "Try a message" in de Flow-weergave (1.9.0, punt 3).

Vast:
  * de knop Try a message opent een paneel met Message, Account age in days, Mentions, Has an attachment en Sent by a bot;
  * bij elke toets kleurt de Condition-kaart True, False of Unknown, IN WOORDEN op de kaart; de tak die zou lopen krijgt
    "Would be logged" (Test mode) of "Would run" (Active) op zijn actiekaarten, de andere tak "Not this time";
  * waar = If true, onwaar = If false, onbekend = niets ("Bucky only acts when it is sure");
  * het paneel noemt elke rij met haar uitkomst, en bij onbekend de reden van de bot;
  * NIETS gaat de deur uit: geen enkel verzoek na het openen van het paneel, en de voorbeeldtekst staat nergens in
    localStorage, sessionStorage of een cookie;
  * de gedeelde vectoren (tests/soc_proef_vectoren.json, uitkomst van de echte bot-engine) geven IN CHROMIUM dezelfde
    uitkomst per knoop (de node-test doet hetzelfde in Node, de bot in pytest);
  * een regel op een ander event zegt dat Try voor berichtregels is;
  * toetsenbord, contrast (AA) en geen horizontaal scrollen, op 1280 en 390, licht en donker.
DRAAIEN:   SOC_BACKEND_DIR=C:\\work\\bucky-1-9-0\\backend python tests/test_soc_flow_proef.py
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
from test_soc_flow import GEMAAKT, actief, schoot  # noqa: E402

HIER = os.path.dirname(os.path.abspath(__file__))
GEHEIM = "free https://nitro-gift.example zz-proef-zz"
REGEL = {"name": "Scam from a new account", "event_type": "message_create", "severity": 3, "run_state": "log_only",
         "conditions": g("AND", LINK, g("OR", {"type": "account_age_less_than", "days": 7}, g("NOT", {"type": "user_has_role", "role_id": "323456789012345678"}))),
         "actions": [{"action": "delete_message"}, {"action": "timeout_user", "duration_seconds": 600}],
         "else_actions": [{"action": "increase_risk_score", "amount": 5}]}
ONBEKEND = {"name": "Link and rate", "event_type": "message_create", "severity": 2, "run_state": "log_only",
            "conditions": g("AND", LINK, {"type": "rate_limit", "limit": 5, "seconds": 10}), "actions": [{"action": "delete_message"}]}
LID = {"name": "Join", "event_type": "member_join", "severity": 2, "run_state": "log_only",
       "conditions": g("AND", {"type": "account_age_less_than", "days": 2}), "actions": [{"action": "notify_owner"}]}


def badge(page, fk):
    loc = page.locator(f"[data-fk='{fk}'] .rb2-fl-badge")
    return loc.inner_text() if loc.count() else None


def badges(page, kolom):
    return page.locator(f".rb2-fl-{kolom} .rb2-fl-k-action .rb2-fl-badge").all_inner_texts()


def test_proberen(browser, thema="donker", breedte=1280, hoogte=900):
    print(f"Try a message ({thema}, {breedte})")
    tag = f"{breedte}-{thema}"
    gezien = []
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    verzoeken = []
    page.on("request", lambda r: verzoeken.append((r.method, r.url, r.post_data or "")))
    H.reset(rules=[REGEL, ONBEKEND, LID])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=gezien)
    H.kies_weergave(page, "flow")
    check("zonder proef: geen badge op de kaarten", page.locator(".rb2-fl-badge").count() == 0)
    page.click("[data-fk='fl:try']")
    check("het paneel Try a message opent", page.inner_text("#rb2-fl-ph") == "Try a message" and page.get_attribute("[data-fk='fl:try']", "aria-pressed") == "true")
    check("het paneel zegt dat er niets verstuurd of bewaard wordt", "Nothing is sent or saved" in page.inner_text("#rb2-fl-trynote"))
    for sel, lab in (("#rb2-fl-try-content", "Message"), ("#rb2-fl-try-age", "Account age in days"), ("#rb2-fl-try-mentions", "Mentions"),
                     ("#rb2-fl-try-att", "Has an attachment"), ("#rb2-fl-try-bot", "Sent by a bot")):
        check(f"veld met label: {lab}", page.locator(f"label[for='{sel[1:]}']").text_content() == lab)
    n_verzoeken = len(verzoeken)

    # waar: link, jong account
    page.fill("#rb2-fl-try-content", GEHEIM)
    page.fill("#rb2-fl-try-age", "3")
    check("waar: de Condition-kaart zegt True", badge(page, "fl:cond") == "True", str(badge(page, "fl:cond")))
    check("waar: If true zou loggen (Test mode)", badges(page, "yes") == ["Would be logged", "Would be logged"], str(badges(page, "yes")))
    check("waar: If false niet", badges(page, "no") == ["Not this time"], str(badges(page, "no")))
    doet = page.inner_text("#rb2-fl-trydoes")
    check("het paneel zegt wat Bucky zou doen", "Delete message" in doet and "Test mode" in doet, doet)
    rijen = page.locator(".rb2-fl-tryrow").all_inner_texts()
    check("elke rij staat erin met haar uitkomst", len(rijen) == 3 and rijen[0].startswith("✓"), str(rijen))
    schoot(page, f"10-proef-waar-{tag}.png")

    # onwaar: geen link
    page.fill("#rb2-fl-try-content", "hello there")
    check("onwaar: de Condition-kaart zegt False", badge(page, "fl:cond") == "False")
    check("onwaar: If false zou loggen", badges(page, "no") == ["Would be logged"] and badges(page, "yes") == ["Not this time", "Not this time"], str((badges(page, "yes"), badges(page, "no"))))
    check("onwaar: het paneel noemt If false", page.inner_text("#rb2-fl-trydoes").startswith("Everything else"))
    schoot(page, f"10-proef-onwaar-{tag}.png")

    # Active: "Would run"
    page.click("[data-fk='fl:mode:enforce']")
    if page.get_attribute("[data-fk='fl:mode:enforce']", "aria-checked") == "true":
        check("Active: de badge zegt Would run", badges(page, "no") == ["Would run"], str(badges(page, "no")))
        page.click("[data-fk='fl:mode:log_only']")

    # toetsenbord en sluiten
    page.focus("#rb2-fl-try-content")
    page.keyboard.press("Tab")
    check("Tab gaat van Message naar Account age", actief(page) == "fl:try:age", str(actief(page)))
    page.keyboard.press("Escape")
    check("Escape sluit het paneel, de focus terug op Try a message, de badges weg",
          page.is_hidden("#rb2-fl-panel") and actief(page) == "fl:try" and page.locator(".rb2-fl-badge").count() == 0, str(actief(page)))
    page.keyboard.press("Enter")
    check("opnieuw openen houdt het voorbeeld (alleen in het geheugen)", page.input_value("#rb2-fl-try-content") == "hello there")

    laag = cm.meet(page, wortel="#rb2-flow-pane")
    check(f"{thema}: alle tekst in de flow en het paneel haalt AA", not laag, json.dumps(laag)[:300])
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"{thema} {breedte}: geen horizontaal scrollen van de pagina ({breed} px)", breed <= breedte)

    # niets de deur uit, niets bewaard
    na = verzoeken[n_verzoeken:]
    check("geen enkel verzoek tijdens het proberen", not na, str(na[:3]))
    check("de voorbeeldtekst staat in geen enkel verzoek", not any("zz-proef-zz" in (u + b) for _, u, b in verzoeken))
    opslag = page.evaluate("() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie])")
    check("en nergens in localStorage, sessionStorage of een cookie", "zz-proef-zz" not in opslag and "hello there" not in opslag)
    check("geen JavaScript-fouten of CSP-meldingen", not page.fouten, str(page.fouten))
    page.context.close()


def test_onbekend_en_ander_event(browser, thema="licht", breedte=1280, hoogte=900):
    print(f"onbekend en een ander event ({thema}, {breedte})")
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[REGEL, ONBEKEND, LID])
    H.open_builder(page, hash_="rulebuilder2/2", weergave="rows")
    H.kies_weergave(page, "flow")
    page.click("[data-fk='fl:try']")
    page.fill("#rb2-fl-try-content", "see https://a.example")
    check("onbekend: de Condition-kaart zegt Unknown", badge(page, "fl:cond") == "Unknown")
    check("onbekend: niets loopt", page.inner_text("#rb2-fl-trydoes").startswith("Nothing happens") and set(badges(page, "yes")) == {"Not this time"})
    check("de reden van de bot staat bij de rij", "one sample cannot judge it" in page.inner_text(".rb2-fl-trylist"))
    schoot(page, f"10-proef-onbekend-{breedte}-{thema}.png")
    page.context.close()
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.open_builder(page, hash_="rulebuilder2/3", weergave="rows")
    H.kies_weergave(page, "flow")
    page.click("[data-fk='fl:try']")
    check("ander event: Try is voor berichtregels", "Try works for message rules" in page.inner_text("#rb2-fl-panel") and page.locator("#rb2-fl-try-content").count() == 0)
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_vectoren_in_de_browser(browser):
    print("de gedeelde vectoren in Chromium")
    page = nieuwe_pagina(browser)
    H.open_builder(page, hash_="rulebuilder2", weergave="rows")
    vectoren = json.load(open(os.path.join(HIER, "soc_proef_vectoren.json"), encoding="utf-8"))
    fout = page.evaluate("""async (V) => {
      const P = await import('/js/security/soc_proef.js');
      const groups = (n, o = []) => { if (n.kind === 'group') { o.push(n.result); n.children.forEach((k) => groups(k, o)); } return o; };
      const bad = [];
      for (const c of V.cases) {
        const r = P.evaluate(c.conditions, c.event_type, c.sample);
        if (r.result !== c.expect.result || JSON.stringify(r.leaves) !== JSON.stringify(c.expect.leaves) || JSON.stringify(groups(r.tree)) !== JSON.stringify(c.expect.groups)) bad.push(c.name);
      }
      return bad;
    }""", vectoren)
    check(f"alle {len(vectoren['cases'])} vectoren geven in Chromium de uitkomst van de bot", fout == [], str(fout))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ronden = [(test_proberen, t, b, h) for t in ("licht", "donker") for (b, h) in ((1280, 900), (390, 844))]
            ronden.append((test_onbekend_en_ander_event, "licht", 1280, 900))
            ronden.append((test_onbekend_en_ander_event, "donker", 390, 844))
            for f, t, b, h in ronden:
                try:
                    f(browser, thema=t, breedte=b, hoogte=h)
                except Exception as e:  # noqa: BLE001
                    FOUTEN.append(f"{f.__name__} {t} {b}: {type(e).__name__}: {str(e)[:300]}")
                    print(f"  FOUT {f.__name__} {t} {b}: {type(e).__name__}: {str(e)[:300]}")
            try:
                test_vectoren_in_de_browser(browser)
            except Exception as e:  # noqa: BLE001
                FOUTEN.append(f"vectoren: {type(e).__name__}: {str(e)[:300]}")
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
