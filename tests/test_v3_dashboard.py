"""v3/dashboard.html, "Choose a server." (step 2b), in a real browser with a mocked API.

Pinned here:
  * the states: loading, 0, 1, 6, 7 and 40 servers, a 500 and a dead network (with and without an old list), 401;
  * refresh asks ?refresh=1, cannot be hammered and keeps the focus;
  * search, count and "No matches"; a click on a card remembers the server and opens the Server Center;
  * names stay text, a bad icon value becomes initials;
  * the badge: premium tier, else organisation rank, else nothing;
  * 44 px, no sideways scrolling, text contrast, no CSP violation, nothing from outside;
  * the version switch: dashboard.html goes on to v3 under v3 only, and v3/dashboard.html goes back under v2.

RUN:  python -m pytest tests/test_v3_dashboard.py
"""
from __future__ import annotations

import gzip
import io
import json
import re
import time
from urllib.parse import parse_qs, urlsplit

import pytest

from test_v3_componenten import _HIDE_TEXT, _TEXTS, _lum
from test_v3_rustig import SITE, browser, server  # noqa: F401  (fixtures)

Image = pytest.importorskip("PIL.Image")
np = pytest.importorskip("numpy")

PAGE = "/v3/dashboard.html?site=v3"
API = "https://api.buckybot.app"
WIDTHS = [(320, 700), (390, 844), (768, 1024), (1440, 900)]


def guilds(n):
    return [{"id": str(1000 + i), "name": f"Server {i:02d}", "icon": None} for i in range(n)]


USER = {"id": "42", "username": "example.user", "discriminator": "0", "avatar": None}


class Fake:
    """The API of one tab. Every answer can be changed while the page runs."""

    def __init__(self, server, n=3):
        self.server = server
        self.me = (200, {"logged_in": True, "user": USER, "guilds": guilds(n)})
        self.premium = (200, {"signed_in": True, "available": True, "tier": None, "waiting": 0})
        self.org = (200, {"available": True, "viewer": None, "org": None})
        self.flag = True
        self.hold = False          # keep /api/me unanswered (the loading state)
        self.held = []
        self.requests = []         # every API request: (method, path, query)
        self.outside = []

    def route(self, r):
        url = r.request.url
        if url.startswith(self.server):
            return r.continue_()
        parts = urlsplit(url)
        if parts.hostname == "cdn.discordapp.com":
            return r.fulfill(status=200, content_type="image/webp",
                             body=(SITE / "v3" / "img" / "bucky-mark-96.webp").read_bytes())
        if parts.hostname != "api.buckybot.app":
            self.outside.append(url)
            return r.abort()
        self.requests.append((r.request.method, parts.path, parts.query))
        if parts.path == "/login":
            return r.fulfill(status=200, content_type="text/html", body="<title>login</title>")
        if parts.path == "/api/me":
            if self.hold:
                self.held.append(r)
                return None
            return self.answer(r, self.me)
        if parts.path == "/api/premium/me":
            return self.answer(r, self.premium)
        if parts.path == "/api/org/me":
            return self.answer(r, self.org)
        if parts.path == "/api/site/features":
            return self.answer(r, (200, {"features": {"kaart_editor": self.flag}, "site": {"version": "v2"}}))
        if parts.path == "/logout":
            return self.answer(r, (200, {"success": True}))
        return r.abort()

    def answer(self, r, what):
        cors = {"access-control-allow-origin": self.server, "access-control-allow-credentials": "true",
                "access-control-allow-headers": "content-type"}
        if what == "network":
            return r.abort()
        status, body = what
        return r.fulfill(status=status, body=json.dumps(body), content_type="application/json", headers=cors)

    def paths(self, path):
        return [q for _, p, q in self.requests if p == path]


@pytest.fixture
def opened(browser, server):
    contexts = []

    def make(width=1440, height=900, n=3, theme="licht", fake=None, url=PAGE, ready=True, **options):
        options.setdefault("reduced_motion", "reduce")
        ctx = browser.new_context(viewport={"width": width, "height": height}, **options)
        contexts.append(ctx)
        ctx.add_init_script("localStorage.setItem('bucky_thema', '%s')" % theme)
        ctx.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', "
                            "(e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));")
        fake = fake or Fake(server, n)
        pg = ctx.new_page()
        pg.errors = []
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        pg.route("**/*", fake.route)
        pg.goto(server + url)
        if ready:
            _loaded(pg)
        return pg, fake

    yield make
    for ctx in contexts:
        ctx.close()


def _loaded(pg):
    pg.wait_for_function("document.querySelector('[data-profile-name]') && "
                         "document.querySelector('[data-profile-name]').textContent !== 'Loading...' && "
                         "document.querySelector('[data-skeleton]').hidden")


