"""Een lokale backend voor de browsertests van de SOC-regelbouwer v2 (B4).

WAT ECHT IS en wat niet:
  ECHT   de blueprint `api.soc` van de backend, dus de echte routes, de echte validator (`soc_boom`),
         de echte parser en formatter (`soc_expressie`), registry v2 en de echte foutvormen;
  ECHT   het testpaneel: `soc_gateway.toets` roept hier de ECHTE bot-engine aan
         (`bucky1.0/integration/soc_toets.py`, dezelfde functie als `/internal/soc/toets`);
  NEP    de regeltabel (een woordenboek in het geheugen, met dezelfde oppervlakte als de provider),
         de rechten, het planplafond en de sessie. Geen MySQL, geen Discord, geen netwerk.

Dus: de koppeling tussen de site en de backend-contracten is hier echt getest, maar NIET tegen de
productiedatabase of de gedeployde backend.

DRAAIEN (door de test zelf gestart, of los):
    python tests/soc_bouwer_server.py 8897
Omgevingsvariabelen: SOC_BACKEND_DIR (standaard C:\\work\\bucky-logboek\\backend), SOC_BOT_DIR (..\\bucky1.0).

Besturing tijdens een test (POST JSON): /__h/reset  {rules, kolom, else_kolom, schrijven, lezen, limiet, bot_weg}
1.9.0: `else_kolom` (standaard aan) speelt de kolom van migratie 0156 na; uit = een backend zonder If false-tak.
1.9.1: `telling` = wat soc_provider.else_telling teruggeeft (de Test mode-cijfers van Everything else).
Tegen een backend van 1.8.1 bestaat `has_else_column` niet; dan doet de winkel gewoon niets met de else-tak.
"""
from __future__ import annotations

import json
import os
import sys

BACKEND = os.environ.get("SOC_BACKEND_DIR", r"C:\work\bucky-logboek\backend")
BOT = os.environ.get("SOC_BOT_DIR", os.path.join(os.path.dirname(BACKEND), "bucky1.0"))
sys.path.insert(0, BACKEND)
sys.path.insert(1, BOT)

import asyncio  # noqa: E402

from flask import Flask, jsonify, request, session  # noqa: E402

from api import soc as api_soc  # noqa: E402
from providers import soc_provider  # noqa: E402
from services import plan_limits, soc_gateway, soc_service  # noqa: E402

G = "777"


class Winkel:
    def __init__(self):
        self.reset({})

    def reset(self, cfg):
        self.regels = {}
        self.volgende = 1
        self.kolom = cfg.get("kolom", True)
        self.else_kolom = cfg.get("else_kolom", True)
        self.uitz_kolom = cfg.get("uitz_kolom", True)            # 1.9.0: kolom van 0157
        self.limiet = cfg.get("limiet", 10)
        self.schrijven = cfg.get("schrijven", True)
        self.lezen = cfg.get("lezen", True)
        self.bot_weg = cfg.get("bot_weg", False)
        self.log = []
        # De directory van de bot ({roles, channels, stale}); zonder: onbereikbaar, dus geen waarschuwingen.
        self.directory = cfg.get("directory")
        # 1.9.1: wat de bot in Test mode telde voor de Everything else-tak (soc_provider.else_telling). Nooit een database.
        self.telling = cfg.get("telling") or {"evaluated": 0, "matched": 0, "else": 0, "unknown": 0, "examples": [],
                                              "days": 7, "windows": 0, "else_percent": None}
        for r in cfg.get("rules", []):
            rid = self.volgende
            self.volgende += 1
            self.regels[rid] = {"id": rid, "guild_id": G, "enabled": r.get("enabled", 1), "is_system": r.get("is_system", 0),
                                "run_state": r.get("run_state", "enforce"), "name": r["name"], "event_type": r["event_type"],
                                "conditions": r["conditions"], "actions": r["actions"], "severity": r.get("severity", 2),
                                "else_actions": r.get("else_actions"), "exceptions": r.get("exceptions")}

    # --- het oppervlak van soc_provider dat de service gebruikt ---
    def has_run_state(self):
        return self.kolom

    def has_else_column(self):
        return self.else_kolom

    def has_exceptions_column(self):
        return self.uitz_kolom

    def count_rules(self, gid):
        return len(self.regels)

    def count_enabled_rules(self, gid):
        return sum(1 for r in self.regels.values() if r["enabled"])

    def create_rule(self, guild_id, **kw):
        self.log.append(["create", kw.get("run_state")])
        rid = self.volgende
        self.volgende += 1
        self.regels[rid] = {"id": rid, "guild_id": guild_id, "enabled": 1, "is_system": 0,
                            "run_state": kw.get("run_state", "enforce"),
                            **{k: kw[k] for k in ("name", "event_type", "conditions", "actions", "severity")},
                            "else_actions": kw.get("else_actions") or None, "exceptions": kw.get("exceptions") or None}
        self.log.append(["else", kw.get("else_actions")])
        return rid

    def update_rule(self, guild_id, rule_id, **kw):
        self.log.append(["update", kw.get("run_state")])
        r = self.regels[rule_id]
        r.update({k: kw[k] for k in ("name", "event_type", "conditions", "actions", "severity")})
        if kw.get("run_state") is not None:
            r["run_state"] = kw["run_state"]
        if self.else_kolom and "else_actions" in kw:
            r["else_actions"] = kw["else_actions"] or None
        if self.uitz_kolom and kw.get("exceptions") is not None:
            r["exceptions"] = kw["exceptions"] or None
        self.log.append(["else", kw.get("else_actions")])
        return 1

    def _rij(self, r):
        return {"id": r["id"], "name": r["name"], "event_type": r["event_type"], "conditions_json": json.dumps(r["conditions"]),
                "actions_json": json.dumps(r["actions"]), "severity": r["severity"], "enabled": r["enabled"],
                "is_system": r["is_system"], "run_state": r["run_state"] if self.kolom else "enforce", "created_at": None,
                **({"else_actions_json": json.dumps(r["else_actions"]) if r.get("else_actions") else None} if self.else_kolom else {}),
                **({"exceptions_json": json.dumps(r["exceptions"]) if r.get("exceptions") else None} if self.uitz_kolom else {})}

    def get_rule(self, guild_id, rule_id):
        r = self.regels.get(rule_id)
        return self._rij(r) if r and str(r["guild_id"]) == str(guild_id) else None

    def list_rules(self, gid):
        return [self._rij(r) for r in self.regels.values()]

    def delete_rule(self, *a):
        self.regels.pop(a[1], None)

    def toggle_rule(self, *a):
        pass

    def get_rule_enabled(self, *a):
        return {"enabled": 1}

    def else_telling(self, guild_id, rule_id, dagen):
        return dict(self.telling)


