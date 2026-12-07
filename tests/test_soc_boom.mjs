// Node-test voor js/security/soc_boom.js (de pure kant van de SOC-regelbouwer v2).
// DRAAIEN: node tests/test_soc_boom.mjs
import assert from "node:assert/strict";
import * as B from "../js/security/soc_boom.js";

const reg = {
  conditions: [
    { type: "contains_link", field: "Message text", operator: "contains a link", value_type: "none", params: [], explain: "" },
    { type: "content_matches_regex", field: "Message text", operator: "matches pattern", value_type: "pattern", params: [
      { name: "pattern", type: "pattern", required: true }, { name: "ignore_case", type: "bool", required: false }] },
    { type: "content_contains", field: "Message text", operator: "contains any word of", value_type: "keywords", params: [{ name: "keywords", type: "keywords", required: true }] },
    { type: "account_age_less_than", field: "Author's account", operator: "is younger than (days)", value_type: "number", params: [{ name: "days", type: "number", required: true }] },
    { type: "user_is_bot", field: "Author", operator: "is a bot", value_type: "none", params: [] },
    { type: "rate_limit", field: "Activity", operator: "happens more often than", value_type: "number", params: [
      { name: "limit", type: "number" }, { name: "seconds", type: "number" }, { name: "scope", type: "select", options: ["user", "channel", "guild"] }] },
  ],
  events: [{ value: "message_create", label: "When message is sent" }],
  actions: [{ action: "delete_message", label: "Delete message", fields: [] }, { action: "timeout_user", label: "Timeout user", fields: [{ name: "duration_seconds", type: "number" }] }],
};
const g = (op, ...c) => ({ operator: op, conditions: c });
const LINK = { type: "contains_link" };
const LIM = B.FALLBACK_LIMITS;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  OK  ", name); };

