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
from test_vm_opslag import APPARAAT, lees, schrijf, voet, wacht  # noqa: E402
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
    """pad -> inhoud van wat er van dit account in de tabel staat, op zijn eigen plek."""
    return {r["path"]: r["content"] for r in backend.rijen("SELECT path, content FROM vm_files WHERE user_id = %s AND path NOT LIKE 'trash/%%'", int(account["id"]))}


def in_de_bak(backend, account):
    """Wat er van dit account in de prullenbak ligt: (waar het stond, soort, inhoud), van oud naar nieuw."""
    return [(r["original_path"], r["kind"], r["content"]) for r in backend.rijen("SELECT original_path, kind, content FROM vm_files WHERE user_id = %s AND path LIKE 'trash/%%' ORDER BY trashed_at, path", int(account["id"]))]


def aantallen(backend, account):
    return [backend.rijen(f"SELECT COUNT(*) AS n FROM {t} WHERE user_id = %s", int(account["id"]))[0]["n"] for t in TABELLEN]


# --------------------------------------------------------------------------- #
# De testserver liegt niet
# --------------------------------------------------------------------------- #
def _tekst(pad, inhoud="x", rev=0):
    return {"path": pad, "kind": "text", "content": inhoud, "executable": False, "rev": rev}


def _weg(pad, van=None, soort="text", inhoud="", rev=0):
    """Een rij in de prullenbak; `van` is waar het stond."""
    return {**_tekst(pad, inhoud, rev), "kind": soort, **({"original_path": van} if van else {})}


_KEUZE = {"save": True, "text_version": data.TEKSTVERSIE, "age_16": True}
STAPPEN = [
    ("GET", "storage", None, 200), ("GET", "files", None, 403), ("GET", "settings", None, 200),
    ("PUT", "storage", {**_KEUZE, "text_version": "old"}, 409), ("PUT", "storage", {**_KEUZE, "age_16": False}, 403), ("PUT", "storage", _KEUZE, 200),
    ("POST", "files", {"changes": [_tekst("~/a.txt", "een\u00e9n"), {"path": "~/m", "kind": "dir", "content": "", "executable": False, "rev": 0}, {"path": "~/mission.txt", "kind": "gone", "content": "", "executable": False, "rev": 0}]}, 200),
    ("GET", "files", None, 200), ("GET", "storage", None, 200),
    ("POST", "files", {"changes": [_tekst("~/a.txt", "twee"), _tekst("~/c.txt")]}, 409),
    # Een tab die weggaat: wat botst komt ernaast. Een getal of een woord is geen ja.
    ("POST", "files", {"tab": "telefoon2", "leaving": True, "changes": [_tekst("~/a.txt", "twee"), _tekst("~/c.txt"), {"path": "~/m", "kind": None, "rev": 1}]}, 200), ("GET", "files", None, 200),
    ("POST", "files", {"tab": "telefoon3", "leaving": True, "changes": [_tekst("~/a.txt", "een\u00e9n")]}, 200),
    ("POST", "files", {"leaving": 1, "changes": [_tekst("~/a.txt", "twee")]}, 400), ("POST", "files", {"leaving": None, "changes": [_tekst("~/a.txt", "twee")]}, 400),
    ("POST", "files", {"nr": 1, "changes": [_tekst("~/te laat.txt")]}, 409), ("POST", "files", {"nr": None, "changes": [_tekst("~/zonder nummer.txt")]}, 400),
    ("POST", "files", {"rev": 1, "changes": [_tekst("~/van voor de keuze.txt")]}, 409), ("POST", "files", {"rev": None, "changes": [_tekst("~/zonder stand.txt")]}, 400),
    ("POST", "files", {"changes": [{"path": "~/weg.txt", "kind": None, "rev": 7}]}, 200),
    # Een ander apparaat bewaart ertussendoor: ook dan is een oud verzoek van deze pagina te laat.
    ("POST", "files", {"tab": "telefoon1", "nr": 1, "changes": [{"path": "~/weg.txt", "kind": None, "rev": 7}]}, 200),
    ("POST", "files", {"nr": 2, "changes": [_tekst("~/te laat.txt")]}, 409),
    ("POST", "files", {"changes": [_tekst("~/s.txt", "-----BEGIN PRIVATE KEY-----")]}, 400),
    ("POST", "files", {"changes": [_tekst(f"~/m/{i}.txt") for i in range(100)]}, 413),
    ("POST", "files", {"changes": [{"path": f"~/m{i}", "kind": "dir", "content": "", "executable": False, "rev": 0} for i in range(40)]}, 413),
    # De prullenbak: een bestand, een beginbestand en een map met iets erin. Daarna wat niet mag.
    ("POST", "files", {"changes": [_weg("trash/aaaaaaaa", "~/z.txt", inhoud="weg\u00e9"), _weg("trash/aaaaaaab", "~/readme.txt", "start"), _weg("trash/aaaaaaac", "/projects/w", "dir"), _weg("trash/aaaaaaac/in.txt", inhoud="binnen")]}, 200),
    ("GET", "files", None, 200), ("GET", "storage", None, 200),
    *[("POST", "files", {"changes": [w]}, 400) for w in (
        _weg("trash/aaaaaaad"), _weg("trash/aaaaaaad", "/system/x"), _weg("trash/aaaaaaad", "~/../x"), _weg("trash/aaaaaaad", "trash/aaaaaaaa"), _weg("trash/aaaaaaad", "~/x", "gone"),
        _weg("trash/AAAAAAAD", "~/x"), _weg("trash/kort", "~/x"), _weg("trash", "~/x"), _weg("trash/aaaaaaaa/../x"), _weg("trash/aaaaaaac/x.txt", "~/x"), _weg("~/x", soort="start"), _weg("~/x", "~/y"))],
    ("POST", "files", {"changes": [_weg("trash/aaaaaaaa", "~/z.txt", inhoud="anders")]}, 409), ("POST", "files", {"changes": [_weg("trash/aaaaaaaa/x")]}, 409),
    ("POST", "files", {"changes": [{"path": "trash/zzzzzzzz", "kind": None, "rev": 7}]}, 200),
    ("PATCH", "settings", {"set": {"files.pins": ["~/m", "/projects"]}}, 200), ("PATCH", "settings", {"set": {"files.pins": []}}, 200),
    ("PATCH", "settings", {"set": {"personalisation.mode": "light"}}, 200), ("GET", "settings", None, 200), ("PATCH", "settings", {"set": {"personalisation.mode": "dark"}}, 200),
    ("GET", "storage/export", None, 200), ("DELETE", "storage", None, 200), ("GET", "storage", None, 200), ("POST", "files", {"changes": [_tekst("~/a.txt")]}, 403)]


