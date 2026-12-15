// Node-test voor js/security/soc_blok.js (de pure kant van Export block / Import block, B6).
// DRAAIEN: node tests/test_soc_blok.mjs
import assert from "node:assert/strict";
import * as K from "../js/security/soc_blok.js";

let n = 0;
const t = (naam, fn) => { fn(); n++; console.log("  OK  ", naam); };
const reg = {
  conditions: [
    { type: "contains_link", field: "Message text", operator: "contains a link", value_type: "none", params: [] },
    { type: "user_has_role", field: "Author", operator: "has the role", value_type: "role_id", params: [{ name: "role_id", type: "role_id", required: true }] },
  ],
  events: [{ value: "message_create", label: "When message is sent" }],
  actions: [{ action: "delete_message", label: "Delete message", fields: [] }, { action: "ban_user", label: "Ban user", fields: [] }],
};
const regel = {
  name: "Role check", event_type: "message_create", severity: 3, run_state: "log_only", destructive: ["delete_message", "ban_user"],
  conditions: { operator: "AND", conditions: [{ type: "contains_link" }, { type: "user_has_role", role_id: "{{role_1}}" }] },
  actions: [{ action: "delete_message" }],
  placeholders: [{ name: "role_1", kind: "role", label: "Role for 'User has role'" }],
};

