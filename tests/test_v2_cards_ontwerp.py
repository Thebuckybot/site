"""Het voorbeeld "zoals Discord het toont" (11-11-2026), sinds 30-12-2026 op profile.html (My Profile versie 1).

Deze toetsen liepen tegen de oude kaarteditor v2/cards.html. Die stuurt nu door; de tekencode (js/kaart-opbouw.js) is dezelfde
gebleven, dus wat ze bewezen geldt hier opnieuw:
  1. DE PREVIEW IS DE BESCHRIJVING VAN DE BOT: volgorde, tekstregels, scheidingen, platen en accentkleur zijn die van `opbouw`.
     Tekst blijft tekst (ook `<img onerror>`), een plaat komt alleen als de URL veilig is, een eigen emoji van cdn.discordapp.com.
  2. TOEGANKELIJKHEID EN VEILIGHEID van de editor: contrast in licht en donker, toetsenbord, luie staaltjes, geen vreemd frame.
Het Mac-ontwerp van de oude pagina (matglas, zijbalk, segmented control) is met die pagina verdwenen.

De gelijkheid met het echte Discord-bericht (dezelfde bouwcode) staat aan de botkant in bucky1.0/tests/test_kaart_beschrijving.py.

DRAAIEN:  python -m pytest tests/test_v2_cards_ontwerp.py"""
from __future__ import annotations

import copy
import json

import pytest

from test_mijn_profiel import (  # noqa: F401  (fixtures en nep-API van de paginatests)
    API_URL, HASH, ITEMS, PAGE, USER, VOORBEELD, Api, _item, _media, _url, _voorbeeld, browser, expect, kaart_klaar, pagina,
    server, staat)

PROFIEL = [
    {"type": "sectie", "tekst": "## Robin's Profile\n-# Elite\n-# Vault Breaker", "plaat": "plaat:embleem"},
    _media("plaquette", "Title: Vault Breaker"), _media("banner"),
    _media("profiel", "Level 27, 400 of 1,000 XP, 1,234,567 shards"),
    {"type": "tekst", "tekst": "**Bank Bonus:** +500"}, _media("divider"), _media("blokken", "Stack: A 2 / B 1.")]

SALDO = [
    {"type": "sectie", "tekst": "## Robin's Balance", "plaat": "avatar:discord"},
    _media("banner"), {"type": "scheiding"},
    {"type": "tekst", "tekst": "**Status**\n- Your bank code is still the default.\n\n**Bank Capacity:** 12%\n**Bank:** <:vault:123456789> 5,678\n"
                               "**Net Worth:** 6,912\n\n-# Global net worth rank: #1"},
    _media("divider")]

DC = "[data-voorbeeld] .kc-dc"


def _platen(*namen):
    tekens = {"banner": "b", "divider": "d", "plaquette": "e", "profiel": "f", "blokken": "a"}
    uit = {n: {"url": _url(tekens[n]), "beweegt": False} for n in namen if n != "embleem"}
    if "embleem" in namen:
        uit["embleem"] = {"url": f"/api/v1/me/kaart/preview/{HASH}", "beweegt": False}
    return uit


def _antwoord(onderdelen, namen=(), accent="#4BC987", **platen):
    status, body = _voorbeeld(onderdelen, **{**_platen(*namen), **platen})
    body["data"]["opbouw"]["accent"] = accent
    return status, body


PROFIEL_ANTWOORD = _antwoord(PROFIEL, ("embleem", "plaquette", "banner", "profiel", "divider", "blokken"))
SALDO_ANTWOORD = _antwoord(SALDO, ("banner", "divider"))


def _open(pagina, antwoord=PROFIEL_ANTWOORD, **kw):
    voor_extra = kw.pop("voor", None)

    def voor(api):
        api.vast[VOORBEELD] = antwoord
        if voor_extra:
            voor_extra(api)

    pg, api = pagina(voor=voor, **kw)
    staat(pg, "open")
    return pg, api


