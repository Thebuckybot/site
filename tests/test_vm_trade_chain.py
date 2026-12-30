"""Exchange and Market in vm.html against the REAL backend, the REAL bot code and a REAL MySQL (23-12-2026).

Everything about shards and items is tested here and not on the made-up bot: see tests/vm_trade_chain.py for what runs and what it
can never touch. Without that checkout or without mysqld these tests are skipped, with the reason.

Part 1 (this file) has no browser: what the server promises, because the screens lean on it.
Part 2 (test_vm_trade_money.py) presses the buttons.

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-beurs python -m pytest tests/test_vm_trade_chain.py -rs
"""
from __future__ import annotations

import json
import pathlib
import re
import sys
import urllib.error
import urllib.request

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_data as data  # noqa: E402
import vm_trade_chain as vtc  # noqa: E402
import vm_trade_sim as sim  # noqa: E402

SITE = pathlib.Path(__file__).resolve().parent.parent
EXCHANGE, MARKET = "/api/v1/me/exchange", "/api/v1/me/market"
ORDER = ("ticker", "side", "qty", "each", "total", "tick", "key")
CHIP, NO = "lucky_chip", 116

pytest_plugins = ["vm_trade_fixtures"]
pytestmark = pytest.mark.usefixtures("quiet")


def ask(chain, player, method, path, body=None):
    """One request of this player, the way the page sends it. Gives (status, the data or the error)."""
    r = urllib.request.Request(chain.address + path, data=None if body is None else json.dumps(body).encode(), method=method,
                               headers={"Content-Type": "application/json", "Origin": "https://buckybot.app", "Cookie": f"bucky_session={player['token']}"})
    try:
        with urllib.request.urlopen(r, timeout=30) as answer:
            status, said = answer.status, json.loads(answer.read())
    except urllib.error.HTTPError as e:
        status, said = e.code, json.loads(e.read())
    return status, said


def good(outcome):
    status, said = outcome
    assert status == 200 and said["ok"] is True, outcome
    return said["data"]


def quote(chain, player, side="buy", qty=5, ticker="GOLDWR"):
    q = good(ask(chain, player, "POST", f"{EXCHANGE}/quote", {"ticker": ticker, "side": side, "qty": qty}))
    return q, {k: q[k] for k in ORDER}


# --------------------------------------------------------------------------- #
# The made-up bot of the preview speaks like the real one
# --------------------------------------------------------------------------- #
def shape(value):
    if isinstance(value, dict):
        return {k: shape(v) for k, v in value.items()}
    if isinstance(value, list):
        out = None
        for row in value:
            out = merged(out, shape(row))
        return [out]
    return None if value is None else "number" if isinstance(value, (int, float)) and not isinstance(value, bool) else type(value).__name__


def merged(a, b):
    if a is None or a == b:
        return b
    if b is None:
        return a
    if isinstance(a, dict) and isinstance(b, dict):
        return {k: merged(a.get(k), b.get(k)) for k in {**a, **b}}
    if isinstance(a, list) and isinstance(b, list):
        return [merged(a[0], b[0])]
    return f"{a} or {b}"


def differences(a, b, where=""):
    if a is None or b is None or a == b:
        return []
    if isinstance(a, dict) and isinstance(b, dict):
        return sum((differences(a[k], b[k], f"{where}.{k}") if k in a and k in b else [f"{where}.{k}: only the {'made-up' if k in a else 'real'} bot has it"] for k in sorted({**a, **b})), [])
    if isinstance(a, list) and isinstance(b, list):
        return differences(a[0], b[0], where + "[]")
    return [f"{where}: made-up {a}, real {b}"]


