"""When the homepage of v3 starts its scripts and when its waves move (step 2a).

  * from 861 px the visible wave moves; a wave off screen and a hidden tab stand still;
  * below 861 px the waves are the still drawing from the HTML; widening starts them;
  * the parts of js/v3.js start after the first paint, so one long module task is gone;
  * every font used above the fold is preloaded (a late font means a second layout).

RUN:  python -m pytest tests/test_v3_start.py
"""
from __future__ import annotations

import pytest

from test_v3_rustig import SITE, browser, server  # noqa: F401  (fixtures)

#: The test drives the frames itself, so a busy computer cannot stop the waves (js/v3.js stops them on slow frames).
CLOCK = """(() => {
    const queue = []; let now = 0;
    window.requestAnimationFrame = (f) => queue.push(f);
    window.requestIdleCallback = (f) => setTimeout(f, 0);
    window.__run = (n) => { for (let i = 0; i < n; i++) { now += 17; for (const f of queue.splice(0)) f(now); } };
    window.__shape = (sel) => document.querySelector(sel).getAttribute('d');
    window.__moves = (sel) => { const before = window.__shape(sel); window.__run(30); return window.__shape(sel) !== before; };
})()"""

HERO, STATS = ".wave-hero .w-front", "svg.wave[data-wave='foot'] .w-front"


def _open(browser, server, width, height=900, script=CLOCK):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
    pg.add_init_script(script)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_timeout(900)
    pg.evaluate("window.__run && window.__run(3)")
    pg.wait_for_timeout(200)        # the observers report which wave is on screen
    return ctx, pg


def _moves(pg, selector):
    return pg.evaluate("(s) => window.__moves(s)", selector)


def test_only_a_wave_on_screen_moves(browser, server):
    ctx, pg = _open(browser, server, 1440)
    try:
        assert _moves(pg, HERO), "the hero wave never moved: the rest of this test would prove nothing"
        assert not _moves(pg, STATS), "the footer wave is off screen"
        pg.evaluate("window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })")
        pg.wait_for_timeout(300)
        pg.evaluate("window.__run(3)")
        assert _moves(pg, STATS)
        assert not _moves(pg, HERO), "the hero wave is off screen"
    finally:
        ctx.close()


def test_a_hidden_tab_stands_still_and_resumes(browser, server):
    ctx, pg = _open(browser, server, 1440)
    try:
        assert _moves(pg, HERO)
        pg.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })")
        assert not _moves(pg, HERO)
        pg.evaluate("delete document.hidden")
        assert _moves(pg, HERO)
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [390, 860])
def test_below_861_the_waves_stand_still(browser, server, width):
    ctx, pg = _open(browser, server, width)
    try:
        assert not _moves(pg, HERO)
    finally:
        ctx.close()


def test_widening_starts_the_waves_and_narrowing_stops_them(browser, server):
    ctx, pg = _open(browser, server, 800)
    try:
        assert not _moves(pg, HERO)
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(400)
        pg.evaluate("window.__run(3)")
        pg.wait_for_timeout(200)
        assert _moves(pg, HERO)
        pg.set_viewport_size({"width": 800, "height": 900})
        pg.wait_for_timeout(200)
        assert not _moves(pg, HERO)
    finally:
        ctx.close()


def test_the_page_starts_its_parts_after_the_first_frame(browser, server):
    """No frame and no timer yet means nothing has been started from the module itself."""
    held = """(() => { window.__frames = []; window.requestAnimationFrame = (f) => window.__frames.push(f);
        const real = window.setTimeout; window.__held = [];
        window.setTimeout = (f, ms, ...a) => (ms === 500 ? window.__held.push(f) : real(f, ms, ...a)); })()"""
    ctx, pg = _open_held(browser, server, held)
    try:
        started = "document.querySelector('[data-reveal].reveal-pre') !== null"
        assert not pg.evaluate(started), "the parts ran inside the module task"
        pg.evaluate("window.__held.forEach((f) => f())")      # the safety net for a page without frames
        # polled from here: wait_for_function polls on the held frames, or with eval, and the page's CSP blocks that
        for _ in range(40):
            if pg.evaluate(started):
                break
            pg.wait_for_timeout(50)
        assert pg.evaluate(started), "the safety net did not start the parts"
    finally:
        ctx.close()


def _open_held(browser, server, script, width=1440, height=900):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
    pg.add_init_script(script)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_timeout(900)
    return ctx, pg


#: Records where a block stood (without its own shift) at the moment it was hidden.
HIDDEN_AT = """(() => { window.__hidden = [];
    new MutationObserver((list) => { for (const m of list) {
        const el = m.target;
        if (!el.classList.contains('reveal-pre') || (m.oldValue || '').includes('reveal-pre')) continue;
        const t = getComputedStyle(el).transform;
        const shift = t === 'none' ? 0 : new DOMMatrix(t).m42;
        window.__hidden.push([el.className, (el.getBoundingClientRect().top - shift) / window.innerHeight]);
    } }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
})()"""


def test_a_block_that_is_already_drawn_is_never_hidden(browser, server):
    """The parts start after the first paint, so a block in the lowest tenth of the screen was on screen already."""
    ctx, pg = _open_held(browser, server, HIDDEN_AT, width=1280, height=720)
    try:
        tops = pg.evaluate("[...document.querySelectorAll('[data-reveal]')].map((e) => e.getBoundingClientRect().top / innerHeight)")
        assert any(0.9 <= t < 1 for t in tops), ("no block in the lowest tenth: this test proves nothing", tops)
        hidden = pg.evaluate("window.__hidden")
        assert hidden, "nothing was hidden: the reveal itself is gone"
        assert [h for h in hidden if h[1] < 1] == []
    finally:
        ctx.close()


def test_a_block_below_the_fold_comes_in_when_it_is_scrolled_to(browser, server):
    ctx, pg = _open_held(browser, server, "0")
    try:
        assert pg.evaluate("document.querySelectorAll('.reveal-pre:not(.is-in)').length") > 0
        for _ in range(30):
            pg.mouse.wheel(0, 400)
            pg.wait_for_timeout(60)
        pg.wait_for_function("document.querySelectorAll('.reveal-pre:not(.is-in)').length === 0")
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [390, 1440])
def test_every_font_used_above_the_fold_is_preloaded(browser, server, width):
    ctx = browser.new_context(viewport={"width": width, "height": 844 if width < 900 else 900})
    pg = ctx.new_page()
    fonts = []
    pg.on("request", lambda r: fonts.append(r.url.rsplit("/", 1)[-1]) if r.url.endswith(".woff2") else None)
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
    try:
        pg.goto(server + "/v3/index.html?site=v3")
        pg.wait_for_timeout(900)
        pg.evaluate("document.fonts.ready")
        preloaded = pg.evaluate("[...document.querySelectorAll('link[rel=preload][as=font]')].map((l) => l.href.split('/').pop())")
        assert set(fonts) == set(preloaded), (sorted(set(fonts)), sorted(preloaded))
    finally:
        ctx.close()
