"""v3/dashboard.html, "Choose a server." (step 2b), in a real browser with a mocked API.

Pinned here:
  * the states: loading, 0, 1, 6, 7 and 40 servers, a 500 and a dead network (with and without an old list), 401;
  * refresh asks ?refresh=1, cannot be hammered and keeps the focus;
  * search, count and "No matches"; a click on a card remembers the server and opens the Server Center;
  * names stay text, a bad icon value becomes initials;
  * the badge: premium tier, else organisation rank, else nothing;
  * 44 px, no sideways scrolling, text contrast, no CSP violation, nothing from outside;
  * the version switch: dashboard.html goes on to v3 under v3 only, and v3/dashboard.html goes back under v2;
  * after the visual review: three columns with whole names, the focus after Retry and Refresh, the error is spoken,
    little layout shift while loading, and a hiccup at Discord is not a logout.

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


@pytest.mark.parametrize("answer", [(401, {"logged_in": False}), (401, {"error": "Unauthorized"}), (200, {"logged_in": False})],
                         ids=["401", "401-no-session", "flag"])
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
    # the file of the crystal is taller than what is left of it: its foot has dissolved where the box of the art ends
    # (test_the_art_has_dissolved_at_its_bottom_edge measures that)
    hit = pg.evaluate("""(() => { const end = document.querySelector('.dash-art').getBoundingClientRect().bottom;
      const art = [...document.querySelectorAll('.dash-art img, .dash-gem')]
        .map((e) => e.getBoundingClientRect())
        .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: Math.min(r.bottom, end) }));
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


# ---- after the visual review -----------------------------------------------------------
MOCKUP = ["\u00d8 Null Division", "\u25bd Vanta Collective", "\u2298 CyTek Industries", "\u25c6 Aether Systems",
          "Bucky Bot Support", "Bucky emote #1"]


def _named(names):
    return [{"id": str(1000 + i), "name": n, "icon": None} for i, n in enumerate(names)]


def _me(guild_list):
    return (200, {"logged_in": True, "user": USER, "guilds": guild_list})


def test_three_columns_like_the_mockup_and_no_broken_names(opened, server):
    fake = Fake(server)
    fake.me = _me(_named(MOCKUP))
    pg, _ = opened(fake=fake)
    pg.evaluate("document.fonts.ready")
    wrong = {}
    for width in (320, 390, 600, 680, 768, 861, 1024, 1100, 1180, 1280, 1366, 1440, 1536, 1600, 1672, 1920, 2560):
        pg.set_viewport_size({"width": width, "height": 900})
        columns, broken = pg.evaluate("""(() => { const r = document.createRange(), li = [...document.querySelectorAll('[data-list] li')];
            const lines = (e) => { r.selectNodeContents(e); return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size; };
            return [new Set(li.map((e) => Math.round(e.getBoundingClientRect().left))).size,
                    li.filter((e) => lines(e.querySelector('.ui-card-title')) > 1).map((e) => e.textContent)]; })()""")
        if broken or columns > 3 or (width >= 1366 and columns != 3):
            wrong[width] = (columns, broken)
    assert wrong == {}


def _focus(pg):
    """What holds the focus, or None when it fell back to the page itself or to something that is not on screen."""
    pg.wait_for_timeout(120)      # Chromium drops the focus of a hidden element at the next frame
    return pg.evaluate("""(() => { const a = document.activeElement;
        if (!a || a === document.body || !a.getClientRects().length) return null;
        return ['data-retry', 'data-refresh', 'data-empty-refresh', 'data-guild'].find((n) => a.hasAttribute(n)) || a.tagName; })()""")


def test_a_retry_that_fails_again_keeps_the_focus(opened, server):
    fake = Fake(server)
    fake.me = (500, {})
    pg, _ = opened(fake=fake, ready=False)
    pg.wait_for_selector("[data-error]:visible")
    pg.focus("[data-retry]")
    for turn in (2, 3):
        pg.keyboard.press("Enter")
        _until(pg, lambda: len(fake.paths("/api/me")) == turn, "no new request")
        pg.wait_for_selector("[data-error]:has-text('Could not load your servers.')")
        assert _focus(pg) == "data-retry"
    fake.me = _me(guilds(2))
    pg.keyboard.press("Enter")
    _until(pg, lambda: pg.locator("[data-list] li").count() == 2, "retry did not fill the list")
    assert pg.is_hidden("[data-error]") and _focus(pg) == "data-refresh"