def _klaar(pg):
    """De editor staat er en het voorbeeld is getekend (met het vaste antwoord van deze tests)."""
    expect(pg.locator("[data-look] [role='radio']").first).to_be_visible()
    expect(pg.locator(DC)).to_be_visible()


def _saldo(pg):
    pg.locator("[data-voorbeeld] [data-weergave='saldo']").click()


def _volgorde(pg):
    return pg.locator(DC).evaluate("""e => [...e.children].map(k => {
      if (k.classList.contains('kc-dc-sectie')) return 'sectie';
      if (k.classList.contains('kc-dc-tekst')) return 'tekst';
      if (k.classList.contains('kc-dc-media')) return 'media';
      if (k.classList.contains('kc-dc-hr')) return 'scheiding';
      return k.tagName.toLowerCase();
    })""")


# --------------------------------------------------------------------------- #
# 1. Het voorbeeld is de beschrijving van de bot
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("onderdelen,antwoord,saldo", [(PROFIEL, PROFIEL_ANTWOORD, False), (SALDO, SALDO_ANTWOORD, True)])
def test_elk_onderdeel_en_elke_plaat_staat_er_een_keer_in_de_volgorde_van_de_beschrijving(pagina, onderdelen, antwoord, saldo):
    pg, api = _open(pagina, antwoord)
    if saldo:
        _saldo(pg)
    expect(pg.locator(DC)).to_contain_text("Balance" if saldo else "Profile")
    expect(pg.locator(f"{DC} > *")).to_have_count(len(onderdelen))
    assert pg.locator(DC).count() == 1
    assert _volgorde(pg) == [o["type"] for o in onderdelen]
    assert pg.locator(f"{DC} img.kc-dc-media").count() == len([o for o in onderdelen if o["type"] == "media"])
    if not saldo:
        assert pg.locator(f"{DC} .kc-dc-duim").get_attribute("src") == f"{API_URL}/api/v1/me/kaart/preview/{HASH}"
    assert api.buiten == [] and pg.evaluate("window.__csp") == []


def test_de_accentkleur_van_het_bericht_staat_op_de_streep_links(pagina):
    pg, _ = _open(pagina)
    expect(pg.locator(DC)).to_be_visible()
    assert pg.locator(DC).evaluate("e => e.style.getPropertyValue('--kc-accent')") == "#4BC987"
    assert pg.locator(DC).evaluate("e => getComputedStyle(e).borderLeftColor") == "rgb(75, 201, 135)"
    assert pg.locator(DC).evaluate("e => parseFloat(getComputedStyle(e).borderLeftWidth)") == 4


def test_een_slechte_kleur_van_de_bot_wordt_genegeerd(pagina):
    pg, api = _open(pagina, _antwoord([{"type": "tekst", "tekst": "klaar"}], accent="rood;}</style><img src=x>"))
    expect(pg.locator(DC)).to_contain_text("klaar")
    assert pg.locator(DC).evaluate("e => e.style.getPropertyValue('--kc-accent')") == ""
    assert api.buiten == [] and pg.evaluate("window.__csp") == []


def test_discord_markdown_wordt_koppen_vet_kleine_tekst_opsommingen_en_emoji_zonder_html(pagina):
    pg, _ = _open(pagina, SALDO_ANTWOORD)
    _saldo(pg)
    expect(pg.locator(f"{DC} h3")).to_have_text("Robin's Balance")
    assert pg.locator(f"{DC} strong").all_inner_texts() == ["Status", "Bank Capacity:", "Bank:", "Net Worth:"]
    assert pg.locator(f"{DC} .kc-dc-punt").inner_text() == "Your bank code is still the default."
    assert pg.locator(f"{DC} .kc-dc-klein").inner_text() == "Global net worth rank: #1"
    emoji = pg.locator(f"{DC} img.kc-dc-emoji")
    assert emoji.get_attribute("src") == "https://cdn.discordapp.com/emojis/123456789.webp?size=48"
    assert emoji.get_attribute("alt") == ":vault:"


