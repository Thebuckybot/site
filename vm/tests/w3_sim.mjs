/**
 * Stap W-3 zonder scherm: het klembord van de VM, zoeken over alles en wat er van vensters onthouden wordt.
 *
 * Draaien: node vm/tests/w3_sim.mjs. De beloften die hier tellen: je ziet nooit iets van een andere speler, het klembord van je computer
 * wordt nooit gelezen, een geplakt knipsel verdwijnt, en rommel in de browser doet niets.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createEventBus } from "../core/eventBus.js";
import { maakHandelingen } from "../shell/handelingen.js";
import { MAX_KLEMBORD, maakKlembord } from "../shell/klembord.js";
import { maakPrullenbak } from "../shell/prullenbak.js";
import { maakBestanden } from "../shell/seed.js";
import { geldigePlek, vak } from "../shell/vensters.js";
import { MAX_INHOUD, PER_GROEP, zoekAlles } from "../shell/zoekalles.js";

const goed = [];
const test = async (naam, doe) => {
    await doe();
    goed.push(naam);
};

function wereld() {
    const bus = createEventBus();
    const fs = maakBestanden("nova", bus);
    const bak = maakPrullenbak(bus);
    const doen = maakHandelingen(fs, bak);
    const H = (p) => `${fs.homePath}/${p}`;
    const zet = (p, tekst = "x") => assert.equal(fs.write(p.startsWith("/") ? p : H(p), tekst, { create: true, owner: "nova" }).ok, true, p);
    return { fs, doen, H, zet };
}

await test("het klembord houdt er tien, het nieuwste voorop, en elke tekst een keer", () => {
    const k = maakKlembord();
    assert.equal(k.tekst(""), null);
    assert.equal(k.tekst(42), null);
    assert.equal(k.tekst("x".repeat(300000)), null);
    for (let i = 0; i < MAX_KLEMBORD + 5; i += 1) k.tekst(`t${i}`, "files");
    assert.equal(k.lijst().length, MAX_KLEMBORD);
    assert.equal(k.lijst()[0].tekst, `t${MAX_KLEMBORD + 4}`);
    k.tekst("t6", "files");
    assert.equal(k.lijst()[0].tekst, "t6");
    assert.equal(k.lijst().filter((x) => x.tekst === "t6").length, 1);
    k.wis();
    assert.equal(k.lijst().length, 0);
});

await test("bestanden: knippen en kopieren komen erin, een geplakt knipsel gaat eruit, een kopie blijft", () => {
    const { fs, doen, H, zet } = wereld();
    const k = maakKlembord();
    doen.bijKlem((klem, geplakt) => (geplakt ? k.geplakt(klem) : k.bestanden(klem)));
    zet("a.txt");
    zet("b.txt");
    fs.mkdir(H("doel"), { owner: "nova" });
    doen.onthoudVoorPlakken([H("a.txt")], false);
    doen.onthoudVoorPlakken([H("b.txt")], true);
    assert.deepEqual(k.lijst().map((x) => x.klem.knip), [true, false]);
    assert.equal(doen.plak(H("doel")).ok, true);                // het knipsel van b.txt
    assert.deepEqual(k.lijst().map((x) => x.klem.knip), [false], "het geplakte knipsel is weg");
    assert.equal(doen.klembord(), null);
    doen.zetKlem(k.lijst()[0].klem);                            // de kopie van a.txt weer klaar
    assert.equal(doen.plak(H("doel")).ok, true);
    assert.equal(k.lijst().length, 1, "een kopie blijft staan");
    assert.equal(fs.exists(H("doel/a.txt")) && fs.exists(H("doel/b.txt")), true);
});

await test("zoeken vindt nooit iets van een andere speler, op naam of op tekst", () => {
    const { fs, zet } = wereld();
    const andere = fs.list("/users").map((k) => k.path).filter((p) => p !== fs.homePath);
    // Ook als er zo'n map is met bestanden erin: die wordt niet bekeken.
    const vreemd = andere[0] || "/users/rook";
    if (!andere.length) fs.mkdir(vreemd, { owner: "system", recursive: true });
    fs.write(`${vreemd}/zebravink-geheim.txt`, "de zebravink zit hier", { create: true, owner: "system" });
    zet("Documents/notitie.txt", "een regel over de zebravink\nnog een regel");
    const r = zoekAlles({ vraag: "zebravink", fs, apps: [] });
    const alles = r.flatMap((g) => g.treffers);
    assert.deepEqual(alles.map((t) => t.doel.pad), [`${fs.homePath}/Documents/notitie.txt`]);
    assert.equal(r[0].groep, "Text in your files");
    assert.match(r[0].treffers[0].sub, /zebravink/);
});

await test("zoeken: groepen in vaste volgorde, recent eerst, snelkoppelingen niet, leeg geeft niets, niet meer dan per groep", () => {
    const { fs, H, zet } = wereld();
    for (let i = 0; i < 10; i += 1) zet(`Documents/plan-${i}.txt`);
    zet("Documents/plan.link", "files");
    const apps = [{ id: "files", naam: "Files", icoon: "files", uitleg: "Your plan of files." }, { id: "terminal", naam: "Terminal", icoon: "terminal", uitleg: "" }];
    const r = zoekAlles({ vraag: "PLAN", fs, apps, recent: [H("Documents/plan-9.txt")] });
    assert.deepEqual(r.map((g) => g.groep), ["Apps", "Files"]);
    assert.equal(r[0].treffers[0].doel.id, "files", "ook in de uitleg");
    assert.equal(r[1].treffers.length, PER_GROEP);
    assert.equal(r[1].treffers[0].naam, "plan-9.txt", "recent eerst");
    assert.equal(r[1].treffers.some((t) => t.naam.endsWith(".link")), false);
    assert.deepEqual(zoekAlles({ vraag: "   ", fs, apps }), []);
});

await test("zoeken in de tekst slaat een reusachtig bestand over, maar vindt hem op naam", () => {
    const { fs, zet } = wereld();
    zet("Documents/groot-naam.txt", `${"a".repeat(MAX_INHOUD)} kwibus`);
    assert.deepEqual(zoekAlles({ vraag: "kwibus", fs, apps: [] }), []);
    assert.equal(zoekAlles({ vraag: "groot-naam", fs, apps: [] })[0].treffers[0].naam, "groot-naam.txt");
});

await test("een onthouden plek wordt alleen aangenomen als hij klopt", () => {
    const goedePlek = { x: 10, y: 20, b: 640, h: 480, vol: false, snap: "linksboven" };
    assert.deepEqual(geldigePlek(goedePlek), goedePlek);
    assert.equal(geldigePlek({ ...goedePlek, snap: "boven" }).snap, null);
    assert.equal(geldigePlek({ ...goedePlek, snap: "toString" }).snap, null);
    assert.equal(geldigePlek({ ...goedePlek, vol: "ja" }).vol, false);
    for (const rommel of [null, 5, "x", [], {}, { ...goedePlek, b: 100 }, { ...goedePlek, x: 1.5 }, { ...goedePlek, y: -1 }, { ...goedePlek, h: 1e9 }, { ...goedePlek, x: NaN }]) {
        assert.equal(geldigePlek(rommel), null, JSON.stringify(rommel));
    }
});

await test("de kwarten en helften dekken samen het hele vlak", () => {
    const v = { b: 1001, h: 701 };
    const opp = (r) => r.b * r.h;
    assert.equal(["linksboven", "rechtsboven", "linksonder", "rechtsonder"].reduce((s, k) => s + opp(vak(k, v)), 0), v.b * v.h);
    assert.equal(opp(vak("links", v)) + opp(vak("rechts", v)), v.b * v.h);
    assert.deepEqual(vak("rechtsonder", v), { x: 500, y: 350, b: 501, h: 351 });
});

await test("de VM leest nooit het klembord van je computer", () => {
    const wortel = fileURLToPath(new URL("..", import.meta.url));
    const bestanden = readdirSync(wortel, { recursive: true }).map(String).filter((p) => p.endsWith(".js") && !p.startsWith("tests"));
    assert.ok(bestanden.length > 30, "er is niet gekeken");
    for (const p of bestanden) {
        assert.equal(/clipboard\s*(\?\.|\.)\s*read|execCommand\(\s*["']paste["']/.test(readFileSync(`${wortel}/${p}`, "utf8")), false, p);
    }
});

console.log(`w3: ${goed.length} ok`);
for (const n of goed) console.log(`  ok ${n}`);