t("transferState: een oude backend (404) of een lezer (403) verbergt de knoppen", () => {
  assert.equal(K.transferState(null, { status: 404 }).state, "hidden");
  assert.equal(K.transferState(null, { status: 403 }).state, "hidden");
  assert.equal(K.transferState({}, null).state, "hidden");
  assert.equal(K.transferState({ available: "ja" }, null).state, "hidden");
});
t("transferState: een netwerkfout zet de knoppen uit met uitleg", () => {
  const s = K.transferState(null, { message: "Network error" });
  assert.equal(s.state, "off"); assert.match(s.why, /Reload the page/);
});
t("transferState: zonder sleutel uit met een uitleg, met sleutel aan, half ingesteld zegt welke helft", () => {
  const off = K.transferState({ available: false, export: false, import: false }, null);
  assert.equal(off.state, "off"); assert.match(off.why, /not set up/);
  assert.deepEqual([K.transferState({ available: true, export: true, import: true }, null).state, K.transferState({ available: true, export: true, import: true }, null).why], ["on", ""]);
  assert.match(K.transferState({ available: true, export: true, import: false }, null).why, /Importing is not set up/);
  assert.match(K.transferState({ available: true, export: false, import: true }, null).why, /Exporting is not set up/);
});
t("selectionState: 1 tot 10", () => {
  assert.equal(K.selectionState(0).ok, false); assert.equal(K.selectionState(1).ok, true);
  assert.equal(K.selectionState(10).ok, true); assert.equal(K.selectionState(11).ok, false);
  assert.match(K.selectionState(11).why, /at most 10/);
});
t("exportFileName: datum in UTC", () => {
  assert.equal(K.exportFileName(new Date("2026-12-03T23:59:00Z")), "bucky-soc-rules-2026-12-03.json");
  assert.equal(K.exportFileName(new Date("2026-01-09T00:00:00Z")), "bucky-soc-rules-2026-01-09.json");
});
t("sizeProblem: leeg, te groot (in bytes), goed", () => {
  assert.match(K.sizeProblem(""), /Paste a block/); assert.match(K.sizeProblem("   "), /Paste a block/);
  assert.match(K.sizeProblem("é".repeat(40000)), /KiB/);                // 80000 bytes, 40000 tekens
  assert.equal(K.sizeProblem("{}"), "");
});
t("labelTree zet het label in de zin en laat de invoer ongemoeid", () => {
  const before = JSON.stringify(regel.conditions);
  const out = K.labelTree(regel.conditions, regel.placeholders);
  assert.equal(out.conditions[1].role_id, "[Role for 'User has role']");
  assert.equal(JSON.stringify(regel.conditions), before);
});
t("labelTree laat een onbekende of gewone accolade-tekst staan", () => {
  assert.equal(K.labelTree({ a: "{{role_9}}" }, regel.placeholders).a, "{{role_9}}");
  assert.equal(K.labelTree({ a: "hello {{role_1}} x" }, regel.placeholders).a, "hello {{role_1}} x");
});
t("sentenceOf: Log only, de placeholder bij naam en nooit een id", () => {
  const s = K.sentenceOf(regel, reg);
  assert.match(s, /^Log only: when message is sent, if /);
  assert.match(s, /\[Role for 'User has role'\]/); assert.match(s, /delete message/);
});
t("destructiveLabels gebruikt de naam uit de registry en valt terug op de sleutel", () => {
  assert.deepEqual(K.destructiveLabels(regel, reg), ["Delete message", "Ban user"]);
  assert.deepEqual(K.destructiveLabels({ destructive: ["x"] }, reg), ["x"]);
  assert.deepEqual(K.destructiveLabels({}, reg), []);
});
t("capacityText", () => assert.equal(K.capacityText({ used: 3, adding: 2, limit: 10, after: 5 }), "3 of 10 rules used (disabled rules count too). This block adds 2, so 5 of 10."));
t("badChoice: een id is 15 tot 22 cijfers", () => {
  assert.notEqual(K.badChoice(""), ""); assert.notEqual(K.badChoice("abc"), ""); assert.notEqual(K.badChoice("1234"), "");
  assert.notEqual(K.badChoice("1".repeat(23)), ""); assert.equal(K.badChoice("1".repeat(18)), ""); assert.equal(K.badChoice("  " + "1".repeat(15) + " "), "");
});
t("missingChoices en choicesPayload", () => {
  const preview = { rules: [{ name: "a", placeholders: [] }, regel] };
  assert.equal(K.missingChoices(preview, {}).length, 1);
  assert.equal(K.missingChoices(preview, { 1: { role_1: "x" } }).length, 1);
  assert.equal(K.missingChoices(preview, { 1: { role_1: "223456789012345678" } }).length, 0);
  assert.deepEqual(K.choicesPayload(preview, { 1: { role_1: " 223456789012345678 " } }), { 1: { role_1: "223456789012345678" } });
  assert.deepEqual(K.choicesPayload({ rules: [{ placeholders: [] }] }, {}), {});
});
t("explainError: kop per soort fout, regels per veld, nooit 'undefined'", () => {
  assert.match(K.explainError({ code: "bad_signature", message: "x" }, "import").title, /cannot be trusted/);
  assert.match(K.explainError({ code: "unknown_key", message: "x" }, "import").title, /cannot be trusted/);
  assert.match(K.explainError({ code: "token_invalid", message: "x" }, "import").title, /no longer valid/);
  assert.match(K.explainError({ code: "over_limit", message: "x" }, "import").title, /plan/);
  assert.match(K.explainError({ status: 413, message: "x" }, "import").title, /too large/);
  assert.match(K.explainError({ status: 503, code: "not_configured", message: "x" }, "import").title, /not available/);
  assert.equal(K.explainError({ code: "missing_choice", message: "x" }).retry, true);
  assert.equal(K.explainError({ code: "bad_signature", message: "x" }).retry, false);
  const e = K.explainError({ code: "rule_rejected", message: "first", errors: [{ message: "one" }, { message: "two" }, { message: "one" }] }, "import");
  assert.deepEqual(e.lines, ["one", "two"]);
  assert.equal(K.explainError({}, "import").lines[0], "Something went wrong.");
  assert.doesNotMatch(JSON.stringify(K.explainError(undefined, "export")), /undefined/);
});
t("doneText: enkelvoud en meervoud, en dat Enforce een eigen stap is", () => {
  assert.match(K.doneText({ created: [{}] }), /^1 rule imported as Log only/); assert.match(K.doneText({ created: [{}, {}] }), /^2 rules imported/);
  assert.match(K.doneText({ created: [{}] }), /Nothing is enforced/);
});
t("elseLabels (1.9.0): de namen van de If false-acties, leeg zonder tak", () => {
  const r2 = { actions: [{ action: "delete_message", label: "Delete message" }] };
  assert.deepEqual(K.elseLabels({ else_actions: [{ action: "delete_message" }, { action: "onbekend" }] }, r2), ["Delete message", "onbekend"]);
  assert.deepEqual(K.elseLabels({}, r2), []);
  assert.deepEqual(K.elseLabels({ else_actions: "geen lijst" }, r2), []);
});
console.log(`\n${n} tests, 0 fouten`);
