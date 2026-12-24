/**
 * De rekenkant van Files, zonder scherm: soorten, volgorde, filters, zoeken en ingesprongen JSON.
 *
 * Draaien: node vm/tests/files_sim.mjs. Zoeken wordt vergeleken met een gewone rechttoe-rechtaan versie, op willekeurige mappen.
 */
import assert from "node:assert/strict";
import { isRunnable, runtimeForName } from "../core/execution.js";
import { createVirtualFilesystem } from "../core/filesystem.js";
import { FILTERS, VOLGORDES, gewijzigd, ordenen, past, soort, volgende } from "../shell/files/soorten.js";
import { MAX_TREFFERS, vind, zoekIn } from "../shell/files/zoeken.js";
import { maakHandelingen } from "../shell/handelingen.js";
import { springIn } from "../shell/leesbaar.js";
import { maakPrullenbak } from "../shell/prullenbak.js";
import { boom } from "./opslag_hulp.mjs";

const NU = new Date(2026, 11, 23, 12).getTime();
const UUR = 60 * 60 * 1000;
const goed = [];
const test = async (naam, doe) => {
    await doe();
    goed.push(naam);
};
const nieuw = () => createVirtualFilesystem("nova", { on() {}, emit() {} });
const bestand = (naam, extra = {}) => ({ name: naam, type: "file", path: `/${naam}`, node: { type: "file", modifiedAt: NU, size: 1, content: "", ...extra } });
const map = (naam, kinderen = {}, modifiedAt = NU) => ({ name: naam, type: "dir", path: `/${naam}`, node: { type: "dir", modifiedAt, children: kinderen } });
const namen = (lijst) => lijst.map((k) => k.name);
/** Namen die op elk gewoon object van JavaScript al iets zijn. Voor een speler zijn het namen als alle andere. */
const VAN_JS = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "__defineGetter__"];

await test("een soort komt uit de lijst, en nooit uit een eigenschap van JavaScript zelf", () => {
    const paren = { "a.md": "Markdown", "A.MD": "Markdown", "run.py": "Script", "x.json": "JSON", "x.csv": "CSV", "x.log": "Log", "mail.link": "Shortcut", "x.txt": "Text",
        "x.constructor": "File", "x.__proto__": "File", txt: "File", "x.": "File", "a.b.toString": "File" };
    for (const [naam, wat] of Object.entries(paren)) assert.equal(soort(bestand(naam)), wat, naam);
    assert.equal(soort(map("x.txt")), "Folder");
});

await test("een bestand dat heet zoals iets van JavaScript is een gewoon bestand (review V-1, K1)", () => {
    const fs = nieuw();
    for (const naam of VAN_JS.flatMap((n) => [n, `a.${n}`])) {
        const r = fs.write(`/projects/${naam}`, "x", { create: true });
        assert.equal(r.node.mime, "text/plain", naam);
        assert.equal(runtimeForName(naam), null, naam);
        assert.equal(isRunnable(naam), false, naam);
        assert.equal(fs.read(`/projects/${naam}`).content, "x", naam);
    }
    assert.equal(fs.list("/projects").filter((k) => k.node.content === "x").length, 2 * VAN_JS.length);
    assert.equal(fs.write("/projects/a.json", "{}", { create: true }).node.mime, "application/json");
    assert.equal(runtimeForName("a.py"), "python");
});

await test("mappen staan altijd vooraan en namen tellen zoals een mens", () => {
    const lijst = [bestand("file10.txt"), map("zeta"), bestand("File2.txt"), bestand("alpha.md"), map("Beta")];
    assert.deepEqual(namen(ordenen(lijst, "name-asc")), ["Beta", "zeta", "alpha.md", "File2.txt", "file10.txt"]);
    assert.deepEqual(namen(ordenen(lijst, "name-desc")), ["zeta", "Beta", "file10.txt", "File2.txt", "alpha.md"]);
    assert.deepEqual(namen(lijst), ["file10.txt", "zeta", "File2.txt", "alpha.md", "Beta"], "de lijst zelf blijft zoals hij was");
});