def test_the_made_up_bot_has_the_shapes_of_the_real_one(chain):
    """Every address of the two apps, asked of both. Another field or another kind of value turns this red."""
    world = sim.Trade(sim.MONDAY)
    other = chain.do("player", name="seller", coins=80_000_000, items={CHIP: 40})
    me = chain.do("player", name="mara", coins=9_000_000, items={CHIP: 20, "crowbar": 3})
    for kind, item, qty, each in (("sell", CHIP, 5, 1_600_000), ("bid", CHIP, 3, 1_300_000), ("sell", CHIP, 2, 40_000_000)):
        chain.do("offer", owner=other["id"], kind=kind, item=item, qty=qty, each=each)
    good(ask(chain, me, "POST", f"{EXCHANGE}/orders", quote(chain, me, qty=9)[1]))
    chain.do("tick", bp=20)
    _, sell = quote(chain, me, "sell", 4)
    chain.do("fresh")

    def both(method, path, body=None, sim_path=None, sim_body=None, who=me, user=data.OPERATOR):
        real = ask(chain, who, method, path, body)
        address, _, query = (sim_path or path).partition("?")
        made = world.answer(method, address, dict(p.split("=") for p in query.split("&")) if query else {}, sim_body if sim_body is not None else body or {}, user)
        assert real[0] == made[0], (path, real, made)
        return [f"{method} {path} {d}" for d in differences(shape(made[1]), shape(real[1]))]

    offers = good(ask(chain, me, "GET", f"{MARKET}/offers?kind=sell&item={NO}&sort=cheapest"))["offers"]
    world.who(data.OPERATOR)["coins"] = 9_000_000
    cheap = next(n for n, o in world.offers.items() if o["kind"] == "sell" and o["item"] == NO and o["owner"] == "x" and o["each"] < 2_000_000)
    ware = {"kind": "sell", "item": NO, "qty": 2, "each": 1_700_000, "hours": 24}
    found = both("GET", EXCHANGE, who={"token": ""}, user=None) + both("GET", f"{MARKET}?user_id=1")
    for path in ("", "/companies/GOLDWR", "/companies/GOLDWR?range=week", "/companies/SLTW?range=month", "/companies/GOLDWR/sums?qty=3", "/shares", "/orders", "/news", "/news?ticker=GOLDWR", "/guide"):
        found += both("GET", EXCHANGE + path)
    found += both("GET", f"{EXCHANGE}/companies/NOPE") + both("POST", f"{EXCHANGE}/quote", {"ticker": "GOLDWR", "side": "sell", "qty": 5}) + both("POST", f"{EXCHANGE}/quote", {"ticker": "GOLDWR", "side": "buy", "qty": 0})
    mine = world.answer("POST", f"{EXCHANGE}/quote", {}, {"ticker": "GOLDWR", "side": "sell", "qty": 4}, data.OPERATOR)[1]["data"]
    found += both("POST", f"{EXCHANGE}/orders", sell, sim_body={k: mine[k] for k in ORDER})
    found += both("PUT", f"{EXCHANGE}/watchlist/SLTW") + both("DELETE", f"{EXCHANGE}/watchlist/SLTW")
    for path in ("", "/items", f"/items/{NO}", "/items/111", "/offers", "/offers?kind=bid&sort=ending", f"/offers?kind=sell&item={NO}&sort=newest"):
        found += both("GET", MARKET + path)
    chain.do("fresh")
    found += both("POST", f"{MARKET}/offers/{offers[0]['id']}/quote", {"qty": 1}, sim_path=f"{MARKET}/offers/{cheap}/quote")
    look = good(ask(chain, me, "POST", f"{MARKET}/offers/{offers[0]['id']}/quote", {"qty": 1}))
    made = world.answer("POST", f"{MARKET}/offers/{cheap}/quote", {}, {"qty": 1}, data.OPERATOR)[1]["data"]
    body = lambda q: {"qty": 1, "version": q["version"], "level": q["check"]["level"], "total": q["total"], "after": q["after"], "confirmed": False}  # noqa: E731
    found += both("POST", f"{MARKET}/offers/{look['id']}/take", body(look), sim_path=f"{MARKET}/offers/{cheap}/take", sim_body=body(made))
    found += both("POST", f"{MARKET}/quote", ware) + both("POST", f"{MARKET}/quote", ware | {"each": 90_000_000}) + both("POST", f"{MARKET}/quote", ware | {"qty": 0})
    draft = good(ask(chain, me, "POST", f"{MARKET}/quote", ware))
    after = max(o["id"] for o in world.offers.values() if o["owner"] == data.OPERATOR["id"])
    found += both("POST", f"{MARKET}/offers", ware | {"total": draft["gross"], "after": draft["after"], "confirmed": False}, sim_body=ware | {"total": draft["gross"], "after": after, "confirmed": False})
    chain.do("fresh")
    real_no, made_no = good(ask(chain, me, "GET", f"{MARKET}/mine"))["offers"][0]["id"], world.nr
    found += both("GET", f"{MARKET}/mine") + both("GET", f"{MARKET}/history")
    change = {"each": 1_800_000, "version": 1, "confirmed": False}
    found += both("POST", f"{MARKET}/offers/{real_no}/price/quote", {"each": 1_800_000}, sim_path=f"{MARKET}/offers/{made_no}/price/quote")
    found += both("PUT", f"{MARKET}/offers/{real_no}/price", change, sim_path=f"{MARKET}/offers/{made_no}/price")
    found += both("DELETE", f"{MARKET}/offers/{real_no}", sim_path=f"{MARKET}/offers/{made_no}")
    found += both("PUT", f"{MARKET}/messages") + both("DELETE", f"{MARKET}/messages") + both("DELETE", f"{MARKET}/offers/999999")
    assert found == [], "\n".join(found)


