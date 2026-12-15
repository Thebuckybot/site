// Node-test van js/security/soc_flow.js (de Flow-weergave, 1.8.0): dezelfde boom, drie stappen, geen "False"-tak.
// Tegen het echte registry-antwoord (tests/soc_registry_v2_snapshot.json).
// DRAAIEN: node tests/test_soc_flow.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import * as B from "../js/security/soc_boom.js";
import * as F from "../js/security/soc_flow.js";

const reg = JSON.parse(fs.readFileSync(new URL("./soc_registry_v2_snapshot.json", import.meta.url)));
const g = (op, ...c) => ({ operator: op, conditions: c });
const LINK = { type: "contains_link" };
const AGE = { type: "account_age_less_than", days: 7 };
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  OK  ", name); };

const model = (tree) => B.fromTree(tree, reg).root;
const acties = (lijst) => B.actionsFromTree(lijst);

t("drie stappen: trigger, voorwaarden, acties", () => {
  const f = F.flowModel({ root: model(g("AND", LINK, AGE)), registry: reg, eventType: "message_create",
    actions: acties([{ action: "delete_message" }]), runState: "log_only" });
  assert.equal(f.trigger.label, "When message is sent");
  assert.equal(f.conditions.title, "All of these are true");
  assert.equal(f.conditions.children.length, 2);
  assert.equal(f.actions.length, 1);
  assert.match(f.mode, /^Log only/);
});

t("de tekst van een voorwaarde is dezelfde zin als Reads as", () => {
  const root = model(g("AND", LINK));
  const f = F.flowModel({ root, registry: reg, eventType: "message_create", actions: [], runState: "enforce" });
  const zin = B.leafSentence(LINK, reg);
  assert.equal(f.conditions.children[0].text.toLowerCase(), zin.toLowerCase());
});

t("dezelfde boom: de ids van het model staan op de kaarten", () => {
  const root = model(g("AND", LINK, g("OR", AGE, LINK)));
  const f = F.flowModel({ root, registry: reg, eventType: "message_create", actions: [], runState: "enforce" });
  assert.equal(f.conditions.id, root.id);
  assert.equal(f.conditions.children[1].id, root.children[1].id);
  assert.equal(f.conditions.children[1].title, "At least one of these is true");
  assert.equal(f.conditions.children[1].children[0].id, root.children[1].children[0].id);
});

t("NOT op een blad en op een groep", () => {
  const root = model(g("AND", g("NOT", LINK), g("NOT", g("OR", AGE, LINK))));
  const f = F.flowModel({ root, registry: reg, eventType: "message_create", actions: [], runState: "enforce" });
  assert.match(f.conditions.children[0].text, /^Not: /);
  assert.equal(f.conditions.children[1].title, "None of these");
});

t("zonder voorwaarden: null, en een lege rij zegt dat hij nog gekozen moet worden", () => {
  const leeg = F.flowModel({ root: B.newGroup("AND"), registry: reg, eventType: "message_create", actions: [], runState: "log_only" });
  assert.equal(leeg.conditions, null);
  const root = B.newGroup("AND"); root.children.push(B.newLeaf());
  const half = F.flowModel({ root, registry: reg, eventType: "message_create", actions: [{ id: "a", action: "", values: {} }], runState: "log_only" });
  assert.equal(half.conditions.children[0].text, "A condition you have not chosen yet");
  assert.equal(half.actions[0].text, "An action you have not chosen yet");
});

t("geen False- of No-tak in het model", () => {
  const f = F.flowModel({ root: model(g("AND", LINK)), registry: reg, eventType: "message_create", actions: [], runState: "enforce" });
  assert.ok(!/false|else|"no"/i.test(JSON.stringify(Object.keys(f))));
  assert.deepEqual(Object.keys(f).sort(), ["actions", "conditions", "mode", "trigger"]);
});

t("de nieuwe actie Deny channel access staat in het snapshot en krijgt een zin", () => {
  const f = F.flowModel({ root: model(g("AND", LINK)), registry: reg, eventType: "message_create",
    actions: acties([{ action: "deny_channel_access", channel_id: "723456789012345678", duration_seconds: 900 }]), runState: "log_only" });
  assert.match(f.actions[0].text, /^Deny channel access/);
});

t("het aantal kaarten", () => {
  const f = F.flowModel({ root: model(g("AND", LINK, g("OR", AGE, LINK))), registry: reg, eventType: "message_create",
    actions: acties([{ action: "delete_message" }]), runState: "log_only" });
  assert.equal(F.countCards(f), 1 + 5 + 1);
});

console.log(`${n} tests OK`);
