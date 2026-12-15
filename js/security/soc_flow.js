// SOC Rule Builder v2, the Flow view (1.8.0, D2). The fourth view of the SAME rule: the model `S.root` and the
// action rows, read and never copied. This file is pure (no DOM), so Node can test it (tests/test_soc_flow.mjs).
//
// What it borrows from flow editors (researched before building, see the release report):
//   * Power Automate (new designer), Zapier, Shopify Flow: cards top to bottom, the trigger first, one line
//     between the cards; selecting a card opens it for editing;
//   * Make: the condition is a filter ON the line between the trigger and what happens after;
//   * Node-RED: groups as a visible frame around the steps that belong together.
// What it leaves out on purpose: a "No"/"False" branch (n8n, Power Automate). The Bucky engine has none: when the
// conditions are not true, nothing happens. Saying otherwise would draw a promise the engine does not keep.
import * as B from "./soc_boom.js";

const GROUP_TITLE = {
  AND: "All of these are true",
  OR: "At least one of these is true",
};
const NOT_GROUP_TITLE = {
  AND: "Not all of these together",
  OR: "None of these",
};

function leafText(leaf, registry) {
  if (!leaf.type && !leaf.legacy) return "A condition you have not chosen yet";
  const text = B.leafSentence(B.leafToTree(leaf, registry), registry);
  const first = text.charAt(0).toUpperCase() + text.slice(1);
  return leaf.not ? `Not: ${text}` : first;
}

function node(n, registry, isRoot) {
  if (n.kind === "group") {
    return {
      kind: "group", id: n.id, root: !!isRoot, not: !!n.not, operator: n.operator,
      title: (n.not ? NOT_GROUP_TITLE : GROUP_TITLE)[n.operator] || GROUP_TITLE.AND,
      children: n.children.map((k) => node(k, registry, false)),
    };
  }
  return { kind: "leaf", id: n.id, not: !!n.not, text: leafText(n, registry), blank: !n.type && !n.legacy };
}

function actionText(row, registry) {
  if (!row.action) return "An action you have not chosen yet";
  const [text] = B.readsList({ tree: null, registry, actions: B.actionsToTree([row], registry) }).actions;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The rule as three stages: `{trigger, conditions, actions, mode}`.
 *   trigger    {label}
 *   conditions null when there are none, else the root group as `{kind, id, title, children}` (leaves `{kind, id, text}`)
 *   actions    [{id, text}] in the order they run in the list (notifications run last in the bot; the list order is
 *              what the person wrote, and the card says so)
 * No else branch: when the conditions are not true, nothing happens.
 */
export function flowModel({ root, registry, eventType, actions, runState }) {
  const ev = ((registry && registry.events) || []).find((e) => e.value === eventType);
  const conditions = root && root.children && root.children.length ? node(root, registry, true) : null;
  return {
    trigger: { label: ev ? ev.label : "No event chosen yet" },
    conditions,
    actions: (actions || []).map((a) => ({ id: a.id, text: actionText(a, registry) })),
    mode: runState === "enforce" ? "Enforce: Bucky takes these actions." : "Log only: Bucky records what it would do and does nothing.",
  };
}

/** How many cards the flow shows (trigger + every condition and group + every action), for the screen-reader summary. */
export function countCards(flow) {
  const walk = (n) => (n ? 1 + (n.children || []).reduce((s, k) => s + walk(k), 0) : 0);
  return 1 + walk(flow.conditions) + flow.actions.length;
}