# --------------------------------------------------------------------------- #
# "Nothing happened": the codes that once.js believes
# --------------------------------------------------------------------------- #
#: After an answer got lost, the app sends the same request again. A code in PROOF is then taken as proof that the first try did
#: nothing. So the server may never give such a code when the first try did go through. Every code is made to happen here: the world
#: is changed until a NEW order is refused with it, and then the old request has to give the first result.
PROOF = {kind: codes for kind, codes in re.findall(r"^\s*(\w+): new Set\(\[([^\]]*)\]\)", (SITE / "vm" / "shell" / "apps" / "trade" / "once.js").read_text(encoding="utf-8"), re.M)}


def proof(kind):
    return re.findall(r'"(\w+)"', PROOF[kind])


def limit(name, value):
    return lambda chain, me: chain.do("setting", which="stocks", name=name, value=value)


def switch(which, name):
    return lambda chain, me: chain.do("setting", which=which, name=name, value=False)


def profile(**values):
    def change(chain, me):
        row = json.loads(chain.do("sql", text="SELECT data FROM profiles WHERE user_id = %s", values=[int(me["id"])])[0]["data"])
        chain.do("sql", text="UPDATE profiles SET data = %s WHERE user_id = %s", values=[json.dumps(row | values), int(me["id"])])
    return change


def bid_everything(chain, me):
    """Shares and bids share one ceiling. Fill it with a bid."""
    chain.do("setting", which="stocks", name="max_cost_per_player", value=1_000_000_000)
    profile(coins=20_000_000)(chain, me)
    room = 500 + 100 * 90_000
    chain.do("offer", owner=me["id"], kind="bid", item=CHIP, qty=1, each=room - 60_000)


ORDER_WORLDS = {
    "trading_closed": switch("stocks", "trading"), "buying_closed": switch("stocks", "buying"),
    "closing": lambda chain, me: chain.do("sql", text="UPDATE stock_maker SET buys_closed = 'owner_close'"),
    "halted": lambda chain, me: chain.do("sql", text="UPDATE stock_company SET status = 'halted', halted_until = UTC_TIMESTAMP() + INTERVAL 1 HOUR WHERE ticker = 'GOLDWR'"),
    "price_moved": lambda chain, me: chain.do("tick", bp=30, ticker="GOLDWR"),
    "too_small": limit("min_buy", 1_000_000), "too_young": limit("min_profile_age_days", 365), "not_enough_shards": profile(coins=10),
    "player_limit": limit("max_cost_per_player", 1000), "exchange_limit": profile(level=0), "bids_and_shares": bid_everything,
    "company_player_limit": limit("max_cost_per_company_per_player", 1000), "too_many_buys": limit("max_buys_per_day", 1), "bought_too_much": limit("max_bought_per_day", 1000),
    "company_full": limit("max_cost_per_company", 1000), "exchange_full": limit("max_cost_total", 1000), "almost_full": lambda chain, me: [limit("small_reserve", 24_990_000)(chain, me), limit("small_max_cost", 1000)(chain, me)],
}


def test_the_list_of_once_js_is_what_is_tested_here():
    # These three are about the request itself or about selling; each has its own test below.
    assert set(proof("order")) == set(ORDER_WORLDS) | {"bad_value", "key_used", "not_enough_shares"}


@pytest.mark.parametrize("code", ORDER_WORLDS)
def test_an_order_that_went_through_is_never_called_refused(chain, code):
    me = chain.do("player", name="mara", joined="2020-01-01T00:00:00" if code != "too_young" else "2026-12-01T00:00:00")
    _, order = quote(chain, me)
    first = good(ask(chain, me, "POST", f"{EXCHANGE}/orders", order))
    assert first["repeated"] is False
    ORDER_WORLDS[code](chain, me)
    before = chain.do("see", id=me["id"])
    # The world really refuses: a new confirmation with the same sum and another key gets exactly this code.
    now = chain.do("sql", text="SELECT tick_no FROM stock_company WHERE ticker = 'GOLDWR'")[0]["tick_no"]
    status, said = ask(chain, me, "POST", f"{EXCHANGE}/orders", order | {"key": "another-confirmation-1", "tick": order["tick"] if code == "price_moved" else now})
    assert (status, said["error"]["code"]) == (409, code), said
    again = good(ask(chain, me, "POST", f"{EXCHANGE}/orders", order))
    assert again == first | {"repeated": True, "coins": before["coins"]}
    assert chain.do("see", id=me["id"]) == before and len(before["orders"]) == 1


