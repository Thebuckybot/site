// Centralized Security API client. The ONLY place the website talks to the
// backend. Reuses the site's existing apiFetch (auth/token/credentials) and
// API_URL. Returns the unwrapped `data` from the standard envelope, or throws an
// Error carrying status + code for the UI to surface.
import { API_URL } from "../config.js";
import { apiFetch } from "../dashboard.js";

const BASE = `${API_URL}/api/security`;

export function guildId() {
  return new URLSearchParams(window.location.search).get("guild_id");
}

const REQUEST_TIMEOUT_MS = 15000;

async function call(method, path, body) {
  const gid = guildId();
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  // FIN-002 M3: bound every request so a slow/hung backend fails cleanly instead
  // of spinning forever. The page renders a "not responding" state (see errorState).
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  opts.signal = ctrl.signal;
  let res;
  try {
    res = await apiFetch(`${BASE}/${gid}${path}`, opts);
  } catch (networkErr) {
    const timedOut = !!(networkErr && (networkErr.name === "AbortError" || ctrl.signal.aborted));
    const e = new Error(timedOut
      ? "The request timed out - the backend is slow or unreachable."
      : "Network error - the backend is unreachable.");
    e.code = timedOut ? "timeout" : "network";
    throw e;
  } finally {
    clearTimeout(timer);
  }
  let json = {};
  try { json = await res.json(); } catch (_) { /* non-JSON */ }
  if (!res.ok || json.ok === false) {
    const e = new Error((json && json.error && json.error.message) || `Request failed (${res.status}).`);
    e.status = res.status;
    e.code = (json && json.error && json.error.code) || "error";
    throw e;
  }
  return json; // {ok, data, page?, per_page?, total?}
}

let _permsCache = null;

// SV2-READONLY-001: a client-side write guard (defense in depth). The backend is
// the source of truth and re-authorizes every write, but when the cached tier is
// read-only we reject mutating calls before they leave the browser — so a stray,
// forgotten, or devtools-triggered control fails fast with a clear message instead
// of a confusing 403. Reads are never blocked here.
function assertWritable() {
  if (_permsCache && _permsCache.can_edit === false) {
    const e = new Error("Read-only: you do not have permission to make changes here.");
    e.code = "read_only";
    e.status = 403;
    throw e;
  }
}

export function isReadOnly() {
  return !!(_permsCache && _permsCache.can_edit === false);
}

export const api = {
  guildId,
  isReadOnly,
  get: (p) => call("GET", p).then((j) => j.data),
  // paginated GETs need the envelope (page/total), so expose raw too
  getRaw: (p) => call("GET", p),
  post: (p, b) => { assertWritable(); return call("POST", p, b).then((j) => j.data); },
  patch: (p, b) => { assertWritable(); return call("PATCH", p, b).then((j) => j.data); },
  del: (p) => { assertWritable(); return call("DELETE", p).then((j) => j.data); },
  // 1.9.1: a POST that a read-only viewer may also make ("This is not right" on an incident). The backend decides.
  postAsViewer: (p, b) => call("POST", p, b).then((j) => j.data),
  // The caller's permission tier for this guild (owner / security_admin /
  // read_only), fetched once and cached. Purely cosmetic — the backend
  // re-authorizes every write regardless of what this returns.
  me: async () => {
    if (_permsCache) return _permsCache;
    try { _permsCache = await call("GET", "/me").then((j) => j.data); }
    catch (_) { _permsCache = { can_view: true, can_edit: false, is_owner: false, tier: "read_only" }; }
    return _permsCache;
  },
};

// SOC (advanced) endpoints now live under the Security namespace:
//   /api/security/soc/*  (the legacy /api/soc/* is kept only as a temporary
//   backend compatibility alias during migration). SOC returns raw JSON (not the
//   v2 envelope). Fully integrated into the one Security Center; still 100%
//   server-authorized — the frontend makes no security decisions.
const SOC = `${API_URL}/api/security/soc`;
async function socCall(method, path, body, { scoped = true } = {}) {
  const gid = guildId();
  const base = scoped ? `${SOC}/${gid}` : SOC;
  const opts = { method, headers: {} };
  if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  let res;
  try { res = await apiFetch(`${base}${path}`, opts); }
  catch (e) { const err = new Error("Network error - the backend is unreachable."); err.code = "network"; throw err; }
  let json = null;
  try { json = await res.json(); } catch (_) { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error((json && json.error) || `Request failed (${res.status}).`);
    err.status = res.status;
    // SOC rules v2: the backend names the problems per field as `errors: [{path, message}]`.
    // Older routes send none, so this is undefined for them and nothing else changes.
    if (json && Array.isArray(json.errors)) err.errors = json.errors;
    // Rule blocks (B6): a short machine-readable reason next to the sentence (`not_configured`, `bad_signature`, ...).
    if (json && typeof json.code === "string") err.code = json.code;
    // 1.9.1: Enforce on a rule whose Everything else punishes: the Test mode numbers and the code to confirm with.
    if (json && json.else_test && typeof json.confirm_else === "string") {
      err.elseTest = json.else_test; err.confirmElse = json.confirm_else;
      err.elseDestructive = Array.isArray(json.else_actions_destructive) ? json.else_actions_destructive : [];
    }
    throw err;
  }
  return json;
}

export const soc = {
  get: (p) => socCall("GET", p),
  post: (p, b) => { assertWritable(); return socCall("POST", p, b); },
  patch: (p, b) => { assertWritable(); return socCall("PATCH", p, b); },
  put: (p, b) => { assertWritable(); return socCall("PUT", p, b); },
  del: (p) => { assertWritable(); return socCall("DELETE", p); },
  // Rule contract / vocabulary — guild-independent, so not guild-scoped.
  registry: () => socCall("GET", "/rule-registry", undefined, { scoped: false }),
  // SOC rules v2 (D15): the same route with ?v=2. An OLD backend ignores the parameter and
  // answers the v1 shape, so callers must check `version === 2` themselves.
  registryV2: () => socCall("GET", "/rule-registry?v=2", undefined, { scoped: false }),
};
