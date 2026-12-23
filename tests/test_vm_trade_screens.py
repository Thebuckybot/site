"""How Exchange and Market look and listen in vm.html: every page, on a computer, a tablet and a phone (23-12-2026).

Light on purpose. The bot behind it is made up (tests/vm_trade_sim.py); everything about shards is in test_vm_trade_money.py, against the
real one. What every app of the VM has to do is in test_vm_schil.py, and the same requirements are used here.

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-beurs python -m pytest tests/test_vm_trade_screens.py
"""
from __future__ import annotations

import datetime as dt
import json
import pathlib
import random
import re
import sys
from urllib.parse import urlsplit

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import contrast_meting as cm  # noqa: E402
import vm_trade_sim as sim  # noqa: E402
from test_vm_schil import EISEN  # noqa: E402
from vm_hulp import browser, doelen_te_klein, geen_overloop, tab  # noqa: E402,F401

SIZES = [(390, 844, 44), (768, 1024, 44), (1440, 900, 24)]


@pytest.fixture
def trade(tab):  # noqa: F811
    """`trade(1440, 900)` gives (tab, the made-up world) with both apps switched on, at the desk."""
    def make(width=1440, height=900, *, exchange=True, market=True, **more):
        t = tab(width, height, touch=width < 1000, **more)
        # Chrome says nothing in the console about a box that keeps changing its own size; the page itself does hear it.
        t.pg.add_init_script("window.__errors = []; window.addEventListener('error', (e) => window.__errors.push(e.message))")
        world = sim.put_in(t.stand, exchange=exchange, market=market)
        t.binnen()
        return t, world
    return make


def ready(w):
    """The page shows an answer, and nothing is on its way any more."""
    w.locator(".os-tr-page").wait_for(state="attached")
    w.page.wait_for_function("(e) => !e.querySelector('.os-tr-in > .os-midden:not([role]), .os-tr-order[data-waits]')", arg=w.element_handle())


def to_list(w):
    back = w.locator('[data-k="back"]')
    if back.is_visible():
        back.click()


def go(w, name, arg=None):
    to_list(w)
    w.locator(f'.os-tr-nav [data-page="{name}"]' + (f'[data-arg="{arg}"]' if arg else "")).click()
    ready(w)


def pick(w, text):
    w.get_by_role("button", name=text, exact=True).click()


EVERY = {
    "Exchange": [("all", None), ("company", "GOLDWR"), ("company", "QHBR"), ("shares", None), ("orders", None), ("news", None), ("guide", None)],
    "Market": [("start", None), ("sell", None), ("bid", None), ("item", "116"), ("item", "103"), ("mine", None), ("history", None), ("post", None)],
}


# --------------------------------------------------------------------------- #
# The switches
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("exchange, market", [(False, False), (True, False), (False, True), ("true", 1)])
def test_an_app_is_only_there_when_its_own_switch_is_exactly_on(trade, exchange, market):
    t, _ = trade(exchange=exchange, market=market)
    pg = t.pg
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    for name, on in (("Exchange", exchange), ("Market", market)):
        assert pg.locator(".os-start").get_by_role("button", name=name, exact=True).count() == (1 if on is True else 0), name
    pg.keyboard.press("Escape")
    apps = t.app("Apps").inner_text()
    assert ("Shares in invented companies" in apps, "Buy and sell items with other players." in apps) == (exchange is True, market is True)
    loaded = [p for p in t.stand.paden() if re.search(r"/apps/(exchange|market)/|os-trade\.css|/me/(exchange|market)", p)]
    assert loaded == [], "an app that nobody opened loads nothing"


def test_the_switch_goes_off_while_somebody_is_looking(trade):
    t, world = trade()
    w = t.app("Exchange")
    ready(w)
    shut = json.dumps({"error": "This part is not open.", "feature": "stocks_vm"})
    for path in ("", "/companies/GOLDWR", "/orders", "/shares", "/news", "/guide"):
        t.stand.vast["/api/v1/me/exchange" + path] = (503, shut)
    w.get_by_role("button", name="Refresh").click()
    w.get_by_text("Could not refresh, so these figures are older.").first.wait_for()
    assert w.locator(".os-tr-table tbody tr").count() == 8, "what was there stays"
    go(w, "company", "GOLDWR")
    w.locator(".os-tr-page").get_by_text("This part is not open.").wait_for()
    assert w.locator('[data-k="buy"]').count() == 0 and world.executed == []


