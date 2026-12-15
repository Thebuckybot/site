// Rules that get in each other's way (1.9.0, point 4): warnings in the builder, computed in the browser from the list
// of rules the page already has. Nothing is sent; nothing is blocked. Each warning names the other rule.
//
// What counts (only enabled rules on the SAME event; a rule never warns about itself):
//   * same      - the same conditions: both rules act on exactly the same messages.
//   * delete    - both delete the message (in any branch): the first delete wins, the other has nothing left.
//   * punish    - both punish the member (timeout, kick, ban) in a branch that can run on the same message: a member who
//                 matches both gets both.
//   * else      - this rule has If false actions while the other acts on the same event: one message can get actions
//                 from both rules, also when it does not match this one.
// Exceptions per rule (point 4) are not used to hide warnings: a warning says "may", and the owner decides.

const PUNISH = new Set(["timeout_user", "kick_user", "ban_user", "quarantine_user"]);
const MAX = 6;

function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).filter((k) => !k.startsWith("_")).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** The stored conditions as a group, so a list form and a tree of the same rule compare equal. */
export function normalTree(c) {
  if (Array.isArray(c)) return { operator: "AND", conditions: c };
  if (c && typeof c === "object" && !("operator" in c)) return { operator: "AND", conditions: [c] };
  if (c && typeof c === "object") return { operator: String(c.operator).toUpperCase(), conditions: (c.conditions || []).map((k) => (k && typeof k === "object" && "operator" in k ? normalTree(k) : k)) };
  return { operator: "AND", conditions: [] };
}
const names = (list) => (Array.isArray(list) ? list : []).map((a) => a && a.action).filter(Boolean);

/**
 * @param {object} me      {id, eventType, conditions, actions, elseActions}  (actions as [{action}])
 * @param {Array}  rules   the list from GET /rules
 * @param {object} registry  for action labels
 * @returns {Array<{id, name, kind, text}>}  at most MAX, the strongest kinds first
 */
export function conflicts(me, rules, registry) {
  const label = (a) => (((registry && registry.actions) || []).find((x) => x.action === a) || {}).label || a;
  const mine = canon(normalTree(me.conditions));
  const myThen = names(me.actions); const myElse = names(me.elseActions);
  const myAll = myThen.concat(myElse);
  const out = [];
  for (const r of rules || []) {
    if (!r || r.event_type !== me.eventType || Number(r.id) === Number(me.id) || !Number(r.enabled ?? 1)) continue;
    const theirThen = names(r.actions_json); const theirElse = names(r.else_actions_json);
    const theirAll = theirThen.concat(theirElse);
    const name = String(r.name || `Rule ${r.id}`);
    const add = (kind, text) => out.push({ id: Number(r.id), name, kind, text });
    if (canon(normalTree(r.conditions_json)) === mine) {
      add("same", `“${name}” has the same conditions on the same event, so both rules act on exactly the same messages.`);
    }
    if (myAll.includes("delete_message") && theirAll.includes("delete_message")) {
      add("delete", `“${name}” also deletes the message. When both run, the first delete wins and the other has nothing left to delete.`);
    }
    const myP = myAll.filter((a) => PUNISH.has(a)); const theirP = theirAll.filter((a) => PUNISH.has(a));
    if (myP.length && theirP.length) {
      add("punish", `“${name}” also punishes the member (${theirP.map(label).join(", ")}). A member who matches both gets both.`);
    }
    if (myElse.length && theirThen.length) {
      add("else", `“${name}” acts on the same event. With Everything else actions here, one message can get actions from both rules, also when it does not match this one.`);
    }
  }
  const order = { same: 0, punish: 1, delete: 2, else: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.id - b.id).slice(0, MAX);
}
