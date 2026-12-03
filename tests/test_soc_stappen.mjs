// Node-test voor de pure kant van B5: js/security/soc_stappen.js, soc_tekst.js en soc_presets.js.
// Tegen het ECHTE registry-antwoord van de backend (tests/soc_registry_v2_snapshot.json; de browsertest
// controleert dat het snapshot nog gelijk is aan wat de backend nu antwoordt).
// DRAAIEN: node tests/test_soc_stappen.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import * as B from "../js/security/soc_boom.js";
import * as S from "../js/security/soc_stappen.js";
import * as T from "../js/security/soc_tekst.js";
import * as P from "../js/security/soc_presets.js";
import { PRESET_DATA } from "../js/security/soc_presets_data.js";
import { CARDS, ANY_OPTIONS, SENTENCES } from "../js/security/soc_stappen_data.js";

const reg = JSON.parse(fs.readFileSync(new URL("./soc_registry_v2_snapshot.json", import.meta.url)));
const presets = PRESET_DATA.presets;
const g = (op, ...c) => ({ operator: op, conditions: c });
const LINK = { type: "contains_link" };
const AGE = { type: "account_age_less_than", days: 7 };
const ROLE = { type: "user_has_role", role_id: "123456789012345678" };
const REGEX = { type: "content_matches_regex", pattern: "free\\s+nitro|airdrop", ignore_case: true };
const LIM = reg.limits;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  OK  ", name); };

// --- fixtures ------------------------------------------------------------------------------------
const PAST = {
  "leeg": g("AND"),
  "een blad": g("AND", LINK),
  "alleen bladen": g("AND", LINK, AGE, REGEX),
  "NOT op een blad": g("AND", LINK, g("NOT", ROLE)),
  "een ANY van bladen": g("AND", REGEX, g("OR", AGE, LINK, g("NOT", ROLE))),
  "de ANY-groep staat voorop (volgorde blijft)": g("AND", g("OR", AGE, LINK), REGEX),
  "alle waarden van een blad": g("AND", { type: "rate_limit", scope: "guild", limit: 8, seconds: 10 }),
  "lijstwaarde": g("AND", { type: "content_contains", keywords: ["free nitro", "airdrop"] }),
};
const PAST_NIET = {
  "diepte (een groep in een groep)": [g("AND", g("OR", LINK, g("AND", AGE, LINK))), /nested groups/],
  "twee ANY-groepen": [g("AND", g("OR", LINK, AGE), g("OR", LINK, ROLE)), /more than one ANY/],
  "NOT om een groep": [g("AND", g("NOT", g("OR", LINK, AGE))), /inverts a whole group/],
  "een OR als wortel": [g("OR", LINK, AGE), /top of this rule is an ANY/],
  "een AND-groep in de wortel": [g("AND", g("AND", LINK, AGE)), /nested groups/],
  "onbekend type": [g("AND", LINK, { type: "image_text_matches", pattern: "x" }), /image_text_matches.*does not know/],
  "onbekend veld op een bekend type": [g("AND", { type: "contains_link", note: "x" }), /does not know \(note\)/],
  "een blad zonder type": [g("AND", { type: "" }), /no condition chosen/],
};

// --- PRINCIPE: boom -> Steps -> boom ----------------------------------------------------------------------
for (const [naam, tree] of Object.entries(PAST)) {
  t(`boom -> Steps -> boom is gelijk: ${naam}`, () => {
    assert.deepEqual(S.pastInStappen(tree, reg), { ok: true });
    const { root, notes } = B.fromTree(tree, reg);
    assert.deepEqual(notes, []);
    const back = S.rootFromSteps(S.stepsOf(root));
    assert.deepEqual(B.toTree(back, reg).tree, tree);
    assert.deepEqual(B.toTree(back, reg).tree, B.toTree(root, reg).tree);
    assert.equal(B.stats(B.toTree(back, reg).tree).leaves, B.stats(tree).leaves);     // nooit verlies van een blad
  });
}
t("Steps -> Rows -> Steps -> boom blijft gelijk (twee keer heen en weer)", () => {
  for (const tree of Object.values(PAST)) {
    let root = B.fromTree(tree, reg).root;
    for (let i = 0; i < 2; i++) {
      root = S.rootFromSteps(S.stepsOf(root));
      root = B.fromTree(B.toTree(root, reg).tree, reg).root;
    }
    assert.deepEqual(B.toTree(root, reg).tree, tree);
  }
});
t("een lijst-regel en een kaal blad passen ook (ze worden een AND-groep)", () => {
  assert.equal(S.pastInStappen([LINK, AGE], reg).ok, true);
  assert.equal(S.pastInStappen(LINK, reg).ok, true);
});