def _until(pg, condition, what, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if condition():
            return
        pg.wait_for_timeout(50)
    raise AssertionError(what)


def _names(pg):
    return pg.locator("[data-list] li:visible .ui-card-title").all_inner_texts()


# ---- states ------------------------------------------------------------------------
@pytest.mark.parametrize("n,search", [(1, False), (6, False), (7, True), (40, True)])
def test_the_list_and_the_search_field(opened, n, search):
    pg, _ = opened(n=n)
    assert pg.locator("[data-list] li").count() == n
    assert pg.is_visible("[data-search]") is search
    assert pg.inner_text("[data-count]") == (f"{n} servers" if search else "")
    assert pg.is_hidden("[data-empty]") and pg.is_hidden("[data-error]")
    assert pg.errors == []


def test_no_servers_explains_why_and_offers_the_next_step(opened):
    pg, _ = opened(n=0)
    assert pg.is_visible("[data-empty]")
    text = pg.inner_text("[data-empty]")
    assert "Administrator" in text and "Manage Server" not in text
    assert pg.is_visible("[data-empty] a:has-text('Invite Bucky')")
    assert pg.is_visible("[data-empty] button:has-text('Refresh')")


def test_while_loading_there_is_a_skeleton(opened, server):
    fake = Fake(server)
    fake.hold = True
    pg, _ = opened(fake=fake, ready=False)
    pg.wait_for_selector("[data-skeleton] .ui-skeleton")
    assert pg.inner_text("[data-count]") == "Loading servers..."
    _until(pg, lambda: fake.held, "no /api/me")
    fake.answer(fake.held.pop(), fake.me)
    _loaded(pg)
    assert pg.locator("[data-list] li").count() == 3


@pytest.mark.parametrize("answer", [(500, {}), "network"], ids=["500", "network"])
def test_a_failure_without_an_old_list_offers_a_retry(opened, server, answer):
    fake = Fake(server)
    fake.me = answer
    pg, _ = opened(fake=fake, ready=False)
    pg.wait_for_selector("[data-error]:visible")
    assert "Could not load your servers." in pg.inner_text("[data-error]")
    assert pg.url.endswith("/v3/dashboard.html?site=v3")          # not thrown out to the homepage
    assert pg.is_hidden("[data-skeleton]") and pg.is_hidden("[data-empty]")
    fake.me = (200, {"logged_in": True, "user": USER, "guilds": guilds(2)})
    pg.click("[data-retry]")
    _until(pg, lambda: pg.locator("[data-list] li").count() == 2, "retry did not fill the list")
    assert pg.is_hidden("[data-error]")


def test_a_failed_refresh_keeps_the_old_list(opened):
    pg, fake = opened(n=3)
    fake.me = (500, {})
    pg.click("[data-refresh]")
    pg.wait_for_selector("[data-error]:visible")
    assert pg.locator("[data-list] li").count() == 3
    assert "from before" in pg.inner_text("[data-error]")
    assert "Couldn't update" in pg.inner_text("[data-alerts]")


@pytest.mark.parametrize("answer", [(401, {"logged_in": False}), (200, {"logged_in": False})], ids=["401", "flag"])
def test_without_a_session_to_the_login_and_back_to_the_entry_page(opened, server, answer):
    fake = Fake(server)
    fake.me = answer
    pg, _ = opened(fake=fake, ready=False)
    _until(pg, lambda: pg.url.startswith(API + "/login"), "no login")
    assert parse_qs(urlsplit(pg.url).query)["redirect"] == ["dashboard.html"]


# ---- refresh -----------------------------------------------------------------------
def test_refresh_asks_the_backend_once_and_keeps_the_focus(opened):
    pg, fake = opened(n=3)
    fake.me = (200, {"logged_in": True, "user": USER, "guilds": guilds(4)})
    pg.focus("[data-refresh]")
    pg.keyboard.press("Enter")
    pg.keyboard.press("Enter")
    pg.keyboard.press("Enter")
    _until(pg, lambda: pg.locator("[data-list] li").count() == 4, "not refreshed")
    assert [q for q in fake.paths("/api/me") if q] == ["refresh=1"]
    assert pg.evaluate("document.activeElement.hasAttribute('data-refresh')")
    assert "Servers updated" in pg.inner_text("[data-toasts]")


def test_a_redraw_keeps_the_focus_on_the_same_server(opened):
    pg, fake = opened(n=3)
    pg.focus("[data-guild='1001']")
    fake.me = (200, {"logged_in": True, "user": USER, "guilds": guilds(5)})
    pg.evaluate("new BroadcastChannel('bucky-guilds').postMessage({type: 'me', payload: {logged_in: true, "
                "user: %s, guilds: %s}})" % (json.dumps(USER), json.dumps(guilds(5))))
    _until(pg, lambda: pg.locator("[data-list] li").count() == 5, "broadcast not applied")
    assert pg.evaluate("document.activeElement.dataset.guild") == "1001"


# ---- search and cards --------------------------------------------------------------
def test_filter_count_and_no_matches(opened):
    pg, _ = opened(n=12)
    pg.fill("[data-filter]", "server 1")
    assert _names(pg) == ["Server 10", "Server 11"]
    assert pg.inner_text("[data-count]") == "2 servers"
    pg.fill("[data-filter]", "nothing like it")
    assert _names(pg) == [] and pg.inner_text("[data-count]") == "No matches"
    assert pg.evaluate("document.activeElement.matches('[data-filter]')")
    pg.fill("[data-filter]", "")
    assert len(_names(pg)) == 12


def test_a_card_is_one_link_that_remembers_the_server(opened, server):
    pg, _ = opened(n=3)
    assert pg.locator("[data-list] li a").count() == 3
    pg.click("[data-guild='1001']")
    pg.wait_for_url("**/server.html?guild_id=1001")
    stored = json.loads(pg.evaluate("localStorage.getItem('bucky_active_guild')"))
    assert stored == {"id": "1001", "name": "Server 01", "icon": None}


def test_names_stay_text_and_a_bad_icon_becomes_initials(opened, server):
    fake = Fake(server)
    fake.me = (200, {"logged_in": True, "user": dict(USER, username="<img src=x onerror=alert(1)>"), "guilds": [
        {"id": "1", "name": "<img src=x onerror=alert(1)>", "icon": "../../evil"},
        {"id": "2", "name": "Real Icon", "icon": "abcdef0123456789"}]})
    pg, _ = opened(fake=fake)
    assert "<img src=x onerror=alert(1)>" in _names(pg)
    assert pg.inner_text("[data-profile-name]") == "<img src=x onerror=alert(1)>"
    assert pg.locator("[data-list] img[src='x']").count() == 0
    assert pg.inner_text("[data-guild='1'] .ui-avatar") != ""
    assert pg.get_attribute("[data-guild='2'] img", "src").startswith("https://cdn.discordapp.com/icons/2/")


# ---- the profile card --------------------------------------------------------------
@pytest.mark.parametrize("premium,org,badge,name", [
    ({"tier": {"name": "Elite"}}, {"viewer": {"rank": "officer"}, "org": {"name": "Null Division"}}, "Elite", ""),
    ({"tier": None}, {"viewer": {"rank": "officer"}, "org": {"name": "Null Division"}}, "Officer", "Null Division"),
    ({"tier": None}, {"viewer": None, "org": None}, "", ""),
    ((500, {}), (500, {}), "", ""),
], ids=["premium", "organisation", "neither", "errors"])
def test_the_badge_is_only_what_is_real(opened, server, premium, org, badge, name):
    fake = Fake(server)
    fake.premium = premium if isinstance(premium, tuple) else (200, dict(premium, signed_in=True))
    fake.org = org if isinstance(org, tuple) else (200, org)
    pg, _ = opened(fake=fake)
    _until(pg, lambda: fake.paths("/api/premium/me"), "no premium request")
    pg.wait_for_timeout(300)
    assert pg.locator("[data-profile-badge]").is_visible() is bool(badge)
    if badge:
        assert pg.inner_text("[data-profile-badge]") == badge
    assert pg.locator("[data-profile-org]").is_visible() is bool(name)
    assert "Benefactor" not in pg.inner_text("main")


@pytest.mark.parametrize("width", [320, 390, 861, 900, 1100, 1440])
def test_an_ordinary_username_stays_on_one_line(opened, width):
    pg, _ = opened(width, 900)
    pg.evaluate("document.fonts.ready")
    lines = pg.evaluate("""(() => { const r = document.createRange();
        r.selectNodeContents(document.querySelector('[data-profile-name]'));
        return r.getClientRects().length; })()""")
    assert lines == 1


@pytest.mark.parametrize("flag", [True, False], ids=["on", "off"])
def test_the_card_editor_links_follow_the_flag(opened, server, flag):
    fake = Fake(server)
    fake.flag = flag
    pg, _ = opened(fake=fake)
    _until(pg, lambda: fake.paths("/api/site/features"), "no features request")
    pg.wait_for_timeout(300)
    assert pg.is_visible(".nav-links [data-kaart-ingang]") is flag
    assert pg.is_visible(".dash-profile-go") is flag


def test_logout_posts_and_leaves(opened, server):
    pg, fake = opened()
    pg.click("[data-user-button]")
    pg.click("[data-logout]")
    pg.wait_for_url(server + "/**")
    _until(pg, lambda: "/dashboard" not in pg.url, "still on the dashboard")
    assert ("POST", "/logout", "") in fake.requests


# ---- size, contrast, safety ----------------------------------------------------------
_TOO_SMALL = """[...document.querySelectorAll('header a[href], header button, main a[href], main button, main input')]
  .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]'))
  .filter((e) => !e.matches('.brand') || innerWidth < 861)
  .map((e) => { const t = e.matches('input') ? e.closest('label') : e; const r = t.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height), (e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 40)]; })
  .filter((x) => x[1] < 44 || x[0] < 44)"""


@pytest.mark.parametrize("width,height", WIDTHS, ids=[f"{w}" for w, _ in WIDTHS])
def test_controls_are_44px_and_nothing_scrolls_sideways(opened, width, height):
    pg, _ = opened(width, height, n=9)
    assert pg.evaluate(_TOO_SMALL) == []
    assert pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)") == width
    pg.click("[data-user-button]")
    assert pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)") == width


