// SOC rules v2 - the pure part of the new rule builder (no DOM, no network).
//
// The builder keeps its rule as a MODEL of rows and groups (`root`), and talks to the
// backend in the stored form: a tree of `{operator, conditions}` groups and
// `{type, ...}` leaves (docs/status/ontwerp-soc-regels-v2.md, section 3). This module
// converts both ways and answers the questions the screen needs: how deep and how big is
// the rule, does one more row still fit, which error belongs to which row, and what does
// the rule say in plain language.
//
// Why a model and not the tree itself: the rows have a NOT BUTTON per row and per group
// (design A), while the stored form has NOT as a group of exactly one child. The model
// holds `not: true` on the node, `toTree` wraps it. The wrapper costs a level of depth
// in the backend (NOT counts as a group), so every limit question is answered on the
// SERIALISED tree, the same shape the backend measures. One source of truth for the
// limits: `registry.limits`; FALLBACK_LIMITS is only used before the registry has loaded.

export const FALLBACK_LIMITS = {
  max_depth: 4, max_leaves: 12, max_children: 8, max_regex: 3, max_images: 2,
  max_bytes: 8192, max_actions: 5, max_pattern_length: 200,
};

const REGEX_TYPES = new Set(["content_matches_regex", "content_not_match_regex"]);
export const isRegexType = (t) => REGEX_TYPES.has(t);
export const isImageType = (t) => typeof t === "string" && t.startsWith("image_");

let _seq = 0;
export const newId = () => `n${++_seq}`;

// ---------------------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------------------
export function newGroup(operator = "AND") {
  return { kind: "group", id: newId(), operator, not: false, children: [] };
}
export function newLeaf(type = "") {
  return { kind: "leaf", id: newId(), type, params: {}, not: false, extra: {}, legacy: null };
}

const isGroupNode = (n) => n && typeof n === "object" && !Array.isArray(n) && "operator" in n;

/** Registry condition by type, or null. */
export function conditionOf(registry, type) {
  return ((registry && registry.conditions) || []).find((c) => c.type === type) || null;
}

function paramToUi(p, value) {
  if (value === undefined || value === null) return p.type === "bool" ? false : "";
  if (p.type === "keywords" || p.type === "permissions") return Array.isArray(value) ? value.join(", ") : String(value);
  if (p.type === "bool") return value === true;
  return String(value);
}

function leafFromTree(node, registry) {
  const leaf = newLeaf(typeof node.type === "string" ? node.type : "");
  const cond = conditionOf(registry, leaf.type);
  if (!cond) {
    // A condition this builder cannot draw (an old rule with a type that is not in registry v2).
    // It stays visible and untouched; the backend names it when saving.
    leaf.legacy = JSON.parse(JSON.stringify(node));
    return leaf;
  }
  const known = new Set(cond.params.map((p) => p.name));
  for (const p of cond.params) leaf.params[p.name] = paramToUi(p, node[p.name]);
  for (const [k, v] of Object.entries(node)) {
    if (k === "type" || known.has(k) || (leaf.type === "rate_limit" && k === "event_key")) continue;
    leaf.extra[k] = v;
  }
  return leaf;
}

/**
 * Stored form (a tree, an OLD list, or one bare condition) -> model.
 * Returns `{root, notes}`: `notes` lists what the rows cannot show one-to-one (plain sentences);
 * the text switch asks for confirmation when it is not empty (Cloudflare does the same).
 */
export function fromTree(tree, registry) {
  const notes = [];
  let input = tree;
  if (Array.isArray(input)) input = { operator: "AND", conditions: input };
  else if (input && typeof input === "object" && !isGroupNode(input)) input = { operator: "AND", conditions: [input] };
  if (!isGroupNode(input)) return { root: newGroup("AND"), notes };

  const conv = (node) => {
    if (!isGroupNode(node)) return leafFromTree(node || {}, registry);
    const op = String(node.operator).trim().toUpperCase();
    const kids = Array.isArray(node.conditions) ? node.conditions : [];
    if (op === "NOT") {
      let inner;
      if (kids.length === 1) inner = conv(kids[0]);
      else {
        inner = newGroup("AND");
        inner.children = kids.map(conv);
        notes.push("A NOT with more than one item was read as NOT (all of these).");
      }
      if (inner.not) {
        inner.not = false;
        notes.push("Two NOTs in a row cancel each other out, so both were removed.");
      } else inner.not = true;
      return inner;
    }
    const g = newGroup(op === "OR" ? "OR" : "AND");
    if (op !== "AND" && op !== "OR") notes.push(`'${node.operator}' is not an operator; the group was read as ALL.`);
    g.children = kids.map(conv);
    return g;
  };

  let root = conv(input);
  if (root.kind === "leaf" || root.not) {
    const wrap = newGroup("AND");
    wrap.children = [root];
    root = wrap;
  }
  return { root, notes };
}

