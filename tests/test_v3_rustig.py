"""v3 "calmer and responsive" (21 December 2026): one hero composition, a deliberate version per width.

The composition lives in one coordinate system (design px of the 1024 mockup); each breakpoint only changes the crop
and what is visible:
  phone   < 600 px   Bucky, slab, B, two shards
  tablet  600-860    + sun, one cloud, castle, one island, one binary column
  wide    >= 861     the whole design
Pinned here: what is visible per width, no text or button over the art, Bucky stays on the slab and the slab stays in
the waves, image files large enough for retina screens, no CSS filters on the art, text of at least 12 px, the dark
red numbers, 44 px touch targets on a wide touch screen, the menu without JavaScript and the nav positions.

RUN:  python -m pytest tests/test_v3_rustig.py
"""
from __future__ import annotations

import functools
import http.server
import io
import json
import pathlib
import re
import threading
from urllib.parse import urlsplit

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
RENDERS = SITE / "v3" / "img" / "renders"
playwright_api = pytest.importorskip("playwright.sync_api")
PIL = pytest.importorskip("PIL.Image")
np = pytest.importorskip("numpy")

PHONE = [(360, 800), (390, 844), (430, 932), (599, 900)]
TABLET = [(600, 900), (768, 1024), (810, 1080), (834, 1194), (860, 1100)]
WIDE = [(861, 700), (1024, 768), (1024, 1366), (1080, 810), (1366, 1024), (1440, 900), (1920, 1080)]
ALL = PHONE + TABLET + WIDE

PHONE_LAYERS = {"b", "bucky", "slab", "slabf", "gem1", "gem2"}
TABLET_LAYERS = PHONE_LAYERS | {"glow", "sun", "cloud", "castle", "isle2", "bin2"}
WIDE_LAYERS = TABLET_LAYERS | {"cloud2", "isle1", "isle3", "bin1"}


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture(scope="module")
def server():
    handler = functools.partial(_Quiet, directory=str(SITE))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with playwright_api.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


def _open(browser, server, width, height, theme="licht", stats=False, **options):
    options.setdefault("reduced_motion", "reduce")
    ctx = browser.new_context(viewport={"width": width, "height": height}, **options)
    ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % theme)
    pg = ctx.new_page()

    def route(r):
        url = r.request.url
        if url.startswith(server):
            return r.continue_()
        if "api.buckybot.app" in url:
            cors = {"access-control-allow-origin": "*"}
            if stats and url.endswith("/api/site/stats"):
                body = json.dumps({"stats": {"servers": 1234, "members": 56789, "commands": 321}})
                return r.fulfill(status=200, body=body, content_type="application/json", headers=cors)
            return r.fulfill(status=401, body="{}", content_type="application/json", headers=cors)
        return r.abort()

    pg.route("**/*", route)
    pg.goto(server + "/v3/index.html?site=v3")
    pg.wait_for_timeout(600)
    return ctx, pg


def _ids(sizes):
    return [f"{w}x{h}" for w, h in sizes]


# ---------------------------------------------------------------- the composition

VISIBLE = """() => [...document.querySelectorAll('.stage .lay')]
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    .map((e) => [...e.classList].find((c) => c.startsWith('lay-')).slice(4))"""


@pytest.mark.parametrize("width,height", ALL, ids=_ids(ALL))
def test_visible_layers_per_width(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height)
    try:
        want = PHONE_LAYERS if width < 600 else TABLET_LAYERS if width <= 860 else WIDE_LAYERS
        assert set(pg.evaluate(VISIBLE)) == want
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", ALL, ids=_ids(ALL))
def test_no_text_or_button_over_the_art(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height)
    try:
        hits = pg.evaluate("""() => {
            const boxes = [];
            for (const sel of ['.eyebrow span', '.mega .m1', '.mega em', '.lead', '.ctas .btn']) {
                for (const el of document.querySelectorAll(sel)) {
                    if (el.matches('.btn')) { boxes.push([el.textContent.trim(), el.getBoundingClientRect()]); continue; }
                    const range = document.createRange(); range.selectNodeContents(el);
                    for (const r of range.getClientRects()) boxes.push([el.textContent.trim().slice(0, 20), r]);
                }
            }
            const art = [...document.querySelectorAll('.stage .lay')].filter((e) => !e.matches('.lay-glow') && e.getClientRects().length);
            const out = [];
            for (const [name, a] of boxes) for (const lay of art) {
                const b = lay.getBoundingClientRect();
                const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (w > 1 && h > 1) out.push(`${name} x ${lay.classList[1]} (${Math.round(w)}x${Math.round(h)})`);
            }
            // the filled waves must not run under a button either (the thin lines may)
            const paths = [...document.querySelectorAll('.wave-hero .w-front, .wave-hero .w-far, .wave-hero .w-ribbon')];
            for (const btn of document.querySelectorAll('.ctas .btn')) {
                const r = btn.getBoundingClientRect();
                for (const [fx, fy] of [[0.02, 0.98], [0.5, 0.98], [0.98, 0.98], [0.5, 0.5]]) {
                    for (const p of paths) {
                        const pt = new DOMPoint(r.left + r.width * fx, r.top + r.height * fy).matrixTransform(p.getScreenCTM().inverse());
                        if (p.isPointInFill(pt)) out.push(`${btn.textContent.trim()} x ${p.getAttribute('class')}`);
                    }
                }
            }
            return [...new Set(out)];
        }""")
        assert not hits, hits
    finally:
        ctx.close()


