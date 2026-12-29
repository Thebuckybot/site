"""The buttons of Exchange and Market in vm.html against the REAL backend, the REAL bot code and a REAL MySQL (23-12-2026).

Every test presses what a player presses and then looks in the database: is there exactly one order, for exactly the amount that was on
the button? The network in between loses answers, loses requests and is slow. What runs behind it is in tests/vm_trade_chain.py.

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-beurs python -m pytest tests/test_vm_trade_money.py -rs
"""
from __future__ import annotations

import pathlib
import re
import sys
import time
import urllib.request

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_vm_trade_chain import CHIP, NO, ask  # noqa: E402
from vm_hulp import browser, tab  # noqa: E402,F401

pytest_plugins = ["vm_trade_fixtures"]
pytestmark = pytest.mark.usefixtures("quiet")
DESK, PHONE = (1440, 900), (390, 844)


class Net:
    """What happens to the next requests that change something, in order. Without a plan they simply arrive.

    lost    carried out by the bot, and the answer never reaches the page
    never   the request does not arrive anywhere
    """

    def __init__(self, pg):
        self.plan, self.sent, self.answers = [], [], {}
        pg.route("**/api/v1/me/**", self._handle)
        # The newest answer of every address, for `only_what_the_server_said`.
        pg.on("response", lambda r: self.answers.__setitem__((r.request.method, r.url), r) if re.search(r"/api/v1/me/(exchange|market)", r.url) else None)

    def _handle(self, route):
        r = route.request
        if r.method == "GET" or r.url.split("?")[0].endswith("/quote"):
            return route.continue_()
        self.sent.append((r.method, re.sub(r"^.*/api/v1/me|\?.*$", "", r.url), r.post_data))
        what = self.plan.pop(0) if self.plan else None
        if what == "lost":
            route.fetch()
        return route.abort() if what else route.continue_()


@pytest.fixture
def desk(tab, chain):
    """A page of this player with the app open: `desk(player, "Exchange")` gives (page, window, net)."""
    def make(player, app="Exchange", size=DESK, **more):
        t = tab(*size, ingelogd=False, **more)
        t.stand.echt = chain.address
        with urllib.request.urlopen(chain.address + "/api/site/features", timeout=20) as answer:
            t.stand.features = (200, answer.read().decode())
        sign_in(t, player)
        t.binnen()
        t.net = Net(t.pg)
        return t, t.app(app), t.net
    return make


def sign_in(t, player):
    t.ctx.add_cookies([{"name": "bucky_session", "value": player["token"], "url": t.adres, "httpOnly": True, "sameSite": "Lax"}])


def company(w, ticker="GOLDWR"):
    w.locator(f'.os-tr-list [data-arg="{ticker}"]').click()
    w.locator(".os-tr-price").wait_for()


def question(w, side="buy", qty=5):
    """Up to the question, and until its button listens."""
    if qty is not None:
        w.get_by_label("Shares", exact=True).fill(str(qty))
    w.locator(f'[data-k="{side}"]').click()
    w.locator(".os-tr-ask[data-listens]").wait_for()
    return w.locator(".os-tr-ask")


def main(w):
    return w.locator(".os-tr-ask-buttons > :first-child")


def press(w):
    """Press the button that confirms, as soon as it listens."""
    w.locator(".os-tr-ask[data-listens]").wait_for()
    main(w).click()


def amount(w):
    """The amount on the button that confirms."""
    return int(re.search(r"for ([\d,]+)$", main(w).inner_text())[1].replace(",", ""))


def heading(w, text):
    w.get_by_role("heading", name=text, exact=True).wait_for(timeout=15000)


def one_order(chain, player, before, side, qty, total):
    """Exactly one order more than before, for exactly this amount, and the balance moved by exactly that."""
    now = chain.do("see", id=player["id"])
    assert len(now["orders"]) == len(before["orders"]) + 1, now["orders"]
    kind, _, n, gross, fee = now["orders"][-1]
    assert (kind, n, gross + fee if side == "buy" else gross - fee) == (side, qty, total)
    assert now["coins"] - before["coins"] == (-total if side == "buy" else total)
    return now


