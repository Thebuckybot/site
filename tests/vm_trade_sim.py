"""A made-up bot for the Exchange and Market apps of vm.html, for the preview and for the browser tests.

Everything is invented: prices, offers, players. The SHAPE of every answer is the one of the real bot
(tests/test_vm_trade_chain.py asks both the same and compares), and the rules are those of ADR 0020: a key is one order, the same
request twice is one trade, and an answer that got lost can be asked for again. The real rules live in the bot, and the tests about
shards and items run against that one, not against this file.

  python tests/vm_trade_sim.py                 http://127.0.0.1:8973/vm.html, signed in as "operator": Start, then Exchange or Market
  python tests/vm_trade_sim.py --choose        pick one of the two made-up accounts yourself
  python tests/vm_trade_sim.py --closed        with the two switches off, like the site now

While it runs these addresses make something happen, to see what the screens do with it:
  /api/preview/lost      every order from now on is carried out, but its answer never arrives
  /api/preview/found     answers arrive again
  /api/preview/tick      the next quarter of an hour starts now, with new prices
  /api/preview/pause     Goldwire Systems pauses after a big move (again: it opens)
  /api/preview/closed    buying closes on the exchange and on the market (again: it opens)
"""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import json
import math
import pathlib
import random
import re
import sys
import threading

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_server as vps  # noqa: E402

MINUS = "\u2212"
TICK = 900
DAY = 96
GUIDE = "A guide, not a guarantee."
FLAGS = {"exchange": "stocks_vm", "market": "market_vm"}
ORGS = {"cytek": "CyTek", "nulldiv": "Null Division", "aether": "Aether", "vanta": "Vanta"}
COMPANIES = [("GOLDWR", "Goldwire Systems", "security hardware", "cytek", 8600), ("SLTW", "Slateworks", "infrastructure", "nulldiv", 6200),
             ("DPBL", "Deepblue Relay", "networking", "aether", 11900), ("GRNF", "Greenframe Labs", "research", "vanta", 5400),
             ("LNTF", "Lantern Freight", "logistics", None, 12700), ("PPKT", "Paperkite Cloud", "hosting", None, 4800),
             ("QHBR", "Quiet Harbor Mutual", "insurance", None, 15300), ("MOSSBY", "Mossbyte Foods", "consumer", None, 7900)]
#: The fund of ADR 0023: only with `put_in(fund=True)`, so the other tests see the exchange as it is now.
FUND = ("BKY8", "Bucky 8 Fund", "all eight companies", None, 10000)
YEAR = ("1 year", "in a year", 96)
NEWS = {"report": ("Report", 400, "{c} reports a better quarter than expected", "{c} reports a weaker quarter than expected"),
        "deal": ("Deal", 150, "{c} signs a new customer", "{c} drops a deal at the last moment"),
        "setback": ("Setback", 150, "{c} settles an old dispute early", "{c} recalls a product"),
        "leak": ("Leak", 150, "{c} stays out of the {o} leak", "Data leak at {o} hits {c}"),
        "campaign": ("Campaign", 150, "{o} finishes a campaign with {c}", "{o} finishes its campaign without {c}")}
RANGES = {"today": ("Today", "since 00:00", 1), "week": ("7 days", "in 7 days", 4), "month": ("30 days", "in 30 days", 16)}
LIMITS = {"player": 2_500_000, "company": 1_000_000, "buys": 20, "bought": 5_000_000}
ITEMS = [(101, "event_corrupted_script", "Corrupted Script", "\U0001F4DC", "epic", 3_000_000), (102, "event_data_fragment", "Data Fragment", "\U0001F9E9", "common", 250_000),
         (103, "event_energy_orb", "Energy Orb", "\U0001F52E", "rare", 1_200_000), (107, "ancient_pixel_fossil", "Ancient Pixel Fossil", None, "epic", 4_000_000),
         (109, "coin_chest", "Coin Chest", None, "common", 150_000), (111, "crowbar", "Crowbar", None, "common", 40_000), (112, "crystal_core", "Crystal Core", None, "mythic", 10_000_000),
         (115, "glitched_memory_card", "Glitched Memory Card", None, "glitched", 1_000_000), (116, "lucky_chip", "Lucky Chip", None, "rare", 1_500_000),
         (130, "stealth_drive", "Stealth Drive", None, "epic", 2_200_000), (131, "tracer", "Tracer", None, "rare", 900_000), (134, "compressed_data", "Compressed Data", None, "work", 60_000),
         (135, "debug_notebook", "Debug Notebook", None, "work", 45_000), (136, "encrypted_drive", "Encrypted Drive", None, "work", 180_000), (140, "package_box", "Package Box", None, "work", 30_000),
         (142, "security_badge", "Security Badge", None, "work", 75_000), (144, "surveillance_chip", "Surveillance Chip", None, "work", 250_000), (145, "usb_stick", "USB Stick", None, "work", 20_000)]
#: Items somebody can own only a few of. They cannot be sold.
MOST_OWNED = {130: 1}
MESSAGES = {"bad_value": "Use a whole number of shares, at least 1.", "no_company": "That company is not on the exchange. Pick another one.", "buying_closed": "Buying is paused right now. Selling still works.",
            "halted": "This company is paused after a big move. It opens again within the hour.", "key_used": "This confirmation was already used. Open a new one."}
MARKET_SAYS = {"buying_closed": "Buying is not open yet.", "gone": "This offer is no longer available. Look for another one.", "changed": "This changed since you looked. Nothing was moved. Look again.",
               "price_check_changed": "The price check changed since you looked. Nothing was moved. Look again.", "own_offer": "This is your own offer. You can change or cancel it under your offers.",
               "confirm_extreme": "This price needs a second confirmation. Nothing was moved.", "confirm_price": "This price is far off. Nothing was posted or changed. Check it, then confirm it.",
               "bad_value": "Use a whole amount and a price of at least 1.", "no_item": "There is no such item on the market.", "no_offer": "You have no open offer with this number.", "closed": "This offer is already closed.",
               "partly_filled": "Part of this offer is filled, so the price is fixed. Cancel it and post again.", "messages_closed": "Sale messages are not open yet."}


class No(Exception):
    """A refusal: nothing happened."""

    def __init__(self, code, message=None, status=409, detail=None):
        super().__init__(code)
        self.code, self.message, self.status, self.detail = code, message, status, detail


