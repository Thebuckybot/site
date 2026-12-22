"""Het favicon: vierkante iconen van de Bucky-mascotte op elke pagina.

Geschiedenis: het favicon was pics/buckypfp.JPEG (591x723, niet vierkant), dus
Google toonde niets. Sinds 22-12-2026 (besluit van de eigenaar):

  * favicon.ico (16, 32, 48) en PNG's van 48, 96 en 192 in de root, transparant;
  * apple-touch-icon.png van 180 met een effen achtergrond;
  * de bron is de bestaande Bucky-kop (pics/hpBGbucky1.png): bijgesneden en
    geschaald, niet vervormd en niet opnieuw getekend;
  * elke html-pagina draagt precies dezelfde vijf link-regels, na de CSP-meta,
    en de CSP van die pagina laat ze toe;
  * robots.txt (als die er komt) blokkeert geen van de iconen.

Geen browser nodig: python -m pytest tests/test_favicon.py
"""

from __future__ import annotations

import pathlib
import urllib.robotparser
from html.parser import HTMLParser

import pytest
from PIL import Image, ImageChops, ImageStat

SITE = pathlib.Path(__file__).resolve().parents[1]
BRON = SITE / "pics" / "hpBGbucky1.png"
OVERSLAAN = {".git", "node_modules", ".pytest_cache", "__pycache__"}

PNGS = {"favicon-48.png": 48, "favicon-96.png": 96, "favicon-192.png": 192}
APPLE = "apple-touch-icon.png"
BESTANDEN = ["favicon.ico", *PNGS, APPLE]

#: (rel, href, sizes, type), in deze volgorde op elke pagina.
REGELS = [
    ("icon", "/favicon.ico", "16x16 32x32 48x48", ""),
    ("icon", "/favicon-48.png", "48x48", "image/png"),
    ("icon", "/favicon-96.png", "96x96", "image/png"),
    ("icon", "/favicon-192.png", "192x192", "image/png"),
    ("apple-touch-icon", "/apple-touch-icon.png", "180x180", ""),
]

PAGINAS = sorted(p for p in SITE.rglob("*.html") if not (OVERSLAAN & set(p.relative_to(SITE).parts)))


def _naam(pad: pathlib.Path) -> str:
    return pad.relative_to(SITE).as_posix()


class _Kop(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.csp = ""
        self.iconen: list[tuple[str, str, str, str]] = []
        self.voor_csp: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if tag == "meta" and a.get("http-equiv", "").lower() == "content-security-policy":
            self.csp = a.get("content", "")
        if tag == "link" and "icon" in a.get("rel", "").lower():
            regel = (a["rel"], a.get("href", ""), a.get("sizes", ""), a.get("type", ""))
            self.iconen.append(regel)
            if not self.csp:
                self.voor_csp.append(regel[1])


def _kop(pad: pathlib.Path) -> _Kop:
    k = _Kop()
    k.feed(pad.read_text(encoding="utf-8"))
    k.close()
    return k


def _zichtbaar(beeld: Image.Image) -> tuple[int, int, int, int]:
    return beeld.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()


def test_de_scan_vindt_de_paginas():
    namen = {_naam(p) for p in PAGINAS}
    assert {"index.html", "soc.html", "v2/index.html", "vm/vm-test.html"} <= namen


@pytest.mark.parametrize("pagina", PAGINAS, ids=_naam)
def test_elke_pagina_draagt_precies_de_nieuwe_iconen(pagina):
    kop = _kop(pagina)
    assert kop.iconen == REGELS
    assert not kop.voor_csp, "icoon-link voor de CSP-meta"


@pytest.mark.parametrize("pagina", PAGINAS, ids=_naam)
def test_de_csp_laat_het_eigen_icoon_toe(pagina):
    delen = {d.split()[0]: d.split()[1:] for d in _kop(pagina).csp.split(";") if d.split()}
    bronnen = delen.get("img-src", delen.get("default-src", []))
    assert "'self'" in bronnen, "de browser blokkeert het favicon op deze pagina"


def test_favicon_ico_heeft_drie_vierkante_maten():
    with Image.open(SITE / "favicon.ico") as ico:
        assert ico.format == "ICO"
        assert ico.info["sizes"] == {(16, 16), (32, 32), (48, 48)}


@pytest.mark.parametrize("naam,maat", PNGS.items())
def test_png_is_vierkant_en_transparant(naam, maat):
    with Image.open(SITE / naam) as beeld:
        assert beeld.format == "PNG" and beeld.size == (maat, maat) and beeld.mode == "RGBA"
        for hoek in [(0, 0), (maat - 1, 0), (0, maat - 1), (maat - 1, maat - 1)]:
            assert beeld.getpixel(hoek)[3] == 0, hoek
        links, boven, rechts, onder = _zichtbaar(beeld)
        # Leesbaar klein: de kop vult het vlak op een paar procent na.
        assert rechts - links >= maat * 0.9


def test_apple_touch_icon_is_180_en_dekkend():
    with Image.open(SITE / APPLE) as beeld:
        assert beeld.format == "PNG" and beeld.size == (180, 180)
        assert beeld.convert("RGBA").getchannel("A").getextrema() == (255, 255)


def test_de_mascotte_is_niet_vervormd_en_niet_opnieuw_getekend():
    bron = Image.open(BRON).convert("RGBA")
    bron = bron.crop(_zichtbaar(bron))
    icoon = Image.open(SITE / "favicon-192.png").convert("RGBA")
    deel = icoon.crop(_zichtbaar(icoon))
    assert deel.width / deel.height == pytest.approx(bron.width / bron.height, rel=0.02)

    verwacht = bron.resize(deel.size, Image.LANCZOS)
    wit = Image.new("RGBA", deel.size, (255, 255, 255, 255))
    verschil = ImageChops.difference(
        Image.alpha_composite(wit, deel).convert("RGB"), Image.alpha_composite(wit, verwacht).convert("RGB")
    )
    assert max(ImageStat.Stat(verschil).mean) < 4


def test_robots_blokkeert_de_iconen_niet():
    robots = SITE / "robots.txt"
    if not robots.exists():
        return  # zonder robots.txt mag alles
    regels = urllib.robotparser.RobotFileParser()
    regels.parse(robots.read_text(encoding="utf-8").splitlines())
    for agent in ("Googlebot", "Googlebot-Image", "*"):
        for naam in BESTANDEN:
            assert regels.can_fetch(agent, f"https://buckybot.app/{naam}"), (agent, naam)
