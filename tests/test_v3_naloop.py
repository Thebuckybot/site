"""v3 follow-up against the mockup (21 December 2026).

Pinned here:
  - the hero waves live in the coordinate system of the art on every width (the slab always stands in the ribbon),
    and the front wave no longer needs an SVG mask;
  - the far objects (castle, isle) are dusty, the hero objects (Bucky, the B) are not;
  - the cut-out of Bucky has no loose specks around it (they showed on the dark banner);
  - the letters of MEET do not touch;
  - the strip texts break as in the mockup and stay clear of the dividers;
  - Bucky stands inside the banner on the wide layout.

RUN:  python -m pytest tests/test_v3_naloop.py
"""
from __future__ import annotations

import io

import pytest

from test_v3_design_gap import path_points
from test_v3_rustig import RENDERS, SITE, _open, browser, server  # noqa: F401  (fixtures)

Image = pytest.importorskip("PIL.Image")
ImageFilter = pytest.importorskip("PIL.ImageFilter")
np = pytest.importorskip("numpy")

WIDTHS = [(360, 800), (390, 844), (599, 900), (600, 900), (768, 1024), (860, 1100), (861, 700), (1024, 768), (1440, 900),
          (1920, 1080), (2560, 1440)]


@pytest.mark.parametrize("width,height", WIDTHS, ids=[f"{w}x{h}" for w, h in WIDTHS])
def test_hero_waves_share_the_coordinates_of_the_art(browser, server, width, height):
    """Design x 462 is the left of the slab and design y 380 the top of the wave box, whatever the crop."""
    ctx, pg = _open(browser, server, width, height)
    try:
        m = pg.evaluate("""() => {
            const w = document.querySelector('.wave-hero').getBoundingClientRect();
            const s = document.querySelector('.lay-slab').getBoundingClientRect();
            return { wl: w.left, ww: w.width, wt: w.top, wh: w.height, sl: s.left, sw: s.width, sb: s.bottom,
                     over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        }""")
        unit = m["ww"] / 1024
        assert abs(m["sw"] / 316 - unit) < 0.01 * unit, f"wave and art have a different scale: {m}"
        assert abs(m["wh"] / 180 - unit) < 0.01 * unit, m
        assert abs(m["wl"] + 462 * unit - m["sl"]) <= 1.5, f"wave and art are shifted sideways: {m}"
        assert abs(m["wt"] + (500 - 380) * unit - m["sb"]) <= 1.5, f"wave and art are shifted vertically: {m}"
        assert m["over"] <= 0, f"the page scrolls sideways: {m}"
    finally:
        ctx.close()


def test_hero_wave_layers_and_no_svg_mask():
    html = (SITE / "v3" / "index.html").read_text(encoding="utf-8")
    block = html[html.index('class="wave wave-hero"'):]
    block = block[:block.index("</svg>")]
    import re
    # back to front: the far wave lies in front of the ribbon, so the ribbon can run on behind it (review 1, M2)
    assert re.findall(r'<path class="(w-[a-z]+)"', block) == ["w-pale", "w-back", "w-veild", "w-veilc", "w-veilb", "w-veila", "w-ribbon",
                                                              "w-lines", "w-far", "w-front"]
    assert "mask=" not in block and "wvMaskFront" not in html, "the hero wave is masked again (costly to repaint)"


def _colour(name):
    a = np.asarray(Image.open(RENDERS / f"{name}.avif").convert("RGBA"), dtype=float)
    solid = a[..., 3] > 200
    r, g = a[..., 0][solid], a[..., 1][solid]
    return float(np.percentile(r - g, 95))


def test_far_objects_are_dusty_and_hero_objects_are_not():
    """Red minus green of the most saturated solid pixels: the castle and the isle sit far below Bucky and the B."""
    far = {n: _colour(n) for n in ("castle", "isle")}
    near = {n: _colour(n) for n in ("bucky", "b")}
    assert all(top < 170 for top in far.values()), far
    assert all(top > 200 for top in near.values()), near


