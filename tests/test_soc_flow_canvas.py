"""Browsertest van het canvas van de Flow-weergave (aanvulling op 1.8.1): vergroten, verschuiven, scrollen, zoomen.

Vast: de knop "Full screen" legt de flow over het hele venster (ook zonder Fullscreen API, zoals op een iPhone) en
Escape of dezelfde knop gaat terug; het instellingenpaneel zweeft er dan overheen. Het canvas heeft een vaste grootte
en schaalt een grotere flow NIET omlaag; je pakt de stippelachtergrond vast en sleept (muis), het wiel scrolt, Ctrl of
Cmd plus het wiel zoomt waar de aanwijzer staat, twee vingers knijpen, + en - en 0 op het toetsenbord. Je kunt niet ver
voorbij de inhoud. "Fit to screen" brengt alles weer in beeld. De titel van het paneel wordt niet door de vaste kop
afgesneden, en "list" en "max distance" van een afbeeldingsvoorwaarde overlappen niet.

DRAAIEN:   python tests/test_soc_flow_canvas.py          (schermafbeeldingen in SOC_SHOTS_FLOW)
Backend:   SOC_BACKEND_DIR en SOC_BOT_DIR wijzen naar een checkout met het afbeeldingsblad (images.enabled via SOC_JSON_PATH).
"""
from __future__ import annotations

import json
import os
import sys
import tempfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

_vlag = os.path.join(tempfile.mkdtemp(prefix="flowcanvas"), "soc.json")
with open(_vlag, "w", encoding="utf-8") as _f:
    json.dump({"images": {"enabled": True}}, _f)
os.environ.setdefault("SOC_JSON_PATH", _vlag)

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import g  # noqa: E402
from test_soc_bouwer import AANTAL, FOUTEN, check, nieuwe_pagina  # noqa: E402
from test_soc_flow import open_regel, schoot  # noqa: E402
import test_soc_flow as TF  # noqa: E402

TF.SHOTS = os.environ.get("SOC_SHOTS_FLOW", r"C:\work\bucky-logboek\inbox\reviews\flow-schermen")
BEELD = {"name": "Known picture", "event_type": "message_create", "severity": 3, "run_state": "log_only",
         "conditions": g("AND", {"type": "image_matches_known", "list": "bucky-scams", "max_distance": 6}),
         "actions": [{"action": "delete_message"}]}

BOX = "(sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return {l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height}; }"
SCROLL = "() => { const c = document.getElementById('rb2-fl-canvas'); return {l: c.scrollLeft, t: c.scrollTop, mx: c.scrollWidth - c.clientWidth, my: c.scrollHeight - c.clientHeight, w: c.clientWidth, h: c.clientHeight}; }"


def zoom(page):
    return int(page.inner_text(".rb2-fl-zval").rstrip("%"))


def zet_zoom(page, naar):
    for _ in range(12):
        z = zoom(page)
        if z == naar:
            return
        page.click("[data-fk='fl:zoomin']" if z < naar else "[data-fk='fl:zoomout']")


def leeg_punt(page):
    """Een punt op de stippelachtergrond: links in het canvas, op de hoogte van het midden, buiten elke kaart."""
    b = page.evaluate(BOX, "#rb2-fl-canvas")
    return b["l"] + 14, b["t"] + b["h"] / 2


def test_vergroten(browser, thema, breedte, hoogte):
    print(f"vergroten ({thema}, {breedte})")
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    open_regel(page)
    tag = f"{breedte}-{thema}"
    voor = page.evaluate(BOX, "#rb2-flow-pane")
    check("de knop Full screen staat bij de zoomknoppen", page.is_visible("[data-fk='fl:full']"))
    page.click("[data-fk='fl:full']")
    page.wait_for_timeout(250)
    vol = page.evaluate(BOX, "#rb2-flow-pane")
    check("vergroten: de flow vult het hele venster", abs(vol["w"] - breedte) < 2 and abs(vol["h"] - hoogte) < 2, str(vol))
    check("vergroten: de knop meldt zich als ingedrukt en heet Exit full screen",
          page.get_attribute("[data-fk='fl:full']", "aria-pressed") == "true" and page.get_attribute("[data-fk='fl:full']", "aria-label") == "Exit full screen")
    check("vergroten: de rest van de pagina is inert (geen toetsenbord erachter)",
          page.evaluate("() => { const p = document.getElementById('rb2-flow-pane'); for (let n = p; n && n.parentElement; n = n.parentElement) for (const s of n.parentElement.children) if (s !== n && !s.inert && s.tagName !== 'SCRIPT') return s.tagName + '.' + s.className; return ''; }") == "")
    check("vergroten: de pagina erachter scrolt niet", page.evaluate("() => getComputedStyle(document.documentElement).overflow") == "hidden")
    sc = page.evaluate(SCROLL)
    check("vergroten: het canvas is groter geworden", sc["h"] > 500 or breedte < 700, str(sc))
    page.click("[data-fk='fl:cond']")
    page.wait_for_timeout(250)
    pb = page.evaluate(BOX, "#rb2-fl-panel")
    check("vergroten: het paneel zweeft over het canvas en blijft in het venster",
          pb["r"] <= breedte + 1 and pb["b"] <= hoogte + 1 and pb["t"] >= -1 and (breedte < 760 or pb["w"] <= 381), str(pb))
    schoot(page, f"7-volledig-scherm-paneel-{tag}.png")
    page.keyboard.press("Escape")       # eerst het paneel
    check("Escape sluit eerst het paneel en laat de flow vergroot", page.is_hidden("#rb2-fl-panel") and "rb2-fl-full" in page.get_attribute("#rb2-flow-pane", "class"))
    schoot(page, f"7-volledig-scherm-{tag}.png")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)          # het verlaten van het echte volle scherm is asynchroon
    na = page.evaluate(BOX, "#rb2-flow-pane")
    check("Escape gaat terug naar de pagina", "rb2-fl-full" not in page.get_attribute("#rb2-flow-pane", "class") and abs(na["w"] - voor["w"]) < 2, str(na))
    page.click("[data-fk='fl:full']")
    page.wait_for_timeout(120)
    page.click("[data-fk='fl:full']")
    check("dezelfde knop gaat ook terug", "rb2-fl-full" not in page.get_attribute("#rb2-flow-pane", "class"))
    check("terug: de pagina is weer te bedienen", page.evaluate("() => document.querySelectorAll('[inert]').length") == 0)
    check("geen JavaScript- of CSP-fout", not page.fouten, str(page.fouten[:2]))
    page.context.close()


