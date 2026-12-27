"""Premium uit op de site (27 december 2026): geen aanbod, geen uitnodiging tot een Security Boost, en wat je al hebt
blijft zichtbaar. Met de vlag aan verandert er niets.

DRAAIEN (een script, zoals de andere browsertests):
    python tests/test_premium_uit_overal.py
Start zelf de statische server en het harnas van de regelbouwer, op eigen poorten: een server die al op 8899 draait kan
een andere werkmap bedienen. De API is nagespeeld en niets gaat naar de echte.
"""

from __future__ import annotations

import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from playwright.sync_api import sync_playwright        # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("SITE_POORT", "8951")
os.environ.setdefault("SOC_HARNAS_POORT", "8952")
import soc_bouwer_hulp as H                             # noqa: E402
from test_premium_boosts import _tier                   # noqa: E402

VERKOOP = re.compile(r"\b(premium|cipher|boost|boosts|boosted)\b|\+premium", re.I)
GID = H.GID
BOOST_ACTIEF = {"state": "active", "user_id": "100000000000000431", "user_name": "Nova", "expires_at": "2027-03-01T10:00:00",
                "grace_until": None, "assigned_at": "2026-09-01T10:00:00", "duration_days": 180, "source": "purchase"}
BOOST_RESPIJT = {**BOOST_ACTIEF, "state": "grace", "grace_until": "2027-01-05T10:00:00"}


def instellingen(boost=None):
    geboost = boost is not None
    return {"mode": "normal", "admin_immunity": True, "owner_only_immunity": False, "config_version": 3,
            "alert_channel_id": None, "logging_channel_id": None, "quarantine_role_id": None,
            "retention_days": 14,
            "retention": {"default": 14, "options": [14, 30, 90, 180, 365],
                          "selectable": [14, 30, 90, 180, 365] if geboost else [14], "max": 365 if geboost else 14},
            "limits": {"retention_days": 365 if geboost else 14, "soc_rules": 30 if geboost else 10, "snapshots": 25 if geboost else 10,
                       "plan": "boosted" if geboost else "free"},
            "boost": boost}


def _json(route, status, body):
    origin = route.request.headers.get("origin")
    if route.request.method == "OPTIONS":
        route.fulfill(status=204, headers=H._cors(origin))
        return
    route.fulfill(status=status, content_type="application/json", headers=H._cors(origin), body=json.dumps(body))


def nieuwe_pagina(browser):
    """Een pagina waar niets de echte API bereikt; wat een test zelf naspeelt wint van deze vangroute."""
    page = browser.new_page()
    page.route("https://api.buckybot.app/**", lambda r: _json(r, 404, {"error": "Not found"}))
    return page


def zet_vlag(page, aan):
    page.route("**/api/site/features", lambda r: _json(r, 200, {"features": {
        "premium": aan, "soc": True, "security_center": True, "rule_builder": True}}))


def beveiliging(browser, hash_, *, aan, boost=None, at_limit=False):
    """Open een pagina van het Security Center met deze vlag en boost; geef (pagina, zichtbare tekst van de inhoud)."""
    page = nieuwe_pagina(browser)

    def onderschep(route, req):
        if req.url.split("?")[0].endswith("/rules/usage"):
            gebruikt = 10 if at_limit else 2
            # de SOC-routes geven kale JSON terug, zonder {ok, data} eromheen
            _json(route, 200, {"used": gebruikt, "limit": 10, "at_limit": at_limit, "unlimited": False,
                               "boosted": False, "enabled": gebruikt})
            return True
        return False
    H.installeer_routes(page, onderschep=onderschep)
    zet_vlag(page, aan)
    page.route(f"**/api/security/{GID}/settings", lambda r: _json(r, 200, {"ok": True, "data": instellingen(boost)}))
    page.route(f"**/api/security/{GID}/overview", lambda r: _json(r, 200, {"ok": True, "data": {"security_score": 80}}))
    page.goto(f"{H.BASIS}/security.html?guild_id={GID}#{hash_}", wait_until="domcontentloaded")
    wacht = {"settings": "#sec-retention-card", "overview": "text=Security Health", "rules": "#soc-rules-head [class]",
             "rulebuilder2": ".rb2-usage"}[hash_]
    page.wait_for_selector(wacht, timeout=20000)
    page.wait_for_timeout(300)
    return page, page.inner_text("#sec-content")