// --- pastInStappen ----------------------------------------------------------------------------------------
for (const [naam, [tree, reden]] of Object.entries(PAST_NIET)) {
  t(`past niet: ${naam}`, () => {
    const r = S.pastInStappen(tree, reg);
    assert.equal(r.ok, false);
    assert.match(r.reden === undefined ? r.reason : r.reden, reden);
    assert.ok(/Use (Rows|Expression)|Finish it/.test(r.reason), "elke reden zegt wat je dan kunt doen");
  });
}
t("de reden voor diepte is de zin uit de opdracht", () => {
  assert.equal(S.pastInStappen(PAST_NIET["diepte (een groep in een groep)"][0], reg).reason, "This rule has nested groups, which Steps can't show. Use Rows or Expression.");
});
t("pastInStappen is zuiver: de boom wordt niet veranderd", () => {
  const tree = g("AND", LINK, g("OR", AGE, LINK));
  const copy = JSON.stringify(tree);
  S.pastInStappen(tree, reg);
  assert.equal(JSON.stringify(tree), copy);
});

// --- zinnen ---------------------------------------------------------------------------------------------------
t("elke voorwaarde van registry v2 heeft een zin en elke parameter een plek (of staat in 'loose')", () => {
  for (const c of reg.conditions) {
    for (const neg of [false, true]) {
      const { parts, loose } = S.sentenceFor(c.type, neg, reg);
      const slots = parts.filter((p) => p.param).map((p) => p.param);
      for (const p of c.params) assert.ok(slots.includes(p.name) || loose.some((l) => l.name === p.name), `${c.type}.${p.name} onbereikbaar`);
      assert.ok(parts.length > 0);
    }
  }
});
t("een type zonder zinssjabloon valt terug op '<veld> <operator> <waarde>' uit het registry", () => {
  const fake = { ...reg, conditions: [...reg.conditions, { type: "image_text_matches", field: "Image text", operator: "matches pattern", value_type: "pattern", params: [{ name: "pattern", type: "pattern" }, { name: "normalize", type: "bool" }] }] };
  const s = S.sentenceFor("image_text_matches", false, fake);
  assert.equal(s.generic, true);
  assert.equal(s.parts[0].text, "Image text matches pattern ");
  assert.deepEqual(s.parts.filter((p) => p.param).map((p) => p.param), ["pattern"]);
  assert.deepEqual(s.loose.map((p) => p.name), ["normalize"]);
  assert.equal(S.sentenceFor("image_text_matches", false, fake).hasChoice, false);
  const neg = S.sentenceFor("image_text_matches", true, fake);
  assert.equal(neg.parts[neg.parts.length - 1].text, " (NOT)");     // no written sentence: "<sentence> (NOT)" and the NOT button stays
});
t("de eenheid tussen haakjes van de operator komt achter de waarde (generieke zin)", () => {
  const cond = reg.conditions.find((c) => c.type === "account_age_less_than");
  const fake = { ...reg, conditions: [{ ...cond, type: "zz_age" }] };
  const s = S.sentenceFor("zz_age", false, fake);
  assert.deepEqual(s.parts.map((p) => p.text || `{${p.param}}`), ["Author's account is younger than ", "{days}", " days"]);
});
t("zinnen: de voorbeelden uit de opdracht", () => {
  const leaf = (type, params, not = false) => ({ type, params, not });
  assert.equal(S.sentenceText(leaf("account_age_less_than", { days: "7" }), reg), "The account is younger than 7 days");
  assert.equal(S.sentenceText(leaf("user_has_role", { role_id: "5" }, true), reg), "The user does not have the role 5");
  assert.equal(S.sentenceText(leaf("contains_link", {}), reg), "The message contains a link");
});
t("elke geschreven zin heeft een positieve en een negatieve vorm in de zin zelf (de keuze), en de negatieve zet geen NOT-knop nodig", () => {
  for (const type of Object.keys(SENTENCES)) {
    const pos = S.sentenceFor(type, false, reg); const neg = S.sentenceFor(type, true, reg);
    assert.equal(pos.hasChoice, true, type); assert.equal(neg.hasChoice, true, type);
    const cp = pos.parts.find((p) => p.choice); const cn = neg.parts.find((p) => p.choice);
    assert.notEqual(cp.value, cn.value, `${type}: twee gelijke vormen`);
    assert.equal(cp.value, SENTENCES[type].yes); assert.equal(cn.value, SENTENCES[type].no);
    assert.equal(pos.parts.filter((p) => p.choice).length, 1, `${type}: precies één keuze`);
  }
});
t("zinnen met de keuze: de voorbeelden uit de opdracht", () => {
  const leaf = (type, params, not = false) => ({ type, params, not });
  assert.equal(S.sentenceText(leaf("user_has_role", { role_id: "5" }), reg), "The user has the role 5");
  assert.equal(S.sentenceText(leaf("contains_link", {}, true), reg), "The message does not contain a link");
  assert.equal(S.sentenceText(leaf("account_age_less_than", { days: "7" }, true), reg), "The account is not younger than 7 days");
});
t("een onbekend type wordt nooit onzichtbaar: er is altijd een zin", () => {
  assert.match(S.sentenceText({ type: "iets_nieuws", params: {} }, reg), /iets_nieuws/);
});
t("de kaarten: afbeeldingskaarten zijn grijs zolang het registry de voorwaarde niet kent (geen eigen vlag)", () => {
  const allowed = reg.event_condition_map.message_create;
  const states = Object.fromEntries(CARDS.map((c) => [c.id, S.cardState(c, reg, allowed)]));
  assert.equal(states["scam-image"].available, false); assert.equal(states["scam-image"].reason, "coming later");
  assert.equal(states.link.available, true);
  const met = { ...reg, conditions: [...reg.conditions, { type: "image_text_matches", params: [] }] };
  assert.equal(S.cardState(CARDS[0], met, [...allowed, "image_text_matches"]).available, true);
  assert.equal(S.cardState(CARDS[0], met, allowed).reason, "not for this event");
});
t("de data verwijst alleen naar bestaande parameters", () => {
  for (const [type, s] of Object.entries(SENTENCES)) {
    const c = reg.conditions.find((x) => x.type === type);
    assert.ok(c, `${type} bestaat niet in het registry`);
    assert.ok(s.yes && s.no && s.text.includes("{choice}"), `${type}: mist een positieve of negatieve vorm`);
    for (const m of s.text.matchAll(/\{([a-z_]+)\}/g)) if (m[1] !== "choice") assert.ok(c.params.some((p) => p.name === m[1]), `${type}: {${m[1]}}`);
  }
  for (const o of ANY_OPTIONS) assert.ok(reg.conditions.some((c) => c.type === o.type));
});

