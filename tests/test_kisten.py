"""De grote animaties van een geopende kist (assets/ui/kisten), die de bot op de kaart zet.

Wat de kaart nodig heeft en wat hier bewaakt wordt:
  * 384 px, vierkant en doorzichtig rondom;
  * precies een keer afspelen (geen lus) en de open kist als laatste beeld, anders begint hij tijdens het
    onthullen opnieuw;
  * kort (rond 2 seconden): de bot wacht 2,6 seconden voor hij de beloningen neerzet;
  * klein, want hij wordt op een telefoon geladen op het moment dat de kaart verschijnt.

Geen browser nodig: python -m pytest tests/test_kisten.py
"""

from __future__ import annotations

import pathlib

import pytest
from PIL import Image

KISTEN = pathlib.Path(__file__).resolve().parents[1] / "assets" / "ui" / "kisten"
BESTANDEN = sorted(KISTEN.glob("*.gif"))

#: De kisten zonder eigen vondst: hierop valt de bot terug als een vondst nog geen tekening heeft.
VAST = ["coin_chest", "xp_chest", "starter_cache", "event_chest", "work_chest"]


def test_de_vaste_kisten_en_de_vondsten_zijn_er():
    namen = {p.stem for p in BESTANDEN}
    assert {f"open_{n}" for n in VAST} <= namen
    assert len(namen) == 23, "5 vaste kisten, 6 eventvondsten en 12 werkvondsten"


@pytest.mark.parametrize("pad", BESTANDEN, ids=lambda p: p.stem)
def test_de_animatie_speelt_een_keer_kort_en_eindigt_open(pad):
    ruw = pad.read_bytes()
    assert len(ruw) <= 600 * 1024, "te groot om op een telefoon meteen te tonen"
    assert b"NETSCAPE" not in ruw, "een lusblok: dan speelt hij eindeloos door"
    with Image.open(pad) as gif:
        assert gif.size == (384, 384) and gif.n_frames > 10
        duur, eerste, laatste = 0, None, None
        for i in range(gif.n_frames):
            gif.seek(i)
            beeld = gif.convert("RGBA")
            duur += gif.info["duration"]
            eerste = eerste or beeld
            laatste = beeld
    assert 1800 <= duur <= 2400, f"{duur} ms"
    for beeld in (eerste, laatste):
        assert beeld.getpixel((0, 0))[3] == 0 and beeld.getbbox(), "doorzichtig rondom, met een kist erop"
    assert eerste.tobytes() != laatste.tobytes(), "de eindstand is de open kist, niet de dichte"