# --------------------------------------------------------------------------- #
# The exchange
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("size", [DESK, PHONE])
def test_buying_and_selling_moves_what_is_on_the_button(desk, chain, size):
    me = chain.do("player", name="mara")
    _, w, net = desk(me, size=size, touch=size == PHONE)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w, qty=7)
    total = amount(w)
    assert f"{before['coins']:,} shards now, {before['coins'] - total:,} after this." in w.locator(".os-tr-ask").inner_text()
    only_what_the_server_said(w, net, ASK)
    press(w)
    heading(w, "Bought 7 GOLDWR")
    only_what_the_server_said(w, net, ASK)
    held = one_order(chain, me, before, "buy", 7, total)
    assert f"You now have {held['coins']:,} shards." in w.locator(".os-tr-ask").inner_text()
    assert held["shares"] == {"GOLDWR": [7, total]}
    press(w)
    # Everything on the page follows by itself: the balance, and the button for all of them.
    w.get_by_text(f"You have {held['coins']:,} shards").wait_for()
    w.get_by_role("button", name="All 7 shares you own").click()
    question(w, "sell", None)
    only_what_the_server_said(w, net, ASK)
    back = amount(w)
    press(w)
    heading(w, "Sold 7 GOLDWR")
    only_what_the_server_said(w, net, ASK)
    after = one_order(chain, me, held, "sell", 7, back)
    assert after["shares"] == {} and f"That is {total - back:,} less than you paid for them." in w.locator(".os-tr-ask").inner_text()
    assert len(net.sent) == 2


def test_double_clicks_and_a_held_key_buy_once(desk, chain):
    me = chain.do("player", name="mara")
    t, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    w.get_by_label("Shares", exact=True).fill("3")
    # Somebody holds Enter on "Buy 3": the question opens under a key that keeps repeating.
    w.locator('[data-k="buy"]').focus()
    for _ in range(12):
        t.pg.keyboard.down("Enter")
        t.pg.wait_for_timeout(40)
    w.locator(".os-tr-ask[data-listens]").wait_for()
    t.pg.keyboard.up("Enter")
    assert net.sent == [] and chain.do("see", id=me["id"]) == before
    total = amount(w)
    main(w).dblclick()
    heading(w, "Bought 3 GOLDWR")
    one_order(chain, me, before, "buy", 3, total)
    # The same fast fingers on "Buy": every next click lands on the button of the question, from the moment it is there.
    press(w)
    t.pg.evaluate("""() => new MutationObserver((_, me) => {
        const b = document.querySelector('.os-tr-ask-buttons > :first-child');
        if (!b) return;
        me.disconnect();
        for (const ms of [0, 60, 150, 300, 450]) setTimeout(() => b.click(), ms);
        setTimeout(() => { window.__clicked = true; }, 500);
    }).observe(document.body, { childList: true, subtree: true })""")
    w.locator('[data-k="buy"]').dblclick()
    t.pg.wait_for_function("() => window.__clicked")
    w.locator(".os-tr-ask[data-listens]").wait_for()
    assert len(net.sent) == 1 and len(chain.do("see", id=me["id"])["orders"]) == 1


def test_a_lost_answer_is_still_one_order(desk, chain):
    """The bot did it, the page never heard. The page asks once by itself, with the same words, and gets the first receipt."""
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    total = amount(w)
    net.plan = ["lost"]
    press(w)
    heading(w, "No answer yet")
    one_order(chain, me, before, "buy", 5, total)
    heading(w, "Bought 5 GOLDWR")
    assert "it counted once" in w.locator(".os-tr-ask").inner_text()
    one_order(chain, me, before, "buy", 5, total)
    assert len(net.sent) == 2 and net.sent[0] == net.sent[1]


def test_as_long_as_nobody_knows_nothing_else_can_be_traded(desk, chain):
    """Three answers get lost and the price moves in between. The order counts once, at the price of the question."""
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    total = amount(w)
    net.plan = ["lost", "never", "lost"]
    press(w)
    w.get_by_text("Bucky still cannot say how this ended.").wait_for(timeout=15000)
    w.locator(".os-tr-ask").get_by_role("button", name="Close", exact=True).click()
    bar = w.locator(".os-tr-open")
    assert f"Buy 5 GOLDWR for {total:,}" in bar.inner_text() and "It may have gone through." in bar.inner_text()
    chain.do("tick", bp=40)
    w.get_by_role("button", name="Refresh").click()
    for page in ("GOLDWR", "SLTW"):
        company(w, page)
        for side in ("buy", "sell"):
            assert w.locator(f'[data-k="{side}"]').is_disabled()
        w.get_by_text("There is an order without an answer. First see how that one ended.").wait_for()
    bar.get_by_role("button", name="Check again").click()
    w.locator(".os-tr-open").get_by_text("No answer yet. It may have gone through.").wait_for()
    bar.get_by_role("button", name="Check again").click()
    bar.wait_for(state="hidden")
    one_order(chain, me, before, "buy", 5, total)
    assert len({body for _, _, body in net.sent}) == 1 and len(net.sent) == 4
    # And then it is over: the buttons work again.
    company(w)
    w.locator('[data-k="buy"]:not(:disabled)').wait_for()


