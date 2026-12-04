"""Sessie 28: de Expression-weergave staat standaard netjes over meerdere regels (Chromium en WebKit, licht en donker).

Een regel met 9 voorwaarden gaat open in Expression: meer dan 1 regelnummer, geen horizontale scrollbalk, de kleurlaag valt
over de tekst (positie van een bekend token in textarea en laag binnen 2 px), Enter midden in de tekst = nieuwe regel en de
cursor blijft staan, tijdens het typen wordt niet opnieuw opgemaakt, Format twee keer verandert de tekst niet, wisselen
heen en weer verandert de boom niet, en een geldige paste wordt opgemaakt (een ongeldige blijft zoals geplakt).

DRAAIEN:   python tests/test_soc_expressie_opmaak.py       (SHOTS_DIR=pad bewaart screenshots)
"""
from __future__ import annotations

import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import g  # noqa: E402

FOUTEN: list[str] = []
AANTAL = [0]
SHOTS = os.environ.get("SHOTS_DIR", "")


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


WOORDEN = ["free nitro", "gift card", "airdrop", "claim now", "steam gift", "crypto giveaway", "discord.gg/invite", "free robux", "click here"]
NEGEN = {
    "name": "Anti-scam (9 voorwaarden)", "event_type": "message_create", "run_state": "enforce", "severity": 3,
    "conditions": g("AND", {"type": "contains_link"},
                    g("OR", {"type": "account_age_less_than", "days": 7}, {"type": "mentions_greater_equal", "count": 5}),
                    g("OR", {"type": "content_contains", "keywords": WOORDEN},
                      {"type": "content_matches_regex", "pattern": "free\\s+nitro|airdrop|claim\\s+your\\s+gift", "ignore_case": True}),
                    {"type": "has_attachment"}, g("NOT", {"type": "user_is_bot"}),
                    {"type": "caps_percentage_greater", "percentage": 70}, {"type": "user_has_role", "role_id": "123456789012345678"}),
    "actions": [{"action": "delete_message"}],
}
KLEIN = {"name": "Klein", "event_type": "message_create", "run_state": "enforce", "severity": 1,
         "conditions": g("AND", {"type": "contains_link"}, g("NOT", {"type": "user_is_bot"})), "actions": [{"action": "delete_message"}]}


def open_regel(browser, motor, thema, regel, venster=None):
    ctx = browser.new_context(reduced_motion="reduce", **(venster or dict(viewport={"width": 1280, "height": 900})))
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    H.reset(rules=[regel])
    H.open_builder(page, "rulebuilder2/1", weergave="rows")
    H.kies_weergave(page, "text")
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=10000)
    return page


def meet(page):
    return page.evaluate("""() => {
      const a = document.querySelector('#rb2-expression'), L = document.querySelector('.rb2-layer-in');
      const fn = [...L.querySelectorAll('.rb2-t-fn')].find(s => s.textContent === 'account_age_less_than');
      // het token in de textarea: dezelfde tekst, gemeten met een spiegel van de textarea
      const idx = a.value.indexOf('account_age_less_than');
      const cs = getComputedStyle(a), m = document.createElement('div');
      Object.assign(m.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '0', width: a.clientWidth + 'px', boxSizing: 'border-box' });
      for (const k of ['font', 'letterSpacing', 'padding', 'tabSize', 'whiteSpace', 'overflowWrap', 'wordBreak', 'lineHeight']) m.style[k] = cs[k];
      m.appendChild(document.createTextNode(a.value.slice(0, idx)));
      const mark = document.createElement('span'); mark.textContent = 'account_age_less_than'; m.appendChild(mark);
      a.parentElement.appendChild(m);
      const mr = m.getBoundingClientRect(), kr = mark.getBoundingClientRect(), ar = a.getBoundingClientRect(), fr = fn.getBoundingClientRect();
      const dx = (kr.left - mr.left) - (fr.left - ar.left), dy = (kr.top - mr.top) - (fr.top - ar.top);
      m.remove();
      return { gut: document.querySelectorAll('.rb2-gl').length, sw: a.scrollWidth, cw: a.clientWidth, sh: a.scrollHeight, ch: a.clientHeight, h: a.offsetHeight,
        dx, dy, value: a.value, layered: document.querySelector('.rb2-ed').classList.contains('rb2-layered'),
        gh: [...document.querySelectorAll('.rb2-gl')].reduce((x, e) => x + e.getBoundingClientRect().height, 0), lh: L.getBoundingClientRect().height,
        ovx: cs.overflowX, ws: cs.whiteSpace, color: getComputedStyle(fn).color, bg: getComputedStyle(document.querySelector('.rb2-ed')).backgroundColor };
    }""")