def test_a_sale_that_went_through_is_never_called_refused(chain):
    me = chain.do("player", name="mara")
    good(ask(chain, me, "POST", f"{EXCHANGE}/orders", quote(chain, me)[1]))
    _, order = quote(chain, me, "sell", None)
    first = good(ask(chain, me, "POST", f"{EXCHANGE}/orders", order))
    status, said = ask(chain, me, "POST", f"{EXCHANGE}/orders", order | {"key": "another-confirmation-2"})
    assert (status, said["error"]["code"], said["detail"]) == (409, "not_enough_shares", 0)
    assert good(ask(chain, me, "POST", f"{EXCHANGE}/orders", order)) == first | {"repeated": True}
    assert [o[0] for o in chain.do("see", id=me["id"])["orders"]] == ["buy", "sell"]


def test_the_two_codes_about_the_request_itself_leave_everything_alone(chain):
    """`bad_value` and `key_used` say something about the words of the request, and those never change between two tries."""
    me = chain.do("player", name="mara")
    _, order = quote(chain, me)
    before = chain.do("see", id=me["id"])
    assert ask(chain, me, "POST", f"{EXCHANGE}/orders", order | {"qty": 0})[1]["error"]["code"] == "bad_value"
    assert chain.do("see", id=me["id"]) == before
    good(ask(chain, me, "POST", f"{EXCHANGE}/orders", order))
    before = chain.do("see", id=me["id"])
    assert ask(chain, me, "POST", f"{EXCHANGE}/orders", order | {"qty": 6})[1]["error"]["code"] == "key_used"
    assert chain.do("see", id=me["id"]) == before


# ---- a trade on the market ------------------------------------------------- #
def looked(chain, me, offer, qty=1):
    q = good(ask(chain, me, "POST", f"{MARKET}/offers/{offer}/quote", {"qty": qty}))
    return {"qty": q["qty"], "version": q["version"], "level": q["check"]["level"], "total": q["total"], "after": q["after"], "confirmed": q["second_question"] is not None}


def ends(chain, me, seller, offer):
    chain.do("sql", text="UPDATE market_offer SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE offer_id = %s", values=[offer])


TAKE_WORLDS = {
    "nothing else happened": lambda *a: None,
    "somebody else took the rest": lambda chain, me, seller, offer: (lambda b: good(ask(chain, b, "POST", f"{MARKET}/offers/{offer}/take", looked(chain, b, offer, None))))(chain.do("player", name="faster", coins=99_000_000, items={CHIP: 9})),
    "the poster cancelled the rest": lambda chain, me, seller, offer: good(ask(chain, seller, "DELETE", f"{MARKET}/offers/{offer}")),
    "the offer ended": ends,
    "the poster asks another price": lambda chain, me, seller, offer: chain.do("sql", text="UPDATE market_offer SET unit_price = unit_price * 9, version = version + 1 WHERE offer_id = %s", values=[offer]),
    "every shard is gone": lambda chain, me, seller, offer: profile(coins=0)(chain, me),
    "every item is gone": lambda chain, me, seller, offer: profile(items=[])(chain, me),
    "the seller rules got stricter": lambda chain, me, seller, offer: [chain.do("setting", which="market", name=name, value=value) for name, value in (("min_seller_level", 200), ("min_profile_age_days", 100_000))],
}


@pytest.mark.parametrize("kind", ["sell", "bid"])
@pytest.mark.parametrize("world", TAKE_WORLDS)
def test_a_trade_that_went_through_is_never_called_refused(chain, world, kind):
    """Whatever happened in between: the same request gives the first trade, and moves nothing. So every refusal in PROOF is proof."""
    seller = chain.do("player", name="seller", coins=9_000_000, items={CHIP: 10})
    me = chain.do("player", name="mara", coins=9_000_000, items={CHIP: 10})
    offer = chain.do("offer", owner=seller["id"], kind=kind, item=CHIP, qty=3, each=1_500_000)
    take = looked(chain, me, offer)
    first = good(ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take))
    assert first["repeated"] is False
    if kind == "bid" and world == "the poster asks another price":
        world = "nothing else happened"                     # a filled bid keeps its price
    TAKE_WORLDS[world](chain, me, seller, offer)
    before = chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])
    again = good(ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take))
    assert again == first | {"repeated": True, "coins": before[0]["coins"], "owned": before[0]["items"].get(CHIP, 0)}
    assert (chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])) == before and len(before[0]["sales"]) == 1


