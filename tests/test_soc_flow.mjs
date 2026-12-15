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

// --- het canvas -------------------------------------------------------------------------------
t("events in de groepen van de kiezer, in vaste volgorde, met zoeken", () => {
  const gr = F.groupedEvents(reg);
  assert.deepEqual(gr.map((x) => x.label).slice(0, 6), ["Messages", "Members", "Roles", "Channels", "Webhooks", "Reactions"]);
  assert.ok(gr[0].events.some((e) => e.value === "message_create"));
  const zoek = F.groupedEvents(reg, "react");
  assert.deepEqual(zoek.map((x) => x.label), ["Reactions"]);
  assert.equal(F.groupedEvents(reg, "zzz").length, 0);
});

t("de korte regel van een actiekaart", () => {
  const kaart = (a, values = {}) => F.actionCard({ action: a, values }, reg);
  assert.deepEqual(kaart("deny_channel_access"), { title: "Deny channel access", sub: "1 hour" });
  assert.equal(kaart("deny_channel_access", { duration_seconds: "5400" }).sub, "1 hour 30 minutes");
  assert.equal(kaart("delete_message").title, "Delete message");
  assert.equal(kaart("timeout_user", { duration_seconds: "600" }).sub, "10 minutes");
  assert.equal(F.actionCard({ action: "", values: {} }, reg).title, "Choose an action");
});

t("de voorwaardekaart telt de rijen", () => {
  const f = F.flowModel({ root: model(g("AND", LINK, g("OR", AGE, LINK))), registry: reg, eventType: "message_create", actions: [], runState: "log_only" });
  assert.deepEqual(F.conditionCard(f), { title: "Condition", sub: "3 rows · All of these are true" });
});

t("de actiekiezer: alleen wat mag, met reden bij dubbel of vol", () => {
  const lijst = F.pickableActions({ registry: reg, allowed: reg.event_action_map.message_create, used: ["delete_message"], max: 5 });
  assert.ok(lijst.every((a) => reg.event_action_map.message_create.includes(a.action)));
  assert.equal(lijst.find((a) => a.action === "delete_message").why, "Already in this rule.");
  assert.equal(lijst.find((a) => a.action === "deny_channel_access").why, "");
  assert.ok(lijst.every((a) => a.info.length > 0), "elke actie heeft een uitleg");
  const vol = F.pickableActions({ registry: reg, allowed: reg.event_action_map.message_create, used: ["a", "b", "c", "d", "e"], max: 5 });
  assert.ok(vol.every((a) => a.why));
  assert.deepEqual(F.pickableActions({ registry: reg, allowed: reg.event_action_map.message_create, used: [], max: 5, query: "channel access" }).map((a) => a.action), ["deny_channel_access"]);
});

t("iconen per soort", () => {
  assert.equal(F.iconOf("trigger", "reaction_add"), "reaction");
  assert.equal(F.iconOf("action", "deny_channel_access"), "eyeoff");
  assert.equal(F.iconOf("action", "onbekend"), "bolt");
});

// 1.9.0: het plafond geldt voor If true en If false samen.
t("pickableActions: met count telt het plafond beide takken", () => {
  const allowed = reg.event_action_map.message_create;
  const vol = F.pickableActions({ registry: reg, allowed, used: ["notify_owner"], max: 5, count: 5 });
  assert.ok(vol.every((a) => a.why), "bij 5 acties over twee takken is alles uit");
  assert.match(vol.find((a) => a.action === "delete_message").why, /If true and Everything else together/);
  assert.equal(vol.find((a) => a.action === "notify_owner").why, "Already in this branch.");
  const ruimte = F.pickableActions({ registry: reg, allowed, used: [], max: 5, count: 4 });
  assert.ok(ruimte.some((a) => !a.why));
  // zonder count: precies het gedrag van 1.8.1
  const oud = F.pickableActions({ registry: reg, allowed, used: ["notify_owner"], max: 5 });
  assert.equal(oud.find((a) => a.action === "notify_owner").why, "Already in this rule.");
});

// 1.9.0: else-regels blijven buiten de rule pack (de presets zijn de rule pack van de site).
const { PRESET_DATA } = await import("../js/security/soc_presets_data.js");
t("de rule pack heeft geen else_actions", () => {
  assert.ok(PRESET_DATA.presets.length > 0);
  for (const p of PRESET_DATA.presets) assert.ok(!("else_actions" in p) && !("else_actions_json" in p), p.id);
});

console.log(`${n} tests OK`);
