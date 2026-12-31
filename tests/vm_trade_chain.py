"""The REAL chain behind the Exchange and Market apps, for the tests about shards and items (23-12-2026).

    browser -> tests/vm_preview_server.py -> the backend (create_app) -> HTTP -> the internal routes of the bot -> MySQL

Everything between the browser and the database is the real code of a checkout of the main repo: the session, the policy layer, the
gateway with its own time limits, the desks of the bot, the order code and its row locks. Only Discord is missing. What NEVER happens here:

  * a connection to another database than our own on 127.0.0.1 (port 33095, or VM_TRADE_PORT), or to any other machine (both raise an error);
  * real settings: with a secrets file next to that checkout this refuses to start (it looks whether the file exists, never inside);
  * a change in the repo: the switches stocks_vm, market_vm, stocks.* and market.* are on in this process only.

The backend signs in to MySQL as a user with exactly the rights the server gives `bucky_web` on the tables of the exchange and the
market (scripts/db_rechten_vier_accounts.sh). So a balance that moved was moved by the bot: the backend is not able to.

MySQL is started here on an empty folder and stopped again at the end; nothing is left behind.

As a script this is the server itself. The test talks to it over stdin and stdout, one JSON line per request. When stdin closes it stops.
"""
from __future__ import annotations

import json
import os
import pathlib
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

# Two of these next to each other: give the second one another port.
PORT = int(os.environ.get("VM_TRADE_PORT") or 33095)
HERE = pathlib.Path(__file__).resolve().parent
# The checkout of the main repo that belongs to this one: site-vm goes with bucky-vm next to it, site-vm-beurs with bucky-vm-beurs.
BACKEND = pathlib.Path(os.environ.get("BUCKY_BACKEND") or HERE.parent.parent / HERE.parent.name.replace("site", "bucky", 1) / "backend")
MYSQLD = os.environ.get("MYSQLD") or shutil.which("mysqld") or "C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe"
SCHEMA = "vm_trade_chain"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def why_not() -> str | None:
    """Why this cannot run here, or None when it can."""
    if not (BACKEND / "api" / "vm_trade.py").is_file():
        return f"no backend with the exchange in {BACKEND} (set BUCKY_BACKEND)"
    if any((folder / ".env").exists() for folder in (BACKEND, BACKEND.parent / "bucky1.0", *BACKEND.parents)):
        return "there is a secrets file next to this backend: use a bare worktree, not a checkout with real settings"
    if not pathlib.Path(MYSQLD).is_file():
        return "no mysqld on this computer (set MYSQLD)"
    return None


class Mysql:
    """A MySQL of our own on an empty folder. `stop()` ends exactly this one."""

    def __init__(self):
        with socket.socket() as s:
            s.settimeout(1)
            if not s.connect_ex(("127.0.0.1", PORT)):
                raise RuntimeError(f"port {PORT} is taken: another MySQL runs there")
        self.folder = tempfile.mkdtemp(prefix="vm_trade_mysql_")
        data = os.path.join(self.folder, "data")
        os.mkdir(data)
        base = [MYSQLD, "--no-defaults", f"--datadir={data}"]
        made = subprocess.run([*base, "--initialize-insecure"], capture_output=True, text=True, errors="replace", timeout=180, creationflags=NO_WINDOW)
        if made.returncode:
            raise RuntimeError("MySQL could not make its folder: " + made.stderr[-600:])
        self.log = open(os.path.join(self.folder, "mysqld.log"), "w", encoding="utf-8")
        # The time zone is not UTC on purpose: the MySQL on the server runs on Europe/Amsterdam.
        self.process = subprocess.Popen([*base, f"--port={PORT}", "--bind-address=127.0.0.1", "--mysqlx=OFF", "--skip-log-bin", "--default-time-zone=+01:00",
                                         "--performance-schema=OFF", "--innodb-buffer-pool-size=64M", "--max-connections=60"], stdout=self.log, stderr=self.log, creationflags=NO_WINDOW)
        until = time.monotonic() + 60
        while True:
            with socket.socket() as s:
                s.settimeout(1)
                if not s.connect_ex(("127.0.0.1", PORT)):
                    return
            if self.process.poll() is not None or time.monotonic() > until:
                self.stop()
                raise RuntimeError("MySQL did not start")
            time.sleep(0.2)

    def stop(self):
        if self.process.poll() is None:
            try:
                import mysql.connector
                con = mysql.connector.connect(host="127.0.0.1", port=PORT, user="root", password="")
                con.cursor().execute("SHUTDOWN")
            except Exception:  # noqa: BLE001 - then the hard way
                self.process.terminate()
            try:
                self.process.wait(30)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(10)
        self.log.close()
        shutil.rmtree(self.folder, ignore_errors=True)


