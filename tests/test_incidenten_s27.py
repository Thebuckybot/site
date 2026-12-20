"""Sessie 27: Security > Incidents, de lijst en het detailpaneel, in WebKit en Chromium.

Draait in een iPad-venster (820x1180, aanraking) en een bureaublad-venster (1280x900), in licht en donker thema:
  * de lijst: kolom Rule met naam, een Test-badge bij een testincident, een leesbare Reason (geen "-" bij een regel),
    de executor als id met naam als de server die kent, en een moduleincident zonder regel;
  * een klik op een rij en Enter (en spatie) op een rij openen het detailpaneel; Escape sluit; de focus gaat terug naar de rij;
    de Close-knop en een klik naast het paneel sluiten ook; Tab blijft binnen het paneel;
  * het paneel is een dialoog (role, aria-modal, naam), de focus staat erin, en toont regel (link naar de bouwer), modus,
    kanaal, bericht, Discord-link, executor, conditie-uitkomsten en acties (en "would have done" bij een test);
  * een verwijderde regel krijgt een nette melding in plaats van een link; een 404 geeft "no longer available";
  * de filters op regel en op Test/Echt gaan als queryparameters naar de server;
  * het paneel past in beeld en de tekst haalt 4,5:1 contrast.
Een echte iPad-Safari is hier niet te starten: WebKit (Playwright) is dezelfde motor, niet hetzelfde apparaat.
"""
from __future__ import annotations

import json
import os
import re
import sys
from urllib.parse import parse_qs, urlparse

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import GID  # noqa: E402

FOUTEN: list[str] = []
AANTAL = [0]
SHOTS = os.environ.get("SHOTS_DIR", "")

VENSTERS = {
    "ipad": dict(viewport={"width": 820, "height": 1180}, has_touch=True, is_mobile=True, device_scale_factor=2),
    "iphone": dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=3),
    "bureau": dict(viewport={"width": 1280, "height": 900}),
}

ACTOR = "384726195038274619"
KANAAL = "1142857396420185093"
BERICHT = "1312604850172936214"
LANGE_NAAM = "Verdachte-uitnodigingslinks-in-nieuwe-leden-kanalen-en-gewone-chat-" + "x" * 40
RULES = [{"id": 7, "name": "Linkregel"}, {"id": 8, "name": "Mentions"}]


def inc(i, **kw):
    d = {"id": i, "number": i + 10, "event_type": "message_create", "module_key": None, "mode": None, "severity": 3, "actor_id": ACTOR, "actor_name": None,
         "channel_id": KANAAL, "attribution_confidence": None, "details": {}, "created_at": "2026-12-04T10:00:00", "rule_id": None,
         "rule": None, "dry_run": False, "reason": ""}
    d.update(kw)
    return d


ITEMS = [
    inc(4, rule_id="7", rule={"id": 7, "name": "Linkregel", "exists": True}, dry_run=True, actor_name="Spammer#0001",
        reason='Rule "Linkregel" matched on message create (Test). Nothing was done; it would have: delete message, timeout user.'),
    inc(3, rule_id="7", rule={"id": 7, "name": "Linkregel", "exists": True},
        reason='Rule "Linkregel" matched on message create. Did: delete message.'),
    inc(2, rule_id="9", rule={"id": 9, "name": "Oude regel", "exists": False}, reason='Rule "Oude regel" matched on message create.'),
    inc(1, module_key="anti_spam", event_type="spam", details={"reason": "Spam threshold reached"}, reason="Spam threshold reached"),
]
DETAIL = {
    4: {"id": 4, "created_at": "2026-12-04T10:00:00", "event_type": "message_create", "module_key": None, "severity": 3, "mode": "test",
        "dry_run": True, "rule": {"id": 7, "exists": True, "name": "Linkregel", "name_when_it_fired": "Linkregel"},
        "reason": ITEMS[0]["reason"], "actor": {"id": ACTOR, "name": "Spammer#0001"}, "channel_id": KANAAL, "message_id": BERICHT,
        "discord_link": f"https://discord.com/channels/{GID}/{KANAAL}/{BERICHT}",
        "conditions": [{"type": "contains_link", "label": "contains link", "result": "true"},
                       {"type": "content_contains", "label": "content contains", "result": "not_checked"},
                       {"type": "user_is_bot", "label": "user is bot", "result": "false"}],
        "actions": [{"action": "delete_message", "label": "Delete message", "outcome": None},
                    {"action": "timeout_user", "label": "Timeout user", "outcome": None}], "actions_kind": "would_do"},
    3: {"id": 3, "created_at": "2026-12-04T09:00:00", "event_type": "message_create", "module_key": None, "severity": 3, "mode": "live",
        "dry_run": False, "rule": {"id": 7, "exists": True, "name": "Linkregel", "name_when_it_fired": "Linkregel"},
        "reason": ITEMS[1]["reason"], "actor": {"id": ACTOR, "name": None}, "channel_id": KANAAL, "message_id": None,
        "discord_link": f"https://discord.com/channels/{GID}/{KANAAL}",
        "conditions": [{"type": "contains_link", "label": "contains link", "result": "true"}],
        "actions": [{"action": "delete_message", "label": "Delete message", "outcome": "done"}], "actions_kind": "done"},
    2: {"id": 2, "created_at": "2026-12-04T08:00:00", "event_type": "message_create", "module_key": None, "severity": 3, "mode": "live",
        "dry_run": False, "rule": {"id": 9, "exists": False, "name": LANGE_NAAM, "name_when_it_fired": LANGE_NAAM},
        "reason": ITEMS[2]["reason"], "actor": {"id": ACTOR, "name": None}, "channel_id": None, "message_id": None, "discord_link": None,
        "conditions": [], "actions": [], "actions_kind": "unknown"},
}