@pytest.mark.parametrize("name", ["bucky.avif", "bucky.webp", "bucky.png", "bucky-480.avif", "bucky-480.webp"])
def test_bucky_cutout_has_no_loose_specks(name):
    """Every half transparent pixel lies within a few px of the solid body, and the outline is smooth."""
    alpha = Image.open(RENDERS / name).convert("RGBA").getchannel("A")
    a = np.asarray(alpha)
    scale = alpha.width / 900
    reach = max(3, int(round(7 * scale)) | 1)
    near_body = np.asarray(alpha.point(lambda v: 255 if v > 200 else 0).filter(ImageFilter.MaxFilter(reach))) > 0
    loose = (a > 24) & ~near_body
    assert int(loose.sum()) == 0, f"{int(loose.sum())} loose pixels around Bucky in {name}"
    # a smooth outline: the top of the silhouette has no single-column spikes of 2 px or more
    top = np.array([np.argmax(col > 128) if (col > 128).any() else -1 for col in a.T])
    top = top[top >= 0].astype(float)
    spikes = np.abs(top[1:-1] - (top[:-2] + top[2:]) / 2)
    # not at the far left and right: there the outline stands upright, so the top of a column says nothing about spikes
    # (it no longer lies flat against the edge of the file)
    spikes = spikes[np.abs(top[2:] - top[:-2]) <= 8]
    assert float(spikes.max()) < 2.5 * max(1, scale), f"ragged outline in {name}: {spikes.max():.1f} px"


@pytest.mark.parametrize("width,height", [(360, 800), (390, 844), (768, 1024), (1024, 768), (1920, 1080)])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_the_letters_of_meet_do_not_touch(browser, server, width, height, theme):
    ctx, pg = _open(browser, server, width, height, theme=theme)
    try:
        pg.evaluate("document.fonts.ready")
        shot = Image.open(io.BytesIO(pg.locator(".mega .m1").screenshot())).convert("RGB")
        a = np.asarray(shot, dtype=int)
        bg = a[0, 0]
        ink = (np.abs(a - bg).sum(axis=2) > 150).any(axis=0)
        runs = int(ink[0]) + int(np.count_nonzero(ink[1:] & ~ink[:-1]))
        assert runs == 4, f"MEET shows {runs} separate letters at {width} px ({theme})"
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(861, 700), (1024, 768), (1440, 900), (1920, 1080)])
def test_strip_texts_break_as_in_the_mockup_and_clear_the_dividers(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height)
    try:
        rows = pg.evaluate("""[...document.querySelectorAll('.strip .s')].map((li) => {
            const span = li.querySelector('span'), r = document.createRange();
            r.selectNodeContents(span);
            const rects = [...r.getClientRects()];
            return { lines: new Set(rects.map((q) => Math.round(q.top))).size, right: Math.max(...rects.map((q) => q.right)),
                     end: li.getBoundingClientRect().right };
        })""")
        assert [r["lines"] for r in rows] == [2, 2, 2, 2], rows
        # the last item has no divider after it
        assert all(r["end"] - r["right"] >= 8 for r in rows[:3]), f"a strip text runs up to its divider: {rows}"
        assert rows[3]["right"] <= width - 16, rows
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(861, 700), (1024, 768), (1440, 900), (1920, 1080)])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_banner_bucky_stands_inside_the_banner(browser, server, width, height, theme):
    """He used to stick out above the block and was cut by its top edge."""
    ctx, pg = _open(browser, server, width, height, theme=theme)
    try:
        m = pg.evaluate("""() => {
            const b = document.querySelector('.banner').getBoundingClientRect();
            const k = document.querySelector('.b-bucky img').getBoundingClientRect();
            const t = document.querySelector('.banner h2').getBoundingClientRect();
            return { top: k.top - b.top, right: k.right, text: t.left };
        }""")
        assert m["top"] >= 0, f"Bucky is cut by the top of the banner: {m}"
        assert m["right"] <= m["text"] - 8, f"Bucky runs into the banner text: {m}"
    finally:
        ctx.close()


# ---------------------------------------------------------------- the numbers: only real data

