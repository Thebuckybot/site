"""v3 against the design, second comparison (22 December 2026): the seven middle findings and the small ones.

  M1  the hero waves run on as waves beside the design area (they ended in a straight line on 768, 810 and 1920)
  M2  the crown of Bucky is one smooth curve and does not touch the top of the file
  M3  no pale streak over his belly: he only gets darker towards the slab
  M4  the slab is a picture with depth, and its bright edge is one line
  M5  the cards have the tilt of the design, a glass edge and, in the dark theme, no double panes
  M6  the wave in the banner has a glowing streak over three layers
  M7  on a tablet Bucky stands beside the banner text and the footer has four columns

RUN:  python -m pytest tests/test_v3_design_gap.py
"""
from __future__ import annotations

import io
import json
import re
import shutil
import subprocess

import pytest

from test_v3_rustig import RENDERS, SITE, _open, browser, server  # noqa: F401  (fixtures)

Image = pytest.importorskip("PIL.Image")
np = pytest.importorskip("numpy")

NODE = shutil.which("node")
GOLVEN_JS = SITE / "v3" / "js" / "golven.js"


# ---------------------------------------------------------------- M1: the waves

def path_points(d, steps=8):
    """Points along the first run (left to right) of a path with M, L and C commands."""
    out, pos = [], None
    for cmd, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        n = [float(v) for v in re.findall(r"-?[\d.]+", args)]
        if cmd in "ML":
            pos = (n[0], n[1])
            new = [pos]
        elif cmd == "C":
            new = []
            for i in range(0, len(n), 6):
                (x0, y0), (x1, y1, x2, y2, x3, y3) = pos, n[i:i + 6]
                for k in range(1, steps + 1):
                    u = k / steps
                    a, b, c, e = (1 - u) ** 3, 3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u, u ** 3
                    new.append((a * x0 + b * x1 + c * x2 + e * x3, a * y0 + b * y1 + c * y2 + e * y3))
                pos = (x3, y3)
        else:
            break
        for p in new:
            if out and p[0] <= out[-1][0]:
                return out          # the way back along the lower edge
            out.append(p)
    return out


def _waves(name, t, steps=8):
    script = "import(process.argv[1]).then((m) => console.log(JSON.stringify(m.golfPaden('%s', %s))));" % (name, t)
    res = subprocess.run([NODE, "-e", script, GOLVEN_JS.as_uri()], capture_output=True, text=True, check=True, timeout=30)
    return {k: np.array(path_points(d, steps)) for k, d in json.loads(res.stdout).items() if k != "lines"}


@pytest.mark.skipif(NODE is None, reason="Node is missing")
@pytest.mark.parametrize("t", [0, 7.3, 31])
def test_hero_waves_keep_waving_beside_the_design_area(t):
    paths = _waves("hero", t)
    for name, x0, x1 in (("front", 1024, 1740), ("far", 1024, 1740), ("back", 1024, 1740), ("pale", -716, 0)):
        p = paths[name]
        assert p[0][0] <= x0 and p[-1][0] >= x1, f"{name} stops at {p[0][0]} to {p[-1][0]}"
        x = np.arange(x0, x1, 4.0)
        y = np.interp(x, p[:, 0], p[:, 1])
        flat = min(float(np.ptp(y[i:i + 40])) for i in range(0, len(y) - 40, 5))      # any stretch of 160 design px
        assert flat > 2.5, f"{name} runs flat beside the design area ({flat:.1f} px in 160)"


@pytest.mark.skipif(NODE is None, reason="Node is missing")
@pytest.mark.parametrize("name,height", [("hero", 180), ("stats", 160), ("foot", 64)], ids=["hero", "stats", "foot"])
def test_wave_edges_are_curves_without_corners(name, height):
    """The edges were straight pieces of 12 design px, with a kink where the design area ends."""
    # finely sampled: a curve spreads its turn over many small steps, a kink stays one jump
    for layer, p in _waves(name, 0, steps=40).items():
        p = p[p[:, 1] <= height]            # some hills start below the drawing
        angle = np.degrees(np.arctan2(np.diff(p[:, 1]), np.diff(p[:, 0])))
        turn = np.abs(np.diff(angle))
        assert float(turn.max()) < 4, f"{name} {layer} has a corner of {turn.max():.0f} degrees at x {p[int(turn.argmax()) + 1][0]:.0f}"