def test_a_request_that_never_arrived_is_refused_when_the_price_moved(desk, chain):
    """Then nothing was bought, and that is certain. The new sum is a new question."""
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    old = amount(w)
    net.plan = ["never"]
    press(w)
    heading(w, "No answer yet")
    chain.do("tick", bp=50)
    heading(w, "Nothing was bought")
    assert chain.do("see", id=me["id"]) == before and "Your shards are untouched." in w.locator(".os-tr-ask").inner_text()
    assert main(w).inner_text() == "Show the new sum"
    press(w)
    heading(w, "Buy 5 GOLDWR?")
    w.locator(".os-tr-ask[data-listens]").wait_for()
    new = amount(w)
    assert new > old
    press(w)
    heading(w, "Bought 5 GOLDWR")
    one_order(chain, me, before, "buy", 5, new)


def test_the_bot_took_too_long_and_did_it_anyway(desk, chain):
    """A real 504: the order is written, and only then ten seconds pass. The page asks again and hears that it counted."""
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    total = amount(w)
    chain.do("slow", which="stocks", seconds=11)
    press(w)
    w.get_by_text("Waiting for Bucky. This can take a moment.").wait_for()
    assert w.get_by_role("button", name="Sending").is_disabled() and w.get_by_role("button", name="Cancel").is_disabled()
    heading(w, "No answer yet")
    heading(w, "Bought 5 GOLDWR")
    one_order(chain, me, before, "buy", 5, total)
    assert len(net.sent) == 2


def test_the_price_moved_while_somebody_was_reading(desk, chain):
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    good_before = chain.do("see", id=me["id"])
    question(w)
    chain.do("tick", bp=-50)
    press(w)
    heading(w, "Nothing was bought")
    assert "The price moved from" in w.locator(".os-tr-ask").inner_text()
    assert chain.do("see", id=me["id"]) == good_before and len(net.sent) == 1


def test_two_devices_cannot_sell_the_same_shares_twice(desk, chain):
    """One player on a computer and on a phone. Both have the question about all seven shares in sight, and both buttons are pressed at once."""
    me = chain.do("player", name="mara")
    _, desktop, net = desk(me)
    company(desktop)
    question(desktop, qty=7)
    press(desktop)
    heading(desktop, "Bought 7 GOLDWR")
    press(desktop)
    _, phone, other = desk(me, size=PHONE, touch=True)
    company(phone)
    both = (desktop, phone)
    for w in both:
        w.get_by_role("button", name="All 7 shares you own").click()
        question(w, "sell", None)
    before, back = chain.do("see", id=me["id"]), amount(desktop)
    assert amount(phone) == back
    at = time.time() * 1000 + 700
    for w in both:
        main(w).evaluate("(b, at) => { setTimeout(() => b.click(), at - Date.now()); }", at)
    ends = "^(Sold 7 GOLDWR|Nothing was sold)$"
    for w in both:
        w.locator(".os-tr-ask h3", has_text=re.compile(ends)).wait_for(timeout=15000)
    assert sorted(w.locator(".os-tr-ask h3").inner_text() for w in both) == ["Nothing was sold", "Sold 7 GOLDWR"]
    assert one_order(chain, me, before, "sell", 7, back)["shares"] == {} and (len(net.sent), len(other.sent)) == (2, 1)
    # Afterwards both know that there is nothing left to sell.
    for w in both:
        w.page.keyboard.press("Escape")
        w.get_by_text("You own no GOLDWR yet, so there is nothing to sell.").wait_for()
        w.get_by_text(f"You have {before['coins'] + back:,} shards").wait_for()


def test_stop_checking_shows_what_really_happened(desk, chain):
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    question(w)
    total = amount(w)
    net.plan = ["lost", "never"]
    press(w)
    w.get_by_text("Bucky still cannot say how this ended.").wait_for(timeout=15000)
    w.locator(".os-tr-ask").get_by_role("button", name="Close", exact=True).click()
    w.get_by_role("button", name="Stop checking").click()
    heading(w, "Your orders")
    row = w.locator(".os-tr-table tbody tr")
    row.wait_for()
    assert row.count() == 1 and f"{total:,}" in row.inner_text()
    assert w.locator(".os-tr-open").is_hidden() and len(chain.do("see", id=me["id"])["orders"]) == 1


def test_the_window_closes_while_an_order_is_on_its_way(desk, chain):
    """The player hears how it ended, and the app that is opened again knows about it too."""
    me = chain.do("player", name="mara")
    t, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    total = amount(w)
    chain.do("slow", which="stocks", seconds=2)
    press(w)
    w.locator(".os-sluit").click()
    t.pg.get_by_text(re.compile(rf"Bought 5 GOLDWR\. You paid {total:,} shards")).first.wait_for(timeout=15000)
    one_order(chain, me, before, "buy", 5, total)
    again = t.app("Exchange")
    company(again)
    again.locator('[data-k="sell"]:not(:disabled)').wait_for()
    assert again.locator(".os-tr-open").is_hidden() and len(net.sent) == 1


