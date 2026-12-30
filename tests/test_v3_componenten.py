"""The shared v3 components (step 2a), in a real browser, on tests/v3_componenten.html.

Pinned here:
  * header and footer of every v3 page are the same markup as on the homepage (there is no build step, so the
    copies are kept equal by this test);
  * every control is at least 44 px high (and the icon buttons 44 wide), on 320, 390, 768 and 1440;
  * no sideways scrolling on those widths;
  * every focused control shows the focus ring;
  * text reaches 4.5:1 (large text 3:1) against the pixels behind it, light and dark;
  * user menu, dialog and toast behave: Escape, focus back, click outside, live regions;
  * names go in as text; a new tab is announced and has rel="noopener";
  * no CSP violation and nothing fetched from outside.

RUN:  python -m pytest tests/test_v3_componenten.py
"""
from __future__ import annotations

import io
import pathlib
import re

import pytest

from test_v3_rustig import SITE, browser, server  # noqa: F401  (fixtures)

Image = pytest.importorskip("PIL.Image")
np = pytest.importorskip("numpy")

PAGE = "/tests/v3_componenten.html"
WIDTHS = [(320, 700), (390, 844), (768, 1024), (1440, 900)]


def _open(browser, server, width=1440, height=900, theme="licht", errors=None, outside=None, **options):
    options.setdefault("reduced_motion", "reduce")
    ctx = browser.new_context(viewport={"width": width, "height": height}, **options)
    ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % theme)
    ctx.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', "
                        "(e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));")
    pg = ctx.new_page()

    def route(r):
        url = r.request.url
        if url.startswith(server):
            return r.continue_()
        if "api.buckybot.app" in url:
            return r.fulfill(status=401, body="{}", content_type="application/json",
                             headers={"access-control-allow-origin": server, "access-control-allow-credentials": "true"})
        if outside is not None:
            outside.append(url)
        return r.abort()

    pg.route("**/*", route)
    if errors is not None:
        pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(server + PAGE)
    pg.wait_for_function("document.querySelector('.ui-usermenu-panel').hidden === true")
    pg.evaluate("document.fonts.ready")
    return ctx, pg


# ---- shared header and footer ------------------------------------------------
def _part(html: str, pattern: str) -> str:
    m = re.search(pattern, html, re.S)
    assert m, pattern
    return re.sub(r"\s+", " ", m.group(0))


def test_header_and_footer_are_the_same_on_every_v3_page():
    home = (SITE / "v3" / "index.html").read_text(encoding="utf-8")
    pages = [p for p in (SITE / "v3").glob("*.html") if p.name != "index.html"]
    pages.append(SITE / "tests" / "v3_componenten.html")
    # The signed-in pages (step 2b) have their own app header: Dashboard, Arcade and My Cards, with the user menu.
    # Their footer is the shared one. From every page below the homepage, the brand and "Features" point back to it,
    # and a link to the page itself is marked as the current page.
    app_pages = {"dashboard.html"}
    for pattern in (r'<header class="nav" data-nav>.*?</header>', r'<footer class="foot">.*?</footer>'):
        for page in pages:
            if page.name in app_pages and pattern.startswith("<header"):
                continue
            part = _part(page.read_text(encoding="utf-8"), pattern)
            if page.parent.name == "tests":          # one folder over: its links to v3 pages spell out the folder
                part = part.replace('href="../v3/', 'href="')
            if page.parent.name == "v3":
                assert 'href="#features"' not in part, f"{page.name}: a dead anchor"
                assert 'href="#top"' not in part or 'id="top"' in page.read_text(encoding="utf-8"), f"{page.name}: no #top"
                if pattern.startswith("<header") and page.name != "dashboard.html":
                    assert '<a class="brand" href="./"' in part, f"{page.name}: the brand does not lead home"
                for target in re.findall(r'href="([^"]*)" aria-current="page"', part):
                    assert target == page.name, f"{page.name}: marks {target} as the current page"
                part = (part.replace('href="./#features"', 'href="#features"')
                        .replace('<a class="brand" href="./"', '<a class="brand" href="#top"')
                        .replace(' aria-current="page"', ""))
            assert part == _part(home, pattern), f"{page.name}: {pattern}"