GEOMETRY = """() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const slab = box('.lay-slab'), bucky = box('.lay-bucky'), b = box('.lay-b');
    // is the foot of the slab inside a wave? points across the slab, just above where it has dissolved
    const paths = [...document.querySelectorAll('.wave-hero path:not(.w-lines)')];
    const covered = [0.15, 0.35, 0.55, 0.72].map((f) => paths.some((p) => {
        const pt = new DOMPoint(slab.left + slab.width * f, slab.top + slab.height * 0.90).matrixTransform(p.getScreenCTM().inverse());
        return p.isPointInFill(pt);
    }));
    return { buckyX: (bucky.left + bucky.width / 2 - slab.left) / slab.width,
             buckyY: (bucky.bottom - slab.top) / slab.height, buckyW: bucky.width / slab.width,
             bX: (b.left - slab.left) / slab.width, bY: (b.top - slab.top) / slab.height, covered };
}"""


@pytest.mark.parametrize("width,height", ALL, ids=_ids(ALL))
def test_slab_is_the_base_on_every_width(browser, server, width, height):
    """Same relation between slab, Bucky and B everywhere, and the slab stands in the waves (it floated on narrow screens)."""
    ctx, pg = _open(browser, server, width, height)
    try:
        g = pg.evaluate(GEOMETRY)
        assert g["buckyX"] == pytest.approx((508 + 116 - 462) / 316, abs=0.01), g
        assert g["buckyY"] == pytest.approx((399 - 335) / 165, abs=0.02), g
        assert g["buckyW"] == pytest.approx(232 / 316, abs=0.01), g
        assert g["bX"] == pytest.approx((660 - 462) / 316, abs=0.01), g
        assert g["bY"] == pytest.approx((64 - 335) / 165, abs=0.02), g
        assert all(g["covered"]), f"the slab floats above the waves: {g['covered']}"
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [430, 600, 640, 667, 700, 710, 810, 834, 861, 1080, 1366])
def test_no_horizontal_overflow_on_tablet_sizes(browser, server, width):
    ctx, pg = _open(browser, server, width, 900)
    try:
        sizes = pg.evaluate("[document.documentElement.scrollWidth, document.body.scrollWidth, document.documentElement.clientWidth]")
        assert sizes[0] == sizes[1] == sizes[2], sizes
    finally:
        ctx.close()


# ---------------------------------------------------------------- binary columns

def _ink(box, name):
    """the opaque pixels of a render as page coordinates (the image fills its box, object-fit: contain)"""
    alpha = np.asarray(PIL.open(RENDERS / f"{name}.avif").convert("RGBA").resize((max(1, round(box["w"])), max(1, round(box["h"])))).getchannel("A"))
    ys, xs = np.nonzero(alpha > 40)
    return xs + box["x"], ys + box["y"]


DIGIT_SIZES = [(600, 900), (810, 1080), (861, 700), (1024, 768), (1440, 900), (1920, 1080)]