# --------------------------------------------------------------------------- #
# What every page has to do
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("theme", ["dark", "light"])
@pytest.mark.parametrize("width, height, touch", SIZES)
@pytest.mark.parametrize("app", EVERY)
def test_every_page_meets_the_requirements(trade, app, width, height, touch, theme):
    """Names, roles, sizes of what can be pressed, contrast and width, in both themes."""
    t, _ = trade(width, height, thema=theme)
    w = t.app(app)
    ready(w)
    wrong = {}

    def look(where):
        t.pg.wait_for_timeout(60)
        found = t.pg.evaluate(EISEN)
        bad = {k: v for k, v in found.items() if v and k not in ("mains", "status")}
        if (found["mains"], found["status"]) != (1, 1):
            bad["mains/status"] = (found["mains"], found["status"])
        bad |= {k: v for k, v in (("too small", doelen_te_klein(t.pg, touch)), ("contrast", cm.meet(t.pg, wortel="#os"))) if v}
        wide = t.pg.evaluate("() => [...document.querySelectorAll('.os-tr-page, .os-tr-nav, .os-tr-card, .os-tr-ask')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.checkVisibility()).map(e => [e.className, e.scrollWidth, e.clientWidth])")
        if wide:
            bad["wider than itself"] = wide
        if bad:
            wrong[where] = bad

    look("list")
    for name, arg in EVERY[app]:
        go(w, name, arg)
        look(f"{name} {arg or ''}")
    if app == "Exchange":
        go(w, "company", "GOLDWR")
        for shape in ("Candles", "Table"):
            pick(w, shape)
            look(shape)
        w.locator('[data-k="buy"]').click()
    else:
        go(w, "item", "111")
        w.locator('[data-k^="offer:"]', has_text="Buy").last.click()
    w.locator(".os-tr-ask[data-listens]").wait_for()
    look("question")
    geen_overloop(t.pg)
    assert (wrong, t.pg.evaluate("() => window.__errors")) == ({}, [])


@pytest.mark.parametrize("app, name, arg", [("Exchange", "company", "GOLDWR"), ("Market", "item", "116")])
def test_on_a_phone_first_the_list_and_then_one_page(trade, app, name, arg):
    t, _ = trade(390, 844)
    w = t.app(app)
    ready(w)
    assert w.locator(".os-tr-nav").is_visible() and w.locator(".os-tr-page").is_hidden()
    row = w.locator(f'.os-tr-nav [data-page="{name}"][data-arg="{arg}"]')
    row.click()
    ready(w)
    assert w.locator(".os-tr-nav").is_hidden() and w.locator(".os-tr-page").is_visible()
    assert w.locator(".os-tr-title").evaluate("e => e === document.activeElement"), "the title of the page has the focus"
    w.locator('[data-k="back"]').click()
    assert row.is_visible() and row.evaluate("e => e === document.activeElement"), "back on the line somebody came from"
    sizes = w.locator("input").evaluate_all("es => es.filter(e => e.checkVisibility()).map(e => parseFloat(getComputedStyle(e).fontSize))")
    assert all(size >= 16 for size in sizes), "iOS zooms in below 16 px"


def test_two_apps_next_to_each_other_on_a_tablet(trade):
    """Half a tablet is 384 px wide: then the window shows one page at a time, whatever the screen is."""
    t, _ = trade(768, 1024)
    for app in ("Exchange", "Market"):
        ready(t.app(app))
    for app in ("exchange", "market"):
        w = t.win(app)
        if w.count() and w.is_visible():
            assert w.locator(".os-win-lijf").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    geen_overloop(t.pg)


# --------------------------------------------------------------------------- #
# Without a mouse
# --------------------------------------------------------------------------- #
def test_buying_with_only_a_keyboard(trade):
    t, world = trade()
    w = t.app("Exchange")
    ready(w)
    pg = t.pg
    w.locator('.os-tr-nav [data-arg="SLTW"]').focus()
    pg.keyboard.press("Enter")
    ready(w)
    w.get_by_label("Shares", exact=True).focus()
    pg.keyboard.press("Control+A")
    pg.keyboard.type("4")
    w.get_by_role("button", name="Buy 4", exact=True).focus()
    pg.keyboard.press("Enter")
    w.locator(".os-tr-ask[data-listens]").wait_for()
    assert w.locator(".os-tr-ask h3").evaluate("e => e === document.activeElement"), "the focus is on the question, not on its button"
    # Nothing behind the question can be reached.
    for _ in range(6):
        pg.keyboard.press("Tab")
        assert pg.evaluate("() => { const a = document.activeElement; return a === document.body || !a.closest('.os-tr-rest'); }")
    w.locator(".os-tr-ask h3").focus()
    pg.keyboard.press("Escape")
    assert w.locator(".os-tr-ask").count() == 0 and world.executed == []
    assert w.locator('[data-k="buy"]').evaluate("e => e === document.activeElement"), "back on the button that asked"
    pg.keyboard.press("Enter")
    w.locator(".os-tr-ask[data-listens]").wait_for()
    pg.keyboard.press("Tab")
    pg.keyboard.press("Enter")
    w.get_by_role("heading", name="Bought 4 SLTW").wait_for()
    assert [e[1:5] for e in world.executed] == [("order", "buy", "SLTW", 4)]


