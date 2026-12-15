// Node-test van js/security/soc_botsing.js: waarschuwingen in de bouwer als regels elkaar in de weg zitten (1.9.0, punt 4).
// DRAAIEN: node tests/test_soc_botsing.mjs
import assert from "node:assert/strict";
import * as K from "../js/security/soc_botsing.js";

let n = 0;
const t = (naam, fn) => { fn(); n++; console.log("  OK  ", naam); };
const reg = { actions: [{ action: "ban_user", label: "Ban user" }, { action: "timeout_user", label: "Timeout user" }] };
const LINK = { type: "contains_link" };
const ik = (extra = {}) => ({ id: 1, eventType: "message_create", conditions: { operator: "AND", conditions: [LINK] }, actions: [{ action: "delete_message" }], elseActions: [], ...extra });
const regel = (id, extra = {}) => ({ id, name: `R${id}`, event_type: "message_create", enabled: 1, conditions_json: [{ type: "has_attachment" }], actions_json: [{ action: "notify_owner" }], ...extra });

t("geen waarschuwing tussen regels die niets delen", () => assert.deepEqual(K.conflicts(ik(), [regel(2)], reg), []));
t("dezelfde voorwaarden (ook als lijstvorm)", () => {
  const w = K.conflicts(ik(), [regel(2, { conditions_json: [LINK] })], reg);
  assert.equal(w[0].kind, "same"); assert.match(w[0].text, /“R2”/);
});
t("allebei verwijderen", () => assert.deepEqual(K.conflicts(ik(), [regel(2, { actions_json: [{ action: "delete_message" }] })], reg).map((x) => x.kind), ["delete"]));
t("allebei straffen, met de naam van de straf", () => {
  const w = K.conflicts(ik({ actions: [{ action: "timeout_user" }] }), [regel(2, { actions_json: [{ action: "ban_user" }] })], reg);
  assert.equal(w[0].kind, "punish"); assert.match(w[0].text, /Ban user/);
});
t("een If false-tak naast een andere regel op hetzelfde event", () => {
  assert.deepEqual(K.conflicts(ik({ elseActions: [{ action: "notify_owner" }] }), [regel(2)], reg).map((x) => x.kind), ["else"]);
});
t("verwijderen in de else-tak telt ook", () => {
  assert.ok(K.conflicts(ik({ actions: [], elseActions: [{ action: "delete_message" }] }), [regel(2, { actions_json: [{ action: "delete_message" }] })], reg).some((x) => x.kind === "delete"));
});
t("een ander event, een uitgeschakelde regel en de regel zelf tellen niet", () => {
  const rules = [regel(2, { event_type: "message_edit", actions_json: [{ action: "delete_message" }] }), regel(3, { enabled: 0, actions_json: [{ action: "delete_message" }] }),
    regel(1, { actions_json: [{ action: "delete_message" }] })];
  assert.deepEqual(K.conflicts(ik(), rules, reg), []);
});
t("hooguit zes, de sterkste eerst", () => {
  const rules = Array.from({ length: 9 }, (_, i) => regel(i + 2, { conditions_json: [LINK], actions_json: [{ action: "delete_message" }] }));
  const w = K.conflicts(ik(), rules, reg);
  assert.equal(w.length, 6); assert.ok(w.every((x) => x.kind === "same"));
});
console.log(`${n} tests OK`);