@pytest.mark.parametrize("width,height", DIGIT_SIZES, ids=_ids(DIGIT_SIZES))
def test_binary_columns_stand_beside_the_shapes(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height)
    try:
        info = pg.evaluate("""() => {
            const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
            return { bins: [...document.querySelectorAll('.lay-bin1, .lay-bin2')].filter((e) => e.getClientRects().length).map(box),
                     shapes: ['b', 'castle', 'bucky'].map((n) => [n, box(document.querySelector('.lay-' + n + ' img'))]),
                     z: [...document.querySelectorAll('.lay-bin1, .lay-bin2, .lay-castle, .lay-bucky, .lay-b')].map((e) => [e.classList[1], +getComputedStyle(e).zIndex]) };
        }""")
        assert info["bins"]
        hits = []
        for name, box in info["shapes"]:
            xs, ys = _ink(box, name)
            for bin_ in info["bins"]:
                inside = (xs >= bin_["x"]) & (xs < bin_["x"] + bin_["w"]) & (ys >= bin_["y"]) & (ys < bin_["y"] + bin_["h"])
                if inside.sum():
                    hits.append(f"a binary column runs through {name} ({int(inside.sum())} px)")
        assert not hits, hits
        z = dict(info["z"])
        assert max(z["lay-bin1"], z["lay-bin2"]) < min(z["lay-castle"], z["lay-bucky"], z["lay-b"]), z
    finally:
        ctx.close()


def test_binary_digits_fade_and_differ_in_brightness(browser, server):
    ctx, pg = _open(browser, server, 1440, 900)
    try:
        mask = pg.evaluate("getComputedStyle(document.querySelector('.bin')).maskImage")
        assert mask.count("rgba(0, 0, 0, 0)") >= 2, f"no fade at both ends: {mask}"
        levels = pg.evaluate("new Set([...document.querySelectorAll('symbol[id^=bin] text')].map((t) => t.getAttribute('fill-opacity') || '1')).size")
        assert levels >= 5, f"all digits have the same brightness ({levels} level)"
    finally:
        ctx.close()


# ---------------------------------------------------------------- sharpness

ART_IMAGES = """async () => {
    document.querySelectorAll('.banner-art img').forEach((i) => { i.loading = 'eager'; });
    const shown = [...document.querySelectorAll('.stage picture:not(.sh) img, .banner-art picture:not(.sh) img')].filter((i) => i.getClientRects().length);
    await Promise.all(shown.map((i) => i.decode().catch(() => {})));
    return shown.map((i) => ({ src: i.currentSrc, css: i.offsetWidth }));
}"""

SHARP = [(360, 800, 3), (390, 844, 3), (430, 932, 3), (768, 1024, 2), (810, 1080, 2), (834, 1194, 2), (1024, 1366, 2),
         (1366, 1024, 2), (1440, 900, 2), (1920, 1080, 2)]


@pytest.mark.parametrize("width,height,dpr", SHARP, ids=[f"{w}@{d}" for w, _, d in SHARP])
def test_image_files_are_large_enough_for_the_screen(browser, server, width, height, dpr):
    """Every render is drawn from at least one file pixel per screen pixel: nothing is scaled up."""
    ctx, pg = _open(browser, server, width, height, device_scale_factor=dpr)
    try:
        small = []
        for im in pg.evaluate(ART_IMAGES):
            file_width = PIL.open(SITE / urlsplit(im["src"]).path.lstrip("/")).width
            if file_width < im["css"] * dpr - 1:
                small.append(f"{im['src'].rsplit('/', 1)[1]}: {file_width} px for {im['css']} css px at {dpr}x")
        assert not small, small
    finally:
        ctx.close()


def test_a_phone_gets_the_small_variant(browser, server):
    ctx, pg = _open(browser, server, 390, 844, device_scale_factor=2)
    try:
        names = [i["src"].rsplit("/", 1)[1] for i in pg.evaluate(ART_IMAGES)]
        assert "bucky-480.avif" in names and "b-600.avif" in names, names
    finally:
        ctx.close()


@pytest.mark.parametrize("name,width", [("b", 600), ("bucky", 480), ("castle", 400), ("isle", 200), ("slab", 560)])
def test_small_variants_show_the_same_picture_as_the_full_render(name, width):
    """A new render has to replace its variant too, or phones keep showing the old one."""
    full = PIL.open(RENDERS / f"{name}.avif").convert("RGBA")
    for ext in ("avif", "webp"):
        small = PIL.open(RENDERS / f"{name}-{width}.{ext}").convert("RGBA")
        assert small.width == width
        ref = full.convert("RGBa").resize(small.size, PIL.LANCZOS)
        diff = np.abs(np.asarray(ref, dtype=float) - np.asarray(small.convert("RGBa"), dtype=float)).mean()
        assert diff < 3.0, f"{name}-{width}.{ext} differs {diff:.1f} from {name}.avif"