def test_retry_cannot_be_hammered_and_says_it_is_busy(opened, server):
    fake = Fake(server)
    fake.me = (500, {})
    pg, _ = opened(fake=fake, ready=False)
    pg.wait_for_selector("[data-error]:visible")
    fake.hold = True
    pg.focus("[data-retry]")
    for _ in range(3):
        pg.keyboard.press("Enter")
    _until(pg, lambda: fake.held, "no request")
    assert "Trying again" in pg.inner_text("[data-error]")
    assert pg.get_attribute("[data-retry]", "aria-disabled") == "true" and _focus(pg) == "data-retry"
    assert len(fake.held) == 1
    fake.answer(fake.held.pop(), (500, {}))
    pg.wait_for_selector("[data-error]:has-text('Could not load your servers.')")
    assert pg.get_attribute("[data-retry]", "aria-disabled") != "true"


def test_refresh_from_the_empty_state_keeps_the_focus(opened):
    pg, fake = opened(n=0)
    pg.focus("[data-empty-refresh]")
    fake.me = _me(guilds(3))
    pg.keyboard.press("Enter")
    _until(pg, lambda: pg.locator("[data-list] li").count() == 3, "not refreshed")
    assert pg.is_hidden("[data-empty]") and _focus(pg) == "data-refresh"


def test_the_focus_survives_a_list_from_another_tab(opened, server):
    """The other tab takes away what holds the focus: first the Retry button, then the server itself."""
    fake = Fake(server)
    fake.me = (500, {})
    pg, _ = opened(fake=fake, ready=False)
    pg.wait_for_selector("[data-error]:visible")
    pg.focus("[data-retry]")
    send = ("(list) => { const c = new BroadcastChannel('bucky-guilds'); c.postMessage({type: 'me', payload: "
            "{logged_in: true, user: %s, guilds: list}}); }" % json.dumps(USER))
    pg.evaluate(send, guilds(3))
    _until(pg, lambda: pg.locator("[data-list] li").count() == 3, "broadcast not applied")
    assert _focus(pg) == "data-refresh"
    pg.focus("[data-guild='1002']")
    pg.evaluate(send, guilds(2))
    _until(pg, lambda: pg.locator("[data-list] li").count() == 2, "broadcast not applied")
    assert _focus(pg) == "data-refresh"


@pytest.mark.parametrize("answer", [(500, {}), "network"], ids=["500", "network"])
def test_a_failure_while_loading_is_spoken(opened, server, answer):
    fake = Fake(server)
    fake.hold = True
    pg, _ = opened(fake=fake, ready=False)
    _until(pg, lambda: fake.held, "no /api/me")
    # A live region only speaks when it is there before the text is.
    region = pg.get_by_role("alert")
    before = region.count()
    assert "Could not load" not in " ".join(region.all_inner_texts())
    fake.answer(fake.held.pop(), answer)
    pg.wait_for_selector("[data-error]:visible")
    assert "Could not load your servers." in " ".join(region.all_inner_texts())
    assert region.count() == before