def test_verschuiven(browser, thema, breedte, hoogte):
    print(f"verschuiven, scrollen, zoomen ({thema}, {breedte})")
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    open_regel(page)
    tag = f"{breedte}-{thema}"
    c0 = page.evaluate(BOX, "#rb2-fl-canvas")
    zet_zoom(page, 150)
    c1 = page.evaluate(BOX, "#rb2-fl-canvas")
    check("het canvas houdt zijn vaste grootte als de flow groter wordt", abs(c0["h"] - c1["h"]) < 1 and abs(c0["w"] - c1["w"]) < 1, f"{c0} {c1}")
    s = page.evaluate(SCROLL)
    check("een grotere flow schaalt niet mee omlaag: er valt te scrollen", s["my"] > 100, str(s))
    check("het canvas heeft een rand", page.evaluate("() => getComputedStyle(document.getElementById('rb2-fl-canvas')).boxShadow") != "none")
    # slepen met de muis aan de stippelachtergrond
    x, y = leeg_punt(page)
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x, y - 120, steps=6); page.mouse.up()
    t = page.evaluate(SCROLL)
    check("slepen aan de achtergrond verschuift het canvas", t["t"] > s["t"] + 60, f"{s['t']} -> {t['t']}")
    # een sleep op een kaart verschuift niets
    kb = page.evaluate(BOX, "[data-fk='fl:trigger']")
    if kb["t"] > c1["t"] and kb["b"] < c1["b"]:
        v = page.evaluate(SCROLL)
        page.mouse.move(kb["l"] + 40, kb["t"] + 20); page.mouse.down(); page.mouse.move(kb["l"] + 40, kb["t"] - 10, steps=3); page.mouse.up()
        check("een sleep op een kaart verschuift het canvas niet", page.evaluate(SCROLL)["t"] == v["t"])
        page.keyboard.press("Escape")
    # niet ver buiten de inhoud
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x, y - 4000, steps=4); page.mouse.up()
    e = page.evaluate(SCROLL)
    kol = page.evaluate(BOX, "#rb2-fl-stage")
    check("je kunt niet ver voorbij de inhoud slepen (de onderrand blijft binnen een halve schermhoogte)",
          e["t"] == e["my"] and (e["h"] - (kol["b"] - c1["t"])) < e["h"] * 0.6, f"{e} {kol}")
    # het wiel scrolt het canvas
    page.evaluate("() => { document.getElementById('rb2-fl-canvas').scrollTop = 0; }")
    cb = page.evaluate(BOX, "#rb2-fl-canvas")
    page.mouse.move(cb["l"] + 20, cb["t"] + cb["h"] / 2)
    page.mouse.wheel(0, 240)
    page.wait_for_timeout(200)
    check("het wiel beweegt het canvas omhoog en omlaag", page.evaluate(SCROLL)["t"] > 100, str(page.evaluate(SCROLL)))
    z0 = zoom(page)
    page.keyboard.down("Control"); page.mouse.wheel(0, -120); page.mouse.wheel(0, -120); page.keyboard.up("Control")
    page.wait_for_timeout(200)
    check("Ctrl plus het wiel zoomt (de pagina zoomt niet mee)", zoom(page) > z0, f"{z0} -> {zoom(page)}")
    z0 = zoom(page)
    page.keyboard.down("Meta"); page.mouse.wheel(0, 120); page.mouse.wheel(0, 120); page.keyboard.up("Meta")
    page.wait_for_timeout(200)
    check("Cmd plus het wiel zoomt ook", zoom(page) < z0, f"{z0} -> {zoom(page)}")
    # knijpen: twee aanraakpunten die uit elkaar gaan
    z0 = zoom(page)
    cb = page.evaluate(BOX, "#rb2-fl-canvas")
    mx, my = cb["l"] + cb["w"] / 2, cb["t"] + 80
    # 1.9.0: aanraken loopt via touch-events (twee vingers), zie test_soc_flow_touch.py voor echte aanraking
    page.evaluate("""([x, y]) => { const c = document.getElementById('rb2-fl-canvas');
      const t = (id, px) => new Touch({ identifier: id, target: c, clientX: px, clientY: y });
      const ev = (type, a, b) => c.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t(1, a), t(2, b)],
        changedTouches: [t(1, a), t(2, b)], bubbles: true, cancelable: true }));
      ev('touchstart', x - 30, x + 30);
      for (let i = 1; i <= 6; i++) ev('touchmove', x - 30 - i * 12, x + 30 + i * 12);
      ev('touchend', x - 100, x + 100); }""", [mx, my])
    check("knijpen met twee vingers zoomt in", zoom(page) > z0, f"{z0} -> {zoom(page)}")
    # toetsenbord
    page.focus("[data-fk='fl:trigger']")
    z0 = zoom(page)
    page.keyboard.press("-")
    check("de toets - zoomt uit als de focus in het canvas staat", zoom(page) < z0)
    page.focus("[data-fk='fl:trigger']")
    page.keyboard.press("ArrowDown")
    check("de pijltjes lopen nog steeds langs de stappen", (page.evaluate("() => document.activeElement.dataset.fk") or "") != "fl:trigger")
    page.focus("[data-fk='fl:trigger']")
    page.keyboard.press("Enter")
    check("Enter opent nog steeds het paneel", page.is_visible("#rb2-fl-panel"))
    page.keyboard.press("Escape")
    # passend
    zet_zoom(page, 200)
    x, y = leeg_punt(page)
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 20, y - 200, steps=5); page.mouse.up()
    schoot(page, f"8-verschoven-{tag}.png")
    page.click("[data-fk='fl:fit']")
    page.wait_for_timeout(150)
    cb = page.evaluate(BOX, "#rb2-fl-canvas")
    kol = page.evaluate(BOX, "#rb2-fl-stage > *")
    check("Fit to screen brengt de hele flow weer in beeld",
          kol["l"] >= cb["l"] - 1 and kol["r"] <= cb["r"] + 1 and kol["t"] >= cb["t"] - 1 and kol["b"] <= cb["b"] + 1, f"{kol} in {cb}")
    check("geen JavaScript- of CSP-fout", not page.fouten, str(page.fouten[:2]))
    page.context.close()