def test_an_open_order_survives_its_window(desk, chain):
    me = chain.do("player", name="mara")
    t, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    total = amount(w)
    net.plan = ["lost", "never"]
    press(w)
    heading(w, "No answer yet")
    w.locator(".os-sluit").click()
    t.pg.get_by_text("No answer yet: Buy 5 GOLDWR").first.wait_for(timeout=15000)
    again = t.app("Exchange")
    bar = again.locator(".os-tr-open")
    bar.get_by_role("button", name="Check again").click()
    bar.wait_for(state="hidden")
    one_order(chain, me, before, "buy", 5, total)
    assert len({body for _, _, body in net.sent}) == 1


def test_a_reload_warns_first_and_nothing_goes_out_again(desk, chain):
    """A page that was loaded again does not know about the open order. The orders of the player do, and nothing is sent by itself."""
    me = chain.do("player", name="mara")
    t, w, net = desk(me)
    company(w)
    before = chain.do("see", id=me["id"])
    question(w)
    total = amount(w)
    net.plan = ["lost", "never"]
    press(w)
    w.get_by_text("Bucky still cannot say how this ended.").wait_for(timeout=15000)
    asked = []
    t.pg.on("dialog", lambda d: (asked.append(d.type), d.accept()))
    t.binnen()
    assert asked == ["beforeunload"], "the browser asks first, because something is still open"
    again = t.app("Exchange")
    again.locator('.os-tr-nav [data-page="orders"]').click()
    row = again.locator(".os-tr-table tbody tr")
    row.wait_for()
    assert row.count() == 1 and f"{total:,}" in row.inner_text()
    t.pg.wait_for_timeout(3500)                                                  # longer than the check that goes by itself
    one_order(chain, me, before, "buy", 5, total)
    assert len(net.sent) == 2


def test_somebody_else_signed_in_meanwhile(desk, chain):
    """In another tab of the same browser. The order of the first player is not carried out for the second one, nor for the first."""
    me, other = chain.do("player", name="mara"), chain.do("player", name="joris")
    t, w, net = desk(me)
    company(w)
    question(w)
    before = chain.do("see", id=me["id"]), chain.do("see", id=other["id"])
    t.ctx.clear_cookies()
    sign_in(t, other)
    press(w)
    heading(w, "Nothing was bought")
    assert (chain.do("see", id=me["id"]), chain.do("see", id=other["id"])) == before and len(net.sent) == 1


def test_signed_out_in_another_tab(desk, chain):
    """The page goes back to signing in, and nothing is bought. An order of just before that, without an answer, is there afterwards."""
    me = chain.do("player", name="mara")
    t, w, net = desk(me)
    ended = t.pg.get_by_role("heading", name="Your session ended")

    def again(page=None):
        sign_in(t, me)
        t.binnen()
        w = t.app("Exchange")
        w.locator(f'.os-tr-nav [data-page="{page}"]').click() if page else company(w)
        return w

    company(w)
    question(w)
    before, total = chain.do("see", id=me["id"]), amount(w)
    t.ctx.clear_cookies()
    press(w)
    ended.wait_for(timeout=15000)
    assert chain.do("see", id=me["id"]) == before and len(net.sent) == 1

    w = again()
    question(w)
    net.plan = ["lost", "never"]
    press(w)
    w.get_by_text("Bucky still cannot say how this ended.").wait_for(timeout=15000)
    t.ctx.clear_cookies()
    press(w)                                                                     # check again, as nobody
    ended.wait_for(timeout=15000)
    row = again("orders").locator(".os-tr-table tbody tr")
    row.wait_for()
    assert row.count() == 1 and f"{total:,}" in row.inner_text()
    one_order(chain, me, before, "buy", 5, total)
    assert len(net.sent) == 4


def test_the_new_figures_come_even_when_a_refresh_was_on_its_way(desk, chain):
    """A refresh that was asked before the order was done has the old balance. Then it is asked once more."""
    me = chain.do("player", name="mara")
    t, w, _ = desk(me)
    company(w)
    question(w)
    path = "/api/v1/me/exchange/companies/GOLDWR"
    t.stand.traag[path] = 2.0
    held = chain.do("see", id=me["id"])["coins"]
    t.pg.evaluate("() => document.querySelector('[data-k=refresh]').click()")
    t.pg.wait_for_timeout(300)
    total = amount(w)
    press(w)
    heading(w, "Bought 5 GOLDWR")
    t.stand.traag.clear()
    press(w)
    w.get_by_text(f"You have {held - total:,} shards").wait_for(timeout=15000)