FOUT = 0


def check(naam, voorwaarde, detail=""):
    AANTAL[0] += 1
    if voorwaarde:
        print(f"  OK   {naam}")
    else:
        FOUTEN.append(naam)
        print(f"  FOUT {naam} {detail}")


# ---- contrast (WCAG) -------------------------------------------------------------------------------------
def _lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def _rgb(s):
    v = [float(x) for x in re.findall(r"[\d.]+", s)[:4]]
    return (v + [1.0])[:4] if len(v) == 3 else v


def _over(fg, bg):
    a = fg[3]
    return [fg[i] * a + bg[i] * (1 - a) for i in range(3)] + [1.0]


def contrast(fg, bg):
    fg = _over(fg, bg)
    a = 0.2126 * _lin(fg[0]) + 0.7152 * _lin(fg[1]) + 0.0722 * _lin(fg[2])
    b = 0.2126 * _lin(bg[0]) + 0.7152 * _lin(bg[1]) + 0.0722 * _lin(bg[2])
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


# ---- routes ------------------------------------------------------------------------------------------------
def zet_routes(page, gezien, *, rules=RULES, detail_status=None):
    def cors(route):
        return H._cors(route.request.headers.get("origin"))

    def json_ok(route, data):
        route.fulfill(status=200, content_type="application/json", headers=cors(route), body=json.dumps({"ok": True, "data": data}))

    def optie(route):
        route.fulfill(status=204, headers=cors(route))

    # Playwright: de LAATST geregistreerde route wint, dus eerst de vangnetten, dan de specifieke.
    page.route("**/api/**", lambda r: optie(r) if r.request.method == "OPTIONS" else json_ok(r, {}))
    page.route("**/api/site/features", lambda r: r.fulfill(status=200, content_type="application/json", headers=cors(r),
                                                            body=json.dumps({"features": {"soc": True, "security_center": True, "rule_builder": True}})))
    page.route(f"**/api/security/{GID}/me", lambda r: optie(r) if r.request.method == "OPTIONS" else json_ok(r, {"can_edit": False, "can_view": True, "role": "read_only"}))

    def rules_route(r):
        if r.request.method == "OPTIONS":
            return optie(r)
        r.fulfill(status=200, content_type="application/json", headers=cors(r), body=json.dumps(rules))
    page.route(f"**/api/security/soc/{GID}/rules", rules_route)

    def lijst(r):
        if r.request.method == "OPTIONS":
            return optie(r)
        q = {k: v[0] for k, v in parse_qs(urlparse(r.request.url).query).items()}
        gezien.append(("lijst", q))
        rijen = ITEMS
        if q.get("rule"):
            rijen = [x for x in rijen if x["rule_id"] == q["rule"]]
        if q.get("kind") == "test":
            rijen = [x for x in rijen if x["dry_run"]]
        if q.get("kind") == "real":
            rijen = [x for x in rijen if not x["dry_run"]]
        json_ok(r, {"items": rijen, "page": 0, "per_page": 15, "total": len(rijen)})
    page.route(re.compile(rf".*/api/security/{GID}/incidents(\?.*)?$"), lijst)

    def detail(r):
        if r.request.method == "OPTIONS":
            return optie(r)
        iid = int(r.request.url.split("/incidents/")[1].split("?")[0])
        gezien.append(("detail", iid))
        if detail_status or iid not in DETAIL:
            r.fulfill(status=detail_status or 404, content_type="application/json", headers=cors(r),
                      body=json.dumps({"ok": False, "error": {"code": "not_found", "message": "Incident not found."}}))
        else:
            json_ok(r, DETAIL[iid])
    page.route(re.compile(rf".*/api/security/{GID}/incidents/\d+(\?.*)?$"), detail)


