"""Sessie 26: de bouwer en de info-tooltips in WebKit (de motor van Safari), naast Chromium.

Draait dezelfde controles in WebKit en Chromium, in een iPad-venster (820x1180, aanraking), een iPhone-venster (390x844,
aanraking) en een bureaublad-venster (1280x900), in licht en donker thema:
  * Steps / Rows / Expression wisselen; Enter in Expression is een nieuwe regel en de echte parser neemt regeleinden aan;
  * de kleurlaag bestaat, ligt exact over de textarea (zelfde kader, zelfde regelmaat), de textarea-tekst is onzichtbaar
    maar de cursor niet, de laag volgt het scrollen; Format zet een lange expressie over meerdere regels met inspringing;
  * de tooltips op Security > Modules en Security > Punishments: de pop-up hangt aan <body>, wordt niet afgekapt, past op
    het scherm, haalt WCAG AA (4,5:1) en gaat open met hover, focus of een tik en dicht met Escape of een tik elders;
  * de supportserver-link bij Export/Import en de vertrouwenszin.
Een echte iPad-Safari is hier niet te starten: WebKit (Playwright) is dezelfde motor, niet hetzelfde apparaat.
"""
from __future__ import annotations

import json
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import GID  # noqa: E402

FOUTEN: list[str] = []
AANTAL = [0]
SHOTS = os.environ.get("SHOTS_DIR", "")          # zet dit om screenshots te bewaren (voor/na)
SHOT_TAG = os.environ.get("SHOTS_TAG", "na")

VENSTERS = {
    "ipad": dict(viewport={"width": 820, "height": 1180}, has_touch=True, is_mobile=True, device_scale_factor=2),
    "iphone": dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=3),
    "bureau": dict(viewport={"width": 1280, "height": 900}),
}

LANG = ("contains_link AND (account_age_less_than(days=7) OR has_attachment OR content_matches_regex(pattern=\"free\\\\s+nitro|airdrop|claim\\\\s+your\\\\s+gift\", ignore_case=true)) "
        "AND NOT user_has_role(role_id=\"123456789012345678\")")


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


# ---- contrast (WCAG) ---------------------------------------------------------------------------------------
def _lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def _rgb(s):
    import re
    m = re.findall(r"[\d.]+", s)
    v = [float(x) for x in m[:4]]
    return (v + [1.0])[:4] if len(v) == 3 else v


def _over(fg, bg):
    a = fg[3]
    return [fg[i] * a + bg[i] * (1 - a) for i in range(3)] + [1.0]


def luminance(c):
    return 0.2126 * _lin(c[0]) + 0.7152 * _lin(c[1]) + 0.0722 * _lin(c[2])


def contrast(fg, bg):
    fg = _over(fg, bg)
    a, b = luminance(fg), luminance(bg)
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


# ---- pagina's ------------------------------------------------------------------------------------------------
MODULES = [{"key": k, "label": l, "category": c, "enabled": True, "trigger": "threshold", "status": "ok"} for k, l, c in [
    ("anti_spam", "Anti-Spam", "Chat"), ("anti_nuke", "Anti-Nuke", "Structure"), ("anti_raid", "Anti-Raid", "Join"),
    ("anti_bots", "Anti-Bots", "Join"), ("anti_links", "Anti-Links", "Chat")]]
CHAINS = [{"id": 1, "trigger_key": "anti_spam", "mode": "normal", "name": "Spam chain", "is_system": True,
           "stages": [{"type": "timeout", "params": {}, "on_failure": "continue", "delay": None, "duration": None}]},
          {"id": 2, "trigger_key": "anti_nuke", "mode": "hard", "name": "Nuke chain", "is_system": True,
           "stages": [{"type": "ban", "params": {}, "on_failure": "continue", "delay": None, "duration": None}]}]
REGISTRY = {"stages": ["timeout", "ban", "kick", "quarantine"], "on_failure": ["continue", "abort"], "stage_meta": {}}