winkel = Winkel()
for naam in ("has_run_state", "has_else_column", "has_exceptions_column", "count_rules", "count_enabled_rules", "create_rule", "update_rule", "get_rule",
             "list_rules", "delete_rule", "toggle_rule", "get_rule_enabled", "else_telling"):
    setattr(soc_provider, naam, getattr(winkel, naam))
plan_limits.soc_rule_limit = lambda gid: winkel.limiet
plan_limits.plan_for_guild = lambda gid: plan_limits.FREE
api_soc.is_admin_or_whitelisted = lambda uid, tok, gid: winkel.lezen
api_soc.can_edit_security_settings = lambda uid, tok, gid: winkel.schrijven
# 1.9.1: het terugzetten naar Test mode schrijft een auditregel. Nooit naar een echte database: in het log van de winkel.
try:
    from providers import soc_export_provider  # noqa: E402
    soc_export_provider.write_audit = lambda gid, uid, actie, *rest: winkel.log.append(["audit", actie])
except ImportError:                              # een backend zonder export (van voor B6)
    pass


def toets_echt(event_type, conditions, sample):
    """De echte bot-engine, zonder netwerk."""
    if winkel.bot_weg:
        raise soc_service.SocError("The test service is not reachable right now. Try again in a minute.", 503)
    from integration import soc_toets
    try:
        return asyncio.run(soc_toets.toets(event_type, conditions, sample))
    except soc_toets.ToetsFout as fout:
        raise soc_service.SocError(str(fout)[:300], 400) from None


soc_gateway.toets = toets_echt
if hasattr(soc_service, "soc_directory"):        # pas vanaf backend 1.1.0
    soc_service.soc_directory.haal = lambda gid: winkel.directory

app = Flask(__name__)
app.secret_key = "test"
app.register_blueprint(api_soc.bp)


@app.before_request
def _sessie():
    session["user_id"] = "1"
    session["access_token"] = "tok"


@app.route("/__h/reset", methods=["POST"])
def reset():
    winkel.reset(request.get_json(silent=True) or {})
    return jsonify({"ok": True})


@app.route("/__h/rules")
def rules():
    return jsonify({"rules": list(winkel.regels.values()), "log": winkel.log})


@app.after_request
def _cors(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    return resp


if __name__ == "__main__":
    poort = int(sys.argv[1]) if len(sys.argv) > 1 else 8897
    app.run(port=poort, threaded=True, use_reloader=False)
