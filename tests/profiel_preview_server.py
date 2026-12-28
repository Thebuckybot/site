"""Een lokale server om profile.html ("My Profile") te bekijken (VM-stap 1c, december 2026).

Dit is GEEN backend: tests/vm_preview_server.py met drie vlaggen aan en er de kaartroutes en het instellingenregister bij.
Er gaat niets naar api.buckybot.app. Alles is verzonnen.

  python tests/profiel_preview_server.py                 je begint uitgelogd: kies "operator" of "nova"
  python tests/profiel_preview_server.py --flag off      zoals de echte site nu: My Profile is niet open
  python tests/profiel_preview_server.py --port 9000     een andere poort (standaard 8972)
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vm_preview_server as vm                                                    # noqa: E402
from test_mijn_profiel import ITEMS, REGISTER, STAAT                              # noqa: E402


def stel_in(stand, aan: bool) -> None:
    """De vlaggen en de routes die de VM-voorbeeldserver niet kent."""
    vlaggen = {"my_profile": aan, "kaart_editor": True, "vm_pagina": True, "premium": False}
    stand.features = (200, json.dumps({"features": vlaggen, "site": {"version": "v2"}}))
    stand.vast.update({
        "/api/v1/kaart/catalogus": (200, json.dumps({"ok": True, "data": {"versie": "x", "items": ITEMS}})),
        "/api/v1/me/kaart": (200, json.dumps({"ok": True, "data": STAAT})),
        "/api/vm/settings/register": (200, json.dumps(REGISTER)),
    })


def main() -> None:
    p = argparse.ArgumentParser(description="Local preview of profile.html with a made-up login. Nothing is real.")
    p.add_argument("--port", type=int, default=8972)
    p.add_argument("--flag", choices=("on", "off"), default="on")
    a = p.parse_args()
    srv, stand, adres = vm.maak(a.port, kies=True)
    stel_in(stand, a.flag == "on")
    print(f"Open {adres}/login?redirect=profile.html   (Ctrl+C stops the server)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
