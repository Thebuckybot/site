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
    assert [c for c in ("w-pale", "w-back", "w-far", "w-ribbon", "w-lines", "w-front") if f'class="{c}"' in block] == \
        ["w-pale", "w-back", "w-far", "w-ribbon", "w-lines", "w-front"]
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