// ---------------------------------------------------------------------------------------
// Model -> stored form
// ---------------------------------------------------------------------------------------
const splitList = (text) => String(text).split(",").map((s) => s.trim()).filter(Boolean);

function paramToTree(p, value) {
  if (p.type === "bool") return value === true ? true : undefined;
  if (value === undefined || value === null) return undefined;
  if (p.type === "keywords" || p.type === "permissions") {
    const list = splitList(value);
    return list.length ? list : undefined;
  }
  const text = String(value);
  if (!text.trim()) return undefined;
  if (p.type === "number") return /^-?\d{1,9}$/.test(text.trim()) ? parseInt(text.trim(), 10) : text.trim();
  if (p.type === "role_id" || p.type === "channel_id") return text.trim();
  if (p.type === "select") return text;
  return text;                                   // pattern, text: exactly as typed
}

export function leafToTree(leaf, registry) {
  if (leaf.legacy) return JSON.parse(JSON.stringify(leaf.legacy));
  const out = { type: leaf.type };
  const cond = conditionOf(registry, leaf.type);
  if (cond) for (const p of cond.params) {
    const v = paramToTree(p, leaf.params[p.name]);
    if (v !== undefined) out[p.name] = v;
  }
  Object.assign(out, leaf.extra || {});
  return out;
}

const isBlankLeaf = (n) => n.kind === "leaf" && !n.legacy && !n.type;

/**
 * Model -> `{tree, paths}`. `paths` maps the path of every node in the SERIALISED tree (the
 * path format of the backend errors: `conditions.conditions[1].pattern`) to the model node id,
 * so an error can be put on the right row.
 * `skipBlank` drops rows without a condition and groups left empty (for the text view and the test
 * panel, which cannot say anything about half-made rows).
 */
export function toTree(root, registry, { skipBlank = false } = {}) {
  const paths = {};
  const ser = (node, path) => {
    if (node.kind === "leaf") {
      let leaf = leafToTree(node, registry);
      if (node.not) {
        paths[path] = { id: node.id, part: "not" };
        paths[`${path}.conditions[0]`] = { id: node.id, part: "leaf" };
        return { operator: "NOT", conditions: [leaf] };
      }
      paths[path] = { id: node.id, part: "leaf" };
      return leaf;
    }
    const innerPath = node.not ? `${path}.conditions[0]` : path;
    let kids = node.children;
    if (skipBlank) kids = kids.filter((k) => !isBlankLeaf(k));
    const mapped = [];
    for (const k of kids) {
      const idx = mapped.length;
      const kid = ser(k, `${innerPath}.conditions[${idx}]`);
      mapped.push(kid);
    }
    let inner = { operator: node.operator, conditions: mapped };
    if (node.not) {
      paths[path] = { id: node.id, part: "not" };
      paths[innerPath] = { id: node.id, part: "group" };
      return { operator: "NOT", conditions: [inner] };
    }
    paths[path] = { id: node.id, part: "group" };
    return inner;
  };
  let tree = ser(root, "conditions");
  if (skipBlank) tree = prune(tree);
  return { tree, paths };
}

// skipBlank leaves groups with no children behind; take them out (the root stays).
function prune(node) {
  if (!isGroupNode(node)) return node;
  const kids = node.conditions.map(prune).filter((k) => !(isGroupNode(k) && k.conditions.length === 0));
  const out = { operator: node.operator, conditions: kids };
  return out;
}

// ---------------------------------------------------------------------------------------
// Half-made rows
// ---------------------------------------------------------------------------------------
function missingHint(p) {
  if (p.type === "role_id") return "choose a role";
  if (p.type === "channel_id") return "choose a channel";
  return `fill in ${p.name.replace(/_/g, " ")}`;
}