def zet_routes(page, **kw):
    H.installeer_routes(page, **kw)

    def antwoord(route, data):
        route.fulfill(status=200, content_type="application/json", headers=H._cors(route.request.headers.get("origin")),
                      body=json.dumps({"ok": True, "data": data}))

    def pad(naam, data):
        page.route(f"**/api/security/{GID}/{naam}", lambda route: (route.fulfill(status=204, headers=H._cors(route.request.headers.get("origin")))
                                                                    if route.request.method == "OPTIONS" else antwoord(route, data)))
    pad("modules", MODULES)
    pad("punishments", CHAINS)
    pad("registry", REGISTRY)


def nieuwe_pagina(browser, venster, thema):
    ctx = browser.new_context(reduced_motion="reduce", **VENSTERS[venster])
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    return page


def open_pagina(page, hash_):
    zet_routes(page)
    page.goto(f"{H.BASIS}/security.html?guild_id={GID}#{hash_}", wait_until="domcontentloaded")
    page.wait_for_selector("#sec-content h1, #sec-content .sec-card", timeout=20000)


def shot(page, naam):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f"{naam}.png"))


# ---- 1. de bouwer: wisselen, Enter, de laag, Format ---------------------------------------------------------
def test_bouwer(browser, motor, venster, thema):
    voor = f"{motor}/{venster}/{thema}"
    page = nieuwe_pagina(browser, venster, thema)
    H.reset()
    H.open_builder(page, "rulebuilder2", weergave=None)
    for naam in ("steps", "rows", "text", "steps", "text"):
        H.kies_weergave(page, naam)
    check(f"[{voor}] Steps, Rows en Expression wisselen", page.get_attribute("#rb2-view-text", "aria-checked") == "true")
    page.locator("#rb2-expression").scroll_into_view_if_needed()

    # autocorrect e.d.
    a = {k: page.get_attribute("#rb2-expression", k) for k in ("autocapitalize", "autocorrect", "spellcheck", "autocomplete")}
    check(f"[{voor}] autocapitalize/autocorrect/spellcheck staan uit", a == {"autocapitalize": "off", "autocorrect": "off", "spellcheck": "false", "autocomplete": "off"}, str(a))
    check(f"[{voor}] de textarea heeft een naam en de laag is aria-hidden", page.get_attribute("#rb2-expression", "aria-label") and page.get_attribute(".rb2-layer", "aria-hidden") == "true")

    # Enter = nieuwe regel, ook als er een suggestie open staat (Tab neemt hem over, Enter niet)
    page.click("#rb2-expression")
    page.keyboard.type("contains_link AND")
    page.keyboard.press("Enter")
    page.keyboard.type("NOT user_is_bot")
    page.keyboard.press("Enter")
    waarde = page.input_value("#rb2-expression")
    check(f"[{voor}] Enter maakt een nieuwe regel", waarde == "contains_link AND\nNOT user_is_bot\n", repr(waarde))
    page.keyboard.type("AND cont")
    page.wait_for_selector("#rb2-ac:not([hidden])", timeout=3000)
    page.keyboard.press("Enter")
    waarde = page.input_value("#rb2-expression")
    check(f"[{voor}] Enter met een open suggestielijst is ook een nieuwe regel (de suggestie wordt niet ongevraagd overgenomen)", waarde.endswith("AND cont\n"), repr(waarde))
    page.fill("#rb2-expression", "contains_link AND\n\n   NOT   user_is_bot\n")
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=8000)
    check(f"[{voor}] de echte parser (backend) neemt regeleinden en lege regels aan", "Valid" in page.inner_text("#rb2-text-status"), page.inner_text("#rb2-text-status"))

    # de kleurlaag
    page.fill("#rb2-expression", "contains_link AND\nNOT user_is_bot")
    page.wait_for_timeout(700)
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=8000)
    check(f"[{voor}] twee regels met een regeleinde: geldig", "Valid" in page.inner_text("#rb2-text-status"), page.inner_text("#rb2-text-status"))
    m = page.evaluate("""() => {
      const a = document.querySelector('#rb2-expression'), l = document.querySelector('.rb2-layer'), ed = document.querySelector('.rb2-ed');
      const cs = (e) => getComputedStyle(e);
      const kw = [...l.querySelectorAll('.rb2-layer-in span')].find(s => s.className.includes('rb2-t-kw'));
      const fn = [...l.querySelectorAll('.rb2-layer-in span')].find(s => s.className.includes('rb2-t-fn'));
      const first = l.querySelector('.rb2-layer-in span');
      const lr = l.querySelector('.rb2-layer-in').getBoundingClientRect(), ar = a.getBoundingClientRect();
      const pick = (e) => ({ f: cs(e).fontFamily, s: cs(e).fontSize, lh: cs(e).lineHeight, p: cs(e).padding, t: cs(e).tabSize, ls: cs(e).letterSpacing, lig: cs(e).fontVariantLigatures });
      return { layered: ed.classList.contains('rb2-layered'), a: ar.toJSON(), l: l.getBoundingClientRect().toJSON(),
        fill: cs(a).webkitTextFillColor, color: cs(a).color, bg: cs(a).backgroundColor, caret: cs(a).caretColor,
        kw: kw && cs(kw).color, fn: fn && cs(fn).color, ma: pick(a), ml: pick(l),
        dx: lr.left - (ar.left + 12), dy: lr.top - (ar.top + 12), nl: l.textContent.includes('\\n'),
        lines: Math.round((l.querySelector('.rb2-layer-in').getBoundingClientRect().height) / 20), forced: matchMedia('(forced-colors: active)').matches };
    }""")
    check(f"[{voor}] de kleurlaag staat aan", m["layered"])
    bb = all(abs(m["a"][k] - m["l"][k]) < 0.6 for k in ("x", "y", "width", "height"))
    check(f"[{voor}] laag en textarea hebben dezelfde bounding box", bb, f"{m['a']} {m['l']}")
    check(f"[{voor}] laag en textarea hebben dezelfde tekstmaten", m["ma"] == m["ml"], f"{m['ma']} / {m['ml']}")
    check(f"[{voor}] de eerste letter van de laag ligt op het beginpunt van de textarea (padding 12)", abs(m["dx"]) < 0.6 and abs(m["dy"]) < 0.6, f"dx={m['dx']} dy={m['dy']}")
    check(f"[{voor}] de laag heeft evenveel regels als de tekst (2, plus de ruimteregel)", m["lines"] in (2, 3), str(m["lines"]))
    check(f"[{voor}] de eigen tekst van de textarea is onzichtbaar, de achtergrond doorzichtig", m["fill"] in ("rgba(0, 0, 0, 0)", "transparent") and m["bg"] == "rgba(0, 0, 0, 0)", f"{m['fill']} {m['bg']}")
    check(f"[{voor}] de cursor is wel zichtbaar", m["caret"] not in ("rgba(0, 0, 0, 0)", "transparent"), m["caret"])
    check(f"[{voor}] een sleutelwoord en een voorwaarde hebben verschillende kleuren", m["kw"] and m["fn"] and m["kw"] != m["fn"], f"{m['kw']} {m['fn']}")
    # de gekleurde tekst haalt contrast op de achtergrond van het veld
    bgv = page.evaluate("() => getComputedStyle(document.querySelector('.rb2-ed')).backgroundColor")
    if not _rgb(bgv)[3] < 1:
        for naam in ("kw", "fn"):
            check(f"[{voor}] kleur {naam} haalt 4,5:1 op het veld", contrast(_rgb(m[naam]), _rgb(bgv)) >= 4.5, f"{m[naam]} op {bgv}: {contrast(_rgb(m[naam]), _rgb(bgv)):.2f}")

    # lang: breekt om (geen horizontale scroll), de laag blijft over de tekst
    page.fill("#rb2-expression", LANG)
    page.wait_for_timeout(300)
    page.evaluate("() => { const a = document.querySelector('#rb2-expression'); a.scrollLeft = 120; a.dispatchEvent(new Event('scroll')); }")
    page.wait_for_timeout(120)
    sl = page.evaluate("() => document.querySelector('#rb2-expression').scrollLeft")
    ov = page.evaluate("() => getComputedStyle(document.querySelector('#rb2-expression')).overflowX")
    check(f"[{voor}] de textarea scrolt niet horizontaal (de regel breekt om)", sl == 0 and ov == "hidden", f"{sl} {ov}")

    # Format
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=8000)
    page.click("#rb2-format")
    page.wait_for_function("() => document.querySelector('#rb2-expression').value.includes('\\n')", timeout=8000)
    f = page.input_value("#rb2-expression")
    regels = f.split("\n")
    check(f"[{voor}] Format zet de lange expressie over meerdere regels", len(regels) >= 4, repr(f))
    check(f"[{voor}] Format springt in per groep", any(r.startswith("  ") for r in regels), repr(f))
    page.wait_for_timeout(700)
    check(f"[{voor}] de geformatteerde expressie is nog steeds geldig", page.locator("#rb2-text-status .rb2-ok").count() == 1, page.inner_text("#rb2-text-status"))
    shot(page, f"bouwer-expression-{venster}-{thema}-{motor}-{SHOT_TAG}")

    # geen dubbele uitleg, Limits apart
    page.locator("[data-fk='help:if']").click()              # de uitleg zit achter de (i)
    tekst = page.inner_text("#rb2-if")
    check(f"[{voor}] de uitleg onder Expression staat er één keer", tekst.count("nothing is saved until you press Save") == 1 and "This is the same rule as the rows" not in tekst, tekst[:300])
    check(f"[{voor}] 'Limits:' is een eigen regel", page.locator("#rb2-if p.rb2-meter").inner_text().startswith("Limits:"))
    page.locator("[data-fk='help:if']").click()

    # wisselen terug naar rijen met de regeleinden erin
    H.kies_weergave(page, "rows")
    check(f"[{voor}] terug naar Rows: de regel met regeleinden wordt rijen", page.locator("#rb2-if .rb2-group").count() >= 1 and not page.fouten, str(page.fouten))
    page.context.close()


