/**
 * De opslag van de VM nagespeeld: een of twee apparaten, een server, en duizenden willekeurige handelingen (vm/shell/vergelijk.js).
 *
 *   node vm/tests/opslag_sim.mjs [reeksen] [eerste] [paden.json]
 *
 * Wat waar moet blijven:
 *   1. wat bewaard is, staat er na herladen precies zo weer;
 *   2. vlak na het laden valt er niets te bewaren;
 *   3. twee apparaten komen op hetzelfde uit zodra iedereen klaar is;
 *   4. werk dat nog niet bewaard is, verdwijnt nooit door wat een ander apparaat deed: het blijft staan of de speler krijgt de keuze;
 *   5. wie weet wat er bij de server staat, stuurt nooit iets dat niet past: na een keer verversen is bewaren klaar.
 *   6. een antwoord dat onderweg kwijtraakt is geen botsing met jezelf.
 * Met `paden.json` (uit de backend) keurt dezelfde module ook die lijst; tests/test_vm_opslag_regels.py roept dat aan.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { naamRegel, plak } from "../shell/bestanden.js";
import { maakBestanden } from "../shell/seed.js";
import { maakVergelijker, padFout } from "../shell/vergelijk.js";
import { GRENS, boom, dobbel, maakHandelingen, maakServer } from "./opslag_hulp.mjs";

if (process.argv[4]) {
    const { good, bad } = JSON.parse(readFileSync(process.argv[4], "utf-8"));
    process.stdout.write(JSON.stringify({ goed: good.filter(padFout), fout: bad.filter((p) => !padFout(p)) }));
    process.exit(0);
}

function maakApparaat(server, d, grens, kwijt = 0) {
    const bus = { emit() {} };
    const fs = maakBestanden("operator", bus);
    const v = maakVergelijker(fs);
    v.neemOver(server.lijst());
    const stap = maakHandelingen(fs, d, bus);

    /** Bewaar, en doe bij een botsing wat opslag.js doet. `kies` geeft bij een echte botsing "hier" (true) of "daar". */
    function bewaar(kies) {
        for (let ronde = 0, geweigerd = 0; ronde < 80; ronde += 1) {
            const { mee } = v.verschil(grens);
            if (!mee.length) return;
            const r = server.bewaar(mee);
            if (d.kans() < kwijt) {                // het antwoord raakt weg; intussen werkt de speler door
                v.zonderAntwoord(mee);
                geweigerd = 0;
                if (d.kans() < 0.5) stap();
                continue;
            }
            if (r.status === 200) { v.bevestigd(mee, r.rev); geweigerd = 0; continue; }
            assert.ok((geweigerd += 1) < 3, `bewaren blijft geweigerd (${r.status})`);
            ververs(kies);
        }
        assert.fail("bewaren komt niet tot rust");
    }
    function ververs(kies) {
        // Wat hier staat en nog niet bewaard is, mag door het verversen niet weg zijn.
        const los = v.verschil(grens).mee.filter((w) => w.kind === "text");
        v.neemOver(server.lijst());
        for (const w of los) assert.equal(fs.read(fs.normalize(w.path.replace(/^~/, fs.homePath))).content, w.content, `onbewaard werk weg: ${w.path}`);
        if (v.botsingen().length) v.losOp(kies());
    }
    return { fs, v, stap, bewaar, ververs };
}

const REEKSEN = Number(process.argv[2] || 200);
const EERSTE = Number(process.argv[3] || 1);
let botsingen = 0;
const begin = Date.now();
for (let zaad = EERSTE; zaad < EERSTE + REEKSEN; zaad += 1) {
    const d = dobbel(zaad);
    const klein = zaad % 4 === 0;                  // elke vierde reeks met krappe grenzen
    const grens = klein ? { file_bytes: 12, files: 6, folders: 3, bytes: 60 } : GRENS;
    const server = maakServer(grens);
    const kies = () => { botsingen += 1; return d.kans() < 0.5; };
    try {
        const alleen = zaad % 5 === 0;             // elke vijfde reeks: een apparaat, en antwoorden die kwijtraken
        const a = maakApparaat(server, d, grens, alleen ? 0.4 : 0.05);
        const b = maakApparaat(server, d, grens, 0.05);
        assert.deepEqual(a.v.verschil(grens).mee, [], "een nieuwe VM heeft niets te bewaren");
        for (let ronde = 0; ronde < 6; ronde += 1) {
            for (const x of alleen ? [a] : [a, b]) {
                const keus = alleen ? () => assert.fail("een botsing met jezelf") : kies;
                for (let i = d.kans() * 5; i > 0; i -= 1) x.stap();
                if (d.kans() < 0.6) x.bewaar(keus);
                else if (d.kans() < 0.5) x.ververs(keus);
            }
        }
        if (klein) continue;                       // wat niet past blijft lokaal, dus daar hoeven ze niet gelijk te zijn
        // Iedereen is klaar: bewaren en verversen tot het rustig is.
        for (let i = 0; i < 4; i += 1) for (const x of [a, b]) { x.bewaar(kies); x.ververs(kies); x.bewaar(kies); }
        assert.deepEqual(boom(a.fs), boom(b.fs), "de twee apparaten zijn het niet eens");
        const vers = maakApparaat(server, d, grens);
        assert.deepEqual(boom(vers.fs), boom(a.fs), "na herladen staat er iets anders");
        assert.deepEqual(vers.v.verschil(grens).mee, [], "vlak na het laden valt er iets te bewaren");
    } catch (e) {
        console.error(`reeks ${zaad}:`);
        throw e;
    }
}
assert.ok(REEKSEN < 100 || botsingen > REEKSEN / 4, `te weinig botsingen om iets te bewijzen: ${botsingen}`);