TAKE_REFUSED = {
    "own_offer": ("seller", {}), "changed": ("me", {"total": 1}), "bad_value": ("me", {"qty": 0, "total": 0}), "not_enough_left": ("me", {"qty": 4, "total": 6_000_000}), "price_check_changed": ("me", {"level": "high"}),
}


@pytest.mark.parametrize("code", TAKE_REFUSED)
def test_a_refused_trade_moves_nothing(chain, code):
    seller = chain.do("player", name="seller", coins=9_000_000, items={CHIP: 10})
    me = chain.do("player", name="mara", coins=9_000_000, items={CHIP: 10})
    offer = chain.do("offer", owner=seller["id"], kind="sell", item=CHIP, qty=3, each=1_500_000)
    take = looked(chain, me, offer)
    before = chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])
    who, other = TAKE_REFUSED[code]
    assert code in proof("take")
    status, said = ask(chain, seller if who == "seller" else me, "POST", f"{MARKET}/offers/{offer}/take", take | other)
    assert said["error"]["code"] == code and status in (400, 409), said
    assert (chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])) == before


#: What the rules of B7 (who may sell) and B8 (only as a whole) refuse at the moment of the trade: the kind of offer,
#: whether it may be taken in parts, the settings that make it refuse, and what else the request says.
NEWER_RULES = {
    "whole_only": ("sell", False, {}, {"qty": 2, "total": 3_000_000}),
    "on_hold": ("sell", True, {"min_seller_level": 200}, {}),
    "level_too_low": ("bid", True, {"min_seller_level": 200}, {}),
    "too_young": ("bid", True, {"min_profile_age_days": 100_000}, {}),
}


@pytest.mark.parametrize("code", NEWER_RULES)
def test_a_trade_that_a_newer_rule_refuses_moves_nothing(chain, code):
    kind, partial, settings, other = NEWER_RULES[code]
    seller = chain.do("player", name="seller", coins=9_000_000, items={CHIP: 10})
    me = chain.do("player", name="mara", coins=9_000_000, items={CHIP: 10})
    offer = chain.do("offer", owner=seller["id"], kind=kind, item=CHIP, qty=3, each=1_500_000, partial=partial)
    take = looked(chain, me, offer, 3 if not partial else 1)
    for name, value in settings.items():
        chain.do("setting", which="market", name=name, value=value)
    before = chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])
    status, said = ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take | other)
    assert (status, said["error"]["code"]) == (409, code), said
    assert (chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])) == before
    assert code in proof("take")


def test_an_extreme_price_needs_the_second_confirmation(chain):
    seller = chain.do("player", name="seller", items={CHIP: 10})
    me = chain.do("player", name="mara", coins=99_000_000)
    offer = chain.do("offer", owner=seller["id"], kind="sell", item=CHIP, qty=1, each=20_000_000)
    take = looked(chain, me, offer)
    assert take["confirmed"] is True and take["level"] == "extreme"
    assert ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take | {"confirmed": False})[1]["error"]["code"] == "confirm_extreme"
    assert chain.do("see", id=me["id"])["coins"] == 99_000_000
    assert good(ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take))["total"] == 20_000_000


# ---- a new offer ----------------------------------------------------------- #
WARE = {"kind": "sell", "item": NO, "qty": 2, "each": 1_600_000, "hours": 24}
POST_WORLDS = {
    "nothing else happened": lambda chain, me: None,
    "somebody bought it already": lambda chain, me: (lambda b, o: good(ask(chain, b, "POST", f"{MARKET}/offers/{o}/take", looked(chain, b, o, None))))(chain.do("player", name="buyer", coins=99_000_000), chain.do("see", id=me["id"])["offers"][0][0]),
    "it was cancelled again": lambda chain, me: good(ask(chain, me, "DELETE", f"{MARKET}/offers/{chain.do('see', id=me['id'])['offers'][0][0]}")),
    "too_many_offers": lambda chain, me: chain.do("setting", which="market", name="max_open_offers", value=1),
    "not_enough_items": lambda chain, me: profile(items=[])(chain, me),
    "too_young": lambda chain, me: chain.do("setting", which="market", name="min_profile_age_days", value=365),
    "level_too_low": lambda chain, me: chain.do("setting", which="market", name="min_seller_level", value=200),
}