def test_paneel(browser, thema, breedte, hoogte):
    print(f"paneel: titel en velden ({thema}, {breedte})")
    page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
    H.reset(rules=[BEELD])
    H.open_builder(page, hash_="rulebuilder2/1", weergave="rows", gezien=None)
    H.kies_weergave(page, "flow")
    page.click("[data-fk='fl:cond']")
    page.wait_for_timeout(300)
    kop = page.evaluate("""() => { const h = document.getElementById('rb2-fl-ph'); const r = h.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + 6, r.top + r.height / 2); return { t: r.top, ok: !!top && (top === h || h.contains(top)) }; }""")
    check("de titel van het paneel is niet afgesneden en niet bedekt", kop["ok"] and kop["t"] >= 0, str(kop))
    boxen = page.evaluate("""() => [...document.querySelectorAll('#rb2-fl-panel input, #rb2-fl-panel select')].map(e => { const r = e.getBoundingClientRect(); return [e.id, r.left, r.top, r.right, r.bottom]; })""")
    zichtbaar = [b for b in boxen if b[3] > b[1]]
    check("de velden van 'look like a known scam picture' zijn er (list en max distance)", any("-p-list" in b[0] for b in zichtbaar) and any("-p-max_distance" in b[0] for b in zichtbaar), str(boxen))
    overlap = [(a[0], b[0]) for i, a in enumerate(zichtbaar) for b in zichtbaar[i + 1:] if a[1] < b[3] and b[1] < a[3] and a[2] < b[4] and b[2] < a[4]]
    check("geen enkel veld in het paneel overlapt een ander", not overlap, str(overlap))
    pb = page.evaluate(BOX, "#rb2-fl-panel")
    check("geen veld steekt buiten het paneel", all(b[1] >= pb["l"] - 1 and b[3] <= pb["r"] + 1 for b in zichtbaar), str(pb))
    page.context.close()


def main():
    H.start_servers()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for t in ("licht", "donker"):
                for (b, h) in ((1280, 900), (390, 844)):
                    for f in (test_vergroten, test_verschuiven, test_paneel):
                        try:
                            f(browser, t, b, h)
                        except Exception as e:  # noqa: BLE001
                            FOUTEN.append(f"{f.__name__} {t} {b}: {type(e).__name__}: {str(e)[:300]}")
                            print(f"  FOUT {f.__name__} {t} {b}: {type(e).__name__}: {str(e)[:300]}")
            browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
