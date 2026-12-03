// SOC rules v2, B5 - the pure part of the Steps view (no DOM, no network).
//
// PRINCIPLE: a rule is ONE tree. Steps, Rows and Expression are views of it. This file adds nothing
// to the model: `stepsOf` only reads the model into the shape Steps draws, and `rootFromSteps` writes
// it back. There is no second copy of the rule that could drift.
import { newGroup, conditionOf, isImageType } from "./soc_boom.js";
import { SENTENCES } from "./soc_stappen_data.js";

const isGroup = (n) => n && typeof n === "object" && !Array.isArray(n) && "operator" in n;
const op = (n) => String(n.operator).trim().toUpperCase();

export const REASON_NESTED = "This rule has nested groups, which Steps can't show. Use Rows or Expression.";

/**
 * Can Steps show this (serialised) tree without losing or hiding anything?
 * Fits: the top is ALL of conditions, with at most ONE item that is an ANY group of conditions; NOT only
 * directly on a condition; every condition type is known to registry v2 and uses only fields it knows.
 * Returns `{ok: true}` or `{ok: false, reason}` (a plain sentence for the person using the builder).
 */
export function pastInStappen(tree, registry) {
  let t = tree;
  if (Array.isArray(t)) t = { operator: "AND", conditions: t };
  else if (t && typeof t === "object" && !isGroup(t)) t = { operator: "AND", conditions: [t] };
  if (!isGroup(t)) return { ok: false, reason: "This rule cannot be read, so Steps can't show it. Use Expression." };
  if (op(t) === "NOT") return { ok: false, reason: "This rule starts with NOT on a whole group, which Steps can't show. Use Rows or Expression." };
  if (op(t) === "OR") return { ok: false, reason: "The top of this rule is an ANY group, which Steps can't show. Use Rows or Expression." };
  if (op(t) !== "AND") return { ok: false, reason: `This rule uses '${t.operator}', which Steps can't show. Use Rows or Expression.` };

  const leafProblem = (leaf) => {
    if (!leaf || typeof leaf !== "object" || Array.isArray(leaf)) return "This rule has something that is not a condition, which Steps can't show. Use Rows or Expression.";
    if (typeof leaf.type !== "string" || !leaf.type) return "One of the rows has no condition chosen yet. Finish it or remove it, then Steps can show the rule.";
    const cond = conditionOf(registry, leaf.type);
    if (!cond) return `This rule uses a condition (${leaf.type}) that Steps does not know. Use Rows or Expression.`;
    const known = new Set(["type", ...cond.params.map((p) => p.name), ...(leaf.type === "rate_limit" ? ["event_key"] : [])]);
    const odd = Object.keys(leaf).filter((k) => !known.has(k));
    if (odd.length) return `A condition has ${odd.length > 1 ? "fields" : "a field"} Steps does not know (${odd.join(", ")}). Use Rows or Expression.`;
    return null;
  };

  let anyGroups = 0;
  for (const kid of t.conditions || []) {
    if (isGroup(kid)) {
      const o = op(kid);
      if (o === "NOT") {
        const inner = (kid.conditions || [])[0];
        if (!(kid.conditions || []).length || (kid.conditions || []).length > 1 || isGroup(inner)) return { ok: false, reason: "This rule inverts a whole group (NOT), which Steps can't show. Use Rows or Expression." };
        const p = leafProblem(inner);
        if (p) return { ok: false, reason: p };
        continue;
      }
      if (o !== "OR") return { ok: false, reason: REASON_NESTED };
      anyGroups += 1;
      if (anyGroups > 1) return { ok: false, reason: "This rule has more than one ANY group, which Steps can't show. Use Rows or Expression." };
      for (const k2 of kid.conditions || []) {
        if (isGroup(k2)) {
          if (op(k2) === "NOT" && (k2.conditions || []).length === 1 && !isGroup(k2.conditions[0])) {
            const p = leafProblem(k2.conditions[0]);
            if (p) return { ok: false, reason: p };
            continue;
          }
          return { ok: false, reason: REASON_NESTED };
        }
        const p = leafProblem(k2);
        if (p) return { ok: false, reason: p };
      }
      continue;
    }
    const p = leafProblem(kid);
    if (p) return { ok: false, reason: p };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------------------
// The tree as Steps draws it, and back
// ---------------------------------------------------------------------------------------
/** Model root -> `{items}` in the order of the rule. An item is a condition or THE ANY group (kept in place). */
export function stepsOf(root) {
  return { id: root.id, items: root.children.map((k) => (k.kind === "group" ? { kind: "any", group: k } : { kind: "leaf", leaf: k })) };
}

/** `{items}` -> model root. The inverse of `stepsOf`: no value is dropped or invented. */
export function rootFromSteps(steps) {
  const root = newGroup("AND");
  if (steps.id) root.id = steps.id;
  root.children = steps.items.map((i) => (i.kind === "any" ? i.group : i.leaf));
  return root;
}

/** The ANY group of the rule, or null. */
export const anyGroupOf = (root) => root.children.find((k) => k.kind === "group") || null;

// ---------------------------------------------------------------------------------------
// Sentences with inputs
// ---------------------------------------------------------------------------------------
/** "The account is younger than {days} days" -> [{text}, {param: "days"}, {text}] */
export function parseSentence(template) {
  const out = [];
  for (const piece of String(template).split(/(\{[a-z_]+\})/)) {
    if (!piece) continue;
    const m = piece.match(/^\{([a-z_]+)\}$/);
    out.push(m ? { param: m[1] } : { text: piece });
  }
  return out;
}

const OP_UNIT = /^(.*?)\s*\(([^)]+)\)$/;

/**
 * The parts of the sentence for a condition: `{text}`, `{param}` (an input) and `{choice}` (the in-sentence choice,
 * `{choice: true, yes, no, value}`). With a written sentence the NOT is the choice (`hasChoice: true`) and the NOT
 * button is not needed. Without one, the generic "<field> <operator> <value>" from the registry is used, a negated
 * condition ends in " (NOT)" and the NOT button stays (`hasChoice: false`). `loose` lists the parameters the sentence
 * has no slot for (they are shown after it, so every parameter stays reachable).
 */
export function sentenceFor(type, negated, registry) {
  const cond = conditionOf(registry, type);
  if (!cond) return { parts: [{ text: type ? `A condition called ${type}` : "A condition you have not chosen yet" }], loose: [], generic: true, hasChoice: false, cond: null };
  const written = SENTENCES[type];
  let parts;
  let generic = false;
  let hasChoice = false;
  if (written) {
    parts = parseSentence(written.text).map((p) => (p.param === "choice" ? { choice: true, yes: written.yes, no: written.no, value: negated ? written.no : written.yes } : p));
    hasChoice = parts.some((p) => p.choice);
  } else {
    generic = true;
    let operator = cond.operator;
    let unit = "";
    const m = operator.match(OP_UNIT);
    if (m) { operator = m[1]; unit = m[2]; }
    const first = cond.params.find((p) => p.type !== "bool" && p.type !== "select");
    parts = [{ text: `${cond.field} ${operator} ` }];
    if (first) { parts.push({ param: first.name }); if (unit) parts.push({ text: ` ${unit}` }); }
    else if (cond.value_type !== "none" && cond.params[0]) parts.push({ param: cond.params[0].name });
  }
  if (!hasChoice && negated) parts.push({ text: " (NOT)" });
  const slots = new Set(parts.filter((p) => p.param).map((p) => p.param));
  for (const p of parts) if (p.param && !cond.params.some((c) => c.name === p.param)) delete p.param;   // a typo in the data never makes a ghost input
  const loose = cond.params.filter((p) => !slots.has(p.name));
  return { parts: parts.filter((p) => p.text || p.param || p.choice), loose, generic, hasChoice, cond };
}

/** Plain text of the sentence with the current values (for the summary, the ANY ticks and for screen readers). */
export function sentenceText(leaf, registry) {
  const { parts } = sentenceFor(leaf.type, !!leaf.not, registry);
  return parts.map((p) => (p.choice ? p.value : p.text !== undefined ? p.text : (leaf.params[p.param] === undefined || leaf.params[p.param] === "" ? "…" : String(leaf.params[p.param])))).join("").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------
/** Is the card's condition available now? The registry is the only source: no flag of our own. */
export function cardState(card, registry, allowedTypes) {
  const inRegistry = !!conditionOf(registry, card.type);
  const forEvent = (allowedTypes || []).includes(card.type);
  if (!inRegistry) return { available: false, reason: isImageType(card.type) ? "coming later" : "not available yet" };
  if (!forEvent) return { available: false, reason: "not for this event" };
  return { available: true, reason: "" };
}

export const countLeaves = (root) => root.children.reduce((n, k) => n + (k.kind === "group" ? k.children.length : 1), 0);