await test("sorteren op datum, grootte en soort, met de naam bij gelijkspel", () => {
    const lijst = [bestand("b.txt", { size: 5, modifiedAt: NU - UUR }), bestand("a.txt", { size: 5, modifiedAt: NU - UUR }), bestand("c.md", { size: 9, modifiedAt: NU })];
    assert.deepEqual(namen(ordenen(lijst, "modified-desc")), ["c.md", "a.txt", "b.txt"]);
    assert.deepEqual(namen(ordenen(lijst, "modified-asc")), ["a.txt", "b.txt", "c.md"]);
    assert.deepEqual(namen(ordenen(lijst, "size-desc")), ["c.md", "a.txt", "b.txt"]);
    assert.deepEqual(namen(ordenen(lijst, "type-asc")), ["c.md", "a.txt", "b.txt"]);
    assert.deepEqual(namen(ordenen(lijst, "type-desc")), ["a.txt", "b.txt", "c.md"]);
});

await test("nog eens dezelfde kolom draait om, een andere begint bij zijn gewone richting", () => {
    assert.equal(volgende("name-asc", "name"), "name-desc");
    assert.equal(volgende("name-desc", "name"), "name-asc");
    assert.equal(volgende("name-desc", "modified"), "modified-desc");
    assert.equal(volgende("modified-desc", "size"), "size-desc");
    assert.equal(volgende("size-desc", "type"), "type-asc");
    assert.equal(new Set(VOLGORDES).size, 8);
    for (const v of VOLGORDES) assert.ok(VOLGORDES.includes(volgende(v, "name")) && VOLGORDES.includes(volgende(v, "size")));
});

await test("een map is veranderd als er iets in veranderde", () => {
    const oud = { type: "file", modifiedAt: NU - 40 * UUR };
    const vers = { type: "file", modifiedAt: NU };
    assert.equal(gewijzigd(map("a", { oud }, NU + UUR).node), oud.modifiedAt);
    assert.equal(gewijzigd(map("a", { oud, diep: map("b", { vers }, 0).node }, 0).node), NU);
    assert.equal(gewijzigd(map("leeg", {}, NU - UUR).node), NU - UUR);
});

/** Een map met vijftig bestanden en een lege map erin, allemaal van een tijd geleden. */
function oudeMap(fs) {
    fs.mkdir("/projects/werk/leeg", { recursive: true });
    for (let i = 0; i < 50; i += 1) fs.write(`/projects/werk/f${i}.txt`, `tekst ${i}`, { create: true });
    const oud = (knoop) => {
        knoop.modifiedAt = NU - 40 * UUR;
        if (knoop.type === "dir") Object.values(knoop.children).forEach(oud);
    };
    oud(fs.get("/projects/werk"));
    return fs.get("/projects/werk");
}
const datums = (fs, pad) => fs.list(pad).flatMap((k) => [`${k.name} ${k.node.modifiedAt}`, ...datums(fs, k.path)]);

await test("Undo in een volle VM zet een map helemaal terug, of niets (review V-1, K2)", () => {
    const fs = nieuw();
    const bak = maakPrullenbak({ emit() {} });
    oudeMap(fs);
    const voor = boom(fs, bak);
    const { ongedaan } = maakHandelingen(fs, bak).weg(["/projects/werk"]);
    fs.mkdir("/vol");
    let n = 0;
    while (fs.write(`/vol/${n}`, "x", { create: true }).ok) n += 1;
    for (let i = 0; i < 10; i += 1) fs.remove(`/vol/${i}`);
    const mis = ongedaan();
    assert.equal(fs.exists("/projects/werk"), false, "er staat een half teruggezette map");
    assert.deepEqual([mis.ok, bak.lijst().length], [false, 1], "het ligt nog in de prullenbak");
    assert.match(mis.error, /full/, "de echte reden");
    for (let i = 10; i < 60; i += 1) fs.remove(`/vol/${i}`);
    assert.equal(ongedaan().ok, true, "met genoeg plek lukt het alsnog helemaal");
    fs.remove("/vol", { recursive: true });
    assert.deepEqual(boom(fs, bak), voor);
});

