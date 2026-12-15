"""1.9.1, punt 2: de incidentweergave. Tijdlijn, periodefilter en de eenmalige acties in het bestaande zijpaneel.

Vast (Chromium, 1280 en 390, licht en donker):
  * de tijdlijn is een geordende lijst, oudste eerst: gebeurtenis, regel met tak (If true / If false), Test mode of
    Enforce met de acties, en elke melding "This is not right" met reden en notitie als platte tekst;
  * het periodefilter gaat als `since` naar de server, en de pagina filtert zelf ook (een backend van 1.9.0 kent het niet);
  * "This is not right": een reden is verplicht, < of > wordt geweigerd voor er iets verstuurd wordt, dubbel klikken
    stuurt EEN verzoek, de body heeft alleen reason en note (geen identiteit), een foutmelding van de server staat in
    een role=alert;
  * "Put the rule in Test mode": alleen als de backend het aanbiedt en niet voor een alleen-lezer; eerst bevestigen,
    dan een POST met een lege body, daarna staat de regel als Test mode in het paneel;
  * zonder `one_off` (een backend van 1.9.0): geen knoppen, geen fouten;
  * geen innerHTML met incidentinhoud: een notitie met HTML-tekens komt als tekst in beeld;
  * contrast AA, geen horizontaal scrollen, geen scriptfouten.
DRAAIEN:   python tests/test_incidenten_1_9_1.py   (SHOTS_DIR voor de schermen)
"""
from __future__ import annotations

import copy
import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import contrast_meting as cm  # noqa: E402
import soc_bouwer_hulp as H  # noqa: E402
import test_incidenten_s27 as S  # noqa: E402
from soc_bouwer_hulp import GID  # noqa: E402

FOUTEN, AANTAL, check = S.FOUTEN, S.AANTAL, S.check
SHOTS = os.environ.get("SHOTS_DIR", "")
VENSTERS = {"1280": dict(viewport={"width": 1280, "height": 900}),
            "390": dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)}
NOTITIE = "Our own <b>site</b> link"           # komt alleen van de server terug, nooit uit het formulier


def detail_191(basis, **kw):
    d = copy.deepcopy(basis)
    d.update({"branch": "if_false", "reports": [], "one_off": {"report": True, "rule_test_mode": True}})
    d["rule"] = dict(d["rule"], run_state="enforce")
    d.update(kw)
    return d


def routes(page, gezien, stand, *, kan_bewerken=True, oud=False):
    S.zet_routes(page, gezien)
    cors = lambda r: H._cors(r.request.headers.get("origin"))      # noqa: E731

    def ok(r, data):
        r.fulfill(status=200, content_type="application/json", headers=cors(r), body=json.dumps({"ok": True, "data": data}))

    page.route(f"**/api/security/{GID}/me", lambda r: r.fulfill(status=204, headers=cors(r)) if r.request.method == "OPTIONS"
               else ok(r, {"can_edit": kan_bewerken, "can_view": True, "role": "security_admin" if kan_bewerken else "read_only"}))

    def detail(r):
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=cors(r))
        iid = int(r.request.url.split("/incidents/")[1].split("?")[0].split("/")[0])
        gezien.append(("detail", iid))
        ok(r, S.DETAIL[iid] if oud else stand["detail"])
    page.route(re.compile(rf".*/api/security/{GID}/incidents/\d+(\?.*)?$"), detail)

    def actie(r):
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=cors(r))
        pad = r.request.url.split("/incidents/")[1]
        body = r.request.post_data_json if r.request.post_data else None
        gezien.append(("post", pad, body))
        if pad.endswith("/report"):
            if stand.get("report_fout"):
                return r.fulfill(status=429, content_type="application/json", headers=cors(r), body=json.dumps(
                    {"ok": False, "error": {"code": "rate_limited", "message": "You can report at most 10 incidents an hour. Try again later."}}))
            page.wait_for_timeout(0)
            stand["detail"]["reports"].append({"at": "2026-12-04T10:05:00", "by": "111", "reason": body["reason"], "note": NOTITIE})
            return ok(r, {"incident_id": 4, "already_reported": False})
        stand["detail"]["rule"]["run_state"] = "log_only"
        stand["detail"]["one_off"]["rule_test_mode"] = False
        ok(r, {"rule_id": 7, "run_state": "log_only", "changed": True})
    page.route(re.compile(rf".*/api/security/{GID}/incidents/\d+/(report|rule-test-mode)$"), actie)


def open_paneel(page, venster, thema, gezien, stand, **kw):
    ctx = page
    routes(ctx, gezien, stand, **kw)
    page.goto(f"{H.BASIS}/security.html?guild_id={GID}#incidents", wait_until="domcontentloaded")
    page.wait_for_selector("tr.inc-row", timeout=20000)
    page.click("tr[data-incident-id='4'] td:first-child")
    page.wait_for_selector(".inc-tl", timeout=10000)