def test_a_chart_reads_with_the_arrow_keys_and_says_what_the_table_says(trade):
    t, _ = trade()
    w = t.app("Exchange")
    ready(w)
    go(w, "company", "GOLDWR")
    chart = w.locator(".os-tr-chart[role=slider]").first
    chart.focus()
    said = []
    for key in ("End", "ArrowLeft", "ArrowLeft", "Home"):
        t.pg.keyboard.press(key)
        said.append(chart.get_attribute("aria-valuetext"))
    assert len(set(said)) == 4 and all("UTC" in s for s in said)
    pick(w, "Table")
    rows = w.locator(".os-tr-roll tbody tr").all_inner_texts()
    prices = [re.findall(r"\d[\d,]{3,}", row) for row in rows]                 # open, high, low and close
    assert f": {prices[0][3]} shards" in said[0] and f": {prices[1][3]} shards" in said[1] and f": {prices[-1][3]} shards" in said[3]


# --------------------------------------------------------------------------- #
# What a player reads
# --------------------------------------------------------------------------- #
def test_a_direction_is_never_only_a_colour(trade):
    """Every change has an arrow and a sign (or is exactly nothing), and no sentence says `up` or `down`."""
    t, _ = trade()
    w = t.app("Exchange")
    ready(w)
    for name, arg in EVERY["Exchange"]:
        go(w, name, arg)
        for text, look, icon in w.locator(".os-tr-ch").evaluate_all("es => es.filter(e => e.checkVisibility()).map(e => [e.innerText.trim(), e.className, !!e.querySelector('svg')])"):
            way = "up" if text.startswith("+") else "down" if text.startswith("\u2212") else "flat"
            assert f"is-{way}" in look and (icon or way == "flat"), (name, text, look)
        if name != "guide":
            assert not re.search(r"\b(up|down)\b \d", w.locator(".os-tr-page").inner_text()), name


TILES = """async (widths) => {
    const map = document.querySelector('.os-tr-map');
    const bad = [];
    for (const width of widths) {
        map.style.width = `${width}px`;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        for (const tile of map.children) {
            const box = tile.getBoundingClientRect();
            const words = [...tile.children].filter((e) => e.checkVisibility()).map((e) => {
                if (e.matches('svg, .os-tr-tile-name')) return [e, e.getBoundingClientRect()];
                const all = document.createRange();
                all.selectNodeContents(e);
                return [e, all.getBoundingClientRect()];
            });
            words.forEach(([a, r], i) => {
                if (r.left < box.left + 4 || r.right > box.right - 4 || r.top < box.top + 2 || r.bottom > box.bottom - 2) bad.push([width, a.textContent, 'sticks out']);
                for (const [b, q] of words.slice(i + 1))
                    if (r.left < q.right + 6 && q.left < r.right + 6 && r.top + 3 < q.bottom && q.top + 3 < r.bottom) bad.push([width, a.textContent || 'line', 'touches', b.textContent || 'line']);
            });
        }
    }
    map.style.width = '';
    return bad;
}"""


@pytest.mark.parametrize("width, height, widths", [(1440, 900, range(440, 900, 11)), (390, 844, range(250, 600, 11))])
def test_every_tile_has_room_for_its_words(trade, width, height, widths):
    """The map of all companies on many widths and on four invented days, with low and high prices and small and large steps."""
    t, _ = trade(width, height)
    got, chance = [], random.Random(3)
    t.pg.on("response", lambda r: got.append(r) if urlsplit(r.url).path == "/api/v1/me/exchange" else None)
    w = t.app("Exchange")
    ready(w)
    go(w, "all")
    assert t.pg.evaluate(TILES, list(widths)) == []
    day = got[-1].json()
    companies = day["data"]["companies"]
    for _ in range(4):
        for c in companies:
            bp = chance.choice((-1, 1)) * chance.choice((4, 87, 940, 2480))
            c |= {"price": chance.choice((88, 4_210, 23_118, 188_888, 1_204_700)), "traded": chance.choice((0, 3, 60, 900)), "status": "open"}
            c["change"] |= {"bp": bp, "text": f"{'+' if bp > 0 else sim.MINUS}{abs(bp) / 100:.2f}%"}
        chance.choice(companies)["status"] = "paused"
        t.stand.vast["/api/v1/me/exchange"] = (200, json.dumps(day))
        w.get_by_role("button", name="Refresh").click()
        w.locator(f'[data-k="tile:{companies[0]["ticker"]}"]', has_text=companies[0]["change"]["text"]).wait_for()
        assert t.pg.evaluate(TILES, list(widths)) == []


