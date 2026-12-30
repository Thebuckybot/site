"""The Bucky 8 Fund in the Exchange of vm.html (ADR 0023): its own place above the companies, what is in it, a year, market news
without a company and the warning before a purchase. Without a fund the pages are as they were.

The bot behind it is made up (tests/vm_trade_sim.py with fund=True).

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-beurs python -m pytest tests/test_vm_trade_fund.py
"""
from __future__ import annotations

import pytest

import contrast_meting as cm
import vm_trade_sim as sim
from test_vm_schil import EISEN
from test_vm_trade_screens import SIZES, go, ready
from vm_hulp import browser, doelen_te_klein, geen_overloop, tab  # noqa: F401


@pytest.fixture
def fund(tab):  # noqa: F811
    def make(width=1440, height=900, *, on=True, **more):
        t = tab(width, height, touch=width < 1000, **more)
        t.pg.add_init_script("window.__errors = []; window.addEventListener('error', (e) => window.__errors.push(e.message))")
        world = sim.put_in(t.stand, fund=on)
        t.binnen()
        return t, world
    return make


def meets(t, touch, where):
    t.pg.wait_for_timeout(60)
    found = t.pg.evaluate(EISEN)
    bad = {k: v for k, v in found.items() if v and k not in ("mains", "status")}
    bad |= {k: v for k, v in (("too small", doelen_te_klein(t.pg, touch)), ("contrast", cm.meet(t.pg, wortel="#os"))) if v}
    wide = t.pg.evaluate("() => [...document.querySelectorAll('.os-tr-page, .os-tr-nav, .os-tr-card, .os-tr-ask')]"
                         ".filter(e => e.scrollWidth > e.clientWidth + 1 && e.checkVisibility()).map(e => e.className)")
    if wide:
        bad["wider than itself"] = wide
    assert bad == {}, where


@pytest.mark.parametrize("theme", ["dark", "light"])
@pytest.mark.parametrize("width, height, touch", SIZES)
def test_the_fund_pages_meet_the_requirements(fund, width, height, touch, theme):
    t, _ = fund(width, height, thema=theme)
    w = t.app("Exchange")
    ready(w)
    nav = w.locator(".os-tr-nav")
    assert [h.inner_text() for h in nav.locator("h3").all()] == ["Fund", "Companies"]
    assert nav.locator('[data-page="company"]').first.get_attribute("data-arg") == "BKY8"
    meets(t, touch, "list")
    go(w, "all", None)
    page = w.locator(".os-tr-page")
    assert "of 8 are higher" in page.inner_text(), "the fund does not count"
    assert page.locator(".os-tr-table tbody tr").count() == 8
    meets(t, touch, "all")
    go(w, "company", "BKY8")
    assert page.get_by_role("table", name="What is in the fund").locator("tbody tr").count() == 8
    meets(t, touch, "fund")
    w.get_by_role("button", name="1 year", exact=True).click()
    page.get_by_text("the price 1 year ago").wait_for()
    meets(t, touch, "a year")
    for shape in ("Candles", "Table"):
        w.get_by_role("button", name=shape, exact=True).click()
        meets(t, touch, shape)
    w.locator('[data-k="buy"]').click()
    w.locator(".os-tr-ask[data-listens]").wait_for()
    assert "Prices can go down. This is play money." in w.locator(".os-tr-ask").inner_text()
    meets(t, touch, "question")
    geen_overloop(t.pg)
    assert t.pg.evaluate("() => window.__errors") == []


#: The blocks of a company page by what they are, not by their number in the document: the grid of a wide page places them.
PLACES = """() => {
  const page = document.querySelector('.os-tr-company');
  const box = (e) => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
  const what = (e) => e.matches('.os-tr-main') ? 'main' : e.matches('.os-tr-maker') ? 'maker' : (e.querySelector('h3, h4')?.textContent ?? 'note').split(' ')[0];
  return Object.fromEntries([['page', box(page)], ...[...page.children].filter((e) => e.checkVisibility()).map((e) => [what(e), box(e)])]);
}"""


def near(a, b):
    return abs(a - b) <= 1


@pytest.mark.parametrize("on, ticker", [(False, "GOLDWR"), (True, "GOLDWR"), (True, "BKY8")])
@pytest.mark.parametrize("width, height, touch", SIZES)
def test_the_news_stands_under_the_chart_and_the_trading(fund, width, height, touch, on, ticker):
    """A wide page has the buying and selling beside the chart. The news is under both, across the whole page, one gap below what is above it:
    a block the page does not show may not push the news to the top or leave a gap of its own."""
    t, _ = fund(width, height, on=on)
    w = t.app("Exchange")
    ready(w)
    go(w, "company", ticker)
    places = t.pg.evaluate(PLACES)
    page, main, trade, news = places["page"], places["main"], places["Trade"], places["News"]
    if width == 1440:                               # otherwise this measures the narrow page
        assert trade["left"] >= main["right"] and near(trade["top"], main["top"]), places
    else:
        assert trade["top"] >= main["bottom"], places
    above = [box for name, box in places.items() if name not in ("page", "News") and box["top"] < news["top"]]
    assert news["top"] >= main["bottom"] and near(news["top"] - max(box["bottom"] for box in above), 16), places
    assert near(news["left"], main["left"]) and near(news["right"], page["right"]), places
    assert ("What" in places) == (ticker == "BKY8"), places
    if "What" in places:
        inside = places["What"]
        assert inside["top"] >= main["bottom"] and near(news["top"] - inside["bottom"], 16), places
        assert near(inside["left"], main["left"]) and near(inside["right"], page["right"]), places


def test_news_without_a_percentage_gets_no_explanation_of_one(fund):
    """The fund has only market news, and market news names no step of a price."""
    t, _ = fund()
    w = t.app("Exchange")
    ready(w)
    page = w.locator(".os-tr-page")
    go(w, "company", "BKY8")
    assert page.locator(".os-tr-news li").count() > 0 and page.locator(".os-tr-news .os-tr-ch").count() == 0
    assert page.get_by_text("The percentage is the step").count() == 0
    assert page.get_by_text("reading it first does not help").count() == 1
    go(w, "company", "GOLDWR")
    assert page.locator(".os-tr-news .os-tr-ch").count() > 0
    assert page.get_by_text("The percentage is the step").count() == 1


def test_market_news_names_no_company(fund):
    t, _ = fund()
    w = t.app("Exchange")
    ready(w)
    go(w, "news", None)
    lines = w.locator(".os-tr-page .os-tr-news li").filter(has_text="whole exchange")
    assert lines.count() > 0 and lines.first.locator("button, a").count() == 0


def test_without_a_fund_nothing_of_it_shows(fund):
    t, _ = fund(on=False)
    w = t.app("Exchange")
    ready(w)
    assert [h.inner_text() for h in w.locator(".os-tr-nav h3").all()] == ["Companies"]
    go(w, "company", "GOLDWR")
    assert w.get_by_role("button", name="1 year", exact=True).count() == 0
    assert w.locator(".os-tr-page").get_by_text("What is in it").count() == 0