def up(value, divisor):
    return -(-value // divisor)


def number(n):
    return f"{MINUS if n < 0 else ''}{abs(n):,}"


def change(begin, end):
    size = (abs(end - begin) * 20_000 + begin) // (2 * begin) if begin else 0
    bp = size if end >= begin else -size
    return {"bp": bp, "from": begin, "shards": end - begin, "text": f"{'+' if bp > 0 else MINUS if bp < 0 else ''}{abs(bp) // 100}.{abs(bp) % 100:02d}%"}


def iso(when):
    return when.strftime("%Y-%m-%dT%H:%M:%SZ")


def clock(when):
    return f"{when:%H:%M} UTC"


def tick_time(tick):
    return dt.datetime.fromtimestamp(tick * TICK, dt.timezone.utc)


class Trade:
    """The exchange and the market of one made-up world. `now` is a fixed moment, or None for the real clock."""

    def __init__(self, now=None, seed=7, fund=False):
        self.has_fund = fund
        self.lock = threading.RLock()
        self.fixed, self.extra = now, 0
        self.chance = random.Random(seed)
        self.can_buy, self.paused, self.buying, self.lost = True, set(), True, False
        self.executed: list[tuple] = []             # everything that really happened: (who, what, key fields)
        self.first = self.tick() - (370 if fund else 31) * DAY
        self.price, self.traded, self.news = {}, {}, []
        for ticker, *_, start in COMPANIES + ([FUND] if fund else []):
            self.price[ticker], self.traded[ticker] = {self.first: start * 1000}, {}
        self.grow()
        self.people = {}
        self.offers, self.sales, self.nr, self.sale_nr = {}, [], 0, 148
        self.fill_market()

    # ---- time and prices ---------------------------------------------------
    def now(self):
        base = self.fixed or dt.datetime.now(dt.timezone.utc)
        return base + dt.timedelta(seconds=self.extra)

    def tick(self):
        return int(self.now().timestamp()) // TICK

    def grow(self):
        """Prices up to this quarter of an hour. An ordinary step is at most half a percent; now and then there is news."""
        self.upto = max(self.tick(), max(self.price[COMPANIES[0][0]]))
        for at, (ticker, name, _, org, _start) in enumerate(COMPANIES):
            row = self.price[ticker]
            for t in range(max(row) + 1, self.tick() + 1):
                bp = self.chance.randint(-50, 50)
                if self.chance.randrange(230) == 0:
                    kind = self.chance.choice(["report", "deal", "setback", *(["leak", "campaign"] if org else [])])
                    label, step, good, bad = NEWS[kind]
                    way = self.chance.choice([1, -1])
                    before = self.shown(ticker, t - 1)
                    bp += way * step
                    self.news.append({"ticker": ticker, "name": name, "kind": kind, "label": label, "tick": t, "before": before, "headline": (good if way > 0 else bad).format(c=name, o=ORGS.get(org))})
                row[t] = max(1_200_000, row[t - 1] * (10_000 + bp) // 10_000)
                if self.chance.randrange(6 + at) == 0:
                    self.traded[ticker][t] = self.chance.choice([1, 2, 3, 4, 5, 8, 12, 20, 31])
        if not self.has_fund:
            return
        row = self.price[FUND[0]]
        for t in range(max(row) + 1, self.tick() + 1):
            step = sum(self.price[c[0]][t] / self.price[c[0]][t - 1] - 1 for c in COMPANIES) / len(COMPANIES)
            row[t] = round(row[t - 1] * (1 + step))
            if t % (DAY * 9) == 0:
                self.news.append({"ticker": None, "name": "Market", "kind": "market", "label": "Market", "tick": t, "before": 0,
                                  "headline": "A good moment for the whole exchange: every company gets 1.5% on top of its own step"})

    def shown(self, ticker, tick):
        # `upto`: max() over a year of quarters on every call makes a year chart take half a minute.
        return (self.price[ticker][max(self.first, min(tick, self.upto))] + 500) // 1000

    def buy(self, ticker):
        return up(self.shown(ticker, self.tick()) * 10_025, 10_000)

    def sell(self, ticker):
        return self.shown(ticker, self.tick()) * 9_975 // 10_000

    # ---- people ------------------------------------------------------------
    def who(self, user):
        """One of the two accounts. "operator" has been trading for a while, "nova" just started."""
        if user["id"] not in self.people:
            me = self.people[user["id"]] = {"id": user["id"], "coins": 60_000, "shares": {}, "orders": [], "keys": {}, "watching": [], "items": {}, "messages": False}
            if user["username"] == "operator":
                me["coins"] = 4_314_123
                me["watching"] = ["DPBL", "QHBR"]
                me["items"] = {101: 60, 102: 12, 107: 1, 111: 3, 116: 48, 134: 25, 140: 200, 144: 60}
                for ticker, days, qty in (("GOLDWR", 26, 25), ("QHBR", 21, 15), ("SLTW", 18, 40), ("GOLDWR", 9, 15), ("SLTW", 6, -10), ("MOSSBY", 3, 30)):
                    self.book(me, ticker, "buy" if qty > 0 else "sell", abs(qty), self.tick() - days * DAY - 13)
                for kind, no, qty, each, hours, left in (("sell", 115, 1, 1_050_000, 67, 1), ("sell", 112, 2, 24_000_000, 163, 2), ("bid", 144, 5, 225_000, 67, 3), ("sell", 116, 12, 1_770_000, 19, 12)):
                    self.add_offer(kind, me["id"], no, qty, each, hours, left)
                # Some of the trades that were there already turn out to be theirs.
                for n, s in enumerate(sorted(self.sales, key=lambda s: s["when"])[4::len(self.sales) // 7]):
                    s["buyer" if n % 3 else "seller"], s["tax"] = me["id"], up(s["qty"] * s["each"] * 2, 100)
        return self.people[user["id"]]

    # ======================================================================= #
    # The exchange
    # ======================================================================= #
    def as_of(self):
        t = self.tick()
        return {"tick": t, "time": iso(tick_time(t)), "text": clock(tick_time(t)), "next": iso(tick_time(t + 1)), "still": False}

    def state(self):
        return {"can_buy": self.can_buy, "can_sell": True, "closing": False}

    def row(self, company):
        ticker, name, sector, org, _ = company
        t = self.tick()
        begin = t - t % DAY
        today = [self.shown(ticker, x) for x in range(begin, t + 1)]
        halted = ticker in self.paused
        return {"ticker": ticker, "name": name, "sector": sector, "org": org, "org_name": ORGS.get(org), "price": today[-1], "change": change(today[0], today[-1]), "buy": self.buy(ticker), "sell": self.sell(ticker),
                "low": min(today), "high": max(today), "traded": sum(self.traded[ticker].get(x, 0) for x in range(begin, t + 1)), "tick": t, "status": "paused" if halted else "open",
                "reopens": iso(tick_time(t + 3)) if halted else None, "line": today[:: max(1, len(today) // 24)]}

    def news_rows(self, ticker=None, most=30):
        rows = [n for n in self.news if n["tick"] > self.tick() - 30 * DAY and (ticker is None or n["ticker"] in (ticker, None))]
        rows.sort(key=lambda n: -n["tick"])
        return [{**{k: n[k] for k in ("ticker", "name", "kind", "label", "headline", "tick")}, "time": iso(tick_time(n["tick"])),
                 "change": None if n["ticker"] is None else {**change(n["before"], self.shown(n["ticker"], n["tick"])), "to": self.shown(n["ticker"], n["tick"])}} for n in rows[:most]]

    def board(self, me):
        rows = [self.row(c) for c in COMPANIES]
        fund = {"fund": self.row(FUND)} if self.has_fund else {}
        return fund | {"as_of": self.as_of(), "companies": rows, "higher": sum(r["change"]["bp"] > 0 for r in rows), "lower": sum(r["change"]["bp"] < 0 for r in rows), "news": self.news_rows(most=6), "state": self.state(), "watching": list(me["watching"])}

    def find(self, ticker):
        for c in COMPANIES + ([FUND] if self.has_fund else []):
            if c[0] == ticker:
                return c
        raise No("no_company", MESSAGES["no_company"], 404)

    def company(self, me, ticker, range_):
        found = self.find(ticker)
        label, since, size = (RANGES | ({"year": YEAR} if self.has_fund else {}))[range_]
        t, own = self.tick(), me["shares"].get(ticker, {"qty": 0, "paid": 0})
        begin = t - t % DAY if range_ == "today" else t - {"week": 7, "month": 30, "year": 365}[range_] * DAY
        points, at = [], begin + 1 if range_ != "today" else begin
        while at <= t:
            last = min(t, at + size - (at % size) - 1 if size > 1 else at)
            prices = [self.shown(ticker, x) for x in range(max(begin, at - 1), last + 1)]
            points.append({"tick": last, "time": iso(tick_time(last)), "open": prices[0], "high": max(prices), "low": min(prices), "close": prices[-1], "traded": sum(self.traded[ticker].get(x, 0) for x in range(at, last + 1))})
            at = last + 1
        price = self.shown(ticker, t)
        page = self.row(found) | {"as_of": self.as_of(), "begin": self.shown(ticker, begin), "first": begin, "range": range_, "range_label": label, "range_since": since, "range_change": change(self.shown(ticker, begin), price),
                                  "points": points, "news": [n for n in self.news_rows(ticker) if n["tick"] >= begin or range_ == "today"][:5]}
        if self.has_fund:
            page["ranges"] = [[name, value[0]] for name, value in (RANGES | {"year": YEAR}).items()]
            if ticker == FUND[0]:
                page |= {"kind": "fund", "about": "One BKY8 is all eight companies in equal parts. On average it grows by 3% in 30 days, but it can still go down. It is play money.",
                         "inside": [{"ticker": c[0], "name": c[1], "month": change(self.shown(c[0], t - 30 * DAY), self.shown(c[0], t)),
                                     "year": change(self.shown(c[0], t - 365 * DAY), self.shown(c[0], t)), "year_since": None} for c in COMPANIES]}
        each = self.buy(ticker)
        most = me["coins"] * 100 // (each * 101)
        return {"company": page, "menu": [{"ticker": c[0], "name": c[1], "price": self.shown(c[0], t)} for c in ([FUND] if self.has_fund else []) + COMPANIES], "mine": {"qty": own["qty"], "paid": own["paid"], "worth": own["qty"] * self.sell(ticker), "watching": ticker in me["watching"], "coins": me["coins"], "enough_for": most}, "state": self.state()}

    def side_sum(self, ticker, side, qty):
        each = self.buy(ticker) if side == "buy" else self.sell(ticker)
        gross = each * qty
        fee = up(gross, 100)
        return {"each": each, "gross": gross, "fee": fee, "total": gross + fee if side == "buy" else gross - fee}

    def sums(self, me, ticker, qty):
        self.find(ticker)
        if qty < 1:
            raise No("bad_value", MESSAGES["bad_value"], 400)
        buy, sell = (self.side_sum(ticker, s, qty) for s in ("buy", "sell"))
        return {"ticker": ticker, "qty": qty, "tick": self.tick(), "fee_percent": 1, "buy": buy, "sell": sell, "back_and_forth": buy["total"] - sell["total"]}

    def check_order(self, me, ticker, side, qty):
        """What the bot would refuse. Gives the sum."""
        self.find(ticker)
        if qty is None:
            qty = me["shares"].get(ticker, {"qty": 0})["qty"]
        if type(qty) is not int or qty < 1:
            raise No("bad_value", MESSAGES["bad_value"], 400)
        if ticker in self.paused:
            raise No("halted", MESSAGES["halted"])
        s = self.side_sum(ticker, side, qty)
        own = me["shares"].get(ticker, {"qty": 0, "paid": 0})
        if side == "sell":
            if own["qty"] < qty:
                raise No("not_enough_shares", f"You only have {own['qty']:,} share{'' if own['qty'] == 1 else 's'} of this company." if own["qty"] else "You have no shares of this company.", detail=own["qty"])
            return qty, s
        if not self.can_buy:
            raise No("buying_closed", MESSAGES["buying_closed"])
        if s["total"] < 1000:
            raise No("too_small", "Buy for at least 1,000 shards.", detail=1000)
        if me["coins"] < s["total"]:
            raise No("not_enough_shards", f"You only have {me['coins']:,} shards. Buy fewer.", detail=me["coins"])
        if own["paid"] + s["total"] > LIMITS["company"]:
            raise No("company_player_limit", f"You can hold up to {LIMITS['company']:,} in one company. Buy fewer, or pick another one.", detail=LIMITS["company"])
        if sum(p["paid"] for p in me["shares"].values()) + s["total"] > LIMITS["player"]:
            raise No("player_limit", f"You can hold up to {LIMITS['player']:,} in shares. Sell some first, or buy fewer.", detail=LIMITS["player"])
        return qty, s

    def quote(self, me, body):
        side = body.get("side")
        if side not in ("buy", "sell"):
            raise No("bad_request", "That request does not look right.", 400)
        ticker = body.get("ticker")
        qty, s = self.check_order(me, ticker, side, body.get("qty"))
        t, own = self.tick(), me["shares"].get(ticker)
        cost = own["paid"] * qty // own["qty"] if side == "sell" else 0
        return {"ticker": ticker, "name": self.find(ticker)[1], "side": side, "qty": qty, **s, "fee_percent": 1, "price": self.shown(ticker, t), "tick": t, "holds_until": iso(tick_time(t + 1)), "until": clock(tick_time(t + 1)),
                "coins": me["coins"], "coins_after": me["coins"] + (s["total"] if side == "sell" else -s["total"]), "profit": s["total"] - cost if side == "sell" else None, "key": "".join(self.chance.choice("abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789") for _ in range(24))} | (
                    {"note": "Prices can go down. This is play money."} if self.has_fund and side == "buy" else {})

    def book(self, me, ticker, side, qty, tick):
        """Shares change hands."""
        price = self.shown(ticker, tick)
        each = up(price * 10_025, 10_000) if side == "buy" else price * 9_975 // 10_000
        gross, fee = each * qty, up(each * qty, 100)
        own = me["shares"].setdefault(ticker, {"qty": 0, "paid": 0})
        cost = own["paid"] * qty // own["qty"] if side == "sell" else 0
        own["qty"] += qty if side == "buy" else -qty
        own["paid"] += gross + fee if side == "buy" else -cost
        if not own["qty"]:
            del me["shares"][ticker]
        o = {"id": 3600 + sum(len(p["orders"]) for p in self.people.values()) * 7, "time": iso(tick_time(tick)), "tick": tick, "ticker": ticker, "name": self.find(ticker)[1], "side": side, "qty": qty, "each": each, "gross": gross, "fee": fee,
             "total": gross + fee if side == "buy" else gross - fee, "profit": gross - fee - cost if side == "sell" else None, "origin": "order", "after_split": False}
        me["orders"].insert(0, o)
        self.traded[ticker][tick] = self.traded[ticker].get(tick, 0) + qty
        return o

    def order(self, me, body):
        """The key first: the same confirmation twice is one order, and the second one gets the first result."""
        fields = tuple(body.get(k) for k in ("ticker", "side", "qty", "each", "total", "tick"))
        done = me["keys"].get(body.get("key"))
        if done:
            if done[0] != fields:
                raise No("key_used", MESSAGES["key_used"])
            return self.receipt(me, done[1], True)
        qty, s = self.check_order(me, body.get("ticker"), body.get("side"), body.get("qty"))
        if body.get("tick") != self.tick() or (body.get("each"), body.get("total")) != (s["each"], s["total"]):
            same = body.get("each") == s["each"]
            raise No("price_moved", (f"A new quarter of an hour started while you were looking. The price is still {number(s['each'])}." if same else f"The price moved from {number(body.get('each') or 0)} to {number(s['each'])} while you were looking.")
                     + (" Your shards are untouched." if body.get("side") == "buy" else " Your shares are untouched."), detail=s["each"])
        o = self.book(me, body["ticker"], body["side"], qty, self.tick())
        me["coins"] += o["total"] if o["side"] == "sell" else -o["total"]
        me["keys"][body["key"]] = (fields, o)
        self.executed.append((me["id"], "order", o["side"], o["ticker"], o["qty"], o["total"]))
        return self.receipt(me, o, False)

    @staticmethod
    def receipt(me, o, repeated):
        return {**{k: o[k] for k in ("id", "ticker", "name", "side", "qty", "each", "gross", "fee", "total", "profit", "origin", "time")}, "coins": me["coins"], "repeated": repeated}

    def shares(self, me):
        t = self.tick()
        rows = []
        for ticker, own in me["shares"].items():
            worth = own["qty"] * self.sell(ticker)
            rows.append({"ticker": ticker, "name": self.find(ticker)[1], "qty": own["qty"], "each": self.sell(ticker), "worth": worth, "paid": own["paid"], "change": change(own["paid"], worth), "status": "paused" if ticker in self.paused else "open"})
        rows.sort(key=lambda r: -r["worth"])
        worth, paid = sum(r["worth"] for r in rows), sum(r["paid"] for r in rows)
        path, first = [], t - 30 * DAY
        for at in range(first, t + 1, 16):
            at = min(at, t)
            held = {}
            for o in reversed(me["orders"]):
                if o["tick"] <= at:
                    h = held.setdefault(o["ticker"], [0, 0])
                    cost = 0 if o["side"] == "buy" else h[1] * o["qty"] // h[0]
                    h[0] += o["qty"] if o["side"] == "buy" else -o["qty"]
                    h[1] += o["total"] if o["side"] == "buy" else -cost
            path.append({"tick": at, "time": iso(tick_time(at)), "worth": sum(q * (self.shown(k, at) * 9_975 // 10_000) for k, (q, _) in held.items()), "paid": sum(p for _, p in held.values())})
        path.append({"tick": t, "time": iso(tick_time(t)), "worth": worth, "paid": paid})
        recent = [o for o in me["orders"] if o["side"] == "buy" and o["tick"] > t - DAY]
        return {"as_of": self.as_of(), "shares": rows, "worth": worth, "paid": paid, "change": change(paid, worth), "coins": me["coins"], "fee_percent": 1, "watching": list(me["watching"]),
                "limits": {"shares": LIMITS["player"], "room": max(0, min(LIMITS["player"] - paid, me["coins"])), "buys_24h": len(recent), "max_buys_24h": LIMITS["buys"], "bought_24h": sum(o["total"] for o in recent), "max_bought_24h": LIMITS["bought"]},
                "range": "month", "path": path, "state": self.state()}

    def watch(self, me, ticker, on):
        self.find(ticker)
        me["watching"] = [t for t in me["watching"] if t != ticker] + ([ticker] if on else [])
        return {"ticker": ticker, "watching": on}

    GUIDE_TEXT = [("What you buy", "A share here is play money in an invented company. The price is chance: every quarter of an hour it moves a little, and nobody can know which way."),
                  ("News", "News moves a price once, in the same quarter of an hour. On average news is worth nothing, so reading it first does not help."),
                  ("Who you trade with", "The Bucky Market Maker is a program, not a player. It buys and sells at the listed price, never looks at pending orders, and your trades do not move the price."),
                  ("What it costs", "You buy 0.25% above the price and sell 0.25% below it, in whole shards. On top of that comes a fee of 1%, rounded up. Buying and selling again costs about 2.5%."),
                  ("What can happen", "A company that moves more than 12% in a day pauses for an hour. Above 100,000 one share becomes 10. Below 1,000 the company leaves and you are paid the sell price without a fee."),
                  ("Limits", "You can hold up to 2,500,000 in shares, less at a low level, and up to 1,000,000 in one company. You can buy 20 times in 24 hours. Selling has no limit.")]

    # ======================================================================= #
    # The market
    # ======================================================================= #
    def fill_market(self):
        """Offers and two weeks of sales. The players behind them do not exist."""
        for no, _, _, _, _, base in ITEMS:
            busy = {116: 9, 144: 7, 101: 5, 112: 4, 115: 3, 136: 3, 111: 2}.get(no, 0)
            level = base * self.chance.uniform(0.85, 1.2)
            for ago in range(14 * 24, 0, -1):
                if busy and self.chance.random() < busy / 90:
                    each = round(level * self.chance.uniform(0.93, 1.08) * (1 + (14 * 24 - ago) / 4000) / 100) * 100
                    self.sale_nr += 1
                    self.sales.append({"id": self.sale_nr, "offer": 0, "when": self.now() - dt.timedelta(hours=ago), "seller": "x", "buyer": "y", "item": no, "qty": self.chance.randint(1, 5), "each": max(100, each), "tax": 0})
            for _ in range(busy):
                self.add_offer("sell", "x", no, (q := self.chance.randint(1, 8)), round(level * self.chance.uniform(1.02, 1.5) / 100) * 100, self.chance.choice([19, 43, 67, 163]), q)
            for _ in range(busy // 2):
                self.add_offer("bid", "x", no, (q := self.chance.randint(1, 6)), round(level * self.chance.uniform(0.75, 0.97) / 100) * 100, self.chance.choice([19, 67, 163]), q)
        self.add_offer("sell", "x", 111, 2, 480_000, 67, 2)          # twelve times the usual price: asks a second time
        self.add_offer("sell", "x", 134, 40, 71_000, 67, 40)

    def add_offer(self, kind, owner, no, qty, each, hours, left, partial=True):
        self.nr += 1
        self.offers[self.nr] = {"id": self.nr, "kind": kind, "owner": owner, "item": no, "qty_total": qty, "qty": left, "each": each, "ends": self.now() + dt.timedelta(hours=hours), "version": 1, "status": "open", "partial": partial}
        return self.offers[self.nr]

    def item(self, no):
        for n, key, name, emoji, rarity, base in ITEMS:
            if n == no:
                return {"no": n, "key": key, "name": name, "emoji": emoji, "rarity": rarity, "base": base}
        raise No("no_item", MARKET_SAYS["no_item"], 404)

    def moment(self):
        n = self.now()
        return {"time": iso(n), "text": f"{n.day} {n:%b}, {n:%H:%M} UTC"}

    def reference(self, no):
        prices = sorted(s["each"] for s in [s for s in self.sales if s["item"] == no][-10:])
        if self.buying and len(prices) >= 3:
            mid = len(prices) // 2
            price = prices[mid] if len(prices) % 2 else (prices[mid - 1] + prices[mid]) // 2
            return {"price": price, "basis": "sales", "text": f"recent median ({price:,})"}
        base = self.item(no)["base"]
        return {"price": base, "basis": "base", "text": f"base value ({base:,}, no recent sales)"}

    def level(self, kind, no, each):
        ref = self.reference(no)["price"]
        times = each / ref if kind == "sell" else ref / each
        return ("fair" if times <= 1.5 else "above" if times <= 3 else "high" if times <= 10 else "extreme"), times

    LABEL = {"fair": "Fair", "above": "Above average", "high": "High", "extreme": "Extreme"}

    def compared(self, kind, no, each):
        _, times = self.level(kind, no, each)
        shown = f"{times:.1f}".removesuffix(".0") if times < 10 else f"{round(times):,}"
        return f"{each:,} each is about {shown}x{' below' if kind == 'bid' else ''} the {self.reference(no)['text']}."

    def price_check(self, kind, no, each):
        if not self.buying:
            return None
        level, _ = self.level(kind, no, each)
        text = f"Fair. Reference: {self.reference(no)['text']}." if level == "fair" else f"{self.LABEL[level]}. {self.compared(kind, no, each)}"
        return {"level": level, "text": self.LABEL[level], "reference": self.reference(no), "lines": [{"text": text, "warning": level != "fair"}], "guide": GUIDE}

    def left_in_words(self, o):
        minutes = max(0, int((o["ends"] - self.now()).total_seconds()) // 60)
        days, hours = minutes // 1440, minutes // 60 % 24
        return f"{days}d {hours}h" if days else f"{hours}h {minutes % 60}m"

    def offer_row(self, me, o):
        level = self.level(o["kind"], o["item"], o["each"])[0] if self.buying else None
        return {"id": o["id"], "kind": o["kind"], "item": self.item(o["item"]), "qty": o["qty"], "qty_total": o["qty_total"], "partial": o["partial"], "each": o["each"], "total": o["qty"] * o["each"], "ends": iso(o["ends"]), "ends_in": self.left_in_words(o),
                "version": o["version"], "level": level and {"code": level, "text": self.LABEL[level]}, "mine": o["owner"] == me["id"]}

    def open_offers(self, kind=None, no=None):
        return [o for o in self.offers.values() if o["status"] == "open" and kind in (None, o["kind"]) and no in (None, o["item"])]

    def summary(self, no):
        sells, bids = ([o["each"] for o in self.open_offers(k, no)] for k in ("sell", "bid"))
        return len(sells), min(sells, default=None), max(bids, default=None), len(sells) + len(bids)

    def start(self, me):
        rows = []
        for no, *_ in ITEMS:
            sells, lowest, highest, count = self.summary(no)
            if count:
                level = self.level("sell", no, lowest)[0] if lowest and self.buying else None
                rows.append({"item": self.item(no), "offers": count, "sell_offers": sells, "lowest_sell": lowest, "highest_bid": highest, "reference": self.reference(no), "level": level and {"code": level, "text": self.LABEL[level]}})
        rows.sort(key=lambda r: -r["offers"])
        return {"as_of": self.moment(), "popular": rows[:6], "items_with_offers": len(rows), "sell_offers": len(self.open_offers("sell")), "mine": {"open": len(self.own(me)), "most": 10, "coins": me["coins"]},
                "state": {"can_buy": self.buying, "can_message": self.buying}, "messages": me["messages"], "tax_percent": 2, "hours": [24, 72, 168], "numbers": True}

    def own(self, me):
        return [o for o in self.open_offers() if o["owner"] == me["id"]]

    def items(self, me):
        rows = []
        for no, *_ in ITEMS:
            sells, lowest, highest, _ = self.summary(no)
            rows.append(self.item(no) | {"owned": me["items"].get(no, 0), "sell_offers": sells, "lowest_sell": lowest, "highest_bid": highest, "can_sell": no not in MOST_OWNED, "most_owned": MOST_OWNED.get(no)})
        return {"as_of": self.moment(), "coins": me["coins"], "items": rows}

    def listed(self, me, kind, no, sort, most=100):
        key = {"newest": lambda o: -o["id"], "ending": lambda o: o["ends"], "fairest": lambda o: self.level(kind, o["item"], o["each"])[1]}.get(sort, lambda o: o["each"] if kind == "sell" else -o["each"])
        rows = sorted(self.open_offers(kind, no), key=key)
        return {"offers": [self.offer_row(me, o) for o in rows[:most]], "total": len(rows)}

    def item_page(self, me, no):
        item, (sells, lowest, highest, _) = self.item(no), self.summary(no)
        sales = [s for s in self.sales if s["item"] == no and s["when"] > self.now() - dt.timedelta(days=14)]
        days = []
        for back in range(14, -1, -1):
            date = (self.now() - dt.timedelta(days=back)).date()
            day = sorted(s["each"] for s in sales if s["when"].date() == date)
            days.append({"date": date.isoformat(), "sales": len(day), "items_sold": sum(s["qty"] for s in sales if s["when"].date() == date), "low": day[0] if day else None, "high": day[-1] if day else None, "median": day[len(day) // 2] if day else None})
        out = {"as_of": self.moment(), "item": item, "average": None, "sales": None, "items_sold": None, "trend": None, "warning": None, "days": []}
        if self.buying:
            half = [[s["each"] for s in sales if (s["when"] > self.now() - dt.timedelta(days=7)) == new] for new in (False, True)]
            trend = round((sum(half[1]) / len(half[1])) / (sum(half[0]) / len(half[0])) * 100 - 100) if min(map(len, half)) >= 3 else None
            out |= {"average": sum(s["each"] for s in sales) // len(sales) if sales else None, "sales": len(sales), "items_sold": sum(s["qty"] for s in sales), "days": days,
                    "trend": None if trend is None else {"percent": trend, "text": f"{'up' if trend > 0 else 'down'} {abs(trend)}% on the week before" if trend else "flat against the week before"}}
        return out | {"reference": self.reference(no), "sell_offers": sells, "lowest_sell": lowest, "highest_bid": highest, "guide": GUIDE, "mine": {"owned": me["items"].get(no, 0), "coins": me["coins"], "can_sell": no not in MOST_OWNED, "most_owned": MOST_OWNED.get(no)},
                      "selling": self.listed(me, "sell", no, None, 10), "bidding": self.listed(me, "bid", no, None, 10), "state": {"can_buy": self.buying}}

    def after(self, me, what):
        rows = [s["id"] for s in self.sales if me["id"] in (s["seller"], s["buyer"])] if what == "sale" else [o["id"] for o in self.offers.values() if o["owner"] == me["id"]]
        return max(rows, default=0)

    def look(self, me, no, qty):
        o = self.offers.get(no)
        if not self.buying:
            raise No("buying_closed", MARKET_SAYS["buying_closed"])
        if not o or o["status"] != "open":
            raise No("gone", MARKET_SAYS["gone"])
        if o["owner"] == me["id"]:
            raise No("own_offer", MARKET_SAYS["own_offer"])
        buying, owned = o["kind"] == "sell", me["items"].get(o["item"], 0)
        qty = o["qty"] if qty is None else qty
        if type(qty) is not int or qty < 1:
            raise No("bad_value", MARKET_SAYS["bad_value"], 400)
        if not o["partial"] and qty != o["qty"]:
            raise No("whole_only", f"This one only goes as a whole. Take all {o['qty']:,} at once, or look for another one.", detail=o["qty"])
        if qty > o["qty"]:
            raise No("not_enough_left", f"Only {o['qty']:,} left on this offer. Choose a smaller amount.", detail=o["qty"])
        gross = qty * o["each"]
        if buying and gross > me["coins"]:
            raise No("not_enough_shards", f"You only have {me['coins']:,} shards.", detail=me["coins"])
        if not buying and qty > owned:
            raise No("not_enough_items", f"You only have {owned:,}x of this item.", detail=owned)
        tax = 0 if buying else up(gross * 2, 100)
        level = self.level(o["kind"], o["item"], o["each"])[0]
        sign, total = 1 if buying else -1, gross - tax
        return {"as_of": self.moment(), "id": no, "version": o["version"], "kind": o["kind"], "side": "buy" if buying else "sell", "item": self.item(o["item"]), "qty": qty, "left": o["qty"], "partial": o["partial"],
                "most": min(o["qty"], me["coins"] // o["each"] if buying else owned), "each": o["each"], "gross": gross, "tax": tax, "tax_percent": 2, "total": total, "ends": iso(o["ends"]), "check": self.price_check(o["kind"], o["item"], o["each"]),
                "second_question": f"Extreme price. {self.compared(o['kind'], o['item'], o['each'])} This cannot be undone." if level == "extreme" else None, "poster_trades": 33 if no % 2 else 1, "coins": me["coins"], "coins_after": me["coins"] - sign * total,
                "owned": owned, "owned_after": owned + sign * qty, "after": self.after(me, "sale")}

    def take(self, me, no, body):
        o = self.offers.get(no)
        mine = next((s for s in self.sales if s["offer"] == no and s.get("by") == me["id"] and s["id"] > (body.get("after") or 0)), None)
        if mine:                                                    # this very trade is there already
            return self.sold(me, mine, True)
        q = self.look(me, no, body.get("qty"))
        if body.get("version") != o["version"] or body.get("total") != q["total"]:
            raise No("changed", MARKET_SAYS["changed"])
        if body.get("level") != q["check"]["level"]:
            raise No("price_check_changed", MARKET_SAYS["price_check_changed"])
        if q["second_question"] and body.get("confirmed") is not True:
            raise No("confirm_extreme", MARKET_SAYS["confirm_extreme"])
        o["qty"] -= q["qty"]
        o["version"] += 1
        o["status"] = "open" if o["qty"] else "closed"
        me["coins"], me["items"][o["item"]] = q["coins_after"], q["owned_after"]
        self.sale_nr += 1
        buying = q["side"] == "buy"
        s = {"id": self.sale_nr, "offer": no, "when": self.now(), "seller": o["owner"] if buying else me["id"], "buyer": me["id"] if buying else o["owner"], "by": me["id"], "item": o["item"], "qty": q["qty"], "each": o["each"], "tax": q["tax"]}
        self.sales.append(s)
        self.executed.append((me["id"], "take", q["side"], no, q["qty"], q["total"]))
        return self.sold(me, s, False)

    def sold(self, me, s, repeated):
        return self.trade_row(me, s) | {"coins": me["coins"], "owned": me["items"].get(s["item"], 0), "repeated": repeated}

    def trade_row(self, me, s):
        sold, gross = s["seller"] == me["id"], s["qty"] * s["each"]
        return {"id": s["id"], "offer": s["offer"], "time": iso(s["when"]), "side": "sell" if sold else "buy", "item": self.item(s["item"]), "qty": s["qty"], "each": s["each"], "gross": gross, "tax": s["tax"] if sold else 0, "total": gross - s["tax"] if sold else gross}

    def warning(self, kind, no, each):
        ref = self.reference(no)
        far = each > ref["price"] * 10 or each * 10 < ref["price"]
        return f"Check your price. {each:,} each is {'far above' if each > ref['price'] else 'far below'} the {'recent median' if ref['basis'] == 'sales' else 'base value of this item'} ({ref['price']:,}). Is that what you meant? It is allowed." if far else None

    def draft(self, me, body):
        kind, no, qty, each, hours = (body.get(k) for k in ("kind", "item", "qty", "each", "hours"))
        if kind not in ("sell", "bid") or hours not in (24, 72, 168):
            raise No("bad_request", "That request does not look right.", 400)
        item, owned = self.item(no), me["items"].get(no, 0)
        if type(qty) is not int or type(each) is not int or qty < 1 or each < 1:
            raise No("bad_value", MARKET_SAYS["bad_value"], 400)
        gross, selling = qty * each, kind == "sell"
        if gross > 10**15 or qty > 10**6:
            raise No("too_large", f"That total is too large. The most is {10**15:,}.")
        if len(self.own(me)) >= 10:
            raise No("too_many_offers", "You already have 10 open offers. Cancel one first.", detail=10)
        if selling and qty > owned:
            raise No("not_enough_items", f"You only have {owned:,}x of this item.", detail=owned)
        if not selling and gross > me["coins"]:
            raise No("not_enough_shards", f"You only have {me['coins']:,} shards.", detail=me["coins"])
        tax = up(gross * 2, 100) if selling else 0
        return {"as_of": self.moment(), "kind": kind, "item": item, "qty": qty, "each": each, "hours": hours, "partial": body.get("partial") is not False, "gross": gross, "tax": tax, "tax_percent": 2, "total": gross - tax, "check": self.price_check(kind, no, each), "warning": self.warning(kind, no, each),
                "coins": me["coins"], "coins_after": me["coins"] if selling else me["coins"] - gross, "owned": owned, "owned_after": owned - qty if selling else owned, "after": self.after(me, "offer")}

    def post(self, me, body):
        same = next((o for o in self.offers.values() if o["owner"] == me["id"] and o["id"] > (body.get("after") or 0)), None)
        if same:
            if (same["kind"], same["item"], same["qty_total"], same["each"], same["partial"]) != (*(body.get(k) for k in ("kind", "item", "qty", "each")), body.get("partial") is not False):
                raise No("changed", MARKET_SAYS["changed"])
            return self.own_offer(me, same, True)
        q = self.draft(me, body)
        if body.get("total") != q["gross"]:
            raise No("changed", MARKET_SAYS["changed"])
        if q["warning"] and body.get("confirmed") is not True:
            raise No("confirm_price", MARKET_SAYS["confirm_price"])
        me["coins"], me["items"][q["item"]["no"]] = q["coins_after"], q["owned_after"]
        o = self.add_offer(q["kind"], me["id"], q["item"]["no"], q["qty"], q["each"], q["hours"], q["qty"], q["partial"])
        self.executed.append((me["id"], "post", q["kind"], q["item"]["no"], q["qty"], q["gross"]))
        return self.own_offer(me, o, False)

    def own_offer(self, me, o, repeated):
        return {"offer": self.offer_row(me, o), "status": o["status"], "coins": me["coins"], "owned": me["items"].get(o["item"], 0), "repeated": repeated}

    def my_offer(self, me, no):
        o = self.offers.get(no)
        if not o or o["owner"] != me["id"]:
            raise No("no_offer", MARKET_SAYS["no_offer"], 404)
        return o

    def new_price(self, me, no, each, body=None):
        """`body` None: only the sum. The same price twice is not a second change."""
        o = self.my_offer(me, no)
        if o["status"] != "open":
            raise No("closed", MARKET_SAYS["closed"])
        if type(each) is not int or each < 1:
            raise No("bad_value", MARKET_SAYS["bad_value"], 400)
        if body and o["each"] == each and o["version"] == body.get("version", 0) + 1:
            return self.own_offer(me, o, True)
        if o["qty"] != o["qty_total"]:
            raise No("partly_filled", MARKET_SAYS["partly_filled"])
        extra = (each - o["each"]) * o["qty"] if o["kind"] == "bid" else 0
        if extra > me["coins"]:
            raise No("not_enough_shards", f"You only have {me['coins']:,} shards.", detail=me["coins"])
        warning = self.warning(o["kind"], o["item"], each)
        if body is None:
            return {"as_of": self.moment(), "id": no, "version": o["version"], "kind": o["kind"], "item": self.item(o["item"]), "qty": o["qty"], "each_now": o["each"], "each": each, "gross": o["qty"] * each, "check": self.price_check(o["kind"], o["item"], each), "warning": warning,
                    "coins": me["coins"], "coins_after": me["coins"] - extra}
        if body.get("version") != o["version"]:
            raise No("changed", MARKET_SAYS["changed"])
        if warning and body.get("confirmed") is not True:
            raise No("confirm_price", MARKET_SAYS["confirm_price"])
        me["coins"] -= extra
        o["each"], o["version"] = each, o["version"] + 1
        self.executed.append((me["id"], "price", no, each))
        return self.own_offer(me, o, False)

    def cancel(self, me, no):
        o = self.my_offer(me, no)
        repeated, selling = o["status"] == "cancelled", o["kind"] == "sell"
        if o["status"] not in ("open", "cancelled"):
            raise No("closed", MARKET_SAYS["closed"])
        if not repeated:
            o["status"] = "cancelled"
            if selling:
                me["items"][o["item"]] = me["items"].get(o["item"], 0) + o["qty"]
            else:
                me["coins"] += o["qty"] * o["each"]
            self.executed.append((me["id"], "cancel", no))
        return {"id": no, "kind": o["kind"], "item": self.item(o["item"]), "back": {"items": o["qty"] if selling else 0, "shards": 0 if selling else o["qty"] * o["each"]}, "coins": me["coins"], "owned": me["items"].get(o["item"], 0), "repeated": repeated}

    def mine(self, me):
        own = sorted(self.own(me), key=lambda o: -o["id"])
        return {"as_of": self.moment(), "offers": [self.offer_row(me, o) | {"can_change_price": o["qty"] == o["qty_total"]} for o in own], "open": len(own), "most": 10, "coins": me["coins"],
                "waiting": {"shards": sum(o["qty"] * o["each"] for o in own if o["kind"] == "bid"), "items": sum(o["qty"] for o in own if o["kind"] == "sell")}}

    def history(self, me):
        if not self.buying:
            raise No("buying_closed", MARKET_SAYS["buying_closed"])
        return {"as_of": self.moment(), "trades": [self.trade_row(me, s) for s in sorted(self.sales, key=lambda s: s["when"], reverse=True) if me["id"] in (s["seller"], s["buyer"])]}

    # ======================================================================= #
    # The addresses
    # ======================================================================= #
    def answer(self, method, path, query, body, user):
        """(status, object) as the backend would give it, or None for an address that is not of these two apps."""
        if path.startswith("/api/preview/"):
            return self.happen(path.rsplit("/", 1)[1])
        found = re.match(r"^/api/v1/me/(exchange|market)(?:/(.*))?$", path)
        if not found:
            return None
        # The policy layer (scope="self"): nobody, or a request that names somebody else, does nothing.
        if not user:
            return 401, {"ok": False, "error": {"code": "not_signed_in", "message": "Unauthorized"}}
        if query.get("user_id") not in (None, user["id"]):
            return 400, {"ok": False, "error": {"code": "bad_request", "message": "This works on your own account; 'user_id' can only point to you."}}
        with self.lock:
            self.grow()
            me = self.who(user)
            try:
                out = (self.exchange if found[1] == "exchange" else self.market)(method, (found[2] or "").split("/") if found[2] else [], query, body, me)
            except No as no:
                return no.status, {"ok": False, "error": {"code": no.code, "message": no.message}, "detail": no.detail}
        if out is None:
            return 404, {"error": "Not found"}
        if self.lost and method != "GET" and not path.endswith("quote"):
            raise ConnectionAbortedError("carried out, and the answer got lost")
        return 200, {"ok": True, "data": copy.deepcopy(out)}

    def exchange(self, method, parts, query, body, me):
        match (method, *parts):
            case ("GET",): return self.board(me)
            case ("GET", "companies", ticker): return self.company(me, ticker, query.get("range", "today"))
            case ("GET", "companies", ticker, "sums"): return self.sums(me, ticker, int(query["qty"]))
            case ("GET", "shares"): return self.shares(me)
            case ("GET", "orders"): return {"orders": me["orders"]}
            case ("GET", "news"): return {"as_of": self.as_of(), "news": self.news_rows(query.get("ticker"))}
            case ("GET", "guide"): return {"guide": [{"title": t, "text": x} for t, x in self.GUIDE_TEXT], "advice": "A guide, not advice. You can lose shards."}
            case ("POST", "quote"): return self.quote(me, body)
            case ("POST", "orders"): return self.order(me, body)
            case ("PUT" | "DELETE", "watchlist", ticker): return self.watch(me, ticker, method == "PUT")
        return None

    def market(self, method, parts, query, body, me):
        match (method, *parts):
            case ("GET",): return self.start(me)
            case ("GET", "items"): return self.items(me)
            case ("GET", "items", no): return self.item_page(me, int(no))
            case ("GET", "offers"):
                kind, no = query.get("kind", "sell"), int(query["item"]) if "item" in query else None
                sort = query.get("sort") or ("cheapest" if no else "fairest" if self.buying else "newest")
                return {"as_of": self.moment(), "kind": kind, "item": None if no is None else self.item(no), "sort": sort, **self.listed(me, kind, no, sort)}
            case ("GET", "mine"): return self.mine(me)
            case ("GET", "history"): return self.history(me)
            case ("POST", "offers", no, "quote"): return self.look(me, int(no), body.get("qty"))
            case ("POST", "offers", no, "take"): return self.take(me, int(no), body)
            case ("POST", "quote"): return self.draft(me, body)
            case ("POST", "offers"): return self.post(me, body)
            case ("POST", "offers", no, "price", "quote"): return self.new_price(me, int(no), body.get("each"))
            case ("PUT", "offers", no, "price"): return self.new_price(me, int(no), body.get("each"), body)
            case ("DELETE", "offers", no): return self.cancel(me, int(no))
            case ("PUT" | "DELETE", "messages"):
                me["messages"] = method == "PUT"
                return {"messages": me["messages"]}
        return None

    def happen(self, what):
        with self.lock:
            if what in ("lost", "found"):
                self.lost = what == "lost"
            elif what == "tick":
                self.extra += TICK
            elif what == "pause":
                self.paused ^= {"GOLDWR"}
            elif what == "closed":
                self.can_buy = self.buying = not self.can_buy
            else:
                return 404, {"error": "lost, found, tick, pause or closed"}
        return 200, {"done": what, "answers_get_lost": self.lost, "paused": sorted(self.paused), "buying_open": self.can_buy, "as_of": self.as_of()["text"]}


#: A Monday evening, the same as in the examples of the API.
MONDAY = dt.datetime(2026, 12, 21, 18, 0, 5, tzinfo=dt.timezone.utc)


def put_in(stand, *, now=MONDAY, seed=7, exchange=True, market=True, fund=False):
    """Give the preview server a bot for these two apps, and turn their switches on or off. Gives the made-up world."""
    world = Trade(now, seed, fund)
    before = stand.wereld.antwoord

    def answer(method, path, query, body, user):
        out = world.answer(method, path, query, body, user)
        return before(method, path, query, body, user) if out is None else out

    stand.wereld.antwoord = answer
    status, text = stand.features
    features = json.loads(text)
    features["features"] |= {"stocks_vm": exchange, "market_vm": market}
    stand.features = (status, json.dumps(features))
    return world


def main():
    p = argparse.ArgumentParser(description="Local preview of the Exchange and Market apps in vm.html. Nothing is real.")
    p.add_argument("--port", type=int, default=8973)
    p.add_argument("--choose", action="store_true", help="pick an account on the sign-in page")
    p.add_argument("--closed", action="store_true", help="with the switches stocks_vm and market_vm off")
    a = p.parse_args()
    srv, stand, address = vps.maak(a.port, altijd_ingelogd=not a.choose, kies=a.choose)
    put_in(stand, now=None, exchange=not a.closed, market=not a.closed)
    print(f"Open {address}/vm.html, then Start, then Exchange or Market   (Ctrl+C stops the server)", flush=True)
    print(f"Make something happen: {address}/api/preview/lost  found  tick  pause  closed", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