VOOR = os.environ.get("VOOR_DIR", "")      # map met de oude css en incidents.js: levert de "voor"-screenshots


def nieuwe_pagina(browser, venster, thema):
    ctx = browser.new_context(reduced_motion="reduce", **VENSTERS[venster])
    if VOOR:
        def oud(route):
            pad = "css/security.css" if route.request.url.split("?")[0].endswith("/css/security.css") else "js/security/pages/incidents.js"
            route.fulfill(status=200, content_type="text/css" if pad.endswith(".css") else "text/javascript",
                          body=open(os.path.join(VOOR, pad), encoding="utf-8").read())
        ctx.route(re.compile(r".*/(css/security\.css|js/security/pages/incidents\.js)(\?.*)?$"), oud)
    ctx.add_init_script(f"try {{ localStorage.setItem('bucky_thema', '{thema}'); }} catch (e) {{}}")
    page = ctx.new_page()
    MOBIEL[id(page)] = bool(VENSTERS[venster].get("is_mobile"))
    page.fouten = []
    page.on("pageerror", lambda e: page.fouten.append(str(e)))
    return page


def open_lijst(page, gezien, **kw):
    zet_routes(page, gezien, **kw)
    page.goto(f"{H.BASIS}/security.html?guild_id={GID}#incidents", wait_until="domcontentloaded")
    page.wait_for_selector("tr.inc-row", timeout=20000)


def shot(page, naam):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f"{naam}.png"))


def actief_in_paneel(page):
    return page.evaluate("() => !!document.activeElement && !!document.activeElement.closest('.sec-drawer')")


MOBIEL: dict = {}


def vp_x(page):
    return 10 if page.viewport_size["width"] > 700 else 195


def layout_checks(page, voor, venster):
    """Wat de schermafbeelding van de eigenaar liet zien: niets schijnt erdoorheen, de kopbalk overlapt niet, de rijen zijn netjes, de pagina staat stil."""
    r = page.evaluate("""() => {
      const q = (s) => document.querySelector(s), box = (e) => e.getBoundingClientRect();
      const host = q('#sec-modal-host'), dlg = q('.sec-drawer'), body = q('.inc-d-body');
      const t = box(q('#inc-d-title')), c = box(q('.inc-d-head .sec-btn')), d = box(dlg);
      const cover = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && !!e.closest('#sec-modal-host'); };
      const pts = [[2, 2], [innerWidth / 2, 60], [innerWidth / 2, 300], [innerWidth - 4, innerHeight - 4]];
      const labels = [...document.querySelectorAll('.inc-dl dt')].map((e) => Math.round(box(e).width));
      const rows = [...document.querySelectorAll('.inc-list li')].map((li) => {
        const l = box(li); return [...li.children].every((k) => { const b = box(k); return b.left >= l.left - 1 && b.right <= l.right + 1 && b.top >= l.top - 1 && b.bottom <= l.bottom + 1; });
      });
      const h3 = [...document.querySelectorAll('.inc-d-h')].map((h) => { const b = box(h); const p = h.previousElementSibling, n = h.nextElementSibling;
        return [p ? Math.round(b.top - box(p).bottom) : 99, n ? Math.round(box(n).top - b.bottom) : 99]; });
      const dds = [...document.querySelectorAll('.inc-dl dd')].every((e) => e.scrollWidth <= e.clientWidth + 1);
      return { hostBg: getComputedStyle(host).backgroundColor, cover: pts.map((p) => cover(...p)), overlap: !(t.right <= c.left + 1 || c.right <= t.left + 1 || t.bottom <= c.top || c.bottom <= t.top),
        titleInside: t.left >= d.left && c.right <= d.right + 1, labels, rows, h3, dds, bodyOverflow: body.scrollWidth <= body.clientWidth + 1,
        locked: getComputedStyle(document.documentElement).overflow, z: getComputedStyle(host).zIndex, headTop: box(q('.inc-d-head')).top };
    }""")
    check(f"[{voor}] een dimlaag ligt over de pagina", _rgb(r["hostBg"])[3] >= 0.4, r["hostBg"])
    check(f"[{voor}] het paneel ligt boven alles (filters, koppen, zijbalk niet bereikbaar)", all(r["cover"]), str(r["cover"]))
    check(f"[{voor}] titel en Close overlappen niet en staan in het paneel", not r["overlap"] and r["titleInside"], str(r))
    check(f"[{voor}] de kopbalk staat bovenaan", r["headTop"] <= 1, str(r["headTop"]))
    if venster != "iphone":
        check(f"[{voor}] elk label heeft dezelfde vaste breedte", len(set(r["labels"])) == 1 and r["labels"][0] in range(100, 110), str(r["labels"]))
    check(f"[{voor}] lange waarden breken af (niets loopt buiten zijn rij)", r["dds"] and r["bodyOverflow"], str(r))
    check(f"[{voor}] elke conditie- en actierij houdt zijn badge binnen de rij", all(r["rows"]) and len(r["rows"]) >= 5, str(r["rows"]))
    check(f"[{voor}] ruimte rond de kopjes: >= 24 px erboven, >= 8 px eronder", all(a >= 24 and b >= 8 for a, b in r["h3"]), str(r["h3"]))
    y0 = page.evaluate("() => scrollY")
    if not page.context.browser.contexts[0] is None and page.viewport_size["width"] > 700 and not MOBIEL.get(id(page)):
        page.mouse.move(vp_x(page), 200)
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(250)
    check(f"[{voor}] de pagina erachter is vergrendeld (overflow hidden, een wielbeweging scrolt niets)",
          r["locked"] == "hidden" and page.evaluate("() => scrollY") == y0, f"{r['locked']} {y0} {page.evaluate('() => scrollY')}")


