"""Gemeenschappelijke hulp voor de browsertests van de SOC-regelbouwer v2 (B4).

Start zo nodig twee dingen: de site (statisch, poort 8899 zoals de andere tests) en de lokale backend
(`tests/soc_bouwer_server.py`, echte routes + echte bot-engine, nep-opslag). Een pagina krijgt:
  * `/api/security/soc/...`  doorgestuurd naar die lokale backend (echte antwoordvormen);
  * `/api/site/features` en `/api/security/<gid>/me` als vaste antwoorden (wie is er ingelogd is hier niet het onderwerp);
  * al het andere onder /api/ een leeg ok-antwoord.
CORS: de pagina draait op 127.0.0.1 en vraagt api.buckybot.app; een met `route.fulfill` beantwoord verzoek
moet de Access-Control-kopjes zelf meegeven.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request

HIER = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HIER)
SITE_POORT = int(os.environ.get("SITE_POORT", "8899"))
BACKEND_POORT = int(os.environ.get("SOC_HARNAS_POORT", "8897"))
BASIS = f"http://127.0.0.1:{SITE_POORT}"
HARNAS = f"http://127.0.0.1:{BACKEND_POORT}"
GID = "777"
_kinderen: list[subprocess.Popen] = []


def _leeft(url):
    try:
        urllib.request.urlopen(url, timeout=1.5)
        return True
    except urllib.error.HTTPError:
        return True
    except Exception:
        return False


def start_servers():
    if not _leeft(BASIS + "/security.html"):
        _kinderen.append(subprocess.Popen([sys.executable, "-m", "http.server", str(SITE_POORT), "--bind", "127.0.0.1", "--directory", SITE],
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    if not _leeft(HARNAS + "/__h/rules"):
        _kinderen.append(subprocess.Popen([sys.executable, os.path.join(HIER, "soc_bouwer_server.py"), str(BACKEND_POORT)],
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(60):
        if _leeft(BASIS + "/security.html") and _leeft(HARNAS + "/__h/rules"):
            return
        time.sleep(0.5)
    raise RuntimeError("de site of de lokale backend start niet")


def stop_servers():
    for k in _kinderen:
        k.terminate()


def harnas(pad, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(HARNAS + pad, data=data, headers={"Content-Type": "application/json"}, method="POST" if data else "GET")
    return json.loads(urllib.request.urlopen(req, timeout=10).read())


def reset(**cfg):
    return harnas("/__h/reset", cfg)


def _cors(origin):
    return {"Access-Control-Allow-Origin": origin or "*", "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Headers": "content-type, authorization", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
            "Vary": "Origin"}


def installeer_routes(page, *, can_edit=True, registry_status=None, onderschep=None, gezien=None):
    """Zet de routes op een pagina. `registry_status` forceert een status op de registry (404 of 503).
    `onderschep(route, request)` mag een verzoek zelf beantwoorden en geeft True terug als het dat deed.
    `gezien` is een lijst waar elk soc-verzoek (methode, pad, body) in komt."""
    def antwoord(route, status, body, origin):
        route.fulfill(status=status, content_type="application/json", headers=_cors(origin), body=json.dumps(body))

    def ok(route, data):
        antwoord(route, 200, {"ok": True, "data": data}, route.request.headers.get("origin"))

    page.route("**/api/**", lambda route: (route.fulfill(status=204, headers=_cors(route.request.headers.get("origin"))) if route.request.method == "OPTIONS" else ok(route, {})))
    page.route("**/api/site/features", lambda route: route.fulfill(status=200, content_type="application/json", headers=_cors(route.request.headers.get("origin")),
                                                                    body=json.dumps({"features": {"soc": True, "security_center": True, "rule_builder": True}})))
    page.route(f"**/api/security/{GID}/me", lambda route: (route.fulfill(status=204, headers=_cors(route.request.headers.get("origin"))) if route.request.method == "OPTIONS"
                                                           else ok(route, {"can_edit": can_edit, "can_view": True, "role": "owner" if can_edit else "read_only"})))

    def soc(route):
        req = route.request
        origin = req.headers.get("origin")
        if req.method == "OPTIONS":
            route.fulfill(status=204, headers=_cors(origin))
            return
        if gezien is not None:
            gezien.append((req.method, req.url.split("/api/security/soc")[1], req.post_data_json if req.post_data else None))
        if onderschep and onderschep(route, req):
            return
        if registry_status and "rule-registry" in req.url:
            if registry_status == 404:
                antwoord(route, 404, {"error": "Not found"}, origin)
            else:
                antwoord(route, 503, {"error": "Test mode is not available on this server yet: the database update (migration 0141) has not been applied."}, origin)
            return
        pad = req.url.split("/api/security/soc")[1]
        data = req.post_data.encode() if req.post_data else None
        r = urllib.request.Request(HARNAS + "/api/security/soc" + pad, data=data, method=req.method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=15) as resp:
                status, body = resp.status, resp.read()
        except urllib.error.HTTPError as e:
            status, body = e.code, e.read()
        route.fulfill(status=status, content_type="application/json", headers=_cors(origin), body=body)
    page.route("**/api/security/soc/**", soc)


def open_builder(page, hash_="rulebuilder2", weergave="rows", **opties):
    """Opent de bouwer. `weergave`: "rows" (de oude tests testen rijen: er wordt naar Rows gewisseld), of None om te
    zien wat de bouwer zelf kiest (een nieuwe regel start in Steps)."""
    installeer_routes(page, **opties)
    page.goto(f"{BASIS}/security.html?guild_id={GID}#{hash_}", wait_until="domcontentloaded")
    page.wait_for_selector("#sec-content h1, #sec-content .rb2-unavailable, #sec-content .sec-card", timeout=20000)
    if hash_.startswith("rulebuilder2"):
        page.wait_for_function("() => document.querySelector('#rb2-view-rows') || document.querySelector('.rb2-unavailable') || document.querySelector('.sec-alert')", timeout=20000)
        if weergave and page.query_selector("#rb2-view-rows"):
            kies_weergave(page, weergave)


def kies_weergave(page, naam):
    """Kies Steps, Rows of Expression met de schakelaar en wacht tot de keuze staat."""
    knop = {"steps": "#rb2-view-steps", "rows": "#rb2-view-rows", "text": "#rb2-view-text", "flow": "#rb2-view-flow"}[naam]
    if page.get_attribute(knop, "aria-checked") != "true":
        page.click(knop)
    page.wait_for_function("(k) => document.querySelector(k) && document.querySelector(k).getAttribute('aria-checked') === 'true'", arg=knop, timeout=10000)
    page.wait_for_timeout(150)


# Een boom met alles erin: groepen, NOT, regex, lijst, getal, rol.
def g(op, *kids):
    return {"operator": op, "conditions": list(kids)}


LINK = {"type": "contains_link"}
ROL = "123456789012345678"
VOLLE_REGEL = {
    "name": "Scam from a risky account", "event_type": "message_create", "severity": 3, "run_state": "log_only",
    "conditions": g("AND", {"type": "has_attachment"},
                    {"type": "content_matches_regex", "pattern": "free\\s+nitro|airdrop", "ignore_case": True},
                    g("OR", {"type": "account_age_less_than", "days": 7}, LINK,
                      g("NOT", {"type": "user_has_role", "role_id": ROL}))),
    "actions": [{"action": "delete_message"}, {"action": "notify_owner", "title": "Possible scam", "message": "A risky message."}],
}