def _open_with_stats(browser, server, answer, width=1024, height=768):
    """answer: None = the API does not answer, an int = that HTTP status, anything else = the JSON body."""
    import json
    ctx = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
    pg = ctx.new_page()

    def route(r):
        url = r.request.url
        if url.startswith(server):
            return r.continue_()
        cors = {"access-control-allow-origin": "*"}
        if url.endswith("/api/site/stats"):
            if answer is None:
                return r.abort()
            if isinstance(answer, int):
                return r.fulfill(status=answer, body="{}", content_type="application/json", headers=cors)
            return r.fulfill(status=200, body=json.dumps(answer), content_type="application/json", headers=cors)
        if "api.buckybot.app" in url:
            return r.fulfill(status=401, body="{}", content_type="application/json", headers=cors)
        return r.abort()

    pg.route("**/*", route)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_timeout(700)
    return ctx, pg


NO_DATA = [None, 500, 404, {}, {"stats": None}, {"stats": []}, {"stats": {}}, {"stats": {"servers": 0, "members": 0, "commands": 0}},
           {"stats": {"servers": "1234", "members": "56789"}}, {"stats": {"servers": 12.5, "members": -3, "commands": None}},
           {"servers": 1234, "members": 56789, "commands": 321}]


@pytest.mark.parametrize("answer", NO_DATA, ids=[str(i) for i in range(len(NO_DATA))])
def test_numbers_stay_hidden_without_real_data(browser, server, answer):
    ctx, pg = _open_with_stats(browser, server, answer)
    try:
        m = pg.evaluate("""() => { const s = document.querySelector('[data-stats]');
            return { hidden: s.hidden, shown: s.getClientRects().length, text: s.textContent.trim() }; }""")
        assert m == {"hidden": True, "shown": 0, "text": ""}, m
    finally:
        ctx.close()


def test_numbers_show_exactly_what_the_api_gives(browser, server):
    ctx, pg = _open_with_stats(browser, server, {"stats": {"servers": 1234, "members": "many", "commands": 321, "extra": 99}})
    try:
        m = pg.evaluate("""() => { const s = document.querySelector('[data-stats]');
            return { hidden: s.hidden, values: [...s.querySelectorAll('dd .sr-only')].map((e) => e.textContent) }; }""")
        assert m == {"hidden": False, "values": ["1,234", "321"]}, m
    finally:
        ctx.close()


def test_no_numbers_are_written_into_the_page_itself():
    """The block is empty in the HTML and v3.js holds no fallback figures."""
    import re
    html = (SITE / "v3" / "index.html").read_text(encoding="utf-8")
    block = html[html.index("data-stats hidden"):html.index("</section>", html.index("data-stats hidden"))]
    assert re.search(r'<dl class="wrap stats-list" data-stats-list data-reveal></dl>', block), "the numbers list is not empty in the HTML"
    js = (SITE / "v3" / "js" / "v3.js").read_text(encoding="utf-8")
    stats = js[js.index("async function stats()"):js.index("\n}\n", js.index("async function stats()"))]
    assert not re.search(r"\b\d{3,}\b", stats), "a figure is written into the numbers code"


# ---------------------------------------------------------------- round 2

def test_page_is_as_tall_as_the_mockup_on_1024(browser, server):
    """With the numbers block the mockup is 1536 px tall."""
    ctx, pg = _open(browser, server, 1024, 768, stats=True)
    try:
        assert abs(pg.evaluate("document.documentElement.scrollHeight") - 1536) <= 3
    finally:
        ctx.close()