def test_een_vijandige_tekst_in_de_beschrijving_komt_als_tekst_op_de_pagina(pagina):
    hostiel = '<img src=x onerror="window.__pwn=1"><script>window.__pwn=2</script> **vet** <:x:1>'
    antwoord = _antwoord([{"type": "sectie", "tekst": "## " + hostiel, "plaat": "avatar:discord"}, {"type": "tekst", "tekst": hostiel},
                          _media("banner", hostiel)], ("banner",))
    pg, api = _open(pagina, antwoord)
    expect(pg.locator(f"{DC} h3")).to_be_visible()
    tekst = pg.locator(DC).inner_text()
    assert tekst.count("onerror") >= 2 and "window.__pwn" in tekst
    assert pg.evaluate("window.__pwn") is None
    assert pg.locator(f'{DC} img[src="x"], {DC} img[onerror], {DC} script').count() == 0
    assert pg.locator(f"{DC} img.kc-dc-media").get_attribute("alt") == hostiel
    assert pg.evaluate("window.__csp") == [] and api.buiten == []


def test_een_onbekend_onderdeel_of_onveilige_plaat_wordt_niet_getekend_en_er_komt_niets_voor_in_de_plaats(pagina):
    antwoord = _antwoord(
        [_media("banner"), _media("divider"), {"type": "media", "plaat": "https://evil.example/x.webp", "alt": ""},
         {"type": "media", "plaat": "plaat:onbekend", "alt": ""}, {"type": "tekst", "tekst": "blijft"},
         {"type": "knoppen", "labels": ["Customise"]}, {"type": "raar"}],
        ("divider",), banner={"url": "https://evil.example/kaart/plaat/x.webp", "beweegt": False})
    pg, api = _open(pagina, antwoord)
    expect(pg.locator(DC)).to_contain_text("blijft")
    assert _volgorde(pg) == ["media", "tekst"], "alleen wat veilig en bekend is; knoppen heeft het voorbeeld niet"
    assert api.buiten == []


def test_zonder_opbouw_van_een_oudere_bot_valt_de_pagina_terug_op_de_eenvoudige_preview(pagina):
    antwoord = 200, {"ok": True, "data": {"accent": "#F35168", "rand": None, "platen": {"banner": {"url": _url("b"), "beweegt": False}},
                                          "tekst": {"bank_regels": False}}}
    pg, _ = _open(pagina, antwoord)
    expect(pg.locator(DC)).to_contain_text("Simple preview")
    assert pg.locator(f"{DC} img.kc-dc-media").get_attribute("src") == _url("b")


def test_zonder_staat_van_je_kaart_wordt_er_geen_voorbeeld_gevraagd(pagina):
    pg, api = pagina(voor=lambda a: a.wacht.add("/api/v1/me/kaart"))
    pg.wait_for_timeout(900)
    assert api.lichamen(VOORBEELD) == []
    api.wacht.clear()
    api.vrij((200, {"ok": True, "data": copy.deepcopy(api.staat)}))
    staat(pg, "open")
    kaart_klaar(pg)
    assert api.lichamen(VOORBEELD), "daarna wel"


def test_een_bewegende_plaat_gaat_met_een_tik_aan_en_weer_uit(browser, server):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="no-preference")
    try:
        api = Api(server)
        api.vast[VOORBEELD] = _antwoord([_media("banner", "Banner")], banner={"url": _url("a"), "beweegt": True, "stil": _url("c")})
        ctx.add_init_script("sessionStorage.setItem('user_info', JSON.stringify(%s))" % json.dumps(USER))
        pg = ctx.new_page()
        pg.route("**/*", api.route)
        pg.goto(server + PAGE)
        img = pg.locator(f"{DC} img.kc-dc-media")
        expect(img).to_have_attribute("src", _url("c"))
        img.dispatch_event("click")                      # een tik of Enter: aan
        expect(img).to_have_attribute("src", _url("a"))
        img.dispatch_event("click")                      # en weer uit
        expect(img).to_have_attribute("src", _url("c"))
    finally:
        ctx.close()