def _top_of_red(pg, dpr=1):
    """y of the highest wave-red pixel per column in the lowest part of the hero, in css px"""
    box = pg.evaluate("(() => { const r = document.querySelector('.wave-hero').getBoundingClientRect(); return [r.top + scrollY, r.height]; })()")
    w = pg.viewport_size["width"]
    # hide the art: only the waves count
    pg.add_style_tag(content=".v3 .art, .v3 .hero-copy { visibility: hidden !important; }")
    a = np.asarray(Image.open(io.BytesIO(pg.screenshot(full_page=True, clip={"x": 0, "y": box[0], "width": w, "height": box[1]}))).convert("RGB")).astype(int)
    red = (a[..., 0] > 170) & (a[..., 1] < 75)
    return np.where(red.any(0), red.argmax(0), -1), box[1] / 180


@pytest.mark.parametrize("width,height", [(768, 1024), (810, 1080), (860, 1100), (1440, 900), (1920, 1080), (2560, 1440)])
def test_the_red_waves_do_not_end_in_a_straight_line(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height, bypass_csp=True)
    try:
        y, unit = _top_of_red(pg)
        run = 1
        while run < width and y[-1 - run] == y[-1]:
            run += 1
        assert y[-1] >= 0, "no red wave at the right edge"
        # 14 design px: about what the top or the bottom of a real wave stays on one pixel row
        assert run <= 14 * unit + 8, f"the wave is flat over the last {run} px"
    finally:
        ctx.close()


# ---------------------------------------------------------------- M2: the crown of Bucky

@pytest.mark.parametrize("name", ["bucky.avif", "bucky.webp", "bucky.png", "bucky-480.avif", "bucky-480.webp"])
def test_the_outline_of_bucky_is_one_smooth_curve_inside_the_file(name):
    im = Image.open(RENDERS / name).convert("RGBA")
    a = np.asarray(im)[..., 3].astype(float)
    scale = im.width / 900
    ys, xs = np.nonzero(a > 40)
    room = [ys.min(), xs.min(), a.shape[0] - 1 - ys.max(), a.shape[1] - 1 - xs.max()]
    assert min(room) >= 2 * scale, f"{name}: Bucky touches the edge of the file (top, left, bottom, right: {room})"
    # height of the crown per column, to a fraction of a pixel, against a parabola through 90 px around it
    first = (a > 128).argmax(0)
    cols = np.arange(int(230 * scale), int(700 * scale))
    top = np.array([y - (a[y, x] - 128) / max(a[y, x] - a[y - 1, x], 1) for x, y in zip(cols, first[cols])])
    half, worst = int(45 * scale), 0.0
    for i in range(half, len(cols) - half, 3):
        u = np.arange(-half, half + 1)
        worst = max(worst, float(np.abs(np.polyval(np.polyfit(u, top[i - half:i + half + 1], 2), u) - top[i - half:i + half + 1]).max()))
    assert worst < 1.3 * max(scale, .7), f"{name}: the crown is bumpy, {worst:.1f} px off a smooth curve"


# ---------------------------------------------------------------- M3: his belly

@pytest.mark.parametrize("width,height", [(390, 844), (1440, 900)])
def test_the_shade_on_bucky_only_darkens(browser, server, width, height):
    """A pale band (meant as bounced light) lay across his belly and read as a smear."""
    ctx, pg = _open(browser, server, width, height, bypass_csp=True)
    try:
        pg.wait_for_function("document.querySelector('.sh-hero').classList.contains('is-masked')")
        box = pg.evaluate("(() => { const r = document.querySelector('.lay-bucky').getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()")

        def shot():
            return np.asarray(Image.open(io.BytesIO(pg.screenshot(full_page=True, clip=box))).convert("RGB")).astype(int)

        shaded = shot()
        pg.add_style_tag(content=".v3 .sh-hero { visibility: hidden !important; }")
        lighter = (shaded - shot()).max()
        assert lighter <= 3, f"the shade makes Bucky lighter by {lighter} of 255"
    finally:
        ctx.close()