def test_de_testserver_antwoordt_zoals_de_echte_backend(backend):
    """De browsertests draaien tegen een nagebootste opslag. Dat bewijst alleen iets als die hetzelfde zegt: status, code, tekst en vorm."""
    def kaal(x, sleutel=None):
        if sleutel in ("since", "updated_at", "trashed_at", "rev"):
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
    a.settings("personalisation").get_by_role("radio", name="Light").check()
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


def test_instellingen_en_terugzetten_met_de_echte_route(als, backend):
    """Stap 1d: de keuze komt door de echte keuring, en "Reset desktop settings" haalt alleen de eigen keuzes weg."""
    mara, joris = backend.account("mara3"), backend.account("joris3")
    a, b = als(mara), als(joris)
    kies = lambda wie: vraag(backend.adres, "GET", "/api/vm/settings", None, wie["token"])[1]["s"]
    for t, accent, achtergrond in ((a, "Teal", "Nebula"), (b, "Violet", "Ember")):
        t.bewaar()
        win = t.settings("personalisation")
        win.get_by_role("radio", name=accent).check()
        win.locator('[data-rij="wallpaper"]').get_by_role("radio", name=achtergrond, exact=True).check()
        wacht(t, lambda: kies(mara if t is a else joris).get("personalisation.accent") == accent.lower())
    a.binnen()
    wacht(a, lambda: a.pg.locator("#os").get_attribute("data-wp") == "nebula")
    a.settings("network").get_by_role("button", name="Reset desktop settings").click()
    wacht(a, lambda: kies(mara) == {})
    assert a.pg.locator("#os").get_attribute("data-wp") == "crystal"
    assert (kies(joris)["personalisation.accent"], kies(joris)["personalisation.wallpaper"]) == ("violet", "ember")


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
    # Nu gaat de laptop dicht voor hij weet dat de telefoon er weer iets in zette. Dan is er niemand om te kiezen, en blijven ze allebei.
    telefoon.binnen()
    schrijf(telefoon, "~/plan.txt", "nog eens de telefoon")
    wacht(telefoon, lambda: in_db(backend, mara)["~/plan.txt"] == "nog eens de telefoon\n")
    schrijf(laptop, "~/los.txt", "eerst dit")
    wacht(laptop, lambda: "~/los.txt" in in_db(backend, mara))
    schrijf(laptop, "~/plan.txt", "vlak voor het sluiten")
    laptop.pg.goto("about:blank")
    wacht(telefoon, lambda: in_db(backend, mara).get("~/plan (2).txt") == "vlak voor het sluiten\n")
    assert in_db(backend, mara)["~/plan.txt"] == "nog eens de telefoon\n"


