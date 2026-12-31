"""vm.html: wat je aan de bestanden kunt zien, zonder browser (22-12-2026, bijgewerkt voor fase 1a2).

De pagina staat achter de vlag `vm_pagina`. Deze test bewaakt de afspraken die een
browserronde niet ziet of te laat ziet: de strengste CSP, niets van buiten, HTML-tekst
van de oudere modules alleen via de brug, en scripts alleen via een deur.

SCRIPTS (keuze 3 van de eigenaar). In 1a stond hier dat de interpreter niet in de importboom
mocht zitten: scripts waren uit. In 1a2 mogen ze aan, op een voorwaarde:
vm/tests/sandbox_escapes.mjs is groen. Die draait daarom hier mee. Is hij rood, dan is
deze pagina rood, en gaat de vlag niet aan.

DRAAIEN:  python -m pytest tests/test_vm_pagina.py
"""
from __future__ import annotations

import pathlib
import re
import shutil
import subprocess

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
PAGINA = SITE / "vm.html"
SCHIL = SITE / "vm" / "shell"
CSS = SITE / "vm" / "styles" / "os.css"
STIJLEN = sorted((SITE / "vm" / "styles").glob("os*.css"))

CSP = {
    "default-src": ["'none'"], "script-src": ["'self'"], "style-src": ["'self'"], "font-src": ["'self'"],
    "img-src": ["'self'", "https://cdn.discordapp.com"],
    "connect-src": ["'self'", "https://api.buckybot.app"],
    "base-uri": ["'self'"], "form-action": ["'none'"], "object-src": ["'none'"],
}


def _lees(pad):
    return pad.read_text(encoding="utf-8")


def _zonder_commentaar(js):
    js = re.sub(r"/\*.*?\*/", "", js, flags=re.S)
    return re.sub(r"(?m)(^|\s)//.*$", "", js)


def _nieuwe_bestanden():
    return [PAGINA, *STIJLEN, SITE / "js" / "vm-pagina.js", SITE / "js" / "vm-vlag.js", SITE / "js" / "vm-ingang.js",
            SITE / "js" / "vm-nav.js", SITE / "js" / "vm-oude-link.js",
            *sorted(SCHIL.rglob("*.js"))]