t("een boom gaat heen en weer zonder te veranderen (NOT op blad en op groep)", () => {
  const tree = g("AND", LINK, g("OR", { type: "account_age_less_than", days: 7 }, g("NOT", { type: "user_is_bot" })), g("NOT", g("AND", LINK, { type: "content_contains", keywords: ["a", "b"] })));
  const { root, notes } = B.fromTree(tree, reg);
  assert.deepEqual(notes, []);
  assert.deepEqual(B.toTree(root, reg).tree, tree);
});
t("een oude lijst wordt een AND-groep en een kaal blad ook", () => {
  assert.deepEqual(B.toTree(B.fromTree([LINK, { type: "user_is_bot" }], reg).root, reg).tree, g("AND", LINK, { type: "user_is_bot" }));
  assert.deepEqual(B.toTree(B.fromTree(LINK, reg).root, reg).tree, g("AND", LINK));
});
t("NOT telt als een niveau diepte, op de geserialiseerde boom", () => {
  const { root } = B.fromTree(g("AND", g("OR", g("NOT", g("AND", LINK)))), reg);   // 4 niveaus
  assert.equal(B.stats(B.toTree(root, reg).tree).depth, 4);
  assert.equal(B.firstBreach(B.toTree(root, reg).tree, LIM), null);
  const leaf = B.findNode(root, B.toTree(root, reg).paths["conditions.conditions[0].conditions[0].conditions[0].conditions[0]"].id).node;
  assert.equal(B.wouldBreach(root, reg, LIM, B.toggleNotOn(leaf.id)), "depth");
});
t("een tweede groep past niet op de dieptegrens, een voorwaarde wel", () => {
  const { root } = B.fromTree(g("AND", g("AND", g("AND", LINK))), reg);              // diepte 3
  const innermost = B.findNode(root, root.children[0].children[0].id).node;
  assert.equal(B.wouldBreach(root, reg, LIM, B.addGroupTo(innermost.id)), null);     // wordt 4
  innermost.children[0] = Object.assign(B.newGroup("AND"), { children: [B.newLeaf("contains_link")] });   // nu 4 diep
  assert.equal(B.wouldBreach(root, reg, LIM, B.addGroupTo(innermost.children[0].id)), "depth");
  assert.equal(B.wouldBreach(root, reg, LIM, B.addLeafTo(innermost.children[0].id)), null);
});
t("de grens van twaalf bladen, acht kinderen en drie regex", () => {
  const twaalf = g("AND", ...Array.from({ length: 4 }, () => g("AND", LINK, LINK, LINK)));
  const { root } = B.fromTree(twaalf, reg);
  assert.equal(B.stats(B.toTree(root, reg).tree).leaves, 12);
  assert.equal(B.wouldBreach(root, reg, LIM, B.addLeafTo(root.id)), "leaves");
  const acht = B.fromTree(g("AND", ...Array.from({ length: 8 }, () => LINK)), reg).root;
  assert.equal(B.wouldBreach(acht, reg, LIM, B.addLeafTo(acht.id)), "children");
  const re = { type: "content_matches_regex", pattern: "a" };
  const drie = B.fromTree(g("AND", re, re, re), reg).root;
  const blank = B.newLeaf(); drie.children.push(blank);
  assert.equal(B.wouldBreach(drie, reg, LIM, B.setTypeOn(blank.id, "content_matches_regex")), "regex");
});
t("twee NOT's achter elkaar vallen weg met een melding, de rijen kunnen ze niet tonen", () => {
  const { root, notes } = B.fromTree(g("AND", g("NOT", g("NOT", LINK))), reg);
  assert.equal(notes.length, 1);
  assert.deepEqual(B.toTree(root, reg).tree, g("AND", LINK));
});
t("een NOT aan de wortel wordt een kind van een AND", () => {
  const { root } = B.fromTree(g("NOT", LINK), reg);
  assert.deepEqual(B.toTree(root, reg).tree, g("AND", g("NOT", LINK)));
});
t("waarden: lijst als array, getal als getal, lege velden worden weggelaten (geen placeholder)", () => {
  const leaf = B.newLeaf("content_contains"); leaf.params = { keywords: "scam,  free nitro ," };
  assert.deepEqual(B.leafToTree(leaf, reg), { type: "content_contains", keywords: ["scam", "free nitro"] });
  const age = B.newLeaf("account_age_less_than"); age.params = { days: " 7 " };
  assert.deepEqual(B.leafToTree(age, reg), { type: "account_age_less_than", days: 7 });
  const rx = B.newLeaf("content_matches_regex"); rx.params = { pattern: "", ignore_case: false };
  assert.deepEqual(B.leafToTree(rx, reg), { type: "content_matches_regex" });
});
t("foutpaden komen bij de juiste rij, ook onder een NOT", () => {
  const { root } = B.fromTree(g("AND", LINK, g("NOT", { type: "content_matches_regex", pattern: "(" })), reg);
  const { paths } = B.toTree(root, reg);
  const regexId = root.children[1].id;
  const m = B.mapErrors([
    { path: "conditions.conditions[1].conditions[0].pattern", message: "bad regex" },
    { path: "conditions", message: "too many" }, { path: "name", message: "name needed" },
    { path: "conditions.conditions[0].type", message: "no type" },
  ], paths);
  assert.deepEqual(m.byNode.get(regexId).fields.pattern, ["bad regex"]);
  assert.deepEqual(m.byNode.get(root.children[0].id).fields.type, ["no type"]);
  assert.deepEqual(m.byNode.get(root.id).node, ["too many"]);
  assert.deepEqual(m.general.map((e) => e.path), ["name"]);
});
t("een pad wordt gewone taal", () => {
  assert.equal(B.pathToWords("conditions.conditions[1].conditions[0].pattern"), "item 2 of the top group, then item 1 of that group, field 'pattern'");
  assert.equal(B.pathToWords("conditions"), "the top group");
});
t("Reads as: eenheid achter de waarde, haakjes bij een groep, NOT, nooit HTML", () => {
  const tree = g("AND", { type: "account_age_less_than", days: 7 }, g("OR", LINK, g("NOT", { type: "user_is_bot" })));
  const s = B.readsAs({ tree, registry: reg, eventType: "message_create", runState: "log_only", actions: [{ action: "delete_message" }, { action: "timeout_user", duration_seconds: 600 }] });
  assert.match(s, /^Log only: when message is sent, if Author's account is younger than 7 days and \(Message text contains a link or not \(Author is a bot\)\), then delete message and timeout user \(duration seconds 600\)\./);
  const leeg = B.readsAs({ tree: g("AND"), registry: reg, eventType: "message_create", runState: "enforce", actions: [] });
  assert.match(leeg, /^Active: .*no condition is set yet.*nothing yet/);
  const xss = B.readsAs({ tree: g("AND", { type: "content_contains", keywords: ["<img src=x onerror=alert(1)>"] }), registry: reg, eventType: "message_create", runState: "log_only", actions: [] });
  assert.ok(xss.includes("<img"));   // blijft tekst; de pagina zet het met textContent
});
t("Reads as: een notify zonder tekst zegt dat de melding vanzelf wordt ingevuld, met tekst blijft het zoals het was", () => {
  const regN = { ...reg, actions: [...(reg.actions || []), { action: "notify_owner", label: "Notify owner" }, { action: "notify_whitelist", label: "Notify whitelist" }] };
  const lees = (actions) => B.readsAs({ tree: g("AND", LINK), registry: regN, eventType: "message_create", runState: "enforce", actions });
  assert.match(lees([{ action: "notify_owner" }]), /then notify owner \(text is filled in automatically\)\./);
  assert.match(lees([{ action: "notify_whitelist" }]), /notify whitelist \(text is filled in automatically\)/);
  assert.match(lees([{ action: "notify_owner", title: "Let op" }]), /notify owner \(title Let op, the message is filled in automatically\)/);
  assert.match(lees([{ action: "notify_owner", message: "Hoi" }]), /notify owner \(message Hoi, the title is filled in automatically\)/);
  const met = lees([{ action: "notify_owner", title: "A", message: "B" }]);
  assert.match(met, /notify owner \(title A, message B\)/);
  assert.ok(!met.includes("automatically"));
  assert.ok(!lees([{ action: "delete_message" }]).includes("automatically"));
});
t("acties: lege velden gaan niet mee, een getal wordt een getal", () => {
  const rows = [{ action: "timeout_user", values: { duration_seconds: "600" } }, { action: "delete_message", values: {} }];
  assert.deepEqual(B.actionsToTree(rows, reg), [{ action: "timeout_user", duration_seconds: 600 }, { action: "delete_message" }]);
  assert.deepEqual(B.actionsToTree([{ action: "timeout_user", values: { duration_seconds: " " } }], reg), [{ action: "timeout_user" }]);
});
t("een onbekende voorwaarde blijft ongewijzigd bewaard (oude regel)", () => {
  const oud = { type: "content_not_contains", keywords: ["x"] };
  const { root } = B.fromTree([oud], reg);
  assert.equal(root.children[0].legacy.type, "content_not_contains");
  assert.deepEqual(B.toTree(root, reg).tree, g("AND", oud));
});
t("skipBlank laat lege rijen en lege groepen weg", () => {
  const root = B.newGroup("AND"); root.children.push(B.newLeaf("contains_link"), B.newLeaf());
  const sub = B.newGroup("OR"); sub.children.push(B.newLeaf()); root.children.push(sub);
  assert.deepEqual(B.toTree(root, reg, { skipBlank: true }).tree, g("AND", LINK));
});
t("halve rijen: wat er mist, en een onaangeraakte rij apart", () => {
  const leeg = B.newLeaf();
  assert.deepEqual(B.missingParts(leeg, reg).map((m) => m.part), ["field"]);
  assert.equal(B.isUntouched(leeg), true);
  const veld = Object.assign(B.newLeaf(), { pickedField: "Message text" });
  assert.deepEqual(B.missingParts(veld, reg).map((m) => m.part), ["op"]);
  assert.equal(B.isUntouched(veld), false);
  const woorden = B.newLeaf("content_contains"); woorden.params.keywords = " , ";
  assert.deepEqual(B.missingParts(woorden, reg).map((m) => m.part), ["p:keywords"]);
  assert.equal(B.missingWords([{ hint: "fill in limit" }, { hint: "fill in seconds" }]), "fill in limit and seconds");
  const root = B.newGroup("AND"); root.children.push(B.newLeaf("contains_link"), woorden, B.newLeaf("user_is_bot"));
  assert.equal(B.incompleteLeaves(root, reg).length, 1);
});
t("de lijst onder Reads as: elke voorwaarde en actie een eigen regel, groepen als kop", () => {
  const tree = g("AND", LINK, g("OR", { type: "user_is_bot" }, g("NOT", LINK)));
  const l = B.readsList({ tree, registry: reg, actions: [{ action: "delete_message" }] });
  assert.deepEqual(l.conditions, [{ text: "All of these:", children: [{ text: "Message text contains a link" },
    { text: "At least one of these:", children: [{ text: "Author is a bot" }, { text: "not: Message text contains a link" }] }] }]);
  assert.deepEqual(l.actions, ["delete message"]);
  assert.deepEqual(B.readsList({ tree: g("AND", LINK), registry: reg }).conditions, [{ text: "Message text contains a link" }]);
  assert.deepEqual(B.readsList({ tree: g("AND"), registry: reg }), { conditions: [], actions: [] });
  assert.equal(B.readsList({ tree: g("AND", g("NOT", g("OR", LINK, LINK))), registry: reg }).conditions[0].text, "None of these:");
});
console.log(`${n} tests geslaagd`);
