"""Verzonnen antwoorden voor vm_preview_server.py (stap 1a2 en 1b).

Alles hier is bedacht: namen, bedragen, lekken en post. De VORM is overgenomen uit de backend (tak spoor-vm):
api/mail.py, api/leaks.py, api/player.py, api/org.py, api/coding.py, api/worldcontent.py, api/devposts.py,
api/vm_storage.py en services/leaderboard_service.py. Verandert daar een veld, dan hoort het hier ook te veranderen.

Twee accounts, zodat een wissel van gebruiker te zien is: "operator" zit in CyTek en heeft post, "nova" zit nergens in.
"""
from __future__ import annotations

import datetime as dt
import itertools
import json
import os
import pathlib
import re
import time
from email.utils import format_datetime

OPERATOR = {"id": "100000000000000001", "username": "operator", "discriminator": "0", "avatar": None}
NOVA = {"id": "100000000000000002", "username": "nova", "discriminator": "0", "avatar": None}
ACCOUNTS = {"operator": OPERATOR, "nova": NOVA}

SEND_LIMIT, SEND_WINDOW, MAX_RECIPIENTS, LIJST, BLAD = 10, 60, 20, 10, 25
#: Mail, zoals backend/services/mail_service.py: zo lang blijft iets in Deleted, zoveel berichten bekijkt een zoekvraag, en onder deze namen schrijft Bucky zelf.
MAIL_WEG, MAIL_ZOEK, MAIL_BUCKY = 30 * 86400, 200, {f"{n}@bucky.net" for n in ("bucky", "deleted-user", "operator", "security", "support", "system", "unknown")}
#: Gelijk aan services/vm_storage.py (tests/test_vm_opslag_regels.py vergelijkt ze).
TEKSTVERSIE = "2026-12-29"
GRENZEN = {"file_bytes": 24 * 1024, "files": 100, "folders": 40, "bytes": 256 * 1024, "gone": 200, "depth": 6, "name": 64, "path": 255, "changes": 1360}
TE_VEEL = {"files": "You have reached the limit of 100 files.", "folders": "You have reached the limit of 40 folders.", "bytes": "Your saved files are at the limit of 256 KB together.",
           "gone": "Too many start files were removed."}
#: Een ding in de prullenbak, of iets wat daarin zat. Na dertig dagen is het weg.
BAK = re.compile(r"trash/[a-z0-9]{8}(?:/(.+))?", re.DOTALL)
NAAM = re.compile(r"(?!\.+$)[A-Za-z0-9._()-](?:[A-Za-z0-9._ ()-]{0,62}[A-Za-z0-9._()-])?")
BAK_DAGEN = 30


def _nu():
    return dt.datetime.now(dt.timezone.utc)


def _geleden(**d):
    """Zoals de organisatieroutes: UTC zonder zone erachter."""
    return (_nu() - dt.timedelta(**d)).replace(tzinfo=None, microsecond=0).isoformat()


def _over(**d):
    return _geleden(**{k: -v for k, v in d.items()})


def _keur_pad(pad):
    """Waarom de backend hier niets bewaart (services/vm_storage.py, keur_pad), of None."""
    if not isinstance(pad, str) or len(pad) > GRENZEN["path"]:
        return "That path is too long."
    wortel, _, rest = pad.removeprefix("/").partition("/")
    if not (pad.startswith("~/") or (pad.startswith("/") and wortel in ("downloads", "logs", "mail", "projects", "targets"))) or not rest:
        return "Files in this place are not saved."
    return _keur_namen(rest, GRENZEN["depth"])


def _keur_namen(rest, diep):
    if rest.count("/") >= diep:
        return f"Folders can be {GRENZEN['depth']} levels deep."
    for naam in rest.split("/"):
        if not NAAM.fullmatch(naam):
            return "Names can have letters, numbers, spaces and . _ - ( ), up to 64 characters."
        if naam.removesuffix(".py").lower() in ("bucky", "sys", "os", "socket", "__init__"):
            return "That name is reserved."
    return None


def _keur_plek(pad, w):
    """(waarom deze wijziging daar niet kan, waar het vandaan komt als het een ding in de prullenbak is)."""
    if not pad.startswith("trash/"):
        return _keur_pad(pad), None
    m = BAK.fullmatch(pad)
    if not m:
        return "That place in the Trash does not exist.", None
    if m[1] is not None:
        return _keur_namen(m[1], GRENZEN["depth"] - 1), None
    return (_keur_pad(w.get("original_path")), w.get("original_path")) if w["kind"] else (None, None)


def _keur_tekst(tekst):
    """(status, zin, code) waarom deze tekst niet bewaard wordt, of None."""
    try:
        groot = len(tekst.encode())
    except UnicodeEncodeError:
        return 400, "Only text can be saved.", "not_text"
    if groot > GRENZEN["file_bytes"]:
        return 413, "A saved file can be 24 KB at most.", "file_too_large"
    return (400, "This looks like a real secret. Remove it before saving.", "looks_secret") if "PRIVATE KEY" in tekst else None


def _boven(pad):
    """Elke map boven dit pad."""
    delen = pad.split("/")
    return ["/".join(delen[:i]) for i in range(len(delen) - 1, 1, -1)]


def _onder_een_bestand(rijen):
    """De paden die onder een tekstbestand staan. Dat kan niet: een bestand is geen map."""
    return [p for p, r in rijen.items() if r["kind"] in ("text", "dir", "start") and any(rijen.get(b, {}).get("kind") == "text" for b in _boven(p))]


def _vrije_plek(pad, rijen):
    """Een plek naast dit pad die nog vrij is. Is de map erboven zelf een bestand, of past de naam er niet in, dan een map hoger."""
    map_, _, naam = pad.rpartition("/")
    while "/" in map_[1:] and (len(map_) > 190 or any(rijen.get(b, {}).get("kind") == "text" for b in (map_, *_boven(map_)))):
        map_ = map_.rpartition("/")[0]
    m = re.fullmatch(r"(.+?)(\.[^.]{0,15})?", naam)
    for n in itertools.count(2):
        eind = f" ({n}){m[2] or ''}"
        vrij = f"{map_}/{m[1][:64 - len(eind)]}{eind}"
        if not any(p == vrij or p.startswith(f"{vrij}/") for p in rijen):
            return vrij


# ---------------------------------------------------------------------------
# Organisaties
# ---------------------------------------------------------------------------
_ORGS = [
    (1, "cytek", "CyTek Industries", "⧁", "#E0A210", "cytek", "Engineer the next layer of the Grid.", 61200, 9, 14),
    (4, "vanta", "Vanta Collective", "▽", "#2BE04A", "vanta", "The Grid is no one's property.", 43500, 8, 12),
    (3, "aether", "Aether Systems", "⯂", "#102A54", "aether", "Order through architecture.", 30100, 7, 11),
    (2, "nulldiv", "Null Division", "∅", "#626C7E", "null", "Leave no trace. Trust no one. Move clean.", 22400, 8, 10),
]
_MATERIAAL = {"edge_erase": 0.0, "glitch": 0.0, "grid": 0.5, "noise": 0.035, "scan": 0.6, "void": 0.85, "img_sat": 1.0}


