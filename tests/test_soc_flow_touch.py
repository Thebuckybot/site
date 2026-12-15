"""Aanraken in de Flow-weergave op een telefoon (1.9.0, review 1.8.1 punt 4).

Vast, met ECHTE aanraking in Chromium (CDP Input.dispatchTouchEvent in een context met has_touch en is_mobile, dus
de browser doet zelf het scrollen en knijpen):
  * een vinger op het canvas scrolt de PAGINA, het canvas blijft staan;
  * twee vingers verschuiven het canvas, de pagina blijft staan;
  * knijpen zoomt de flow (de zoomwaarde), niet de pagina (visualViewport.scale blijft 1);
  * een tik op een kaart opent nog steeds het paneel;
  * de hint staat er op een aanraakscherm en niet op een desktop;
  * Full screen blijft er, en daar verschuift een vinger het canvas weer;
  * geen JavaScript-fouten.
Wat dit NIET bewijst: Safari op een echte iPhone (WebKit heeft in Playwright op Windows geen aanraking), de
traagheid van een echte vinger, en of een tweede vinger die later neerkomt dan de eerste net genoeg begint om de pagina
al te laten scrollen (dan kan de browser die beweging niet meer terugnemen).
DRAAIEN: SOC_BACKEND_DIR=... python tests/test_soc_flow_touch.py
"""
from __future__ import annotations

import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from test_soc_bouwer import AANTAL, FOUTEN, check  # noqa: E402
from test_soc_flow import GEMAAKT, open_regel, schoot  # noqa: E402
from test_soc_flow_canvas import BOX, SCROLL, zet_zoom, zoom  # noqa: E402


def telefoon(browser, thema):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              reduced_motion="reduce")
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    page.on("console", lambda m: page.fouten.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.cdp = ctx.new_cdp_session(page)
    return page


def veeg(page, punten_van, punten_naar, stappen=12):
    """Een of meer vingers van punten_van naar punten_naar, in stappen, met echte touch-invoer."""
    def tp(pts):
        return [{"x": x, "y": y, "id": i, "radiusX": 4, "radiusY": 4, "force": 1} for i, (x, y) in enumerate(pts)]
    page.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": tp(punten_van)})
    for s in range(1, stappen + 1):
        f = s / stappen
        pts = [(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f) for a, b in zip(punten_van, punten_naar)]
        page.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": tp(pts)})
        page.wait_for_timeout(16)
    page.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_timeout(400)


def test_telefoon(browser, thema):
    print(f"aanraken op een telefoon ({thema})")
    page = telefoon(browser, thema)
    open_regel(page)
    zet_zoom(page, 150)
    page.evaluate("() => document.getElementById('rb2-fl-canvas').scrollIntoView({block: 'start'})")
    page.evaluate("() => window.scrollBy(0, -60)")
    page.wait_for_timeout(300)
    check("de hint staat er op een aanraakscherm", page.is_visible("#rb2-fl-touchhint"))
    check("Full screen staat er", page.is_visible("[data-fk='fl:full']"))
    check("de balk toont geen losse tekst null", "null" not in page.inner_text(".rb2-fl-bar"), page.inner_text(".rb2-fl-bar"))
    cb = page.evaluate(BOX, "#rb2-fl-canvas")
    x, y = cb["l"] + 20, cb["t"] + min(cb["h"] - 40, 300)
    # een vinger: de pagina scrolt, het canvas niet
    wy0, s0 = page.evaluate("() => window.scrollY"), page.evaluate(SCROLL)
    veeg(page, [(x, y)], [(x, y - 200)])
    wy1, s1 = page.evaluate("() => window.scrollY"), page.evaluate(SCROLL)
    check("een vinger scrolt de pagina", wy1 > wy0 + 80, f"{wy0} -> {wy1}")
    check("en het canvas blijft staan", s1["t"] == s0["t"] and s1["l"] == s0["l"], f"{s0} -> {s1}")
    # twee vingers: het canvas schuift, de pagina blijft
    cb = page.evaluate(BOX, "#rb2-fl-canvas")
    x, y = cb["l"] + cb["w"] / 2, cb["t"] + min(cb["h"] - 60, 260)
    wy0, s0 = page.evaluate("() => window.scrollY"), page.evaluate(SCROLL)
    veeg(page, [(x - 40, y), (x + 40, y)], [(x - 40, y - 150), (x + 40, y - 150)])
    wy1, s1 = page.evaluate("() => window.scrollY"), page.evaluate(SCROLL)
    check("twee vingers verschuiven het canvas", s1["t"] > s0["t"] + 60, f"{s0} -> {s1}")
    check("en de pagina blijft staan", abs(wy1 - wy0) < 2, f"{wy0} -> {wy1}")
    # knijpen: de flow zoomt, de pagina niet
    z0 = zoom(page)
    veeg(page, [(x - 30, y), (x + 30, y)], [(x - 120, y), (x + 120, y)])
    check("knijpen zoomt de flow", zoom(page) > z0, f"{z0} -> {zoom(page)}")
    check("en niet de pagina", page.evaluate("() => window.visualViewport ? window.visualViewport.scale : 1") == 1)
    schoot(page, f"12-telefoon-aanraken-390-{thema}.png")
    # een tik op een kaart opent het paneel
    page.locator("[data-fk='fl:trigger']").tap()
    page.wait_for_timeout(300)
    check("een tik op een kaart opent het paneel", page.is_visible("#rb2-fl-panel"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    if page.is_visible("#rb2-fl-panel"):
        page.locator("#rb2-fl-panel button[aria-label^='Close']").first.tap()
    # Full screen: een vinger verschuift het canvas weer
    page.locator("[data-fk='fl:full']").tap()
    page.wait_for_timeout(400)
    check("Full screen gaat open", page.evaluate("() => document.getElementById('rb2-flow-pane').classList.contains('rb2-fl-full')"))
    check("in Full screen geen hint", not page.is_visible("#rb2-fl-touchhint"))
    cb = page.evaluate(BOX, "#rb2-fl-canvas")
    x, y = cb["l"] + 20, cb["t"] + cb["h"] * 0.6
    s0 = page.evaluate(SCROLL)
    veeg(page, [(x, y)], [(x, y - 200)])
    s1 = page.evaluate(SCROLL)
    check("in Full screen verschuift een vinger het canvas", s1["t"] > s0["t"] + 60, f"{s0} -> {s1}")
    schoot(page, f"12-telefoon-volledig-390-{thema}.png")
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_desktop_geen_hint(browser):
    print("desktop: geen hint")
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    open_regel(page)
    check("op een desktop geen aanraakhint", not page.is_visible("#rb2-fl-touchhint"))
    check("en het canvas scrolt zelf (overflow auto)", page.evaluate("() => getComputedStyle(document.getElementById('rb2-fl-canvas')).overflowY") == "auto")
    ctx.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for f, a in ((test_telefoon, ("licht",)), (test_telefoon, ("donker",)), (test_desktop_geen_hint, ())):
                try:
                    f(browser, *a)
                except Exception as e:  # noqa: BLE001
                    FOUTEN.append(f"{f.__name__} {a}: {type(e).__name__}: {str(e)[:300]}")
                    print(f"  FOUT {f.__name__} {a}: {type(e).__name__}: {str(e)[:300]}")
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