@pytest.mark.parametrize("world", POST_WORLDS)
def test_an_offer_that_was_posted_is_never_called_refused(chain, world):
    me = chain.do("player", name="mara", items={CHIP: 10}, joined="2026-12-01T00:00:00")
    draft = good(ask(chain, me, "POST", f"{MARKET}/quote", WARE))
    post = WARE | {"total": draft["gross"], "after": draft["after"], "confirmed": False}
    first = good(ask(chain, me, "POST", f"{MARKET}/offers", post))
    assert first["repeated"] is False
    POST_WORLDS[world](chain, me)
    before = chain.do("see", id=me["id"])
    if world in proof("post"):                               # a new offer is refused with this code now
        assert ask(chain, me, "POST", f"{MARKET}/offers", post | {"after": first["offer"]["id"]})[1]["error"]["code"] == world
    again = good(ask(chain, me, "POST", f"{MARKET}/offers", post))
    assert (again["repeated"], again["offer"]["id"]) == (True, first["offer"]["id"])
    assert chain.do("see", id=me["id"]) == before and len(before["offers"]) == 1


def test_a_code_that_says_nothing_is_not_in_the_list(chain):
    """With the market closed the bot refuses before it looks whether the first try went through. So the app may not lean on that."""
    seller = chain.do("player", name="seller", items={CHIP: 10})
    me = chain.do("player", name="mara", coins=9_000_000)
    offer = chain.do("offer", owner=seller["id"], kind="sell", item=CHIP, qty=3, each=1_500_000)
    take = looked(chain, me, offer)
    good(ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take))
    chain.do("setting", which="market", name="buying", value=False)
    said = ask(chain, me, "POST", f"{MARKET}/offers/{offer}/take", take)[1]
    assert said["error"]["code"] == "buying_closed" and "buying_closed" not in proof("take")
    for kind in ("order", "take", "post"):
        assert not {"busy", "too_fast", "failed", "timeout", "unavailable", "not_open", "bad_request", "no_profile"} & set(proof(kind))
    assert "changed" not in proof("post"), "after a first try `changed` can mean that another offer was posted since"


# --------------------------------------------------------------------------- #
# The doors
# --------------------------------------------------------------------------- #
def test_the_wrong_player_and_a_closed_switch_reach_nothing(chain):
    """The page puts the number of its own player in every address. Somebody else signed in meanwhile: the request does nothing."""
    me, other = chain.do("player", name="mara"), chain.do("player", name="joris")
    _, order = quote(chain, me)
    status, said = ask(chain, other, "POST", f"{EXCHANGE}/orders?user_id={me['id']}", order)
    assert (status, said["error"]["code"]) == (400, "bad_request")
    for token, code in (("", "not_signed_in"), ("not-a-session", "session_invalid")):
        status, said = ask(chain, {"token": token}, "POST", f"{EXCHANGE}/orders?user_id={me['id']}", order)
        assert (status, said["error"]["code"]) == (401, code)
    assert chain.do("see", id=me["id"])["orders"] == chain.do("see", id=other["id"])["orders"] == []
    assert good(ask(chain, me, "GET", f"{EXCHANGE}/shares?user_id={me['id']}"))["shares"] == []
    chain.do("flags", stocks_vm=False)
    assert ask(chain, me, "POST", f"{EXCHANGE}/orders", order) == (503, {"error": ask(chain, me, "GET", EXCHANGE)[1]["error"], "feature": "stocks_vm"})
    assert ask(chain, me, "GET", MARKET)[0] == 200
    chain.do("flags", market_vm=False)
    assert ask(chain, me, "GET", MARKET)[0] == 503 and chain.do("see", id=me["id"])["orders"] == []


def test_the_backend_cannot_touch_a_balance_itself(chain):
    """It has no right to write in the tables of the exchange, the market or the profiles: only the bot moves shards."""
    rights = chain.do("sql", text="SELECT table_name AS t, GROUP_CONCAT(privilege_type) AS p FROM information_schema.table_privileges WHERE grantee LIKE '%vm_web%' AND (table_name LIKE 'stock\\_%' OR table_name LIKE 'market\\_%' OR table_name = 'profiles') GROUP BY table_name")
    assert rights and not [r for r in rights if "INSERT" in r["p"]], rights
    assert next(r["p"] for r in rights if r["t"] == "profiles") == "SELECT"
