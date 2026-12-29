"""Exchange and Market with scrollbars that take room, the way Chrome and Edge show them on Windows (23-12-2026).

The browser of the other tests hides every scrollbar, so there a page is always a little wider than most players see it. These are
the same requirements for every page, on a computer, in a browser that shows them.

RUN:  bash /c/work/bucky-logboek/inbox/zwaar.sh vm-beurs python -m pytest tests/test_vm_trade_scrollbars.py
"""
from __future__ import annotations

import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_vm_trade_screens import EVERY, go, ready, trade  # noqa: E402,F401
from test_vm_trade_screens import test_every_page_meets_the_requirements as every_page  # noqa: E402
from vm_hulp import playwright_api, tab  # noqa: E402,F401


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch(args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"], ignore_default_args=["--hide-scrollbars"])
        yield b
        b.close()


@pytest.mark.parametrize("app", EVERY)
def test_every_page_fits_next_to_a_scrollbar(trade, app):  # noqa: F811
    every_page(trade, app, 1440, 900, 24, "dark")


def test_a_page_stays_where_it_is_when_it_gets_a_scrollbar(trade):  # noqa: F811
    """A short page and a long one are equally wide, so nothing moves sideways when the figures arrive."""
    t, _ = trade()
    w = t.app("Exchange")
    ready(w)
    page = w.locator(".os-tr-page")
    seen = {}
    for name, arg in EVERY["Exchange"]:
        go(w, name, arg)
        seen[name, arg] = page.evaluate("(e) => [e.scrollHeight > e.clientHeight, e.clientWidth, e.offsetWidth - e.clientWidth]")
    assert {long for long, _, _ in seen.values()} == {True, False}, f"this says nothing without a long and a short page: {seen}"
    assert all(bar > 4 for _, _, bar in seen.values()), f"there is no scrollbar here: {seen}"
    assert len({width for _, width, _ in seen.values()}) == 1, seen