await test("hernoemen, verplaatsen en Undo houden de datum, ook van alles in een map (review V-1, K3)", () => {
    const fs = nieuw();
    const doen = maakHandelingen(fs, maakPrullenbak({ emit() {} }));
    const oud = gewijzigd(oudeMap(fs));
    const erin = datums(fs, "/projects/werk");
    fs.setFlag("/projects/werk/f1.txt", "executable", true);
    fs.get("/projects/werk/f1.txt").modifiedAt = oud;
    assert.equal(doen.hernoem("/projects/werk", "/downloads/anders").ok, true);
    assert.equal(gewijzigd(fs.get("/downloads/anders")), oud);
    assert.deepEqual(datums(fs, "/downloads/anders"), erin);
    assert.equal(fs.get("/downloads/anders/f1.txt").flags.executable, true);
    assert.equal(doen.hernoem("/downloads/anders/f1.txt", "/projects/f1.md").ok, true);
    assert.deepEqual([fs.get("/projects/f1.md").modifiedAt, fs.get("/projects/f1.md").mime, fs.get("/projects/f1.md").name], [oud, "text/markdown", "f1.md"]);
    assert.equal(doen.weg(["/downloads/anders"]).ongedaan().ok, true);
    assert.deepEqual(datums(fs, "/downloads/anders"), erin.filter((r) => !r.startsWith("f1.txt ")));
    assert.equal(past({ name: "anders", type: "dir", node: fs.get("/downloads/anders") }, "today", NU), false, "niet vandaag veranderd");
});

await test("elk filter houdt precies over wat het zegt", () => {
    const lijst = [map("map", {}, NU - 400 * UUR), bestand("a.txt", { modifiedAt: NU - 400 * UUR }), bestand("b.py", { modifiedAt: NU - 30 * UUR }), bestand("c.md"), bestand("d.link", { modifiedAt: NU - 400 * UUR })];
    const over = (f) => namen(lijst.filter((k) => past(k, f, NU)));
    assert.deepEqual(over("all"), namen(lijst));
    assert.deepEqual(over("folder"), ["map"]);
    assert.deepEqual(over("text"), ["a.txt", "c.md"]);
    assert.deepEqual(over("script"), ["b.py"]);
    assert.deepEqual(over("today"), ["c.md"]);
    assert.deepEqual(over("week"), ["b.py", "c.md"]);
    assert.equal(FILTERS.length, 6);
});

const zoek = (fs, plek, vraag, keur = () => true) => new Promise((klaar) => { zoekIn(fs, plek, vraag, keur, (r) => { if (r.klaar) klaar(r); }); });

/** Hetzelfde, zonder stukjes en zonder haast. */
function naief(fs, plek, vraag, keur = () => true) {
    const q = vraag.toLowerCase();
    const alle = [plek].flatMap(function dieper(m) { return fs.list(m).flatMap((k) => [k, ...(k.type === "dir" ? dieper(k.path) : [])]); }).filter(keur);
    const naam = alle.filter((k) => k.name.toLowerCase().includes(q));
    const tekst = alle.filter((k) => !naam.includes(k) && k.type === "file" && !k.name.endsWith(".link") && k.node.content.toLowerCase().includes(q));
    return { naam: namen(naam).sort(), tekst: namen(tekst).sort() };
}

await test("zoeken vindt hetzelfde als een gewone zoekopdracht, op 40 willekeurige mappen", async () => {
    let zaad = 7;
    const kies = (n) => { zaad = (zaad * 1103515245 + 12345) % 2147483648; return zaad % n; };
    const woorden = ["alpha", "Beta", "gam ma", "log", "ALPHA", "x"];
    for (let ronde = 0; ronde < 40; ronde += 1) {
        const fs = nieuw();
        const mappen = ["/projects"];
        for (let i = 0; i < 30; i += 1) {
            const ouder = mappen[kies(mappen.length)];
            const pad = `${ouder}/${woorden[kies(6)].trim()}-${i}${["", ".txt", ".md", ".link"][kies(4)]}`;
            if (kies(3) === 0) {
                fs.mkdir(pad);
                mappen.push(pad);
            } else fs.write(pad, `${"y".repeat(kies(50))}\n${woorden[kies(6)]} einde\n`, { create: true });
        }
        for (const vraag of ["alpha", "gam ma", "LOG", "einde", "zit er niet in"]) {
            const r = await zoek(fs, "/projects", vraag);
            const n = naief(fs, "/projects", vraag);
            assert.deepEqual(namen(r.treffers.filter((k) => k.regel === undefined)).sort(), n.naam, vraag);
            assert.deepEqual(namen(r.treffers.filter((k) => k.regel !== undefined)).sort(), n.tekst, vraag);
            assert.ok(r.treffers.every((k) => k.regel === undefined || k.regel.toLowerCase().includes(vraag.toLowerCase())));
            assert.equal(r.meer, false);
        }
    }
});

