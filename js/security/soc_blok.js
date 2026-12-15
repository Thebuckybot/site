// SOC rule blocks (docs/status/ontwerp-soc-regels-v2.md paragraph 6; B6): the PURE part of Export block / Import block.
// No DOM and no network, so tests/test_soc_blok.mjs runs it with Node. The screen is pages/soc_blok_scherm.js.
//
// What the backend decides stays on the backend: the signature, the schema, the validator, the cap, the token and whether a
// role exists on the server. Nothing here checks any of that; it only turns the answers into plain sentences, keeps the
// person's choices, and says whether the buttons may be used.
import * as B from "./soc_boom.js";

export const MAX_RULES = 10;
export const MAX_BYTES = 64 * 1024;
const ROLE_ID = /^\d{15,22}$/;
const TOKEN = /^\{\{((?:role|channel)_[1-9][0-9]?)\}\}$/;

/** What `GET /rules/transfer` (or its failure) means for the buttons.
 *  `hidden` = this backend does not know blocks at all (an old one), `off` = it knows but is not set up, `on` = usable. */
export function transferState(res, err) {
  if (err) {
    if (err.status === 404 || err.status === 403 || err.status === 401) return { state: "hidden", why: "" };
    return { state: "off", canExport: false, canImport: false, why: "Rule blocks could not be checked right now. Reload the page to try again." };
  }
  if (!res || typeof res !== "object" || typeof res.available !== "boolean") return { state: "hidden", why: "" };
  if (!res.available) {
    return { state: "off", canExport: false, canImport: false, why: "Sharing rule blocks is not set up on this server yet. Nothing is wrong with your rules; it needs one setting from the Bucky team." };
  }
  return { state: "on", canExport: !!res.export, canImport: !!res.import,
    why: res.export && res.import ? "" : (res.export ? "Importing is not set up yet; you can still export." : "Exporting is not set up yet; you can still import.") };
}

/** May the Export button be used with this many rules ticked? */
export function selectionState(count) {
  if (!count) return { ok: false, why: "Tick the rules you want to export (up to 10)." };
  if (count > MAX_RULES) return { ok: false, why: `A block holds at most ${MAX_RULES} rules; you ticked ${count}.` };
  return { ok: true, why: "" };
}

/** `bucky-soc-rules-2026-12-03.json`. */
export function exportFileName(now = new Date()) {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, "0");
  return `bucky-soc-rules-${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}.json`;
}

/** The text of a block as the person will see it in the downloaded file: readable, two-space indent. */
export function blockToText(block) { return JSON.stringify(block, null, 2) + "\n"; }

/** A size check before anything is sent; the backend checks again. Counts bytes, like the backend. */
export function sizeProblem(text) {
  if (typeof text !== "string" || !text.trim()) return "Paste a block or choose a file first.";
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_BYTES) return `This is ${Math.ceil(bytes / 1024)} KiB. A rule block is at most ${MAX_BYTES / 1024} KiB, so this is not one.`;
  return "";
}

/** Replace the placeholder tokens in a tree by their label in brackets, for the "Reads as" sentence only. */
export function labelTree(tree, placeholders) {
  const byName = new Map((placeholders || []).map((p) => [p.name, p]));
  const walk = (n) => {
    if (Array.isArray(n)) return n.map(walk);
    if (n && typeof n === "object") {
      const out = {};
      for (const [k, v] of Object.entries(n)) out[k] = walk(v);
      return out;
    }
    if (typeof n === "string") {
      const m = n.match(TOKEN);
      if (m && byName.has(m[1])) return `[${byName.get(m[1]).label}]`;
    }
    return n;
  };
  return walk(tree);
}

/** The "Reads as" sentence of one previewed rule. Always Log only: that is how an import arrives. */
export function sentenceOf(rule, registry) {
  return B.readsAs({ tree: labelTree(rule.conditions, rule.placeholders), registry, eventType: rule.event_type, runState: "log_only", actions: rule.actions || [] });
}

/** `["Delete message", "Ban user"]` for the actions the backend calls destructive. */
export function destructiveLabels(rule, registry) {
  const defs = (registry && registry.actions) || [];
  return (rule.destructive || []).map((a) => { const d = defs.find((x) => x.action === a); return d ? d.label : a; });
}