/** The hints of a row as one phrase: "fill in limit and seconds". */
export const missingWords = (missing) => missing.map((m, i) => (i && m.hint.startsWith("fill in ") ? m.hint.slice(8) : m.hint)).join(" and ");

/** What a row still needs, as `[{part, hint}]` (`part`: "field", "op" or "p:<name>"). Empty = nothing is missing.
 *  This only points the person at the gap; the backend stays the one that accepts or refuses a rule. */
export function missingParts(leaf, registry) {
  if (!leaf || leaf.legacy) return [];
  const cond = conditionOf(registry, leaf.type);
  if (!cond) {
    if (leaf.type) return [];
    return [leaf.pickedField ? { part: "op", hint: "choose an operator" } : { part: "field", hint: "choose a field" }];
  }
  return (cond.params || []).filter((p) => p.required && p.type !== "bool" && paramToTree(p, (leaf.params || {})[p.name]) === undefined)
    .map((p) => ({ part: `p:${p.name}`, hint: missingHint(p) }));
}

/** A row nothing has been chosen in yet (just added). It is not "half" until the person tries to save. */
export const isUntouched = (leaf) => !!leaf && !leaf.legacy && !leaf.type && !leaf.pickedField;

/** Every row of the model that still misses something, in screen order: `[{leaf, missing}]`. */
export function incompleteLeaves(root, registry) {
  const out = [];
  const walk = (n) => {
    if (n.kind === "group") { n.children.forEach(walk); return; }
    const missing = missingParts(n, registry);
    if (missing.length) out.push({ leaf: n, missing });
  };
  walk(root);
  return out;
}

// ---------------------------------------------------------------------------------------
// Measuring and limits
// ---------------------------------------------------------------------------------------
/** Depth (root group = 1, NOT counts), leaves, regex and image leaves, and the widest group. */
export function stats(tree) {
  const s = { depth: 0, leaves: 0, regex: 0, images: 0, maxChildren: 0 };
  const walk = (n, depth) => {
    if (isGroupNode(n)) {
      s.depth = Math.max(s.depth, depth);
      const kids = Array.isArray(n.conditions) ? n.conditions : [];
      s.maxChildren = Math.max(s.maxChildren, kids.length);
      kids.forEach((k) => walk(k, depth + 1));
    } else {
      s.leaves += 1;
      if (isRegexType(n && n.type)) s.regex += 1;
      if (isImageType(n && n.type)) s.images += 1;
    }
  };
  walk(tree, 1);
  return s;
}

/** `null` when the tree is within the limits, otherwise the first limit it breaks: depth | leaves | children | regex | images. */
export function firstBreach(tree, limits = FALLBACK_LIMITS) {
  const s = stats(tree);
  if (s.depth > limits.max_depth) return "depth";
  if (s.leaves > limits.max_leaves) return "leaves";
  if (s.maxChildren > limits.max_children) return "children";
  if (s.regex > limits.max_regex) return "regex";
  if (s.images > limits.max_images) return "images";
  return null;
}

export function breachText(kind, limits = FALLBACK_LIMITS) {
  return {
    depth: `Groups can be nested ${limits.max_depth} levels deep, and a NOT counts as a level.`,
    leaves: `A rule can have at most ${limits.max_leaves} conditions.`,
    children: `A group can hold at most ${limits.max_children} items.`,
    regex: `A rule can have at most ${limits.max_regex} regex conditions.`,
    images: `A rule can have at most ${limits.max_images} image conditions.`,
  }[kind] || "";
}

export function cloneModel(node) { return JSON.parse(JSON.stringify(node)); }

export function findNode(root, id, parent = null) {
  if (root.id === id) return { node: root, parent };
  if (root.kind === "group") for (const k of root.children) {
    const hit = findNode(k, id, root);
    if (hit) return hit;
  }
  return null;
}

/** Would the rule still fit after `mutate(clone)`? Returns `null` (fits) or the breached limit. */
export function wouldBreach(root, registry, limits, mutate) {
  const copy = cloneModel(root);
  mutate(copy);
  return firstBreach(toTree(copy, registry).tree, limits);
}

