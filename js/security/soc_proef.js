// "Try a message" (1.9.0, point 3): a rule judged in the browser, on a sample Tommy types, with NOTHING sent anywhere.
//
// This is a copy of the bot's condition engine (bucky1.0/cogs/SOC/condition_engine.py, test mode of
// integration/soc_toets.py) for the conditions a message sample can hold. It is kept honest by SHARED TEST VECTORS:
// tests/soc_proef_vectoren.json here and bucky1.0/tests/SOC/soc_proef_vectoren.json in the bot are the same file; the
// bot runs every vector through its real engine (tests/SOC/test_soc_proef_vectoren.py), this file runs them in
// tests/test_soc_proef.mjs, and both must give the expected outcome for every node.
//
// The semantics copied, on purpose and in detail:
//   * three values: true, false, unknown (null). AND: false wins, then unknown. OR: true wins, then unknown.
//     NOT unknown stays unknown. An empty AND is true, an empty OR is false. Every node is judged (no short cut),
//     like the bot's test mode; the root has the same value either way.
//   * only a definite true runs If true, only a definite false runs If false; unknown runs nothing.
//   * conditions a single sample cannot judge are unknown, with the bot's own reason (rate, repeats, blacklist,
//     pictures). A regex is unknown HERE: the bot uses its own regex engine (with a time budget) and a browser
//     pattern can match differently, so this page does not guess; "Test this rule" asks the bot.
//   * keyword match: lower case, whole words in the sense of Python's \b (a boundary between a word character,
//     Unicode letter, digit or _, and anything else), so "spam" does not match "spammer".
//   * "contains a link" looks for "http://" or "https://" exactly as the bot does (case sensitive).
//   * no channel and no roles in a sample: a role or channel condition is false (the bot's test mode does the same).
// No storage, no network: this module has no import that could do either.

const UNKNOWN = null;
const MESSAGE_EVENTS = ["message_create", "message_edit"];
const AGE_EVENTS = ["member_join", "message_create", "message_edit"];

/** The bot's NIET_TOETSBAAR, word for word, plus the regex note of this page. */
export const NOT_HERE = {
  rate_limit: "It counts events over time, so one sample cannot judge it.",
  duplicate_message: "It counts repeats over time, so one sample cannot judge it.",
  user_in_global_blacklist: "It looks someone up on the global blacklist, which a test never does.",
  image_matches_known: "It downloads and compares real pictures, which a text sample cannot hold.",
  image_qr_domain: "It reads QR codes in real pictures, which a text sample cannot hold.",
  image_text_matches: "It reads the text in real pictures, which a text sample cannot hold.",
  content_matches_regex: "Patterns run in Bucky's own regex engine. Use Test this rule to check one.",
  content_not_match_regex: "Patterns run in Bucky's own regex engine. Use Test this rule to check one.",
};
const NOT_FOR_EVENT = "This condition does not apply to this event, or the sample has no data for it.";
const UNKNOWN_TYPE = "Bucky does not know this condition.";

const isGroup = (n) => !!n && typeof n === "object" && !Array.isArray(n) && "operator" in n;

/** Kleene AND / OR / NOT, as condition_tree.en / of / niet. */
export function and(values) { let u = false; for (const v of values) { if (v === false) return false; if (v === UNKNOWN) u = true; } return u ? UNKNOWN : true; }
export function or(values) { let u = false; for (const v of values) { if (v === true) return true; if (v === UNKNOWN) u = true; } return u ? UNKNOWN : false; }
export function not(v) { return v === UNKNOWN ? UNKNOWN : !v; }

// Python int(x) with a default when it fails (ValueError/TypeError), as the handlers do.
function pyInt(v, dflt) {
  if (v === undefined || v === null) return dflt;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number") return Number.isFinite(v) ? Math.trunc(v) : dflt;
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v.replace(/_/g, ""))) return parseInt(v.replace(/_/g, ""), 10);
  return dflt;
}

const WORD = /[\p{L}\p{N}_]/u;
/** Python's re.search(r"\b" + re.escape(kw) + r"\b", text) on code points. */
export function wholeWord(text, kw) {
  const t = Array.from(text); const k = Array.from(kw);
  if (!k.length) return false;
  const w = (i) => i >= 0 && i < t.length && WORD.test(t[i]);
  const edge = (i) => w(i - 1) !== w(i);
  for (let i = 0; i + k.length <= t.length; i++) {
    let ok = true;
    for (let j = 0; j < k.length; j++) if (t[i + j] !== k[j]) { ok = false; break; }
    if (ok && edge(i) && edge(i + k.length)) return true;
  }
  return false;
}

function keywords(raw) {
  let list;
  if (typeof raw === "string") list = raw.split(",").map((x) => x.trim()).filter(Boolean);
  else if (Array.isArray(raw)) list = raw.map((x) => String(x).trim()).filter(Boolean);
  else return null;
  return list.length ? list : null;
}

/** The sample in the shape the bot's test builds (integration/soc_toets.bouw_context), with its defaults. */
export function normaliseSample(s = {}) {
  const a = s.author || {};
  return {
    content: typeof s.content === "string" ? s.content : "",
    attachments: pyInt(s.attachments, 0),
    mentions: pyInt(s.mentions, 0),
    ageDays: a.account_age_days === null ? null : pyInt(a.account_age_days, 365),
    isBot: a.is_bot === true,
    roles: Array.isArray(a.role_ids) ? a.role_ids.map(String) : [],
    channel: s.channel_id != null && /^\d+$/.test(String(s.channel_id)) ? String(s.channel_id) : "1",
  };
}