# ---------------------------------------------------------------- M4: the slab

@pytest.mark.parametrize("width,height,dpr", [(390, 844, 3), (810, 1080, 2), (1440, 900, 1)])
def test_the_slab_is_one_picture_in_both_layers(browser, server, width, height, dpr):
    """Behind and in front of Bucky the same file, so one request and one bright edge that lines up."""
    ctx, pg = _open(browser, server, width, height, device_scale_factor=dpr)
    try:
        slabs = pg.evaluate("""async () => Promise.all([...document.querySelectorAll('.lay-slab, .lay-slabf')].map(async (l) => {
            const img = l.querySelector('img'), slot = l.querySelector('.slot');
            if (!img) return null;
            await img.decode();
            const r = img.getBoundingClientRect(), b = l.getBoundingClientRect();
            return { src: img.currentSrc.split('/').pop(), svg: getComputedStyle(l.querySelector('.fallback')).display, failed: slot.classList.contains('no-img'),
                     x: (r.left - b.left) / b.width, y: (r.top - b.top) / b.height, w: r.width / b.width, h: r.height / b.height };
        }))""")
        assert len(slabs) == 2 and all(slabs), "the slab is still drawn in SVG"
        assert slabs[0] == slabs[1], slabs
        assert slabs[0]["svg"] == "none" and not slabs[0]["failed"], slabs
        # the file has 8 design px of room around the slab for the glints
        assert abs(slabs[0]["w"] - 332 / 316) < .005 and abs(slabs[0]["x"] + 8 / 316) < .005 and abs(slabs[0]["h"] - 181 / 165) < .01, slabs
    finally:
        ctx.close()


# ---------------------------------------------------------------- M5: the cards

CARD_CORNERS = """() => {
    document.querySelectorAll('.reveal-pre').forEach((e) => e.classList.remove('reveal-pre'));
    const deck = document.querySelector('.deck').getBoundingClientRect();
    return [...document.querySelectorAll('.card')].map((card) => ['0 0', '100 0', '100 100', '0 100'].map((at) => {
        const [x, y] = at.split(' '), dot = document.createElement('i');
        dot.style.cssText = `position:absolute;left:${x}%;top:${y}%;width:0;height:0`;
        card.append(dot);
        const r = dot.getBoundingClientRect();
        dot.remove();
        return [r.left - deck.left, r.top - deck.top];
    }));
}"""


def test_the_cards_tilt_like_the_design(browser, server):
    """The top edge of the front card climbed 5 degrees; the design has 10 to 11, and each card behind it a little less."""
    ctx, pg = _open(browser, server, 1024, 768, bypass_csp=True)
    try:
        # the pane lies inside the rim, so the edge of the glass shows on the right and at the bottom
        rim = pg.evaluate("[...document.querySelectorAll('.card')].map((c) => ['.g-fill', '.g-red'].map((s) => { const e = c.querySelector(s), g = c.querySelector('.glass'); return [g.offsetWidth - e.offsetLeft - e.offsetWidth, g.offsetHeight - e.offsetTop - e.offsetHeight]; })).flat()")
        assert all(right >= 5 and bottom >= 2 for right, bottom in rim), f"no glass rim: {rim}"
        cards = np.array(pg.evaluate(CARD_CORNERS))
        rise = [float(np.degrees(np.arctan2(c[0][1] - c[1][1], c[1][0] - c[0][0]))) for c in cards]
        drop = [float(np.degrees(np.arctan2(c[2][1] - c[3][1], c[2][0] - c[3][0]))) for c in cards]
        assert 9.5 <= rise[0] <= 11.5, f"front card, top edge: {rise}"
        assert 3 <= drop[0] <= 6, f"front card, bottom edge: {drop}"
        assert all(5 <= r <= 11 for r in rise[1:]), rise
    finally:
        ctx.close()