/** 1.9.0: the labels of the Everything else actions of a previewed rule ([] when it has none). */
export function elseLabels(rule, registry) {
  const defs = (registry && registry.actions) || [];
  return (Array.isArray(rule.else_actions) ? rule.else_actions : []).map((a) => { const d = defs.find((x) => x.action === (a && a.action)); return d ? d.label : String((a && a.action) || ""); }).filter(Boolean);
}

export function severityLabel(n) { return ({ 1: "Low", 2: "Medium", 3: "High", 4: "Critical" })[n] || String(n); }

/** One line for the capacity: "3 of 10 rules used; this adds 2, so 5 of 10." */
export function capacityText(c) {
  if (!c) return "";
  return `${c.used} of ${c.limit} rules used (disabled rules count too). This block adds ${c.adding}, so ${c.after} of ${c.limit}.`;
}

/** The text of an id the person typed, or why it cannot be one. Empty when fine. */
export function badChoice(value, kind = "role") {
  const v = String(value == null ? "" : value).trim();
  if (!v) return `Enter the ${kind} id.`;
  if (!ROLE_ID.test(v)) return `A ${kind} id is a number of 15 to 22 digits. Copy it from Discord (Developer Mode, right-click the ${kind}, Copy ID).`;
  return "";
}

/** Every placeholder that still has no (usable) value: `[{ rule, index, name, kind, label }]`. */
export function missingChoices(preview, values) {
  const out = [];
  ((preview && preview.rules) || []).forEach((r, i) => {
    for (const p of r.placeholders || []) {
      const v = values && values[i] && values[i][p.name];
      if (badChoice(v, p.kind)) out.push({ rule: r.name, index: i, name: p.name, kind: p.kind, label: p.label });
    }
  });
  return out;
}

/** The `choices` object of the commit call: `{"0": {"role_1": "123..."}}`. Only placeholders that exist, trimmed. */
export function choicesPayload(preview, values) {
  const out = {};
  ((preview && preview.rules) || []).forEach((r, i) => {
    if (!(r.placeholders || []).length) return;
    out[String(i)] = {};
    for (const p of r.placeholders) out[String(i)][p.name] = String((values && values[i] && values[i][p.name]) || "").trim();
  });
  return out;
}

/** An error from the API as a heading and a list of lines. The backend already speaks plain language; this only chooses
 *  the heading and keeps the per-rule lines. Everything stays text. */
export function explainError(err, step) {
  const code = err && err.code;
  const status = err && err.status;
  const lines = [];
  const list = (err && Array.isArray(err.errors)) ? err.errors : [];
  for (const e of list) { const m = e && e.message; if (m && !lines.includes(m)) lines.push(String(m)); }
  const first = (err && err.message) ? String(err.message) : "Something went wrong.";
  if (!lines.length) lines.push(first);
  let title;
  if (code === "not_configured" || status === 503 && !code) title = "This is not available on this server yet";
  else if (code === "bad_signature" || code === "unknown_key") title = "This block cannot be trusted, so nothing was imported";
  else if (code === "token_invalid") title = "This preview is no longer valid";
  else if (code === "over_limit") title = "This block does not fit in your plan";
  else if (code === "missing_choice" || code === "bad_choice" || code === "unknown_target") title = "Check your choices";
  else if (code === "too_large" || status === 413) title = "This is too large to be a rule block";
  else if (code === "discord_unavailable") title = "Bucky could not check your server right now";
  else if (code === "rule_rejected" || code === "bad_schema" || code === "bad_json") title = step === "export" ? "This could not be exported" : "This block cannot be imported";
  else title = step === "export" ? "The export did not work" : "The import did not work";
  return { title, lines, code: code || null, retry: code === "missing_choice" || code === "bad_choice" || code === "unknown_target" || code === "discord_unavailable" };
}

/** What the done message says. */
export function doneText(result) {
  const n = ((result && result.created) || []).length;
  return `${n} rule${n === 1 ? "" : "s"} imported as Log only. Nothing is enforced until you switch a rule to Enforce yourself.`;
}
