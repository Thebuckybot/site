"""Bewaren in vm.html via de ECHTE backend en een echte database (fase 1b, 23-12-2026).

tests/test_vm_opslag.py praat met een nagebootste server. Hier staat dezelfde pagina voor de echte routes, de toegangslaag en SQL, op een
wegwerp-MySQL op 127.0.0.1:33097 en als databasegebruiker die geen tabel kan veranderen. Nooit productie. Zonder die database worden deze
tests overgeslagen, met de reden erbij; hoe je hem start staat boven in vm_echte_backend.py.

DRAAIEN:  python -m pytest tests/test_vm_opslag_echt.py -rs
"""
from __future__ import annotations

import json
import pathlib
import sys
import urllib.error
import urllib.request

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_echte_backend as veb  # noqa: E402
import vm_preview_data as data  # noqa: E402
import vm_preview_server as vps  # noqa: E402
from test_vm_opslag import lees, schrijf, voet, wacht  # noqa: E402
from vm_hulp import browser, tab  # noqa: E402,F401

TABELLEN = ("vm_profiles", "vm_files", "vm_card_public")


@pytest.fixture(scope="module")
def backend():
    reden = veb.kan()
    if reden:
        pytest.skip(reden)
    b = veb.Backend()
    yield b
    b.stop()
    fouten = [r for r in b.log if "[ERROR]" in r or r.startswith("Traceback")]
    assert fouten == [], "de backend schreef fouten in zijn log"


@pytest.fixture
def als(tab, backend):
    """Een tab waarin dit testaccount is ingelogd, nog voor het slot."""
    def in_(account, **meer):
        t = tab(ingelogd=False, **meer)
        t.stand.echt = backend.adres
        t.ctx.add_cookies([{"name": "bucky_session", "value": account["token"], "url": t.adres, "httpOnly": True, "sameSite": "Lax"}])
        return t
    return in_


def vraag(adres, methode, pad, lichaam=None, token=None):
    """Een verzoek zonder de pagina ertussen, zoals iemand met een eigen programma het zou doen. Geeft (status, antwoord, koppen)."""
    r = urllib.request.Request(adres + pad, method=methode, data=None if lichaam is None else json.dumps(lichaam).encode(),
                               headers={"Content-Type": "application/json", "Origin": "https://buckybot.app", "Cookie": f"bucky_session={token}"})
    try:
        with urllib.request.urlopen(r, timeout=20) as uit:
            return uit.status, json.loads(uit.read()), uit.headers
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read()), e.headers


def in_db(backend, account):
    """pad -> inhoud van wat er van dit account in de tabel staat."""
    return {r["path"]: r["content"] for r in backend.rijen("SELECT path, content FROM vm_files WHERE user_id = %s", int(account["id"]))}


def aantallen(backend, account):
    return [backend.rijen(f"SELECT COUNT(*) AS n FROM {t} WHERE user_id = %s", int(account["id"]))[0]["n"] for t in TABELLEN]


# --------------------------------------------------------------------------- #
# De testserver liegt niet
# --------------------------------------------------------------------------- #
def _tekst(pad, inhoud="x", rev=0):
    return {"path": pad, "kind": "text", "content": inhoud, "executable": False, "rev": rev}


