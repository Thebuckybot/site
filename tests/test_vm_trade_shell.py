"""Exchange and Market inside the shell of the new VM: help, search, the back button of a phone, the lock, messages, and names that are
far too long (29-12-2026).

The apps were made next to the shell and joined with it at the end of stage 1. What a window, the lock and the messages do for every app
is tested in test_vm_schil.py and test_vm_help.py; here it is about these two. The bot behind it is made up (tests/vm_trade_sim.py).

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-markt-beurs python -m pytest tests/test_vm_trade_shell.py
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_vm_help import LINT, terug, titel_van  # noqa: E402
from test_vm_trade_screens import EVERY, go, ready, trade  # noqa: E402,F401
from vm_hulp import browser, doelen_te_klein, geen_overloop, playwright_api, tab  # noqa: E402,F401

expect = playwright_api.expect
APPS = {"Exchange": ("company", "GOLDWR"), "Market": ("item", "116")}
#: The first button that buys something on the page of APPS.
BUY = {"Exchange": '[data-k="buy"]', "Market": '[data-k^="offer:"]'}


class Held:
    """Requests that change something wait here until the test decides what becomes of them."""

    def __init__(self, t):
        self.pg, self.waiting = t.pg, []
        t.pg.route("**/api/v1/me/**", self._take)

    def _take(self, route):
        r = route.request
        if r.method == "GET" or r.url.split("?")[0].endswith("/quote"):
            route.fallback()
        else:
            self.waiting.append(route)

    def _next(self):
        for _ in range(400):
            if self.waiting:
                return self.waiting.pop(0)
            self.pg.wait_for_timeout(20)
        raise AssertionError("nothing was sent")

    def carry_out(self):
        """The bot does it, and the answer is still on its way. Gives what makes it arrive."""
        route = self._next()
        answer = route.fetch()
        return lambda: route.fulfill(response=answer)

    def arrive(self):
        """The bot does it, and the answer comes back."""
        self.carry_out()()

    def lose(self):
        """The bot does it, and the answer never comes back."""
        route = self._next()
        route.fetch()
        route.abort()

    def refuse(self, code, message):
        self._next().fulfill(status=409, content_type="application/json", body=json.dumps({"ok": False, "error": {"code": code, "message": message}, "detail": None}))


def question(w, app):
    """Up to the question about buying, and until its button listens."""
    go(w, *APPS[app])
    w.locator(BUY[app], has_text="Buy").first.click()
    w.locator(".os-tr-ask[data-listens]").wait_for()


def press(w):
    w.locator(".os-tr-ask[data-listens]").wait_for()
    w.locator(".os-tr-ask-buttons > :first-child").click()


def lock(pg):
    pg.locator(".os-bar").get_by_role("button", name="Start").click()
    pg.get_by_role("button", name="Lock").click()
    pg.wait_for_selector("#os[data-stand=lock]")


# --------------------------------------------------------------------------- #
# Help and search
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("exchange, market", [(True, True), (True, False), (False, True), (False, False)])
def test_help_has_an_article_for_an_app_exactly_when_the_app_is_there(trade, exchange, market):  # noqa: F811
    t, _ = trade(exchange=exchange, market=market)
    assert t.pg.evaluate(LINT, []) == []
    there = t.pg.evaluate("async () => (await import('/vm/help/artikelen.js')).ARTIKELEN.map((a) => a.id)")
    assert ("exchange" in there, "market" in there) == (exchange, market)
    lines = t.app("Help").locator(".os-help-lijst button")
    lines.first.wait_for()
    names = lines.all_inner_texts()
    assert ("Exchange" in names, "Market" in names) == (exchange, market), names


def test_the_question_mark_in_the_title_opens_the_article_of_that_app(trade):  # noqa: F811
    t, _ = trade()
    for app in APPS:
        w = t.app(app)
        ready(w)
        w.get_by_role("button", name=f"Help for {app}").click()
        t.rust()
        expect(titel_van(t.win("help"))).to_have_text(app)


@pytest.mark.parametrize("on", [True, False])
def test_start_finds_an_app_by_what_it_is_for(trade, on):  # noqa: F811
    """`shares` is in the line about the exchange, `escrow` only in the help about the market."""
    t, _ = trade(exchange=on, market=on)
    t.pg.locator(".os-bar").get_by_role("button", name="Start").click()
    field, found = t.pg.get_by_role("combobox", name="Search apps and files"), t.pg.locator(".os-start").get_by_role("option")
    for word, name in (("shares in invented", "Exchange"), ("escrow", "Market")):
        field.fill(word)
        if on:
            found.filter(has_text=name).first.wait_for()
        else:
            t.pg.wait_for_timeout(300)
            assert found.filter(has_text=name).count() == 0


# --------------------------------------------------------------------------- #
# The back button of a phone
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("app", APPS)
def test_the_back_button_of_a_phone_takes_one_step(trade, app):  # noqa: F811
    """First the question goes, then the page, then the app. Nothing is bought, and the app stays open."""
    t, world = trade(390, 844)
    w = t.app(app)
    ready(w)
    question(w, app)
    terug(t.pg)
    expect(w.locator(".os-tr-ask")).to_have_count(0)
    expect(w.locator(".os-tr-page")).to_be_visible()
    terug(t.pg)
    expect(w.locator(".os-tr-nav")).to_be_visible()
    expect(w.locator(".os-tr-page")).to_be_hidden()
    terug(t.pg)
    expect(t.pg.locator(".os-icons")).to_be_visible()
    expect(t.pg.locator('.os-tabs [data-tab="apps"]')).to_have_attribute("data-aantal", "1")
    assert world.executed == [] and t.pg.url.endswith("/vm.html")


def test_back_while_an_order_is_on_its_way_never_traps_anybody(trade):  # noqa: F811
    """The question cannot be closed then, so the app goes to the background, and a message says how it ended."""
    t, world = trade(390, 844)
    w = t.app("Exchange")
    ready(w)
    question(w, "Exchange")
    net = Held(t)
    press(w)
    terug(t.pg)
    expect(t.pg.locator(".os-icons")).to_be_visible()
    net.arrive()
    expect(t.pg.locator(".os-toast")).to_contain_text("Bought 10 GOLDWR.")
    expect(t.app("Exchange").locator(".os-tr-ask")).to_contain_text("Bought 10 GOLDWR")
    assert len(world.executed) == 1


# --------------------------------------------------------------------------- #
# The lock
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("closed", [False, True])
def test_nothing_about_an_order_can_be_read_on_the_lock_screen(trade, closed):  # noqa: F811
    """It ends behind the lock. Whoever unlocks finds the receipt in the window, or a message when that window is closed."""
    t, world = trade()
    w = t.app("Exchange")
    ready(w)
    question(w, "Exchange")
    net = Held(t)
    press(w)
    if closed:
        w.locator(".os-sluit").click()
    lock(t.pg)
    net.arrive()
    t.pg.wait_for_timeout(400)
    text = t.pg.locator("#os").inner_text() + t.pg.locator(".os-toasts").text_content()
    assert len(world.executed) == 1 and not re.search(r"GOLDWR|Bought|shards", text), text
    t.pg.locator(".os-lock").get_by_role("button", name="Unlock").click()
    t.pg.wait_for_selector("#os[data-stand=desk]")
    expect(t.pg.locator(".os-toast") if closed else w.locator(".os-tr-ask")).to_contain_text("Bought 10 GOLDWR")


# --------------------------------------------------------------------------- #
# Messages
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("lost", [False, True])
def test_an_answer_never_takes_the_keyboard_from_another_window(trade, lost):  # noqa: F811
    """The question gives its title the focus. Behind another window that brought it to the front, in the middle of a word."""
    t, _ = trade()
    w = t.app("Exchange")
    ready(w)
    question(w, "Exchange")
    net = Held(t)
    press(w)
    files = t.app("Files")
    field = files.get_by_role("searchbox")
    field.click()
    field.press_sequentially("wel")
    if lost:
        net.lose()  # and once more by itself, three seconds later
        net.lose()
    else:
        net.arrive()
    toast = t.pg.locator(".os-toast")
    expect(toast).to_contain_text("No answer yet: Buy 10 GOLDWR" if lost else "Bought 10 GOLDWR.")
    field.press_sequentially("come")
    expect(files).to_have_class(re.compile("is-actief"))
    expect(field).to_have_value("welcome")
    # Whoever goes back finds it there.
    if lost:
        toast.get_by_role("button", name="Open Exchange").click()
    expect(t.app("Exchange").locator(".os-tr-ask h3")).to_be_focused()
    expect(w.locator(".os-tr-ask")).to_contain_text("No answer yet" if lost else "Bought 10 GOLDWR")


def cancel(w):
    """Up to pressing Cancel on an own offer. Gives its number."""
    go(w, "mine")
    b = w.locator('[data-k^="cancel:"]').first
    no = b.get_attribute("data-k").split(":")[1]
    b.click()
    press(w)
    return no


def new_price(w):
    go(w, "mine")
    b = w.locator('[data-k^="price:"]').first
    no = b.get_attribute("data-k").split(":")[1]
    b.click()
    w.locator(".os-tr-ask[data-listens]").wait_for()
    w.get_by_label("New price each").fill("1,234,567")
    press(w)
    w.locator(".os-tr-ask", has_text="1,234,567 each").wait_for()
    press(w)
    return no


@pytest.mark.parametrize("what, said", [(cancel, "Cancel"), (new_price, "Change the price of")])
@pytest.mark.parametrize("away", ["closed", "behind"])
def test_a_change_without_an_answer_is_said_when_its_window_is_gone(trade, what, said, away):  # noqa: F811
    """K1 of the review: buying, selling and posting said so, cancelling and another price did not."""
    t, _ = trade()
    w = t.app("Market")
    ready(w)
    net = Held(t)
    no = what(w)
    if away == "closed":
        w.locator(".os-sluit").click()
    else:
        t.app("Files")
    net.lose()
    toast = t.pg.locator(".os-toast")
    expect(toast).to_contain_text(re.compile(rf"No answer yet: {said} (offer |bid )?M{no}\. It may have gone through\."))
    # The button goes to the place where it can be seen.
    toast.get_by_role("button", name="Your offers").click()
    w = t.app("Market")
    expect(w.locator(".os-tr-title")).to_have_text("Your offers")
    ready(w)
    if away == "behind":
        expect(w.locator(".os-tr-ask")).to_contain_text("No answer yet")


def test_a_refused_change_is_said_when_its_window_is_gone(trade):  # noqa: F811
    t, _ = trade()
    w = t.app("Market")
    ready(w)
    net = Held(t)
    no = cancel(w)
    w.locator(".os-sluit").click()
    net.refuse("closed", "This offer is not open any more.")
    expect(t.pg.locator(".os-toast")).to_contain_text(re.compile(rf"Nothing was changed: Cancel (offer|bid) M{no}\. This offer is not open any more\."))


def test_signing_out_does_not_say_that_an_order_on_its_way_is_gone(trade):  # noqa: F811
    """`Some of your work is not saved. Sign out now and it is gone.` is about a text. An order goes on, whoever signs out."""
    t, world = trade()
    w = t.app("Exchange")
    ready(w)
    question(w, "Exchange")
    net = Held(t)
    press(w)
    arrive = net.carry_out()
    t.pg.locator(".os-bar").get_by_role("button", name="Start").click()
    t.pg.locator(".os-start").get_by_role("button", name="Sign out").click()
    toast = t.pg.locator(".os-toast")
    expect(toast).to_contain_text(re.compile(r"No answer yet: Buy 10 GOLDWR for [\d,]+\. Signing out does not stop it\."))
    toast.get_by_role("button", name="Sign out anyway").click()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    arrive()
    t.pg.wait_for_timeout(500)
    text = t.pg.locator("#os").inner_text() + t.pg.locator(".os-toasts").text_content()
    assert len(world.executed) == 1 and not re.search(r"GOLDWR|Bought|No answer", text), text


def test_after_signing_out_nothing_is_said_about_the_player_who_left(trade):  # noqa: F811
    t, _ = trade()
    w = t.app("Market")
    ready(w)
    net = Held(t)
    cancel(w)
    t.pg.locator(".os-bar").get_by_role("button", name="Start").click()
    t.pg.locator(".os-start").get_by_role("button", name="Sign out").click()
    t.pg.wait_for_selector("#os[data-stand=lock]")
    net.arrive()
    t.pg.wait_for_timeout(500)
    text = t.pg.locator("#os").inner_text() + t.pg.locator(".os-toasts").text_content()
    assert not re.search(r"cancelled|came back|No answer|M\d", text), text


def test_a_message_carries_the_name_of_its_app_and_can_be_switched_off(trade):  # noqa: F811
    t, _ = trade()
    w = t.app("Market")
    ready(w)
    cancel(w)
    expect(t.pg.locator(".os-toast")).to_contain_text("is cancelled")
    t.pg.locator(".os-klokknop").click()
    panel = t.pg.locator(".os-p-rechts")
    expect(panel.locator(".os-meld-tekst").first).to_contain_text("Market")
    panel.locator("summary", has_text="Sources").click()
    expect(panel.get_by_role("switch", name="Banners from Market")).to_be_visible()


# --------------------------------------------------------------------------- #
# Names that are far too long (K9 of the review), and other sizes
# --------------------------------------------------------------------------- #
WIDE = """() => [...document.querySelectorAll('.os-tr-page, .os-tr-nav, .os-tr-card, .os-tr-ask, .os-tr-in')]
    .filter(e => e.scrollWidth > e.clientWidth + 1 && e.checkVisibility()).map(e => [e.className, e.scrollWidth, e.clientWidth])"""
LONG = ("International Company For Exceptionally Long Company Names And More ", "W" * 56)


def _longer(answer, names):
    if isinstance(answer, dict):
        return {k: next(names) + v if k in ("name", "org_name", "headline", "sector") and isinstance(v, str) else _longer(v, names) for k, v in answer.items()}
    return [_longer(v, names) for v in answer] if isinstance(answer, list) else answer


@pytest.mark.parametrize("size", [(390, 844), (768, 1024), (1440, 900)])
@pytest.mark.parametrize("app", EVERY)
def test_names_that_are_far_too_long_stay_inside_their_card(trade, app, size):  # noqa: F811
    t, _ = trade(*size)

    def stretch(route):
        answer = route.fetch()
        names = iter(lambda n=iter(range(10 ** 6)): LONG[next(n) % 2], None)
        route.fulfill(status=answer.status, content_type="application/json", body=json.dumps(_longer(answer.json(), names)))
    t.pg.route("**/api/v1/me/**", stretch)
    w = t.app(app)
    ready(w)
    wrong = {}
    for name, arg in EVERY[app]:
        go(w, name, arg)
        if wide := t.pg.evaluate(WIDE):
            wrong[f"{name} {arg or ''}"] = wide
    geen_overloop(t.pg)
    assert wrong == {}


@pytest.mark.parametrize("width, height, touch", [(390, 844, 44), (768, 1024, 44), (1440, 900, 24)])
def test_large_text_and_a_scale_of_125_fit_too(trade, width, height, touch):  # noqa: F811
    t, _ = trade(width, height)
    t.settings("personalisation").get_by_role("radio", name="Large", exact=True).check()
    t.settings("display").get_by_role("combobox", name="Scale").select_option("125")
    wrong = {}
    for app in EVERY:
        w = t.app(app)
        ready(w)
        for name, arg in EVERY[app]:
            go(w, name, arg)
            found = {"wide": t.pg.evaluate(WIDE), "small": doelen_te_klein(t.pg, touch)}
            if any(found.values()):
                wrong[f"{app} {name} {arg or ''}"] = found
    geen_overloop(t.pg)
    assert wrong == {}


@pytest.mark.parametrize("width, height", [(390, 844), (720, 900), (960, 900)])
def test_rows_that_do_not_fit_become_receipts_and_keep_their_buttons(trade, width, height):  # noqa: F811
    """Half a screen is 720 or 960 wide: there the column with what somebody paid stuck out of its card. And whoever sorts has to see on what."""
    t, _ = trade(width, height)
    for app, pages in (("Exchange", ["orders", "all"]), ("Market", ["mine", "history"])):
        w = t.app(app)
        ready(w)
        for page in pages:
            go(w, page)
            table = w.locator(".os-tr-page .os-tr-table")
            expect(table).to_have_class(re.compile("is-narrow"))
            assert t.pg.evaluate(WIDE) == [], page
            # Nothing that takes the focus is out of sight.
            hidden = table.evaluate("""(e) => [...e.querySelectorAll('button')].filter((b) => { b.scrollIntoView({ block: 'center' });
                const r = b.getBoundingClientRect(), on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !on || !b.contains(on); }).map((b) => b.textContent)""")
            assert hidden == [], page
            nameless = table.evaluate("""(e) => [...e.querySelectorAll('tbody td:not(.is-act)')].filter((c) => c.innerText.trim()
                && getComputedStyle(c, '::before').content.replace(/"/g, '').trim().length < 3).map((c) => c.innerText)""")
            assert nameless == [], page
    e = t.app("Exchange")
    prices = lambda: [int(re.sub(r"\D", "", s)) for s in e.locator(".os-tr-table tbody tr td:nth-child(2) > .os-tr-cell").all_inner_texts()]  # noqa: E731
    e.get_by_role("columnheader", name="Price").get_by_role("button").click()
    down = prices()
    e.get_by_role("columnheader", name="Price").get_by_role("button").click()
    assert len(down) == 8 and down == sorted(down, reverse=True) and prices() == down[::-1]


def test_a_table_measures_itself_again_with_larger_amounts_and_letters(trade):  # noqa: F811
    """It fits at 1440 with ordinary amounts. How wide it is does not hang on the window alone."""
    t, _ = trade()
    w = t.app("Exchange")
    ready(w)
    w.get_by_role("button", name="Maximise").click()
    go(w, "orders")
    table = w.locator(".os-tr-page .os-tr-table")
    expect(table).not_to_have_class(re.compile("is-narrow"))

    def larger(route):
        answer = route.fetch()
        body = answer.json()
        for o in body["data"]["orders"]:
            for key in ("each", "gross", "fee", "total"):
                o[key] *= 10 ** 10
        route.fulfill(status=answer.status, content_type="application/json", body=json.dumps(body))
    t.pg.route("**/exchange/orders*", larger)
    go(w, "all")
    go(w, "orders")
    expect(table).to_have_class(re.compile("is-narrow"))
    assert t.pg.evaluate(WIDE) == []
    # Larger letters in Settings, and the window itself stays as wide as it is.
    t.pg.unroute("**/exchange/orders*")
    go(w, "all")
    go(w, "orders")
    expect(table).not_to_have_class(re.compile("is-narrow"))
    t.pg.evaluate("() => document.querySelector('.os').style.setProperty('--tx', '1.6')")
    expect(table).to_have_class(re.compile("is-narrow"))


@pytest.mark.parametrize("app, page", [("Exchange", "orders"), ("Market", "history")])
def test_a_list_of_a_month_says_that_it_shows_at_most_a_hundred(trade, app, page):  # noqa: F811
    """K5 of the review. The bot gives a hundred at most, and Discord says so next to its list."""
    t, _ = trade()
    w = t.app(app)
    ready(w)
    go(w, page)
    expect(w.locator(".os-tr-head")).to_contain_text(re.compile(r"last 30 days, at most 100 shown$"))