def test_a_link_to_a_new_tab_says_so_and_has_noopener():
    pages = sorted((SITE / "v3").glob("*.html")) + [SITE / "tests" / "v3_componenten.html"]
    for page in pages:
        for link in re.findall(r"<a\s[^>]*target=\"_blank\"[^>]*>.*?</a>", page.read_text(encoding="utf-8"), re.S):
            assert re.search(r'rel="[^"]*noopener', link), f"{page.name}: no noopener: {link[:90]}"
            assert "new tab" in link, f"{page.name}: the new tab is not announced: {link[:90]}"


def test_no_outside_requests_no_csp_violations_no_errors(browser, server):
    errors, outside = [], []
    ctx, pg = _open(browser, server, errors=errors, outside=outside)
    try:
        pg.wait_for_timeout(300)
        assert pg.evaluate("window.__csp") == []
        assert errors == [] and outside == [], (errors, outside)
    finally:
        ctx.close()


# ---- size, overflow, focus -----------------------------------------------------
_TOO_SMALL = """[...document.querySelectorAll('main a[href], main button, main input, main select, dialog button')]
  .filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'inline' && !e.closest('[hidden]'))
  .map((e) => { const t = e.matches('input[type=checkbox]') ? e.closest('label') : e; const r = t.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height), (e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 40)]; })
  .filter((x) => x[1] < 44 || x[0] < 44)"""


@pytest.mark.parametrize("width,height", WIDTHS, ids=[f"{w}" for w, _ in WIDTHS])
def test_controls_are_44px_and_nothing_scrolls_sideways(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height)
    try:
        assert pg.evaluate(_TOO_SMALL) == []
        assert pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)") == width
    finally:
        ctx.close()


def test_every_control_shows_the_focus_ring(browser, server):
    ctx, pg = _open(browser, server, 1440, 900)
    try:
        pg.focus(".ui-row button")
        pg.keyboard.press("Shift+Tab")
        seen, without = 0, []
        for _ in range(40):
            pg.keyboard.press("Tab")
            info = pg.evaluate("""(() => { const e = document.activeElement;
                if (!e || !e.closest('main')) return null;
                const boxes = [e, e.closest('.ui-search')].filter(Boolean);
                const ring = boxes.some((b) => { const c = getComputedStyle(b); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2; });
                return { ring, what: (e.textContent || e.id || e.tagName).trim().slice(0, 30) }; })()""")
            if info:
                seen += 1
                if not info["ring"]:
                    without.append(info["what"])
        assert seen >= 15, f"only {seen} controls reached"
        assert not without, without
    finally:
        ctx.close()


# ---- contrast from real pixels ---------------------------------------------------
def _lum(c):
    c = np.asarray(c, dtype=float) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return c @ np.array([0.2126, 0.7152, 0.0722])


_TEXTS = """(() => { const out = [];
  const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, el = node.parentElement;
    if (!node.textContent.trim() || el.closest('.sr-only, [hidden], option, [disabled]')) continue;
    const r = document.createRange(); r.selectNodeContents(node);
    const c = getComputedStyle(el);
    for (const q of r.getClientRects()) {
      if (q.width < 2 || q.height < 2) continue;
      out.push({ x: q.left + scrollX, y: q.top + scrollY, w: q.width, h: q.height, colour: c.color,
                 large: parseFloat(c.fontSize) >= 24 || (parseFloat(c.fontSize) >= 18.66 && +c.fontWeight >= 700),
                 what: node.textContent.trim().slice(0, 40) });
    }
  }
  return out; })()"""

#: Takes the letters away and leaves the backgrounds.
_HIDE_TEXT = "* { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; } " \
             "::placeholder { color: transparent !important; }"