def test_een_bewegende_plaat_zonder_stil_beeld_blijft_met_reduced_motion_weg(pagina):
    antwoord = _antwoord([_media("banner"), {"type": "tekst", "tekst": "klaar"}], banner={"url": _url("a"), "beweegt": True, "stil": None})
    pg, api = _open(pagina, antwoord)
    expect(pg.locator(DC)).to_contain_text("klaar")
    assert pg.locator(f"{DC} img").count() == 0
    assert not any("a" * 40 in u for u in api.plaatverzoeken)


# --------------------------------------------------------------------------- #
# 2. Toegankelijkheid en veiligheid van de editor
# --------------------------------------------------------------------------- #
#: (klasse of tag, voorgrond, achtergrond) van elk zichtbaar stuk tekst onder `wortel`; doorzichtige lagen worden gemengd.
_KLEUREN = """(wortel) => {
  const rgba = (s) => { const m = s.match(/[\\d.]+/g); return m ? [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1] : [0, 0, 0, 0]; };
  const meng = (boven, onder) => [0, 1, 2].map(i => boven[i] * boven[3] + onder[i] * (1 - boven[3])).concat(1);
  const achter = (e) => {
    const lagen = [];
    for (let n = e; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) { lagen.push(c); if (c[3] === 1) break; } }
    let uit = [255, 255, 255, 1];
    for (let i = lagen.length - 1; i >= 0; i--) uit = meng(lagen[i], uit);
    return uit;
  };
  const uit = [];
  for (const e of document.querySelector(wortel).querySelectorAll('*')) {
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (e.closest('[disabled], [aria-disabled="true"], .sr-only, option, [hidden]') || !e.checkVisibility()) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const bg = achter(e);
    uit.push([(e.className || e.tagName) + ': ' + e.textContent.trim().slice(0, 40), meng(rgba(getComputedStyle(e).color), bg), bg]);
  }
  return uit;
}"""


def _lum(rgb):
    def k(v):
        v = v / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * k(rgb[0]) + 0.7152 * k(rgb[1]) + 0.0722 * k(rgb[2])


