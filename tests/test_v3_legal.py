"""The v3 legal pages and contact: look only (test_v2_legal.py holds the words, links and switch).

Contrast on real pixels in light and dark, no sideways scroll, text of at least 16 px on a phone, touch targets of
44 px, the table of contents jumps to its heading, and on a phone every table cell says which column it is.

RUN:  python -m pytest tests/test_v3_legal.py
"""
from __future__ import annotations

import io
import json
import re
from html.parser import HTMLParser
from urllib.parse import urlsplit

import pytest

from test_v2_legal import API, PAGINAS, SITE, browser, server  # noqa: F401  (fixtures)
from test_v3_componenten import _HIDE_TEXT, _TEXTS, _lum

np = pytest.importorskip("numpy")
Image = pytest.importorskip("PIL.Image")


def _open(browser, server, naam, width, theme="licht", height=900, **ctx_extra):
    ctx = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce", **ctx_extra)
    ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % theme)
    page = ctx.new_page()

    def outside(route):
        if urlsplit(route.request.url).hostname == "127.0.0.1":
            route.continue_()
        else:
            route.abort()

    def api(route):
        head = {"Access-Control-Allow-Origin": route.request.headers.get("origin", "*"), "Access-Control-Allow-Credentials": "true"}
        path = urlsplit(route.request.url).path
        body, status = ({"features": {}, "site": {"version": "v3"}}, 200) if path == "/api/site/features" else ({"logged_in": False}, 401)
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers=head)

    page.route("**/*", outside)
    page.route(f"{API}/**", api)
    page.goto(f"{server}/v3/{naam}.html?site=v3")
    page.evaluate("async () => { await document.fonts.ready; }")
    return ctx, page


class _Cells(HTMLParser):
    def __init__(self):
        super().__init__()
        self.heads, self.labels, self._th = [], [], None

    def handle_starttag(self, tag, attrs):
        if tag == "th":
            self._th = []
        elif tag == "table":
            self.heads.append([])
            self.labels.append([])
        elif tag == "tr" and self.labels:
            self.labels[-1].append([])
        elif tag == "td" and self.labels:
            self.labels[-1][-1].append(dict(attrs).get("data-label"))

    def handle_endtag(self, tag):
        if tag == "th" and self._th is not None:
            self.heads[-1].append("".join(self._th).strip())
            self._th = None

    def handle_data(self, data):
        if self._th is not None:
            self._th.append(data)


@pytest.mark.parametrize("naam", ["privacy", "cookie"])
def test_every_cell_is_named_by_its_column(naam):
    p = _Cells()
    p.feed((SITE / "v3" / f"{naam}.html").read_text(encoding="utf-8"))
    assert p.heads, "no tables found"
    for heads, rows in zip(p.heads, p.labels):
        for cells in [r for r in rows if r]:
            assert cells == heads, cells


@pytest.mark.parametrize("width", [320, 390, 768, 1440])
@pytest.mark.parametrize("theme", ["licht", "donker"])
@pytest.mark.parametrize("naam", PAGINAS)
def test_contrast_on_real_pixels_and_no_sideways_scroll(browser, server, naam, theme, width):
    ctx, page = _open(browser, server, naam, width, theme=theme, bypass_csp=True)
    try:
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        texts = page.evaluate(_TEXTS)
        assert len(texts) > 15, len(texts)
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
        assert not low, low[:10]
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [320, 390])
@pytest.mark.parametrize("naam", PAGINAS)
def test_readable_and_touchable_on_a_phone(browser, server, naam, width):
    ctx, page = _open(browser, server, naam, width, height=844)
    try:
        size = page.evaluate("Math.min(...[...document.querySelectorAll('.legal-content p')].map(p => parseFloat(getComputedStyle(p).fontSize)))")
        assert size >= 16, size
        small = page.evaluate("""() => [...document.querySelectorAll('.legal-toc a, .contact-card a.btn')]
            .filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5)
            .map(e => [e.textContent.trim().slice(0, 30), e.getBoundingClientRect().height])""")
        assert not small, small
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [390, 1440])
@pytest.mark.parametrize("naam", ["privacy", "tos", "cookie", "rules"])
def test_the_table_of_contents_jumps_to_its_heading(browser, server, naam, width):
    ctx, page = _open(browser, server, naam, width)
    try:
        hrefs = page.eval_on_selector_all(".legal-toc a", "els => els.map(e => e.getAttribute('href'))")
        assert hrefs and all(h.startswith("#") for h in hrefs), hrefs
        assert page.evaluate("(hs) => hs.every(h => document.getElementById(h.slice(1)))", hrefs)
        page.click(f'.legal-toc a[href="{hrefs[-2]}"]')
        page.wait_for_function("(h) => { const t = document.getElementById(h).getBoundingClientRect().top;"
                               " return t >= 0 && t < innerHeight / 2; }", arg=hrefs[-2][1:], timeout=5000)
    finally:
        ctx.close()


_BROKEN_WORDS = """() => { const bad = [], r = document.createRange();
    for (const cell of document.querySelectorAll('.legal-table th, .legal-table td')) {
        const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        for (let node; (node = walk.nextNode());) for (const m of node.data.matchAll(/[A-Za-z]{3,14}/g)) {
            r.setStart(node, m.index); r.setEnd(node, m.index + m[0].length);
            if (r.getClientRects().length > 1) bad.push(m[0]); } }
    return bad; }"""


@pytest.mark.parametrize("width", [700, 834, 1024, 1366])
@pytest.mark.parametrize("naam", ["privacy", "cookie"])
def test_no_column_is_squeezed_until_its_words_break(browser, server, naam, width):
    ctx, page = _open(browser, server, naam, width)
    try:
        broken = page.evaluate(_BROKEN_WORDS)
        assert not broken, (len(broken), broken[:5])
    finally:
        ctx.close()