export const addLeafTo = (groupId, leaf = newLeaf()) => (copy) => { findNode(copy, groupId).node.children.push(leaf); };
export const addGroupTo = (groupId) => (copy) => {
  const g = newGroup("AND"); g.children.push(newLeaf());
  findNode(copy, groupId).node.children.push(g);
};
export const toggleNotOn = (id) => (copy) => { const n = findNode(copy, id).node; n.not = !n.not; };
export const setTypeOn = (id, type) => (copy) => { findNode(copy, id).node.type = type; };

// ---------------------------------------------------------------------------------------
// Errors: backend `{path, message}` -> the row they belong to
// ---------------------------------------------------------------------------------------
/**
 * Spreads `errors` over the model. Returns
 *   byNode: Map(nodeId -> {node: [msg], fields: {name: [msg]}})
 *   general: [{path, message}]   (everything that is not about a row or group)
 */
export function mapErrors(errors, paths) {
  const byNode = new Map();
  const general = [];
  const keys = Object.keys(paths).sort((x, y) => y.length - x.length);
  const put = (id, field, message) => {
    if (!byNode.has(id)) byNode.set(id, { node: [], fields: {} });
    const e = byNode.get(id);
    if (field) (e.fields[field] = e.fields[field] || []).push(message);
    else e.node.push(message);
  };
  for (const err of errors || []) {
    const p = String(err.path || "");
    if (!p.startsWith("conditions")) { general.push(err); continue; }
    if (paths[p]) { put(paths[p].id, null, err.message); continue; }
    // `<node path>.<field>`: the longest node path that is a prefix (a NOT wrapper is not a node of its own)
    const prefix = keys.find((k) => paths[k].part !== "not" && p.startsWith(k + "."));
    if (prefix) {
      put(paths[prefix].id, p.slice(prefix.length + 1).split(/[.[]/)[0], err.message);
      continue;
    }
    general.push(err);
  }
  return { byNode, general };
}

/** `conditions.conditions[1].conditions[0].pattern` -> "item 2 of the top group, then item 1, field 'pattern'". */
export function pathToWords(path) {
  const parts = String(path || "").split(".");
  const out = [];
  let field = null;
  for (const part of parts) {
    const m = part.match(/^conditions\[(\d+)\]$/);
    if (m) out.push(`item ${Number(m[1]) + 1}`);
    else if (part !== "conditions") field = part;
  }
  let text = out.length ? out.map((s, i) => (i === 0 ? `${s} of the top group` : `${s} of that group`)).join(", then ") : "the top group";
  if (field) text += `, field '${field}'`;
  return text;
}

// ---------------------------------------------------------------------------------------
// The "Reads as" sentence
// ---------------------------------------------------------------------------------------
const OP_UNIT = /^(.*?)\s*\(([^)]+)\)$/;

function valueWords(p, v) {
  if (Array.isArray(v)) return v.map((x) => `“${x}”`).join(" or ");
  if (p && p.type === "pattern") return `“${v}”`;
  return String(v);
}

export function leafSentence(leaf, registry) {
  const cond = conditionOf(registry, leaf.type);
  if (!cond) return leaf.type ? `a condition called ${leaf.type}` : "a condition you have not chosen yet";
  const params = cond.params || [];
  const first = params.find((p) => leaf[p.name] !== undefined && p.type !== "bool" && p.type !== "select")
    || params.find((p) => leaf[p.name] !== undefined);
  let op = cond.operator;
  let unit = "";
  const m = op.match(OP_UNIT);
  if (m) { op = m[1]; unit = m[2]; }
  const bits = [cond.field, op];
  if (cond.value_type !== "none" && first) bits.push(valueWords(first, leaf[first.name]) + (unit ? ` ${unit}` : ""));
  else if (cond.value_type !== "none") bits.push("…");
  let text = bits.join(" ");
  const extras = params.filter((p) => p !== first && leaf[p.name] !== undefined && leaf[p.name] !== false)
    .map((p) => (p.type === "bool" ? p.name.replace(/_/g, " ") : `${p.name.replace(/_/g, " ")} ${valueWords(p, leaf[p.name])}`));
  if (extras.length) text += ` (${extras.join(", ")})`;
  return text;
}

export function expressionSentence(tree, registry) {
  const walk = (n, top) => {
    if (!isGroupNode(n)) return leafSentence(n || {}, registry);
    const kids = (n.conditions || []).map((k) => walk(k, false));
    if (n.operator === "NOT") return `not (${kids.join(" and ")})`;
    if (!kids.length) return "";
    const joined = kids.join(n.operator === "OR" ? " or " : " and ");
    return !top && kids.length > 1 ? `(${joined})` : joined;
  };
  return walk(tree, true);
}