# ---- de test -----------------------------------------------------------------------------------------------
def test_lijst_en_paneel(browser, motor, venster, thema):
    voor = f"{motor}/{venster}/{thema}"
    page = nieuwe_pagina(browser, venster, thema)
    gezien: list = []
    open_lijst(page, gezien)

    # --- de lijst
    kop = page.eval_on_selector_all("table.sec-table thead th", "els => els.map(e => e.textContent)")
    check(f"[{voor}] kolommen: Rule, Event / module, Reason, Executor", all(k in kop for k in ("Rule", "Event / module", "Reason", "Executor / Entities")), str(kop))
    rij4 = page.locator("tr[data-incident-id='4']")
    check(f"[{voor}] een testincident draagt de regelnaam en een Test-badge",
          "Linkregel" in rij4.inner_text() and rij4.locator(".sec-badge", has_text="Test").count() == 1, rij4.inner_text())
    check(f"[{voor}] een echt incident heeft geen Test-badge", page.locator("tr[data-incident-id='3'] .sec-badge", has_text="Test").count() == 0)
    check(f"[{voor}] Reason is een zin, niet '-'", "would have: delete message" in rij4.inner_text() and "Did: delete message" in page.locator("tr[data-incident-id='3']").inner_text())
    check(f"[{voor}] de executor staat als id met naam", ACTOR in rij4.inner_text() and "Spammer#0001" in rij4.inner_text())
    check(f"[{voor}] een verwijderde regel staat als 'deleted' in de lijst", "deleted" in page.locator("tr[data-incident-id='2']").inner_text())
    check(f"[{voor}] een moduleincident zegt 'No rule' en houdt zijn reden", "No rule" in page.locator("tr[data-incident-id='1']").inner_text()
          and "Spam threshold reached" in page.locator("tr[data-incident-id='1']").inner_text())
    check(f"[{voor}] elke rij is focusbaar", page.locator("tr.inc-row[tabindex='0']").count() == 4)
    shot(page, f"incidenten-lijst-{venster}-{thema}-{motor}")

    # --- klik opent, Escape sluit, de focus gaat terug
    page.locator("tr[data-incident-id='4'] td").nth(2).click()
    page.wait_for_selector(".sec-drawer .inc-dl", timeout=8000)
    dlg = page.locator(".sec-drawer")
    check(f"[{voor}] een klik op de rij opent een dialoog met een naam",
          dlg.get_attribute("role") == "dialog" and dlg.get_attribute("aria-modal") == "true" and page.locator("#inc-d-title").inner_text() == "Incident #14")
    check(f"[{voor}] de focus staat in het paneel", actief_in_paneel(page))
    tekst = dlg.inner_text()
    for stuk in ("Linkregel", "Test (Log only)", "message_create", KANAAL, BERICHT, ACTOR, "Spammer#0001", "contains link", "Matched",
                 "Not checked", "Did not match", "What the rule would have done", "Delete message", "Timeout user", "this was a test"):
        check(f"[{voor}] paneel toont '{stuk}'", stuk.lower() in tekst.lower(), tekst[:300])
    rule_a = dlg.locator("a.inc-link", has_text="Linkregel")
    check(f"[{voor}] de regel linkt naar de bouwer", rule_a.get_attribute("href") == "#rulebuilder2/7", str(rule_a.get_attribute("href")))
    disc = dlg.locator("a", has_text="Open the message in Discord")
    check(f"[{voor}] de Discord-link opent buiten de site en veilig",
          disc.get_attribute("href") == f"https://discord.com/channels/{GID}/{KANAAL}/{BERICHT}" and disc.get_attribute("target") == "_blank"
          and "noopener" in (disc.get_attribute("rel") or ""))
    box = dlg.bounding_box()
    vp = VENSTERS[venster]["viewport"]
    check(f"[{voor}] het paneel past in beeld", box and box["x"] >= -1 and box["x"] + box["width"] <= vp["width"] + 1 and box["height"] <= vp["height"] + 1, str(box))
    # contrast van de tekst in het paneel
    m = page.evaluate("""() => {
      const p = document.querySelector('.sec-drawer'); const out = [];
      const bg = getComputedStyle(p).backgroundColor;
      for (const s of ['.inc-d-title', '.inc-d-reason', '.inc-dl dd', '.inc-dl dt', '.inc-cond-name', '.inc-note']) {
        const e = p.querySelector(s); if (e) out.push([s, getComputedStyle(e).color]);
      }
      return { bg, out };
    }""")
    bg = _rgb(m["bg"])
    check(f"[{voor}] het paneel is dicht (de tabel schijnt er niet doorheen)", bg[3] >= 0.99, m["bg"])
    if bg[3] >= 0.99:
        for s, c in m["out"]:
            check(f"[{voor}] contrast {s} >= 4,5:1", contrast(_rgb(c), bg) >= 4.5, f"{c} op {m['bg']}: {contrast(_rgb(c), bg):.2f}")
    shot(page, f"incidenten-paneel-{venster}-{thema}-{motor}")
    if not VOOR:
        layout_checks(page, voor, venster)

    # Tab blijft in het paneel
    for _ in range(12):
        page.keyboard.press("Tab")
    check(f"[{voor}] Tab blijft binnen het paneel", actief_in_paneel(page))
    page.keyboard.press("Escape")
    page.wait_for_selector(".sec-drawer", state="detached", timeout=5000)
    check(f"[{voor}] Escape sluit het paneel", page.locator(".sec-drawer").count() == 0)
    check(f"[{voor}] de focus gaat terug naar de rij", page.evaluate("() => document.activeElement && document.activeElement.getAttribute('data-incident-id')") == "4")

    # --- toetsenbord: Enter en spatie op de rij
    page.locator("tr[data-incident-id='3']").focus()
    page.keyboard.press("Enter")
    page.wait_for_selector(".sec-drawer .inc-dl", timeout=8000)
    check(f"[{voor}] Enter op een rij opent het detail (live: 'What the rule did')", "What the rule did" in page.locator(".sec-drawer").inner_text()
          and "done" in page.locator(".sec-drawer").inner_text())
    check(f"[{voor}] een echt incident zegt Live", "Live" in page.locator(".sec-drawer .inc-d-badges").inner_text())
    page.locator(".sec-drawer button", has_text="Close").click()
    page.wait_for_selector(".sec-drawer", state="detached", timeout=5000)
    page.locator("tr[data-incident-id='3']").focus()
    page.keyboard.press("Space")
    page.wait_for_selector(".sec-drawer .inc-dl", timeout=8000)
    check(f"[{voor}] spatie op een rij opent het detail ook; Close sluit", True)
    page.keyboard.press("Escape")
    page.wait_for_selector(".sec-drawer", state="detached", timeout=5000)

    # --- klik naast het paneel sluit
    page.locator("tr[data-incident-id='3'] .inc-rule").click()
    page.wait_for_selector(".sec-drawer .inc-dl", timeout=8000)
    if venster == "iphone":
        page.keyboard.press("Escape")        # op een telefoon is het paneel de hele breedte: er is geen "naast"
    else:
        page.mouse.click(5, 300)
    page.wait_for_selector(".sec-drawer", state="detached", timeout=5000)
    check(f"[{voor}] een klik naast het paneel sluit het (iPhone: Escape)", True)

    # --- verwijderde regel
    page.locator("tr[data-incident-id='2']").focus()
    page.keyboard.press("Enter")
    page.wait_for_selector(".sec-drawer .inc-dl", timeout=8000)
    t2 = page.locator(".sec-drawer").inner_text()
    check(f"[{voor}] een verwijderde regel: melding, geen link, naam van toen", "has been deleted" in t2 and LANGE_NAAM in t2
          and page.locator(".sec-drawer a.inc-link[href^='#rulebuilder2']").count() == 0, t2[:300])
    check(f"[{voor}] zonder bericht of kanaal geen Discord-link", page.locator(".sec-drawer a[href^='https://discord.com']").count() == 0)
    check(f"[{voor}] een oud incident zegt eerlijk dat er geen conditie-gegevens zijn", "recorded before" in t2)
    page.keyboard.press("Escape")
    page.wait_for_selector(".sec-drawer", state="detached", timeout=5000)

    # --- 404 en een serverfout
    page.locator("tr[data-incident-id='1']").focus()
    page.keyboard.press("Enter")
    page.wait_for_selector(".sec-drawer [role='alert']", timeout=8000)
    check(f"[{voor}] een 404 zegt 'no longer available'", "no longer available" in page.locator(".sec-drawer").inner_text())
    page.keyboard.press("Escape")
    page.wait_for_selector(".sec-drawer", state="detached", timeout=5000)

    # --- filters gaan naar de server
    page.select_option("select[aria-label='Filter by rule']", "7")
    page.wait_for_function("() => document.querySelectorAll('tr.inc-row').length === 2", timeout=8000)
    page.select_option("select[aria-label='Filter by test or real']", "test")
    page.wait_for_function("() => document.querySelectorAll('tr.inc-row').length === 1", timeout=8000)
    check(f"[{voor}] het regelfilter en Test only gaan als parameters naar de server",
          any(g[0] == "lijst" and g[1].get("rule") == "7" and g[1].get("kind") == "test" for g in gezien), str(gezien[-3:]))
    check(f"[{voor}] na Test only blijft alleen het testincident over", page.locator("tr.inc-row").get_attribute("data-incident-id") == "4")
    page.select_option("select[aria-label='Filter by test or real']", "real")
    page.wait_for_function("() => document.querySelectorAll('tr.inc-row').length === 1 && document.querySelector('tr.inc-row').dataset.incidentId === '3'", timeout=8000)
    check(f"[{voor}] Real only toont het echte incident van die regel", True)
    check(f"[{voor}] geen scriptfouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_regelfilter_zonder_regels(browser, motor):
    """Kan de regellijst niet gelezen worden (of is hij leeg), dan verdwijnt het filter; de lijst blijft werken."""
    voor = f"{motor}/bureau/donker"
    page = nieuwe_pagina(browser, "bureau", "donker")
    open_lijst(page, [], rules=[])
    check(f"[{voor}] zonder regels is het regelfilter verborgen", page.locator("select[aria-label='Filter by rule']").is_hidden())
    check(f"[{voor}] de lijst werkt gewoon", page.locator("tr.inc-row").count() == 4)
    page.context.close()


def start_site():
    """Alleen de statische site; de SOC-harnasbackend is hier niet nodig (alle antwoorden zijn eigen route-stubs)."""
    import subprocess, time
    if not H._leeft(H.BASIS + "/security.html"):
        H._kinderen.append(subprocess.Popen([sys.executable, "-m", "http.server", str(H.SITE_POORT), "--bind", "127.0.0.1", "--directory", H.SITE],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(60):
        if H._leeft(H.BASIS + "/security.html"):
            return
        time.sleep(0.5)
    raise RuntimeError("de site start niet")


def main():
    start_site()
    try:
        with sync_playwright() as pw:
            motoren = [("webkit", pw.webkit)] + ([("chromium", pw.chromium)] if os.environ.get("ALLEEN_WEBKIT") != "1" else [])
            for motor, typ in motoren:
                browser = typ.launch()
                taken = [(test_lijst_en_paneel, (browser, motor, v, t)) for v in ("ipad", "iphone", "bureau") for t in ("licht", "donker")]
                taken.append((test_regelfilter_zonder_regels, (browser, motor)))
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