# --------------------------------------------------------------------------- #
# The market
# --------------------------------------------------------------------------- #
def item(w, no=NO):
    w.locator(f'.os-tr-list [data-arg="{no}"]').click()
    w.locator(".os-tr-facts").first.wait_for()


def listens(w):
    w.locator(".os-tr-ask[data-listens]").wait_for()


def test_buying_some_of_an_offer(desk, chain):
    """The button always repeats the amount of what is typed, and does nothing as long as the new sum is not there."""
    seller = chain.do("player", name="seller", coins=0, items={CHIP: 10})
    me = chain.do("player", name="mara", coins=9_000_000)
    offer = chain.do("offer", owner=seller["id"], kind="sell", item=CHIP, qty=6, each=1_400_000)
    t, w, net = desk(me, "Market")
    item(w)
    w.locator(f'[data-k="offer:{offer}"]').click()
    listens(w)
    assert main(w).inner_text() == "Buy 1 for 1,400,000"
    t.stand.traag[f"/api/v1/me/market/offers/{offer}/quote"] = 0.6
    w.get_by_label("How many").fill("4")
    main(w).click(force=True)
    t.pg.wait_for_timeout(200)
    main(w).click(force=True)
    listens(w)
    assert net.sent == [] and main(w).inner_text() == "Buy 4 for 5,600,000"
    only_what_the_server_said(w, net, ASK)
    main(w).dblclick()
    w.get_by_role("heading", name=re.compile("^Bought 4")).wait_for()
    only_what_the_server_said(w, net, ASK)
    now, sold = chain.do("see", id=me["id"]), chain.do("see", id=seller["id"])
    assert (now["coins"], now["items"], now["sales"]) == (3_400_000, {CHIP: 4}, [[offer, 4, 1_400_000, 112_000]])
    assert (sold["coins"], sold["items"][CHIP], sold["offers"][0][2]) == (5_488_000, 4, 2) and len(net.sent) == 1
    press(w)
    w.locator('.os-tr-nav [data-page="history"]').click()
    w.locator(".os-tr-table", has_text="5,600,000").wait_for()
    only_what_the_server_said(w, net, least=2)


@pytest.mark.parametrize("kind", ["sell", "bid"])
def test_an_offer_that_only_goes_as_a_whole_is_taken_in_one_go(desk, chain, kind):
    """Step B8: with partial off nobody takes a part. The button asks for all of it, there is no field for an amount,
    and the sum says why. Before this the VM asked for 1 and so could not take it at all."""
    other = chain.do("player", name="other", coins=9_000_000, items={CHIP: 10})
    me = chain.do("player", name="mara", coins=9_000_000, items={CHIP: 10})
    offer = chain.do("offer", owner=other["id"], kind=kind, item=CHIP, qty=3, each=1_400_000, partial=False)
    _, w, net = desk(me, "Market")
    item(w)
    w.locator(f'[data-k="offer:{offer}"]').click()
    listens(w)
    selling = kind == "bid"
    assert main(w).inner_text() == ("Sell 3 for 4,116,000" if selling else "Buy 3 for 4,200,000")
    assert w.get_by_label("How many").count() == 0
    assert "only goes as a whole" in w.locator(".os-tr-ask").inner_text()
    only_what_the_server_said(w, net, ASK)
    press(w)
    w.get_by_role("heading", name=re.compile(f"^{'Sold' if selling else 'Bought'} 3")).wait_for()
    now, them = chain.do("see", id=me["id"]), chain.do("see", id=other["id"])
    assert now["sales"] == [[offer, 3, 1_400_000, 84_000]] and len(net.sent) == 1
    assert them["offers"][0][2] == 0 and them["offers"][0][4] == "filled"


def test_selling_into_a_bid_after_a_lost_answer(desk, chain):
    """The first try closes the bid. The second one hears that this was us, and not that the bid is gone."""
    buyer = chain.do("player", name="buyer", coins=9_000_000)
    me = chain.do("player", name="mara", coins=100, items={CHIP: 5})
    bid = chain.do("offer", owner=buyer["id"], kind="bid", item=CHIP, qty=2, each=1_300_000)
    _, w, net = desk(me, "Market")
    item(w)
    w.locator(f'[data-k="offer:{bid}"]').click()
    listens(w)
    w.get_by_role("button", name="All 2").click()
    listens(w)
    assert main(w).inner_text() == "Sell 2 for 2,548,000" and "Tax 2%" in w.locator(".os-tr-ask").inner_text()
    only_what_the_server_said(w, net, ASK)
    net.plan = ["lost"]
    press(w)
    w.get_by_role("heading", name=re.compile("^Sold 2")).wait_for(timeout=15000)
    only_what_the_server_said(w, net, ASK)
    now = chain.do("see", id=me["id"])
    assert (now["coins"], now["items"], now["sales"]) == (2_548_100, {CHIP: 3}, [[bid, 2, 1_300_000, 52_000]])
    assert len(net.sent) == 2 and chain.do("see", id=buyer["id"])["offers"][0][4] == "filled"