@pytest.mark.parametrize("width", [390, 810, 1440])
def test_no_filters_or_frozen_layers_on_the_art(browser, server, width):
    ctx, pg = _open(browser, server, width, 900)
    try:
        bad = pg.evaluate("""() => [...document.querySelectorAll('.art, .art *, .banner-art, .banner-art *')].filter((e) => {
            const c = getComputedStyle(e);
            return c.filter !== 'none' || c.willChange !== 'auto';
        }).map((e) => `${e.tagName}.${e.getAttribute('class')}: ${getComputedStyle(e).filter} / ${getComputedStyle(e).willChange}`).slice(0, 8)""")
        assert not bad, bad
    finally:
        ctx.close()


# ---------------------------------------------------------------- text, colour, touch, navigation

SMALL_TEXT = """() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
        const node = walk.currentNode, el = node.parentElement;
        if (!node.textContent.trim() || !el || el.closest('svg, .sr-only, script, noscript, [hidden]') || !el.getClientRects().length) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < 11.99) out.push(`${size.toFixed(1)} ${node.textContent.trim().slice(0, 24)}`);
    }
    return out.slice(0, 8);
}"""


@pytest.mark.parametrize("width", [320, 360, 390, 768, 861, 1024, 1440])
def test_smallest_text_is_12_px(browser, server, width):
    ctx, pg = _open(browser, server, width, 900)
    try:
        assert not pg.evaluate(SMALL_TEXT)
    finally:
        ctx.close()


def _luminance(c):
    c = np.asarray(c, dtype=float) / 255.0
    c = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


@pytest.mark.parametrize("width", [390, 1440])
def test_dark_red_numbers_have_contrast(browser, server, width):
    ctx, pg = _open(browser, server, width, 900, theme="donker", stats=True, bypass_csp=True)
    try:
        pg.wait_for_selector(".stat dd")
        pg.evaluate("document.querySelectorAll('.reveal-pre').forEach((e) => e.classList.add('is-in'))")
        info = pg.evaluate("""() => [...document.querySelectorAll('.stat dd')].map((e) => {
            const r = e.getBoundingClientRect();
            return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, col: getComputedStyle(e).color };
        })""")
        pg.add_style_tag(content=".stat dd, .stat dd * { color: transparent !important; }")
        pg.wait_for_timeout(150)
        for box in info:
            png = pg.screenshot(full_page=True, clip={k: box[k] for k in ("x", "y", "width", "height")})
            back = _luminance(np.asarray(PIL.open(io.BytesIO(png)).convert("RGB")))
            front = _luminance([float(v) for v in re.findall(r"[\d.]+", box["col"])[:3]])
            worst = float(((np.maximum(back, front) + 0.05) / (np.minimum(back, front) + 0.05)).min())
            assert worst >= 3.5, f"{worst:.2f} at {width}"
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(861, 700), (932, 430), (1024, 768), (1024, 1366), (1366, 1024)],
                         ids=["861x700", "932x430", "1024x768", "1024x1366", "1366x1024"])
def test_touch_targets_on_a_wide_touch_screen(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height, has_touch=True, is_mobile=True)
    try:
        low = pg.evaluate("""[...document.querySelectorAll('.nav a[href], .nav button, .foot a[href], .hero a[href], .feat .btn, .banner .btn')].filter((e) => {
            const c = getComputedStyle(e);
            return c.display !== 'none' && c.visibility !== 'hidden' && e.getClientRects().length && !e.closest('[hidden]');
        }).map((e) => [(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24), e.offsetWidth, e.offsetHeight]).filter((x) => x[1] < 44 || x[2] < 44)""")
        assert not low, low
    finally:
        ctx.close()


@pytest.mark.parametrize("width,height", [(861, 700), (1024, 768), (1366, 1024)], ids=["861x700", "1024x768", "1366x1024"])
def test_card_titles_do_not_run_into_each_other_on_touch(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height, has_touch=True, is_mobile=True, bypass_csp=True)
    try:
        boxes = pg.evaluate("""() => {
            document.querySelectorAll('.reveal-pre').forEach((e) => e.classList.remove('reveal-pre'));
            return [...document.querySelectorAll('.card .card-t')].map((t) => {
                const range = document.createRange(); range.selectNodeContents(t);
                const r = range.getBoundingClientRect();
                return [t.textContent.trim(), r.left, r.right, r.top, r.bottom];
            });
        }""")
        hits = [f"{a[0]} x {b[0]}" for i, a in enumerate(boxes) for b in boxes[i + 1:]
                if min(a[2], b[2]) - max(a[1], b[1]) > -3 and min(a[4], b[4]) - max(a[3], b[3]) > 0]
        assert len(boxes) == 4 and not hits, hits
    finally:
        ctx.close()