@pytest.mark.parametrize("logged_in,last_item", [(False, "Log in"), (True, "Dashboard")], ids=["logged-out", "logged-in"])
def test_menu_sheet_has_one_line_between_items_and_none_under_the_last(browser, server, logged_in, last_item):
    """Review 2 (R2-L1): logged in, "Dashboard" got a top line on top of the bottom line of "Community", because the hidden
    "Log in" stands before it. The page is put in the logged-in state the way v3.js does it (the hidden attributes)."""
    ctx, pg = _open(browser, server, 390, 844)
    try:
        if logged_in:
            pg.evaluate("""() => { for (const e of document.querySelectorAll('[data-auth-uit]')) e.hidden = true;
                                   for (const e of document.querySelectorAll('[data-auth-in]')) e.hidden = false; }""")
        pg.click(".nav-toggle")
        pg.wait_for_timeout(200)
        lines = pg.evaluate(r"""() => [...document.querySelectorAll('#nav-menu a')].filter((a) => a.getClientRects().length).map((a) => {
            const cs = getComputedStyle(a); return [a.textContent.trim().split(/\s+/)[0], parseFloat(cs.borderTopWidth), parseFloat(cs.borderBottomWidth)]; })""")
        names = [n for n, _, _ in lines]
        assert names[-1] == last_item.split()[0], lines
        assert lines[-1][2] == 0, f"a loose line under the last item: {lines}"
        between = [lines[i][2] + lines[i + 1][1] for i in range(len(lines) - 1)]
        assert all(b == 1 for b in between), f"not exactly one line between two items: {lines}"
    finally:
        ctx.close()


@pytest.mark.parametrize("width,blur", [(390, False), (768, False), (1024, True)])
def test_card_glass_only_blurs_where_cards_overlap(browser, server, width, blur):
    ctx, pg = _open(browser, server, width, 900)
    try:
        value = pg.evaluate("(() => { const cs = getComputedStyle(document.querySelector('.g-rim')); return cs.backdropFilter || cs.webkitBackdropFilter; })()")
        assert (value != "none") == blur, value
    finally:
        ctx.close()


# ---------------------------------------------------------------- review 1 of the follow-up

NODE = __import__("shutil").which("node")
GOLVEN_JS = SITE / "v3" / "js" / "golven.js"


def _node(script):
    import json
    import subprocess
    res = subprocess.run([NODE, "-e", script, GOLVEN_JS.as_uri()], capture_output=True, text=True, check=True, timeout=30)
    return json.loads(res.stdout)


@pytest.mark.skipif(NODE is None, reason="Node is missing")
def test_wave_heights_are_worked_out_once_per_frame():
    """M1: every point of every edge used to be recomputed for every sample (and for each of the 15 threads). A slow phone
    then fell below the frame budget and v3.js stopped the waves for good. Counted in sines, not in milliseconds."""
    n = _node("""
        import(process.argv[1]).then((m) => {
          const sin = Math.sin; let n = 0; Math.sin = (x) => { n++; return sin(x); };
          m.golfPaden('hero', 1.234); console.log(JSON.stringify(n));
        });""")
    assert n < 1200, f"{n} sines for one frame of the hero waves (was about 30,000 before the fix)"


@pytest.mark.skipif(NODE is None, reason="Node is missing")
def test_ribbon_runs_on_to_the_right_without_a_dip():
    """M2: the ribbon ended in a V-shaped point against the far wave. It now keeps rising behind the far wave and fades."""
    tops = _node("""
        import(process.argv[1]).then((m) => {
          const out = [];
          for (let t = 0; t < 40; t += 1.7) {
            out.push(m.golfPaden('hero', t).ribbon);
          }
          console.log(JSON.stringify(out));
        });""")
    for d in tops:
        top = path_points(d)
        assert top[0][0] == 360 and top[-1][0] == 816, (top[0], top[-1])
        right = [y for x, y in top if x >= 700]
        assert max(right) - right[0] < 4, f"the ribbon dips again to the right of the slab: {right}"
        assert right[-1] < right[0], f"the ribbon no longer rises towards the back ribbon: {right}"
    html = (SITE / "v3" / "index.html").read_text(encoding="utf-8")
    grad = html[html.index('id="wvRibbon"'):]
    grad = grad[:grad.index("</linearGradient>")]
    assert grad.rstrip().endswith('stop-opacity="0"/>'), "the ribbon no longer fades out at its right end"
    css = (SITE / "v3" / "css" / "v3-home.css").read_text(encoding="utf-8")
    assert "\n.w-veild { fill: url(#wvRibbon); opacity:" in css, "the soft upper edge of the ribbon is gone"


