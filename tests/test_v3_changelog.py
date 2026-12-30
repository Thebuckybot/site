"""v3/changelog.html: the v2 changelog (same script, same words) in the v3 style.

The behaviour of ../v2/js/changelog.js is held by test_changelog.py; here: the page shows what v2 shows, the few
things the v3 look could break (opening, filtering, the scrolling timeline, contrast, width, touch targets) and the
version switch, which must never bounce under v1.

RUN:  python -m pytest tests/test_v3_changelog.py
"""
from __future__ import annotations

import io
import re
from urllib.parse import urlsplit

import pytest

from changelog_nep import SITE, Tab, start_server
from test_v3_componenten import _HIDE_TEXT, _TEXTS, _lum

np = pytest.importorskip("numpy")
Image = pytest.importorskip("PIL.Image")
playwright_api = pytest.importorskip("playwright.sync_api")

PATH = "/v3/changelog.html?site=v3"


@pytest.fixture(scope="module")
def server():
    srv, base = start_server()
    yield base
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def tab(browser, server):
    opened = []

    def make(**kw):
        t = Tab(browser, server, **kw)
        opened.append(t)
        return t

    yield make
    for t in opened:
        assert not t.fouten, t.fouten
        t.sluit()


def test_the_noscript_words_and_the_script_are_those_of_v2():
    v2 = (SITE / "v2" / "changelog.html").read_text(encoding="utf-8")
    v3 = (SITE / "v3" / "changelog.html").read_text(encoding="utf-8")
    noscript = r'<noscript><p class="lead cl-noscript">.*?</p></noscript>'
    assert re.search(noscript, v3, re.S).group(0) == re.search(noscript, v2, re.S).group(0)
    assert 'data-variant="c"' in v3 and '<script type="module" src="../v2/js/changelog.js"></script>' in v3


def _shown(t):
    return (t.page.inner_text("#cl-titel"), t.page.inner_text(".cl-kop .lead"), t.page.inner_text("#cl-releases"),
            t.page.inner_text("#cl-status"))


def test_it_shows_what_v2_shows(tab):
    v3, v2 = tab().open(PATH), tab().open("/v2/changelog.html")
    assert urlsplit(v3.page.url).path == "/v3/changelog.html"
    assert _shown(v3) == _shown(v2)
    assert v3.api.vragen("/api/site/changelog")[0] == v2.api.vragen("/api/site/changelog")[0]


def test_a_message_opens_in_place_and_closes(tab):
    t = tab().open(PATH)
    t.page.click('#cl-releases a[data-slug="payout-history"]')
    t.page.wait_for_selector("[data-rij].is-open .cl-tekst")
    assert urlsplit(t.page.url).fragment == "payout-history"
    assert "Each line names the challenge" in t.page.inner_text("[data-rij].is-open")
    t.page.keyboard.press("Escape")
    t.page.wait_for_selector("[data-rij].is-open", state="detached")


def test_a_filter_narrows_the_list_and_is_in_the_address(tab):
    t = tab().open(PATH)
    t.page.click('#cl-soorten button[data-soort="fixed"]')
    t.page.wait_for_function("() => document.querySelectorAll('#cl-releases .cl-kaart').length === 2")
    assert "kind=fixed" in urlsplit(t.page.url).query
    assert t.titels() == ["Cards load again", "Small text fixes"]


@pytest.mark.parametrize("start", ["/v2/changelog.html?site=v3&kind=fixed#card-images",
                                   "/changelog.html?site=v3&kind=fixed#card-images"], ids=["v2", "v1-door"])
def test_under_v3_the_old_addresses_arrive_on_v3(tab, start):
    t = tab().open(start, wacht=None)
    t.page.wait_for_url("**/v3/changelog.html*", wait_until="commit", timeout=8000)
    t.page.wait_for_selector("[data-rij].is-open .cl-tekst")
    url = urlsplit(t.page.url)
    assert "kind=fixed" in url.query and url.fragment == "card-images"


@pytest.mark.parametrize("start,end", [("/v2/changelog.html?site=v1", "/v2/changelog.html"),
                                       ("/v2/changelog.html?site=v2", "/v2/changelog.html"),
                                       ("/v3/changelog.html?site=v1", "/v2/changelog.html"),
                                       ("/v3/changelog.html?site=v2", "/v2/changelog.html")],
                         ids=["v1-on-v2", "v2-on-v2", "v1-on-v3", "v2-on-v3"])
def test_under_v1_and_v2_it_stays_on_v2_without_bouncing(tab, start, end):
    t = tab().open(start)
    hops = []
    t.page.on("framenavigated", lambda f: hops.append(f.url) if f == t.page.main_frame else None)
    t.page.wait_for_timeout(1500)
    assert urlsplit(t.page.url).path == end and not hops, hops


def test_the_timeline_scrolls_by_itself_on_a_wide_screen(tab):
    t = tab(breed=1440, hoog=900).open(PATH)
    assert t.page.evaluate("getComputedStyle(document.getElementById('cl-kader')).overflowY") == "auto"
    t = tab(breed=390, hoog=844).open(PATH)
    assert t.page.evaluate("getComputedStyle(document.getElementById('cl-kader')).overflowY") != "auto"


def _opened_message(tab, width, height, theme):
    t = tab(breed=width, hoog=height, thema=theme, bypass_csp=True).open(PATH)
    t.page.click('#cl-releases a[data-slug="payout-history"]')
    t.page.wait_for_selector("[data-rij].is-open .cl-tekst")
    t.page.wait_for_selector(".cl-buur")
    t.page.evaluate("async () => { await document.fonts.ready; window.scrollTo(0, 0); }")
    t.page.mouse.move(0, 0)
    return t


# on a wide screen: lower than 600 px, so the timeline does not scroll in its own frame (its fade edge is not text colour)
@pytest.mark.parametrize("width,height", [(320, 800), (390, 844), (768, 1024), (1440, 599)], ids=["320", "390", "768", "1440"])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_contrast_on_real_pixels_and_no_sideways_scroll(tab, theme, width, height):
    page = _opened_message(tab, width, height, theme).page
    assert page.evaluate("document.documentElement.scrollWidth") <= width
    texts = page.evaluate(_TEXTS)
    assert len(texts) > 30, len(texts)
    page.add_style_tag(content=_HIDE_TEXT)
    shot = np.asarray(Image.open(io.BytesIO(page.screenshot(full_page=True, animations="disabled"))).convert("RGB"))
    low = []
    for t in texts:
        rgb = [float(x) for x in re.findall(r"[\d.]+", t["colour"])[:3]]
        box = shot[int(t["y"]):int(t["y"] + t["h"]) + 1, int(t["x"]):int(t["x"] + t["w"]) + 1].reshape(-1, 3)
        if not len(box):
            continue
        fg, bg = _lum(rgb), _lum(box)
        ratio = (np.maximum(fg, bg) + 0.05) / (np.minimum(fg, bg) + 0.05)
        worst = float(np.percentile(ratio, 5))
        if worst < (3.0 if t["large"] else 4.5):
            low.append((t["what"], round(worst, 2), t["colour"]))
    assert not low, low


@pytest.mark.parametrize("width", [320, 390])
def test_touch_targets_are_at_least_44_px(tab, width):
    page = _opened_message(tab, width, 844, "licht").page
    small = page.evaluate("""() => [...document.querySelectorAll('main button, main input, main .cl-sluit, main .cl-buur')]
        .filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5)
        .map(e => [e.className || e.tagName, e.textContent.trim().slice(0, 30), e.getBoundingClientRect().height])""")
    assert not small, small