def test_a_new_quarter_of_an_hour_comes_by_itself_and_leaves_the_typing_alone(trade):
    t, world = trade()
    pg = t.pg
    pg.clock.install(time=world.now())
    w = t.app("Exchange")
    ready(w)
    go(w, "company", "GOLDWR")
    field = w.get_by_label("Shares", exact=True)
    field.fill("37")
    before = w.locator(".os-tr-price strong").inner_text()
    world.extra += sim.TICK
    while world.answer("GET", "/api/v1/me/exchange", {}, {}, t.stand.gebruiker)[1]["data"]["companies"][0]["price"] == int(before.replace(",", "")):
        world.extra += sim.TICK
    asked = len(t.stand.log)
    pg.clock.fast_forward(sim.TICK * 1000 + 25000)
    pg.wait_for_function("(old) => document.querySelector('.os-tr-price strong').innerText !== old", arg=before)
    assert field.input_value() == "37" and field.evaluate("e => e === document.activeElement")
    assert len(t.stand.log) - asked < 14, "one round of questions per quarter, not one every few seconds"


def test_without_an_answer_there_is_a_way_on(trade):
    t, _ = trade()
    t.stand.vast["/api/v1/me/market"] = (502, "<html>bad gateway</html>")
    t.stand.vast["/api/v1/me/market/items"] = (502, "<html>bad gateway</html>")
    w = t.app("Market")
    again = w.locator(".os-tr-page").get_by_role("button", name="Try again")
    again.wait_for()
    t.stand.vast.clear()
    again.click()
    w.locator(".os-tr-page .os-tr-table").wait_for()


def test_signed_out_is_said_in_words(trade):
    """The desktop goes back to signing in by itself. When it gets no answer about that, this page has to say it."""
    t, _ = trade()
    w = t.app("Exchange")
    go(w, "company", "GOLDWR")
    w.locator('[data-k="buy"]').click()
    w.locator(".os-tr-ask[data-listens]").wait_for()
    t.stand.altijd_ingelogd, t.stand.me = False, (502, "<html>bad gateway</html>")
    w.locator(".os-tr-ask-buttons > :first-child").click()
    w.get_by_role("heading", name="Nothing was bought").wait_for()
    said = "You are signed out in this browser. Reload the page to sign in again."
    assert w.locator(".os-tr-ask").get_by_text(said).is_visible()
    w.locator(".os-tr-ask").get_by_role("button", name="Close", exact=True).click()
    go(w, "news")
    assert w.get_by_text(said).is_visible() and w.get_by_role("button", name="Reload the page").is_visible()


@pytest.mark.parametrize("app, page, title", [("Exchange", ("company", "GOLDWR"), "Buy 10 GOLDWR?"), ("Market", ("item", "116"), "Buy from offer M")])
def test_a_slow_sum_says_so_and_can_be_stopped(trade, app, page, title):
    t, world = trade()
    w = t.app(app)
    ready(w)
    go(w, *page)
    buy = w.locator('[data-k="buy"]') if app == "Exchange" else w.locator('[data-k^="offer:"]', has_text="Buy").first
    path = "/api/v1/me/exchange/quote" if app == "Exchange" else f"/api/v1/me/market/offers/{buy.get_attribute('data-k').split(':')[1]}/quote"
    t.stand.traag[path] = 1.4
    buy.click()
    w.get_by_role("heading", name="Asking Bucky").wait_for()
    w.locator(".os-tr-ask").get_by_role("button", name="Cancel").click()
    t.pg.wait_for_timeout(1500)
    assert w.locator(".os-tr-ask").count() == 0, "somebody who left does not get the question after all"
    assert buy.evaluate("e => e === document.activeElement")
    buy.click()
    w.get_by_role("heading", name="Asking Bucky").wait_for()
    w.get_by_role("heading", name=title).wait_for()
    assert world.executed == []


# Two presses in the same moment, however busy this computer is.
PRESS_BOTH = "(w, keys) => keys.forEach((k) => w.querySelector(k).click())"