FEAT_JS = """() => {
    const btn = document.querySelector('.feat-copy .btn');
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const b = btn.getBoundingClientRect(), f = document.querySelector('section.feat').getBoundingClientRect();
    const hit = (fy) => { const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height * fy); return !!e && btn.contains(e); };
    return { top: hit(.08), mid: hit(.5), bottom: hit(.92), inside: f.bottom - b.bottom,
             lines: Math.round(document.querySelector('.feat-lead').getBoundingClientRect().height / parseFloat(getComputedStyle(document.querySelector('.feat-lead')).lineHeight)) };
}"""


@pytest.mark.parametrize("width", [861, 880, 900, 915, 980, 1024])
@pytest.mark.parametrize("stats", [True, False], ids=["numbers", "no-numbers"])
@pytest.mark.parametrize("long_text", [False, True], ids=["as-is", "one-line-more"])
def test_explore_all_features_can_be_clicked_in_a_small_wide_window(browser, server, width, stats, long_text):
    """H1: the copy column had a fixed design height. In a small wide window the text is taller than that, the button sank
    under the (transparent) numbers block and a click in the middle landed on the numbers. The section now grows."""
    ctx, pg = _open(browser, server, width, 760, stats=stats)
    try:
        if long_text:
            pg.evaluate("() => { document.querySelector('.feat-lead').style.maxWidth = '11em'; }")
        m = pg.evaluate(FEAT_JS)
        if long_text:
            assert m["lines"] >= 3, m
        assert m["top"] and m["mid"] and m["bottom"], f"something lies over the button: {m}"
        assert m["inside"] >= 4, f"the button reaches the end of its section: {m}"
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(1024, 768), (1440, 900), (1920, 1080)])
def test_number_columns_stay_clear_of_the_small_isle(browser, server, width, height):
    """L2: the right-hand column of digits ran behind the small isle. In the mockup the two bright columns stand at x 925
    and 957 and the isle begins at 975. (The mockup has a third, faint column at 892, behind the tips of the B: left out,
    because no column may run through a shape, see test_binary_columns_stand_beside_the_shapes.)"""
    ctx, pg = _open(browser, server, width, height)
    try:
        m = pg.evaluate("""() => {
            const r = (s) => document.querySelector(s).getBoundingClientRect();
            const b = r('.lay-bin2'), i = r('.lay-isle3'), slab = r('.lay-slab');
            const u = slab.width / 316, x0 = slab.left - 462 * u;       // the slab stands at design x 462 and is 316 wide
            return { u, left: b.left - x0, w: b.width, isle: i.left - x0 };
        }""")
        u = m["u"]
        last = m["left"] + m["w"] * (32 + 17) / 66          # centre of the second column
        assert abs(last / u - 957) <= 3, m
        assert m["isle"] - (last + 6 * u) >= 6 * u, f"the last column of digits touches the small isle: {m}"
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(390, 844), (1024, 768), (1440, 900), (1920, 1080)])
def test_banner_bucky_stays_under_the_rim_while_breathing(browser, server, width, height):
    """L3: at the top of a breath the picture came 1.4 px above the banner and its crown was cut flat."""
    ctx, pg = _open(browser, server, width, height, reduced_motion="no-preference")
    try:
        m = pg.evaluate(r"""() => {
            const el = document.querySelector('.b-bucky .breathe'), name = getComputedStyle(el).animationName;
            let grow = 1;
            for (const sheet of document.styleSheets) for (const rule of sheet.cssRules)
                if (rule.type === CSSRule.KEYFRAMES_RULE && rule.name === name)
                    for (const k of rule.cssRules) { const s = /scale\(([\d.]+)(?:,\s*([\d.]+))?\)/.exec(k.style.transform); if (s) grow = Math.max(grow, +(s[2] || s[1])); }
            // the box without the breath of this moment: the holder does not move, the picture fills it
            const r = document.querySelector('.b-bucky').getBoundingClientRect(), b = document.querySelector('.banner').getBoundingClientRect();
            return { name, grow, room: r.top - b.top, height: el.offsetHeight, origin: getComputedStyle(el).transformOrigin };
        }""")
        assert m["grow"] > 1, m
        assert m["height"] * (m["grow"] - 1) <= m["room"] - 0.5, f"Bucky breathes through the top of the banner: {m}"
    finally:
        ctx.close()