_KEUZE = {"save": True, "text_version": data.TEKSTVERSIE, "age_16": True}
STAPPEN = [
    ("GET", "storage", None, 200), ("GET", "files", None, 403), ("GET", "settings", None, 200),
    ("PUT", "storage", {**_KEUZE, "text_version": "old"}, 409), ("PUT", "storage", {**_KEUZE, "age_16": False}, 403), ("PUT", "storage", _KEUZE, 200),
    ("POST", "files", {"changes": [_tekst("~/a.txt", "een\u00e9n"), {"path": "~/m", "kind": "dir", "content": "", "executable": False, "rev": 0}, {"path": "~/mission.txt", "kind": "gone", "content": "", "executable": False, "rev": 0}]}, 200),
    ("GET", "files", None, 200), ("GET", "storage", None, 200),
    ("POST", "files", {"changes": [_tekst("~/a.txt", "twee"), _tekst("~/c.txt")]}, 409),
    ("POST", "files", {"nr": 1, "changes": [_tekst("~/te laat.txt")]}, 409), ("POST", "files", {"nr": None, "changes": [_tekst("~/zonder nummer.txt")]}, 400),
    ("POST", "files", {"rev": 1, "changes": [_tekst("~/van voor de keuze.txt")]}, 409), ("POST", "files", {"rev": None, "changes": [_tekst("~/zonder stand.txt")]}, 400),
    ("POST", "files", {"changes": [{"path": "~/weg.txt", "kind": None, "rev": 7}]}, 200),
    # Een ander apparaat bewaart ertussendoor: ook dan is een oud verzoek van deze pagina te laat.
    ("POST", "files", {"tab": "telefoon1", "nr": 1, "changes": [{"path": "~/weg.txt", "kind": None, "rev": 7}]}, 200),
    ("POST", "files", {"nr": 2, "changes": [_tekst("~/te laat.txt")]}, 409),
    ("POST", "files", {"changes": [_tekst("~/s.txt", "-----BEGIN PRIVATE KEY-----")]}, 400),
    ("POST", "files", {"changes": [_tekst(f"~/m/{i}.txt") for i in range(100)]}, 413),
    ("POST", "files", {"changes": [{"path": f"~/m{i}", "kind": "dir", "content": "", "executable": False, "rev": 0} for i in range(40)]}, 413),
    ("PATCH", "settings", {"set": {"personalisation.mode": "light"}}, 200), ("GET", "settings", None, 200), ("PATCH", "settings", {"set": {"personalisation.mode": "dark"}}, 200),
    ("GET", "storage/export", None, 200), ("DELETE", "storage", None, 200), ("GET", "storage", None, 200), ("POST", "files", {"changes": [_tekst("~/a.txt")]}, 403)]


def test_de_testserver_antwoordt_zoals_de_echte_backend(backend):
    """De browsertests draaien tegen een nagebootste opslag. Dat bewijst alleen iets als die hetzelfde zegt: status, code, tekst en vorm."""
    def kaal(x, sleutel=None):
        if sleutel in ("since", "updated_at", "rev"):
            return type(x).__name__
        if isinstance(x, dict):
            return {k: kaal(v, k) for k, v in x.items()}
        return sorted((kaal(v) for v in x), key=lambda v: json.dumps(v, sort_keys=True)) if isinstance(x, list) else x

    echt = backend.account("vergelijk")
    srv, _stand, nep = vps.start(vlag=True, altijd_ingelogd=True)
    try:
        for nr, (methode, pad, lichaam, status) in enumerate(STAPPEN, 1):
            if "changes" in (lichaam or {}):
                lichaam = {"tab": "vergelijk", "nr": nr, "rev": 2 ** 40, **lichaam}
            a = vraag(backend.adres, methode, f"/api/vm/{pad}?user_id={echt['id']}", lichaam, echt["token"])
            b = vraag(nep, methode, f"/api/vm/{pad}?user_id={data.OPERATOR['id']}", lichaam)
            assert a[0] == b[0] == status, (methode, pad, a[:2], b[:2])
            if pad == "storage/export":
                assert set(a[1]) == set(b[1])
            else:
                assert kaal(a[1]) == kaal(b[1]), (methode, pad)
        a = vraag(backend.adres, "GET", f"/api/vm/files?user_id={data.NOVA['id']}", None, echt["token"])
        b = vraag(nep, "GET", f"/api/vm/files?user_id={data.NOVA['id']}")
        assert a[:2] == b[:2] and a[0] == 400 and "code" not in a[1], "aan dit antwoord ziet de browser dat er iemand anders is ingelogd"
    finally:
        srv.shutdown()
        srv.server_close()