def test_de_csp_is_de_strengste_vorm():
    html = _lees(PAGINA)
    m = re.findall(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    assert len(m) == 1
    beleid = {d.split()[0]: d.split()[1:] for d in m[0].split(";") if d.strip()}
    assert beleid == CSP
    eerste = re.search(r"<(script|link|style)\b", html).start()
    assert html.index("Content-Security-Policy") < eerste, "de CSP geldt pas voor wat erna komt"


def test_de_pagina_is_neutraal_zolang_de_vlag_niet_bekend_is():
    """De HTML zelf verraadt niets: geen titel, beschrijving of schiltekst van de VM."""
    html = re.sub(r"<!--.*?-->", "", _lees(PAGINA), flags=re.S)
    assert '<meta name="robots" content="noindex' in html
    assert re.search(r"<title>Bucky</title>", html)
    for woord in ("workstation", "Sign in", "Terminal", "desktop", "og:title", 'name="description"', "os.css"):
        assert woord not in html, woord
    # Geen versieschakelaar en geen inlogpoort van de site: het lockscherm is de deur.
    assert "site-version" not in html and "data-gate" not in html
    assert "framebuster.js" in html and "thema.js" in html
    assert "<noscript>" in html


def test_niets_van_buiten():
    # De twee van w3.org zijn namen van een naamruimte; daar wordt niets opgehaald.
    toegestaan = {"http://www.w3.org/2000/svg", "http://www.w3.org/1999/xhtml", "https://cdn.discordapp.com", "https://api.buckybot.app"}
    for pad in _nieuwe_bestanden():
        tekst = _lees(pad)
        if pad.suffix == ".js":
            tekst = _zonder_commentaar(tekst)
        for url in re.findall(r"(?:https?:)?//[A-Za-z0-9.-]+\.[a-z]{2,}(?:/2000/svg|/1999/xhtml)?", tekst):
            assert url in toegestaan, f"{pad.name}: {url}"
    assert len(STIJLEN) == 4
    for css in STIJLEN:
        assert "@import" not in _lees(css)
        for doel in re.findall(r"url\(([^)]+)\)", _lees(css)):
            assert (css.parent / doel.strip("\"'")).resolve().is_file(), (css.name, doel)


def _boom(start, lui=True):
    """Alle modules die een module (indirect) laadt, met hun tekst. `lui`: ook wat pas later komt, via import()."""
    gezien, rij = {}, [start.resolve()]
    while rij:
        pad = rij.pop()
        if pad in gezien:
            continue
        assert pad.is_file(), pad
        js = _zonder_commentaar(_lees(pad))
        gezien[pad] = js
        doelen = re.findall(r"""(?:^|[;\n}])\s*(?:import|export)\b[^;"'`(]*?["'](\.{1,2}/[^"']+)["']""", js)
        doelen += re.findall(r"""\bimport\(\s*["'](\.{1,2}/[^"']+)["']""", js) if lui else []
        rij += [(pad.parent / d).resolve() for d in doelen]
    return {p.relative_to(SITE).as_posix(): js for p, js in gezien.items()}


#: Alles wat vm.html ooit kan laden, met de tekst zonder commentaar.
BOOM = _boom(SITE / "js" / "vm-pagina.js")
MOTOR = {"vm/core/execution.js", "vm/core/pseudoPython.js", "vm/core/runtime/index.js"}


def _met(woord):
    return {p for p, js in BOOM.items() if woord in js}


def test_wat_de_pagina_meteen_laadt_is_licht():
    """De schil komt eerst. De interpreter, de post en de oudere apps komen pas als iemand ze opent."""
    meteen = set(_boom(SITE / "vm" / "shell" / "main.js", lui=False))
    assert "vm/core/filesystem.js" in meteen
    assert meteen & MOTOR == set()
    assert {p for p in meteen if p.startswith("vm/apps/")} == set()
    # Voorbeeldscripts zijn tekst, geen uitvoering: filesystem.js zet ze in /projects.
    assert {p for p in meteen if p.startswith("vm/core/runtime/")} == {"vm/core/runtime/examples.js", "vm/core/runtime/examples_demos.js"}


def test_de_motor_voor_scripts_heeft_een_deur():
    assert MOTOR <= set(BOOM), "anders bewijst deze test niets"
    deur = {p for p, js in BOOM.items() if re.search(r"""import\(\s*["'][^"']*(execution|runtime/index)\.js["']""", js)}
    assert deur == {"vm/shell/diensten.js"}
    # Van de oude VM komt niets mee: niet de runtime, niet de 3D-wereld, en niets van een vreemd adres.
    for weg in ("vm/core/vmRuntime.js", "vm/core/assetCache.js", "vm/apps/MissionHubApp.js", "vm/apps/MailApp.js", "vm/apps/browser/BrowserApp.js"):
        assert weg not in BOOM
    assert _met("esm.sh") == set()
    assert {p for p, js in BOOM.items() if re.search(r"""import\(\s*[^"'\s]""", js)} == set(), "elk import() heeft een vast adres"


def test_scripts_mogen_aan_omdat_de_ontsnappingstest_groen_is():
    """Keuze 3: Run en scripts staan aan zolang deze test groen is. Zonder node weten we het niet, en dan is het ook rood."""
    node = shutil.which("node")
    assert node, "node ontbreekt: dan is niet bewezen dat een script niet kan ontsnappen"
    r = subprocess.run([node, "sandbox_escapes.mjs"], cwd=SITE / "vm" / "tests", capture_output=True, text=True, encoding="utf-8", timeout=180)
    assert r.returncode == 0, r.stdout[-2000:]
    assert "All sandbox checks passed" in r.stdout and "FAIL" not in r.stdout
    assert r.stdout.count("  PASS  ") > 100


def test_html_uit_tekst_gaat_altijd_door_de_brug():
    """Een plek leest HTML-tekst (vm/shell/brug.js) en bouwt hem opnieuw op uit een lijst van wat mag. Niemand schrijft hem direct."""
    for verboden in ("outerHTML", "insertAdjacentHTML", "document.write", 'setAttribute("style"', "cssText", "createContextualFragment", "srcdoc"):
        assert _met(verboden) == set(), verboden
    assert _met("DOMParser") == {"vm/shell/brug.js"}
    # htmlSink.js schrijft in de arcade nog gewoon; op vm.html zet diensten.js er de brug voor in de plaats, voor er een app bestaat.
    # util.js heeft een hulpje dat alleen de oude VM gebruikt.
    assert _met("innerHTML") == {"vm/core/htmlSink.js", "vm/core/util.js"}
    assert _met("elementFromHtml") == {"vm/core/util.js"}
    assert "setHtmlWriter(zetHtml);" in BOOM["vm/shell/diensten.js"]
    for pad in (SITE / "js" / "vm-ingang.js", SITE / "js" / "vm-pagina.js"):
        assert "innerHTML" not in _zonder_commentaar(_lees(pad))


def test_er_is_een_plek_die_bewaart_en_er_draait_geen_vreemde_code():
    """Bewaren gaat alleen via opslag.js, na een keuze (tests/test_vm_opslag.py). js/sessie.js is van de hele site: vm.html gebruikt alleen wat niet bewaart."""
    for woord in ("indexedDB", "document.cookie", "caches.open", "serviceWorker", "new Function", "WebSocket", "XMLHttpRequest", "sendBeacon", "postMessage(", "window.open"):
        assert _met(woord) == set(), woord
    assert _met("sessionStorage") == {"js/sessie.js"} and _met("localStorage") == {"js/sessie.js", "vm/shell/opslag.js"}
    opslag = BOOM["vm/shell/opslag.js"]
    assert opslag.count("localStorage") == len(re.findall(r"window\.localStorage\.(?:getItem|setItem|removeItem)\(APPARAAT\b", opslag)) == 3, "in de browser staat alleen de ene sleutel met instellingen van dit apparaat"
    gebruikt = {n.strip() for p, js in BOOM.items() for m in re.findall(r"""import\s*\{([^}]*)\}\s*from\s*["'][^"']*sessie\.js["']""", js) for n in m.split(",") if n.strip()}
    assert gebruikt == {"fetchMetDeadline", "loginUrl", "uitloggen"}
    assert _met("fetch(") == {"js/sessie.js", "js/kaart-ingang.js", "vm/core/gatewayClient.js", "vm/shell/haal.js"}, "een nieuwe plek die met de server praat hoort hier een keuze te zijn"


def test_geen_lange_streepjes():
    for pad in _nieuwe_bestanden():
        for nr, regel in enumerate(_lees(pad).splitlines(), 1):
            assert not re.search("[\u2012-\u2015]", regel), f"{pad.name}:{nr}"


@pytest.mark.parametrize("bestand", ["../../v2/fonts/inter-400.woff2", "../../v2/fonts/inter-600.woff2",
                                     "../../v2/fonts/jetbrains-mono-500.woff2"])
def test_de_letters_zijn_lokaal(bestand):
    assert bestand in _lees(CSS)


def test_de_arcadedeur_staat_verborgen_in_de_html():
    html = _lees(SITE / "arcade.html")
    deur = re.search(r"<[^>]*data-vm-ingang[^>]*>", html)
    assert deur and " hidden" in deur.group(0)
    assert 'src="js/vm-ingang.js"' in html