def _contrast(a, b):
    def lum(c):
        c = np.asarray(c, dtype=float) / 255
        c = np.where(c <= .03928, c / 12.92, ((c + .055) / 1.055) ** 2.4)
        return c[..., 0] * .2126 + c[..., 1] * .7152 + c[..., 2] * .0722
    la, lb = lum(a), lum(b)
    return (np.maximum(la, lb) + .05) / (np.minimum(la, lb) + .05)


@pytest.mark.parametrize("width", [861, 1024, 1366])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_card_titles_on_a_wide_touch_screen_reach_aa(browser, server, width, theme):
    """Review 1 (N5 from the earlier review): on an iPad the pale cards show their title, and on the glass that title
    reached 2.2:1 (dark) to 4.1:1 (light). Measured on the pixels behind the text, text made transparent.
    The window opens tall and is never resized: resizing drops the touch emulation in this Chromium."""
    ctx, pg = _open(browser, server, width, 2400, theme=theme, has_touch=True, is_mobile=True)
    try:
        assert pg.evaluate("() => matchMedia('(hover: none)').matches"), "this context is not a touch screen"
        items = pg.evaluate(r"""() => [...document.querySelectorAll('.card--d1 .card-t, .card--d2 .card-t, .card--d3 .card-t')].map((e) => {
            const r = e.getBoundingClientRect(), colour = getComputedStyle(e).color.match(/[\d.]+/g).slice(0, 3).map(Number);
            e.style.color = 'transparent';      // after reading: the computed style is live
            return { text: e.textContent.trim(), colour, box: [r.left, r.top, r.width, r.height], shown: +getComputedStyle(e.closest('.card-body')).opacity };
        })""")
        assert len(items) == 3 and all(i["shown"] == 1 for i in items), items
        pg.wait_for_timeout(150)
        shot = np.asarray(Image.open(io.BytesIO(pg.screenshot())).convert("RGB"))
        for it in items:
            x, y, w, h = it["box"]
            # the middle of the plate: the bounding box of a tilted plate also holds its corners
            behind = shot[int(y + h * .3):int(y + h * .7), int(x + w * .12):int(x + w * .88)].reshape(-1, 3)
            worst = float(_contrast(np.array(it["colour"]), behind).min())
            assert worst >= 4.5, f"{it['text']} at {width} {theme}: {worst:.2f}:1"
    finally:
        ctx.close()


def test_copy_column_is_on_the_same_spot_with_mouse_and_touch(browser, server):
    """The touch layout kept its own left edge and stayed 7 design px behind when the mouse layout moved to x 59."""
    spots = []
    for touch in (False, True):
        extra = {"has_touch": True, "is_mobile": True} if touch else {}
        ctx, pg = _open(browser, server, 1024, 2400, **extra)
        try:
            spots.append(pg.evaluate("() => { const k = document.querySelector('.feat-copy .kick').getBoundingClientRect(), f = document.querySelector('section.feat').getBoundingClientRect(); return [k.left, k.top - f.top]; }"))
        finally:
            ctx.close()
    assert abs(spots[0][0] - 59) <= 0.5 and abs(spots[0][1] - 24) <= 0.5, spots
    assert abs(spots[0][0] - spots[1][0]) <= 0.5 and abs(spots[0][1] - spots[1][1]) <= 0.5, spots


# ---------------------------------------------------------------- review 2 of the follow-up

CARD_PAGES = ["security.html", "arcade.html", "organisations.html", "discord.gg"]

CARD_SPOTS = """() => [...document.querySelectorAll('.deck .card')].map((c) => {
    const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    return { href: c.querySelector('a').getAttribute('href'), icon: mid(c.querySelector('.card-ic')), title: mid(c.querySelector('.card-t')),
             title_shown: +getComputedStyle(c.querySelector('.card-body')).opacity === 1 };
})"""