/* ---------- losse gevallen ---------- */
{
    const server = maakServer(GRENS);
    const d = dobbel(7);
    const a = maakApparaat(server, d, GRENS);
    const zet = (naam, tekst) => a.fs.write(plak(a.fs.homePath, naam), tekst, { create: true });
    // Wat niet bewaard kan worden, staat er met de reden, en de rest gaat gewoon mee.
    zet("goed.txt", "ja"); zet("café.txt", "nee"); zet("groot.txt", "é".repeat(12289)); a.fs.mkdir("/eigen"); a.fs.write("/eigen/x.txt", "nee", { create: true });
    const { mee, niet } = a.v.verschil(GRENS);
    assert.deepEqual(mee.map((w) => w.path), ["~/goed.txt"]);
    assert.deepEqual([...niet.keys()].sort(), ["/eigen", "/eigen/x.txt", "/users/operator/home/café.txt", "/users/operator/home/groot.txt"]);
    assert.equal(niet.get("/users/operator/home/groot.txt"), "A saved file can be 24 KB at most.");
    // Een geweigerd bestand gaat pas weer mee als er iets anders in staat.
    a.v.weiger(mee[0], "This looks like a real secret. Remove it before saving.");
    assert.equal(a.v.verschil(GRENS).niet.get("/users/operator/home/goed.txt"), "This looks like a real secret. Remove it before saving.");
    zet("goed.txt", "zonder geheim");
    assert.deepEqual(a.v.verschil(GRENS).mee.map((w) => w.path), ["~/goed.txt"]);
    a.bewaar();
    // Een bewaard bestand dat te groot wordt: de laatste goede versie blijft bij de server.
    zet("goed.txt", "x".repeat(24577));
    assert.deepEqual(a.v.verschil(GRENS).mee, []);
    assert.equal(server.lijst()[0].content, "zonder geheim");
    // Na wissen telt alles weer als nieuw; de VM kan dan opnieuw beginnen met bewaren.
    a.v.vergeet();
    assert.equal(a.v.verschil(GRENS).mee.length, 0);
    zet("goed.txt", "klein");
    assert.deepEqual(a.v.verschil(GRENS).mee, [{ path: "~/goed.txt", kind: "text", content: "klein", executable: false, rev: 0 }]);
}
{
    // Een antwoord dat kwijtraakte telt tot we weten hoe het afliep. Daarna is hetzelfde van een ander apparaat gewoon van dat apparaat.
    const server = maakServer(GRENS);
    const [a, b] = [1, 2].map((n) => maakApparaat(server, dobbel(n), GRENS));
    const pad = plak(a.fs.homePath, "a.txt");
    const zet = (x, tekst) => { x.fs.write(pad, tekst, { create: true }); x.bewaar(); };
    const weg = (x) => { x.fs.remove(pad); x.bewaar(); };
    const kijk = (x) => x.ververs(() => assert.fail("hier valt niets te kiezen"));
    zet(a, "een"); kijk(b);
    a.fs.remove(pad);
    const { mee } = a.v.verschil(GRENS);
    server.bewaar(mee); a.v.zonderAntwoord(mee);       // het is aangekomen, maar dat hoort a niet
    kijk(a); kijk(b);
    assert.ok(!b.fs.exists(pad));
    zet(b, "twee"); kijk(a);
    assert.equal(a.fs.read(pad).content, "twee");
    weg(b); kijk(a);
    assert.ok(!a.fs.exists(pad), "een bestand dat op het andere apparaat is weggegooid, komt hier terug");
    assert.deepEqual(a.v.verschil(GRENS).mee, []);
}
{
    // Kwam het aan of niet? Zolang we dat niet weten, vertellen we de server ook dat iets er niet meer is, of weer is zoals eerst.
    for (const aangekomen of [true, false]) {
        for (const daarna of ["weg", "terug"]) {
            const server = maakServer(GRENS);
            const a = maakApparaat(server, dobbel(1), GRENS);
            const [nieuw, oud] = ["nieuw.txt", "oud.txt"].map((n) => plak(a.fs.homePath, n));
            a.fs.write(oud, "zo was het", { create: true }); a.bewaar();
            if (daarna === "weg") a.fs.write(nieuw, "even", { create: true });
            else a.fs.write(oud, "anders");
            const { mee } = a.v.verschil(GRENS);
            if (aangekomen) server.bewaar(mee);
            a.v.zonderAntwoord(mee);
            if (daarna === "weg") a.fs.remove(nieuw);
            else a.fs.write(oud, "zo was het");
            assert.equal(a.v.verschil(GRENS).mee.length, 1, "we weten nog niet wat er bij de server staat");
            a.bewaar();
            assert.deepEqual(server.lijst().map((w) => [w.path, w.content]), [["~/oud.txt", "zo was het"]]);
            assert.deepEqual(a.v.verschil(GRENS).mee, []);
        }
    }
}
{
    // Van een map een bestand maken terwijl een ander apparaat er iets in zette: alleen dat wacht op de speler, de rest wordt bewaard.
    for (const mijn of [true, false]) {
        const server = maakServer(GRENS);
        const [a, b] = [1, 2].map((n) => maakApparaat(server, dobbel(n), GRENS));
        const map = plak(a.fs.homePath, "map");
        a.fs.mkdir(map); a.fs.write(plak(map, "x.txt"), "een", { create: true }); a.bewaar(); b.ververs();
        b.fs.write(plak(map, "x.txt"), "van b"); b.bewaar();
        a.fs.remove(map, { recursive: true }); a.fs.write(map, "nu een bestand", { create: true });
        a.v.neemOver(server.lijst());
        assert.deepEqual(a.v.botsingen(), [plak(map, "x.txt")]);
        a.fs.write(plak(a.fs.homePath, "los.txt"), "heeft er niets mee te maken", { create: true });
        const { mee } = a.v.verschil(GRENS);
        assert.equal(server.bewaar(mee).status, 200, "een open vraag houdt ander werk tegen");
        assert.ok(mee.some((w) => w.path === "~/los.txt") && !mee.some((w) => w.path === "~/map" && w.kind === "text"));
        a.v.neemOver(server.lijst());
        a.v.losOp(mijn);
        a.bewaar(); b.ververs();
        for (const x of [a, b]) {
            if (mijn) assert.equal(x.fs.read(map).content, "nu een bestand");
            else assert.equal(x.fs.read(plak(map, "x.txt")).content, "van b");
        }
    }
}
{
    // Een bestand wordt een map, maar er past geen map meer bij. Bij de server staat daar dan nog het bestand, dus wat erin zit blijft ook hier.
    const grens = { ...GRENS, folders: 1 };
    const server = maakServer(grens);
    const a = maakApparaat(server, dobbel(1), grens);
    const pad = plak(a.fs.homePath, "a");
    a.fs.write(pad, "een bestand", { create: true }); a.fs.mkdir(plak(a.fs.homePath, "vol")); a.bewaar();
    a.fs.remove(pad); a.fs.mkdir(pad); a.fs.write(plak(pad, "b.txt"), "x", { create: true });
    a.fs.write(plak(a.fs.homePath, "los.txt"), "dit past gewoon", { create: true });
    a.bewaar();
    assert.deepEqual(server.lijst().map((w) => w.path).sort(), ["~/a", "~/los.txt", "~/vol"]);
    assert.deepEqual([...a.v.verschil(grens).niet], [[pad, "Your storage is full (1 folders)."], [plak(pad, "b.txt"), "Your storage is full (1 folders)."]]);
}
{
    // Wat op zijn lengte al te groot is, wordt niet eerst helemaal naar bytes omgezet: dat gebeurde bij elke wijziging opnieuw, voor elk bestand.
    const a = maakApparaat(maakServer(GRENS), dobbel(1), GRENS);
    const groot = "é".repeat(1e6);
    for (let i = 0; i < 850; i += 1) a.fs.write(`/projects/f${i}`, groot, { create: true });
    a.fs.write("/projects/net", "é".repeat(12288), { create: true });
    const echt = TextEncoder.prototype.encode;
    let tekens = 0;
    TextEncoder.prototype.encode = function (tekst) { tekens += tekst.length; return echt.call(this, tekst); };
    const { mee, niet } = a.v.verschil(GRENS);
    TextEncoder.prototype.encode = echt;
    assert.deepEqual([mee.map((w) => w.path), niet.size, niet.get("/projects/f0")], [["/projects/net"], 850, "A saved file can be 24 KB at most."]);
    assert.ok(tekens < 1e6, `${tekens} tekens omgezet om te zien dat ze niet passen`);
}
{
    // Een andere naam bij Discord: hetzelfde werk, in de nieuwe map.
    const server = maakServer(GRENS);
    const a = maakApparaat(server, dobbel(1), GRENS);
    a.fs.write(plak(a.fs.homePath, "a.txt"), "van mij", { create: true });
    a.bewaar();
    const fs = maakBestanden("nieuwe naam", { emit() {} });
    maakVergelijker(fs).neemOver(server.lijst());
    assert.equal(fs.read(plak(fs.homePath, "a.txt")).content, "van mij");
}
for (const naam of ["bucky.py", "Sys", "__init__.py", "a/b", " a", "a ", ".", "..", "...", "é"]) assert.ok(naamRegel(naam), naam);
console.log(`opslag: ${REEKSEN} reeksen goed, ${botsingen} keuzes bij een botsing, ${Date.now() - begin} ms`);
