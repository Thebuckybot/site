// Node-test voor layoutExpression (js/security/soc_tekst.js): de Expression-weergave staat standaard over meerdere regels.
// DRAAIEN: node tests/test_soc_tekst_opmaak.mjs
import assert from "node:assert/strict";
import { layoutExpression as L, tokenize } from "../js/security/soc_tekst.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  OK  ", name); };
// de betekenis van een tekst: alle stukjes behalve witruimte (= dezelfde boom; de parser negeert witruimte buiten strings)
const stukjes = (s) => tokenize(s).filter((x) => x.kind !== "ws").map((x) => s.slice(x.start, x.end));

const ANTI_SCAM = 'contains_link AND (account_age_less_than(days=7) OR mentions_at_least(count=5)) AND (message_contains_any(words=["free","nitro","airdrop","claim","gift","steam","discord","gift card","crypto"]) OR matches_pattern(pattern="free\\s+nitro|airdrop|claim\\s+your\\s+gift", ignore_case=true)) AND NOT author_is_bot';
const SPAM = 'content_matches_regex(pattern="(?i)(buy|cheap|discount)\\s+(followers|likes|views)", ignore_case=true) OR (rate_limit(limit=5, seconds=10, scope="user") AND NOT user_has_role(role_id="123456789012345678")) OR content_contains(keywords=["http://bit.ly","t.me/joinchat","discord.gg/invite","free robux","free nitro"])';
const RAID = 'account_age_less_than(days=3) AND (mentions_at_least(count=4) OR content_contains(keywords=["@everyone","@here"])) AND NOT user_has_role(role_id="987654321098765432")';
let diep = "a1";
for (let k = 2; k <= 12; k++) diep += (k % 3 === 0 ? " OR " : " AND ") + (k % 4 === 0 ? `NOT (b${k} AND (c${k} OR NOT d${k}))` : `leaf_${k}(count=${k})`);
diep = `((((${diep}) OR e1) AND f1) OR g1)`;
const GEVALLEN = { "Anti-scam": ANTI_SCAM, "Spam": SPAM, "Raid": RAID, "diepte 4, 12 bladeren": diep, "klein": "contains_link AND NOT author_is_bot", "enkel": "contains_link" };

for (const [naam, x] of Object.entries(GEVALLEN)) {
  const f = L(x);
  t(`${naam}: dezelfde stukjes na opmaken (dus dezelfde boom)`, () => assert.deepEqual(stukjes(f), stukjes(x)));
  t(`${naam}: twee keer opmaken = één keer`, () => assert.equal(L(f), f));
  t(`${naam}: op één regel gezet en weer opgemaakt geeft hetzelfde`, () => assert.equal(L(f.replace(/\s*\n\s*/g, " ")), f));
  t(`${naam}: geen regel langer dan 80 tekens, behalve als één waarde dat afdwingt`, () => {
    for (const r of f.split("\n")) if (r.length > 80) assert.ok(/^\s*(AND |OR )?(NOT )?\w+=?"[^"]*",?$|^\s*"[^"]*",?$|^\s*\w+="[^"]*",?$/.test(r), "te lang: " + r);
  });
}
t("de groep die past blijft op één regel; elk kind op een eigen regel met de operator vooraan", () => {
  const f = L(ANTI_SCAM).split("\n");
  assert.equal(f[0], "contains_link");
  assert.equal(f[1], "AND (account_age_less_than(days=7) OR mentions_at_least(count=5))");
  assert.equal(f[2], "AND (");
  assert.equal(f.at(-1), "AND NOT author_is_bot");
  assert.ok(f.some((r) => r === "  OR matches_pattern(" || r.startsWith("  OR matches_pattern(")));
});
t("een kleine regel blijft op één regel", () => assert.equal(L("contains_link   AND\n  NOT author_is_bot"), "contains_link AND NOT author_is_bot"));
t("lange lijsten staan over meerdere regels, een paar woorden per regel, ingesprongen", () => {
  const f = L(ANTI_SCAM).split("\n");
  const i = f.findIndex((r) => r.trim() === "words=[");
  assert.ok(i > 0); const inh = f[i + 1];
  assert.ok(/^ {6}"/.test(inh)); assert.ok(inh.split(",").length <= 5);
});
t("regeleinden en extra spaties tussen stukjes worden genegeerd", () => {
  assert.deepEqual(stukjes("a  AND\n\n  (b\n OR   c(x = 1 ,\n y=[ \"q\" ,\"r\" ]))"), ["a", "AND", "(", "b", "OR", "c", "(", "x", "=", "1", ",", "y", "=", "[", '"q"', ",", '"r"', "]", ")", ")"]);
  assert.equal(L("a  AND\n\n  (b\n OR   c(x = 1 ,\n y=[ \"q\" ,\"r\" ]))"), 'a AND (b OR c(x=1, y=["q", "r"]))');
});
t("witruimte binnen een string blijft zoals ze is", () => assert.equal(L('c(p="a   b  c", q=1)'), 'c(p="a   b  c", q=1)'));
t("tekst die we niet kunnen lezen blijft ongewijzigd (ook een regeleinde in een string)", () => {
  for (const x of ["a AND $$", 'c(p="een\nregel")', "", "   "]) assert.equal(L(x), x);
});
console.log(`${n} tests geslaagd`);