def test_leaving_a_slow_sum_leaves_both_when_two_offers_were_pressed(trade):
    t, world = trade()
    w = t.app("Market")
    ready(w)
    go(w, "item", "116")
    offers = w.locator('[data-k^="offer:"]', has_text="Buy")
    keys = [offers.nth(i).get_attribute("data-k") for i in range(2)]
    for key in keys:
        t.stand.traag[f"/api/v1/me/market/offers/{key.split(':')[1]}/quote"] = 1.6
    w.evaluate(PRESS_BOTH, [f'[data-k="{key}"]' for key in keys])
    w.get_by_role("heading", name="Asking Bucky").wait_for()
    t.pg.wait_for_timeout(200)
    w.locator(".os-tr-ask").get_by_role("button", name="Cancel").click()
    t.pg.wait_for_timeout(1800)
    assert w.locator(".os-tr-ask").count() == 0
    assert world.executed == []


@pytest.mark.parametrize("app, page, other", [("Exchange", ("company", "GOLDWR"), "news"), ("Market", ("item", "116"), "history")])
def test_a_sum_does_not_follow_somebody_to_another_page(trade, app, page, other):
    t, world = trade()
    w = t.app(app)
    ready(w)
    go(w, *page)
    key = "buy" if app == "Exchange" else w.locator('[data-k^="offer:"]', has_text="Buy").first.get_attribute("data-k")
    t.stand.traag["/api/v1/me/exchange/quote" if app == "Exchange" else f"/api/v1/me/market/offers/{key.split(':')[1]}/quote"] = 1.2
    w.evaluate(PRESS_BOTH, [f'[data-k="{key}"]', f'.os-tr-nav [data-page="{other}"]'])
    ready(w)
    for _ in range(10):
        t.pg.wait_for_timeout(200)
        assert w.locator(".os-tr-ask").count() == 0, "a question about the page somebody left"
    assert world.executed == []


def test_the_post_form_says_what_is_wrong_before_anything_leaves(trade):
    t, world = trade()
    w = t.app("Market")
    ready(w)
    go(w, "item", "116")
    w.locator('[data-k="item:sell"]').click()
    asked = len(t.stand.log)
    w.get_by_label("Price each, in shards").fill("1.5")
    w.locator('[data-k="review"]').click()
    assert w.locator(".os-tr-note.is-bad").count() >= 1 and w.locator(".os-tr-ask").count() == 0
    assert [p for _, p in t.stand.log[asked:] if p.endswith("quote")] == [] and world.executed == []


def test_what_can_be_wrong_on_the_exchange_is_said_next_to_the_button(trade):
    t, world = trade()
    w = t.app("Exchange")
    ready(w)
    go(w, "company", "QHBR")
    w.get_by_label("Shares", exact=True).fill("900")
    w.locator('[data-k="buy"]').click()
    w.get_by_text("You only have 4,314,123 shards. Buy fewer.").wait_for()
    world.paused.add("QHBR")
    w.get_by_role("button", name="Refresh").click()
    w.get_by_text("Paused after a big move. You can trade again when it opens.").wait_for()
    assert w.locator('[data-k="buy"]').is_disabled() and w.locator('[data-k="sell"]').is_disabled()
    world.paused.clear()
    world.can_buy = False
    w.get_by_role("button", name="Refresh").click()
    # The same words above the page, next to the button and on the card in Discord.
    w.get_by_text("Buying is paused right now. Selling still works.").wait_for()
    w.get_by_text("Buying is paused right now.", exact=True).wait_for()
    assert w.locator('[data-k="buy"]').is_disabled() and w.locator('[data-k="sell"]').is_enabled(), "this player owns QHBR"
    go(w, "company", "DPBL")
    w.get_by_text("Buying is paused right now. You own no DPBL yet, so there is nothing to sell.").wait_for()
    assert w.locator('[data-k="buy"]').is_disabled() and w.locator('[data-k="sell"]').is_disabled()
    assert world.executed == []


def test_without_a_price_check_there_is_no_empty_column(trade):
    """The price check comes with buying. As long as that is closed, a column with that name would have nothing in it."""
    t, world = trade()
    w = t.app("Market")
    ready(w)
    names = w.locator(".os-tr-table thead th")
    for buying in (True, False):
        world.buying = buying
        for page in ("sell", "bid", "mine", "start"):
            go(w, page)
            assert ("Price check" in names.all_text_contents()) is buying, page
            assert w.locator(".os-tr-table").first.evaluate("(e) => new Set([...e.rows].map((r) => r.cells.length)).size") == 1, page
    assert world.executed == []