def test_an_extreme_price_asks_twice(desk, chain):
    seller = chain.do("player", name="seller", items={CHIP: 10})
    me = chain.do("player", name="mara", coins=60_000_000)
    offer = chain.do("offer", owner=seller["id"], kind="sell", item=CHIP, qty=1, each=30_000_000)
    t, w, net = desk(me, "Market")
    item(w)
    w.locator(f'[data-k="offer:{offer}"]').click()
    listens(w)
    assert main(w).inner_text() == "Review and buy"
    main(w).click(click_count=2, delay=5)
    heading(w, "Are you sure?")
    t.pg.wait_for_timeout(300)
    assert net.sent == [] and "This cannot be undone." in w.locator(".os-tr-ask").inner_text()
    only_what_the_server_said(w, net, ASK)
    w.get_by_role("button", name="Cancel").click()
    assert chain.do("see", id=me["id"])["coins"] == 60_000_000
    w.locator(f'[data-k="offer:{offer}"]').click()
    listens(w)
    press(w)
    listens(w)
    assert main(w).inner_text() == "I understand, buy"
    main(w).dblclick()
    w.get_by_role("heading", name=re.compile("^Bought 1")).wait_for()
    now = chain.do("see", id=me["id"])
    assert (now["coins"], len(now["sales"]), len(net.sent)) == (30_000_000, 1, 1)


def test_an_offer_that_somebody_else_was_faster_with(desk, chain):
    seller = chain.do("player", name="seller", items={CHIP: 10})
    me, fast = chain.do("player", name="mara", coins=9_000_000), chain.do("player", name="fast", coins=9_000_000)
    offer = chain.do("offer", owner=seller["id"], kind="sell", item=CHIP, qty=1, each=1_400_000)
    _, w, _ = desk(me, "Market")
    item(w)
    w.locator(f'[data-k="offer:{offer}"]').click()
    listens(w)
    q = ask(chain, fast, "POST", f"/api/v1/me/market/offers/{offer}/quote", {"qty": 1})[1]["data"]
    assert ask(chain, fast, "POST", f"/api/v1/me/market/offers/{offer}/take", {"qty": 1, "version": q["version"], "level": q["check"]["level"], "total": q["total"], "after": q["after"], "confirmed": False})[0] == 200
    press(w)
    heading(w, "Nothing was bought")
    now = chain.do("see", id=me["id"])
    assert (now["coins"], now["items"], now["sales"]) == (9_000_000, {}, [])


def test_posting_after_a_lost_answer_is_one_offer(desk, chain):
    me = chain.do("player", name="mara", items={CHIP: 5})
    _, w, net = desk(me, "Market")
    item(w)
    w.locator('[data-k="item:sell"]').click()
    w.get_by_label("How many").fill("3")
    w.get_by_label("Price each, in shards").fill("1,600,000")
    w.locator('[data-k="review"]').click()
    listens(w)
    assert main(w).inner_text() == "Post offer, 4,800,000"
    only_what_the_server_said(w, net, ASK)
    net.plan = ["lost"]
    main(w).dblclick()
    heading(w, "No answer yet")
    w.locator(".os-tr-ask-buttons > :first-child", has_text="Done").wait_for(timeout=15000)
    only_what_the_server_said(w, net, ASK)
    now = chain.do("see", id=me["id"])
    assert [o[1:] for o in now["offers"]] == [["sell", 3, 1_600_000, "open"]] and now["items"] == {CHIP: 2}
    assert len(net.sent) == 2 and net.sent[0] == net.sent[1]
    press(w)
    # The form is empty again, so the same offer is not posted once more by accident.
    assert w.locator('[data-k="review"]').count() == 0


