"""De golven van de v3-voorpagina staan twee keer in het project: als vaste paden in
v3/index.html (voor wie geen JavaScript heeft, of "minder beweging" kiest) en als
berekening in v3/js/golven.js (die v3.js elke frame opnieuw tekent). Deze test
draait de berekening op t = 0 en vergelijkt met de HTML, zodat de twee niet uit elkaar lopen.

Na een wijziging in golven.js: `python tests/test_v3_golven.py --schrijf` zet de nieuwe
paden in de HTML. Zonder Node slaat de test zichzelf over."""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
HTML = ROOT / "v3" / "index.html"
COMPONENTEN = ROOT / "tests" / "v3_componenten.html"   # dezelfde voet, dus ook dezelfde voetgolf
GOLVEN_JS = ROOT / "v3" / "js" / "golven.js"

NODE = shutil.which("node")

SCRIPT = """
import(process.argv[1]).then((m) => {
  const uit = {};
  for (const naam of m.GOLF_NAMEN) uit[naam] = m.golfPaden(naam, 0);
  console.log(JSON.stringify(uit));
});
"""


def _berekend():
    res = subprocess.run([NODE, "-e", SCRIPT, GOLVEN_JS.as_uri()], capture_output=True, text=True, check=True, timeout=30)
    return json.loads(res.stdout)


def _blok(html, naam):
    m = re.search(r'<svg class="wave[^"]*" data-wave="%s".*?</svg>' % re.escape(naam), html, re.S)
    assert m, "geen golf %s in v3/index.html" % naam
    return m


def _paden_in_html(html, naam):
    blok = _blok(html, naam).group(0)
    return {k: d for k, d in re.findall(r'<path class="w-([a-z]+)"[^>]*? d="([^"]*)"', blok)}


def schrijf(bestand=HTML, namen=("hero", "stats", "foot")):
    html = bestand.read_text(encoding="utf-8")
    for naam, paden in _berekend().items():
        if naam not in namen:
            continue
        blok = _blok(html, naam)
        nieuw = blok.group(0)
        for klasse, d in paden.items():
            nieuw, n = re.subn(r'(<path class="w-%s"[^>]*? d=")[^"]*(")' % klasse, lambda m: m.group(1) + d + m.group(2), nieuw)
            assert n == 1, "pad w-%s ontbreekt in golf %s" % (klasse, naam)
        html = html[: blok.start()] + nieuw + html[blok.end():]
    bestand.write_text(html, encoding="utf-8")


@pytest.mark.skipif(NODE is None, reason="Node ontbreekt")
def test_vaste_golfpaden_kloppen_met_golven_js():
    html = HTML.read_text(encoding="utf-8")
    for naam, paden in _berekend().items():
        in_html = _paden_in_html(html, naam)
        assert set(in_html) == set(paden), "golf %s: andere lagen dan golven.js" % naam
        for klasse, d in paden.items():
            assert in_html[klasse] == d, "golf %s, laag %s: draai `python tests/test_v3_golven.py --schrijf`" % (naam, klasse)


def test_elke_golf_heeft_een_vast_pad():
    html = HTML.read_text(encoding="utf-8")
    for naam in ("hero", "stats", "foot"):
        for klasse, d in _paden_in_html(html, naam).items():
            assert d.startswith("M"), "golf %s, laag %s heeft geen vast pad voor wie geen JavaScript heeft" % (naam, klasse)


if __name__ == "__main__":
    if "--schrijf" in sys.argv:
        schrijf()
        schrijf(COMPONENTEN, ("foot",))
        print("v3/index.html en tests/v3_componenten.html bijgewerkt")
    else:
        sys.exit(pytest.main([__file__, "-q"]))