@pytest.mark.parametrize("width,height", [(390, 844), (1440, 900)], ids=["390", "1440"])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_text_contrast_on_real_pixels(browser, server, theme, width, height):
    ctx, pg = _open(browser, server, width, height, theme=theme, bypass_csp=True)
    try:
        texts = pg.evaluate(_TEXTS)
        assert len(texts) > 40, len(texts)
        pg.add_style_tag(content=_HIDE_TEXT)
        shot = np.asarray(Image.open(io.BytesIO(pg.screenshot(full_page=True, animations="disabled"))).convert("RGB"))
        low = []
        for t in texts:
            rgb = [float(x) for x in re.findall(r"[\d.]+", t["colour"])[:3]]
            box = shot[int(t["y"]):int(t["y"] + t["h"]) + 1, int(t["x"]):int(t["x"] + t["w"]) + 1].reshape(-1, 3)
            if not len(box):
                continue
            fg, bg = _lum(rgb), _lum(box)
            ratio = (np.maximum(fg, bg) + 0.05) / (np.minimum(fg, bg) + 0.05)
            worst = float(np.percentile(ratio, 5))      # not one stray border pixel
            if worst < (3.0 if t["large"] else 4.5):
                low.append((t["what"], round(worst, 2), t["colour"]))
        assert not low, low
    finally:
        ctx.close()


# ---- behaviour -------------------------------------------------------------------
def test_user_menu_opens_closes_and_returns_the_focus(browser, server):
    ctx, pg = _open(browser, server, 390, 844)
    try:
        button = ".ui-usermenu-btn"
        pg.click(button)
        assert pg.get_attribute(button, "aria-expanded") == "true"
        assert pg.is_visible(".ui-usermenu-panel")
        pg.keyboard.press("Tab")
        pg.keyboard.press("Escape")
        assert pg.get_attribute(button, "aria-expanded") == "false"
        assert pg.evaluate("document.activeElement.classList.contains('ui-usermenu-btn')")
        pg.click(button)
        pg.click("#h-profile")
        assert not pg.is_visible(".ui-usermenu-panel")
        # widening with the menu open loses no focus
        pg.click(button)
        pg.focus(".ui-usermenu-panel a")
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.wait_for_timeout(200)
        assert pg.evaluate("document.activeElement.textContent.trim()") == "My cards"
    finally:
        ctx.close()


_OUTSIDE = """(() => { const max = document.documentElement.clientWidth;
  return [...document.querySelectorAll('.ui-usermenu-panel, .ui-usermenu-panel a, .ui-usermenu-panel button')]
    .map((e) => { const r = e.getBoundingClientRect(); return [e.textContent.trim().slice(0, 20), Math.round(r.left), Math.round(r.right), max]; })
    .filter((x) => x[1] < 0 || x[2] > max); })()"""


@pytest.mark.parametrize("width,height", WIDTHS, ids=[f"{w}" for w, _ in WIDTHS])
def test_user_menu_panel_is_inside_the_window(browser, server, width, height):
    ctx, pg = _open(browser, server, width, height)
    try:
        pg.click(".ui-usermenu-btn")
        assert pg.evaluate(_OUTSIDE) == []
        assert pg.evaluate("document.documentElement.scrollWidth") == width
    finally:
        ctx.close()


@pytest.mark.parametrize("push", ["0 auto 0 0", "0 0 0 auto", "0 auto"], ids=["left", "right", "middle"])
def test_user_menu_panel_fits_wherever_the_button_is(browser, server, push):
    """A short name makes a narrow button; in the middle of 320 px neither side alignment fits the panel."""
    ctx, pg = _open(browser, server, 320, 700, bypass_csp=True)
    try:
        pg.evaluate("document.querySelector('.ui-usermenu-btn').lastChild.textContent = 'al'")
        pg.add_style_tag(content=".v3 .ui-usermenu { display: block; width: max-content; margin: %s; }" % push)
        pg.click(".ui-usermenu-btn")
        assert pg.evaluate(_OUTSIDE) == []
    finally:
        ctx.close()