def test_menu_is_reachable_without_javascript(browser, server):
    ctx, pg = _open(browser, server, 390, 844, java_script_enabled=False)
    try:
        for name in ("Features", "Arcade", "Organisations", "Community", "Log in"):
            assert pg.locator("#nav-menu a", has_text=name).first.is_visible(), name
        assert not pg.locator(".nav-toggle").is_visible(), "a Menu button that does nothing"
        assert pg.evaluate("document.documentElement.scrollWidth") == 390
    finally:
        ctx.close()


def test_nav_links_stand_where_the_design_has_them(browser, server):
    """Signed out, on 1024: all four links (Arcade too) within 8 px of the mockup."""
    ctx, pg = _open(browser, server, 1024, 768)
    try:
        links = pg.evaluate("""[...document.querySelectorAll('.nav-links li:not([hidden]) a')].map((a) =>
            [a.firstChild.textContent.trim(), Math.round(a.getBoundingClientRect().left)])""")
        assert [n for n, _ in links] == ["Features", "Arcade", "Organisations", "Community"]
        for (name, x), design in zip(links, (299, 390, 472, 593)):
            assert abs(x - design) <= 8, f"{name} at {x}, design {design}"
    finally:
        ctx.close()


def test_feature_cards_match_the_corners_of_the_design(browser, server):
    """Deck-local corners measured in the mockup, 1024 wide; the fit leaves at most 12 px (the fourth card was 27 px off)."""
    design = {0: {"tl": (64, 47.5), "tr": (262.5, 11), "br": (220, 262.5), "bl": (10, 246)}, 1: {"tr": (376, 25), "br": (334, 247.5)},
              2: {"tr": (481, 40), "br": (442.5, 236)}, 3: {"tr": (570, 61), "br": (540, 216)}}
    ctx, pg = _open(browser, server, 1024, 768, bypass_csp=True)
    try:
        got = pg.evaluate("""() => {
            document.querySelectorAll('.reveal-pre').forEach((e) => { e.classList.remove('reveal-pre'); });
            const deck = document.querySelector('.deck').getBoundingClientRect();
            return [...document.querySelectorAll('.card')].map((card) => {
                const out = {};
                for (const [name, x, y] of [['tl', 0, 0], ['tr', 100, 0], ['br', 100, 100], ['bl', 0, 100]]) {
                    const dot = document.createElement('i');
                    dot.style.cssText = `position:absolute;left:${x}%;top:${y}%;width:0;height:0`;
                    card.append(dot);
                    const r = dot.getBoundingClientRect();
                    out[name] = [r.left - deck.left, r.top - deck.top];
                    dot.remove();
                }
                return out;
            });
        }""")
        off = {f"card {i} {n}": round(((got[i][n][0] - x) ** 2 + (got[i][n][1] - y) ** 2) ** 0.5, 1)
               for i, corners in design.items() for n, (x, y) in corners.items()}
        assert max(off.values()) <= 13, off
    finally:
        ctx.close()


# ---------------------------------------------------------------- below the hero (repairs after the review of 21 December)

TOUCH_FIXED_SECTIONS = [(861, 700), (896, 414), (900, 1440), (915, 412), (920, 700), (932, 430), (1024, 768)]


@pytest.mark.parametrize("width,height", TOUCH_FIXED_SECTIONS, ids=_ids(TOUCH_FIXED_SECTIONS))
def test_buttons_above_and_in_the_banner_keep_their_room_on_touch(browser, server, width, height):
    """44 px buttons in sections of a fixed height: the banner lay over "Explore all features" from 861 to 920."""
    ctx, pg = _open(browser, server, width, height, has_touch=True, is_mobile=True)
    try:
        m = pg.evaluate("""() => {
            const el = (s) => document.querySelector(s), box = (s) => el(s).getBoundingClientRect();
            return { coarse: matchMedia('(pointer: coarse)').matches,
                     gap: box('.banner').top - box('.feat .btn').bottom, featH: el('.feat .btn').offsetHeight,
                     foot: box('.banner').bottom - box('.banner .btn').bottom, addH: el('.banner .btn').offsetHeight };
        }""")
        assert m["coarse"], "not a touch context"
        assert m["gap"] >= 8, f"'Explore all features' runs into the banner: {m}"
        assert m["foot"] >= 8, f"'Add to Discord' sits on the bottom edge of the banner: {m}"
        assert m["featH"] >= 44 and m["addH"] >= 44, m
    finally:
        ctx.close()