class Slow(Fake):
    """Every API answer takes 350 ms. A sync route cannot sleep, so pump() sends what is due."""

    def __init__(self, server, n):
        super().__init__(server, n)
        self.due = []

    def answer(self, r, what):
        self.due.append((time.monotonic() + .35, r, what))

    def pump(self, pg, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            now = time.monotonic()
            ready, self.due = [d for d in self.due if d[0] <= now], [d for d in self.due if d[0] > now]
            for _, r, what in ready:
                Fake.answer(self, r, what)
            pg.wait_for_timeout(20)


_SHIFT = """window.__cls = 0; window.__moved = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value;
  window.__moved.push([+e.value.toFixed(3), e.sources.map((s) => s.node && (s.node.className || s.node.nodeName))]); } })
  .observe({ type: 'layout-shift', buffered: true });"""


@pytest.mark.parametrize("width,height,n", [(390, 844, 0), (390, 844, 1), (390, 844, 6), (390, 844, 9), (390, 844, "error"),
                                            (820, 1180, 1), (1180, 820, 1), (1440, 900, 6), (1440, 900, 1)])
def test_the_page_hardly_moves_while_loading(browser, server, width, height, n):
    fake = Slow(server, 6 if n == "error" else n)
    fake.org = (200, {"available": True, "viewer": {"rank": "recruit"}, "org": {"name": "Null Division"}})
    if n == "error":
        fake.me = (500, {})
    ctx = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
    try:
        ctx.add_init_script(_SHIFT)
        pg = ctx.new_page()
        pg.route("**/*", fake.route)
        pg.goto(server + PAGE, wait_until="commit")
        fake.pump(pg, 2.6)
        assert pg.is_hidden("[data-skeleton]"), "still loading"
        assert pg.evaluate("window.__cls") < .05, pg.evaluate("window.__moved")
    finally:
        ctx.close()


def _shot(pg, clip=None):
    raw = pg.screenshot(clip=clip, animations="disabled") if clip else pg.screenshot(full_page=True, animations="disabled")
    return np.asarray(Image.open(io.BytesIO(raw)).convert("RGB")).astype(float)


@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_the_skeleton_can_be_seen(opened, server, theme):
    fake = Fake(server)
    fake.hold = True
    pg, _ = opened(390, 844, fake=fake, theme=theme, ready=False)
    pg.wait_for_selector("[data-skeleton] .ui-skeleton")
    pg.wait_for_timeout(200)
    box = pg.locator("[data-skeleton] .ui-skeleton").first.bounding_box()
    shot = _shot(pg)
    inside = _lum(shot[int(box["y"] + 40), int(box["x"] + 60)])
    page = _lum(shot[int(box["y"] + 40), 6])
    ratio = (max(inside, page) + .05) / (min(inside, page) + .05)
    assert ratio >= 1.15, round(float(ratio), 3)


def test_the_search_field_lines_up_with_the_cards(opened):
    pg, _ = opened(320, 700, n=9)
    right = "document.querySelector('%s').getBoundingClientRect().right"
    assert pg.evaluate(right % "[data-search]") <= pg.evaluate(right % "[data-list] li") + .5


@pytest.mark.parametrize("width", [390, 768])
def test_the_words_in_the_open_menu_keep_off_the_edge(opened, width):
    pg, _ = opened(width, 900)
    pg.click(".nav-toggle")
    inset = pg.evaluate("""(() => { const a = document.querySelector('.nav-links [aria-current]'), r = document.createRange();
        r.selectNodeContents(a); return r.getBoundingClientRect().left - a.getBoundingClientRect().left; })()""")
    assert inset >= 12


@pytest.mark.parametrize("width", [390, 768, 1024, 1280, 1366, 1440, 1672, 1920])
def test_the_lead_never_ends_on_a_lone_word(opened, width):
    pg, _ = opened(width, 900)
    pg.evaluate("document.fonts.ready")
    widths = pg.evaluate("""(() => { const r = document.createRange(), rows = {};
        r.selectNodeContents(document.querySelector('.dash-hero .ui-lead'));
        for (const b of r.getClientRects()) rows[Math.round(b.top)] = (rows[Math.round(b.top)] || 0) + b.width;
        return Object.values(rows); })()""")
    assert len(widths) == 1 or widths[-1] > .4 * widths[0], widths
    if width >= 1280:
        assert len(widths) == 1, widths


@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_the_crystal_has_no_hard_edge_at_the_bottom(opened, theme):
    pg, _ = opened(1440, 900, theme=theme)
    pg.wait_for_function("[...document.querySelectorAll('.dash-art img')].every((i) => i.complete && i.naturalWidth)")
    slab = pg.locator(".dash-slab").first.bounding_box()
    shot = _shot(pg)
    x0, x1 = int(slab["x"]), int(slab["x"] + slab["width"])
    y0, y1 = int(slab["y"] + slab["height"] * .6), int(slab["y"] + slab["height"]) + 3
    # the largest step between two rows, two pixels apart, over the lower part of the crystal
    lum = shot[y0:y1, x0:x1] @ np.array([.299, .587, .114])
    step = np.abs(lum[2:] - lum[:-2])
    assert float(np.percentile(step.max(axis=0), 50)) < 28, float(np.percentile(step.max(axis=0), 50))


ART = [(320, 700), (390, 844), (768, 1024), (820, 1180), (1180, 820), (1440, 900), (1920, 1080)]


def _art(opened, width, height, theme):
    pg, _ = opened(width, height, theme=theme)
    pg.wait_for_function("[...document.querySelectorAll('.dash-art img')].every((i) => i.complete && i.naturalWidth)")
    pg.wait_for_timeout(150)
    return pg


@pytest.mark.parametrize("theme", ["licht", "donker"])
@pytest.mark.parametrize("width,height", ART, ids=[str(w) for w, _ in ART])
def test_bucky_sits_in_the_crystal(opened, width, height, theme):
    """He lay on top of the crystal like a sticker. Its front ridge covers the lower right of the body, on every width."""
    pg = _art(opened, width, height, theme)
    b = pg.locator(".dash-bucky").bounding_box()
    # on the body and under the ridge; and on the face, which stays free
    under, face = (b["x"] + b["width"] * .72, b["y"] + b["height"] * .86), (b["x"] + b["width"] * .5, b["y"] + b["height"] * .5)
    clip = {"x": int(b["x"]), "y": int(b["y"]), "width": int(b["width"]), "height": int(b["height"])}
    with_body = _shot(pg, clip)
    pg.evaluate("document.querySelectorAll('.dash-bucky, .dash-shade').forEach((e) => { e.style.visibility = 'hidden'; })")
    without = _shot(pg, clip)

    def change(p):
        x, y = int(p[0]) - clip["x"], int(p[1]) - clip["y"]
        return float(np.abs(with_body[y - 1:y + 2, x - 1:x + 2] - without[y - 1:y + 2, x - 1:x + 2]).mean())

    assert change(face) > 40, "Bucky is not there"
    assert change(under) < 12, "the ridge does not cover the belly"


@pytest.mark.parametrize("theme", ["licht", "donker"])
@pytest.mark.parametrize("width,height", ART, ids=[str(w) for w, _ in ART])
def test_the_art_has_dissolved_at_its_bottom_edge(opened, width, height, theme):
    """No cut: over the whole width the last rows of the art look like the page right below it."""
    pg = _art(opened, width, height, theme)
    a = pg.locator(".dash-art").bounding_box()
    pg.evaluate("document.querySelectorAll('.dash-hero-copy, .dash-grid').forEach((e) => { e.style.visibility = 'hidden'; })")
    y = int(a["y"] + a["height"])
    shot = _shot(pg, {"x": 0, "y": y - 2, "width": width, "height": 6})
    assert float(np.abs(shot[0] - shot[-1]).max()) < 9, float(np.abs(shot[0] - shot[-1]).max())


def test_on_a_phone_the_first_server_stands_high_enough(opened, server):
    fake = Fake(server)
    fake.me = _me(_named(MOCKUP))
    fake.org = (200, {"available": True, "viewer": {"rank": "recruit"}, "org": {"name": "Null Division"}})
    pg, _ = opened(390, 844, fake=fake)
    pg.wait_for_selector("[data-profile-org]:visible")
    cards = [pg.locator("[data-list] li").nth(i).bounding_box() for i in range(2)]
    assert cards[0]["y"] < 600 and cards[1]["y"] + cards[1]["height"] < 844, cards


HICCUP = (401, {"logged_in": False, "error": "Could not fetch user data"})


def test_a_hiccup_at_discord_is_not_a_logout(opened, server):
    """The backend answers 401 with an error when only the request to Discord failed; the session is still there."""
    fake = Fake(server)
    fake.me = HICCUP
    pg, _ = opened(fake=fake, ready=False)
    pg.wait_for_selector("[data-error]:visible")
    assert "Could not load your servers." in pg.inner_text("[data-error]")
    assert "/v3/dashboard.html" in pg.url and not fake.paths("/login")


def test_a_hiccup_at_discord_keeps_the_old_list(opened):
    pg, fake = opened(n=3)
    fake.me = HICCUP
    pg.click("[data-refresh]")
    pg.wait_for_selector("[data-error]:visible")
    assert "from before" in pg.inner_text("[data-error]")
    assert pg.locator("[data-list] li").count() == 3 and not fake.paths("/login")
    assert len(json.loads(pg.evaluate("sessionStorage.getItem('user_guilds')"))) == 3


@pytest.mark.parametrize("theme", ["licht", "donker"])
@pytest.mark.parametrize("width", [390, 768, 1440])
@pytest.mark.parametrize("url", [PAGE, "/v3/index.html?site=v3"], ids=["dashboard", "home"])
def test_no_pale_line_across_the_footer(opened, url, width, theme):
    """The three layers of the footer wave ended on the same height, so the pale one at the back shone through there."""
    pg, _ = opened(width, 900, n=1, theme=theme, url=url, ready=False)
    pg.wait_for_timeout(500)
    pg.evaluate("document.querySelector('.foot').scrollIntoView()")
    pg.wait_for_timeout(200)
    top, unit = pg.evaluate("[document.querySelector('.foot').getBoundingClientRect().top, "
                            "document.querySelector('.wave-foot').getBoundingClientRect().height / 64]")
    y0, y1 = top + 52 * unit, top + 76 * unit
    lum = _shot(pg, {"x": 0, "y": int(y0) - 3, "width": width, "height": int(y1 - y0) + 6}) @ np.array([.299, .587, .114])
    lum = np.median(lum[:, : width // 16], axis=1)      # the left margin: no text there
    line = lum[2:-2] - np.maximum(lum[:-4], lum[4:])
    assert line.max() < 3, (round(float(line.max()), 1), int(line.argmax()))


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