// --- tokens van de kleurlaag -----------------------------------------------------------------------------------
t("tokenize dekt de hele tekst, zonder gat", () => {
  const text = 'contains_link AND\n  (account_age_less_than(days=7) OR NOT user_has_role(role_id="1\\"2"))  ~ [1, 2.5]';
  assert.equal(T.tokenize(text).map((x) => text.slice(x.start, x.end)).join(""), text);
  assert.equal(T.pieces(text).map((p) => p.text).join(""), text);
});
t("tokenize: sleutelwoorden, namen, velden, tekenreeksen, getallen, operatoren en haakjes", () => {
  const kinds = (text) => T.tokenize(text).filter((x) => x.kind !== "ws").map((x) => `${x.kind}:${text.slice(x.start, x.end)}`);
  assert.deepEqual(kinds('a_b(days=7) and not c'), ["fn:a_b", "br:(", "key:days", "op:=", "num:7", "br:)", "kw:and", "kw:not", "fn:c"]);
  assert.deepEqual(kinds('p(x="a b", y=[1,true])'), ["fn:p", "br:(", "key:x", "op:=", 'str:"a b"', "op:,", "key:y", "op:=", "br:[", "num:1", "op:,", "num:true", "br:]", "br:)"]);
});
t("een tekenreeks met haakjes en een open aanhalingsteken laten de rest heel", () => {
  assert.equal(T.pieces('p(pattern="(")').find((x) => x.kind === "str").text, '"("');
  const open = T.pieces('p(x="abc\nq');
  assert.equal(open.map((x) => x.text).join(""), 'p(x="abc\nq');
});
t("een foutmarkering knipt tokens en laat de tekst gelijk", () => {
  const text = "contains_link AND nope(x=1)";
  const out = T.pieces(text, { start: 18, end: 22 });
  assert.equal(out.map((x) => x.text).join(""), text);
  assert.equal(out.filter((x) => x.bad).map((x) => x.text).join(""), "nope");
});
t("lineColumn telt regel en kolom vanaf 1", () => {
  assert.deepEqual(T.lineColumn("ab\ncd", 4), { line: 2, column: 2 });
  assert.deepEqual(T.lineColumn("ab", 0), { line: 1, column: 1 });
});
t("placeOfError: het type-fout wijst de naam aan, een veldfout de hele conditie", () => {
  const text = "contains_link\nAND (account_age_less_than(days=\"x\") OR nope)";
  const tree = g("AND", LINK, g("OR", { type: "account_age_less_than", days: "x" }, { type: "nope" }));
  const a = T.placeOfError(text, tree, "conditions.conditions[1].conditions[0].days");
  assert.equal(text.slice(a.start, a.end), 'account_age_less_than(days="x")');
  const b = T.placeOfError(text, tree, "conditions.conditions[1].conditions[1].type");
  assert.equal(text.slice(b.start, b.end), "nope");
  assert.equal(T.placeOfError(text, tree, "conditions"), null);
});
t("placeOfError telt door een NOT-groep heen", () => {
  const text = "NOT user_is_bot AND zz";
  const tree = g("AND", g("NOT", { type: "user_is_bot" }), { type: "zz" });
  const p = T.placeOfError(text, tree, "conditions.conditions[1].type");
  assert.equal(text.slice(p.start, p.end), "zz");
});