NARROW_BANNER = [(360, 800), (390, 844), (430, 932), (599, 900), (600, 900), (768, 1024), (860, 1100)]


@pytest.mark.parametrize("width,height", NARROW_BANNER, ids=_ids(NARROW_BANNER))
def test_bucky_in_the_narrow_banner_is_whole_and_grounded(browser, server, width, height):
    """The art box was 7 px too short (a flat cut under Bucky) and nothing stood under him."""
    ctx, pg = _open(browser, server, width, height)
    try:
        m = pg.evaluate("""async () => {
            const img = document.querySelector('.b-bucky img');
            img.loading = 'eager';
            await img.decode();
            document.querySelector('.banner').scrollIntoView({ block: 'center', behavior: 'instant' });
            const a = document.querySelector('.banner-art').getBoundingClientRect(), b = img.getBoundingClientRect();
            return { top: b.top - a.top, bottom: a.bottom - b.bottom, left: b.left - a.left, right: a.right - b.right,
                     h: b.height, mid: b.left + b.width / 2, foot: b.bottom };
        }""")
        # the breathing animation stretches him 2.2% upwards from his feet
        assert m["top"] >= m["h"] * 0.022 and m["bottom"] >= 0 and m["left"] >= 0 and m["right"] >= 0, f"Bucky is cut off: {m}"
        # something under him: the strip right below changes when Bucky's group (with his shadow or block) is hidden
        clip = {"x": m["mid"] - 40, "y": m["foot"] + 1, "width": 80, "height": 6}

        def strip():
            return np.asarray(PIL.open(io.BytesIO(pg.screenshot(clip=clip))).convert("RGB"), dtype=float)

        pg.wait_for_timeout(150)
        with_bucky = strip()
        pg.evaluate("document.querySelector('.b-bucky').style.visibility = 'hidden'")
        difference = float(np.abs(with_bucky - strip()).mean())
        assert difference >= 8, f"nothing under Bucky, he floats ({difference:.1f})"
    finally:
        ctx.close()


# the cards are measured flat: their 3D tilt would turn every box into a much larger one
FLAT_CARD = """(i) => {
    document.querySelectorAll('.reveal-pre').forEach((e) => e.classList.remove('reveal-pre'));
    const cards = [...document.querySelectorAll('.deck .card')];
    cards.forEach((c, n) => { c.classList.toggle('is-active', n === i); c.style.setProperty('transform', 'none', 'important'); });
    const card = cards[i];
    const box = (r) => [r.left, r.top, r.right, r.bottom];
    const lines = (sel) => { const range = document.createRange(); range.selectNodeContents(card.querySelector(sel)); return [...range.getClientRects()].map(box); };
    const icon = card.querySelector('.card-ic');
    const stroke = parseFloat(getComputedStyle(icon).strokeWidth) * icon.getBoundingClientRect().height / 48;
    return { title: lines('.card-t'), text: card.matches('.card--d0') ? lines('.card-d') : [], go: box(card.querySelector('.go').getBoundingClientRect()),
             card: box(card.getBoundingClientRect()), ink: Math.max(...[...icon.children].map((c) => c.getBoundingClientRect().bottom)) + stroke / 2 };
}"""


def _touches(a, b, gap=2):
    return min(a[2], b[2]) - max(a[0], b[0]) > -gap and min(a[3], b[3]) - max(a[1], b[1]) > -gap


@pytest.mark.parametrize("width", [861, 870, 885, 900, 940, 980, 1024, 1440])
def test_security_card_text_stays_clear_of_the_arrow(browser, server, width):
    """From 861 to about 885 px the 12 px floor pushed the text onto a third line, into the arrow button."""
    ctx, pg = _open(browser, server, width, 900)
    try:
        m = pg.evaluate(FLAT_CARD, 0)
        lines = m["title"] + m["text"]
        assert m["text"] and not [r for r in lines if _touches(r, m["go"])], f"text runs into the arrow: {m}"
        assert all(r[2] <= m["card"][2] - 2 and r[3] <= m["card"][3] - 2 for r in lines), f"text leaves the card: {m}"
    finally:
        ctx.close()