def premiumpagina(browser, *, antwoord):
    """De premiumpagina met dit antwoord op /api/premium/tiers; geef (pagina, zichtbare tekst)."""
    page = nieuwe_pagina(browser)
    zet_vlag(page, True)
    page.route("**/api/premium/me", lambda r: _json(r, 200, {"signed_in": False}))
    page.route("**/api/premium/tiers", lambda r: _json(r, *antwoord))
    page.goto(f"{H.BASIS}/premium.html", wait_until="domcontentloaded")
    page.wait_for_function("() => !document.body.classList.contains('pr-laden')", timeout=15000)
    return page, page.inner_text("body")


def main():
    fouten = []

    def check(ok, tekst):
        print(("  OK   " if ok else "  FOUT ") + tekst)
        if not ok:
            fouten.append(tekst)

    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()

            # ---- premium.html ----------------------------------------------------------------
            for naam, antwoord in (("vlag uit (503)", (503, {"error": "switched off", "feature": "premium"})),
                                   ("catalogus niet gepubliceerd (404)", (404, {"available": False}))):
                page, tekst = premiumpagina(browser, antwoord=antwoord)
                main_tekst = page.inner_text("#pr-main")
                check("This page is not available right now." in main_tekst, f"premium.html, {naam}: de neutrale mededeling")
                check(not VERKOOP.search(tekst), f"premium.html, {naam}: geen premium, Cipher of boost in beeld: {VERKOOP.findall(tekst)}")
                check(not VERKOOP.search(page.title()), f"premium.html, {naam}: ook niet in de tabtitel ({page.title()!r})")
                check(page.locator("#premium-link").count() == 0, f"premium.html, {naam}: geen Premium-link")
                over = page.evaluate("""() => [...document.querySelector('#pr-main').children]
                    .filter((k) => k.offsetParent !== null && !k.matches('h1.pr-title, #pr-status')).map((k) => k.className)""")
                check(over == [], f"premium.html, {naam}: ook geen beeld zonder tekst, zoals de tierbadges ({over})")
                page.close()

            page, tekst = premiumpagina(browser, antwoord=(503, {"error": "premium catalogue unavailable"}))
            check("couldn" in tekst and "Bucky Premium" in tekst, "een kapotte catalogus is geen 'uit'")
            page.close()

            page, tekst = premiumpagina(browser, antwoord=(200, {"available": True, "tiers": [
                _tier("bucky_plus", 1, "Bucky+", "$4.99 / month"), _tier("elite", 3, "Elite", "$14.99 / month")]}))
            check(page.locator(".pr-held").is_visible(), "met premium aan staan de tierbadges er")
            check("Bucky Premium" in tekst and page.locator("#pr-grid .pr-card").count() == 2 and page.title() == "Bucky Premium",
                  "met premium aan staat alles er als voorheen")
            page.close()

            # ---- de voorwaarden ----------------------------------------------------------------
            # Een verborgen link mag geen halve zin achterlaten ("listed on our  and on ...").
            for versie, pad in (("v1", "tos.html"), ("v2", "v2/tos.html")):
                for aan, verwacht in ((True, "listed on our Premium page and on the Discord store page"),
                                      (False, "listed on the Discord store page")):
                    page = nieuwe_pagina(browser)
                    zet_vlag(page, aan)
                    page.goto(f"{H.BASIS}/{pad}?site={versie}", wait_until="load")
                    if aan:
                        page.wait_for_load_state("networkidle")
                    else:
                        page.wait_for_selector(".legal-body p [data-feature='premium']", state="hidden", timeout=15000)
                    zin = " ".join(page.locator("p", has_text="Know what you are buying").inner_text().split())
                    check(verwacht in zin, f"{pad}, premium {'aan' if aan else 'uit'}: {zin[zin.find('listed'):][:70]!r}")
                    page.close()

            # ---- Settings ----------------------------------------------------------------------
            page, tekst = beveiliging(browser, "settings", aan=False)
            check(not VERKOOP.search(tekst), f"settings zonder boost, uit: niets over boosts: {VERKOOP.findall(tekst)}")
            check(page.locator("#sec-boost-card").count() == 0, "settings zonder boost, uit: geen boostkaart")
            opties = page.locator("#sec-retention-card option").all_inner_texts()
            check(opties == ["14 days"], f"settings zonder boost, uit: alleen wat je kunt kiezen ({opties})")
            check("Every server keeps security data for 14 days." in tekst, "settings uit: de feitelijke regel blijft")
            page.close()

            page, tekst = beveiliging(browser, "settings", aan=False, boost=BOOST_ACTIEF)
            check("Given by Nova" in tekst and "+premium" not in tekst, "settings met boost, uit: wat je hebt blijft zichtbaar")
            page.close()

            page, tekst = beveiliging(browser, "settings", aan=False, boost=BOOST_RESPIJT)
            check("keeps its extended limits until" in tekst and "+premium" not in tekst and "Assign a new boost" not in tekst,
                  "settings in respijt, uit: geen uitnodiging")
            page.close()

            page, tekst = beveiliging(browser, "settings", aan=True)
            check("from +premium in Discord" in tekst and "(needs a Security Boost)" in " ".join(page.locator("#sec-retention-card option").all_inner_texts()),
                  "settings, aan: de uitnodiging en de treden zijn er als voorheen")
            page.close()

            page, tekst = beveiliging(browser, "settings", aan=True, boost=BOOST_RESPIJT)
            check("in Discord, with +premium" in tekst, "settings in respijt, aan: de uitnodiging blijft")
            page.close()

            # ---- Overview ----------------------------------------------------------------------
            page, tekst = beveiliging(browser, "overview", aan=False)
            check(not VERKOOP.search(tekst) and page.locator("#sec-boost-card").count() == 0, "overview zonder boost, uit: geen boostkaart")
            page.close()
            page, tekst = beveiliging(browser, "overview", aan=True)
            check(page.locator("#sec-boost-card").count() == 1, "overview, aan: de boostkaart staat er")
            page.close()

            # ---- de regellimiet ----------------------------------------------------------------
            for hash_ in ("rules", "rulebuilder2"):
                page, tekst = beveiliging(browser, hash_, aan=False, at_limit=True)
                check("Maximum rules reached" in tekst and not VERKOOP.search(tekst),
                      f"{hash_} aan de limiet, uit: de limiet zonder boost: {VERKOOP.findall(tekst)}")
                page.close()
                page, tekst = beveiliging(browser, hash_, aan=True, at_limit=True)
                check("A Security Boost raises the cap." in tekst, f"{hash_} aan de limiet, aan: als voorheen")
                page.close()

            # ---- de organisatie-app in de VM ----------------------------------------------------
            page = nieuwe_pagina(browser)
            page.goto(f"{H.BASIS}/premium.html", wait_until="domcontentloaded")
            for toon in (False, True, None):
                uit = page.evaluate("""async (toon) => {
                    const app = await import('/vm/apps/OrgApp.js');
                    const item = { rank_order: ['recruit', 'officer'], interest: {}, credits: {} };
                    if (toon !== null) item.show_cipher = toon;
                    return app.renderOrgApp(null, { appState: { tab: 'card', loading: false, error: null, standings: [],
                        viewer: { rank: 'officer', user_id: '1' }, data: { card: { item } } } });
                }""", toon)
                if toon is False:
                    check("Cipher" not in uit and "Premium" not in uit, "VM, premium uit: geen Cipher-blok op je kaart")
                else:
                    check("Cipher balance" in uit, f"VM, show_cipher={toon}: het blok staat er als voorheen")
            page.close()

            browser.close()
    finally:
        H.stop_servers()

    print("\n" + ("ALLES GROEN" if not fouten else f"{len(fouten)} FOUT(EN)"))
    sys.exit(1 if fouten else 0)


if __name__ == "__main__":
    main()