def test_forced_colors(browser, motor):
    ctx = browser.new_context(reduced_motion="reduce", forced_colors="active", viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    H.reset()
    H.open_builder(page, "rulebuilder2", weergave="text")
    page.fill("#rb2-expression", "contains_link AND\nNOT user_is_bot")
    page.wait_for_timeout(400)
    r = page.evaluate("""() => ({ layered: document.querySelector('.rb2-ed').classList.contains('rb2-layered'), spans: document.querySelectorAll('.rb2-layer-in span').length,
       layer: getComputedStyle(document.querySelector('.rb2-layer')).visibility, v: document.querySelector('#rb2-expression').value })""")
    check(f"[{motor}/forced-colors] geen kleurlaag, de textarea toont zelf zijn tekst, met regeleinden", not r["layered"] and r["layer"] == "hidden" and "\n" in r["v"], str(r))
    ctx.close()


# ---- 2. tooltips ---------------------------------------------------------------------------------------------
def _tip(page):
    return page.evaluate("""() => { const b = document.querySelector('#sec-tipbox'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      return { r: r.toJSON(), parent: b.parentElement.tagName, pos: cs.position, fg: cs.color, bg: cs.backgroundColor, fs: cs.fontSize, ff: cs.fontFamily, text: b.textContent,
               vw: document.documentElement.clientWidth, vh: innerHeight, z: cs.zIndex } }""")


def open_tip(page, knop, touch):
    knop.scroll_into_view_if_needed()
    if touch:
        knop.tap()
    else:
        knop.hover()
    page.wait_for_timeout(120)


def test_tooltips(browser, motor, venster, thema, pagina):
    voor = f"{motor}/{venster}/{thema}/{pagina}"
    page = nieuwe_pagina(browser, venster, thema)
    open_pagina(page, pagina)
    page.wait_for_selector("#sec-content .sec-info", timeout=15000)
    touch = VENSTERS[venster].get("has_touch", False)
    knoppen = page.locator("#sec-content .sec-info")
    n = knoppen.count()
    check(f"[{voor}] de i-knoppen staan er (echte knoppen)", n >= 2 and page.evaluate("() => document.querySelector('#sec-content .sec-info').tagName") == "BUTTON", str(n))
    # eerste, een middelste en de laatste: de laatste zit in de tabel diep in de pagina
    for idx in sorted({0, n // 2, n - 1}):
        open_tip(page, knoppen.nth(idx), touch)
        t = _tip(page)
        check(f"[{voor}] knop {idx}: de tooltip opent", t is not None and len(t["text"]) > 5)
        if not t:
            continue
        r = t["r"]
        check(f"[{voor}] knop {idx}: hangt aan <body>, position:fixed, bovenop (z-index)", t["parent"] == "BODY" and t["pos"] == "fixed" and int(t["z"]) >= 1000, f"{t['parent']} {t['pos']} {t['z']}")
        check(f"[{voor}] knop {idx}: niet afgekapt (helemaal binnen het scherm)", r["left"] >= -0.5 and r["top"] >= -0.5 and r["right"] <= t["vw"] + 0.5 and r["bottom"] <= t["vh"] + 0.5, str(r))
        sc = page.evaluate("""() => { const b = document.querySelector('#sec-tipbox'); b.style.pointerEvents = 'auto';
            const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); b.style.pointerEvents = ''; return (e === b || b.contains(e)) ? true : (e ? e.tagName + '.' + e.className + ' hidden=' + b.hidden + ' r=' + JSON.stringify(r) : 'null hidden=' + b.hidden); }""")
        check(f"[{voor}] knop {idx}: ligt boven alles (niets ervoor)", sc is True, str(sc))
        c = contrast(_rgb(t["fg"]), _rgb(t["bg"]))
        check(f"[{voor}] knop {idx}: contrast {c:.1f}:1 is minstens 4,5:1", c >= 4.5, f"{t['fg']} op {t['bg']}")
        check(f"[{voor}] knop {idx}: lettergrootte 13px en het lettertype van de site", t["fs"] == "13px" and ("Manrope" in t["ff"] or "system-ui" in t["ff"] or "Segoe" in t["ff"]), f"{t['fs']} {t['ff']}")
        # de knop zelf: icoon op zijn vlak haalt 4,5:1
        kn = page.evaluate("""(i) => { const b = document.querySelectorAll('#sec-content .sec-info')[i]; const cs = getComputedStyle(b);
            let bg = cs.backgroundColor, el = b.parentElement; const stack = [bg];
            while (el) { stack.push(getComputedStyle(el).backgroundColor); el = el.parentElement; } return { fg: cs.color, stack, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }; }""", idx)
        basis = [1.0, 1.0, 1.0, 1.0] if thema == "licht" else [0.07, 0.09, 0.13, 1.0]
        vlak = basis
        for s in reversed(kn["stack"]):
            col = _rgb(s)
            if col[3] > 0:
                vlak = _over(col, vlak)
        cc = contrast(_rgb(kn["fg"]), vlak)
        check(f"[{voor}] knop {idx}: het i-icoon haalt {cc:.1f}:1 (minstens 4,5:1)", cc >= 4.5, f"{kn['fg']} op {vlak}")
        check(f"[{voor}] knop {idx}: minstens 22x22 px", kn["w"] >= 22 and kn["h"] >= 22, f"{kn['w']}x{kn['h']}")
        if idx == 0:
            shot(page, f"tooltip-{pagina}-{venster}-{thema}-{motor}-{SHOT_TAG}")
        # dicht: Escape (toetsenbord) of een tik elders
        if idx == 0:
            page.keyboard.press("Escape")
            page.wait_for_timeout(80)
            check(f"[{voor}] Escape sluit de tooltip", _tip(page) is None)
            open_tip(page, knoppen.nth(idx), touch)
        if touch:
            page.touchscreen.tap(2, 2)
        else:
            page.mouse.click(2, 2)
        page.wait_for_timeout(120)
        check(f"[{voor}] knop {idx}: een tik/klik elders sluit hem", _tip(page) is None)
    # toetsenbord
    knoppen.nth(0).focus()
    page.wait_for_timeout(120)
    check(f"[{voor}] focus met het toetsenbord toont de tooltip", _tip(page) is not None)
    page.keyboard.press("Escape")
    check(f"[{voor}] ... en Escape sluit hem", _tip(page) is None)
    if touch:                                    # tik opent, tweede tik op dezelfde knop sluit
        knoppen.nth(0).tap(); page.wait_for_timeout(100)
        a1 = _tip(page) is not None
        knoppen.nth(0).tap(); page.wait_for_timeout(100)
        check(f"[{voor}] tik opent, tweede tik sluit", a1 and _tip(page) is None)
    check(f"[{voor}] geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


# ---- 3. de supportserver-link en de vertrouwenszin -------------------------------------------------------------
def test_support(browser, motor, venster, thema):
    voor = f"{motor}/{venster}/{thema}"
    page = nieuwe_pagina(browser, venster, thema)
    H.reset(rules=[{"name": "Keep me", "event_type": "message_create", "conditions": [{"type": "contains_link"}], "actions": [{"action": "delete_message"}]}])
    H.harnas("/__h/blok", {"keys": True})
    H.open_builder(page, "rulebuilder2", weergave=None)
    page.wait_for_selector("#rb2-blk-export", timeout=10000)
    a = page.locator("#rb2-blk-bar a[data-x], #rb2-blk-bar .rb2-blk-support a")
    check(f"[{voor}] bij Export/Import staat de supportserver-link", a.count() == 1 and a.first.get_attribute("href") == "https://discord.gg/sjESUgXguQ"
          and a.first.get_attribute("target") == "_blank" and a.first.get_attribute("rel") == "noopener noreferrer"
          and page.locator("#rb2-blk-bar .rb2-blk-support").inner_text().strip() == "Stuck? Share and find rule blocks in our support server.", a.count())
    page.wait_for_function("() => document.querySelector('#rb2-blk-import') && document.querySelector('#rb2-blk-import').getAttribute('aria-disabled') === 'false'", timeout=10000)
    page.click("#rb2-blk-import")
    page.wait_for_selector("#rb2-blk-panel:not([hidden])", timeout=5000)
    t = page.inner_text("#rb2-blk-panel")
    check(f"[{voor}] de importuitleg heeft de vertrouwenszin", "Only import blocks from people you trust. A block is always added as Log only, and you review it before it runs." in t, t[:300])
    check(f"[{voor}] ook in het importpaneel staat de link", page.locator("#rb2-blk-panel .rb2-blk-support a").count() == 1)
    shot(page, f"bouwer-importeren-{venster}-{thema}-{motor}-{SHOT_TAG}")
    page.context.close()


def start_blok_servers():
    """Zoals H.start_servers, maar met de backend van B6 (soc_blok_server.py): die kent ook Export/Import block."""
    import subprocess, time
    if not H._leeft(H.BASIS + "/security.html"):
        H._kinderen.append(subprocess.Popen([sys.executable, "-m", "http.server", str(H.SITE_POORT), "--bind", "127.0.0.1", "--directory", H.SITE],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    if not H._leeft(H.HARNAS + "/__h/rules"):
        H._kinderen.append(subprocess.Popen([sys.executable, os.path.join(H.HIER, "soc_blok_server.py"), str(H.BACKEND_POORT)],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(80):
        if H._leeft(H.BASIS + "/security.html") and H._leeft(H.HARNAS + "/__h/rules"):
            return
        time.sleep(0.5)
    raise RuntimeError("de site of de lokale backend start niet")


def main():
    start_blok_servers()
    try:
        with sync_playwright() as pw:
            motoren = [("webkit", pw.webkit)] + ([("chromium", pw.chromium)] if os.environ.get("ALLEEN_WEBKIT") != "1" else [])
            for motor, typ in motoren:
                browser = typ.launch()
                taken = []
                for venster in ("ipad", "iphone", "bureau"):
                    for thema in ("licht", "donker"):
                        taken.append((test_bouwer, (browser, motor, venster, thema)))
                        for pagina in ("modules", "punishments"):
                            taken.append((test_tooltips, (browser, motor, venster, thema, pagina)))
                        if thema == "licht" and venster != "iphone":
                            taken.append((test_support, (browser, motor, venster, thema)))
                taken.append((test_forced_colors, (browser, motor)))
                for f, args in taken:
                    print(f"\n== {f.__name__} {args[1:]}")
                    try:
                        f(*args)
                    except Exception as e:  # noqa: BLE001
                        FOUTEN.append(f"{f.__name__} {args[1:]}: {type(e).__name__}: {str(e)[:300]}")
                        print(f"  FOUT {f.__name__}: {type(e).__name__}: {str(e)[:400]}")
                browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