def test_lists_can_be_searched_sorted_and_narrowed_down(trade):
    t, _ = trade()
    w = t.app("Market")
    ready(w)
    w.get_by_label("Search items").fill("chip")
    assert w.locator(".os-tr-list .os-tr-choice").all_inner_texts() and all("chip" in s.lower() for s in w.locator(".os-tr-list .os-tr-who b").all_inner_texts())
    w.get_by_label("Search items").fill("nothing like this")
    w.get_by_text("No item here has that name.").wait_for()
    pick(w, "Show all items")
    assert w.locator(".os-tr-list .os-tr-choice").count() == len(sim.ITEMS)
    e = t.app("Exchange")
    ready(e)
    pick(e, "Watching")
    assert e.locator(".os-tr-list .os-tr-who b").all_inner_texts() == ["DPBL", "QHBR"]
    prices = lambda: [int(re.sub(r"\D", "", s)) for s in e.locator(".os-tr-table tbody tr td:nth-child(2)").all_inner_texts()]  # noqa: E731
    e.locator('[data-k="sort:price"]').click()
    first = prices()
    e.locator('[data-k="sort:price"]').click()
    assert first == sorted(first, reverse=first[0] > first[-1]) and prices() == first[::-1] and len(first) == 8

# --------------------------------------------------------------------------- #
# The right figure next to the right name
# --------------------------------------------------------------------------- #
ROWS = """(e) => [...e.querySelectorAll('tr, dl > div')].filter((r) => r.checkVisibility())
    .map((r) => [...r.querySelectorAll('th, td, dt, dd')].map((c) => c.innerText.replace(/\\s+/g, ' ').trim()))"""
n = "{:,}".format


def plus(v):
    return f"{'+' if v > 0 else sim.MINUS if v < 0 else ''}{abs(v):,}"


def moment(iso):
    d = dt.datetime.fromisoformat(iso)
    return f"{d.day} {d:%b}, {d:%H:%M} UTC"


def rows(w, where):
    """Every line of a sum, a list of facts or a table: the words in its cells, from left to right."""
    return w.locator(where).evaluate(ROWS)


def card(name):
    return f'.os-tr-page .os-tr-card:has(> h4:text-is("{name}"))'


@pytest.fixture
def heard(trade):
    """(window, said): `said("GET shares")` is the newest answer of the server, as the page got it."""
    def make(app):
        t, _ = trade()
        got = {}

        def keep(r):
            path = urlsplit(r.url).path
            if path.startswith(f"/api/v1/me/{app.lower()}"):
                got[f"{r.request.method} {path.split('/', 5)[5] if path.count('/') > 4 else ''}"] = r
        t.pg.on("response", keep)
        w = t.app(app)
        ready(w)
        return w, lambda what: got[what].json()["data"]
    return make


def press(w, title):
    """The big button of the question, as soon as it listens; then the next thing the dialog says."""
    w.locator(".os-tr-ask[data-listens] .os-tr-ask-buttons > :first-child").click()
    w.locator(".os-tr-ask").get_by_role("heading", name=title).wait_for()


def away(w):
    """Put the question or the receipt away."""
    w.page.keyboard.press("Escape")
    w.locator(".os-tr-ask").wait_for(state="hidden")


