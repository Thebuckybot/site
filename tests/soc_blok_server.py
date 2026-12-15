"""Een lokale backend voor de browsertests van Export block / Import block (B6): soc_bouwer_server.py plus de sleutel en de rollen.

WAT ECHT IS: alles uit soc_bouwer_server.py (de echte routes en validator) EN de echte export/import (`services.soc_export`:
ondertekenen, controleren, schema, voorbeeld, token, bevestigen) met een TESTSLEUTEL uit de omgeving van dit proces.
WAT NEP IS: de regeltabel (geheugen), de rechten, de rollen van de server (een lijst die de test zet), de auditregel (een lijst).
Geen MySQL, geen Discord, geen netwerk, geen echte sleutel.

DRAAIEN:   python tests/soc_blok_server.py 5221        (SOC_BACKEND_DIR wijst naar de backend-worktree)
Besturing tijdens een test (POST JSON): /__h/blok {keys: bool, roles: [id], ocr: bool}, en alles van /__h/reset.
"""
from __future__ import annotations

import os
import sys

HIER = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HIER)

TESTSLEUTEL = "TESTSLEUTEL-b6-" + "z" * 48
os.environ["SOC_EXPORT_HMAC_KEYS"] = f"k1:{TESTSLEUTEL}"
os.environ["SOC_EXPORT_ACTIVE_KID"] = "k1"
os.environ.pop("SOC_EXPORT_REVOKED_KIDS", None)

import soc_bouwer_server as SB  # noqa: E402  (zet ook sys.path naar de backend)
from datetime import datetime, timedelta, timezone  # noqa: E402

from flask import g, jsonify, request  # noqa: E402

from providers import soc_export_provider  # noqa: E402
from services import plan_limits, sessions, soc_export, soc_service  # noqa: E402

winkel = SB.winkel
STAND = {"roles": {"223456789012345678", "323456789012345678"}, "audit": [], "ocr": False}


def create_many(guild_id, rijen, created_by, run_state, limiet):
    if len(winkel.regels) + len(rijen) > limiet:
        raise soc_export_provider.PlafondBereikt(len(winkel.regels), limiet)
    ids = []
    for r in rijen:
        rid = winkel.volgende
        winkel.create_rule(guild_id, name=r["name"], event_type=r["event_type"], conditions=r["conditions"], actions=r["actions"],
                           severity=r["severity"], run_state=run_state,
                           **({"else_actions": r["else_actions"]} if r.get("else_actions") else {}))
        ids.append(rid)
    return ids


soc_export_provider.create_many = create_many
soc_export_provider.write_audit = lambda guild_id, user_id, actie, resultaat, reden, details: STAND["audit"].append(
    {"actie": actie, "resultaat": resultaat, "reden": reden, "details": details})
soc_export._haal_rollen = lambda gid: set(STAND["roles"])
soc_export._haal_kanalen = lambda gid: set()
plan_limits.soc_ocr_daily = lambda gid: 200
SB.soc_gateway  # noqa: B018  (de bot-engine van het testpaneel blijft zoals in soc_bouwer_server)


@SB.app.before_request
def _sessierij():
    g.bucky_session = sessions.SessionInfo(id=1, user_id=1, client="web", expires_at=datetime.now(timezone.utc) + timedelta(hours=1))


@SB.app.route("/__h/blok", methods=["POST"])
def blok():
    cfg = request.get_json(silent=True) or {}
    if "keys" in cfg:
        if cfg["keys"]:
            os.environ["SOC_EXPORT_HMAC_KEYS"] = f"k1:{TESTSLEUTEL}"
        else:
            os.environ.pop("SOC_EXPORT_HMAC_KEYS", None)
    if "roles" in cfg:
        STAND["roles"] = set(cfg["roles"])
    if "ocr" in cfg:
        soc_service.OCR_ENABLED = bool(cfg["ocr"])
    soc_export.vergeet_alle_tokens()
    return jsonify({"ok": True, "audit": STAND["audit"]})


@SB.app.route("/__h/audit")
def audit():
    return jsonify(STAND["audit"])


if __name__ == "__main__":
    poort = int(sys.argv[1]) if len(sys.argv) > 1 else 5221
    SB.app.run(port=poort, threaded=True, use_reloader=False)
