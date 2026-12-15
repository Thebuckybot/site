// Node-test van js/security/soc_proef.js ("Try a message", 1.9.0): dezelfde uitkomst als de bot, per knoop.
// De vectoren (tests/soc_proef_vectoren.json) zijn hetzelfde bestand als bucky1.0/tests/SOC/soc_proef_vectoren.json;
// de verwachting komt uit de ECHTE engine van de bot, en de bot draait ze in tests/SOC/test_soc_proef_vectoren.py.
// DRAAIEN: node tests/test_soc_proef.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import * as P from "../js/security/soc_proef.js";

const V = JSON.parse(fs.readFileSync(new URL("./soc_proef_vectoren.json", import.meta.url), "utf8"));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  OK  ", name); };
const groups = (node, out = []) => { if (node.kind === "group") { out.push(node.result); node.children.forEach((k) => groups(k, out)); } return out; };

t(`er zijn genoeg vectoren (${V.cases.length})`, () => assert.ok(V.cases.length >= 60));
for (const c of V.cases) {
  t(`vector: ${c.name}`, () => {
    const r = P.evaluate(c.conditions, c.event_type, c.sample);
    assert.equal(r.result, c.expect.result, "uitkomst");
    assert.deepEqual(r.leaves, c.expect.leaves, "bladen");
    assert.deepEqual(groups(r.tree), c.expect.groups, "groepen");
  });
}

t("een regex is hier onbekend, met een reden die naar Test this rule wijst", () => {
  const r = P.evaluate({ type: "content_matches_regex", pattern: "a" }, "message_create", { content: "a" });
  assert.equal(r.result, "unknown");
  assert.match(r.tree.children[0].reason, /Test this rule/);
});
t("de redenen van de bot staan er woord voor woord", () => {
  const r = P.evaluate({ type: "rate_limit" }, "message_create", {});
  assert.equal(r.tree.children[0].reason, "It counts events over time, so one sample cannot judge it.");
});
t("wouldDo: waar = If true, onwaar = If false, onbekend = niets", () => {
  const a = [{ action: "delete_message" }]; const e = [{ action: "notify_owner" }];
  assert.deepEqual(P.wouldDo("true", a, e), { branch: "then", actions: ["delete_message"] });
  assert.deepEqual(P.wouldDo("false", a, e), { branch: "else", actions: ["notify_owner"] });
  assert.deepEqual(P.wouldDo("unknown", a, e), { branch: null, actions: [] });
  assert.deepEqual(P.wouldDo("false", a, []), { branch: "else", actions: [] });
});
t("alleen berichtregels zijn te proberen", () => {
  assert.ok(P.canTry("message_create") && P.canTry("message_edit"));
  assert.ok(!P.canTry("member_join") && !P.canTry("role_update"));
});
t("de module kan niets versturen of bewaren (geen fetch, storage, cookie of import)", () => {
  const src = fs.readFileSync(new URL("../js/security/soc_proef.js", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  for (const w of ["fetch(", "XMLHttpRequest", "localStorage", "sessionStorage", "document.cookie", "sendBeacon", "WebSocket", "import "]) assert.ok(!src.includes(w), w);
});
console.log(`${n} tests OK`);