function actionSentence(a, registry) {
  const def = ((registry && registry.actions) || []).find((x) => x.action === a.action);
  const label = (def ? def.label : a.action || "an action").toLowerCase();
  const bits = Object.entries(a).filter(([k, v]) => k !== "action" && v !== "" && v !== undefined && v !== null)
    .map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v).length > 40 ? String(v).slice(0, 40) + "…" : v}`);
  // Notify-acties: een lege titel en een leeg bericht zijn toegestaan; de bot schrijft dan zelf de melding.
  const melding = typeof a.action === "string" && a.action.startsWith("notify_");
  if (melding && !a.title && !a.message) return `${label} (text is filled in automatically)`;
  if (melding && (!a.title || !a.message)) bits.push(`the ${a.title ? "message" : "title"} is filled in automatically`);
  return bits.length ? `${label} (${bits.join(", ")})` : label;
}

/**
 * The same rule as a list: every condition and every action on a line of its own, with the groups kept as headings.
 * `{conditions: [{text, children?}], actions: [text]}`, written with the same words as the sentence.
 */
export function readsList({ tree, registry, actions }) {
  const walk = (n) => {
    if (!isGroupNode(n)) return { text: leafSentence(n || {}, registry) };
    const kids = n.conditions || [];
    if (n.operator === "NOT") {
      const only = kids.length === 1 ? kids[0] : null;
      if (only && !isGroupNode(only)) return { text: `not: ${leafSentence(only, registry)}` };
      if (only && only.operator === "OR") return { text: "None of these:", children: (only.conditions || []).map(walk) };
      return { text: "Not all of these together:", children: (only ? only.conditions || [] : kids).map(walk) };
    }
    return { text: n.operator === "OR" ? "At least one of these:" : "All of these:", children: kids.map(walk) };
  };
  let conditions = [];
  if (tree) {
    const top = walk(tree);
    const plain = isGroupNode(tree) && tree.operator !== "NOT";
    if (!top.children) conditions = [top];
    else if (top.children.length) conditions = plain && top.children.length === 1 ? top.children : [top];
  }
  return { conditions, actions: (actions || []).map((a) => actionSentence(a, registry)) };
}

/**
 * The whole rule as one sentence. `tree` is the serialised tree, `actions` the cleaned actions.
 * Built as plain text; the caller puts it in with textContent, never as HTML.
 */
export function readsAs({ tree, registry, eventType, runState, actions }) {
  const ev = ((registry && registry.events) || []).find((e) => e.value === eventType);
  const when = ev ? ev.label.replace(/^When /, "") : "the event happens";
  const expr = tree ? expressionSentence(tree, registry) : "";
  const acts = (actions || []).map((a) => actionSentence(a, registry));
  const joinList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0] || "");
  const lead = runState === "enforce" ? "Active" : "Log only";
  const cond = expr ? `if ${expr}` : "if no condition is set yet (add one below)";
  const then = acts.length ? `then ${joinList(acts)}` : "then nothing yet (add an action below)";
  const tail = runState === "enforce" ? "" : " In Log only nothing is done; it is recorded as a test.";
  return `${lead}: when ${when}, ${cond}, ${then}.${tail}`;
}

// ---------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------
/** Action rows (UI values as text) -> the stored form. Empty fields are left out: no placeholder is ever sent. */
export function actionsToTree(rows, registry) {
  return rows.map((r) => {
    const def = ((registry && registry.actions) || []).find((a) => a.action === r.action);
    const out = { action: r.action };
    for (const f of (def && def.fields) || []) {
      const raw = r.values[f.name];
      if (raw === undefined || raw === null || String(raw).trim() === "") continue;
      out[f.name] = f.type === "number" && /^\d{1,9}$/.test(String(raw).trim()) ? parseInt(String(raw).trim(), 10) : String(raw);
    }
    return out;
  });
}

export function actionsFromTree(list) {
  return (Array.isArray(list) ? list : []).map((a) => {
    const values = {};
    for (const [k, v] of Object.entries(a || {})) if (k !== "action") values[k] = String(v);
    return { id: newId(), action: (a && a.action) || "", values };
  });
}