CATCH_CLICKS = """() => { window.__opened = []; document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a'); window.__opened.push(a ? a.getAttribute('href') : 'no link'); e.preventDefault(); }, true); }"""


@pytest.mark.parametrize("width,height", [(861, 760), (1024, 768), (1440, 900), (1920, 1080)])
@pytest.mark.parametrize("card", [0, 1, 2, 3], ids=["security", "arcade", "organisations", "community"])
def test_every_feature_card_opens_with_a_mouse_click(browser, server, width, height, card):
    """Review 2 (R2-H1): the plane of the stack lay in depth in front of the cards and caught the click, so in Chrome and Edge
    Organisations and Community lit up but did not open. A real mouse: move to the icon, let the stack fan out, click."""
    ctx, pg = _open(browser, server, width, height, reduced_motion="no-preference")
    try:
        pg.evaluate("() => document.querySelector('.deck').scrollIntoView({ block: 'center', behavior: 'instant' })")
        pg.wait_for_timeout(400)
        pg.evaluate(CATCH_CLICKS)
        spots = pg.evaluate(CARD_SPOTS)
        assert [any(p in s["href"] for p in CARD_PAGES) for s in spots] == [True] * 4, spots
        x, y = spots[card]["icon"]
        pg.mouse.move(x - 30, y - 10)
        pg.mouse.move(x, y, steps=4)
        pg.wait_for_timeout(900)                     # the fan takes 0.6 s
        assert pg.evaluate("() => document.querySelector('.deck').hasAttribute('data-open')"), "the stack does not open under the mouse"
        assert pg.evaluate("(i) => document.querySelectorAll('.deck .card')[i].classList.contains('is-active')", card)
        under = pg.evaluate("([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor", [x, y])
        assert under == "pointer", f"no hand over the card: {under}"
        pg.mouse.click(x, y)
        assert pg.evaluate("window.__opened") == [spots[card]["href"]], f"card {card} at {width}"
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [861, 1024, 1180, 1366])
def test_every_feature_card_opens_with_a_tap(browser, server, width):
    """Review 2 (R2-H1), touch: a tap on the icon and on the title of each card opens that card.
    The window opens tall and is never resized (resizing drops the touch emulation in this Chromium)."""
    ctx, pg = _open(browser, server, width, 2400, has_touch=True, is_mobile=True)
    try:
        assert pg.evaluate("() => matchMedia('(hover: none)').matches")
        pg.evaluate(CATCH_CLICKS)
        spots = pg.evaluate(CARD_SPOTS)
        want, got = [], []
        for s in spots:
            for where in ("icon", "title"):
                if where == "title" and not s["title_shown"]:
                    continue
                pg.evaluate("window.__opened = []")
                pg.touchscreen.tap(*s[where])
                pg.wait_for_timeout(120)
                want.append([s["href"]])
                got.append(pg.evaluate("window.__opened"))
        assert len(want) == 8, "on a touch screen every card shows its title"
        assert got == want
    finally:
        ctx.close()


# Nothing of the stack (the stack itself or a card) is still sliding or fading.
AT_REST = "(d) => [d, ...d.querySelectorAll('.card')].every((e) => e.getAnimations().every((a) => a.playState === 'finished'))"