# --------------------------------------------------------------------------- #
# De hele weg
# --------------------------------------------------------------------------- #
def test_bewaren_en_herladen_en_een_ander_komt_er_niet_bij(als, backend):
    mara, joris = backend.account("mara"), backend.account("joris")
    a = als(mara)
    a.bewaar()
    schrijf(a, "~/ports.txt", "22, 80, 443")
    a.term("mkdir ~/work", "rm ~/mission.txt", "echo 'print(1)' > ~/work/run.py")
    a.app("Settings").get_by_role("radio", name="Light").check()
    wacht(a, lambda: "~/work/run.py" in in_db(backend, mara) and "Saved." in voet(a).inner_text())
    assert in_db(backend, mara) == {"~/ports.txt": "22, 80, 443\n", "~/work": "", "~/work/run.py": "print(1)\n", "~/mission.txt": ""}
    keuze = backend.rijen("SELECT consent_version, consent_at IS NOT NULL AS wanneer, age_declared_at IS NOT NULL AS leeftijd FROM vm_profiles WHERE user_id = %s", int(mara["id"]))
    assert keuze == [{"consent_version": data.TEKSTVERSIE, "wanneer": 1, "leeftijd": 1}]
    a.binnen()
    a.app("Terminal")
    assert lees(a, "~/ports.txt") == "22, 80, 443" and "No such file" in a.term("cat ~/mission.txt")
    assert a.pg.locator("html").get_attribute("data-thema") == "licht"

    b = als(joris, breedte=390, hoogte=844, touch=True)
    b.bewaar()
    b.app("Terminal")
    assert "ports.txt" not in b.term("ls -R ~")
    # Met een eigen programma, met zijn eigen sessie: haar nummer in de vraag of in de body komt er niet door.
    for methode, pad, lichaam in (("GET", "files", None), ("GET", "storage/export", None), ("DELETE", "storage", None), ("POST", "files", {"tab": "vanjoris", "nr": 1, "rev": 2 ** 40, "changes": [_tekst("~/a.txt")]}), ("PATCH", "settings", {"set": {}})):
        assert vraag(backend.adres, methode, f"/api/vm/{pad}?user_id={mara['id']}", lichaam, joris["token"])[0] == 400, (methode, pad)
        if lichaam:
            assert vraag(backend.adres, methode, f"/api/vm/{pad}", {**lichaam, "user_id": mara["id"]}, joris["token"])[0] == 400, (methode, pad)
        assert vraag(backend.adres, methode, f"/api/vm/{pad}", lichaam, "geen-sessie")[0] == 401
    status, zijn, koppen = vraag(backend.adres, "GET", "/api/vm/files", None, joris["token"])
    assert (status, zijn["files"]) == (200, []) and "no-store" in koppen["Cache-Control"]
    assert len(in_db(backend, mara)) == 4 and in_db(backend, joris) == {}


def test_twee_apparaten_tegelijk(als, backend):
    mara = backend.account("mara2")
    laptop, telefoon = als(mara), als(mara, breedte=390, hoogte=844, touch=True)
    laptop.bewaar()
    schrijf(laptop, "~/plan.txt", "samen")
    wacht(laptop, lambda: in_db(backend, mara))
    telefoon.binnen()
    schrijf(telefoon, "~/plan.txt", "van de telefoon")
    wacht(telefoon, lambda: in_db(backend, mara)["~/plan.txt"] == "van de telefoon\n")
    schrijf(laptop, "~/plan.txt", "van de laptop")
    balk = laptop.pg.locator(".os-botsing")
    balk.wait_for()
    assert in_db(backend, mara)["~/plan.txt"] == "van de telefoon\n"
    balk.get_by_role("button", name="Keep mine").click()
    wacht(laptop, lambda: in_db(backend, mara)["~/plan.txt"] == "van de laptop\n")


def test_downloaden_en_wissen_terwijl_er_nog_een_tab_openstaat(als, backend):
    mara = backend.account("mara3")
    t, ander = als(mara), als(mara)
    t.bewaar()
    schrijf(t, "~/a.txt", "van mij")
    wacht(t, lambda: in_db(backend, mara))
    ander.binnen()
    settings = t.app("Settings")
    with t.pg.expect_download() as d:
        settings.get_by_role("button", name="Download my VM data").click()
    alles = json.loads(pathlib.Path(d.value.path()).read_text(encoding="utf-8"))
    assert [(f["path"], f["content"]) for f in alles["files"]] == [("~/a.txt", "van mij\n")] and alles["saving"]["text_version"] == data.TEKSTVERSIE
    assert aantallen(backend, mara) == [1, 1, 0]
    settings.get_by_role("button", name="Delete my VM data").click()
    settings.get_by_role("button", name="Delete it all").click()
    t.pg.get_by_text("Your VM data is deleted. You are a guest now.").wait_for()
    assert aantallen(backend, mara) == [0, 0, 0]
    schrijf(ander, "~/b.txt", "te laat")
    ander.pg.get_by_text("Your saved data was deleted on another device.").wait_for()
    assert aantallen(backend, mara) == [0, 0, 0]
