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

// ---------------------------------------------------------------------------------------------------------------------
// The canvas (1.8.0, D2 second round): what the small cards and the picker panels say. Still pure.
// ---------------------------------------------------------------------------------------------------------------------

/** The event groups of the trigger picker, in this order. */
export const EVENT_GROUPS = [
  { key: "message", label: "Messages" },
  { key: "member", label: "Members" },
  { key: "role", label: "Roles" },
  { key: "channel", label: "Channels" },
  { key: "webhook", label: "Webhooks" },
  { key: "reaction", label: "Reactions" },
];

export function eventGroup(value) {
  const key = String(value || "").split("_")[0];
  return EVENT_GROUPS.find((g) => g.key === key) || { key: "other", label: "Other" };
}

/** Events grouped for the picker, filtered by a search text (label or group, case ignored). Empty groups are left out. */
export function groupedEvents(registry, query = "") {
  const q = String(query).trim().toLowerCase();
  const events = ((registry && registry.events) || []).filter((e) => !q
    || e.label.toLowerCase().includes(q) || eventGroup(e.value).label.toLowerCase().includes(q));
  const groups = [...EVENT_GROUPS, { key: "other", label: "Other" }].map((g) => ({
    ...g, events: events.filter((e) => eventGroup(e.value).key === g.key),
  }));
  return groups.filter((g) => g.events.length);
}

/** A short explanation per action, for the action picker. */
export const ACTION_INFO = {
  delete_message: "Removes the message that matched.",
  send_message: "Posts a message in the same channel. Nobody is pinged.",
  timeout_user: "Mutes the member for a while.",
  kick_user: "Removes the member from the server. They can join again.",
  ban_user: "Bans the member from the server.",
  quarantine_user: "Takes the member's roles away until a moderator releases them. Log only for now.",
  deny_channel_access: "Hides one channel from this member for a while. Roles and other permissions stay as they are.",
  lock_channel: "Stops everyone from writing in the channel for a while.",
  set_slowmode: "Sets slowmode in the channel.",
  delete_channel: "Deletes the channel.",
  lock_server: "Stops everyone from writing in every channel for a while.",
  delete_role: "Deletes the role.",
  delete_webhook: "Deletes the webhook.",
  increase_risk_score: "Raises the risk score of the server.",
  notify_owner: "Sends the server owner a message about it.",
  notify_whitelist: "Sends the trusted members a message about it.",
};

/** Seconds in words: 3600 -> "1 hour", 90 -> "1 minute 30 seconds" (two units at most). */
export function duration(seconds) {
  let s = Math.max(0, Math.floor(Number(seconds) || 0));
  const parts = [];
  for (const [name, size] of [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]]) {
    const n = Math.floor(s / size);
    s -= n * size;
    if (n) parts.push(`${n} ${name}${n === 1 ? "" : "s"}`);
  }
  return parts.slice(0, 2).join(" ") || "0 seconds";
}

const DEFAULT_SECONDS = { deny_channel_access: 3600, timeout_user: 60, lock_channel: 60, lock_server: 300 };

/** The card of an action: `{title, sub}`. "Deny channel access" / "1 hour". */
export function actionCard(row, registry) {
  if (!row || !row.action) return { title: "Choose an action", sub: "Not chosen yet" };
  const def = ((registry && registry.actions) || []).find((a) => a.action === row.action);
  const title = def ? def.label : row.action;
  const v = (row.values || {});
  const num = (k) => (/^\d{1,9}$/.test(String(v[k] ?? "").trim()) ? Number(String(v[k]).trim()) : null);
  let sub = "Action";
  if (row.action in DEFAULT_SECONDS) sub = duration(num("duration_seconds") ?? DEFAULT_SECONDS[row.action]);
  if (row.action === "set_slowmode") sub = `${duration(num("seconds") ?? 10)} between messages`;
  if (row.action === "increase_risk_score") sub = `+${num("amount") ?? 5}`;
  if (row.action === "send_message") sub = v.message ? String(v.message).slice(0, 40) : "No text yet";
  if (row.action.startsWith("notify_")) sub = v.title ? String(v.title).slice(0, 40) : "Text filled in automatically";
  return { title, sub };
}

/** "3 conditions · All of these are true" for the Condition card. */
export function conditionCard(flow) {
  const c = flow && flow.conditions;
  if (!c) return { title: "Condition", sub: "No rows yet" };
  const leaves = (n) => (n.kind === "leaf" ? 1 : n.children.reduce((s, k) => s + leaves(k), 0));
  const n = leaves(c);
  return { title: "Condition", sub: `${n} ${n === 1 ? "row" : "rows"} · ${c.title}` };
}

/** Which icon a card gets. */
export function iconOf(kind, value) {
  if (kind === "trigger") return eventGroup(value).key;
  if (kind === "condition") return "condition";
  const map = {
    delete_message: "trash", delete_channel: "trash", delete_role: "trash", delete_webhook: "trash",
    send_message: "chat", timeout_user: "clock", kick_user: "door", ban_user: "ban", quarantine_user: "shield",
    deny_channel_access: "eyeoff", lock_channel: "lock", lock_server: "lock", set_slowmode: "clock",
    increase_risk_score: "gauge", notify_owner: "bell", notify_whitelist: "bell",
  };
  return map[value] || "bolt";
}

/** Actions for the picker: allowed for this event, filtered by search; each with why it cannot be chosen ("" when it can). */
// `count` (1.9.0): the actions of BOTH branches; the limit is over If true and If false together.
export function pickableActions({ registry, allowed, used, max, query = "", count = null }) {
  const q = String(query).trim().toLowerCase();
  const full = (count == null ? (used || []).length : count) >= max;
  return ((registry && registry.actions) || [])
    .filter((a) => (allowed || []).includes(a.action))
    .filter((a) => !q || a.label.toLowerCase().includes(q) || (ACTION_INFO[a.action] || "").toLowerCase().includes(q))
    .map((a) => ({
      action: a.action, label: a.label, info: ACTION_INFO[a.action] || "",
      why: (used || []).includes(a.action) ? (count == null ? "Already in this rule." : "Already in this branch.") : (full ? (count == null ? `A rule has at most ${max} actions.` : `A rule has at most ${max} actions in If true and Everything else together.`) : ""),
    }));
}
