"""The real chain of tests/vm_trade_chain.py as pytest fixtures (23-12-2026).

A test file asks for it with `pytest_plugins = ["vm_trade_fixtures"]` and `pytestmark = pytest.mark.usefixtures("quiet")`. Importing the
fixtures by name instead would start a second MySQL next to the first one.
"""
from __future__ import annotations

import pytest

import vm_trade_chain as vtc


@pytest.fixture(scope="session")
def chain():
    """One for the whole run: MySQL and the schema take a while to make. Every test has players of its own."""
    reason = vtc.why_not()
    if reason:
        pytest.skip(reason)
    c = vtc.Chain()
    try:
        c.do("history")
        c.do("sold", item="lucky_chip", each=1_500_000, times=6)
        yield c
    finally:
        c.stop()
    errors = [line for line in c.log if "[ERROR]" in line or line.startswith("Traceback")]
    assert errors == [], "the backend or the bot wrote errors in the log"


@pytest.fixture
def quiet(chain):
    """Every test starts with an open exchange, an open market and empty counters."""
    chain.do("fresh")
    for which, name, value in (("stocks", "trading", True), ("stocks", "buying", True), ("stocks", "enabled", True), ("market", "buying", True), ("market", "enabled", True)):
        chain.do("setting", which=which, name=name, value=value)
    chain.do("flags")
    yield
    for name in ("max_cost_per_player", "max_cost_per_company_per_player", "max_cost_per_company", "max_cost_total", "small_reserve", "small_max_cost", "max_bought_per_day", "max_buys_per_day", "min_buy", "min_profile_age_days"):
        chain.do("setting", which="stocks", name=name, value=None)
    for name in ("max_open_offers", "min_profile_age_days", "min_seller_level", "max_bid_bank_percent"):
        chain.do("setting", which="market", name=name, value=None)
    chain.do("sql", text="UPDATE stock_company SET status = 'listed', halted_until = NULL")
    chain.do("sql", text="UPDATE stock_maker SET buys_closed = NULL")