def test_de_prullenbak_en_vastgezette_mappen_via_de_echte_server(als, backend):
    """Weggooien, herladen, terugzetten en voorgoed wissen. Wie zelf een verzoek maakt met het nummer van een ander, raakt alleen zichzelf."""
    mara, joris = backend.account("mara5"), backend.account("joris5")
    a = als(mara)
    a.bewaar()
    schrijf(a, "~/plan.txt", "van mara")
    a.term("mkdir ~/w/diep", "echo binnen > ~/w/diep/b.txt", "chmod +x ~/w/diep/b.txt")
    win = a.app("Files")
    win.get_by_role("button", name="More for w").click()
    a.pg.get_by_role("menuitem", name="Pin to sidebar").click()
    a.app("Terminal")
    a.term("rm ~/plan.txt ~/mission.txt", "rm -r ~/w")
    wacht(a, lambda: len(in_de_bak(backend, mara)) == 5 and "Saved." in voet(a).inner_text())
    assert in_db(backend, mara) == {"~/mission.txt": ""}
    assert sorted(in_de_bak(backend, mara), key=str) == sorted([("~/plan.txt", "text", "van mara\n"), ("~/mission.txt", "start", ""), ("~/w", "dir", ""), (None, "dir", ""), (None, "text", "binnen\n")], key=str)
    rijen = lambda wie: backend.rijen("SELECT path, rev, trashed_at IS NOT NULL AS weg, TIMESTAMPDIFF(MINUTE, trashed_at, UTC_TIMESTAMP()) AS oud FROM vm_files WHERE user_id = %s ORDER BY path", int(wie["id"]))
    van_mara = rijen(mara)
    assert all(r["weg"] == int(r["path"].startswith("trash/")) and (r["oud"] in (0, 1) or not r["weg"]) for r in van_mara), "de tijd komt van de server"

    # Joris kent haar nummers en maakt zelf verzoeken.
    b = als(joris)
    b.bewaar()
    ding = next(r["path"] for r in van_mara if r["path"].startswith("trash/") and r["path"].count("/") == 1)
    stuur = lambda nr, *w: vraag(backend.adres, "POST", "/api/vm/files", {"tab": "vanjoris", "nr": nr, "rev": 2 ** 40, "changes": list(w)}, joris["token"])[0]
    assert stuur(1, {"path": ding, "kind": None, "rev": van_mara[0]["rev"]}) in (200, 409)
    assert stuur(2, {**_tekst(ding), "original_path": "~/gepikt.txt", "trashed_at": "2020-01-01T00:00:00Z"}) in (200, 400)
    for nr, (pad, oud) in enumerate((("trash/../x", "~/a"), ("trash/aaaaaaaa/../b", None), ("trash/AAAAAAAA", "~/a"), ("trash", "~/a"), ("trash/aaaaaaab", "/system/x"), ("trash/aaaaaaab", "~/../x"), ("trash/aaaaaaab", "trash/aaaaaaaa"), ("trash/aaaaaaab", None), ("~/a.txt", "~/b.txt")), 3):
        assert stuur(nr, {**_tekst(pad), **({"original_path": oud} if oud else {})}) == 400, (pad, oud)
    assert rijen(mara) == van_mara, "bij Mara is niets veranderd"
    assert all(r["path"] == ding and r["oud"] in (0, 1) for r in rijen(joris) if r["weg"]), "en bij Joris staat hooguit dat ene ding, met de tijd van de server"

    # Na herladen ligt alles er nog. De map komt heel terug, met wat eraan ingesteld was, en is weer vastgezet.
    a.binnen()
    win = a.app("Files")
    plekken = win.get_by_role("navigation", name="Places")
    assert plekken.get_by_role("heading", name="Pinned").count() == 0
    plekken.get_by_role("button", name="Trash").click()
    rij = lambda n: win.locator(".os-files-rij", has=a.pg.get_by_role("button", name=n, exact=True))
    rij("w").click()
    win.get_by_role("button", name="Restore", exact=True).first.click()
    wacht(a, lambda: in_db(backend, mara) == {"~/mission.txt": "", "~/w": "", "~/w/diep": "", "~/w/diep/b.txt": "binnen\n"})
    assert backend.rijen("SELECT executable FROM vm_files WHERE user_id = %s AND path = '~/w/diep/b.txt'", int(mara["id"])) == [{"executable": 1}]
    assert plekken.get_by_role("heading", name="Pinned").count() == 1
    win.get_by_role("button", name="Empty Trash").click()
    a.pg.get_by_role("alertdialog").get_by_role("button", name="Empty Trash").click()
    wacht(a, lambda: in_de_bak(backend, mara) == [] and "Saved." in voet(a).inner_text())


def test_downloaden_en_wissen_terwijl_er_nog_een_tab_openstaat(als, backend):
    mara = backend.account("mara3")
    t, ander = als(mara), als(mara)
    t.mag_even = ander.mag_even = {APPARAAT}
    t.bewaar()
    schrijf(t, "~/a.txt", "van mij")
    wacht(t, lambda: in_db(backend, mara))
    ander.binnen()
    settings = t.settings("network")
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
