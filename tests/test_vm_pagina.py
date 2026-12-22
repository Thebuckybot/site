"""vm.html, fase 1a: wat je aan de bestanden kunt zien, zonder browser (22-12-2026).

De pagina staat achter de vlag `vm_pagina`. Deze test bewaakt de afspraken die een
browserronde niet ziet of te laat ziet: de strengste CSP, niets van buiten, geen
interpreter in de importboom (scripts blijven uit op deze pagina tot de test tegen
ontwerp 23.9 groen is), en geen opmaak via HTML-teksten in de schil.

DRAAIEN:  python -m pytest tests/test_vm_pagina.py
"""
from __future__ import annotations

import pathlib
import re

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
PAGINA = SITE / "vm.html"
SCHIL = SITE / "vm" / "shell"
CSS = SITE / "vm" / "styles" / "os.css"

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
    return [PAGINA, CSS, SITE / "js" / "vm-pagina.js", SITE / "js" / "vm-vlag.js", SITE / "js" / "vm-ingang.js",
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
    toegestaan = {"http://www.w3.org/2000/svg", "https://cdn.discordapp.com", "https://api.buckybot.app"}
    for pad in _nieuwe_bestanden():
        tekst = _lees(pad)
        if pad.suffix == ".js":
            tekst = _zonder_commentaar(tekst)
        for url in re.findall(r"(?:https?:)?//[A-Za-z0-9.-]+\.[a-z]{2,}(?:/2000/svg)?", tekst):
            assert url in toegestaan, f"{pad.name}: {url}"
    assert "@import" not in _lees(CSS)
    for doel in re.findall(r"url\(([^)]+)\)", _lees(CSS)):
        assert (CSS.parent / doel.strip("\"'")).resolve().is_file(), doel


def _boom(start):
    """Alle modules die een module (indirect) laadt, ook via import()."""
    gezien, rij = set(), [start.resolve()]
    while rij:
        pad = rij.pop()
        if pad in gezien:
            continue
        assert pad.is_file(), pad
        gezien.add(pad)
        for doel in re.findall(r"""(?:from|import)\s*\(?\s*["']([^"']+)["']""", _zonder_commentaar(_lees(pad))):
            rij.append((pad.parent / doel).resolve())
    return {p.relative_to(SITE).as_posix() for p in gezien}


def test_de_pagina_laadt_geen_interpreter():
    boom = _boom(SITE / "js" / "vm-pagina.js")
    assert "vm/shell/main.js" in boom and "vm/core/filesystem.js" in boom
    assert "vm/core/execution.js" not in boom
    # Dit zijn alleen teksten (voorbeeldscripts), geen uitvoering; filesystem.js laadt ze.
    teksten = {"vm/core/runtime/examples.js", "vm/core/runtime/examples_demos.js"}
    assert {p for p in boom if p.startswith("vm/core/runtime/")} <= teksten
    # En geen van de oude apps of diensten: die praten met de server of zetten stijl-attributen.
    assert not {p for p in boom if p.startswith(("vm/apps/", "vm/mail/", "vm/browser/", "vm/components/"))}
    assert "vm/core/vmRuntime.js" not in boom


def test_de_schil_bouwt_geen_html_uit_tekst():
    for pad in [SITE / "js" / "vm-pagina.js", SITE / "js" / "vm-ingang.js", *SCHIL.rglob("*.js")]:
        js = _zonder_commentaar(_lees(pad))
        for verboden in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "DOMParser",
                         'setAttribute("style"', "cssText"):
            assert verboden not in js, f"{pad.name}: {verboden}"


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