@pytest.mark.parametrize("width", [320, 390, 768, 1024, 1440, 1920])
def test_the_art_covers_no_text(opened, width):
    pg, _ = opened(width, 900, n=3)
    hit = pg.evaluate("""(() => { const art = [...document.querySelectorAll('.dash-art img, .dash-gem')]
        .map((e) => e.getBoundingClientRect());
      const range = document.createRange(), out = [];
      for (const el of document.querySelectorAll('header .brand, header button, .dash-hero-copy > *')) {
        range.selectNodeContents(el);
        for (const t of range.getClientRects()) for (const a of art)
          if (t.right > a.left && t.left < a.right && t.bottom > a.top && t.top < a.bottom) out.push(el.textContent.trim().slice(0, 30));
      }
      return out; })()""")
    assert hit == []


@pytest.mark.parametrize("width,height", [(390, 844), (1440, 900)], ids=["390", "1440"])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_text_contrast_on_real_pixels(opened, theme, width, height):
    pg, _ = opened(width, height, n=9, theme=theme, bypass_csp=True)
    pg.evaluate("document.fonts.ready")
    pg.wait_for_timeout(300)
    texts = pg.evaluate(_TEXTS)
    assert len(texts) > 20, len(texts)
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
        worst = float(np.percentile(ratio, 5))
        if worst < (3.0 if t["large"] else 4.5):
            low.append((t["what"], round(worst, 2), t["colour"]))
    assert not low, low


