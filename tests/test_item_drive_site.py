"""De inleveractie op de site: de privacyzin over de kaart en de plaatjes van de vier prijsitems.

De afgelopen kaart in Discord noemt de top vijf en wordt daarna nooit meer bijgewerkt. Het ID gaat na 90 dagen uit
onze database, niet uit dat bericht; de privacytekst zegt dat dus. En `+item` haalt zijn plaatje uit
`assets/items/<id>.png`: zonder bestand toont de kaart niets.

DRAAIEN:  python -m pytest tests/test_item_drive_site.py
"""
from __future__ import annotations

import pathlib
import re
import struct

import pytest

SITE = pathlib.Path(__file__).resolve().parent.parent
ZIN = "The card in the channel names the top five; Discord keeps that message, not us"
PRIJZEN = ("sealed_vault", "supply_medal", "circuit_crown", "golden_cog")


@pytest.mark.parametrize("pagina", ["privacy.html", "v2/privacy.html", "v3/privacy.html"])
def test_de_bewaarregel_noemt_de_kaart_in_discord(pagina):
    tekst = (SITE / pagina).read_text(encoding="utf-8")
    regels = [r for r in re.findall(r"<tr>.*?</tr>", tekst, re.S) if ">Turn-in drives</td>" in r]
    assert len(regels) == 1, pagina
    assert "removed 90 days after the drive ends" in regels[0] and ZIN in regels[0], pagina


@pytest.mark.parametrize("item", PRIJZEN)
def test_elk_prijsitem_heeft_een_plaatje_met_doorzichtige_achtergrond(item):
    ruw = (SITE / "assets" / "items" / f"{item}.png").read_bytes()
    assert ruw[:8] == b"\x89PNG\r\n\x1a\n"
    breedte, hoogte, _diepte, kleurtype = struct.unpack(">IIBB", ruw[16:26])
    assert (breedte, hoogte, kleurtype) == (512, 512, 6)              # 6 = RGBA
