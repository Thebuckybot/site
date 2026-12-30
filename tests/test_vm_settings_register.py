"""De browserkant van het instellingenregister keurt precies hetzelfde als de server (stap S-0, 23-12-2026).

Het register, de gevallen en de controle in Python staan in de backend. Hier krijgt vm/settings/register.js dezelfde gevallen, en daarna een
paar duizend willekeurige waarden die ook de Python-kant beoordeelt. Eén verschil is een waarde die je kunt kiezen en die de server weigert,
of andersom. Zonder backend naast deze map (../backend, ../bucky-vm/backend of BUCKY_BACKEND) wordt dit overgeslagen.

DRAAIEN:  python -m pytest tests/test_vm_settings_register.py -rs
"""
from __future__ import annotations

import importlib.util
import json
import os
import pathlib
import random
import shutil
import subprocess

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
_PLEKKEN = [os.environ.get("BUCKY_BACKEND"), SITE.parent / "backend", SITE.parent / "bucky-vm" / "backend"]
BACKEND = next((pathlib.Path(p) for p in _PLEKKEN if p and (pathlib.Path(p) / "data" / "vm_settings_register.json").is_file()), None)
pytestmark = [pytest.mark.skipif(BACKEND is None, reason="geen backend met het register naast deze map (BUCKY_BACKEND)"),
              pytest.mark.skipif(shutil.which("node") is None, reason="node ontbreekt")]


