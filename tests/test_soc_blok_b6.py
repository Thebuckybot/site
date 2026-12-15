"""Browsertests van B6: Export block en Import block op de SOC-regelbouwer (js/security/pages/soc_blok_scherm.js).

Zelfde opzet als test_soc_bouwer_b5.py, met een LOKALE backend die de echte routes, de echte validator EN de echte export/import
(ondertekenen, controleren, voorbeeld, token, bevestigen) draait met een TESTSLEUTEL (tests/soc_blok_server.py). Nep: de regeltabel,
de rechten, de rollen van de server, de auditregel. NIET getest: tegen de gedeployde backend, de productiedatabase of een echte
Discord-server, en niet met de echte sleutel op de VPS.

POORTEN (sessie 22): site op 5220, lokale backend op 5221. Niemand anders wordt gestopt; alleen wat deze test zelf start.

DRAAIEN:   python tests/test_soc_blok_b6.py          (SOC_BACKEND_DIR: standaard de backend-worktree C:\\work\\bucky-b6\\backend)
           python tests/test_soc_blok_b6.py shots    (alleen de schermafbeeldingen in docs/status/soc-bouwer-shots/b6/)
Pure logica:   node tests/test_soc_blok.mjs
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# Eerst de omgeving, dan de hulpmodules: die lezen poorten en paden bij het importeren.
os.environ.setdefault("SITE_POORT", "5220")
os.environ.setdefault("SOC_HARNAS_POORT", "5221")
os.environ.setdefault("SOC_BACKEND_DIR", r"C:\work\bucky-b6\backend")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright  # noqa: E402

import contrast_meting as cm  # noqa: E402
import soc_bouwer_hulp as H  # noqa: E402
from soc_bouwer_hulp import LINK, ROL, g  # noqa: E402
from test_soc_bouwer import AANTAL, FOUTEN, check, nieuwe_pagina  # noqa: E402

SHOTS = os.environ.get("SOC_SHOTS_B6", r"C:\work\bucky-b6\docs\status\soc-bouwer-shots\b6")
ROL_KIES = "223456789012345678"
BASE = "/api/security/soc/777"
HIER = os.path.dirname(os.path.abspath(__file__))
ACTIES = [{"action": "delete_message"}, {"action": "notify_owner", "title": "Possible scam", "message": "A risky message."}]


def regel(naam, boom=None, **kw):
    return {"name": naam, "event_type": "message_create", "severity": 2, "run_state": "log_only",
            "conditions": boom or g("AND", LINK), "actions": kw.pop("actions", ACTIES), **kw}


MET_ROL = g("AND", LINK, {"type": "user_has_role", "role_id": ROL})
REGELS = [regel("Links from anyone"), regel("Role check", MET_ROL), regel("Third", g("AND", {"type": "content_contains", "keywords": ["free nitro"]}))]


def start():
    """Zoals H.start_servers, maar met de backend van B6."""
    if not H._leeft(H.BASIS + "/security.html"):
        H._kinderen.append(subprocess.Popen([sys.executable, "-m", "http.server", str(H.SITE_POORT), "--bind", "127.0.0.1", "--directory", H.SITE],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    if not H._leeft(H.HARNAS + "/__h/rules"):
        H._kinderen.append(subprocess.Popen([sys.executable, os.path.join(HIER, "soc_blok_server.py"), str(H.BACKEND_POORT)],
                                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(80):
        if H._leeft(H.BASIS + "/security.html") and H._leeft(H.HARNAS + "/__h/rules"):
            return
        time.sleep(0.5)
    raise RuntimeError("de site of de lokale backend start niet")


def blok_cfg(**cfg):
    return H.harnas("/__h/blok", cfg)


def export_blok(ids, regels=None):
    """Een echt gesigneerd blok van de harnas-server: eerst de regels erin zetten, dan exporteren."""
    H.reset(rules=regels or REGELS)
    blok_cfg(keys=True)
    return H.harnas(f"{BASE}/rules/export", {"rule_ids": ids})


def open_bouwer(page, **kw):
    H.open_builder(page, weergave=None, **kw)
    page.wait_for_selector("#rb2-blk-bar", state="attached", timeout=15000)
    page.wait_for_timeout(250)


def start_import(page):
    page.click("[data-soc-import]")
    page.wait_for_selector("#rb2-blk-panel:not([hidden]) #rb2-blk-text", timeout=5000)


def plak_en_controleer(page, tekst):
    page.fill("#rb2-blk-text", tekst)
    page.click("[data-soc-check]")


def actief(page):
    return page.evaluate("document.activeElement && (document.activeElement.id || document.activeElement.tagName)")


def tekst_van(page, sel):
    return page.locator(sel).inner_text()


# ---------------------------------------------------------------------------------------------------
def test_knoppen_en_uitleg(browser):
    print("de knoppen, hun uitleg en het toetsenbord")
    page = nieuwe_pagina(browser)
    H.reset(rules=REGELS)
    blok_cfg(keys=True)
    open_bouwer(page)
    check("Export block heeft data-soc-export", page.locator("[data-soc-export]").count() == 1 and tekst_van(page, "[data-soc-export]") == "Export block")
    check("Import block heeft data-soc-import", page.locator("[data-soc-import]").count() == 1 and tekst_van(page, "[data-soc-import]") == "Import block")
    check("zonder aangevinkte regel is Export uit (aria-disabled) met uitleg in beeld", page.get_attribute("[data-soc-export]", "aria-disabled") == "true"
          and "Tick the rules" in tekst_van(page, "#rb2-blk-why"))
    check("elke regel heeft een vinkje met een naam voor de schermlezer", page.locator("[data-soc-pick]").count() == 3
          and "Select Links from anyone for export" in page.locator("label[for='rb2-pick-1']").inner_text())
    page.focus("#rb2-pick-1")
    page.keyboard.press("Space")
    check("de spatiebalk vinkt een regel aan en Export gaat aan", page.is_checked("#rb2-pick-1") and page.get_attribute("[data-soc-export]", "aria-disabled") == "false")
    check("de statusregel noemt het aantal", "1 rule ticked" in tekst_van(page, "#rb2-blk-why"))
    page.check("#rb2-pick-2")
    check("twee regels: 2 ticked", "2 rules ticked" in tekst_van(page, "#rb2-blk-why"))
    check("Import is aan", page.get_attribute("[data-soc-import]", "aria-disabled") == "false")
    check("het importpaneel is dicht", page.locator("#rb2-blk-panel").is_hidden())
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_export(browser):
    print("export: een bestand dat de sleutel en de rol-id niet bevat")
    page = nieuwe_pagina(browser)
    H.reset(rules=REGELS)
    blok_cfg(keys=True)
    gezien = []
    open_bouwer(page, gezien=gezien)
    page.check("#rb2-pick-1")
    page.check("#rb2-pick-2")
    with page.expect_download() as d:
        page.click("[data-soc-export]")
    dl = d.value
    check("de bestandsnaam is bucky-soc-rules-<datum>.json", dl.suggested_filename.startswith("bucky-soc-rules-") and dl.suggested_filename.endswith(".json"), dl.suggested_filename)
    inhoud = open(dl.path(), encoding="utf-8").read()
    blok = json.loads(inhoud)
    check("het bestand is een gesigneerd blok met twee regels", blok["bucky_soc_rules"] == 1 and len(blok["rules"]) == 2 and len(blok["sig"]) == 43 and blok["kid"] == "k1")
    check("het bestand bevat de rol-id niet", ROL not in inhoud and "TESTSLEUTEL" not in inhoud)
    check("de rol staat als placeholder in het bestand", "{{role_1}}" in inhoud)
    req = [x for x in gezien if x[0] == "POST" and x[1].endswith("/rules/export")]
    check("de pagina stuurde alleen de regel-id's", req and req[-1][2] == {"rule_ids": [2, 1]} or req and sorted(req[-1][2]["rule_ids"]) == [1, 2], str(req))
    page.wait_for_selector(".sec-toast", timeout=3000)
    check("een melding bevestigt de export", "Exported 2 rules" in page.locator(".sec-toast").last.inner_text())
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_export_fout_in_gewone_taal(browser):
    print("export: een weigering in gewone taal")
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Met id", g("AND", LINK), actions=[{"action": "send_message", "message": f"hello <@&{ROL}>"}])])
    blok_cfg(keys=True)
    open_bouwer(page)
    page.check("#rb2-pick-1")
    page.click("[data-soc-export]")
    page.wait_for_selector("#rb2-blk-export-error", timeout=5000)
    tekst = tekst_van(page, "#rb2-blk-export-error")
    check("de fout noemt de regel en vraagt het getal weg te halen", "Met id" in tekst and "Remove it first" in tekst, tekst)
    check("de fout krijgt de focus en is een alert", actief(page) == "rb2-blk-export-error" or page.evaluate("document.activeElement.closest('#rb2-blk-export-error') !== null"))
    page.context.close()


def test_import_hele_weg(browser):
    print("import: preview, placeholder, aparte bevestiging, melding")
    blok = export_blok([2, 1])
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("Bestaand")])
    blok_cfg(keys=True, roles=[ROL_KIES])
    gezien = []
    open_bouwer(page, gezien=gezien)
    start_import(page)
    check("het paneel opent en de focus gaat niet verloren (tekstveld bereikbaar)", page.locator("#rb2-blk-text").is_visible())
    check("het tekstveld heeft een zichtbaar label", page.locator("label[for='rb2-blk-text']").inner_text().lower() == "rule block")
    plak_en_controleer(page, json.dumps(blok))
    page.wait_for_selector("text=This is what will happen", timeout=8000)
    check("na het controleren staat de focus op de kop van het voorbeeld", actief(page) == "rb2-blk-h")
    paneel = tekst_van(page, "#rb2-blk-panel")
    check("de capaciteit staat er: 1 van 10 plus 2", "1 of 10 rules used" in paneel and "so 3 of 10" in paneel, paneel[:300])
    check("per regel staat de 'Reads as'-zin", page.locator(".rb2-blk-rule .rb2-reads").count() == 2)
    zinnen = page.locator(".rb2-blk-rule .rb2-reads").all_inner_texts()
    check("de zin noemt de placeholder met zijn label en nooit een id", any("[Role for 'User has role']" in z for z in zinnen) and not any(ROL in z for z in zinnen), str(zinnen))
    check("elke zin begint met Log only: zo komt een import binnen", all(z.startswith("Log only:") for z in zinnen), str(zinnen))
    check("destructieve acties staan met een symbool en in woorden", page.locator("[data-soc-destructive]").count() == 2
          and "Destructive when enforced" in tekst_van(page, "[data-soc-destructive] >> nth=0") and "Delete message" in tekst_van(page, "[data-soc-destructive] >> nth=0"))
    check("er is een invoer voor de placeholder met een label dat de rol benoemt", page.locator("[data-soc-placeholder]").count() == 1
          and "role for 'user has role'" in page.locator("label[for^='rb2-ph-']").inner_text().lower())
    check("het voorbeeld zegt dat alles als Log only binnenkomt", "arrives as Log only" in paneel)
    check("er is nog niets opgeslagen (geen create in de harnas)", len(H.harnas("/__h/rules")["rules"]) == 1)

    # niet ingevuld
    page.click("[data-soc-review]")
    check("zonder invullen blijft de pagina in het voorbeeld met een fout bij het veld", page.locator("text=Confirm the import").count() == 0
          and page.locator("[data-soc-placeholder][aria-invalid='true']").count() == 1)
    check("de fout is een alert en de focus gaat naar het veld", page.locator(".rb2-blk-ph .rb2-err[role='alert']").count() == 1 and "data-soc-placeholder" in (page.evaluate("document.activeElement.outerHTML") or ""))
    # een rol die niet bestaat: de server weigert bij het bevestigen
    page.fill("[data-soc-placeholder]", "999999999999999999")
    page.click("[data-soc-review]")
    page.wait_for_selector("text=Confirm the import", timeout=5000)
    check("de bevestigstap is een aparte stap met de namen erop", "Bucky will add 2 rules" in tekst_van(page, "#rb2-blk-panel") and "Role check" in tekst_van(page, ".rb2-blk-list"))
    check("niets is opgeslagen voor de bevestiging", len(H.harnas("/__h/rules")["rules"]) == 1)
    page.click("[data-soc-commit]")
    page.wait_for_selector("text=Check your choices", timeout=8000)
    check("een niet-bestaande rol geeft een duidelijke weigering en brengt je terug naar de keuzes", "does not exist on this server" in tekst_van(page, "#rb2-blk-panel")
          and page.locator("[data-soc-placeholder]").count() == 1)
    check("en er is nog steeds niets opgeslagen (alles of niets)", len(H.harnas("/__h/rules")["rules"]) == 1)
    # nu goed
    page.fill("[data-soc-placeholder]", ROL_KIES)
    page.click("[data-soc-review]")
    page.wait_for_selector("[data-soc-commit]", timeout=5000)
    page.click("[data-soc-commit]")
    page.wait_for_selector("text=Import finished", timeout=8000)
    check("de melding zegt dat twee regels als Log only zijn binnengekomen", "2 rules imported as Log only" in tekst_van(page, "#rb2-blk-panel"))
    regels = H.harnas("/__h/rules")["rules"]
    nieuw = [r for r in regels if r["name"] != "Bestaand"]
    check("de server heeft twee nieuwe regels, allebei log_only", len(nieuw) == 2 and {r["run_state"] for r in nieuw} == {"log_only"}, str([(r['name'], r['run_state']) for r in regels]))
    rol_regel = [r for r in nieuw if r["name"] == "Role check"][0]
    check("het gekozen rol-id staat in de opgeslagen regel", rol_regel["conditions"]["conditions"][1]["role_id"] == ROL_KIES)
    page.wait_for_selector(".rb2-rule[data-rule-id='2']", timeout=5000)
    check("de lijst is ververst en toont de nieuwe regels als Log only", page.locator(".rb2-rule").count() == 3)
    commit_bodies = [x for x in gezien if x[0] == "POST" and x[1].endswith("/import/commit")]
    check("de commit stuurde alleen het token en de keuzes", commit_bodies and set(commit_bodies[-1][2]) == {"token", "choices"}, str(commit_bodies[-1][2].keys() if commit_bodies else None))
    page.click("#rb2-blk-close")
    check("sluiten verbergt het paneel en geeft de focus terug aan Import block", page.locator("#rb2-blk-panel").is_hidden() and actief(page) == "rb2-blk-import")
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_import_else_tak(browser):
    """1.9.0: een regel met een If false-tak. Het voorbeeld en de bevestiging waarschuwen dat hij handelt op
    gebeurtenissen die NIET matchen, en hij komt binnen in Test mode (log_only) met zijn tak."""
    print("import: een regel met If false")
    if "else_branch" not in json.dumps(H.harnas("/api/security/soc/rule-registry?v=2")):
        print("  (overgeslagen: deze backend kent geen If false-tak)")
        return
    met_else = regel("Else rule", else_actions=[{"action": "notify_owner", "title": "Not a link", "message": "A message without a link."}])
    blok = export_blok([1], regels=[met_else])
    check("de export draagt de tak", blok.get("rules") and "else_actions" in blok["rules"][0], json.dumps(blok)[:200])
    page = nieuwe_pagina(browser)
    H.reset(rules=[])
    blok_cfg(keys=True)
    open_bouwer(page)
    start_import(page)
    plak_en_controleer(page, json.dumps(blok))
    page.wait_for_selector("text=This is what will happen", timeout=8000)
    w = tekst_van(page, "[data-soc-else]")
    check("het voorbeeld waarschuwt: handelt op wat NIET matcht, met de acties", "do NOT match" in w and "Notify owner" in w and "Test mode" in w, w)
    page.click("[data-soc-review]")
    page.wait_for_selector("[data-soc-commit]", timeout=5000)
    check("de bevestiging herhaalt de waarschuwing", "do NOT match" in tekst_van(page, ".rb2-blk-list [data-soc-else]"))
    page.click("[data-soc-commit]")
    page.wait_for_selector("text=Import finished", timeout=8000)
    r = H.harnas("/__h/rules")["rules"]
    check("binnen in Test mode, met de tak", len(r) == 1 and r[0]["run_state"] == "log_only" and [a["action"] for a in r[0]["else_actions"] or []] == ["notify_owner"], json.dumps(r)[:300])
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_import_uploaden_en_weigeringen(browser):
    print("import: bestand uploaden en elke weigering in gewone taal")
    blok = export_blok([1])
    page = nieuwe_pagina(browser)
    H.reset(rules=[])
    blok_cfg(keys=True)
    open_bouwer(page)
    check("ook zonder regels staan de knoppen er (importeren kan op een lege server)", page.locator("[data-soc-import]").count() == 1)
    start_import(page)
    page.set_input_files("#rb2-blk-file", files=[{"name": "block.json", "mimeType": "application/json", "buffer": json.dumps(blok).encode()}])
    page.wait_for_function("document.querySelector('#rb2-blk-text').value.length > 50", timeout=5000)
    check("een bestand vult het tekstveld en zegt waar het vandaan komt", "Loaded from block.json" in tekst_van(page, "#rb2-blk-text-hint"))
    page.click("[data-soc-check]")
    page.wait_for_selector("text=This is what will happen", timeout=8000)
    check("een regel zonder placeholders hoeft niets in te vullen", page.locator("[data-soc-placeholder]").count() == 0)
    page.click("#rb2-blk-back")
    # gewijzigd na het tekenen
    kapot = json.loads(json.dumps(blok))
    kapot["rules"][0]["name"] = "Anders"
    plak_en_controleer(page, json.dumps(kapot))
    page.wait_for_selector("[role='alert']", timeout=5000)
    t = tekst_van(page, "#rb2-blk-panel")
    check("gewijzigde inhoud: duidelijke weigering, niets geïmporteerd", "cannot be trusted" in t and "changed after it was signed" in t, t[:300])
    check("de weigering is een alert en krijgt de focus", page.evaluate("document.activeElement.getAttribute('role')") == "alert")
    for naam, tekst, verwacht in [
        ("onbekende kid", json.dumps({**blok, "kid": "k9"}), "no longer accepts"),
        ("geen JSON", "dit is geen json", "not a valid Bucky rule block"),
        ("onbekend veld", json.dumps({**blok, "extra": 1}), "does not know"),
        ("leeg", "   ", "Paste a block"),
    ]:
        page.fill("#rb2-blk-text", tekst)
        page.click("[data-soc-check]")
        page.wait_for_selector("[role='alert']", timeout=5000)
        t = tekst_van(page, "#rb2-blk-panel")
        check(f"{naam}: de weigering is gewone taal ({verwacht})", verwacht in t and "Traceback" not in t and "undefined" not in t, t[:240])
    page.fill("#rb2-blk-text", "x" * (70 * 1024))
    page.click("[data-soc-check]")
    page.wait_for_selector("[role='alert']", timeout=5000)
    check("te groot: gezegd voordat er iets verstuurd wordt", "KiB" in tekst_van(page, "#rb2-blk-panel"))
    check("er is niets opgeslagen na al die weigeringen", len(H.harnas("/__h/rules")["rules"]) == 0)
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def test_plafond_en_verlopen_token(browser):
    print("import: plafond en een token dat niet meer geldt")
    blok = export_blok([1])
    page = nieuwe_pagina(browser)
    H.reset(rules=[regel(f"r{i}") for i in range(10)], limiet=10)
    blok_cfg(keys=True)
    open_bouwer(page)
    start_import(page)
    plak_en_controleer(page, json.dumps(blok))
    page.wait_for_selector("[role='alert']", timeout=8000)
    t = tekst_van(page, "#rb2-blk-panel")
    check("een vol plafond: 'does not fit in your plan' met de getallen", "does not fit in your plan" in t and "10 of 10" in t and "disabled rules count too" in t, t[:300])
    page.context.close()

    page = nieuwe_pagina(browser)
    H.reset(rules=[regel("x")], limiet=10)
    blok_cfg(keys=True)
    open_bouwer(page)
    start_import(page)
    plak_en_controleer(page, json.dumps(blok))
    page.wait_for_selector("[data-soc-review]", timeout=8000)
    blok_cfg(keys=True)                       # wist alle tokens op de server, zoals een herstart
    page.click("[data-soc-review]")
    page.click("[data-soc-commit]")
    page.wait_for_selector("text=This preview is no longer valid", timeout=8000)
    check("een verlopen token: je krijgt 'preview again' en bent terug bij het plakken", "Preview the block again" in tekst_van(page, "#rb2-blk-panel") and page.locator("#rb2-blk-text").count() == 1)
    check("niets opgeslagen", len(H.harnas("/__h/rules")["rules"]) == 1)
    page.context.close()


def test_niet_ingesteld_en_oude_backend(browser):
    print("feature detection: geen sleutel, een oude backend en een lezer")
    page = nieuwe_pagina(browser)
    H.reset(rules=REGELS)
    blok_cfg(keys=False)
    gezien = []
    open_bouwer(page, gezien=gezien)
    check("zonder sleutel zijn beide knoppen uit", page.get_attribute("[data-soc-export]", "aria-disabled") == "true" and page.get_attribute("[data-soc-import]", "aria-disabled") == "true")
    check("en de uitleg staat erbij, in gewone taal", "not set up on this server yet" in tekst_van(page, "#rb2-blk-why"), tekst_van(page, "#rb2-blk-why"))
    check("de knoppen verwijzen naar de uitleg voor schermlezers", page.get_attribute("[data-soc-export]", "aria-describedby") == "rb2-blk-why")
    check("er zijn geen vinkjes (er valt niets te exporteren)", page.locator("[data-soc-pick]").count() == 0)
    page.click("[data-soc-import]", force=True)
    page.wait_for_timeout(200)
    check("klikken op een uitgeschakelde knop opent niets en verstuurt niets", page.locator("#rb2-blk-panel").is_hidden() and not [x for x in gezien if "/import" in x[1] or "/export" in x[1]])
    page.context.close()

    page = nieuwe_pagina(browser)
    blok_cfg(keys=True)
    open_bouwer(page, onderschep=lambda route, req: (route.fulfill(status=404, content_type="application/json", body='{"error":"Not found"}',
                                                                  headers=H._cors(req.headers.get("origin"))) or True) if req.url.endswith("/rules/transfer") else False)
    check("een oude backend (404 op /rules/transfer): geen knoppen en geen lege plek", page.locator("[data-soc-export]").count() == 0 and page.locator("[data-soc-import]").count() == 0
          and page.locator("#rb2-blk-bar").is_hidden())
    page.context.close()

    page = nieuwe_pagina(browser)
    open_bouwer(page, can_edit=False)
    check("een lezer ziet de knoppen niet", page.locator("[data-soc-export]").count() == 0 and page.locator("#rb2-blk-bar").is_hidden())
    page.context.close()


def test_planregel_b8(browser):
    print("B8: 'Image scanning budget: not active yet'")
    page = nieuwe_pagina(browser)
    H.reset(rules=[])
    blok_cfg(keys=True, ocr=False)
    open_bouwer(page)
    check("het paneel zegt dat het afbeeldingsbudget nog niet actief is", tekst_van(page, "#rb2-ocr-budget") == "Image scanning budget: not active yet")
    check("het staat naast de regel 'rules used'", "rules used" in page.locator(".rb2-usage").first.inner_text())
    page.context.close()
    page = nieuwe_pagina(browser)
    open_bouwer(page, onderschep=lambda route, req: (route.fulfill(status=200, content_type="application/json", headers=H._cors(req.headers.get("origin")),
                                                                  body=json.dumps({"used": 0, "limit": 10, "at_limit": False, "unlimited": False})) or True) if req.url.endswith("/rules/usage") else False)
    check("een backend zonder het veld toont de regel niet", page.locator("#rb2-ocr-budget").count() == 0)
    page.context.close()


def test_toegankelijkheid(browser):
    print("toegankelijkheid van het paneel")
    blok = export_blok([2])
    page = nieuwe_pagina(browser)
    H.reset(rules=REGELS)
    blok_cfg(keys=True, roles=[ROL_KIES])
    open_bouwer(page)
    start_import(page)
    plak_en_controleer(page, json.dumps(blok))
    page.wait_for_selector("[data-soc-review]")
    zonder_naam = page.evaluate("""() => [...document.querySelectorAll('#rb2-blk-panel input, #rb2-blk-panel textarea, #rb2-blk-panel select, #rb2-blk-panel button')].filter(e => {
        const l = e.id && document.querySelector('label[for="' + e.id + '"]'); const t = (e.getAttribute('aria-label') || (l && l.textContent) || e.textContent || '').trim(); return !t; }).map(e => e.outerHTML.slice(0, 80))""")
    check("elk veld en elke knop heeft een naam", not zonder_naam, str(zonder_naam))
    check("de koppen staan in volgorde: h2 voor h3 per regel", page.evaluate("[...document.querySelectorAll('#rb2-blk-panel h2, #rb2-blk-panel h3')].map(h => h.tagName).join(',')") == "H2,H3")
    check("de kop is focusbaar met tabindex -1 en heeft de focus na een stap", actief(page) == "rb2-blk-h")
    page.focus("[data-soc-placeholder]")
    page.keyboard.type(ROL_KIES)
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    page.wait_for_selector("[data-soc-commit]", timeout=5000)
    check("alles kan met het toetsenbord: Tab naar 'Review and import' en Enter bevestigt de keuzes", True)
    page.keyboard.press("Tab")
    check("Tab binnen de bevestigstap blijft in het paneel", page.evaluate("document.activeElement.closest('#rb2-blk-panel') !== null"))
    uitleg = page.evaluate("document.querySelector('[data-soc-commit]').textContent")
    check("de knop zegt precies wat hij doet", uitleg == "Import 1 rule", uitleg)
    check("geen JavaScript-fouten", not page.fouten, str(page.fouten))
    page.context.close()


def layout_en_contrast(browser):
    print("layout, aanraakdoelen en contrast: 390, 768, 1024, 1280 in licht en donker")
    blok = export_blok([2, 1])
    for thema in ("licht", "donker"):
        for breedte in (1280, 1024, 768, 390):
            for staat in ("knoppen", "plakken", "voorbeeld", "bevestigen", "niet-ingesteld"):
                page = nieuwe_pagina(browser, breedte=breedte, hoogte=900 if breedte > 500 else 844, thema=thema)
                H.reset(rules=REGELS)
                blok_cfg(keys=(staat != "niet-ingesteld"), roles=[ROL_KIES])
                open_bouwer(page)
                if staat in ("plakken", "voorbeeld", "bevestigen"):
                    start_import(page)
                if staat in ("voorbeeld", "bevestigen"):
                    plak_en_controleer(page, json.dumps(blok))
                    page.wait_for_selector("[data-soc-review]", timeout=8000)
                if staat == "bevestigen":
                    page.fill("[data-soc-placeholder]", ROL_KIES)
                    page.click("[data-soc-review]")
                    page.wait_for_selector("[data-soc-commit]", timeout=5000)
                if staat == "knoppen":
                    page.check("#rb2-pick-1")
                page.wait_for_timeout(150)
                naam = f"{thema} {breedte} {staat}"
                m = page.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
                check(f"{naam}: geen horizontale scroll", m["sw"] <= m["cw"], str(m))
                buiten = page.evaluate("""() => [...document.querySelectorAll('#rb2-blk-bar *, #rb2-blk-panel *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest('[hidden], .rb2-sr'); }).slice(0, 3).map(e => e.className + ' ' + e.tagName)""")
                check(f"{naam}: niets steekt rechts buiten beeld", not buiten, str(buiten))
                klein = page.evaluate("""() => [...document.querySelectorAll('#rb2-blk-bar button, #rb2-blk-panel button, #rb2-blk-panel input:not([type=checkbox])')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 39.5; }).slice(0,4).map(e => e.id + ' ' + Math.round(e.getBoundingClientRect().height))""")
                check(f"{naam}: aanraakdoelen minstens 40 px hoog", not klein, str(klein))
                vink = page.evaluate("""() => [...document.querySelectorAll('.rb2-blk-pick')].filter(e => { const r = e.getBoundingClientRect(); return r.width < 23.5 || r.height < 23.5; }).length""")
                check(f"{naam}: het vinkdoel is minstens 24 px (WCAG 2.5.8)", vink == 0)
                if breedte in (1280, 390):
                    slecht = cm.meet(page, wortel="#sec-content")
                    check(f"{naam}: contrast van alle tekst >= 4,5:1 (3:1 voor groot)", not slecht, json.dumps(slecht, ensure_ascii=False)[:900])
                page.context.close()


def schermafbeeldingen(browser):
    print("schermafbeeldingen ->", SHOTS)
    os.makedirs(SHOTS, exist_ok=True)
    blok = export_blok([2, 1])
    for thema in ("licht", "donker"):
        for breedte, hoogte in ((1280, 900), (768, 900), (390, 844)):
            sfx = f"{breedte}-{thema}"
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
            H.reset(rules=REGELS)
            blok_cfg(keys=True, roles=[ROL_KIES])
            open_bouwer(page)
            page.check("#rb2-pick-1")
            page.check("#rb2-pick-2")
            page.locator("#rb2-blk-bar").scroll_into_view_if_needed()
            page.locator("#rb2-h-list").locator("xpath=..").screenshot(path=os.path.join(SHOTS, f"lijst-knoppen-{sfx}.png"))
            start_import(page)
            page.locator("#rb2-blk-panel").screenshot(path=os.path.join(SHOTS, f"import-plakken-{sfx}.png"))
            plak_en_controleer(page, json.dumps(blok))
            page.wait_for_selector("[data-soc-review]", timeout=8000)
            page.locator("#rb2-blk-panel").screenshot(path=os.path.join(SHOTS, f"import-voorbeeld-{sfx}.png"))
            page.click("[data-soc-review]")
            page.locator("#rb2-blk-panel").screenshot(path=os.path.join(SHOTS, f"import-voorbeeld-fout-{sfx}.png"))
            page.fill("[data-soc-placeholder]", ROL_KIES)
            page.click("[data-soc-review]")
            page.wait_for_selector("[data-soc-commit]", timeout=5000)
            page.locator("#rb2-blk-panel").screenshot(path=os.path.join(SHOTS, f"import-bevestigen-{sfx}.png"))
            page.click("[data-soc-commit]")
            page.wait_for_selector("text=Import finished", timeout=8000)
            page.locator("#rb2-blk-panel").screenshot(path=os.path.join(SHOTS, f"import-klaar-{sfx}.png"))
            page.context.close()
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
            H.reset(rules=REGELS)
            blok_cfg(keys=False)
            open_bouwer(page)
            page.locator("#rb2-h-list").locator("xpath=..").screenshot(path=os.path.join(SHOTS, f"niet-ingesteld-{sfx}.png"))
            page.context.close()
            page = nieuwe_pagina(browser, breedte=breedte, hoogte=hoogte, thema=thema)
            H.reset(rules=REGELS)
            blok_cfg(keys=True)
            open_bouwer(page)
            start_import(page)
            kapot = json.loads(json.dumps(blok))
            kapot["rules"][0]["name"] = "Anders"
            plak_en_controleer(page, json.dumps(kapot))
            page.wait_for_selector("[role='alert']", timeout=5000)
            page.locator("#rb2-blk-panel").screenshot(path=os.path.join(SHOTS, f"import-geweigerd-{sfx}.png"))
            page.locator("#rb2-ocr-budget").scroll_into_view_if_needed()
            page.locator(".rb2-usage").first.locator("xpath=..").screenshot(path=os.path.join(SHOTS, f"planregel-{sfx}.png"))
            page.context.close()


def main():
    only_shots = "shots" in sys.argv[1:]
    start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            if only_shots:
                schermafbeeldingen(browser)
            else:
                for f in (test_knoppen_en_uitleg, test_export, test_export_fout_in_gewone_taal, test_import_hele_weg, test_import_else_tak, test_import_uploaden_en_weigeringen,
                          test_plafond_en_verlopen_token, test_niet_ingesteld_en_oude_backend, test_planregel_b8, test_toegankelijkheid):
                    try:
                        f(browser)
                    except Exception as e:  # noqa: BLE001
                        FOUTEN.append(f"{f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                        print(f"  FOUT {f.__name__}: {type(e).__name__}: {str(e)[:300]}")
                layout_en_contrast(browser)
            browser.close()
    finally:
        H.stop_servers()
    print(f"\n{AANTAL[0]} controles, {len(FOUTEN)} fout(en)")
    for f in FOUTEN:
        print("  -", f)
    sys.exit(1 if FOUTEN else 0)


if __name__ == "__main__":
    main()