// One leaf -> true | false | null, as the handler of the same name. `why` gets the reason of an unknown.
function leaf(c, s, ev, why) {
  const type = c.type;
  if (typeof type === "string" && type in NOT_HERE) { why(NOT_HERE[type]); return UNKNOWN; }
  const msg = MESSAGE_EVENTS.includes(ev);
  const r = (v) => { if (v === UNKNOWN) why(NOT_FOR_EVENT); return v; };
  switch (type) {
    case "contains_link": return r(msg ? (s.content.includes("http://") || s.content.includes("https://")) : UNKNOWN);
    case "has_attachment": return r(msg ? s.attachments > 0 : UNKNOWN);
    case "mentions_greater_equal": return r(msg ? s.mentions >= pyInt(c.count, 5) : UNKNOWN);
    case "account_age_less_than": {
      if (!AGE_EVENTS.includes(ev) || s.ageDays === null) return r(UNKNOWN);
      return s.ageDays < pyInt(c.days, 1);
    }
    case "content_contains":
    case "content_not_contains": {
      if (!msg) return r(UNKNOWN);
      if (!s.content) return false;
      const kws = keywords(c.keywords);
      if (kws === null) return r(UNKNOWN);
      const text = s.content.toLowerCase();
      const hit = kws.some((k) => wholeWord(text, k.toLowerCase()));
      return type === "content_contains" ? hit : !hit;
    }
    case "caps_percentage_greater": {
      if (!msg) return r(UNKNOWN);
      const p = c.percentage;
      const threshold = p ? pyInt(p, 70) : 70;
      const letters = Array.from(s.content).filter((ch) => /\p{L}/u.test(ch));
      if (!letters.length) return r(UNKNOWN);
      const caps = letters.filter((ch) => /\p{Lu}/u.test(ch)).length;
      return (caps / letters.length) * 100 >= threshold;
    }
    case "contains_blacklisted_domain": {
      if (ev !== "message_create") return r(UNKNOWN);
      const lower = s.content.toLowerCase();
      return (Array.isArray(c.domains) ? c.domains : []).some((d) => lower.includes(String(d).toLowerCase()));
    }
    case "user_has_role": return s.roles.includes(String(c.role_id));
    case "user_is_bot": return s.isBot;
    case "channel_equals": {
      if (!["message_create", "message_edit", "message_delete", "reaction_add", "reaction_remove"].includes(ev)) return r(UNKNOWN);
      if (!c.channel_id) return r(UNKNOWN);
      return String(c.channel_id) === s.channel;
    }
    default: {
      // a condition of another event (roles, webhooks, moderation) on a message sample, or a type this page does not
      // know: unknown, never a guess
      if (KNOWN_OTHER.has(type)) return r(UNKNOWN);
      why(UNKNOWN_TYPE);
      return UNKNOWN;
    }
  }
}
const KNOWN_OTHER = new Set(["webhook_name_contains", "role_assigned", "channel_name_equals", "role_permission_added", "role_has_permission",
  "actor_is_bot", "actor_has_role", "actor_action_rate", "target_account_age_less_than", "target_has_role"]);

/** The stored shape -> a group at the root (condition_tree.normaliseer). */
export function normalise(node) {
  if (Array.isArray(node)) return { operator: "AND", conditions: node.map(kid) };
  if (node && typeof node === "object") return "operator" in node ? kid(node) : { operator: "AND", conditions: [kid(node)] };
  throw new Error("conditions is not a list or an object");
}
function kid(n) {
  if (Array.isArray(n) || !n || typeof n !== "object") throw new Error("a condition is not an object");
  if ("operator" in n) {
    if (!Array.isArray(n.conditions)) throw new Error("a group has no list of conditions");
    return { operator: String(n.operator).trim().toUpperCase(), conditions: n.conditions.map(kid) };
  }
  return n;
}

/**
 * Judge a tree on a sample. Returns {result: "true"|"false"|"unknown", tree: trace, leaves: [values in tree order]}.
 * The trace has the shape of the bot's test answer: {kind, operator|type, result, reason?, children?, path}.
 */
export function evaluate(conditions, eventType, sample) {
  const s = normaliseSample(sample);
  const leaves = [];
  const word = (v) => (v === true ? "true" : v === false ? "false" : "unknown");
  const walk = (node, path) => {
    if (isGroup(node)) {
      const kids = node.conditions.map((k, i) => walk(k, `${path}.conditions[${i}]`));
      const vals = kids.map((k) => k.value);
      const value = node.operator === "NOT" ? not(vals[0] === undefined ? UNKNOWN : vals[0]) : (node.operator === "OR" ? or(vals) : and(vals));
      return { path, kind: "group", operator: node.operator, value, result: word(value), children: kids };
    }
    let reason = "";
    const value = leaf(node, s, eventType, (r) => { reason = r; });
    leaves.push(word(value));
    const out = { path, kind: "leaf", type: node.type, value, result: word(value) };
    if (value === UNKNOWN) out.reason = reason || NOT_FOR_EVENT;
    return out;
  };
  const tree = walk(normalise(conditions), "conditions");
  return { result: tree.result, tree, leaves };
}

/** What the rule would do: If true on a definite true, If false on a definite false, nothing on unknown. */
export function wouldDo(result, actions, elseActions) {
  if (result === "true") return { branch: "then", actions: (actions || []).map((a) => a.action).filter(Boolean) };
  if (result === "false") return { branch: "else", actions: (elseActions || []).map((a) => a.action).filter(Boolean) };
  return { branch: null, actions: [] };
}

/** The sample is only for message rules: other events have no text to try. */
export function canTry(eventType) { return MESSAGE_EVENTS.includes(eventType); }
