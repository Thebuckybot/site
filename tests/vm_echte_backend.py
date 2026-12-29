"""De ECHTE backend voor de tests van mail en opslag in de VM, op een eigen wegwerp-MySQL (fase 1a2 en 1b, 23-12-2026).

Hier draait `create_app()` uit een backendwerkboom: de echte routes, toegangslaag, limieten,
versleuteling en SQL. Wat hier NOOIT gebeurt:

  * een verbinding met een andere database dan 127.0.0.1:33097 (elke andere host of poort gooit een fout);
  * echte instellingen gebruiken: ligt er een .env bij de backend of in een map erboven, dan start dit niet
    (er wordt alleen gekeken of het bestand bestaat, nooit erin). Alle waarden hieronder zijn verzonnen;
  * een verbinding naar buiten. Ook niet naar Discord: "wie ben je" komt uit de testaccounts hieronder.

De backend zelf werkt als een databasegebruiker die alleen mag lezen, toevoegen, wijzigen en weghalen, zoals op de server: hij kan geen
tabel maken of veranderen. De vlag `vm_pagina` staat alleen in dit proces aan; in de repo blijft hij uit.

De database start je zelf (zie `KAN` voor waarom een test wordt overgeslagen):
  mysqld --no-defaults --initialize-insecure --datadir=<lege map>
  mysqld --no-defaults --datadir=<die map> --port=33097 --bind-address=127.0.0.1 --mysqlx=OFF --skip-log-bin --default-time-zone=+01:00

De tijdzone is met opzet niet UTC: de MySQL op de server staat op Europe/Amsterdam.

Als script is dit de server zelf; de test praat ermee via stdin en stdout, een JSON-regel per opdracht.
Sluit stdin, dan ruimt hij zijn schema op en stopt. Zo blijft er nooit een proces achter.
"""
from __future__ import annotations

import json
import os
import pathlib
import secrets
import socket
import subprocess
import sys
import threading

POORT = 33097
HIER = pathlib.Path(__file__).resolve().parent
BACKEND = pathlib.Path(os.environ.get("BUCKY_BACKEND") or HIER.parent.parent / "bucky-vm" / "backend")


def kan() -> str | None:
    """Waarom dit hier niet kan draaien, of None als het kan."""
    if not (BACKEND / "api" / "mail.py").is_file():
        return f"geen backend in {BACKEND} (zet BUCKY_BACKEND)"
    if any((m / ".env").exists() for m in (BACKEND, *BACKEND.parents)):
        return "er ligt een .env bij deze backend: gebruik een kale werkboom, geen checkout met echte instellingen"
    with socket.socket() as s:
        s.settimeout(1)
        if s.connect_ex(("127.0.0.1", POORT)):
            return f"geen wegwerp-MySQL op 127.0.0.1:{POORT} (zie tests/vm_echte_backend.py)"
    return None


class Backend:
    """De kant van de test: start de server en stuurt opdrachten."""

    def __init__(self):
        self._p = subprocess.Popen([sys.executable, str(pathlib.Path(__file__).resolve())], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, text=True, encoding="utf-8")
        self.log: list[str] = []
        threading.Thread(target=lambda: self.log.extend(self._p.stderr), daemon=True).start()
        self.adres = self._lees()["adres"]

    def _lees(self):
        regel = self._p.stdout.readline()
        if not regel:
            self._p.wait(10)
            raise RuntimeError("de backend stopte: " + "".join(self.log[-15:]))
        uit = json.loads(regel)
        if "fout" in uit:
            raise RuntimeError(uit["fout"])
        return uit

    def _doe(self, **opdracht):
        self._p.stdin.write(json.dumps(opdracht) + "\n")
        self._p.stdin.flush()
        return self._lees()

    def account(self, naam):
        """Een nieuw testaccount met een echte sessie: {id, naam, adres, token}."""
        return self._doe(doe="account", naam=naam)

    def sessie(self, account):
        """Nog een sessie van hetzelfde account, zoals op een tweede apparaat: {token}."""
        return self._doe(doe="sessie", id=account["id"])

    def rijen(self, vraag, *waarden):
        """De antwoorden van een SELECT op het wegwerpschema."""
        return self._doe(doe="rijen", vraag=vraag, waarden=list(waarden))["rijen"]

    def systeemmail(self, aan, onderwerp, tekst):
        """Een mail zoals het Control Center hem plant (beheer/vm_acties.py, uitvoerder_mail)."""
        return self._doe(doe="systeemmail", aan=aan, onderwerp=onderwerp, tekst=tekst)

    def discord(self, antwoordt):
        """Laat Discord even niet antwoorden: `/api/me` krijgt dan geen speler terug, terwijl de sessie gewoon goed is."""
        return self._doe(doe="discord", antwoordt=antwoordt)

    def stop(self):
        self._p.stdin.close()
        self._p.wait(90)                                 # op een volle laptop duurt het weggooien van het schema lang