@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_no_card_shows_through_the_one_in_front(browser, server, theme):
    """In the dark theme the cards behind showed up as a second pane inside the card in front of them."""
    ctx, pg = _open(browser, server, 1440, 900, theme=theme, bypass_csp=True)
    try:
        corners = np.array(pg.evaluate(CARD_CORNERS))
        box = pg.evaluate("(() => { const r = document.querySelector('.deck').getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()")

        def shot():
            return np.asarray(Image.open(io.BytesIO(pg.screenshot(full_page=True, clip=box))).convert("RGB")).astype(int)

        whole = shot()
        for back in (2, 3):
            pg.add_style_tag(content=".v3 .card--d%d { visibility: hidden !important; }" % back)
            # inside the card in front of it, to the left of its own right edge
            front = corners[back - 1]
            x0, x1 = int(corners[back][0][0]) + 12, int(min(front[1][0], front[2][0])) - 16
            y0, y1 = int(corners[back][:, 1].min()) + 40, int(corners[back][:, 1].max()) - 40
            seen = np.abs(whole - shot())[y0:y1, x0:x1].max()
            assert seen <= 16, f"card {back + 1} shows through card {back} ({theme}): {seen} of 255"
            pg.add_style_tag(content=".v3 .card--d%d { visibility: visible !important; }" % back)
    finally:
        ctx.close()


# ---------------------------------------------------------------- M6: the wave in the banner

@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_the_banner_has_a_glowing_streak_over_three_layers(browser, server, theme):
    ctx, pg = _open(browser, server, 1440, 900, theme=theme, bypass_csp=True)
    try:
        pg.add_style_tag(content=".v3 .reveal-pre { opacity: 1 !important; transform: none !important; }")
        box = pg.evaluate("(() => { const r = document.querySelector('.banner').getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()")
        a = np.asarray(Image.open(io.BytesIO(pg.screenshot(full_page=True, clip=box))).convert("RGB")).astype(int)
        h, w = a.shape[:2]

        def at(x, y):
            return a[int(y * h) - 1:int(y * h) + 2, int(x * w) - 1:int(x * w) + 2].reshape(-1, 3).mean(0)

        # the streak is nearly white, and the light falls upwards from it
        for x in (.78, .84):
            col = a[:, int(x * w)]
            y = int(col[int(.2 * h):int(.9 * h), 1].argmax()) + int(.2 * h)
            assert col[y, 1] >= 200, f"no bright streak at {x}: {col[y]}"
            near, far = col[y - int(.05 * h)], col[int(.06 * h)]
            assert near[1] - far[1] >= 25, f"no glow above the streak at {x}: {near} against {far}"
        # right: the light band, the dark hill in front of it and the darkest one in the corner
        band, hill, foot, corner = at(.96, .3), at(.96, .42), at(.96, .69), at(.96, .84)
        assert band[0] - hill[0] >= 50 and foot[0] - corner[0] >= 35, [list(map(round, c)) for c in (band, hill, foot, corner)]
    finally:
        ctx.close()


# ---------------------------------------------------------------- M7: the tablet

@pytest.mark.parametrize("width,height,touch", [(600, 960, True), (768, 1024, False), (810, 1080, True), (860, 1100, False)])
def test_on_a_tablet_the_banner_and_the_footer_stay_low(browser, server, width, height, touch):
    """The phone layout ran up to 860 px: a banner of 518 px and a footer of 668 px, against 284 and 287 in the design."""
    ctx, pg = _open(browser, server, width, height, has_touch=touch, is_mobile=touch)
    try:
        m = pg.evaluate("""() => {
            const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, h: r.height }; };
            const q = (s) => box(document.querySelector(s));
            const lines = (s) => { const g = document.createRange(); g.selectNodeContents(document.querySelector(s)); return new Set([...g.getClientRects()].map((r) => Math.round(r.top))).size; };
            return { banner: q('.banner'), foot: q('.foot'), bucky: q('.b-bucky'), title: q('.banner h2'), add: q('.banner .btn'), lines: lines('.banner h2'),
                     cols: [...document.querySelectorAll('.fgrid > *')].map(box),
                     low: [...document.querySelectorAll('.foot a[href], .banner .btn')].filter((e) => e.getClientRects().length && !e.closest('[hidden]')).map((e) => e.offsetHeight) };
        }""")
        assert m["banner"]["h"] <= 290 and m["foot"]["h"] <= 400, m
        assert m["bucky"]["r"] <= m["title"]["l"] and m["lines"] == 2, "Bucky does not stand beside the text"
        assert m["banner"]["b"] - m["add"]["b"] >= 12 and m["title"]["t"] - m["banner"]["t"] >= 12, m
        cols = m["cols"]
        assert len(cols) == 4 and all(a["r"] <= b["l"] + 1 and abs(a["t"] - b["t"]) <= 1 for a, b in zip(cols, cols[1:])), cols
        assert min(m["low"]) >= (44 if touch else 24), m["low"]
    finally:
        ctx.close()