def nieuwe_pagina(browser, venster, thema):
    ctx = browser.new_context(reduced_motion="reduce", **VENSTERS[venster])
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    return page


def shot(page, naam):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f"{naam}.png"))


def test_paneel(browser, venster, thema):
    voor = f"{venster}/{thema}"
    print(f"\n== paneel {voor}")
    page = nieuwe_pagina(browser, venster, thema)
    gezien: list = []
    stand = {"detail": detail_191(S.DETAIL[4])}
    open_paneel(page, venster, thema, gezien, stand)

    stappen = page.eval_on_selector_all(".inc-tl > li", "els => els.map(e => e.dataset.step)")
    check(f"[{voor}] de tijdlijn: gebeurtenis, regel, actie, in die volgorde", stappen == ["event", "rule", "action"], str(stappen))
    tekst = page.inner_text(".inc-tl")
    check(f"[{voor}] de regel noemt de If false-tak", "did not match, so its Everything else actions ran" in tekst, tekst[:300])
    check(f"[{voor}] Test mode met wat hij zou doen", "Test mode" in tekst and "It would have: Delete message, Timeout user." in tekst, tekst[:300])
    check(f"[{voor}] de stand van de regel nu", "Enforce now" in page.inner_text("#inc-rule-now"))
    check(f"[{voor}] twee acties aangeboden", page.locator("#inc-act-testmode").count() == 1 and page.locator("#inc-act-report").count() == 1)

    check(f"[{voor}] formulier en bevestiging zijn dicht tot je klikt", not page.is_visible("#inc-report-form")
          and not page.is_visible("#inc-testmode-confirm"))
    # "This is not right"
    page.click("#inc-act-report")
    check(f"[{voor}] het formulier gaat open en de focus staat op de reden", page.evaluate("() => document.activeElement.id") == "inc-report-reason")
    check(f"[{voor}] aria-expanded volgt", page.get_attribute("#inc-act-report", "aria-expanded") == "true")
    page.click("#inc-report-send")
    check(f"[{voor}] zonder reden: een melding en geen verzoek", "Pick a reason" in page.inner_text(".inc-act-err")
          and not [x for x in gezien if x[0] == "post"])
    page.select_option("#inc-report-reason", "should_not_match")
    page.fill("#inc-report-note", "<script>alert(1)</script>")
    page.click("#inc-report-send")
    check(f"[{voor}] < of >: geweigerd voor er iets verstuurd wordt", "cannot contain" in page.inner_text(".inc-act-err")
          and not [x for x in gezien if x[0] == "post"])
    check(f"[{voor}] de notitie is begrensd op 200 tekens", page.get_attribute("#inc-report-note", "maxlength") == "200")
    page.fill("#inc-report-note", "Our own site link")
    shot(page, f"13-incident-melden-{venster}-{thema}")
    page.dblclick("#inc-report-send")
    page.wait_for_selector(".inc-tl > li[data-step='report']", timeout=10000)
    posts = [x for x in gezien if x[0] == "post"]
    check(f"[{voor}] dubbel klikken stuurt een verzoek", len(posts) == 1, str(posts))
    check(f"[{voor}] de body heeft alleen reason en note", posts and posts[0][2] == {"reason": "should_not_match", "note": "Our own site link"}, str(posts))
    melding = page.inner_text(".inc-tl > li[data-step='report']")
    check(f"[{voor}] de melding staat in de tijdlijn, HTML als platte tekst", NOTITIE in melding and page.locator(".inc-tl b").count() == 0, melding)
    check(f"[{voor}] na het opnieuw laden staat de focus weer op de knop", page.evaluate("() => document.activeElement.id") == "inc-act-report")
    check(f"[{voor}] en het formulier is weer dicht", not page.is_visible("#inc-report-form"))

    # De regel naar Test mode
    page.click("#inc-act-testmode")
    check(f"[{voor}] eerst bevestigen, in het paneel, met de focus op Ja", page.is_visible("#inc-testmode-confirm")
          and page.evaluate("() => document.activeElement.id") == "inc-testmode-yes" and page.locator(".sec-drawer").count() == 1)
    shot(page, f"13-incident-testmode-{venster}-{thema}")
    page.dblclick("#inc-testmode-yes")
    page.wait_for_function("() => (document.querySelector('#inc-rule-now') || {}).textContent === 'The rule is in Test mode now.'", timeout=10000)
    posts = [x for x in gezien if x[0] == "post" and x[1].endswith("rule-test-mode")]
    check(f"[{voor}] een POST met een lege body", len(posts) == 1 and posts[0][2] == {}, str(posts))
    check(f"[{voor}] daarna geen Test mode-knop meer", page.locator("#inc-act-testmode").count() == 0)

    page.evaluate("() => document.querySelector('.inc-d-body').scrollTo(0, 0)")
    shot(page, f"13-incident-tijdlijn-{venster}-{thema}")
    laag = cm.meet(page, wortel=".sec-drawer")
    check(f"[{voor}] alle tekst in het paneel haalt AA", not laag, json.dumps(laag)[:300])
    breed = page.evaluate("() => document.documentElement.scrollWidth")
    check(f"[{voor}] geen horizontaal scrollen ({breed})", breed <= int(venster))
    check(f"[{voor}] geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_serverfout_en_lezer(browser):
    print("\n== serverfout en alleen-lezer")
    page = nieuwe_pagina(browser, "1280", "licht")
    gezien: list = []
    stand = {"detail": detail_191(S.DETAIL[4]), "report_fout": True}
    open_paneel(page, "1280", "licht", gezien, stand, kan_bewerken=False)
    check("een alleen-lezer krijgt geen Test mode-knop, wel melden", page.locator("#inc-act-testmode").count() == 0
          and page.locator("#inc-act-report").count() == 1)
    page.click("#inc-act-report")
    page.select_option("#inc-report-reason", "other")
    page.click("#inc-report-send")
    page.wait_for_selector(".inc-act-err:not([hidden])", timeout=5000)
    check("de fout van de server staat in een role=alert", "at most 10" in page.inner_text(".inc-act-err")
          and page.get_attribute(".inc-act-err", "role") == "alert")
    check("de knop kan weer", page.is_enabled("#inc-report-send"))
    check("geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_backend_1_9_0_en_periode(browser):
    print("\n== backend van 1.9.0 en het periodefilter")
    page = nieuwe_pagina(browser, "1280", "donker")
    gezien: list = []
    open_paneel(page, "1280", "donker", gezien, {"detail": None}, oud=True)
    check("zonder one_off geen knoppen", page.locator("#inc-act-report, #inc-act-testmode").count() == 0)
    check("wel een tijdlijn uit wat er al was", page.locator(".inc-tl > li").count() == 3)
    page.keyboard.press("Escape")
    page.select_option("#inc-since", "24h")
    page.wait_for_timeout(900)
    lijst = [q for s, q in gezien if s == "lijst"]
    check("since gaat mee naar de server", lijst and lijst[-1].get("since") == "24h", str(lijst[-1:]))
    check("en de pagina filtert zelf (de stub kent since niet; alle incidenten zijn ouder)", page.locator("tr.inc-row").count() == 0,
          str(page.locator("tr.inc-row").count()))
    check("geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_telling_van_everything_else(browser, venster="1280", thema="licht"):
    """1.9.1 (aanvulling): een incident dat een venster van de telling in Test mode is, leest als telling: aantallen,
    percentage en hooguit drie voorbeelden met id's. Geen inhoud, en de tekst komt als tekst in beeld."""
    voor = f"{venster}/{thema}"
    print(f"\n== telling {voor}")
    page = nieuwe_pagina(browser, venster, thema)
    gezien: list = []
    d = detail_191(S.DETAIL[4], dry_run=True, actions_kind="would_do", actor={"id": None, "name": None}, channel_id=None,
                   else_summary={"evaluated": 41, "matched": 1, "else": 40, "unknown": 0,
                                 "examples": [{"user_id": "555555555555555555", "channel_id": "666666666666666666"}]})
    open_paneel(page, venster, thema, gezien, {"detail": d})
    tekst = page.inner_text(".inc-tl")
    check(f"[{voor}] de telling met aantallen en percentage", "41 " in tekst and "40 (97.6%) went to Everything else" in tekst, tekst[:300])
    check(f"[{voor}] de regel zegt dat hij telde", "counted its Everything else in Test mode" in tekst, tekst[:300])
    check(f"[{voor}] een voorbeeld met id's", "member 555555555555555555 in channel 666666666666666666" in tekst, tekst[:300])
    check(f"[{voor}] geen scriptfouten", not page.fouten, str(page.fouten))
    shot(page, f"14-incident-telling-{venster}-{thema}")
    page.context.close()


def main():
    S.start_site()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            taken = [(test_paneel, (browser, v, t)) for v in ("1280", "390") for t in ("licht", "donker")]
            taken += [(test_serverfout_en_lezer, (browser,)), (test_backend_1_9_0_en_periode, (browser,))]
            taken += [(test_telling_van_everything_else, (browser, v, t)) for v in ("1280", "390") for t in ("licht", "donker")]
            for f, args in taken:
                try:
                    f(*args)
                except Exception as e:  # noqa: BLE001
                    FOUTEN.append(f"{f.__name__} {args[1:]}: {type(e).__name__}: {str(e)[:300]}")
                    print(f"  FOUT {f.__name__} {args[1:]}: {type(e).__name__}: {str(e)[:400]}")
            browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