def _poll(pg, condition, ms=5000):
    """True as soon as `condition` (a function of the .deck) holds, False after `ms`. A fixed wait was too short on a busy
    computer: the stack comes into view with a slide of 0.8 s that starts late there. Polled with evaluate, because the
    page's CSP blocks wait_for_function."""
    for _ in range(ms // 50):
        if pg.evaluate(f"() => ({condition})(document.querySelector('.deck'))"):
            return True
        pg.wait_for_timeout(50)
    return False


def test_stack_opens_over_its_whole_box_and_closes_on_leaving(browser, server):
    """The plane of the stack no longer catches the mouse, so the opening listens on the box around it: anywhere inside the
    box of the stack counts (also the gaps between cards, or the stack would flap), outside it closes."""
    ctx, pg = _open(browser, server, 1440, 900, reduced_motion="no-preference")
    try:
        pg.evaluate("() => document.querySelector('.deck').scrollIntoView({ block: 'center', behavior: 'instant' })")
        pg.wait_for_timeout(100)    # the observer has to see the stack come into view
        # its box may only be measured when it stands still, or it moves away from under the mouse
        assert _poll(pg, f"(d) => (!d.classList.contains('reveal-pre') || d.classList.contains('is-in')) && ({AT_REST})(d)")
        box = pg.evaluate("() => { const r = document.querySelector('.deck').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        is_open = "() => document.querySelector('.deck').hasAttribute('data-open')"
        active = "() => [...document.querySelectorAll('.deck .card')].findIndex((c) => c.classList.contains('is-active'))"
        assert not pg.evaluate(is_open) and pg.evaluate(active) == 0
        corner = (box[0] + box[2] - 6, box[1] + box[3] - 6)          # bottom right of the box: no card there
        pg.mouse.move(corner[0] - 40, corner[1] - 40)
        pg.mouse.move(*corner, steps=3)
        assert pg.evaluate("([x, y]) => !document.elementFromPoint(x, y).closest('.card')", list(corner)), "pick an empty spot"
        assert pg.evaluate(is_open) and pg.evaluate(active) == 3
        pg.mouse.move(box[0] + box[2] * .5, box[1] + box[3] * .5, steps=3)
        assert pg.evaluate(is_open) and pg.evaluate(active) == 1
        pg.mouse.move(box[0] - 120, box[1] + box[3] * .5, steps=4)   # onto the copy column, left of the stack
        assert not pg.evaluate(is_open) and pg.evaluate(active) == 0
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(390, 844), (1440, 900)])
def test_no_smooth_scrolling_with_reduced_motion(browser, server, width, height):
    """Review 2 (R2-L3): html.v3 scrolls smoothly, and the reduced-motion rule (.v3 *) does not reach html itself."""
    for motion, want in (("reduce", "auto"), ("no-preference", "smooth")):
        ctx, pg = _open(browser, server, width, height, reduced_motion=motion)
        try:
            assert pg.evaluate("getComputedStyle(document.documentElement).scrollBehavior") == want, motion
        finally:
            ctx.close()


def test_card_stack_keeps_its_depth_while_it_fades_in(browser, server):
    """Seen in round 3: the stack faded in with an opacity on the stack itself. Opacity flattens a 3D space, so for the length
    of the fade the cards stood in the order of the HTML, the rear ones in front. The cards fade themselves now."""
    ctx, pg = _open(browser, server, 1440, 700, reduced_motion="no-preference")
    try:
        state = """() => { const d = document.querySelector('.deck'), cs = getComputedStyle(d);
            return { pre: d.classList.contains('reveal-pre'), shown: d.classList.contains('is-in'), deck: +cs.opacity, space: cs.transformStyle,
                     cards: [...d.querySelectorAll('.card')].map((c) => +getComputedStyle(c).opacity) }; }"""
        _poll(pg, f"(d) => d.classList.contains('reveal-pre') && ({AT_REST})(d)")    # the cards fade out in 0.4 s
        before = pg.evaluate(state)
        assert before["pre"] and not before["shown"], f"the stack is not below the fold in this window: {before}"
        assert before["deck"] == 1 and before["space"] == "preserve-3d" and before["cards"] == [0, 0, 0, 0], before
        pg.evaluate("() => document.querySelector('.deck').scrollIntoView({ block: 'center', behavior: 'instant' })")
        _poll(pg, "(d) => d.classList.contains('is-in')")
        during = pg.evaluate(state)
        assert during["shown"] and during["deck"] == 1, during                      # the stack itself never goes see-through
        _poll(pg, AT_REST)
        after = pg.evaluate(state)
        assert after["deck"] == 1 and after["cards"] == [1, 1, 1, 1], after        # see-through cards show the card behind them
    finally:
        ctx.close()