# --------------------------------------------------------------------------- #
# De server zelf (een eigen proces)
# --------------------------------------------------------------------------- #
def _afschermen(schema):
    """Vóór elke import van de backend: verzonnen waarden, geen andere database, geen internet."""
    kladmap = os.environ["VM_KLAD"]
    os.environ.update({
        "DB_HOST": "127.0.0.1", "DB_USER": "root", "DB_PASSWORD": "", "DB_NAME": schema, "DB_AUTH": "caching_sha2_password", "DB_POOL_SIZE": "4",
        "SESSION_SECRET": secrets.token_hex(24), "MAIL_ENCRYPTION_KEY": secrets.token_hex(24),
        "FRONTEND_URL": "https://buckybot.app/", "BUCKY_LOG_DIR": kladmap, "BUCKY_PLATEN_DIR": kladmap, "BUCKY_MEDIA_DIR": kladmap,
    })
    for naam in ("BACKEND_LOG_FILE", "BUCKY_OVERLAY_DIR", "DISCORD_BOT_TOKEN"):
        os.environ.pop(naam, None)

    import mysql.connector
    from mysql.connector import pooling

    def forceer(kw):
        if kw.get("host") not in (None, "127.0.0.1") or kw.get("port") not in (None, POORT):
            raise RuntimeError("alleen de wegwerpdatabase")
        kw.update(host="127.0.0.1", port=POORT)
        return kw
    verbind, maak_pool = mysql.connector.connect, pooling.MySQLConnectionPool.__init__
    mysql.connector.connect = lambda *a, **k: verbind(*a, **forceer(k))
    pooling.MySQLConnectionPool.__init__ = lambda self, *a, **k: maak_pool(self, *a, **forceer(k))

    echt = socket.socket.connect

    def alleen_hier(self, adres):
        if isinstance(adres, tuple) and adres[0] not in ("127.0.0.1", "::1", "localhost"):
            raise OSError(f"geen verbinding naar buiten in deze test: {adres[0]}")
        return echt(self, adres)
    socket.socket.connect = alleen_hier
    return mysql.connector