class Chain:
    """The side of the test: starts MySQL and the server, and sends it requests."""

    def __init__(self):
        self.mysql = Mysql()
        try:
            self._p = subprocess.Popen([sys.executable, str(pathlib.Path(__file__).resolve())], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                       stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
            self.log: list[str] = []
            threading.Thread(target=lambda: self.log.extend(self._p.stderr), daemon=True).start()
            self.address = self._read()["address"]
        except BaseException:
            self.mysql.stop()
            raise

    def _read(self):
        line = self._p.stdout.readline()
        if not line:
            self._p.wait(10)
            time.sleep(0.2)
            raise RuntimeError("the chain stopped: " + "".join(self.log[-25:]))
        out = json.loads(line)
        if "error" in out:
            raise RuntimeError(out["error"])
        return out

    def do(self, what, **values):
        """One of the functions in `_commands` below."""
        self._p.stdin.write(json.dumps({"do": what, **values}) + "\n")
        self._p.stdin.flush()
        return self._read()["out"]

    def stop(self):
        try:
            self._p.stdin.close()
            self._p.wait(20)
        except Exception:  # noqa: BLE001
            self._p.kill()
        finally:
            self.mysql.stop()


# --------------------------------------------------------------------------- #
# The server itself (a process of its own)
# --------------------------------------------------------------------------- #
def _fence_in(scratch):
    """Before any import of the backend or the bot: invented values, no other database, no internet."""
    os.environ.update({
        "DB_HOST": "127.0.0.1", "DB_USER": "root", "DB_PASSWORD": "", "DB_NAME": SCHEMA, "DB_AUTH": "caching_sha2_password", "DB_POOL_SIZE": "6",
        "SESSION_SECRET": secrets.token_hex(24), "MAIL_ENCRYPTION_KEY": secrets.token_hex(24), "BOT_INTERNAL_API_SECRET": secrets.token_hex(24),
        "FRONTEND_URL": "https://buckybot.app/", "BUCKY_LOG_DIR": scratch, "BUCKY_PLATEN_DIR": scratch, "BUCKY_MEDIA_DIR": scratch,
    })
    for name in ("BACKEND_LOG_FILE", "BUCKY_OVERLAY_DIR", "DISCORD_BOT_TOKEN", "BOT_INTERNAL_API_URL"):
        os.environ.pop(name, None)

    import mysql.connector
    from mysql.connector import pooling

    def here(kw):
        if kw.get("host") not in (None, "127.0.0.1") or kw.get("port") not in (None, PORT):
            raise RuntimeError("only the throwaway database")
        kw.update(host="127.0.0.1", port=PORT)
        return kw
    connect, make_pool = mysql.connector.connect, pooling.MySQLConnectionPool.__init__
    mysql.connector.connect = lambda *a, **k: connect(*a, **here(k))
    pooling.MySQLConnectionPool.__init__ = lambda self, *a, **k: make_pool(self, *a, **here(k))

    real = socket.socket.connect

    def only_here(self, address):
        if isinstance(address, tuple) and address[0] not in ("127.0.0.1", "::1", "localhost"):
            raise OSError(f"no connection to the outside in this test: {address[0]}")
        return real(self, address)
    socket.socket.connect = only_here
    return mysql.connector


def _root(connector, database=SCHEMA):
    return connector.connect(user="root", password="", database=database, autocommit=True, charset="utf8mb4", collation="utf8mb4_unicode_ci")


def _build(connector):
    """The schema as the sandbox of the backend makes it, plus sessions and the tables of the game that the exchange reads."""
    from migrations.runner import split_sql
    from tests.mysql_sandbox import _MINIMAAL, migraties_vanaf
    from tests.test_stock_trading import SPEL, _rechten
    con = _root(connector, None)
    cur = con.cursor()
    cur.execute(f"CREATE DATABASE `{SCHEMA}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
    cur.execute(f"USE `{SCHEMA}`")
    game = [s.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1) for s in SPEL.split(";") if s.strip()]
    for order in [s for s in _MINIMAAL.split(";") if s.strip()] + game:
        cur.execute(order)
    for path in [str(BACKEND / "migrations" / "0087_sessions.sql"), *migraties_vanaf("0088")]:
        for order in split_sql(open(path, encoding="utf-8").read()):
            cur.execute(order)
    # The rights of `bucky_web`: everything on its own tables, and on those of the exchange and the market only what the script gives.
    cur.execute("CREATE USER 'vm_web'@'%' IDENTIFIED WITH mysql_native_password BY 'x'")
    cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = %s", (SCHEMA,))
    narrow = {**_rechten(), **_rechten("market"), "profiles": "SELECT"}
    for (table,) in cur.fetchall():
        rights = narrow.get(table) or (None if table.startswith(("stock_", "market_")) else "SELECT, INSERT, UPDATE, DELETE")
        if rights:
            cur.execute(f"GRANT {rights} ON `{SCHEMA}`.`{table}` TO 'vm_web'@'%'")
    con.close()
    os.environ.update(DB_USER="vm_web", DB_PASSWORD="x", DB_AUTH="mysql_native_password")


class _Ctx:
    """As much of a Discord message as a command needs. `cards` are what the player would see."""

    def __init__(self, user):
        import types
        self.author, self.guild, self.prefix, self.cards = types.SimpleNamespace(id=user, bot=False), types.SimpleNamespace(id=4242), "+", []

    async def send(self, content=None, *, view=None, **_):
        import types
        self.cards.append(view)
        return types.SimpleNamespace(edit=self._edit)

    async def _edit(self, *, view=None, **_):
        self.cards.append(view)


def _bot(connector):
    """The bot without Discord: its database class, its two cogs and its internal routes on a port of its own."""
    import asyncio
    import types

    from cogs import market as market_cog
    from cogs import stock_desk
    from cogs import stocks as stocks_cog
    from cogs.database_manager import DatabaseManager
    from flask import Flask
    from integration import internal_api
    from werkzeug.serving import make_server

    db = DatabaseManager.__new__(DatabaseManager)
    db._verbind = lambda: _root(connector)
    db._per_thread = threading.local()
    db.conn = db._verbind()
    db.cursor = db.conn.cursor()

    settings = {"stocks": {"enabled": True, "test_guilds": ["alle"], "news": {"enabled": True}, "trading": {"enabled": True}, "buying": {"enabled": True}},
                "market": {"enabled": True, "test_guilds": ["alle"], "buying": {"enabled": True}, "wash_detection": True, "notify": True, "cards": True}}
    stock_desk.settings = lambda: settings["stocks"]
    market_cog.settings = lambda: settings["market"]
    market_cog.item_flags.numbers_shown = lambda: True
    # The organizations are only names here; which company belongs to which one comes from the catalogue of the bot.
    stock_desk.org_store.get = lambda slug: {"id": 7, "name": str(slug).capitalize()}

    loop = asyncio.new_event_loop()
    threading.Thread(target=loop.run_forever, daemon=True).start()
    items = db.load_all_items_from_folder(str(BACKEND.parent / "bucky1.0" / "cogs" / "data" / "currency" / "datacurrency" / "items"))
    currency = types.SimpleNamespace(db=db, calculate_bank_limit=lambda p: 500 + p.get("level", 1) * 90_000, load_items_data=lambda: items,
                                    resolve_item_query=lambda q, it: next(({"status": "found", "item_id": k, "suggestions": []} for k, v in it.items() if q.lower() in (k, v["name"].lower())),
                                                                          {"status": "not_found", "suggestions": []}))
    cogs = {"Currency": currency}
    bot = types.SimpleNamespace(get_cog=cogs.get, guilds=[], loop=loop, shard_id=None)
    cogs["Stock"], cogs["Market"] = stocks_cog.Stock(bot, stock_desk.Desk(bot)), market_cog.Market(bot)
    app = Flask("bot")
    internal_api.register_internal_routes(app, bot)
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    os.environ["BOT_INTERNAL_API_URL"] = f"http://127.0.0.1:{server.server_port}"
    return types.SimpleNamespace(db=db, cogs=cogs, loop=loop, settings=settings, items=items)


def _commands(bot, people, connector, sessions):
    """What the test can ask for. Everything it reads comes straight from the database, past the backend and the desks of the bot."""
    import asyncio
    import types

    from cogs import item_numbers, market_store, stock_rules, stock_store
    register = item_numbers.registry()
    con = _root(connector)
    late = {"stocks": 0.0, "market": 0.0}

    def rows(sql, *params):
        cur = con.cursor(dictionary=True)
        cur.execute(sql, params)
        out = cur.fetchall()
        cur.close()
        return out

    def slowly(module, name, which):
        """The work is done, and only then the answer takes long: the bot says "no answer in time" about something that did happen."""
        real = getattr(module, name)

        def work(*a, **k):
            out = real(*a, **k)
            wait, late[which] = late[which], 0.0
            time.sleep(wait)
            return out
        setattr(module, name, work)
    slowly(stock_store, "order", "stocks")
    for name in ("accept_once", "place_once"):
        slowly(market_store, name, "market")

    def player(name, coins=1_000_000, items=None, level=100, joined="2020-01-01T00:00:00"):
        user = 900_000_000_000_000_000 + secrets.randbelow(10 ** 15)
        profile = {"coins": coins, "items": [{"id": k, "amount": n} for k, n in (items or {}).items()], "joined": joined, "level": level}
        asyncio.run_coroutine_threadsafe(_on_loop(lambda: bot.db.save_profile(user, profile)), bot.loop).result(20)
        people[user] = {"id": str(user), "username": name, "global_name": name.title(), "discriminator": "0", "avatar": None}
        token = sessions.create(user_id=user, client="web", user_agent="test", ip=None, discord_token="made-up", discord_expires_in=3600, identity=people[user])
        return {"id": str(user), "name": name, "token": token}

    async def _on_loop(work):
        return await asyncio.to_thread(work)

    def on_bot(work):
        return asyncio.run_coroutine_threadsafe(_on_loop(work), bot.loop).result(60)

    def see(id):
        """Everything of one player that can move: the truth, from the tables."""
        profile = json.loads(rows("SELECT data FROM profiles WHERE user_id = %s", int(id))[0]["data"])
        have = {}
        for row in profile.get("items") or []:
            have[row["id"]] = have.get(row["id"], 0) + int(row.get("amount", 1))
        return {"coins": int(profile["coins"]), "items": have,
                "shares": {r["ticker"]: [int(r["qty"]), int(r["cost_total"])] for r in rows("SELECT ticker, qty, cost_total FROM stock_position WHERE user_id = %s", int(id))},
                "orders": [[r["side"], r["ticker"], int(r["qty"]), int(r["gross"]), int(r["fee"])] for r in rows("SELECT side, ticker, qty, gross, fee FROM stock_trade WHERE user_id = %s ORDER BY trade_id", int(id))],
                "offers": [[int(r["offer_id"]), r["kind"], int(r["qty_left"]), int(r["unit_price"]), r["status"]] for r in rows("SELECT offer_id, kind, qty_left, unit_price, status FROM market_offer WHERE owner_id = %s ORDER BY offer_id", int(id))],
                "sales": [[int(r["offer_id"]), int(r["qty"]), int(r["unit_price"]), int(r["tax"])] for r in rows("SELECT offer_id, qty, unit_price, tax FROM market_sale WHERE seller_id = %s OR buyer_id = %s ORDER BY sale_id", int(id), int(id))]}

    def tick(bp=0, ticker=None, times=1):
        """The next quarter of an hour, for every company or for one. Each step is `bp`, without news."""
        for _ in range(times):
            for c in rows("SELECT ticker, tick_no FROM stock_company" + (" WHERE ticker = %s" if ticker else ""), *([ticker] if ticker else [])):
                draws = {stock_store.engine.NEWS_ONE_IN: 1, 2 * stock_store.engine.STEP_BP + 1: stock_store.engine.STEP_BP + bp}
                on_bot(lambda c=c: stock_store.tick(bot.db, c["ticker"], int(c["tick_no"]) + 1, chance=lambda n: draws.get(n, 0)))
        return prices()

    def prices():
        return {r["ticker"]: (int(r["price_milli"]) + 500) // 1000 for r in rows("SELECT ticker, price_milli FROM stock_company")}

    def history(ticks=60):
        """The exchange opens, and a number of quarters of an hour pass up to now, with prices that differ per company."""
        now = stock_rules.tick_of(rows("SELECT UTC_TIMESTAMP() AS t")[0]["t"])
        catalogue = stock_rules.catalogue()
        on_bot(lambda: stock_store.list_missing(bot.db, catalogue, now - ticks))
        import random
        chance = random.Random(5)
        for c in rows("SELECT ticker FROM stock_company"):
            def work(name=c["ticker"]):
                for t in range(now - ticks + 1, now + 1):
                    stock_store.tick(bot.db, name, t, chance=lambda n: chance.randrange(n) if n != stock_store.engine.NEWS_ONE_IN else chance.randrange(12))
            on_bot(work)
        return prices()

    def offer(owner, kind, item, qty, each, hours=72, partial=True):
        return on_bot(lambda: market_store.place(bot.db, int(owner), kind, item, register.number_of(item), bot.items[item], qty, each, hours * 3600, max_open=500, min_age_days=0, min_level=0, partial=partial))

    def sold(item, each, times=1):
        """Earlier sales between players who do not matter, so that an item has a usual price."""
        cur = con.cursor()
        columns = [r["Field"] for r in rows("SHOW COLUMNS FROM market_sale")]
        for n in range(times):
            values = {"offer_id": 0, "item_no": register.number_of(item), "seller_id": 1000 + n, "buyer_id": 2000 + n, "qty": 1, "unit_price": each, "tax": 0}
            values = {k: v for k, v in values.items() if k in columns}
            cur.execute(f"INSERT INTO market_sale ({', '.join(values)}, sold_at) VALUES ({', '.join(['%s'] * len(values))}, UTC_TIMESTAMP() - INTERVAL %s HOUR)", (*values.values(), n + 1))
        cur.close()

    def slow(which, seconds):
        late[which] = seconds

    def setting(which, name, value):
        """A switch of the bot, like the owner turns it: `buying`, `trading`, `enabled`, or a limit."""
        bot.settings[which][name] = {"enabled": value} if name in ("buying", "trading", "news") else value

    def fresh():
        """The counters of "too many in a minute" start again: a test about money is not about them."""
        from cogs import market_rules
        from utils import ratelimit
        ratelimit.reset_for_tests()
        for cog in (bot.cogs["Stock"], bot.cogs["Market"]):
            for holder in (cog, cog.desk):
                for value in vars(holder).values():
                    for limit in (value.values() if isinstance(value, dict) else [value]):
                        if isinstance(limit, market_rules.WriteLimiter):
                            limit.__dict__.update(market_rules.WriteLimiter(*_size(limit)).__dict__)

    def _size(limit):
        numbers = [v for v in vars(limit).values() if isinstance(v, (int, float))]
        return numbers[:2]

    def sql(text, values=()):
        """Anything else a test wants to see or to set, on this throwaway database."""
        if text.lstrip().upper().startswith("SELECT"):
            return rows(text, *values)
        cur = con.cursor()
        cur.execute(text, tuple(values))
        count = cur.rowcount
        cur.close()
        return count

    def discord(id, cog, command, words=(), named=None, cards=False):
        """The words that Discord shows for this command, as this player. With `cards` the picture is really drawn, and then these are
        the words of that picture (its alt text has every number in full) and of what stands under it."""
        import discord as d
        from cogs.kaart import vlag
        vlag.aan = lambda guild_id: cards
        ctx, home = _Ctx(int(id)), bot.cogs[cog]
        asyncio.run_coroutine_threadsafe(getattr(home, command).callback(home, ctx, *words, **(named or {})), bot.loop).result(60)
        shown = list(ctx.cards[-1].walk_children())
        pictures = [m.description or "" for i in shown if isinstance(i, d.ui.MediaGallery) for m in i.items]
        if bool(pictures) != cards:
            raise ValueError(f"{command}: {len(pictures)} pictures")
        return "\n".join(pictures + [i.content for i in shown if isinstance(i, d.ui.TextDisplay)])

    return types.SimpleNamespace(player=player, see=see, tick=tick, prices=prices, history=history, offer=offer, sold=sold, slow=slow, setting=setting, fresh=fresh, sql=sql, discord=discord)


def _server():
    reason = why_not()
    if reason:
        sys.exit(reason)
    bot_folder = BACKEND.parent / "bucky1.0"
    sys.path[:0] = [str(BACKEND), str(BACKEND / "tests")]
    sys.path += [str(bot_folder), str(bot_folder / "tests")]
    os.chdir(BACKEND)
    connector = _fence_in(os.environ["VM_SCRATCH"])
    _build(connector)

    from api import auth, create_app
    from providers import db_pool
    from services import sessions, site_features
    switches = pathlib.Path(os.environ["VM_SCRATCH"]) / "site_features.json"

    def flags(**on):
        switches.write_text(json.dumps({name: {"enabled": value} for name, value in {"vm_pagina": True, "stocks_vm": True, "market_vm": True, **on}.items()}), encoding="utf-8")
        site_features.vergeet()
    site_features._PAD = str(switches)
    flags()
    bot = _bot(connector)
    app = create_app()
    assert db_pool.query_one("SELECT CURRENT_USER() AS who")["who"] == "vm_web@%"
    people = {}
    auth.get_cached_user_and_guilds = lambda uid, token, force_refresh=False: (people.get(int(uid)), [])

    from werkzeug.serving import make_server
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    can = _commands(bot, people, connector, sessions)
    can.flags = flags

    out = sys.stdout

    def say(**what):
        out.write(json.dumps(what, default=str) + "\n")
        out.flush()
    sys.stdout = sys.stderr                                 # a print() in the backend is not an answer to the test
    say(address=f"http://127.0.0.1:{server.server_port}")
    for line in sys.stdin:
        asked = json.loads(line)
        try:
            say(out=getattr(can, asked.pop("do"))(**asked))
        except Exception as e:  # noqa: BLE001 - the test has to see why
            import traceback
            traceback.print_exc()
            say(error=f"{type(e).__name__}: {e}")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        os.environ["VM_SCRATCH"] = folder
        _server()
        sys.stderr.flush()
    os._exit(0)                                             # threads of the backend do not keep the process alive