def test_an_open_user_menu_stays_inside_when_the_window_narrows(browser, server):
    ctx, pg = _open(browser, server, 1440, 900)
    try:
        pg.click(".ui-usermenu-btn")
        pg.set_viewport_size({"width": 320, "height": 700})
        pg.wait_for_timeout(200)
        assert pg.is_visible(".ui-usermenu-panel")
        assert pg.evaluate(_OUTSIDE) == []
    finally:
        ctx.close()


@pytest.mark.parametrize("key,presses", [("Tab", 3), ("Shift+Tab", 1)])
def test_tabbing_out_of_the_user_menu_closes_it(browser, server, key, presses):
    ctx, pg = _open(browser, server, 390, 844)
    try:
        pg.focus(".ui-usermenu-btn")
        pg.keyboard.press("Enter")
        for _ in range(presses):
            pg.keyboard.press(key)
        assert not pg.is_visible(".ui-usermenu-panel")
        assert pg.get_attribute(".ui-usermenu-btn", "aria-expanded") == "false"
    finally:
        ctx.close()


def test_the_user_menu_stays_open_when_the_focus_goes_nowhere_or_up(browser, server):
    """Safari does not focus a clicked button or link: the focus then leaves for nothing, or for an ancestor."""
    ctx, pg = _open(browser, server, 390, 844)
    try:
        pg.focus(".ui-usermenu-btn")
        pg.keyboard.press("Enter")
        pg.evaluate("document.activeElement.blur()")
        assert pg.is_visible(".ui-usermenu-panel")
        pg.focus(".ui-usermenu-btn")
        pg.evaluate("const m = document.querySelector('main'); m.tabIndex = -1; m.focus()")
        assert pg.is_visible(".ui-usermenu-panel")
    finally:
        ctx.close()


def test_dialog_takes_the_focus_and_gives_it_back(browser, server):
    ctx, pg = _open(browser, server)
    try:
        opener = "[data-dialog-open]"
        pg.focus(opener)
        pg.keyboard.press("Enter")
        assert pg.evaluate("document.querySelector('#demo-dialog').open")
        assert pg.evaluate("!!document.activeElement.closest('dialog')")
        pg.keyboard.press("Escape")
        assert not pg.evaluate("document.querySelector('#demo-dialog').open")
        assert pg.evaluate("document.activeElement.matches('[data-dialog-open]')")
        pg.keyboard.press("Enter")
        pg.click("[data-dialog-close]")
        assert pg.evaluate("document.activeElement.matches('[data-dialog-open]')")
    finally:
        ctx.close()


def test_toasts_use_the_ready_live_regions_and_names_stay_text(browser, server):
    ctx, pg = _open(browser, server)
    try:
        assert pg.evaluate("document.querySelector('[data-toasts]').childElementCount") == 0
        pg.evaluate("""async () => { const m = await import('/v3/js/v3-componenten.js');
            window.__t = m.toast; m.toast('<img src=x onerror=alert(1)> updated');
            m.toast('Could not update', { error: true, action: { label: 'Retry', run: () => { window.__ran = true; } } }); }""")
        assert pg.inner_text("[data-toasts] span") == "<img src=x onerror=alert(1)> updated"
        assert pg.evaluate("document.querySelectorAll('[data-toasts] img').length") == 0
        assert pg.inner_text("[data-alerts] span") == "Could not update"
        pg.click("[data-alerts] button:has-text('Retry')")
        assert pg.evaluate("window.__ran") is True
        assert pg.evaluate("document.querySelector('[data-alerts]').childElementCount") == 0
    finally:
        ctx.close()


