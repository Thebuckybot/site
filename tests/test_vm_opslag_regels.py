"""De browser, de testserver en de backend zijn het eens over wat er bewaard mag worden (fase 1b, 23-12-2026).

De browser zegt vooraf waarom iets niet bewaard kan worden, en de backend beslist. Lopen die twee uit elkaar, dan blijft er werk liggen
zonder reden, of staat er een reden bij werk dat gewoon mag. Zonder backend naast deze map (../backend, ../bucky-vm/backend of
BUCKY_BACKEND) worden die vergelijkingen overgeslagen. De rekenkant zelf wordt nagespeeld in vm/tests/opslag_sim.mjs, en het netwerk in
opslag_net_sim.mjs.

DRAAIEN:  python -m pytest tests/test_vm_opslag_regels.py -rs
"""
from __future__ import annotations

import ast
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as data  # noqa: E402

SITE = pathlib.Path(__file__).resolve().parent.parent
_PLEKKEN = [os.environ.get("BUCKY_BACKEND"), SITE.parent / "backend", SITE.parent / "bucky-vm" / "backend"]
BACKEND = next((pathlib.Path(p) for p in _PLEKKEN if p and (pathlib.Path(p) / "services" / "vm_storage.py").is_file()), None)
met_backend = pytest.mark.skipif(BACKEND is None, reason="geen backend met de opslag naast deze map (BUCKY_BACKEND)")


def sim(*args, naam="opslag_sim"):
    node = shutil.which("node")
    assert node, "node ontbreekt: dan is niet bewezen dat bewaren geen werk kost"
    r = subprocess.run([node, str(SITE / "vm" / "tests" / f"{naam}.mjs"), *map(str, args)], capture_output=True, text=True, encoding="utf-8",
                       timeout=120 * float(os.environ.get("VM_GEDULD") or 1))          # zie vm_hulp.GEDULD
    assert r.returncode == 0, r.stderr[-2000:]
    return r.stdout


def uit_de_backend(naam):
    """Een vaste waarde bovenin services/vm_storage.py, zonder de backend te starten."""
    for regel in ast.parse((BACKEND / "services" / "vm_storage.py").read_text(encoding="utf-8")).body:
        if isinstance(regel, ast.Assign) and regel.targets[0].id == naam:
            return eval(compile(ast.Expression(regel.value), naam, "eval"), {"__builtins__": {}})  # noqa: S307 - eigen broncode
    raise AssertionError(naam)


def gedeeld():
    return json.loads((BACKEND / "tests" / "data" / "vm_opslag_paden.json").read_text(encoding="utf-8"))


def speel(geval):
    """Een geval uit de gedeelde lijst op de voorbeeldserver."""
    server = data.Wereld()
    kluis, revs, nrs, uit = server.kluis(data.NOVA), [0], {}, []
    kluis.update(sinds="2026-12-24T03:00:00Z", leeftijd=True)
    for v in geval["requests"]:
        nrs[v["tab"]] = nrs.get(v["tab"], 0) + 1
        mee = [{"path": pad, "kind": soort, "rev": revs[gezien], "content": tekst if soort == "text" else None, "original_path": van, "group": groep, "replaces": bool(over)}
               for pad, soort, tekst, gezien, van, groep, over in ([*w, None, None, None][:7] for w in v["changes"])]
        uit.append(server._opslag("POST", "files", {}, {"tab": v["tab"], "nr": nrs[v["tab"]], "rev": kluis["rev"], "changes": mee, "leaving": v["leaving"]}, data.NOVA))
        revs.append(uit[-1][1].get("rev", 0))
    laatst = uit[-1][1]
    return {"status": [s for s, _ in uit], "beside": laatst.get("beside"), "refused": list(laatst.get("refused", {})), "after": {p: [r["kind"], r["content"]] for p, r in kluis["rijen"].items()}}


def uit_de_browser(bestand, patroon):
    return re.search(patroon, (SITE / "vm" / "shell" / bestand).read_text(encoding="utf-8"))[1]


def test_duizenden_handelingen_op_twee_apparaten_kosten_geen_werk():
    with ThreadPoolExecutor(2) as p:
        for uit in p.map(lambda deel: sim(120, deel * 120), range(2)):
            assert int(re.search(r"(\d+) keuzes bij een botsing", uit)[1]) > 20, "zo weinig botsingen: dan meet dit niets"


def test_een_slecht_netwerk_kost_geen_werk():
    """De echte opslag.js, met antwoorden die laat, door elkaar of nooit komen."""
    with ThreadPoolExecutor(3) as p:
        for uit in p.map(lambda deel: sim(150, deel * 150, naam="opslag_net_sim"), range(3)):
            assert "netwerk: 150 reeksen goed" in uit


@met_backend
def test_browser_en_backend_keuren_dezelfde_paden():
    assert json.loads(sim(0, 0, BACKEND / "tests" / "data" / "vm_opslag_paden.json")) == {"goed": [], "fout": [], "ernaast": [], "weg": []}
    # De nagebootste server van de browsertests ook: anders is daar iets groen dat de echte weigert.
    assert [p for p in gedeeld()["good"] if data._keur_pad(p)] == [] and [p for p in gedeeld()["bad"] if not data._keur_pad(p)] == []


@met_backend
def test_een_pagina_die_weggaat_houdt_overal_allebei_de_versies():
    """Wat de echte server hiermee doet, staat in backend/tests/test_vm_opslag_mysql.py. De simulatie zit in de test hierboven."""
    for pad, rijen, plek in gedeeld()["beside"]:
        assert data._vrije_plek(pad, {p: {"kind": soort} for p, soort in rijen}) == plek
    for geval in gedeeld()["leaving"]:
        assert speel(geval) == {"status": [v["status"] for v in geval["requests"]], "beside": geval["beside"], "refused": geval.get("refused", []), "after": geval["after"]}, geval["name"]


@met_backend
def test_de_grenzen_zijn_overal_gelijk():
    grenzen = uit_de_backend("GRENZEN")
    assert data.GRENZEN == grenzen
    assert int(uit_de_browser("vergelijk.js", r"MAX_DIEP = (\d+);")) == grenzen["depth"]
    assert int(uit_de_browser("vergelijk.js", r"MAX_PAD = (\d+);")) == grenzen["path"]
    assert int(uit_de_browser("bestanden.js", r"MAX_NAAM = (\d+);")) == grenzen["name"]


def test_een_andere_tekst_bij_de_keuze_is_een_nieuwe_versie():
    """De backend bewaart met welke tekst iemand akkoord ging. Is deze test rood omdat de tekst veranderde: geef hem een nieuw nummer in
    vm/shell/opslag.js, services/vm_storage.py en tests/vm_preview_data.py, en zet daarna hier de nieuwe vingerafdruk."""
    keuze = (SITE / "vm" / "shell" / "keuze.js").read_text(encoding="utf-8")
    zinnen = re.findall(r'text: "([^"]+)"', keuze[keuze.index("export function maakKeuze"):])
    versie = uit_de_browser("opslag.js", r'TEKSTVERSIE = "([^"]+)";')
    assert versie == data.TEKSTVERSIE and (BACKEND is None or versie == uit_de_backend("TEKSTVERSIE"))
    assert (versie, hashlib.sha256("\n".join(zinnen).encode()).hexdigest()[:16]) == ("2026-12-24", "4fdeab96990ad7c4"), zinnen