def test_every_figure_of_the_exchange_stands_next_to_its_own_name(heard):
    """A right figure next to a wrong name is wrong as well, so every line is compared with the fields of the server it is made of."""
    w, said = heard("Exchange")
    for side, sign in (("sell", -1), ("buy", 1)):
        go(w, "company", "GOLDWR")
        d, s = said("GET companies/GOLDWR"), said("GET companies/GOLDWR/sums")
        c, me = d["company"], d["mine"]
        assert me["qty"] and me["worth"] != me["paid"] and s["buy"]["total"] != s["sell"]["total"]
        assert rows(w, ".os-tr-order") == [["", "Buy", "Sell"], ["Price per share", n(c["buy"]), n(c["sell"])], ["10 \u00d7 price", n(s["buy"]["gross"]), n(s["sell"]["gross"])],
                                           ["Fee 1%", plus(s["buy"]["fee"]), plus(-s["sell"]["fee"])], ["You pay or get", n(s["buy"]["total"]), n(s["sell"]["total"])]]
        assert rows(w, card("Your shares")) == [[f"{n(me['qty'])} \u00d7 {n(c['sell'])}", n(me["worth"])], ["You paid, with fees", n(me["paid"])]]
        w.get_by_text(f"You have {n(me['coins'])} shards, enough for {n(me['enough_for'])} shares.", exact=True).wait_for()
        big = w.locator(".os-tr-price").inner_text().split()
        assert big[:3] == [n(c["price"]), "shards", c["range_change"]["text"]] and " ".join(big[3:]) == f"{plus(c['range_change']['shards'])} {c['range_since']}"
        assert rows(w, ".os-tr-main .os-tr-facts") == [["Lowest and highest today", f"{n(c['low'])} to {n(c['high'])}"], ["Traded today", f"{n(c['traded'])} shares"], ["Next price", "18:15 UTC"]]

        w.locator(f'[data-k="{side}"]').click()
        w.locator(".os-tr-ask[data-listens]").wait_for()
        q, get = said("POST quote"), "You pay" if side == "buy" else "You get"
        ask = w.locator(".os-tr-ask").inner_text()
        assert rows(w, ".os-tr-ask") == [[f"10 \u00d7 {n(q['each'])}", n(q["gross"])], ["Fee 1%, rounded up", plus(sign * q["fee"])], [get, n(q["total"])]]
        assert f"{n(q['coins'])} shards now, {n(q['coins_after'])} after this. The price holds until {q['until']}." in ask and q["coins"] != q["coins_after"]
        assert f"{'Buy' if side == 'buy' else 'Sell'} for {n(q['total'])}" in ask
        if side == "sell":
            assert q["profit"] and f"That is {n(abs(q['profit']))} {'more' if q['profit'] > 0 else 'less'} than you paid for them." in ask

        press(w, "Bought 10 GOLDWR" if side == "buy" else "Sold 10 GOLDWR")
        o = said("POST orders")
        assert rows(w, ".os-tr-ask") == [[f"10 \u00d7 {n(o['each'])}", n(o["gross"])], ["Fee", plus(sign * o["fee"])], [get, n(o["total"])]]
        assert f"You now have {n(o['coins'])} shards." in w.locator(".os-tr-ask").inner_text() and o["coins"] == q["coins_after"]
        away(w)

    go(w, "shares")
    d = said("GET shares")
    all_, room = d["change"], d["limits"]
    assert rows(w, ".os-tr-equation") == [["Worth now", n(d["worth"])], ["You paid", n(d["paid"])], [f"Result {all_['text']}", plus(all_["shards"])]]
    assert rows(w, card("Your companies"))[1:] == [
        *([f"{r['ticker']} {r['name']}", f"{n(r['qty'])} \u00d7 {n(r['each'])}", n(r["worth"]), n(r["paid"]), f"{plus(r['change']['shards'])} {r['change']['text']}"] for r in d["shares"]),
        ["Together", "", n(d["worth"]), n(d["paid"]), f"{plus(all_['shards'])} {all_['text']}"]]
    assert rows(w, card("Room left")) == [
        ["Shards to spend", n(d["coins"])], ["You can still buy for", n(room["room"])], ["Buys in 24 hours", f"{room['buys_24h']} of {room['max_buys_24h']}"],
        ["Bought in 24 hours", f"{n(room['bought_24h'])} of {n(room['max_bought_24h'])}"], ["In shares", f"{n(d['paid'])} of {n(room['shares'])}"]]

    go(w, "orders")
    did = {"buy": "B Bought", "sell": "S Sold"}
    assert rows(w, ".os-tr-page .os-tr-table") == [
        ["Order", "When", "Shares \u00d7 price", "Sum", "Fee", "You paid or got", "Result"],
        *([f"{did[o['side']]} {o['ticker']}", moment(o["time"]), f"{n(o['qty'])} \u00d7 {n(o['each'])}", n(o["gross"]), plus(o["fee"] if o["side"] == "buy" else -o["fee"]), n(o["total"]),
           "" if o["profit"] is None else plus(o["profit"])] for o in said("GET orders")["orders"])]