# ---------------------------------------------------------------- small: the logo

@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_the_holes_of_the_logo_are_empty(browser, server, theme):
    """The shade over the logo ran across the lower hole of the B as a grey patch."""
    ctx, pg = _open(browser, server, 1440, 900, theme=theme, device_scale_factor=4, bypass_csp=True)
    try:
        box = pg.evaluate("(() => { const r = document.querySelector('.brand-mark').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()")
        a = np.asarray(Image.open(io.BytesIO(pg.screenshot(clip=box))).convert("RGB")).astype(int)
        # the drawing (200 x 260) fits inside the box, centred
        k = min(a.shape[1] / 200, a.shape[0] / 260)
        x0, y0 = (a.shape[1] - 200 * k) / 2, (a.shape[0] - 260 * k) / 2
        ground = a[2, 2]
        for x, y in ((74, 72), (120, 80), (74, 160), (90, 185), (135, 170)):
            seen = a[int(y0 + y * k), int(x0 + x * k)]
            assert np.abs(seen - ground).max() <= 3, f"the hole at {x},{y} is {seen}, the ground {ground} ({theme})"
    finally:
        ctx.close()


def test_the_foot_of_the_slab_fades_without_stripes(browser, server):
    """Four veils of 24 percent each stood as four stripes over the foot of the slab; every step is a tenth now."""
    ctx, pg = _open(browser, server, 1440, 900, device_scale_factor=4, bypass_csp=True)
    try:
        # only the ribbon, white on black: the brightness is its cover
        pg.add_style_tag(content=".v3 .art, .v3 .hero-copy { visibility: hidden !important; } .v3 .hero, html, body { background: #000 !important; }"
                                 ".v3 .wave-hero path:not([class*=veil]):not(.w-ribbon) { visibility: hidden !important; } .v3 .wave-hero [id^=lint] { fill: #fff !important; }")
        box = pg.evaluate("(() => { const r = document.querySelector('.wave-hero').getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width / 1024]; })()")
        shot = pg.screenshot(full_page=True, clip={"x": box[0] + 560 * box[2], "y": box[1] + 70 * box[2], "width": 4, "height": 40 * box[2]})
        col = np.asarray(Image.open(io.BytesIO(shot)).convert("L")).astype(int)[:, 4]
        assert col[0] <= 3 and col.max() >= 250, "the ribbon is not in view"
        jump = int(np.abs(col[3:] - col[:-3]).max())       # over three quarters of a css px, so an anti-aliased step counts whole
        assert jump <= 40, f"a step of {jump} of 255 in the soft edge of the ribbon"
    finally:
        ctx.close()


# ---------------------------------------------------------------- the owner's rule: no em dashes

def test_the_page_has_no_em_dashes():
    """Also not in titles, labels and texts set from JavaScript."""
    for path in sorted((SITE / "v3").rglob("*")):
        if path.suffix in (".html", ".js", ".css", ".json"):
            text = path.read_text(encoding="utf-8")
            assert not re.search("\u2014|&mdash;|&#8212;|&#x2014;", text, re.I), f"em dash in {path.relative_to(SITE)}"