@pytest.fixture(scope="module")
def server():
    """backend/services/vm_settings.py, los geladen: het gebruikt alleen de standaardbibliotheek."""
    spec = importlib.util.spec_from_file_location("vm_settings_server", BACKEND / "services" / "vm_settings.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def browser_zegt(tmp_path_factory):
    def vraag(paren):
        pad = tmp_path_factory.mktemp("register") / "waarden.json"
        pad.write_text(json.dumps(paren), encoding="utf-8")
        r = subprocess.run(["node", str(SITE / "vm" / "tests" / "settings_register.mjs"), str(BACKEND / "data" / "vm_settings_register.json"), str(pad)],
                           capture_output=True, text=True, encoding="utf-8", timeout=60)
        assert r.returncode == 0, r.stderr
        return json.loads(r.stdout)
    return vraag


def test_de_afgesproken_gevallen(browser_zegt):
    gevallen = json.loads((BACKEND / "tests" / "data" / "vm_settings_gevallen.json").read_text(encoding="utf-8"))
    uit = browser_zegt([[g["key"], g["value"]] for g in gevallen])
    anders = [(g, u) for g, u in zip(gevallen, uit["uit"], strict=True) if u != ([g["stored"]] if "stored" in g else [])]
    assert anders == []
    assert len(uit["sleutels"]) == 29 and uit["zones_onbekend"] == [], "de browser kent een tijdzone uit de lijst niet"


def test_wat_files_onthoudt_staat_precies_zo_in_het_register(server):
    """Files kent zijn weergaven en volgordes zelf (vm/shell/files/soorten.js). Wat daar bij komt of anders heet, hoort ook hier."""
    bron = "import('./vm/shell/files/soorten.js').then((s) => console.log(JSON.stringify([s.VORMEN.map(([v]) => v), s.VOLGORDES])))"
    r = subprocess.run(["node", "-e", bron], cwd=SITE, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr
    reg = server.register()
    vormen, volgordes = json.loads(r.stdout)
    for sleutel, keuzes in (("files.view", vormen), ("files.sort", volgordes)):
        assert sorted(reg[sleutel]["range"]) == sorted(keuzes) and reg[sleutel]["default"] == keuzes[0] and reg[sleutel]["scope"] == "device", sleutel
    assert reg["files.preview"]["default"] is True and reg["files.preview"]["scope"] == "device"
    # Vastgezette mappen horen bij het account: op een gedeelde computer ziet de volgende speler ze dan niet.
    pins = (SITE / "vm" / "shell" / "vastgezet.js").read_text(encoding="utf-8")
    assert reg["files.pins"]["scope"] == "account" and f'export const MAX_PINS = {reg["files.pins"]["range"]["max"]};' in pins and '"files.pins"' in pins


def test_browser_en_server_zijn_het_over_duizenden_waarden_eens(browser_zegt, server):
    rnd = random.Random(20261223)
    reg = server.register()
    ruw = json.loads(server.PAD.read_text(encoding="utf-8"))
    woorden = [str(x["id"] if isinstance(x, dict) else x) for lijst in ruw["lists"].values() for x in lijst]
    woorden += 6 * [w for s in reg.values() if s["type"] == ["enum"] and s["key"] != "system.timezone" for w in s["range"]]
    hexen = "0123456789abcdefABCDEF"

    def kleur():
        return "#" + "".join(rnd.choice(hexen) for _ in range(rnd.choice([6] * 6 + [5, 7])))

    def map_():
        namen = ["a", "work", "caf\u00e9", "\U0001f600", ".", "..", "...", "", "a b", "x\\y", "n" * 64, "n" * 65, "a\n", "\u009f", "-", "~"]
        return rnd.choice(["~/", "~/", "/", "", "~"]) + "/".join(rnd.choices(namen, weights=[6, 6, 4, 4] + [1] * 12, k=rnd.choice([1, 1, 2, 3, 8, 9])))

    def waarde(sleutel):
        if sleutel == "files.pins" and rnd.random() < .9:
            return [map_() for _ in range(rnd.choice([0, 1, 1, 1, 2, 2, 3, 10, 11]))]
        k = rnd.randrange(12)
        eigen = reg[sleutel]["range"]
        if isinstance(eigen, list) and rnd.random() < .1:     # bij toeval is een goede waarde zeldzaam, en elke sleutel erbij maakt hem zeldzamer
            w = rnd.choice(eigen)
        elif k < 3:
            w = rnd.choice(woorden)
        elif k == 3:
            w = f"{rnd.choice(ruw['lists']['adjective'])}-{rnd.choice(ruw['lists']['noun'])}"
        elif k == 4:
            w = rnd.choice(["", "c:", "g:"]) + kleur()
        elif k == 5:
            w = f"{rnd.choice(['', 'g:', 'g:', 'g:'])}{kleur()},{kleur()},{rnd.choice([0, 45, 90, 180, 315, 360, 30, '045', ' 90', ''])}"
        else:
            return rnd.choice([True, False, None, 0, 1, 59, 60, 61, 80.0, 80.5, 99, 100, 101, -1, -0.0, 1e21, 2 ** 53, "", " ", [], {}, ["dark"], {"id": "crystal"}, rnd.randint(-5, 130), rnd.uniform(-5, 130)])
        if rnd.random() < .2:                             # één teken eraf, erbij of anders: precies waar twee controles uit elkaar lopen
            p = rnd.randrange(len(w) + 1)
            w = w[:p] + rnd.choice(["", "\n", " ", "\u0000", "\u0661", "\u00e9", "\U0001f600", "K", "-", ",", "#"]) + w[p + rnd.randrange(2):]
        return w

    paren = [[sleutel, waarde(sleutel)] for sleutel in rnd.choices(list(reg), k=20000)]

    def server_zegt(k, v):
        try:
            return [server.controleer(k, v)]
        except server.OngeldigeInstelling:
            return []
    hier = [server_zegt(k, v) for k, v in paren]
    daar = browser_zegt(paren)["uit"]
    verschil = [(p, a, b) for p, a, b in zip(paren, hier, daar, strict=True) if json.dumps(a) != json.dumps(b)]
    assert verschil == []
    goed = {k for (k, _), u in zip(paren, hier, strict=True) if u}
    assert goed == set(reg) and 500 < sum(map(bool, hier)) < 19000, "de steekproef raakt elke sleutel, met goede en foute waarden"