def test_another_price_and_cancelling_after_a_lost_answer(desk, chain):
    """A bid that goes up takes the difference once, and what comes back comes back once."""
    me = chain.do("player", name="mara", coins=9_000_000)
    bid = chain.do("offer", owner=me["id"], kind="bid", item=CHIP, qty=2, each=1_000_000)
    _, w, net = desk(me, "Market")
    w.locator('.os-tr-nav [data-page="mine"]').click()
    w.locator(f'[data-k="price:{bid}"]').click()
    listens(w)
    w.get_by_label("New price each").fill("1,250,000")
    press(w)
    w.locator(".os-tr-ask[data-listens]", has_text="1,250,000 each").wait_for()
    only_what_the_server_said(w, net, ASK)
    net.plan = ["lost"]
    press(w)
    heading(w, "No answer yet")
    assert chain.do("see", id=me["id"])["coins"] == 6_500_000
    listens(w)
    w.get_by_role("button", name="Try again").click()
    w.locator(".os-tr-ask").wait_for(state="hidden")
    now = chain.do("see", id=me["id"])
    assert (now["coins"], now["offers"]) == (6_500_000, [[bid, "bid", 2, 1_250_000, "open"]])
    w.locator(f'[data-k="cancel:{bid}"]').click()
    listens(w)
    net.plan = ["lost"]
    press(w)
    heading(w, "No answer yet")
    listens(w)
    w.get_by_role("button", name="Try again").click()
    w.locator(".os-tr-ask").wait_for(state="hidden")
    now = chain.do("see", id=me["id"])
    assert (now["coins"], now["offers"][0][4]) == (9_000_000, "cancelled") and len(net.sent) == 4


def test_a_refusal_after_a_lost_answer_does_not_say_that_nothing_changed(desk, chain):
    """The first try cancelled the bid and nobody heard. The second one comes too fast; that says nothing about the first."""
    me = chain.do("player", name="mara", coins=9_000_000)
    bid = chain.do("offer", owner=me["id"], kind="bid", item=CHIP, qty=2, each=1_000_000)
    _, w, net = desk(me, "Market")
    w.locator('.os-tr-nav [data-page="mine"]').click()
    w.locator(f'[data-k="cancel:{bid}"]').click()
    net.plan = ["lost"]
    press(w)
    heading(w, "No answer yet")
    for _ in range(12):
        last = ask(chain, me, "DELETE", "/api/v1/me/market/offers/999999")[0]
    assert last == 429, "the writes of this minute are used up"
    press(w)
    heading(w, "That did not work")
    assert "An earlier try may have gone through." in w.locator(".os-tr-ask").inner_text()
    now = chain.do("see", id=me["id"])
    assert (now["coins"], now["offers"][0][4]) == (9_000_000, "cancelled")


# --------------------------------------------------------------------------- #
# The same figures as in Discord
# --------------------------------------------------------------------------- #
FIGURE = re.compile(r"[+\u2212-]?\d[\d,]*(?:\.\d+)?%?")


#: `<:lucky_chip:1397215754667163800>`: a picture in Discord, not a figure.
EMOJI = r"<a?:\w+:\d+>"
#: `<t:1798842978:R>`: a time, which Discord shows as "in 3 days" (B8 puts it on the market cards). Not a figure.
DISCORD_TIME = r"<t:\d+(:[a-zA-Z])?>"


def figures(text, *leave_out):
    """Every number in a text, as it is written. Times and page numbers are left out by the caller."""
    for pattern in (EMOJI, DISCORD_TIME, *leave_out):
        text = re.sub(pattern, " ", text)
    return {f.strip(",").replace("-", "\u2212") for f in FIGURE.findall(text) if len(f.strip(",")) > 1}


def at_rest(w):
    """Nothing is on its way: not the figures of this page, and not the sum for the number that is typed, which is asked for after them."""
    w.locator('[data-k="refresh"]:not([aria-busy])').wait_for()
    w.locator(".os-tr-order[data-waits]").wait_for(state="detached")


def same_as_discord(w, chain, me, cog, command, *leave_out, named=None, least=4, versions=(False, True)):
    """Every figure Discord shows is on this page, digit for digit: from the text card, and from the picture with the text under it."""
    at_rest(w)
    page = figures(w.locator(".os-tr").inner_text(), *leave_out)
    for cards in versions:
        card = chain.do("discord", id=me["id"], cog=cog, command=command, named=named, cards=cards)
        there = figures(card, *leave_out)
        assert len(there) >= least and there - page == set(), f"{command}, {'picture' if cards else 'text'}: {sorted(there - page)} not on the page\n{card}\n---\n{w.locator('.os-tr').inner_text()}"


CLOCK = r"\d\d:\d\d( UTC)?"
PAGES = r"\b[Pp]age \d+ of \d+"

ASK = ".os-tr-ask"
DAY = r"\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b"
#: Numbers that are part of what the window says itself: "The last 30 days", "Bought in 24 hours", "\u22125% to +5%".
OWN_WORDS = (CLOCK, DAY, r"\b\d+ (days|hours)\b", "\u22125% to \\+5%", r"\bat most 100 shown\b")
#: The text of a part of the window, without the charts (they have round numbers along the side) and the buttons 10 and 100.
TEXT = """(e) => {
    const out = [...e.querySelectorAll('.os-tr-chart, .os-tr-quick > button')].filter((x) => x.matches('.os-tr-chart') || /^\\d+$/.test(x.textContent));
    for (const x of out) x.hidden = true;
    const text = e.innerText;
    for (const x of out) x.hidden = false;
    return text;
}"""