// --- presets -------------------------------------------------------------------------------------------------------
t("de acht presets staan in een databestand, allemaal log_only, zonder code", () => {
  assert.equal(presets.length, 8);
  assert.ok(presets.every((p) => p.run_state === "log_only" && p.event_type && p.conditions && p.actions.length));
  assert.deepEqual(presets.map((p) => p.id), ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]);
});
t("de presets met een afbeeldingsvoorwaarde worden niet aangeboden zolang het registry die niet kent", () => {
  const av = Object.fromEntries(presets.map((p) => [p.id, P.presetAvailable(p, reg)]));
  assert.deepEqual(["P1", "P2", "P3"].map((k) => av[k].ok), [false, false, false]);
  assert.deepEqual(["P4", "P5", "P6", "P7", "P8"].map((k) => av[k].ok), [true, true, true, true, true]);
  assert.ok(av.P1.missing.includes("image_text_matches"));
});
t("elke aangeboden preset past binnen de grenzen en kent elke parameter van het registry", () => {
  for (const p of presets.filter((x) => P.presetAvailable(x, reg).ok)) {
    const tree = B.toTree(P.presetModel(p, reg), reg).tree;
    assert.equal(B.firstBreach(tree, LIM), null, p.id);
    assert.deepEqual(tree, p.conditions, `${p.id}: de boom verandert niet door het model`);
    for (const leaf of [...(function* w(n) { if (n.operator) for (const k of n.conditions) yield* w(k); else yield n; })(tree)]) {
      const c = B.conditionOf(reg, leaf.type);
      const known = new Set(["type", ...c.params.map((x) => x.name), "event_key"]);
      assert.deepEqual(Object.keys(leaf).filter((k) => !known.has(k)), [], `${p.id}.${leaf.type}`);
    }
  }
});
t("een preset toevoegen voegt zijn voorwaarden toe aan de regel en laat het origineel ongemoeid", () => {
  const rule = B.fromTree(g("AND", REGEX), reg).root;
  const before = JSON.stringify(B.toTree(rule, reg).tree);
  const p4 = presets.find((p) => p.id === "P4");
  const r = P.addPresetTo(rule, p4, reg, LIM);
  assert.equal(JSON.stringify(B.toTree(rule, reg).tree), before);
  assert.deepEqual(B.toTree(r.root, reg).tree, g("AND", REGEX, ...p4.conditions.conditions));
});
t("een preset toevoegen die over de grenzen gaat geeft de grens terug en verandert niets", () => {
  const many = g("AND", ...Array.from({ length: 11 }, () => LINK));
  const rule = B.fromTree(many, reg).root;
  const r = P.addPresetTo(rule, presets.find((p) => p.id === "P4"), reg, LIM);
  assert.equal(r.root, null); assert.equal(r.breach, "leaves");
});
t("een preset waarvan de wortel geen ALL is komt als groep binnen", () => {
  const rule = B.fromTree(g("AND", LINK), reg).root;
  const r = P.addPresetTo(rule, { conditions: g("OR", AGE, ROLE) }, reg, LIM);
  assert.deepEqual(B.toTree(r.root, reg).tree, g("AND", LINK, g("OR", AGE, ROLE)));
});
t("ruleHasContent: leeg is leeg, een blad of een actie is inhoud", () => {
  const empty = B.newGroup("AND");
  assert.equal(P.ruleHasContent({ root: empty, actions: [] }), false);
  assert.equal(P.ruleHasContent({ root: B.fromTree(g("AND", LINK), reg).root, actions: [] }), true);
  assert.equal(P.ruleHasContent({ root: empty, actions: [{ action: "delete_message" }] }), true);
});

console.log(`\n${n} tests OK`);