def test_every_figure_of_the_market_stands_next_to_its_own_name(heard):
    w, said = heard("Market")
    go(w, "item", "116")
    d = said("GET items/116")
    me = d["mine"]
    assert rows(w, ".os-tr-facts.is-boxed") == [["Lowest price", n(d["lowest_sell"])], ["Highest bid", n(d["highest_bid"])], ["Base value", n(d["item"]["base"])], ["Average sale", n(d["average"])],
                                                ["You own", n(me["owned"])], ["You have", f"{n(me['coins'])} shards"]]
    assert w.locator(".os-tr-price").inner_text().split()[:3] == [n(d["reference"]["price"]), "Recent", "median,"]
    for name, part in (("Sell offers", d["selling"]), ("Bids", d["bidding"])):
        assert [r[:5] for r in rows(w, card(name))[1:]] == [
            [f"M{o['id']}", n(o["each"]), n(o["qty"]) if o["qty"] == o["qty_total"] else f"{n(o['qty'])} of {n(o['qty_total'])}", o["ends_in"], o["level"]["text"]] for o in part["offers"]]

    for part, side in ((d["bidding"], "sell"), (d["selling"], "buy")):
        offer = next(o for o in part["offers"] if not o["mine"])
        go(w, "item", "116")
        w.locator(f'[data-k="offer:{offer["id"]}"]').click()
        w.locator(".os-tr-ask[data-listens]").wait_for()
        q, get = said(f"POST offers/{offer['id']}/quote"), "You pay" if side == "buy" else "You get"
        tax = [] if side == "buy" else [[f"Tax {q['tax_percent']}%", plus(-q["tax"])]]
        assert rows(w, ".os-tr-ask") == [[f"1 \u00d7 {n(q['each'])}", n(q["gross"])], *tax, [get, n(q["total"])]] and q["each"] == offer["each"]
        ask = w.locator(".os-tr-ask").inner_text()
        assert f"{n(q['coins'])} shards now, {n(q['coins_after'])} after this. You own {n(q['owned'])} now, {n(q['owned_after'])} after this." in ask
        assert f"{'Buy' if side == 'buy' else 'Sell'} 1 for {n(q['total'])}" in ask and abs(q["owned_after"] - q["owned"]) == 1
        press(w, "Bought 1x Lucky Chip" if side == "buy" else "Sold 1x Lucky Chip")
        o = said(f"POST offers/{offer['id']}/take")
        assert rows(w, ".os-tr-ask") == [[f"1 \u00d7 {n(o['each'])}", n(o["gross"])], *([] if side == "buy" else [["Tax", plus(-o["tax"])]]), [get, n(o["total"])]]
        assert f"You now have {n(o['coins'])} shards and {n(o['owned'])} of this item." in w.locator(".os-tr-ask").inner_text()
        away(w)

    go(w, "history")
    did, trades = {"buy": "B Bought", "sell": "S Sold"}, said("GET history")["trades"]
    assert rows(w, ".os-tr-page .os-tr-table")[1:] == [
        [f"{did[o['side']]} {o['item']['name']}", moment(o["time"]), f"{n(o['qty'])} \u00d7 {n(o['each'])}", n(o["gross"]), "no tax" if o["side"] == "buy" else plus(-o["tax"]), n(o["total"])]
        for o in trades]

    go(w, "mine")
    mine = said("GET mine")["offers"]
    assert [r[1:4] for r in rows(w, ".os-tr-page .os-tr-table")[1:]] == [
        [n(o["each"]), n(o["qty"]) if o["qty"] == o["qty_total"] else f"{n(o['qty'])} of {n(o['qty_total'])}", n(o["total"])] for o in mine]
    o = next(o for o in mine if o["can_change_price"])
    w.locator(f'[data-k="price:{o["id"]}"]').click()
    w.get_by_label("New price each").fill(n(o["each"] - 10_000))
    w.locator(".os-tr-ask[data-listens]").wait_for()
    pick(w, "Check this price")
    w.locator(".os-tr-ask[data-listens]", has_text="Keep current").wait_for()
    q = said(f"POST offers/{o['id']}/price/quote")
    assert rows(w, ".os-tr-ask") == [["Now", f"{n(o['each'])} each"], ["New", f"{n(o['each'] - 10_000)} each"], [f"{n(o['qty'])} \u00d7 {n(q['each'])}", n(q["gross"])]]
    pick(w, "Keep current")

    for kind, end in (("sell", "You receive if all of it sells"), ("bid", None)):
        go(w, "item", "116")
        w.locator(f'[data-k="item:{kind}"]').click()
        w.get_by_label("How many").fill("3")
        w.get_by_label("Price each, in shards").fill("1,300,000")
        w.locator('[data-k="review"]').click()
        w.locator(".os-tr-ask[data-listens]").wait_for()
        q = said("POST quote")
        first = [f"3 \u00d7 {n(1_300_000)}", n(q["gross"])]
        assert rows(w, ".os-tr-ask") == ([first, [f"Tax {q['tax_percent']}%", plus(-q["tax"])], [end, n(q["total"])]] if end else [first])
        ask = w.locator(".os-tr-ask").inner_text()
        assert (f"You own {n(q['owned'])} now, {n(q['owned_after'])} after this." if end else f"{n(q['coins'])} shards now, {n(q['coins_after'])} after this.") in ask
        assert f", {n(q['gross'])}" in ask and q["gross"] == 3_900_000
        away(w)