def _bouw(connector, schema):
    """Het schema: de oude tabellen die de sandbox van de backend ook zelf maakt, sessies, mail, en elke latere migratie."""
    from migrations.runner import split_sql
    from tests.mysql_sandbox import _MINIMAAL, migraties_vanaf
    con = connector.connect(user="root", password="", autocommit=True, charset="utf8mb4", collation="utf8mb4_unicode_ci")
    cur = con.cursor()
    # Van een eerdere run die is afgebroken. Zolang een backend draait, heeft hij een verbinding met zijn eigen schema.
    cur.execute("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME LIKE 'vm\\_mail\\_%' AND SCHEMA_NAME NOT IN "
                "(SELECT DB FROM information_schema.PROCESSLIST WHERE DB IS NOT NULL)")
    for (oud,) in cur.fetchall():
        cur.execute(f"DROP DATABASE `{oud}`")
    cur.execute(f"CREATE DATABASE `{schema}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
    cur.execute(f"USE `{schema}`")
    paden = [str(BACKEND / "migrations" / n) for n in ("0005_mail_platform.sql", "0087_sessions.sql")] + migraties_vanaf("0088")
    for tekst in [_MINIMAAL] + [open(p, encoding="utf-8").read() for p in paden]:
        for opdracht in (split_sql(tekst) if tekst is not _MINIMAAL else [s for s in tekst.split(";") if s.strip()]):
            cur.execute(opdracht)
    cur.execute("CREATE USER IF NOT EXISTS 'vm_web'@'%' IDENTIFIED WITH mysql_native_password BY 'x'")
    cur.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON `{schema}`.* TO 'vm_web'@'%'")
    os.environ.update(DB_USER="vm_web", DB_PASSWORD="x", DB_AUTH="mysql_native_password")
    return con


def _server():
    reden = kan()
    if reden:
        sys.exit(reden)
    schema = f"vm_mail_{os.getpid()}"
    sys.path[:0] = [str(BACKEND), str(BACKEND / "tests")]
    os.chdir(BACKEND)
    connector = _afschermen(schema)
    con = _bouw(connector, schema)

    from api import auth, create_app
    from providers import db_pool
    from services import mail_service, sessions, site_features
    vlag = site_features.aan
    site_features.aan = lambda naam: naam == "vm_pagina" or vlag(naam)
    app = create_app()
    assert db_pool.query_one("SELECT CURRENT_USER() AS wie")["wie"] == "vm_web@%"
    mensen, discord = {}, {"antwoordt": True}
    auth.get_cached_user_and_guilds = lambda uid, token, force_refresh=False: (mensen.get(int(uid)) if discord["antwoordt"] else None, [])

    from werkzeug.serving import make_server
    srv = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    uit = sys.stdout

    def zeg(**wat):
        uit.write(json.dumps(wat, default=str) + "\n")
        uit.flush()
    sys.stdout = sys.stderr                              # een print() in de backend is geen antwoord aan de test
    zeg(adres=f"http://127.0.0.1:{srv.server_port}")

    for regel in sys.stdin:
        o = json.loads(regel)
        try:
            if o["doe"] == "account":
                uid = 900000000000000000 + secrets.randbelow(10**15)
                mensen[uid] = {"id": str(uid), "username": o["naam"], "global_name": o["naam"].title(), "discriminator": "0", "avatar": None}
                token = sessions.create(user_id=uid, client="web", user_agent="test", ip=None, discord_token="made-up", discord_expires_in=3600, identity=mensen[uid])
                zeg(id=str(uid), naam=o["naam"], adres=mail_service.adres_van_gebruikersnaam(o["naam"]), token=token)
            elif o["doe"] == "sessie":
                uid = int(o["id"])
                zeg(token=sessions.create(user_id=uid, client="web", user_agent="test", ip=None, discord_token="made-up", discord_expires_in=3600, identity=mensen[uid]))
            elif o["doe"] == "rijen":
                assert o["vraag"].lstrip().upper().startswith("SELECT")
                zeg(rijen=db_pool.query_all(o["vraag"], tuple(o["waarden"])))
            elif o["doe"] == "discord":
                discord["antwoordt"] = bool(o["antwoordt"])
                zeg(**discord)
            elif o["doe"] == "systeemmail":
                zeg(**mail_service.send_mail(sender_email="security@bucky.net", sender_display="security", subject=o["onderwerp"], body=o["tekst"], to=[o["aan"]],
                                             source="beheer_systeem", priority="normal", metadata={"beheer_actie": 1}))
        except Exception as e:  # noqa: BLE001 - de test moet de reden zien
            zeg(fout=f"{type(e).__name__}: {e}")
    srv.shutdown()
    con.cursor().execute(f"DROP DATABASE `{schema}`")
    con.cursor().execute(f"REVOKE ALL PRIVILEGES ON `{schema}`.* FROM 'vm_web'@'%'")


if __name__ == "__main__":
    import tempfile
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as klad:
        os.environ["VM_KLAD"] = klad
        _server()
        sys.stderr.flush()
    os._exit(0)                                          # draden van de backend houden het proces niet open
