"""v3/organisations.html: the v2 page in the v3 style, with the same words and the same button.

Pinned here: the text equals the v2 text (which test_v2_orgs.py holds against the bot's register), the organisation
colours are those of v2.css, the version switch goes both ways, the button behaves as in v2 (never two DMs, and the
login comes back through v2/, the only path the backend accepts), contrast on real pixels, no sideways scroll and
touch targets.

RUN:  python -m pytest tests/test_v3_orgs.py
"""
from __future__ import annotations

import io
import json
import re
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlsplit

import pytest

from test_v2_orgs import API, SITE, Tab, _orgs_lijst, browser, server, tab  # noqa: F401  (fixtures)
from test_v3_basis import DARK, LIGHT
from test_v3_componenten import _HIDE_TEXT, _TEXTS, _lum

np = pytest.importorskip("numpy")
Image = pytest.importorskip("PIL.Image")

V2 = SITE / "v2" / "organisations.html"
V3 = SITE / "v3" / "organisations.html"
ORGS = ("null", "vanta", "aether", "cytek")
PANELS = ["#null-division", "#vanta-collective", "#aether-systems", "#cytek-industries"]
PATH = "/v3/organisations.html?site=v3"


# ---- the words -------------------------------------------------------------------
class _Main(HTMLParser):
    """The words inside <main>, without drawings."""

    def __init__(self):
        super().__init__()
        self.depth, self.skip, self.out = 0, 0, []

    def handle_starttag(self, tag, attrs):
        if tag == "main":
            self.depth += 1
        elif tag == "svg":
            self.skip += 1

    def handle_endtag(self, tag):
        if tag == "main":
            self.depth -= 1
        elif tag == "svg":
            self.skip -= 1

    def handle_data(self, data):
        if self.depth and not self.skip:
            self.out.append(data)


def _words(path) -> str:
    p = _Main()
    p.feed(path.read_text(encoding="utf-8"))
    return " ".join(" ".join(p.out).split())


def test_the_words_are_those_of_v2():
    words = _words(V2)
    assert len(words) > 1500, len(words)
    assert _words(V3) == words


@pytest.mark.parametrize("path", [V2, V3], ids=["v2", "v3"])
def test_the_hooks_of_the_script_are_there(path):
    text = path.read_text(encoding="utf-8")
    assert re.findall(r'data-leden="(\w+)"', text) == ["nulldiv", "vanta", "aether", "cytek"]
    assert len(re.findall(r"data-org-flow\b", text)) == 2
    assert len(re.findall(r"data-org-cta\b", text)) == 2
    assert len(re.findall(r'data-flow data-staat="rust" role="status" aria-live="polite" hidden', text)) == 2
    assert re.findall(r'<article [^>]*id="([\w-]+)"', text) == [p[1:] for p in PANELS]


@pytest.mark.parametrize("org", ORGS)
def test_the_colours_are_those_of_v2(org):
    css = (SITE / "v2" / "css" / "v2.css").read_text(encoding="utf-8")
    for kind in ("mark", "text"):
        found = [v.upper() for v in re.findall(rf"--{org}-{kind}:\s*(#[0-9A-Fa-f]{{6}})", css)]
        assert found == [LIGHT[f"{org}-{kind}"].upper(), DARK[f"{org}-{kind}"].upper()], (org, kind, found)


# ---- the version switch ----------------------------------------------------------
@pytest.mark.parametrize("start,version,end", [
    ("/v2/organisations.html?site=v3", "v2", "**/v3/organisations.html*"),
    ("/v2/organisations.html", "v3", "**/v3/organisations.html*"),
    ("/v3/organisations.html?site=v2", "v3", "**/v2/organisations.html*"),
    ("/v3/organisations.html", "v2", "**/v2/organisations.html*"),
    ("/v3/organisations.html?site=v1", "v3", "**/arcade.html*"),
], ids=["preview-v3", "public-v3", "preview-v2", "public-v2", "preview-v1"])
def test_the_switch_goes_to_the_right_version(tab, start, version, end):
    t = tab(versie=version)
    t.page.goto(t.server + start, wait_until="commit")
    t.page.wait_for_url(end, wait_until="commit", timeout=8000)


# ---- the button ------------------------------------------------------------------
def _sent(t):
    t.staat("dm-verstuurd")
    t.page.wait_for_timeout(700)
    return len(t.dm_verzoeken)


def test_member_counts_come_from_the_api(tab):
    t = tab().open(PATH)
    t.page.wait_for_function("() => document.querySelector('[data-leden=cytek]').textContent !== ''")
    got = {s: t.page.inner_text(f'[data-leden="{s}"]') for s in ("nulldiv", "vanta", "aether", "cytek")}
    assert got == {"nulldiv": "9 members", "vanta": "7 members", "aether": "8 members", "cytek": "11 members"}
    assert not t.extern, t.extern