def test_no_outside_requests_no_csp_violations_no_errors(opened):
    pg, fake = opened(n=9)
    pg.wait_for_timeout(400)
    assert pg.evaluate("window.__csp") == []
    assert pg.errors == [] and fake.outside == [], (pg.errors, fake.outside)
    # one request for the list: the header does not ask a second time
    assert len(fake.paths("/api/me")) == 1


def test_without_javascript_it_says_so(opened):
    pg, _ = opened(java_script_enabled=False, ready=False)
    assert "needs JavaScript" in pg.inner_text("main")
    assert pg.is_hidden(".dash-profile") and pg.is_hidden("[data-refresh]")


def test_the_page_stays_small():
    for name in ("v3/css/v3-dashboard.css", "v3/js/dashboard.js"):
        assert len(gzip.compress((SITE / name).read_bytes())) < 8 * 1024, name


# ---- the version switch ----------------------------------------------------------------
def test_the_entry_page_goes_on_to_v3_under_v3_only(opened, server):
    pg, _ = opened(url="/dashboard.html?site=v3", ready=False)
    pg.wait_for_url("**/v3/dashboard.html?site=v3")


def test_v3_dashboard_goes_back_under_v2(opened, server):
    pg, _ = opened(url="/v3/dashboard.html?site=v2", ready=False)
    pg.wait_for_url("**/dashboard.html?site=v2")
    assert "/v3/" not in pg.url


def test_the_entry_page_stays_under_v2_with_a_silent_backend(browser, server):
    """No cached choice and no API answer: site-version.json decides and the old dashboard is shown."""
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    try:
        pg = ctx.new_page()
        held = []
        pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith(server) else held.append(r))
        pg.goto(server + "/dashboard.html", wait_until="commit")
        pg.wait_for_selector("main.picker", state="visible", timeout=8000)
        pg.wait_for_timeout(1600)
        assert pg.url.endswith("/dashboard.html")
    finally:
        ctx.close()