@pytest.mark.parametrize("touch", [False, True], ids=["mouse", "touch"])
@pytest.mark.parametrize("width", [861, 1024, 1440])
def test_active_card_title_stays_below_its_icon(browser, server, width, touch):
    """On hover or keyboard focus the title of Organisations and Community ran through the pictogram."""
    ctx, pg = _open(browser, server, width, 900, has_touch=touch, is_mobile=touch)
    try:
        bad = []
        for i, name in enumerate(["Security", "Arcade", "Organisations", "Community"]):
            m = pg.evaluate(FLAT_CARD, i)
            top = min(r[1] for r in m["title"])
            if top < m["ink"]:
                bad.append(f"{name}: title {m['ink'] - top:.0f} px into the icon")
            if any(_touches(r, m["go"]) for r in m["title"]):
                bad.append(f"{name}: title runs into the arrow")
            if any(r[2] > m["card"][2] - 2 or r[3] > m["card"][3] - 2 for r in m["title"]):
                bad.append(f"{name}: title leaves the card")
        assert not bad, bad
    finally:
        ctx.close()


# ---------------------------------------------------------------- the waves and two hiccups

# The test drives the animation frames itself, so a slow frame falls exactly where it wants it.
OWN_CLOCK = """(() => {
    const queue = []; let now = 0;
    window.requestAnimationFrame = (f) => queue.push(f);
    window.requestIdleCallback = (f) => setTimeout(f, 0);
    window.__run = (n, gap = 17) => { for (let i = 0; i < n; i++) { now += gap; for (const f of queue.splice(0)) f(now); } };
    const shape = () => document.querySelector('.wave-hero .w-front').getAttribute('d');
    window.__moves = () => { const before = shape(); window.__run(30); return shape() !== before; };
    // one frame that arrives 70 ms late, right after a redraw of the waves
    window.__hiccup = () => { const before = shape(); for (let i = 0; i < 20 && shape() === before; i++) window.__run(1); window.__run(1, 70); };
})()"""


def _waves_after(browser, server, steps):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
    try:
        pg.add_init_script(OWN_CLOCK)
        pg.goto(server + "/v3/index.html?site=v3")
        pg.wait_for_timeout(800)
        return pg.evaluate("() => { %s; return window.__moves(); }" % steps)
    finally:
        ctx.close()


def test_two_hiccups_later_on_do_not_stop_the_waves(browser, server):
    """Two late frames, seconds after the start, stopped the waves for good on a fast computer."""
    assert _waves_after(browser, server, "__run(300); if (!__moves()) throw new Error('never moved'); __hiccup(); __hiccup()")


def test_two_slow_redraws_at_the_start_still_stop_the_waves(browser, server):
    assert not _waves_after(browser, server, "__run(10); __hiccup(); __hiccup()")


def test_a_device_that_stays_slow_later_on_still_stops_the_waves(browser, server):
    assert not _waves_after(browser, server, "__run(300); __run(12, 60)")


# ---------------------------------------------------------------- the hero buttons on touch

@pytest.mark.parametrize("width,height", [(861, 700), (900, 1440), (1024, 768)], ids=["861x700", "900x1440", "1024x768"])
def test_the_waves_do_not_paint_over_the_hero_button_on_touch(browser, server, width, height):
    """The 44 px button reaches into the waves, which were drawn over it: its lower part was gone."""
    ctx, pg = _open(browser, server, width, height, has_touch=True, is_mobile=True)
    try:
        r = pg.evaluate("(() => { const r = document.querySelector('.ctas .btn-red').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()")
        clip = {"x": r[0] + 10, "y": r[1] + 2, "width": r[2] - 20, "height": r[3] - 4}

        def shot():
            return np.asarray(PIL.open(io.BytesIO(pg.screenshot(clip=clip))).convert("RGB"), dtype=float)

        with_waves = shot()
        pg.evaluate("document.querySelector('.wave-hero').style.visibility = 'hidden'")
        worst = float(np.abs(with_waves - shot()).max())
        assert worst <= 6, f"the waves change the button by {worst:.0f} levels"
    finally:
        ctx.close()