def test_no_count_is_shown_when_the_api_fails(tab):
    t = tab(orgs=({"error": "down"}, 500)).open(PATH)
    t.page.wait_for_timeout(900)
    assert t.page.locator("[data-leden]:not(:empty)").count() == 0


def test_logged_out_goes_to_discord_and_comes_back_through_v2(tab):
    t = tab(ingelogd=False).open(PATH)
    t.klik()
    t.page.wait_for_url("**/login*", wait_until="commit")
    assert t.logins == ["v2/organisations.html?flow=org"]


@pytest.mark.parametrize("path,back", [(PATH, "v2/organisations.html"), ("/v3/index.html?site=v3", "v2/index.html")],
                         ids=["organisations", "home"])
def test_the_log_in_link_names_a_path_the_backend_accepts(tab, path, back):
    t = tab().open(path)
    t.page.wait_for_function("() => document.querySelector('a[data-auth-login]').href.includes('redirect=')")
    hrefs = t.page.eval_on_selector_all("a[data-auth-login]", "els => els.map(e => e.href)")
    assert hrefs and {parse_qs(urlsplit(h).query)["redirect"][0] for h in hrefs} == {back}


def test_back_from_the_login_on_a_phone_ends_on_v3_with_one_dm(tab):
    t = tab(ingelogd=True, breedte=390, hoogte=844)
    t.page.goto(t.server + "/v2/organisations.html?flow=org&site=v3", wait_until="commit")
    t.page.wait_for_url("**/v3/organisations.html*", wait_until="commit", timeout=8000)
    assert _sent(t) == 1
    assert "flow=" not in urlsplit(t.page.url).query
    t.page.reload()
    t.page.wait_for_timeout(900)
    assert len(t.dm_verzoeken) == 1, "a reload must not send another DM"


def test_logged_in_on_a_phone_sends_one_dm(tab):
    t = tab(ingelogd=True, breedte=390, hoogte=844).open(PATH)
    t.klik()
    assert _sent(t) == 1
    assert t.page.locator("[data-flow]:visible").count() == 1
    assert t.page.locator("[data-flow] a.flow-knop").first.bounding_box()["height"] >= 44


def test_logged_in_on_a_wide_screen_goes_to_the_vm(tab):
    t = tab(ingelogd=True, breedte=1280).open(PATH)
    t.klik()
    t.page.wait_for_url("**/arcade.html?app=org&maximize=1#the-vm", wait_until="commit", timeout=8000)
    assert not t.dm_verzoeken


@pytest.mark.parametrize("path", [PATH, "/v2/organisations.html"], ids=["v3", "v2"])
def test_the_list_of_the_fallback_links_to_the_panels(tab, path):
    t = tab(ingelogd=True, breedte=390, hoogte=844,
            dm=({"delivered": False, "kind": "chooseorg", "reason": "dms_closed"}, 200)).open(path)
    t.klik()
    t.staat("dm-fallback")
    links = t.page.locator('[data-fallback="chooseorg"] .flow-orgs a')
    assert [links.nth(i).get_attribute("href") for i in range(links.count())] == PANELS


# ---- what it looks like ----------------------------------------------------------
def _open(browser, server, width, theme):
    ctx = browser.new_context(viewport={"width": width, "height": 900}, reduced_motion="reduce", bypass_csp=True)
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
        body, status = ({"logged_in": False}, 401)
        if path == "/api/player/organizations":
            body, status = _orgs_lijst(), 200
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers=head)

    page.route("**/*", outside)
    page.route(f"{API}/**", api)
    page.goto(server + PATH)
    page.wait_for_function("() => document.querySelector('[data-leden=cytek]').textContent !== ''")
    page.evaluate("async () => { await document.fonts.ready; }")
    return ctx, page


@pytest.mark.parametrize("width", [320, 390, 768, 1440])
@pytest.mark.parametrize("theme", ["licht", "donker"])
def test_contrast_on_real_pixels_and_no_sideways_scroll(browser, server, theme, width):
    ctx, page = _open(browser, server, width, theme)
    try:
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        texts = page.evaluate(_TEXTS)
        assert len(texts) > 40, len(texts)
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
    finally:
        ctx.close()


@pytest.mark.parametrize("width", [320, 390, 768])
def test_touch_targets_are_at_least_44_px(browser, server, width):
    ctx, page = _open(browser, server, width, "licht")
    try:
        small = page.evaluate("""() => [...document.querySelectorAll('main button, main a')]
            .filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5)
            .map(e => [e.textContent.trim().slice(0, 30), e.getBoundingClientRect().height])""")
        assert not small, small
    finally:
        ctx.close()