def only_what_the_server_said(w, net, where=".os-tr-page", least=3):
    """The other way round: every figure on the screen is in the newest answers of the server, digit for digit. This window works nothing
    out by itself, so a figure nobody gave is wrong. Without plus and minus: a fee is +35 for who buys and \u221235 for who sells."""
    at_rest(w)
    given = set()

    def take(v):
        if isinstance(v, dict):
            v = list(v.values())
        if isinstance(v, list):
            for x in v:
                take(x)
        elif isinstance(v, str):
            given.update(f.lstrip("+\u2212") for f in figures(v, r"^\d{4}-\d\d-\d\d.*"))
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            given.add(f"{abs(v):,}")

    for answer in list(net.answers.values()):
        take(answer.json())
    text = w.locator(where).evaluate(TEXT)
    there = {f.lstrip("+\u2212") for f in figures(text, *OWN_WORDS)}
    made_up = sorted(f for f in there if len(f) > 1 and f not in given and f.rstrip("%") not in given)
    assert len(there) >= least and not made_up, f"{made_up} did not come from the server\n{text}"


def test_the_exchange_says_what_the_discord_cards_say(desk, chain):
    me = chain.do("player", name="mara")
    _, w, net = desk(me)
    company(w)
    question(w, qty=12)
    press(w)
    heading(w, "Bought 12 GOLDWR")
    press(w)
    chain.do("tick", bp=30)
    w.get_by_role("button", name="Refresh").click()
    # On the page itself: the list on the left has the new price a moment earlier.
    w.locator(".os-tr-price", has_text=f"{chain.do('prices')['GOLDWR']:,}").wait_for()
    same_as_discord(w, chain, me, "Stock", "quote", CLOCK, named={"company": "GOLDWR"}, least=8)
    only_what_the_server_said(w, net, least=12)
    w.locator('.os-tr-nav [data-page="all"]').click()
    w.locator(".os-tr-table").wait_for()
    # Two companies can happen to have the same figure, so there are not always sixteen different ones.
    same_as_discord(w, chain, me, "Stock", "stock", CLOCK, least=12)
    only_what_the_server_said(w, net, least=12)
    w.locator('.os-tr-nav [data-page="shares"]').click()
    w.locator(".os-tr-equation").wait_for()
    same_as_discord(w, chain, me, "Stock", "portfolio", CLOCK)
    only_what_the_server_said(w, net, least=8)
    w.locator('.os-tr-nav [data-page="orders"]').click()
    w.locator(".os-tr-table").wait_for()
    only_what_the_server_said(w, net)


def test_the_market_says_what_the_discord_cards_say(desk, chain):
    seller = chain.do("player", name="seller", coins=90_000_000, items={CHIP: 30})
    me = chain.do("player", name="mara", coins=9_000_000, items={CHIP: 9})
    for kind, qty, each in (("sell", 4, 1_710_000), ("sell", 2, 1_555_000), ("bid", 3, 1_222_000)):
        chain.do("offer", owner=seller["id"], kind=kind, item=CHIP, qty=qty, each=each)
    chain.do("offer", owner=me["id"], kind="sell", item=CHIP, qty=2, each=1_888_000)
    chain.do("offer", owner=me["id"], kind="bid", item=CHIP, qty=1, each=1_111_000)
    _, w, net = desk(me, "Market")
    item(w)
    same_as_discord(w, chain, me, "Market", "info", r"\b14 days", PAGES, named={"item": f"#{NO}"})
    only_what_the_server_said(w, net, least=8)
    w.locator('.os-tr-nav [data-page="mine"]').click()
    w.locator(".os-tr-table").wait_for()
    same_as_discord(w, chain, me, "Market", "offers", PAGES)
    only_what_the_server_said(w, net, least=5)
    w.locator('.os-tr-nav [data-page="start"]').click()
    w.locator(".os-tr-table").wait_for()
    # Since B8 (1.18.0) "+market" as text is the list of sell offers, and as a picture still the start page.
    same_as_discord(w, chain, me, "Market", "market", PAGES, least=2, versions=(True,))
    only_what_the_server_said(w, net)
    for page in ("sell", "bid"):
        w.locator(f'.os-tr-nav [data-page="{page}"]').click()
        w.locator(".os-tr-table", has_text="1,555,000" if page == "sell" else "1,222,000").wait_for()
        only_what_the_server_said(w, net)
        if page == "sell":
            # Discord writes a total under each offer; here the total is in the sum that is asked before anything is bought.
            same_as_discord(w, chain, me, "Market", "market", PAGES, r"Total [\d,]+", least=2, versions=(False,))