def _thema(o):
    map_ = f"https://buckybot.app/assets/images/orgs/{o[5]}/{o[5]}"
    materiaal = {**_MATERIAAL, "glitch": 0.35, "edge_erase": 0.5, "img_sat": 0.6} if o[1] == "nulldiv" else _MATERIAAL
    return {"color": o[4], "avatar_url": f"{map_}_avatar.png", "banner_url": f"{map_}_banner.png", "tagline": o[6],
            "description": f"{o[2]} is one of the four founding organizations.", "material": dict(materiaal)}


def _stub(org_id):
    o = next(o for o in _ORGS if o[0] == org_id)
    return {"id": o[0], "slug": o[1], "name": o[2], "emblem": o[3]}


def _standings():
    return [{"org_id": o[0], "slug": o[1], "name": o[2], "emblem": o[3], "rep": o[7], "active": o[8], "members": o[9],
             "score": o[7] // o[8], "theme": _thema(o)} for o in _ORGS]


def _overzicht():
    o = _ORGS[0]
    return {"org_id": 1, "slug": o[1], "name": o[2], "emblem": o[3], "rep": o[7], "members": o[9], "active": o[8], "invite": None,
            "theme": _thema(o), "leader_id": "100000000000000777",
            "treasury": {"balance": 1284500, "bank_balance": 402300, "total_donated": 9120000},
            "credits": {"earned": 7, "spent": 4, "available": 3},
            "campaign": {"id": 12, "title": "New relay for sector 9", "goal": 2000000, "raised": 1284500, "from_bank": 150000, "percent": 64,
                         "status": "active", "deadline": _over(days=9), "started_by": "100000000000000777", "ended_at": None, "full": False,
                         "donors": [{"user_id": "100000000000000777", "amount": 520000}, {"user_id": OPERATOR["id"], "amount": 310500},
                                    {"user_id": "100000000000000431", "amount": 204000}, {"user_id": "100000000000000208", "amount": 100000}]},
            "term_number": 2, "term_started_at": _geleden(days=40), "term_ends_at": _over(days=50), "term_days_left": 49, "term_percent": 44,
            "term_started": True, "payout_due_at": _over(days=50)}


_KIJKER = {"user_id": OPERATOR["id"], "org_id": 1, "rank": "officer", "specialisation": "defence", "contribution": 48200,
           "season_contribution": 9100, "personal_rep": 1840, "joined_at": "2026-05-02T18:20:00"}
_RENTE = {"enabled": True, "base": 1.5, "org": 0.75, "rank": 0.4, "upgrades": 0.5, "total": 3.15, "every_days": 30, "rep_per_active_member": 6800}


def _doel(key, how, unit, target, value, measure="count", per=1):
    return {"key": key, "how": how, "event": key, "measure": measure, "per": per, "unit": unit, "target": target, "value": value, "done": value >= target}


def _challenges():
    def kaart(id_, key, cad, cat, title, blurb, scope, eind, reward, doelen):
        af = sum(d["done"] for d in doelen)
        return {"id": id_, "definition_key": key, "cadence": cad, "category": cat, "title": title, "blurb": blurb, "scope": scope,
                "starts_at": _geleden(hours=8), "ends_at": eind, "reward": reward, "objectives": doelen, "done": af == len(doelen),
                "completed_objectives": af, "standings": []}
    return [
        kaart(41, "steady_hands", "daily", "economic", "Steady hands", "Keep the lights on for a day.", "org", _over(hours=9),
              {"shards": 4000, "rep": 40}, [_doel("shift", "Work a shift", "shift", 3, 3), _doel("deposit", "Put shards in the bank", "", 20000, 20000, "amount")]),
        kaart(42, "code_review", "weekly", "skill", "Code review", "Solve the daily code task on BuckyNet.", "org", _over(days=4),
              {"shards": 18000, "rep": 160, "chests": 1}, [_doel("coding", "Solve the day's code task", "task", 4, 1), _doel("word", "Clear a word board", "board", 10, 6)]),
        kaart(43, "grid_sweep", "monthly", "cooperation", "Grid sweep", "All four factions race to the same total.", "global", _over(days=17),
              {"shards": 60000, "rep": 500, "org_shards": 250000}, [_doel("scan", "Run a scan", "scan", 120, 34)]),
    ]


_CATALOGUS = {
    "definitions": [
        {"key": k, "title": t, "blurb": b, "scope": s, "category": c, "cadences": ["daily", "weekly", "monthly"], "needs_vm": vm,
         "objectives": [{"key": "a", "event": "a", "how": how, "measure": "count", "per": 1, "unit": unit,
                         "target": {"daily": {"min": 2, "max": 4}, "weekly": {"min": 8, "max": 14}, "monthly": {"min": 30, "max": 50}}, "cooldown_seconds": cd}],
         "reward": {"daily": {"shards": {"min": 3000, "max": 5000}, "rep": {"min": 30, "max": 50}},
                    "weekly": {"shards": {"min": 15000, "max": 22000}, "rep": {"min": 140, "max": 200}},
                    "monthly": {"shards": {"min": 50000, "max": 80000}, "rep": {"min": 400, "max": 600}}}}
        for k, t, b, s, c, how, unit, cd, vm in (
            ("steady_hands", "Steady hands", "Keep the lights on.", "org", "economic", "Work a shift", "shift", 0, False),
            ("code_review", "Code review", "Read, think, answer.", "org", "skill", "Solve the day's code task", "task", 0, True),
            ("grid_sweep", "Grid sweep", "Everybody scans.", "global", "cooperation", "Run a scan", "scan", 60, False),
            ("night_watch", "Night watch", "Hold the line while the others sleep.", "org", "defence", "Block an attack", "block", 0, False))],
    "cadences": {"daily": {"target_multiplier": 1, "reward_multiplier": 1}, "weekly": {"target_multiplier": 4, "reward_multiplier": 5},
                 "monthly": {"target_multiplier": 14, "reward_multiplier": 18}},
    "cooldown_seconds": 60,
}


def _upgrades():
    def u(key, name, blurb, cat, level, prices):
        return {"key": key, "name": name, "blurb": blurb, "category": cat, "level": level, "max_level": len(prices),
                "next_price": prices[level] if level < len(prices) else None, "maxed": level >= len(prices)}
    return {"enabled": True, "credits": {"earned": 7, "spent": 4, "available": 3},
            "categories": [{"key": "defence", "name": "Defence", "blurb": ""}, {"key": "economy", "name": "Economy", "blurb": ""}, {"key": "attack", "name": "Attack", "blurb": ""}],
            "items": [u("firewall_mesh", "Firewall mesh", "Every member's firewall counts one level higher.", "defence", 2, [1, 2, 3]),
                      u("tripwire", "Tripwire", "Your members hear about an attack ten minutes sooner.", "defence", 0, [2, 4]),
                      u("bank_relations", "Bank relations", "More interest on every member's bank balance.", "economy", 1, [1, 2, 3, 5]),
                      u("supply_line", "Supply line", "Shifts pay a little more.", "economy", 3, [1, 1, 2])]}


def _oorlog():
    def aanval(id_, att, tgt, status, onthuld, geraakt, totaal, **x):
        return {"id": id_, "incoming": tgt == 1, "attacker": _stub(att), "target": _stub(tgt), "grade": 2, "status": status, "revealed": onthuld,
                "defence_level": 1, "members_total": totaal, "members_hit": geraakt, "progress": round(geraakt / totaal, 3), "rep_penalty": 0,
                "bank_taken": 0, "started_at": _geleden(hours=5), "ends_at": x.get("eind"), "finished_at": x.get("klaar")}
    return {"enabled": True, "incoming": [aanval(9, 2, 1, "running", 2, 5, 14, eind=_over(hours=7))], "outgoing": [aanval(10, 1, 4, "running", 3, 4, 12, eind=_over(hours=3))],
            "history": [aanval(7, 3, 1, "finished", 1, 11, 13, klaar=_geleden(days=6)), aanval(6, 1, 2, "finished", 2, 10, 10, klaar=_geleden(days=12))], "peace": None}


_LEDEN = [("100000000000000777", "leader", 6, 210400, 31000), ("100000000000000431", "council", 5, 98700, 12400), (OPERATOR["id"], "officer", 3, 48200, 9100),
          ("100000000000000208", "specialist", 2, 22000, 4100), ("100000000000000219", "member", 1, 9100, 0), ("100000000000000222", "recruit", 0, 300, 300)]


# ---------------------------------------------------------------------------
# BuckyNet
# ---------------------------------------------------------------------------
_INCIDENTEN = [
    ("LEAK-0003", "Relay 7 credential spill", "severe", 4, 6, 2), ("LEAK-0002", "Static Den paste", "medium", 3, 3, 9), ("LEAK-0001", "Old arcade backup", "low", 2, 2, 31)]


def _lekken():
    namen = [("operator", OPERATOR["id"]), ("nova", NOVA["id"]), ("glasswing", "100000000000000431"), ("quiet_ivy", "100000000000000208"), ("patch-notes", "100000000000000777")]
    uit = []
    for i, (naam, uid) in enumerate(namen * 3):
        inc = _INCIDENTEN[i % 3]
        uit.append({"user_id": uid, "handle": naam, "email": f"{naam}@bucky.net", "masked_credential": ("4·· 7", "· 12 ·", "9 · · ·")[i % 3].replace(" ", ""),
                    "real_revealed_count": 1 + i % 3, "severity": inc[2], "incident_title": inc[1], "incident_id": inc[0], "leaked_at": _geleden(days=inc[5], hours=i)})
    return uit


def _incidenten():
    return [{"incident_id": i, "title": t, "severity": s, "affected_operators": a, "exposure_count": e, "first_seen": _geleden(days=d + 1), "last_seen": _geleden(days=d)}
            for i, t, s, a, e, d in _INCIDENTEN]


def _incident(id_, pagina):
    inc = next((i for i in _incidenten() if i["incident_id"].lower() == id_.lower()), None)
    if not inc:
        return 404, {"available": True, "found": False, "incident": None}
    rijen = [r for r in _lekken() if r["incident_id"] == inc["incident_id"]]
    return 200, {"available": True, "found": True, "incident": {**inc, "description": f"{inc['title']} is a {inc['severity']}-severity credential-exposure incident on BuckyNet.",
                 "operators": rijen, "page": 1, "pages": 1, "per_page": 50, "total": len(rijen)}}


def _warroom(vraag):
    items = [{"id": 90 - i, "attack_id": 10, "victim_id": uid, "handle": naam, "email": f"{naam}@bucky.net", "victim_org": _stub(4 if i % 2 else 2), "masked_code": code,
              "revealed": 4 - code.count("·"), "combinations": 10 ** code.count("·"), "leaked_at": _geleden(hours=i * 5 + 1), "age_hours": i * 5 + 1.0}
             for i, (naam, uid, code) in enumerate([("glasswing", "100000000000000431", "47·1"), ("quiet_ivy", "100000000000000208", "·20·"), ("nova", NOVA["id"], "9···"), ("low_orbit", "100000000000000219", "·13·")])]
    org = vraag.get("victim_org")
    gekozen = [i for i in items if not org or str(i["victim_org"]["id"]) == org]
    code = re.sub(r"[^\d]", "·", vraag.get("code") or "")
    if code:
        gekozen = [i for i in gekozen if all(c == "·" or i["masked_code"][n:n + 1] == c for n, c in enumerate(code[:4]))]
    if vraag.get("sort") == "revealed":
        gekozen = sorted(gekozen, key=lambda i: -i["revealed"])
    return {"items": gekozen, "next_cursor": None, "sort": vraag.get("sort") or "recent", "sorts": ["recent", "revealed", "victim"], "total": len(gekozen), "page_size": 25, "retention_days": 10,
            "sources": [{**{"org_id": o, **{k: v for k, v in _stub(o).items() if k != "id"}}, "count": 2, "latest": _geleden(hours=1)} for o in (2, 4)], "pattern": None}


def _wereld():
    def item(slug, domain, title, summary, body, cat, tags, dagen, featured=False, priority="normal"):
        return {"id": abs(hash(slug)) % 9999, "slug": slug, "domain": domain, "title": title, "summary": summary, "body": body, "category": cat, "author": "Grid Desk", "tags": tags,
                "featured": featured, "priority": priority, "published_at": _geleden(days=dagen), "created_at": _geleden(days=dagen)}
    return [
        item("relay-7-back", "announcement", "Relay 7 is back", "The relay that dropped on Sunday carries traffic again.",
             "## What happened\n\nRelay 7 went quiet for six hours. A certificate had run out.\n\n- Mail kept working\n- Search was slower\n\nRead more on [BuckyWiki](bucky://wiki).", "news", ["relay", "grid"], 1, True),
        item("winter-schedule", "world_event", "The winter schedule", "Quiet hours, and what stays open.", "The Range closes early on the 25th. Everything else stays open.", "event", ["schedule"], 3),
        item("relay-7-outage", "incident", "Relay 7 outage", "Six hours without a route through sector 9.", "**Closed.** The certificate was renewed at 04:10.", "outage", ["relay"], 1, False, "high"),
        item("mail-delay", "incident", "Mail arrives late", "Some messages took ten minutes.", "Fixed. Nothing was lost.", "mail", ["mail"], 6),
        item("node-swap", "maintenance", "Node swap in sector 4", "Fifteen minutes on Thursday night.", "Work starts at 02:00 UTC. Search may be slow.", "planned", ["sector-4"], -2),
    ]


def _devposts():
    basis = {"author": "Bucky Dev", "media": [], "visibility": "public", "status": "published"}
    return [{**basis, "id": 2, "slug": "calmer-browser", "title": "A calmer browser", "summary": "Tabs, bookmarks and a cleaner address bar.", "category": "patch_notes", "tags": ["patch", "browser"],
             "body": "The browser was rebuilt.\n\n- Tabs appear when you need them\n- The star saves a page\n\n```\nopen bucky://dev\n```", "featured": True, "priority": "normal", "published_at": _geleden(days=2), "created_at": _geleden(days=2)},
            {**basis, "id": 1, "slug": "mail-moves", "title": "Mail moves in", "summary": "One mailbox for everything that is sent to you.", "category": "announcement", "tags": ["mail"],
             "body": "Mail now lives in its own app.", "featured": False, "priority": "normal", "published_at": _geleden(days=12), "created_at": _geleden(days=12)}]


def _profiel(wie, prive):
    org = {**_stub(1), "id": "cytek", "color": "#E0A210", "tagline": _ORGS[0][6], "rank": "officer", "specialisation": "defence", "reputation": 1840, "contribution": 48200, "season_contribution": 9100}
    naam = next((a["username"] for a in ACCOUNTS.values() if a["id"] == wie), None)
    if not naam:
        return None
    if naam == "nova":
        org = None
    openbaar = {"user_id": wie, "level": 34 if org else 3, "prestige": 0, "equipped_title": "Night Shift" if org else None, "titles": ["Night Shift", "First Blood", "Archivist"] if org else [],
                "showcased_achievements": ["Ten in a row", "Clean desk"] if org else [], "showcased_stats": None, "organization": org, "joined": "2026-03-14T10:00:00"}
    if not prive:
        return {**openbaar, "achievements_count": 12 if org else 0}
    return {**openbaar, "xp": 18450, "xp_to_next_level": 24000, "xp_into_level": 18450, "achievements": ["Ten in a row", "Clean desk", "Early bird", "Deep pockets"] if org else [],
            "last_login": _geleden(hours=2), "total_logins": 412, "streak": 9, "hours_worked": 188, "coins": 48210 if org else 500, "bank": 310000 if org else 0, "bank_limit": 1200000,
            "bank_limit_base": 50000, "bank_limit_bonus": 25000, "networth": 502300 if org else 500, "total_given": 21000, "total_received": 9000, "inventory_count": 17, "active_items_count": 2,
            "inventory": {}, "current_arc": "Static", "completed_arcs": ["Prologue"], "unlocked_arcs": ["Prologue", "Static"], "active_quests_count": 1,
            "security": {"bank_code_set": True, "firewall_level": 2, "firewall_active": True, "breached": False, "alert_triggered": False, "last_breached_at": None, "last_breached_by": None,
                         "attack_scripts_count": 1, "active_attack": None, "security_scripts_count": 2, "active_security": "firewall_2", "attack_scripts": ["probe_1"], "security_scripts": ["firewall_1", "firewall_2"]},
            "work": {"job": "Network technician", "daily_shifts_done": 2, "strikes": 0, "hired_since": "2026-09-01", "fired": False},
            "windpark": {"unlocked": True, "farm_level": 3, "datafarm_unlocked": True, "datafarm_level": 1, "energy": 840, "efficiency": 1.12, "stability": 0.94, "sensor": 2},
            "exposures": [{"masked_credential": "4··7", "severity": "medium", "incident_slug": "", "incident_title": "Static Den paste", "leaked_at": _geleden(days=9)}] if org else []}


def _ranglijst(kind, n):
    spelers = [("100000000000000777", 58, "The Architect"), ("100000000000000431", 51, None), (OPERATOR["id"], 34, "Night Shift"), ("100000000000000208", 22, None), ("100000000000000219", 14, None), (NOVA["id"], 3, None)]
    if kind == "org-reputation":
        rijen = [{"rank": i + 1, "org_id": s["slug"], "name": s["name"], "emblem": s["emblem"], "tagline": s["theme"]["tagline"], "color": s["theme"]["color"], "reputation": s["rep"], "members": s["members"],
                  "active": s["active"], "score_label": "reputation per active member", "score_value": s["score"]} for i, s in enumerate(_standings())]
    elif kind in ("richest", "level", "most-leaked"):
        waarde = {"richest": lambda i, lv: None, "level": lambda i, lv: lv, "most-leaked": lambda i, lv: 9 - i}[kind]
        rijen = [{"rank": i + 1, "user_id": uid, "level": lv, "prestige": 0, "equipped_title": titel, "organization": {**_stub(_ORGS[i % 4][0]), "rank": "member", "reputation": 0} if uid != NOVA["id"] else None,
                  "score_label": kind, "score_value": waarde(i, lv)} for i, (uid, lv, titel) in enumerate(spelers)]
    else:
        rijen = []
    return {"available": True, "kind": kind, "limit": n, "count": len(rijen[:n]), "items": rijen[:n]}


# ---------------------------------------------------------------------------
# Wat er te onthouden valt: post, de feed en de opgave van vandaag
# ---------------------------------------------------------------------------
def kap(regel, lang=90):
    return regel if len(regel) <= lang else regel[:lang - 1] + "\u2026"


def mail_adres(naam):
    """Wie op Discord een naam van Bucky zelf heeft, krijgt er iets achter (backend/services/osint_identity.py)."""
    return f"{naam}{'-player' if f'{naam.lower()}@bucky.net' in MAIL_BUCKY else ''}@bucky.net"


def register_pad():
    """Het instellingenregister staat bij de backend: BUCKY_BACKEND, de map ernaast, of de worktree van dezelfde stap (site-vm-1d naast bucky-vm-1d)."""
    site = pathlib.Path(__file__).resolve().parents[1]
    kandidaten = [os.environ.get("BUCKY_BACKEND"), site.parent / "backend", site.parent / f"bucky-{site.name.removeprefix('site-')}" / "backend", site.parent / "bucky-vm" / "backend"]
    for k in kandidaten:
        pad = k and pathlib.Path(k) / "data" / "vm_settings_register.json"
        if pad and pad.is_file():
            return pad
    return None


def register():
    pad = register_pad()
    return json.loads(pad.read_text(encoding="utf-8")) if pad else None


class Wereld:
    def __init__(self):
        self.klok = time.time
        self.berichten: list[dict] = []
        self.bijlagen: dict[int, dict] = {}
        self.verstuurd: dict[str, list[float]] = {}
        self.gezocht: dict[str, list[float]] = {}
        self.feed = [
            {"id": 1, "author_id": "100000000000000777", "author_rank": "leader", "reply_to": None, "body": "The relay is ours for another week. Who takes the night shift on Thursday?", "created_at": _geleden(hours=20), "reports": 0},
            {"id": 2, "author_id": "100000000000000431", "author_rank": "council", "reply_to": 1, "body": "I can do until 03:00.", "created_at": _geleden(hours=19), "reports": 0},
            {"id": 3, "author_id": OPERATOR["id"], "author_rank": "officer", "reply_to": None, "body": "Bank codes changed on my side. Do the same before the attack reaches you.", "created_at": _geleden(hours=3), "reports": 0}]
        self.coding = {"attempts": 0, "solved": False}
        self.kluizen: dict[str, dict] = {}
        self._begin_post()

    # ----- opslag -----
    def kluis(self, wie):
        """Wat er van een speler bewaard is. `leeftijd` is wat zijn account zegt: True, False of None (nog nooit gevraagd)."""
        return self.kluizen.setdefault(wie["id"], {"sinds": None, "leeftijd": None, "hier": False, "rev": 1000, "rijen": {}, "s": {}, "paginas": {}, "begin": 1000})

    def _opslag(self, methode, pad, vraag, lichaam, wie):
        if vraag.get("user_id", wie["id"]) != wie["id"]:
            return 400, {"error": "This works on your own account; 'user_id' can only point to you."}
        k = self.kluis(wie)
        mag = k["leeftijd"] is True or (k["leeftijd"] is None and k["hier"])
        nee = (403, {"error": "Saving your workstation is for players aged 16 or older.", "code": "age_16_required"})
        uit = (403, {"error": "Saving is off, so there is nothing to save to.", "code": "saving_off"})

        def tel(rijen, *soorten):
            uit = {"files": 0, "folders": 0, "gone": 0, "bytes": sum(len(r["content"].encode()) for r in rijen.values())}
            for r in rijen.values():
                uit[{"text": "files", "dir": "folders"}.get(r["kind"], "gone")] += 1
            return {s: uit[s] for s in soorten or uit}

        def gebruikt():
            return tel(k["rijen"], "files", "folders", "bytes")

        nu = f"{dt.datetime.fromtimestamp(self.klok(), dt.timezone.utc):%Y-%m-%dT%H:%M:%SZ}"
        te_oud = f"{dt.datetime.fromtimestamp(self.klok(), dt.timezone.utc) - dt.timedelta(days=BAK_DAGEN):%Y-%m-%dT%H:%M:%SZ}"

        if pad == "storage":
            if methode == "PUT":
                if lichaam.get("text_version") != TEKSTVERSIE:
                    return 409, {"error": "The text about saving has changed. Reload the page to read it.", "code": "text_changed"}
                if k["leeftijd"] is False:
                    return nee
                if k["leeftijd"] is None and lichaam.get("age_16") is not True:
                    return 403, {"error": "Confirm that you are 16 or older to save your workstation.", "code": "age_16_required"}
                k["hier"], k["sinds"], mag = k["leeftijd"] is None, k["sinds"] or f"{_nu():%Y-%m-%dT%H:%M:%SZ}", True
            elif methode == "DELETE":
                k.update(sinds=None, hier=False, rijen={}, s={}, rev=k["rev"] + 1000, begin=k["rev"] + 1000, paginas={})
                return 200, {"saving": False}
            return 200, {"saving": bool(k["sinds"]), "can_save": mag, "age_answered": k["leeftijd"] is not None, "text_version": TEKSTVERSIE, "since": k["sinds"], "limits": GRENZEN, "used": gebruikt()}
        if pad == "storage/export":
            return 200, {"about": "Everything this local preview keeps for you. Nothing is real.", "exported_at": f"{_nu():%Y-%m-%dT%H:%M:%SZ}", "saving": k["sinds"] and {"since": k["sinds"], "text_version": TEKSTVERSIE}, "settings": k["s"], "files": list(k["rijen"].values()), "profile_card": None}
        if pad == "settings" and methode == "GET":
            return 200, {"v": 1, "saving": bool(k["sinds"]), "s": k["s"]}
        if not k["sinds"]:
            return uit
        if pad == "files" and methode == "GET":
            k["rijen"] = {p: r for p, r in k["rijen"].items() if r.get("trashed_at", nu) >= te_oud}
            return 200, {"rev": k["rev"], "files": list(k["rijen"].values()), "used": gebruikt(), "limits": GRENZEN}
        if not mag:
            return nee
        if pad == "settings" and methode == "PATCH":
            # Net als de server: wat gelijk is aan de standaard staat er niet.
            standaard = {s["key"]: s["default"] for s in (register() or {"settings": []})["settings"]} or {"personalisation.mode": "dark", "files.pins": []}
            k["s"] = {s: w for s, w in {**k["s"], **lichaam.get("set", {})}.items() if s not in lichaam.get("unset", []) and not (s in standaard and standaard[s] == w)}
            return 200, {"v": 1, "saving": True, "s": k["s"]}
        if pad != "files" or methode != "POST":
            return None
        if not lichaam.get("tab") or type(lichaam.get("nr")) is not int or type(lichaam.get("rev")) is not int or type(lichaam.get("leaving", False)) is not bool:
            return 400, {"error": "This request has no number.", "code": "bad_request"}
        vorige, eigen = k["paginas"].get(lichaam["tab"], (0, 0))
        if lichaam["nr"] <= vorige or lichaam["rev"] < k["begin"]:
            return 409, {"error": "This request came too late.", "code": "late"}
        weg = lichaam.get("leaving", False)                 # de pagina gaat dicht of uit beeld, dus er is niemand om iets te vragen
        if len(lichaam["changes"]) > GRENZEN["changes"]:
            return 400, {"error": f"Send a list of at most {GRENZEN['changes']} changes.", "code": "bad_request"}
        stapel, geweigerd = {w["path"]: dict(w) for w in lichaam["changes"]}, {}
        for p, w in stapel.items():
            mis, van = _keur_plek(p, w)
            if mis:
                return 400, {"error": mis, "code": "bad_path", "path": p}
            if w["kind"] not in ("text", "dir", "start" if p.startswith("trash/") else "gone", None):
                return 400, {"error": "This change has an unknown kind.", "code": "bad_request", "path": p}
            if w["kind"] and w.get("original_path") != van:
                return 400, {"error": "Only what was moved to the Trash has an original place.", "code": "bad_request", "path": p}
            if mis := _keur_tekst(w.get("content") or ""):
                if not weg:
                    return mis[0], {"error": mis[1], "code": mis[2], "path": p}
                geweigerd[p] = mis[1]
        gebroken = {stapel.pop(p).get("group") for p in geweigerd} - {None}
        if _onder_een_bestand(stapel):
            return 400, {"error": "A file and a folder cannot have the same name.", "code": "bad_request"}
        heeft = lambda p: k["rijen"].get(p, {"rev": 0})["rev"]
        na = lambda: {p: r for p, r in {**k["rijen"], **stapel}.items() if r["kind"]}

        def botsingen():
            anders = [p for p, w in stapel.items() if heeft(p) != w["rev"] and not (w["kind"] is None and p not in k["rijen"])]
            return anders or _onder_een_bestand(na())
        for p, w in stapel.items() if weg else ():
            blijft = w.get("group") in gebroken and (w["kind"] in (None, "gone") or w.get("replaces"))
            w["rev"] = -1 if blijft else heeft(p) if heeft(p) in (0, eigen) else w["rev"]
        botst, extra = botsingen(), {"refused": geweigerd} if geweigerd else {}
        if botst and not weg:
            return 409, {"error": "This changed on another device.", "code": "conflict", "paths": botst}
        if botst:
            wijkt, extra["beside"] = {}, {}
            while eruit := {q for p in botsingen() for q in ([p] if p in stapel else _boven(p)) if q in stapel and (q == p or stapel[q]["kind"] == "text")}:
                wijkt |= {q: w for q in eruit if (w := stapel.pop(q))["kind"] == "text"}
            for p, w in sorted(wijkt.items()):
                if k["rijen"].get(p, {}).get("content") != w["content"] and not p.startswith("trash/"):
                    extra["beside"][p] = plek = _vrije_plek(p, dict.fromkeys(geweigerd, {"kind": "text"}) | k["rijen"] | na())
                    stapel[plek] = w | {"path": plek, "rev": 0}
        rev = k["rev"] + 1
        straks = {p: r for p, r in k["rijen"].items() if p not in stapel}
        for p, w in stapel.items():
            if not w["kind"]:
                continue
            straks[p] = {"path": p, "kind": w["kind"], "content": w.get("content") or "", "executable": bool(w.get("executable")), "rev": rev, "updated_at": min(w.get("updated_at") or nu, nu)}
            if p.startswith("trash/"):
                al = k["rijen"].get(p, {})
                straks[p] |= {"trashed_at": al.get("trashed_at", nu), "original_path": al.get("original_path", w.get("original_path"))}
        was, wordt = tel(k["rijen"]), tel(straks)
        for soort in wordt:
            if wordt[soort] > GRENZEN[soort] * (2 if weg else 1) and wordt[soort] > was[soort]:
                return 413, {"error": TE_VEEL[soort], "code": "storage_full", "limit": soort}
        k["paginas"].pop(lichaam["tab"], None)              # de nieuwste achteraan; de server onthoudt de laatste tien
        k.update(rijen=straks, rev=rev, paginas=dict([*k["paginas"].items(), (lichaam["tab"], (lichaam["nr"], rev))][-10:]))
        return 200, {"rev": rev, "used": gebruikt(), **extra}

    # ----- mail -----
    def _begin_post(self):
        def van(naam, adres, aan, onderwerp, tekst, minuten, prio="normal", bijlagen=(), gelezen=False):
            self._bewaar({"id": None, "adres": adres, "bucky": adres in MAIL_BUCKY}, naam, {"subject": onderwerp, "body": tekst, "priority": prio, "to": [aan], "attachments": list(bijlagen)}, self.klok() - minuten * 60, gelezen)
        op, nova = mail_adres("operator"), mail_adres("nova")
        van("Bucky Operations", "bucky@bucky.net", op, "Your workstation is ready", "Welcome back.\n\nIf you save your workstation, your files are where you left them. Mail always stays.\n\nBucky Operations", 60 * 24 * 3, gelezen=True)
        van("CyTek Industries", "relay@cytek.net", op, "Relay 7 is quiet again", "The certificate was renewed at 04:10. Nothing else needs doing.\n\nThe short version for the log is attached.", 60 * 26, bijlagen=[{"filename": "relay-7.txt", "mime_type": "text/plain", "content": "04:02  relay 7 answers\n04:10  certificate renewed\n04:11  route through sector 9 open\n"}])
        van("nova", nova, op, "A little counter", "Run this and tell me what it prints. It only counts.", 95, bijlagen=[{"filename": "counter.py", "mime_type": "text/plain", "content": "# counts the even numbers up to twenty\ntotal = 0\nfor n in range(1, 21):\n    if n % 2 == 0:\n        total += n\nprint(\"even numbers add up to\", total)\n"}])
        van("Bucky Security", "security@bucky.net", op, "An attack is rolling out", "Null Division is working through your organization. Five of fourteen members have been reached.\n\nChange your bank code the moment you are hit.", 12, "high")
        van("operator", op, nova, "Thursday", "Can you take the first half of the night?", 300)
        van("Bucky Operations", "bucky@bucky.net", nova, "Your workstation is ready", "Welcome. Pick an organization in Discord when you are ready.", 60 * 24)

    def _bewaar(self, afzender, naam, lichaam, wanneer, gelezen=False):
        id_ = len(self.berichten) + 1
        ontvangers = [{"adres": str(a.get("email") if isinstance(a, dict) else a).strip(), "soort": s, "gelezen": gelezen, "weg": None} for s, veld in (("TO", "to"), ("CC", "cc"), ("BCC", "bcc")) for a in (lichaam.get(veld) or [])]
        bij = []
        for a in lichaam.get("attachments") or []:
            nr = len(self.bijlagen) + 1
            self.bijlagen[nr] = {"id": nr, "message_id": id_, "filename": a.get("filename") or "attachment.txt", "mime_type": a.get("mime_type") or "text/plain", "original_size": len(str(a.get("content") or "").encode()), "content": a.get("content") or ""}
            bij.append(nr)
        self.berichten.append({"id": id_, "van_id": afzender["id"], "van": afzender["adres"], "naam": naam, "onderwerp": lichaam.get("subject") or "", "tekst": lichaam.get("body") or "", "prio": lichaam.get("priority") or "normal",
                               "wanneer": wanneer, "ontvangers": ontvangers, "bijlagen": bij, "weg": None, "bucky": afzender.get("bucky", False), "antwoord_op": lichaam.get("reply_to")})
        return id_

    def _rij(self, m, vak, k, weg=False):
        """Een rij van een map. `k` is het exemplaar van wie kijkt: zijn regel bij de ontvangers, of het bericht zelf bij de afzender."""
        tijd = lambda s: format_datetime(dt.datetime.fromtimestamp(int(s), dt.timezone.utc), usegmt=True)
        op = dt.datetime.fromtimestamp(int(k["weg"] if weg else m["wanneer"]), dt.timezone.utc)
        rij = {"box": vak, "cursor": f"{op:%Y%m%d%H%M%S}.{int(vak == 'sent')}.{m['id']}", "message_id": m["id"], "from_email": m["van"], "subject": m["onderwerp"], "preview": kap(" ".join(m["tekst"].split())),
               "is_read": vak == "sent" or k["gelezen"], "has_attachments": bool(m["bijlagen"]), "attachment_count": len(m["bijlagen"]), "priority": m["prio"] if m["bucky"] else "normal", "source": "composed",
               "system": m["bucky"], "created_at": tijd(m["wanneer"])}
        naar = {v: [o["adres"] for o in m["ontvangers"] if o["soort"] == v.upper()] for v in ("to", "cc", "bcc")}
        return {**rij, **({"deleted_at": tijd(k["weg"])} if weg else {}), **(naar if vak == "sent" else {"from_display": m["naam"], "recipient_type": k["soort"]})}

    def _mail(self, methode, rest, vraag, lichaam, wie):
        adres = mail_adres(wie["username"])
        mijn = lambda m: next((o for o in m["ontvangers"] if o["adres"].lower() == adres), None)

        def kopie(m, vak):
            """Mijn exemplaar in deze map, of None als dat er niet is, of niet meer."""
            k = mijn(m) if vak == "inbox" else m if m["van"].lower() == adres else None
            return k if k and (k["weg"] is None or self.klok() - k["weg"] < MAIL_WEG) else None
        zie = lambda m: kopie(m, "inbox") or kopie(m, "sent")
        plek = lambda cursor: (lambda op, rang, nr: (-int(op), int(rang), -int(nr)))(*cursor.split("."))

        def map_(naam, voor):
            weg = naam == "deleted"
            rijen = [(self._rij(m, v, k, weg), m) for m in self.berichten for v in (("inbox", "sent") if weg else (naam,)) if (k := kopie(m, v)) and (k["weg"] is not None) == weg]
            return [(r, m) for r, m in sorted(rijen, key=lambda x: plek(x[0]["cursor"])) if not voor or plek(r["cursor"]) > plek(voor)]
        if methode == "GET" and rest[0] in ("inbox", "sent", "deleted"):
            hoeveel = max(1, min(BLAD, int(vraag.get("limit") or LIJST)))
            rijen = map_(rest[0], vraag.get("before"))
            return 200, {"available": True, "address": adres, "messages": [r for r, _ in rijen[:hoeveel]], "next": rijen[hoeveel - 1][0]["cursor"] if len(rijen) > hoeveel else None,
                         "unread": sum(1 for r, _ in map_("inbox", None) if not r["is_read"]), "can_delete": True, "keep_days": MAIL_WEG // 86400}
        if methode == "POST" and rest == ["deleted", "empty"]:
            weg = map_("deleted", None)
            for r, m in weg:
                kopie(m, r["box"])["weg"] = 0
            return 200, {"ok": True, "erased": len(weg)}
        if methode == "POST" and rest == ["search"]:
            keer = [t for t in self.gezocht.get(wie["id"], []) if self.klok() - t < SEND_WINDOW]
            if len(keer) >= 30:
                return 429, {"ok": False, "error": "that is a lot of searching in a short time - wait a minute and try again"}
            self.gezocht[wie["id"]] = keer + [self.klok()]
            woorden, rijen, raak = str(lichaam.get("query")).lower().split(), map_(lichaam.get("box"), lichaam.get("before")), []
            for i, (r, m) in enumerate(rijen[:MAIL_ZOEK]):
                tekst = " ".join([m["naam"], m["van"], m["onderwerp"], m["tekst"], *(r.get("to") or []), *(self.bijlagen[b]["filename"] for b in m["bijlagen"])]).lower()
                raak += [r] if all(w in tekst for w in woorden) else []
                if len(raak) == BLAD:
                    break
            return 200, {"ok": True, "messages": raak, "next": rijen[i][0]["cursor"] if rijen and i + 1 < len(rijen) else None}
        if rest[0] == "message" and len(rest) > 1:
            m = next((m for m in self.berichten if str(m["id"]) == rest[1]), None)
            if not m or not zie(m):
                return 404, {"error": "not_found"}
            if methode == "POST" and rest[2:] and rest[2] in ("delete", "restore", "erase"):
                if lichaam.get("box") not in ("inbox", "sent"):
                    return 400, {"ok": False, "error": "say which copy: inbox or sent"}
                k = kopie(m, lichaam["box"])
                if not k or (rest[2] == "erase" and k["weg"] is None):
                    return 404, {"error": "not_found"}
                k["weg"] = {"delete": k["weg"] or self.klok(), "restore": None, "erase": 0}[rest[2]]
                return 200, {"ok": True}
            if methode == "POST":
                if mijn(m):
                    mijn(m)["gelezen"] = lichaam.get("read", True) is not False
                return 200, {"ok": bool(mijn(m))}
            if mijn(m):
                mijn(m)["gelezen"] = True
            rij = self._rij(m, "sent", m)
            return 200, {"message": {"id": m["id"], "sender_user_id": m["van_id"], "sender_email": m["van"], "sender_display": m["naam"], "subject": m["onderwerp"], "body": m["tekst"], "source": "composed", "priority": rij["priority"], "system": m["bucky"],
                                     "created_at": rij["created_at"], "to": rij["to"], "cc": rij["cc"], **({"bcc": rij["bcc"]} if m["van"].lower() == adres else {}),
                                     "attachments": [{k: self.bijlagen[b][k] for k in ("id", "filename", "mime_type", "original_size")} for b in m["bijlagen"]]}}
        if rest[0] == "attachment" and len(rest) > 1:
            b = self.bijlagen.get(int(rest[1])) if rest[1].isdigit() else None
            if not b or not zie(self.berichten[b["message_id"] - 1]):
                return 404, {"error": "not_found"}
            return 200, {"attachment": b}
        if methode == "POST" and rest == ["send"]:
            n = sum(len(lichaam.get(v) or []) for v in ("to", "cc", "bcc"))
            if n > MAX_RECIPIENTS:
                return 400, {"ok": False, "error": f"too many recipients ({n}); the limit is {MAX_RECIPIENTS} per message"}
            for a in (str(a.get("email") if isinstance(a, dict) else a).strip() for v in ("to", "cc", "bcc") for a in (lichaam.get(v) or [])):
                if not a.lower().endswith("@bucky.net"):
                    return 400, {"ok": False, "error": f'mail only goes to addresses that end in @bucky.net, and "{a[:80]}" does not'}
                if a.lower() in MAIL_BUCKY:
                    return 400, {"ok": False, "error": f"{a[:80]} is Bucky itself, and that does not read mail"}
            keer = [t for t in self.verstuurd.get(wie["id"], []) if self.klok() - t < SEND_WINDOW]
            if len(keer) >= SEND_LIMIT:
                return 429, {"ok": False, "error": "too many messages - please slow down and try again shortly"}
            self.verstuurd[wie["id"]] = keer + [self.klok()]
            return 200, {"ok": True, "message_id": self._bewaar({"id": wie["id"], "adres": adres}, wie["username"], lichaam, self.klok()), "error": None, "recipients": n}
        return 404, {"error": "not_found"}

    # ----- organisatie -----
    def _org(self, methode, rest, vraag, lichaam, wie):
        lid = _KIJKER if wie and wie["id"] == OPERATOR["id"] else None
        env = lambda **v: (200, {"available": True, **v})
        if rest == ["standings"]:
            return env(count=4, items=_standings())
        if rest == ["challenges", "catalogue"]:
            return env(**_CATALOGUS)
        if not wie:
            return NIET_INGELOGD
        if rest == ["feed"] and methode == "POST":
            tekst = str(lichaam.get("body") or "").strip()
            if not lid:
                return 400, {"ok": False, "error": "you are not in an organization"}
            if not tekst:
                return 400, {"ok": False, "error": "say something first"}
            post = {"id": len(self.feed) + 1, "author_id": wie["id"], "author_rank": lid["rank"], "reply_to": lichaam.get("reply_to"), "body": tekst[:500], "created_at": _geleden(seconds=0), "reports": 0}
            self.feed.append(post)
            return 200, {"ok": True, "id": post["id"]}
        if rest[0] == "feed" and len(rest) > 1:
            post = next((p for p in self.feed if str(p["id"]) == rest[1] and not p.get("weg")), None)
            if not post or not lid:
                return 403, {"ok": False, "error": "no such post"}
            if methode == "DELETE":
                if post["author_id"] != wie["id"]:
                    return 403, {"ok": False, "error": "that is not your post"}
                post["weg"] = True
            else:
                post["reports"] += 1
            return 200, {"ok": True}
        if rest == ["challenges"]:
            c = _challenges()
            return env(viewer=lid, count=len(c) if lid else 0, items=c if lid else [], history=[{"id": 31, "definition_key": "steady_hands", "cadence": "daily", "title": "Steady hands", "winner_user_id": OPERATOR["id"], "winner_org_id": 1, "participants": 7, "closed_at": _geleden(days=1)}] if lid else [],
                       **({"done_count": 1} if lid else {}))
        if rest == ["members"]:
            return env(viewer=lid, count=len(_LEDEN) if lid else 0, items=[{"user_id": u, "rank": r, "rank_index": i, "specialisation": None, "contribution": c, "season_contribution": s, "personal_rep": 100, "active": s > 0, "joined_at": "2026-05-02T18:20:00"} for u, r, i, c, s in _LEDEN] if lid else [])
        if rest == ["leaks"]:
            return env(viewer=lid, item=_warroom(vraag) if lid else None)
        if not lid:
            return env(viewer=None, item=None)
        posts = [{**{k: v for k, v in p.items() if k != "weg"}, "deleted": False, "mine": p["author_id"] == wie["id"]} for p in reversed(self.feed) if not p.get("weg")]
        antwoord = {
            "treasury": lambda: {"item": _overzicht(), "interest": _RENTE, "announcements": [{"id": 5, "author_id": "100000000000000777", "term": 2, "body": "Two shifts each this week and the relay is paid for. Thank you.", "created_at": _geleden(days=1), "posted": True}]},
            "overview": lambda: {"item": _overzicht()}, "upgrades": lambda: {"item": _upgrades()}, "warfare": lambda: {"item": _oorlog()},
            "feed": lambda: {"item": {"campaign_id": None, "post_note": "", "can_post": True, "can_moderate": False, "posts": posts}},
            "election": lambda: {"item": {"id": 3, "term": 2, "status": "open", "open": True, "opened_at": _geleden(days=2), "closes_at": _over(days=3), "closed_at": None, "winner_user_id": None,
                                          "candidates": [{"user_id": "100000000000000777", "contribution": 31000, "votes": 5}, {"user_id": "100000000000000431", "contribution": 12400, "votes": 3}]}},
            "card": lambda: {"item": {"rank_order": ["recruit", "member", "specialist", "officer", "commander", "council", "leader"], "interest": _RENTE, "credits": {"earned": 7, "spent": 4, "available": 3}, "leader_id": "100000000000000777"}},
        }.get(rest[0])
        return env(viewer=lid, **antwoord()) if antwoord else (404, {"error": "not in this preview"})

    # ----- de opgave van vandaag -----
    def _opgave(self, wie):
        data = [14, 7, 22, 9, 30, 41, 8, 3, 56, 11, 18, 5]
        return {"enabled": True, "signed_in": bool(wie), "reward": 750, "attempts_per_day": 5, "attempts_left": 5 - self.coding["attempts"], "solved": self.coding["solved"], "paid": 750 if self.coding["solved"] else 0,
                "answer_format": "a whole number", "task": {"family": "even_sum", "title": "Sum of the even numbers", "statement": "Take the list `data`. Add up every value that is even. Answer with that sum.",
                "data": {"data": data}, "snippet": f"data = {data}\ntotal = 0\nfor v in data:\n    if v % 2 == 0:\n        total += v\nprint(total)", "date": _nu().date().isoformat()}}

    def _lever_in(self, lichaam, wie):
        if self.coding["solved"]:
            return 409, {"error": "Already solved today. Tomorrow brings a new one.", **self._opgave(wie)}
        if self.coding["attempts"] >= 5:
            return 429, {"error": "No attempts left today.", **self._opgave(wie)}
        if not re.fullmatch(r"-?\d+", str(lichaam.get("answer", "")).strip()):
            return 400, {"error": "Answer with a whole number.", **self._opgave(wie)}
        self.coding["attempts"] += 1
        if int(lichaam["answer"]) != 148:
            return 200, {"correct": False, **self._opgave(wie)}
        self.coding["solved"] = True
        return 200, {"correct": True, "reward_result": {"paid": 750, "reason": "ok"}, **self._opgave(wie)}

    # ----- de ingang -----
    def antwoord(self, methode, pad, vraag, lichaam, wie):
        """(status, dict) voor een pad onder /api/, of None als dit geen route van de VM is. `wie` is None zonder sessie."""
        deel = [p for p in pad.split("/") if p][1:]
        if not deel:
            return None
        n = int(vraag.get("limit") or 25) if str(vraag.get("limit") or 25).isdigit() else 25
        if deel[0] == "vm" and deel[1:2] == ["mail"]:
            return self._mail(methode, deel[2:] or [""], vraag, lichaam, wie) if wie else NIET_INGELOGD
        if deel == ["vm", "settings", "register"]:
            if not wie:
                return NIET_INGELOGD
            alles = register()
            return (200, alles) if alles else (503, {"error": "not in this preview"})
        if deel == ["v1", "auth", "sessions"]:
            if not wie:
                return NIET_INGELOGD
            return 200, {"ok": True, "data": {"items": [
                {"id": "s1", "client": "web", "device": "Firefox on Windows", "created_at": _geleden(days=3) + "Z", "last_seen_at": _geleden(minutes=1) + "Z", "current": True},
                {"id": "s2", "client": "app", "device": "Bucky app on Android", "created_at": _geleden(days=20) + "Z", "last_seen_at": _geleden(days=2) + "Z", "current": False}]}}
        if deel[0] == "vm" and deel[1:2] and deel[1] in ("storage", "files", "settings"):
            return self._opslag(methode, "/".join(deel[1:]), vraag, lichaam, wie) if wie else NIET_INGELOGD
        if deel[0] == "org":
            return self._org(methode, deel[1:] or [""], vraag, lichaam, wie)
        if deel[:2] == ["minigames", "coding"]:
            if deel[2:] == ["submit"]:
                return self._lever_in(lichaam, wie) if wie else NIET_INGELOGD
            return 200, self._opgave(wie)
        if methode != "GET":
            return None
        if deel[0] in ("worldcontent", "devposts"):
            alle = _wereld() if deel[0] == "worldcontent" else _devposts()
            if deel[0] == "worldcontent" and len(deel) > 1:
                alle = [i for i in alle if i["domain"] == deel[1]]
            return 200, {"available": True, **({"domain": deel[1] if len(deel) > 1 else None} if deel[0] == "worldcontent" else {}), "meta": {"count": len(alle), "page": 1, "page_size": len(alle), "has_more": False}, "items": alle}
        if deel[0] == "leaderboards":
            if len(deel) > 1:
                return 200, _ranglijst(deel[1], n)
            soorten = ["richest", "level", "org-reputation", "most-leaked"]
            return 200, {"available": True, "kinds": soorten, "boards": [_ranglijst(k, n) for k in soorten]}
        if deel[:2] in (["player", "organizations"], ["player", "organization"]):
            items = [{"id": o[1], "name": o[2], "emblem": o[3], "color": o[4], "tagline": o[6], "description": f"{o[2]} is one of the four founding organizations of the Grid.", "philosophy": "Build first, refine later.", "security_ideology": "Assume compromise.", "members": o[9]} for o in _ORGS]
            if deel[1] == "organizations":
                return 200, {"available": True, "count": 4, "items": items}
            if deel[2:] == ["me"]:
                # Zonder organisatie zegt de server dat er zelf bij.
                return 200, ({"available": True, "item": items[0]} if wie["id"] == OPERATOR["id"] else {"available": True, "unaffiliated": True, "item": None})
            een = next((i for i in items if deel[2:] == [i["id"]]), None)
            return (200, {"available": True, "item": een}) if een else (404, {"available": True, "error": "organization not found"})
        if deel[:2] == ["player", "public"] and len(deel) > 2:
            p = _profiel(deel[2], False)
            return (200, {"available": True, "item": p}) if p else (404, {"available": True, "error": "player not found"})
        if deel == ["player", "me"]:
            return (200, {"available": True, "item": _profiel(wie["id"], True)}) if wie else NIET_INGELOGD
        if deel[0] == "leaks":
            if deel[1:] == ["stats"]:
                return 200, {"available": True, "stats": {"total_incidents": 3, "total_exposed_operators": 5, "total_exposures": 15, "active_compromised": 1, "highest_severity": "severe", "most_recent": {"title": _INCIDENTEN[0][1], "at": _geleden(days=2)}}}
            if deel[1:] == ["incidents"]:
                return 200, {"available": True, "items": _incidenten()}
            if deel[1:] == ["recent"]:
                return 200, {"available": True, "count_label": "exposures", "limit": n, "items": [{**{k: l[k] for k in ("masked_credential", "severity", "incident_title", "leaked_at")}, "incident_slug": ""} for l in _lekken()[:n]]}
            if not wie:
                return NIET_INGELOGD
            if deel[1:] == ["operators"]:
                return 200, {"available": True, "window": n, "count": 15, "records": _lekken()}
            if deel[1:] == ["me"]:
                return 200, {"available": True, "user_id": wie["id"], "limit": n, "items": []}
            if deel[1:2] == ["incident"] and len(deel) > 2:
                return _incident(deel[2], 1)
        return None


#: Zo antwoordt api/security.py zonder sessie.
NIET_INGELOGD = (401, {"error": "Unauthorized", "code": "not_signed_in"})