def test_a_toast_without_an_action_leaves_after_six_seconds(browser, server):
    ctx, pg = _open(browser, server)
    try:
        pg.clock.install()
        pg.reload()
        pg.wait_for_function("document.querySelector('.ui-usermenu-panel').hidden === true")
        pg.evaluate("""async () => { const m = await import('/v3/js/v3-componenten.js');
            m.toast('Saved'); m.toast('Failed', { action: { label: 'Retry', run() {} } }); }""")
        pg.clock.fast_forward(5500)
        assert pg.evaluate("document.querySelectorAll('.ui-toast').length") == 2
        pg.clock.fast_forward(1000)
        assert pg.evaluate("[...document.querySelectorAll('.ui-toast span')].map((e) => e.textContent)") == ["Failed"]
    finally:
        ctx.close()


_TOAST = """async (label) => { const m = await import('/v3/js/v3-componenten.js'); m.toast(label); }"""


@pytest.mark.parametrize("how", ["Enter", "click"])
def test_dismissing_a_toast_gives_the_focus_back(browser, server, how):
    ctx, pg = _open(browser, server)
    try:
        pg.evaluate(_TOAST, "Saved")
        pg.focus("[data-dialog-open]")
        pg.focus("[data-toasts] button")
        if how == "Enter":
            pg.keyboard.press("Enter")
        else:
            pg.click("[data-toasts] button")
        assert pg.evaluate("document.querySelectorAll('.ui-toast').length") == 0
        assert pg.evaluate("document.activeElement.matches('[data-dialog-open]')")
    finally:
        ctx.close()


def test_dismissing_a_toast_with_nothing_to_return_to_keeps_the_focus_in_the_page(browser, server):
    ctx, pg = _open(browser, server)
    try:
        pg.evaluate(_TOAST, "Saved")
        pg.focus("[data-toasts] button")
        pg.keyboard.press("Enter")
        assert pg.evaluate("document.activeElement.tagName") == "MAIN"
        assert pg.evaluate("window.scrollY") == 0
        pg.focus("[data-dialog-open]")
        assert pg.evaluate("document.querySelector('main').getAttribute('tabindex')") is None
    finally:
        ctx.close()


@pytest.mark.parametrize("hold", ["hover", "focus"])
def test_a_toast_stays_while_it_is_hovered_or_has_the_focus(browser, server, hold):
    ctx, pg = _open(browser, server)
    try:
        pg.clock.install()
        pg.reload()
        pg.wait_for_function("document.querySelector('.ui-usermenu-panel').hidden === true")
        pg.evaluate(_TOAST, "Saved")
        if hold == "hover":
            pg.hover("[data-toasts] .ui-toast")
        else:
            pg.focus("[data-toasts] button")
        pg.clock.fast_forward(20000)
        assert pg.evaluate("document.querySelectorAll('.ui-toast').length") == 1
        if hold == "hover":
            pg.mouse.move(0, 0)
        else:
            pg.evaluate("document.activeElement.blur()")
        pg.clock.fast_forward(5500)
        assert pg.evaluate("document.querySelectorAll('.ui-toast').length") == 1
        pg.clock.fast_forward(1000)
        assert pg.evaluate("document.querySelectorAll('.ui-toast').length") == 0
    finally:
        ctx.close()


def test_table_stacks_on_a_phone_with_labels(browser, server):
    ctx, pg = _open(browser, server, 390, 844)
    try:
        assert pg.evaluate("getComputedStyle(document.querySelector('.ui-table td')).display") == "block"
        assert pg.evaluate("getComputedStyle(document.querySelector('.ui-table td'), '::before').content") == '"Free: "'
        assert pg.evaluate("document.querySelectorAll('.ui-table thead th[scope=col]').length") == 3
    finally:
        ctx.close()


def test_reduced_motion_stops_the_skeleton(browser, server):
    ctx, pg = _open(browser, server)
    try:
        assert pg.evaluate("getComputedStyle(document.querySelector('.ui-skeleton')).animationName") == "none"
        assert pg.evaluate("document.querySelector('.ui-skeleton').getBoundingClientRect().height") >= 72
        assert pg.evaluate("getComputedStyle(document.querySelector('.ui-skeleton')).transitionDuration") == "0s"
    finally:
        ctx.close()
