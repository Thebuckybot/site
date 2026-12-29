"""One press is one trade, whatever the network does (Exchange and Market in vm.html, 23-12-2026).

Plays vm/tests/trade_once.mjs: the real once.js and ask.js of the VM against a bot that keeps the promises of ADR 0020 and a network that
loses requests, loses answers and sends nonsense. No browser, no server, no database, so this is not a heavy job.

RUN:  python -m pytest tests/test_vm_trade_once.py
"""
from __future__ import annotations

import pathlib
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor

SITE = pathlib.Path(__file__).resolve().parent.parent
ROUNDS = 1500


def play(*args):
    node = shutil.which("node")
    assert node, "node is missing: then nothing proves that a double press is one trade"
    return subprocess.run([node, str(SITE / "vm" / "tests" / "trade_once.mjs"), *map(str, args)], capture_output=True, text=True, encoding="utf-8", timeout=120)


def counts(text):
    return {what: int(n) for n, what in re.findall(r"(\d+) (done|refused|let-go|blocked|orders)", text)}


def test_a_press_is_never_two_trades_on_a_bad_network():
    with ThreadPoolExecutor(2) as pool:
        for r in pool.map(lambda part: play(ROUNDS, part * ROUNDS), range(2)):
            assert r.returncode == 0, r.stderr[-2000:]
            seen = counts(r.stdout)
            # A round in which nothing goes wrong proves nothing: every way it can end has to have happened often.
            assert seen["done"] > ROUNDS and seen["refused"] > ROUNDS and seen["let-go"] > 50 and seen["blocked"] > ROUNDS / 2, r.stdout


def test_the_test_sees_a_flow_that_orders_again_after_a_silence():
    """The same rounds with a flow that makes a new request instead of repeating the old one. That has to be caught."""
    r = play(300, 0, "broken")
    assert r.returncode != 0 and "seed" in r.stderr, r.stdout + r.stderr[-500:]


def sources():
    """Every module of the two apps and of what they share: name -> text."""
    apps = SITE / "vm" / "shell" / "apps"
    return {f"{name}/{file.name}": file.read_text(encoding="utf-8") for name in ("trade", "exchange", "market") for file in (apps / name).glob("*.js")}


def test_the_browser_keeps_no_order_anywhere():
    """An order that waits for its answer lives in the memory of the page only (ADR 0020): no storage, no address."""
    for name, text in sources().items():
        text = text.replace("window.location.reload()", "")
        assert not re.search(r"localStorage|sessionStorage|indexedDB|document\.cookie|(push|replace)State|location\b", text), name


def test_only_the_shared_flow_sends_an_order():
    """Every POST is a question about a price, except the one that once.js sends. A second way out would be a second chance to trade twice."""
    found = [(name, *hit) for name, text in sources().items() for hit in re.findall(r"""ask\.send\("POST", ([^,]+), ([^)]+)\)""", text)]
    orders = [(name, body) for name, path, body in found if path == "action.path"]
    assert orders == [("exchange/exchange.js", "action.body"), ("market/market.js", "action.body")]
    asks = [path for _, path, _ in found if path != "action.path"]
    # `sumOf` in market/deal.js gets its address from whoever calls it: then those are the addresses that count.
    asks += re.findall(r"await sumOf\(([^,]+),", sources()["market/deal.js"])
    assert len(asks) >= 6 and all(path == "path" or path.rstrip("`\"").endswith("/quote") for path in asks), asks
    # The other side of it: a confirmation exists in three places, one per kind.
    made = re.findall(r'makeAction\("(\w+)"', "".join(sources().values()))
    assert sorted(made) == ["order", "post", "take"]