def _contrast(a, b):
    la, lb = sorted((_lum(a), _lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def _te_flets(waarden):
    return [(n, round(_contrast(fg, bg), 2), fg, bg) for n, fg, bg in waarden if _contrast(fg, bg) < 4.5]


@pytest.mark.parametrize("thema", ["licht", "donker"])
@pytest.mark.parametrize("discord", ["dark", "light"])
def test_de_tekst_van_de_discord_preview_haalt_4_5_in_licht_en_donker_en_in_beide_discordstanden(pagina, thema, discord):
    pg, _ = _open(pagina, SALDO_ANTWOORD, thema=thema)
    _saldo(pg)
    expect(pg.locator(f"{DC} h3")).to_be_visible()
    knop = pg.locator("[data-voorbeeld] [data-pod-knop]")
    if discord not in knop.inner_text():
        knop.click()
    expect(knop).to_contain_text(discord)
    waarden = pg.evaluate(_KLEUREN, "[data-voorbeeld] .kc-bericht")
    assert len(waarden) >= 6
    assert _te_flets(waarden) == [], (thema, discord)


@pytest.mark.parametrize("thema", ["licht", "donker"])
def test_alle_tekst_van_de_pagina_haalt_4_5(pagina, thema):
    pg, _ = _open(pagina, thema=thema)
    _klaar(pg)
    pg.evaluate("() => document.querySelectorAll('details').forEach(d => d.open = true)")
    pg.wait_for_timeout(600)
    waarden = pg.evaluate(_KLEUREN, "main")
    assert len(waarden) >= 30
    assert _te_flets(waarden) == [], thema


def test_de_discordknop_wisselt_alleen_het_voorbeeld(pagina):
    pg, api = _open(pagina)
    bericht = pg.locator("[data-voorbeeld] .kc-bericht")
    expect(bericht).to_have_attribute("data-pod", "donker")
    pg.wait_for_timeout(600)
    pagina_kleur = pg.evaluate("() => getComputedStyle(document.body).backgroundColor")
    verzoeken = len(api.verzoeken)
    pg.locator("[data-voorbeeld] [data-pod-knop]").click()
    expect(bericht).to_have_attribute("data-pod", "licht")
    assert pg.evaluate("() => getComputedStyle(document.body).backgroundColor") == pagina_kleur
    pg.wait_for_timeout(600)
    assert len(api.verzoeken) == verzoeken, "er gaat niets naar de server"


def test_het_toetsenbord_bedient_de_onderdelen_en_de_tegels_met_een_zichtbare_focus(pagina):
    pg, _ = _open(pagina)
    _klaar(pg)
    chip = pg.locator("[data-look] [data-cat='titelachtergrond']")
    chip.focus()
    pg.keyboard.press("Enter")
    expect(chip).to_have_attribute("aria-pressed", "true")
    assert pg.evaluate("() => document.activeElement.dataset.cat") == "titelachtergrond", "de focus blijft op de knop"
    pg.locator("[data-look] [data-cat='banner']").focus()
    pg.keyboard.press("Enter")
    pg.locator("[data-look] [role='radio']").first.focus()
    pg.keyboard.press("ArrowRight")
    expect(pg.locator("[data-look] [role='radio'][aria-checked='true']")).to_have_count(1)
    assert pg.evaluate("() => document.activeElement.getAttribute('aria-checked')") == "true", "de pijl verplaatst en kiest"
    rand = pg.evaluate("() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, s.outlineWidth, s.boxShadow]; }")
    assert (rand[0] != "none" and rand[1] != "0px") or rand[2] != "none", rand


def test_staaltjes_laden_lui(pagina):
    def voor(api):
        extra = [_item(f"banner_extra{i:02d}", f"Extra {i}", "banner", "profiel") for i in range(30)]
        for i, x in enumerate(extra):
            x["staal"] = {"stil": f"{API_URL}/kaart/plaat/{i:040x}.webp", "beweegt": None}
            api.staat["items"][x["id"]] = "owned"
        api.catalogus[1]["data"]["items"] = copy.deepcopy(ITEMS) + extra

    pg, api = _open(pagina, width=390, height=700, voor=voor)
    pg.wait_for_timeout(700)
    assert pg.locator("[data-look] img.mp-tegel-beeld[loading='lazy']").count() >= 30
    assert len(api.plaatverzoeken) < 30, "buiten beeld niet alles laden"


def test_in_een_vreemd_frame_blijft_de_pagina_leeg(pagina):
    """Review A8: deze pagina bewaart keuzes en instellingen, dus niemand mag je er ongezien op laten klikken. Een frame zonder
    toestemming om het bovenste venster te sturen krijgt een lege pagina. De gastpagina heeft geen eigen CSP, zodat het frame laadt."""
    pg, api = _open(pagina)
    _klaar(pg)
    gast = f"{api.origin}/__gast.html"
    pg.route(gast, lambda r: r.fulfill(status=200, content_type="text/html",
                                       body='<!doctype html><title>gast</title><iframe sandbox="allow-scripts" src="/profile.html"></iframe>'))
    pg.goto(gast, wait_until="load")
    voor = len(api.verzoeken)
    pg.wait_for_timeout(1500)
    frame = [f for f in pg.frames if f != pg.main_frame][0]
    assert "profile.html" in frame.url, frame.url
    assert frame.evaluate("() => document.documentElement.children.length") == 0
    assert len(api.verzoeken) == voor, "de pagina in het frame vraagt niets"
