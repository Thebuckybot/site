"""The shared layer of v3 (step 2a): v3/css/v3-basis.css.

Pinned here, from the files themselves (no browser):
  * every design token exists, and every colour token has a dark value;
  * the text, status and field pairs reach their contrast, light and dark;
  * no literal colour outside the token blocks, in the component section of v3-basis.css and in the page
    stylesheets of later v3 pages (the homepage keeps the literals of its artwork);
  * only the agreed breakpoints.

RUN:  python -m pytest tests/test_v3_basis.py
"""
from __future__ import annotations

import pathlib
import re

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
CSS = SITE / "v3" / "css"
BASIS = CSS / "v3-basis.css"
#: The homepage and the no-JavaScript file carry the literal colours of the existing artwork.
HOMEPAGE_FILES = {"v3-basis.css", "v3-home.css", "geen-js.css"}
#: Everything after this line in v3-basis.css is a component and takes its colours from tokens.
COMPONENTS_MARK = "P. COMPONENTS"

COLOUR_TOKENS = [
    "bg", "bg-2", "ink", "text", "muted", "line", "focus", "accent-text", "accent-big",
    "surface", "surface-2", "surface-raised", "line-soft", "line-strong", "scrim", "pill-active",
    "ok", "ok-text", "ok-bg", "warn", "warn-text", "warn-bg", "danger", "danger-text", "danger-bg",
    "info", "info-text", "info-bg",
    "field-bg", "field-line", "field-placeholder", "row-hover", "row-stripe", "head-bg",
    "wave-soft-1", "wave-soft-2",
    # the four organisations (v3/organisations.html)
    "null-mark", "null-text", "vanta-mark", "vanta-text", "aether-mark", "aether-text", "cytek-mark", "cytek-text",
]
#: Set once, the same in both themes (a var() that follows the theme, or not a colour).
OTHER_TOKENS = [
    "accent", "accent-deep", "on-accent", "font", "gutter", "radius-s", "radius-m", "radius-l",
    "fs-display", "fs-h1", "fs-h2", "fs-h3", "fs-body", "fs-small", "fs-label",
    "lh-tight", "lh-body", "ls-display", "ls-label", "fw-regular", "fw-semi", "fw-bold",
    "space-1", "space-2", "space-3", "space-4", "space-5", "space-6", "space-7", "space-8",
    "page-max", "page-pad", "radius-pill", "radius-card", "shadow-card", "shadow-pop", "shadow-inset",
    "field-line-focus", "field-invalid", "ease", "dur-1", "dur-2", "dur-3",
    "z-nav", "z-pop", "z-modal", "z-toast", "z-skip", "hit",
]
BREAKPOINTS = {("max", 359), ("max", 599), ("min", 600), ("max", 639), ("min", 640), ("max", 860), ("min", 861),
               ("max", 980), ("min", 981), ("max", 1099), ("min", 1100), ("max", 1199), ("min", 1200)}


def _without_comments(text: str) -> str:
    return re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)


def _block(selector: str) -> dict[str, str]:
    """The custom properties of the first block with exactly this selector."""
    css = _without_comments(BASIS.read_text(encoding="utf-8"))
    m = re.search(r"(?m)^" + re.escape(selector) + r" \{$(.*?)^\}", css, re.S | re.M)
    assert m, f"no token block {selector}"
    return {k: v.strip() for k, v in re.findall(r"--([\w-]+):\s*([^;]+);", m.group(1))}


LIGHT = _block("html.v3")
DARK = _block('html.v3[data-thema="donker"]')


def test_every_token_exists():
    missing = [t for t in COLOUR_TOKENS + OTHER_TOKENS if t not in LIGHT]
    assert not missing, missing


def test_every_colour_token_has_a_dark_value():
    missing = [t for t in COLOUR_TOKENS if t not in DARK]
    assert not missing, missing


def _rgb(value: str) -> tuple[int, int, int]:
    assert re.fullmatch(r"#[0-9A-Fa-f]{6}", value), f"not a plain colour: {value}"
    return tuple(int(value[i:i + 2], 16) for i in (1, 3, 5))


def _lum(value: str) -> float:
    c = [x / 255 for x in _rgb(value)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def contrast(a: str, b: str) -> float:
    hi, lo = sorted([_lum(a), _lum(b)], reverse=True)
    return (hi + 0.05) / (lo + 0.05)


SURFACES = ["bg", "bg-2", "surface", "surface-2", "surface-raised"]
PAIRS = (
    [(t, s, 4.5) for t in ("ink", "text", "muted", "accent-text", "ok-text", "warn-text", "danger-text", "info-text")
     for s in SURFACES]
    + [(t, t.replace("-text", "-bg"), 4.5) for t in ("ok-text", "warn-text", "danger-text", "info-text")]
    + [(t, s, 3.0) for t in ("ok", "warn", "danger", "info", "line-strong") for s in SURFACES]
    + [("field-placeholder", "field-bg", 4.5), ("text", "field-bg", 4.5), ("field-line", "field-bg", 3.0),
       ("ink", "pill-active", 4.5), ("accent-text", "pill-active", 4.5), ("warn", "warn-bg", 3.0),
       ("text", "row-hover", 4.5), ("text", "row-stripe", 4.5), ("ink", "head-bg", 4.5)]
    # the words in an organisation colour only stand on a card, never straight on the page
    + [(f"{o}-text", s, 4.5) for o in ("null", "vanta", "aether", "cytek") for s in ("surface", "surface-2", "surface-raised")]
    + [(f"{o}-mark", s, 3.0) for o in ("null", "vanta", "aether", "cytek") for s in ("surface", "surface-2")]
)


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_token_pairs_reach_their_contrast(theme):
    values = dict(LIGHT) if theme == "light" else {**LIGHT, **DARK}
    low = [(fg, bg, round(contrast(values[fg], values[bg]), 2), need)
           for fg, bg, need in PAIRS if contrast(values[fg], values[bg]) < need]
    assert not low, f"{theme}: {low}"


_LITERAL = re.compile(r"#[0-9A-Fa-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(|(?<![\w-])(?:white|black)(?![\w-])")


def _literals(css: str) -> list[str]:
    css = _without_comments(css)
    # a mask only uses the alpha channel, so #000 there is not a colour of the design
    return [f"{n}: {line.strip()[:80]}" for n, line in enumerate(css.splitlines(), 1)
            if _LITERAL.search(line) and "mask" not in line]


def test_page_stylesheets_have_no_literal_colours():
    for path in sorted(CSS.glob("*.css")):
        if path.name not in HOMEPAGE_FILES:
            assert not _literals(path.read_text(encoding="utf-8")), path.name


def test_only_the_agreed_breakpoints():
    wrong = []
    for path in sorted(CSS.glob("*.css")):
        for query in re.findall(r"@media([^{]+)\{", _without_comments(path.read_text(encoding="utf-8"))):
            for side, value in re.findall(r"\((min|max)-width:\s*(\d+)px\)", query):
                if (side, int(value)) not in BREAKPOINTS:
                    wrong.append(f"{path.name}: {side}-width {value}")
    assert not wrong, wrong


def test_components_take_their_colours_from_tokens():
    text = BASIS.read_text(encoding="utf-8")
    assert COMPONENTS_MARK in text, "the component section is gone"
    assert not _literals(text[text.index(COMPONENTS_MARK) - 80:])