await test("een woord op de naad van twee stukken wordt gevonden, met zijn eigen regel", async () => {
    const fs = nieuw();
    for (const plek of [199996, 199999, 200000, 200001, 399998]) {
        fs.write("/projects/groot.txt", `${"a".repeat(plek)}\nneedle here\n${"b".repeat(50)}`, { create: true });
        const { treffers } = await zoek(fs, "/projects", "NEEDLE");
        assert.deepEqual(treffers.map((k) => [k.name, k.regel]), [["groot.txt", "needle here"]], String(plek));
    }
});

await test("een letter die als kleine letter langer wordt schuift niets op (review V-1, K4)", async () => {
    const fs = nieuw();
    assert.equal(vind("İİ naald", "NAALD"), 3);
    assert.equal(vind("de İstanbul", "istanbul"), 3);
    fs.write("/projects/tr.txt", `${"İ".repeat(400)}\nhier ligt de naald\n${"x\n".repeat(400)}`, { create: true });
    const { treffers } = await zoek(fs, "/projects", "naald");
    assert.deepEqual(treffers.map((k) => k.regel), ["hier ligt de naald"]);
});

await test("er komen er hooguit honderd, en dat staat erbij", async () => {
    const fs = nieuw();
    for (let i = 0; i < 130; i += 1) fs.write(`/projects/note-${i}.txt`, "hello", { create: true });
    const { treffers, meer } = await zoek(fs, "/projects", "note");
    assert.equal(treffers.length, MAX_TREFFERS);
    assert.equal(meer, true);
    const tekst = await zoek(fs, "/projects", "hello");
    assert.equal(tekst.treffers.length, MAX_TREFFERS);
    assert.equal(tekst.meer, true);
});

await test("een filter telt ook bij het zoeken", async () => {
    const fs = nieuw();
    fs.mkdir("/projects/log");
    fs.write("/projects/log.py", "", { create: true });
    fs.write("/projects/log.txt", "", { create: true });
    assert.deepEqual(namen((await zoek(fs, "/projects", "log", (k) => past(k, "script"))).treffers), ["log.py"]);
});

await test("zoeken in 850 grote bestanden houdt de pagina nooit lang op, en is te stoppen", async () => {
    const fs = nieuw();
    const vol = "lorem ipsum dolor sit amet ".repeat(37000);
    for (let i = 0; i < 850; i += 1) if (!fs.write(`/projects/groot-${i}.txt`, vol, { create: true }).ok) break;
    const meet = async () => {
        let langst = 0;
        let vorige = performance.now();
        const klok = setInterval(() => {
            langst = Math.max(langst, performance.now() - vorige);
            vorige = performance.now();
        });
        await zoek(fs, "/projects", "komt nergens voor");
        clearInterval(klok);
        return langst;
    };
    // Op een volle laptop wacht ook goede code weleens een halve seconde. Code die echt te lang bezig is, is dat elke keer.
    let langst = await meet();
    for (let keer = 1; keer < 5 && langst >= 120; keer += 1) langst = Math.min(langst, await meet());
    assert.ok(langst < 120, `langste beurt ${Math.round(langst)} ms`);
    let gehoord = 0;
    zoekIn(fs, "/projects", "komt nergens voor", () => true, () => { gehoord += 1; })();
    await new Promise((r) => { setTimeout(r, 200); });
    assert.equal(gehoord, 0, "na het stoppen komt er niets meer");
    console.log(`  langste beurt bij 850 grote bestanden: ${langst.toFixed(1)} ms`);
});

await test("ingesprongen JSON betekent hetzelfde en laat elke waarde precies staan", () => {
    const lang = '{"id":123456789012345678901,"x":[1,2.50,{"a":"b, {c}: \\"d\\" ]"}],"leeg":{},"niets":[],"nul":null}';
    const uit = springIn(lang);
    assert.deepEqual(JSON.parse(uit), JSON.parse(lang));
    assert.ok(uit.includes("123456789012345678901") && uit.includes("2.50"));
    assert.ok(uit.includes('"leeg": {}') && uit.includes('"niets": []'));
    assert.equal(springIn('[1,[2,{"a":3}]]'), '[\n  1,\n  [\n    2,\n    {\n      "a": 3\n    }\n  ]\n]');
    for (const los of ["{niet goed", "", "12", '"tekst"', "[]", "{}"]) assert.equal(springIn(los), los);
    const diep = `${"[".repeat(500)}${"]".repeat(500)}`;
    assert.equal(springIn(diep), diep, "te diep blijft zoals het is");
});

console.log(goed.map((n) => `ok  ${n}`).join("\n"));
console.log(`\n${goed.length} goed`);
