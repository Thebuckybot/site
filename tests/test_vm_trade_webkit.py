"""Exchange and Market in WebKit, the engine of Safari and of every browser on an iPhone (23-12-2026).

One round on a computer and one on a phone, with an answer that gets lost on the way. The other tests run in Chromium; this one only
guards that nothing here needs something WebKit does not have. It does not replace a real iPhone: keyboard and touch are imitated.

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-beurs python -m pytest tests/test_vm_trade_webkit.py -rs
"""
from __future__ import annotations

import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_vm_trade_screens import go, pick, ready, trade  # noqa: E402,F401
from test_vm_webkit import browser  # noqa: E402,F401
from vm_hulp import geen_overloop, tab  # noqa: E402,F401


def listens(w):
    w.locator(".os-tr-ask[data-listens]").wait_for()


def main(w):
    return w.locator(".os-tr-ask-buttons > :first-child")


@pytest.mark.parametrize("width, height", [(1440, 900), (390, 844)])
def test_trading_works_in_webkit(trade, width, height):  # noqa: F811
    phone = width < 600
    t, world = trade(width, height, **({"is_mobile": True} if phone else {}))
    t.verwacht += ('Viewport argument key "interactive-widget"',)        # a wish in the viewport that WebKit does not know

    w = t.app("Exchange")
    ready(w)
    go(w, "company", "GOLDWR")
    w.locator(".os-tr-chart path").first.wait_for(state="attached")             # drawn as soon as the chart knows its size, a frame later
    for look in ("Candles", "Table", "Line"):
        pick(w, look)
    w.locator('[data-k="buy"]').click()
    listens(w)
    # The answer gets lost, the bot did it. Checking gives the receipt of that one order.
    world.lost = True
    main(w).dblclick()
    w.get_by_text("Bucky still cannot say how this ended.").wait_for()
    world.lost = False
    listens(w)
    main(w).click()
    w.get_by_role("heading", name="Bought 10 GOLDWR").wait_for()
    assert w.get_by_text("Bucky already had this order, so it counted once.").is_visible()
    listens(w)
    main(w).click()
    assert [e[1:5] for e in world.executed] == [("order", "buy", "GOLDWR", 10)]
    for page in ("all", "shares", "orders", "news", "guide"):
        go(w, page)
    geen_overloop(t.pg)

    m = t.app("Market")
    ready(m)
    go(m, "item", "116")
    m.locator('[data-k^="offer:"]', has_text="Buy").first.click()
    listens(m)
    main(m).click()
    m.get_by_role("heading", name="Bought 1x Lucky Chip").wait_for()
    listens(m)
    main(m).click()
    m.locator('[data-k="item:sell"]').click()
    m.get_by_label("How many").fill("2")
    m.get_by_label("Price each, in shards").fill("1,600,000")
    m.locator('[data-k="review"]').click()
    listens(m)
    main(m).click()
    m.get_by_role("heading", name="is open").wait_for()
    assert [e[1] for e in world.executed] == ["order", "take", "post"]
    geen_overloop(t.pg)