def test_negen(browser, motor, thema):
    v = f"{motor}/{thema}"
    page = open_regel(browser, motor, thema, NEGEN)
    m = meet(page)
    regels = m["value"].split("\n")
    check(f"[{v}] de regel met 9 voorwaarden staat over meerdere regels", len(regels) >= 8, repr(m["value"][:200]))
    check(f"[{v}] meer dan 1 regelnummer zichtbaar", m["gut"] == len(regels) and m["gut"] > 1, f"{m['gut']} vs {len(regels)}")
    check(f"[{v}] geen horizontale scrollbalk (overflow-x verborgen, niets breder dan het veld)", m["ovx"] == "hidden" and m["sw"] <= m["cw"] + 1, f"{m['ovx']} {m['sw']} {m['cw']}")
    check(f"[{v}] de operator staat vooraan de regel", any(r.startswith("AND ") for r in regels) and any(r.lstrip().startswith("OR ") for r in regels))
    check(f"[{v}] de kleurlaag staat aan", m["layered"])
    check(f"[{v}] token in textarea en kleurlaag liggen binnen 2 px (dx={m['dx']:.2f}, dy={m['dy']:.2f})", abs(m["dx"]) <= 2 and abs(m["dy"]) <= 2)
    check(f"[{v}] de nummers van de regelnummers nemen evenveel hoogte als de tekst", abs(m["gh"] - m["lh"]) <= 2, f"{m['gh']} vs {m['lh']}")
    check(f"[{v}] het veld groeit mee, hooguit 60% van het scherm", m["h"] <= 900 * 0.6 + 2 and m["h"] >= 144, str(m["h"]))
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.locator(".rb2-edwrap").screenshot(path=os.path.join(SHOTS, f"negen-voorwaarden-{thema}-{motor}.png"))

    # Format twee keer: de tweede keer verandert niets (de eerste mag de volgorde van argumenten rechtzetten)
    page.click("#rb2-format")
    page.wait_for_timeout(500)
    eerste = page.input_value("#rb2-expression")
    page.click("#rb2-format")
    page.wait_for_timeout(500)
    check(f"[{v}] Format twee keer: de tweede keer verandert de tekst niet", page.input_value("#rb2-expression") == eerste, repr(page.input_value("#rb2-expression")) + " <> " + repr(eerste))
    check(f"[{v}] Format houdt de tekst over meerdere regels", eerste.count("\n") >= 8)

    # Enter midden in de tekst: nieuwe regel, cursor blijft staan; typen maakt niet opnieuw op
    pos = eerste.index("OR ") + 2
    page.evaluate("(p) => { const a = document.querySelector('#rb2-expression'); a.focus(); a.setSelectionRange(p, p); }", pos)
    page.keyboard.press("Enter")
    na = page.input_value("#rb2-expression")
    caret = page.evaluate("() => document.querySelector('#rb2-expression').selectionStart")
    check(f"[{v}] Enter midden in de tekst = een nieuwe regel, de cursor staat erachter", na == eerste[:pos] + "\n" + eerste[pos:] and caret == pos + 1, f"{caret} {pos}")
    page.keyboard.type("  ")
    page.wait_for_timeout(1200)
    check(f"[{v}] tijdens het typen wordt niet opnieuw opgemaakt (tekst en cursor blijven)", page.input_value("#rb2-expression") == eerste[:pos] + "\n  " + eerste[pos:] and
          page.evaluate("() => document.querySelector('#rb2-expression').selectionStart") == pos + 3)
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=8000)
    check(f"[{v}] de tekst met de extra regeleinde en spaties is nog geldig: 9 voorwaarden", "9 conditions" in page.inner_text("#rb2-text-status"), page.inner_text("#rb2-text-status"))

    # wisselen heen en weer: dezelfde boom
    a = H.harnas(f"/api/security/soc/{H.GID}/rules/parse", {"expression": page.input_value("#rb2-expression"), "event_type": "message_create"})["tree"]
    for naam in ("rows", "text", "steps", "text"):
        if page.get_attribute(f"#rb2-view-{naam}", "aria-disabled") == "true":
            continue
        H.kies_weergave(page, naam)
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=8000)
    b = H.harnas(f"/api/security/soc/{H.GID}/rules/parse", {"expression": page.input_value("#rb2-expression"), "event_type": "message_create"})["tree"]
    check(f"[{v}] wisselen tussen de weergaven verandert de boom niet", a == b)
    check(f"[{v}] 'Valid: 9 conditions, 3 levels deep'", "Valid: 9 conditions" in page.inner_text("#rb2-text-status"), page.inner_text("#rb2-text-status"))

    # paste: geldig = opgemaakt, ongeldig = zoals geplakt (de plak-gebeurtenis zelf: een input met inputType insertFromPaste)
    plak = """(t) => { const a = document.querySelector('#rb2-expression'); a.focus(); a.value = t;
      a.setSelectionRange(t.length, t.length); a.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true })); }"""
    page.evaluate(plak, "contains_link AND (account_age_less_than(days=7) OR mentions_greater_equal(count=5) OR has_attachment OR user_is_bot) AND NOT caps_percentage_greater(percentage=70)")
    page.wait_for_function("() => document.querySelector('#rb2-expression').value.includes(String.fromCharCode(10))", timeout=8000)
    page.wait_for_function("() => document.querySelector('#rb2-text-status .rb2-ok')", timeout=8000)
    check(f"[{v}] een geldige paste wordt opgemaakt en blijft geldig", page.input_value("#rb2-expression").count(chr(10)) >= 3 and "Valid: 6 conditions" in page.inner_text("#rb2-text-status"), page.input_value("#rb2-expression"))
    page.evaluate(plak, "contains_link   AND   (user_is_bot OR")
    page.wait_for_timeout(1500)
    check(f"[{v}] een ongeldige paste blijft zoals geplakt", page.input_value("#rb2-expression") == "contains_link   AND   (user_is_bot OR")
    check(f"[{v}] geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_klein(browser, motor, thema):
    v = f"{motor}/{thema}"
    page = open_regel(browser, motor, thema, KLEIN)
    m = meet_klein = page.evaluate("() => ({ v: document.querySelector('#rb2-expression').value, h: document.querySelector('#rb2-expression').offsetHeight })")
    check(f"[{v}] een kleine regel blijft op één regel, het veld blijft 6 regels hoog", m["v"] == "contains_link AND NOT user_is_bot" and 143 <= m["h"] <= 146, str(m))
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.locator(".rb2-edwrap").screenshot(path=os.path.join(SHOTS, f"kleine-regel-{thema}-{motor}.png"))
    page.context.close()


def test_smal(browser, motor, thema):
    """Een smal scherm: lange regels breken om (pre-wrap), regelnummers blijven per logische regel, laag blijft over de tekst."""
    v = f"{motor}/{thema}/smal"
    page = open_regel(browser, motor, thema, NEGEN, venster=dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2))
    m = meet(page)
    n = len(m["value"].split("\n"))
    check(f"[{v}] evenveel regelnummers als logische regels ({n}), geen horizontale scroll", m["gut"] == n and m["sw"] <= m["cw"] + 1, f"{m['gut']} {n} {m['sw']} {m['cw']}")
    check(f"[{v}] laag en textarea liggen binnen 2 px over elkaar", abs(m["dx"]) <= 2 and abs(m["dy"]) <= 2, f"{m['dx']} {m['dy']}")
    page.context.close()


if __name__ == "__main__":
    H.start_servers()
    try:
        with sync_playwright() as p:
            for motor in ("chromium", "webkit"):
                browser = getattr(p, motor).launch()
                for thema in ("donker", "licht"):
                    test_negen(browser, motor, thema)
                    test_klein(browser, motor, thema)
                    test_smal(browser, motor, thema)
                browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout")
    for f in FOUTEN:
        print("  FOUT:", f)
    sys.exit(1 if FOUTEN else 0)
