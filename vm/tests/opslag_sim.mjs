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
 *   6. een antwoord dat onderweg kwijtraakt is geen botsing met jezelf;
 *   7. geen enkele tekst is ineens nergens meer: niet bij de server en niet op het apparaat, ook niet als de opslag vol is, tenzij de
 *      speler hem zelf overschreef of voorgoed wiste;
 *   8. elke tekst die bij de server staat, ziet de speler na herladen ergens terug.
 * Met `paden.json` (uit de backend) keurt dezelfde module ook die lijst; tests/test_vm_opslag_regels.py roept dat aan.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createEventBus } from "../core/eventBus.js";
import { createRuntime } from "../core/runtime/index.js";
import { naamRegel, plak } from "../shell/bestanden.js";
import { maakBestanden } from "../shell/seed.js";
import { maakVergelijker, padFout } from "../shell/vergelijk.js";
import { maakHandelingen } from "../shell/handelingen.js";
import { maakPrullenbak } from "../shell/prullenbak.js";
import { maakSchijf } from "../shell/schijf.js";
import { BEGINTEKSTEN, GRENS, HALF, boom, dobbel, inApparaat, maakServer, maakSpeler, speel, vrijePlek } from "./opslag_hulp.mjs";

if (process.argv[4]) {
    const { good, bad, beside, leaving } = JSON.parse(readFileSync(process.argv[4], "utf-8"));
    const anders = (a, b) => { try { assert.deepEqual(a, b); return false; } catch { return true; } };
    process.stdout.write(JSON.stringify({
        goed: good.filter(padFout), fout: bad.filter((p) => !padFout(p)),
        ernaast: beside.filter(([pad, rijen, plek]) => vrijePlek(pad, new Map(rijen.map(([p, kind]) => [p, { kind }]))) !== plek),
        weg: leaving.filter((g) => anders(speel(g), { status: g.requests.map((r) => r.status), beside: g.beside, refused: g.refused ?? [], after: g.after })).map((g) => g.name)
    }));
    process.exit(0);
}

let teller = 0;
/** Beginbestanden die er in een andere versie van de site nog niet waren: de ene tab is van voor een uitrol, de andere van erna. */
const LATER = ["/projects/scripts", "/projects/examples/profile_demo.py", "/logs/network.log", "/downloads/cipher.pkg", "/users/operator/home/mission.txt", "/users/operator/home/Desktop/projects"];
/** `gewist`: wat de speler zelf wegdeed, op welk apparaat ook. Zonder die lijst kijken we niet na of er iets kwijt is. `half`: soms een tekst die de server weigert. */
function maakApparaat(server, d, grens, { kwijt = 0, gewist = null, overal = false, vroeger = false, half = false } = {}) {
    const bus = createEventBus();
    const fs = maakBestanden("operator", bus);
    if (vroeger) for (const p of LATER) assert.ok(fs.remove(p, { recursive: true }).ok, p);
    const bak = maakPrullenbak(bus);
    const v = maakVergelijker(fs, bak);
    v.neemOver(server.lijst());
    const stap = maakSpeler(fs, bak, d, () => (d.kans() < 0.3 ? `tekst ${Math.floor(d.kans() * 4)}` : `${half && d.kans() < 0.2 ? HALF : "uniek"} ${teller += 1}`), { gewist: gewist ?? undefined, bus, overal });

    /** Doe iets dat de speler niet zelf deed: dan mag er hier geen tekst verdwijnen die niet ergens anders nog staat. */
    function bewaak(doe) {
        const had = inApparaat(fs, bak);
        doe();
        const heeft = inApparaat(fs, bak);
        const daar = server.texten();
        for (const t of had) assert.ok(!gewist || heeft.has(t) || gewist.has(t) || daar.has(t) || BEGINTEKSTEN.has(t), `nergens meer: ${JSON.stringify(t)}`);
    }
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
            if (r.status === 400) { v.weiger(mee.find((w) => w.path === r.path), "Only text can be saved."); continue; }
            assert.ok((geweigerd += 1) < 3, `bewaren blijft geweigerd (${r.status})`);
            ververs(kies);
        }
        assert.fail("bewaren komt niet tot rust");
    }
    function ververs(kies) {
        // Wat hier staat en nog niet bewaard is, mag door het verversen niet weg zijn.
        const los = v.verschil(grens).mee.filter((w) => w.kind === "text");
        bewaak(() => v.neemOver(server.lijst()));
        const heeft = inApparaat(fs, bak);
        for (const w of los) {
            if (w.path.startsWith("trash/")) assert.ok(heeft.has(w.content), `onbewaard werk weg: ${w.path}`);
            else assert.equal(fs.read(fs.normalize(w.path.replace(/^~/, fs.homePath))).content, w.content, `onbewaard werk weg: ${w.path}`);
        }
        const paden = v.botsingen();
        if (!paden.length) return;
        // Wat de speler niet kiest, ligt in de prullenbak. Past dat daar niet, dan blijft het ook bij de server staan (zie `kwijt` hieronder).
        const mijn = kies();
        const ander = paden.flatMap((p) => {
            const r = server.lijst().find((x) => fs.normalize(x.path.replace(/^~/, fs.homePath)) === p);
            return mijn ? (r?.kind === "text" ? [r.content] : []) : (fs.exists(p) && !fs.isDir(p) ? [fs.read(p).content] : []);
        });
        bewaak(() => v.losOp(mijn));
        const nu = inApparaat(fs, bak);
        for (const t of ander) assert.ok(nu.has(t), `niet gekozen, en nu nergens meer: ${JSON.stringify(t)}`);
    }
    return { fs, bus, bak, v, stap, bewaar, ververs, boom: () => boom(fs, bak) };
}

const REEKSEN = Number(process.argv[2] || 200);
const EERSTE = Number(process.argv[3] || 1);
let botsingen = 0;
let achter = 0;
const begin = Date.now();
for (let zaad = EERSTE; zaad < EERSTE + REEKSEN; zaad += 1) {
    const d = dobbel(zaad);
    const klein = zaad % 4 === 0;                  // elke vierde reeks met krappe grenzen
    const overal = zaad % 4 < 2;                   // de helft met scripts die iets neerzetten waar niets bewaard wordt
    const grens = klein ? { file_bytes: 12, files: 6, folders: 3, bytes: 60, gone: 5 } : GRENS;
    const gewist = new Set();
    // Een beginbestand waar niets aan veranderd is, mag in een geval verdwijnen: twee apparaten doen tegelijk iets met dezelfde beginmap, en
    // het ene zet er net iets in terug. Voor zo'n bestand is er geen rij waaraan de server dat ziet. De tekst staat in de code van de site.
    const alleen = zaad % 5 === 0;                 // elke vijfde reeks: een apparaat, en antwoorden die kwijtraken
    const vroeger = zaad % 5 === 1;                // en elke vijfde met twee versies van de site
    const half = zaad % 7 === 3;
    const magWeg = (tekst) => gewist.has(tekst) || (!alleen && BEGINTEKSTEN.has(tekst));
    const server = maakServer(grens, (tekst) => assert.ok(magWeg(tekst), `na een stapel nergens meer bij de server: ${JSON.stringify(tekst)}`));
    const kies = () => { botsingen += 1; return d.kans() < 0.5; };
    try {
        const a = maakApparaat(server, d, grens, { kwijt: alleen ? 0.4 : 0.05, gewist, overal, half });
        const b = maakApparaat(server, d, grens, { kwijt: 0.05, gewist, overal, vroeger, half });
        assert.deepEqual(a.v.verschil(grens).mee, [], "een nieuwe VM heeft niets te bewaren");
        for (let ronde = 0; ronde < 6; ronde += 1) {
            for (const x of alleen ? [a] : [a, b]) {
                const keus = alleen ? () => assert.fail("een botsing met jezelf") : kies;
                for (let i = d.kans() * 5; i > 0; i -= 1) x.stap();
                if (d.kans() < 0.6) x.bewaar(keus);
                else if (d.kans() < 0.5) x.ververs(keus);
            }
        }
        const zichtbaar = maakApparaat(server, d, grens);
        for (const tekst of server.texten()) assert.ok(inApparaat(zichtbaar.fs, zichtbaar.bak).has(tekst), `staat bij de server maar is nergens te zien: ${JSON.stringify(tekst)}`);
        if (vroeger) {
            const toen = maakApparaat(server, d, grens, { vroeger });
            for (const tekst of server.texten()) assert.ok(BEGINTEKSTEN.has(tekst) || inApparaat(toen.fs, toen.bak).has(tekst), `in de andere versie nergens te zien: ${JSON.stringify(tekst)}`);
            continue;                              // van een beginbestand dat maar een van de twee kent, blijven ze samen niet hetzelfde zien
        }
        // Zette het ene apparaat iets in een map die het andere net weggooide, dan is die map er na het laden weer. Meer dan dat verandert er niet.
        const weg = new Set(server.lijst().filter((r) => r.kind === "gone").map((r) => r.path));
        assert.deepEqual(zichtbaar.v.verschil(grens).mee.filter((w) => w.kind === "text" || w.path.startsWith("trash/") || (w.kind === null && !weg.has(w.path))), [], "vlak na het laden valt er iets te bewaren");
        if (overal) continue;                      // wat niet past of niet bewaard wordt blijft lokaal, dus dan hoeven ze niet gelijk te zijn
        // Iedereen is klaar: bewaren en verversen tot het rustig is.
        for (let i = 0; i < 4; i += 1) for (const x of [a, b]) { x.bewaar(kies); x.ververs(kies); x.bewaar(kies); }
        if ([a, b].some((x) => x.v.verschil(grens).niet.size)) { achter += 1; continue; }      // dieper dan bewaard wordt: dat blijft op dat ene apparaat
        assert.deepEqual(a.boom(), b.boom(), "de twee apparaten zijn het niet eens");
        const vers = maakApparaat(server, d, grens);
        assert.deepEqual(vers.boom(), a.boom(), "na herladen staat er iets anders");
        assert.deepEqual(vers.v.verschil(grens).mee, [], "vlak na het laden valt er iets te bewaren");
    } catch (e) {
        console.error(`reeks ${zaad}:`);
        throw e;
    }
}
assert.ok(REEKSEN < 100 || (botsingen > REEKSEN / 4 && achter < REEKSEN / 10), `dit bewijst te weinig: ${botsingen} botsingen, ${achter} keer bleef er iets achter`);

/* ---------- losse gevallen ---------- */
{
    // Een beginmap ging weg, en op de plek van een beginbestand daarin stond nog een map met werk. Gaat die ook weg, dan komt het beginbestand
    // niet ineens tevoorschijn in een map die er niet hoort te zijn.
    const MAP = "/projects/examples";
    const fs = maakBestanden("operator", { emit() {} });
    const v = maakVergelijker(fs, maakPrullenbak({ emit() {} }));
    const weg = { path: MAP, kind: "gone", content: "", executable: false, rev: 5 };
    v.neemOver([weg, { path: `${MAP}/args_demo.py`, kind: "dir", content: "", executable: false, rev: 6 }, { path: `${MAP}/args_demo.py/werk.txt`, kind: "text", content: "werk", executable: false, rev: 6 }]);
    assert.deepEqual([fs.list(MAP).map((k) => k.name), fs.read(`${MAP}/args_demo.py/werk.txt`).content], [["args_demo.py"], "werk"]);
    v.neemOver([weg]);
    assert.deepEqual(fs.list(MAP), []);
}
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
    const op = new Date(a.fs.get(plak(a.fs.homePath, "goed.txt")).modifiedAt).toISOString().slice(0, 19);
    assert.deepEqual(a.v.verschil(GRENS).mee, [{ path: "~/goed.txt", kind: "text", content: "klein", executable: false, rev: 0, updated_at: `${op}Z` }]);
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
    maakVergelijker(fs, maakPrullenbak({ emit() {} })).neemOver(server.lijst());
    assert.equal(fs.read(plak(fs.homePath, "a.txt")).content, "van mij");
}

// Hernoemd en meteen terug, terwijl het antwoord uitblijft. Het verzoek kwam wel aan, en een ander apparaat maakte intussen een nieuw bestand op
// de oude plek. Dan wordt onze tekst niet stil vervangen, en gaat de enige plek bij de server niet weg zolang de speler niet koos.
for (const daarna of ["nieuw bestand", "niets"]) {
    const server = maakServer(GRENS);
    const bus = createEventBus();
    const fs = maakBestanden("operator", bus);
    const bak = maakPrullenbak(bus);
    const v = maakVergelijker(fs, bak);
    const [a, c] = [plak(fs.homePath, "a.txt"), plak(fs.homePath, "c.txt")];
    let nr = 0;
    const stuur = () => {
        const { mee } = v.verschil(GRENS);
        return { mee, r: server.bewaar(mee, "laptop01", nr += 1, server.rev()) };
    };
    const antwoord = ({ mee, r }) => { if (r.status === 200) v.bevestigd(mee, r.rev); };
    v.neemOver(server.lijst());
    fs.write(a, "werk", { create: true });
    antwoord(stuur());
    fs.move(a, c);
    v.zonderAntwoord(stuur().mee);
    fs.move(c, a);
    if (daarna === "nieuw bestand") server.bewaar([{ path: "~/a.txt", kind: "text", content: "van de telefoon", executable: false, rev: 0 }], "telefoon1", 1, server.rev());
    v.neemOver(server.lijst());
    assert.equal(fs.read(a).content, "werk", `${daarna}: onze tekst staat er nog`);
    assert.deepEqual(v.botsingen(), daarna === "niets" ? [] : [a], daarna);
    antwoord(stuur());
    assert.ok(server.texten().has("werk"), `${daarna}: en bij de server ook`);
}
// Hetzelfde voor een plek die we niet leegmaakten maar overschreven: "werk" werd "half", het antwoord bleef uit, en de speler zette "werk" terug.
// Hier staat dan wat de pagina als laatste van de server wist, en toch mag een ander er niet stil overheen.
for (const daarna of ["iets anders", "niets"]) {
    const server = maakServer(GRENS);
    const bus = createEventBus();
    const fs = maakBestanden("operator", bus);
    const v = maakVergelijker(fs, maakPrullenbak(bus));
    const a = plak(fs.homePath, "a.txt");
    let nr = 0;
    const stuur = () => {
        const { mee } = v.verschil(GRENS);
        return { mee, r: server.bewaar(mee, "laptop01", nr += 1, server.rev()) };
    };
    const antwoord = ({ mee, r }) => { if (r.status === 200) v.bevestigd(mee, r.rev); };
    v.neemOver(server.lijst());
    fs.write(a, "werk", { create: true });
    antwoord(stuur());
    fs.write(a, "half");
    const { mee, r } = stuur();
    assert.equal(r.status, 200);
    v.zonderAntwoord(mee);
    fs.write(a, "werk");
    const { rev } = server.lijst().find((w) => w.path === "~/a.txt");
    if (daarna === "iets anders") assert.equal(server.bewaar([{ path: "~/a.txt", kind: "text", content: "van de telefoon", executable: false, rev }], "telefoon1", 1, server.rev()).status, 200);
    v.neemOver(server.lijst());
    assert.equal(fs.read(a).content, "werk", `${daarna}: onze tekst staat er nog`);
    assert.deepEqual(v.botsingen(), daarna === "niets" ? [] : [a], daarna);
    if (daarna === "niets") {
        antwoord(stuur());
        assert.ok(server.texten().has("werk"), "en komt bij de server");
    }
}

/* ---------- de prullenbak, en alles wat verhuist ---------- */
/** Een of twee apparaten met de knoppen van de speler erbij. */
function apparaten(n, grens = GRENS) {
    const server = maakServer(grens);
    return [server, ...Array.from({ length: n }, (_x, i) => {
        const a = maakApparaat(server, dobbel(i + 1), grens);
        const thuis = (naam) => plak(a.fs.homePath, naam);
        const werk = maakHandelingen(a.fs, a.bak);
        /** Een script, met de echte taal en de bestanden zoals een script ze ziet. */
        const script = (bron) => {
            const r = createRuntime({ filesystem: maakSchijf(a.fs, a.bus, werk), cwd: a.fs.homePath, snapshot: { online: false } }).run(`from bucky import files\n${bron}`, { argv: [] });
            assert.ok(r.ok, r.error);
        };
        return { ...a, server, thuis, werk, script, zet: (naam, tekst = naam) => a.fs.write(thuis(naam), tekst, { create: true }), kijk: () => a.ververs(() => assert.fail("hier valt niets te kiezen")) };
    })];
}
const paden = (server) => server.lijst().map((r) => r.path.replace(/^trash\/[a-z0-9]{8}/, "trash/*")).sort();
{
    // Hier een map met werk erin en daar een bestand met dezelfde naam, of andersom. Wat je niet kiest, ligt in de prullenbak: jouw kant als een
    // ding met alles erin, en van een map van het andere apparaat elk bestand apart.
    const inhoud = (k) => (k.type === "dir" ? Object.fromEntries(Object.values(k.children).map((c) => [c.name, inhoud(c)])) : k.content);
    const map = { "x.txt": "in de map", diep: { "y.txt": "nog dieper" } };
    for (const mijn of [true, false]) {
        for (const mapHier of [true, false]) {
            const [server, a, b] = apparaten(2);
            const maakMap = (x) => { x.fs.mkdir(x.thuis("a")); x.fs.mkdir(x.thuis("a/diep")); x.zet("a/x.txt", "in de map"); x.zet("a/diep/y.txt", "nog dieper"); };
            const maakBestand = (x) => x.zet("a", "een bestand");
            (mapHier ? maakBestand : maakMap)(b); b.bewaar();
            (mapHier ? maakMap : maakBestand)(a);
            a.v.neemOver(server.lijst());
            assert.ok(a.v.botsingen().length > 0, "hier valt iets te kiezen");
            a.v.losOp(mijn);
            a.bewaar(); b.kijk();
            const mapWint = mijn === mapHier;
            const weg = mapWint ? ["een bestand"] : mijn ? ["in de map", "nog dieper"] : [map];
            for (const x of [a, b]) {
                assert.deepEqual(inhoud(x.fs.get(x.thuis("a"))), mapWint ? map : "een bestand", `mijn: ${mijn}, map hier: ${mapHier}`);
                assert.deepEqual(x.bak.lijst().map((ding) => inhoud(ding.knoop)).sort(), weg, `mijn: ${mijn}, map hier: ${mapHier}`);
            }
        }
    }
}
{
    // Weggooien, en op het andere apparaat terugzetten: hetzelfde bestand, met dezelfde datum. Van een beginbestand gaat de tekst niet mee.
    const [server, a, b] = apparaten(2);
    a.fs.mkdir(a.thuis("map")); a.zet("map/x.txt"); a.bewaar(); b.kijk();
    a.fs.get(a.thuis("map/x.txt")).modifiedAt = Date.UTC(2026, 11, 20);
    a.werk.weg([a.thuis("map"), a.thuis("readme.txt")]); a.bewaar();
    assert.deepEqual(paden(server), ["trash/*", "trash/*", "trash/*/x.txt", "~/readme.txt"]);
    assert.deepEqual(server.lijst().filter((r) => r.kind === "start").map((r) => [r.original_path, r.content]), [["~/readme.txt", ""]]);
    b.kijk();
    assert.deepEqual(b.bak.lijst().map((x) => x.van).sort(), [b.thuis("map"), b.thuis("readme.txt")]);
    b.werk.terug(b.bak.lijst().map((x) => x.id)); b.bewaar();
    assert.deepEqual(paden(server), ["~/map", "~/map/x.txt"]);
    a.kijk();
    assert.deepEqual([a.bak.lijst(), a.fs.read(a.thuis("map/x.txt")).content, a.fs.get(a.thuis("map/x.txt")).modifiedAt, a.fs.exists(a.thuis("readme.txt"))], [[], "map/x.txt", Date.UTC(2026, 11, 20), true]);
}
{
    // Opslag vol: weggooien en verplaatsen gaan gewoon door, want er komt niets bij.
    const [server, a] = apparaten(1, { ...GRENS, files: 2 });
    a.zet("1.txt"); a.zet("2.txt"); a.bewaar();
    a.werk.weg([a.thuis("1.txt")]); a.werk.hernoem(a.thuis("2.txt"), a.thuis("twee.txt")); a.bewaar();
    assert.deepEqual(paden(server), ["trash/*", "~/twee.txt"]);
    // Een nieuw bestand past er dan nog niet bij, en er staat hoe het wel kan. Leeg je de prullenbak, dan gaat het mee.
    a.zet("3.txt"); a.bewaar();
    assert.equal(a.v.verschil(server.grens).niet.get(a.thuis("3.txt")), "Your storage is full (2 files). Emptying the Trash gives room.");
    a.werk.wis(a.bak.lijst().map((x) => x.id)); a.bewaar();
    assert.deepEqual(paden(server), ["~/3.txt", "~/twee.txt"]);
}
{
    // Een bewaard bestand gaat naar een plek waar niets bewaard wordt. De oude rij blijft dan staan, en dat staat erbij.
    const [server, a] = apparaten(1);
    a.zet("a.txt"); a.fs.mkdir("/eigen"); a.bewaar();
    a.werk.verplaats([a.thuis("a.txt")], "/eigen"); a.bewaar();
    assert.deepEqual(paden(server), ["~/a.txt"]);
    assert.equal(a.v.verschil(GRENS).niet.get("/eigen/a.txt"), "Files in this place are not saved. After a reload it is back in its old place.");
    // Een kopie op zo'n plek zegt dat laatste niet: het origineel staat er nog gewoon.
    a.werk.laatste()(); a.werk.kopieer([a.thuis("a.txt")], "/eigen");
    assert.equal(a.v.verschil(GRENS).niet.get("/eigen/a.txt"), "Files in this place are not saved.");
    a.werk.weg([a.thuis("a.txt")]); a.bewaar();
    assert.deepEqual(paden(server), ["trash/*"]);
}
{
    // Een map met iets erin dat niet bewaard kan worden. Half in de prullenbak bestaat niet, dus alles staat er na herladen nog.
    const [server, a] = apparaten(1);
    a.fs.mkdir(a.thuis("map")); a.zet("map/klein.txt"); a.bewaar();
    a.zet("map/groot.txt", "x".repeat(24577)); a.werk.weg([a.thuis("map")]); a.bewaar();
    assert.deepEqual(paden(server), ["~/map", "~/map/klein.txt"]);
    assert.deepEqual([...a.v.verschil(GRENS).niet.values()], ["A saved file can be 24 KB at most. After a reload it is back in its old place."]);
    // Voorgoed wissen kan wel gewoon.
    a.werk.wis(a.bak.lijst().map((x) => x.id)); a.bewaar();
    assert.deepEqual(paden(server), []);
}
{
    // Terugzetten op een plek waar het niet bewaard kan worden: dan ligt het na herladen weer in de prullenbak.
    const [server, a] = apparaten(1);
    const diep = "1/2/3/4/5";
    a.fs.mkdir(a.thuis(diep), { recursive: true }); a.zet(`${diep}/x.txt`); a.bewaar();
    a.werk.weg([a.thuis("1")]); a.bewaar();
    a.fs.mkdir(a.thuis("m")); a.werk.terug(a.bak.lijst().map((x) => x.id)); a.werk.verplaats([a.thuis("1")], a.thuis("m")); a.bewaar();
    const niet = a.v.verschil(GRENS).niet;
    assert.equal(niet.get(a.thuis(`m/${diep}/x.txt`)), "Folders can be 6 levels deep. After a reload it is back in the Trash.");
    const [vers] = [maakApparaat(server, dobbel(3), GRENS)];
    assert.ok(inApparaat(vers.fs, vers.bak).has(`${diep}/x.txt`));
}
{
    // Het ene apparaat gooit een map weg, het andere zette er net iets in dat het eerste niet kende. Dat bestand blijft staan.
    for (const map of ["eigen", "Documents"]) {
        const [server, a, b] = apparaten(2);
        a.fs.mkdir(a.thuis(map)); a.zet(`${map}/een.txt`); a.bewaar(); b.kijk();
        b.zet(`${map}/twee.txt`); b.bewaar();
        const { mee } = (a.werk.weg([a.thuis(map)]), a.v.verschil(GRENS));
        assert.equal(server.bewaar(mee).status, 200);
        a.v.bevestigd(mee, server.rev()); b.kijk(); b.bewaar(); a.kijk(); a.bewaar(); b.kijk();
        for (const x of [a, b]) assert.deepEqual([x.fs.read(x.thuis(`${map}/twee.txt`)).content, x.fs.exists(x.thuis(`${map}/een.txt`)), x.bak.lijst().length], [`${map}/twee.txt`, false, 1]);
    }
}
{
    // De een past een bestand aan, de ander gooit het weg. Kies je de ander, dan ligt jouw versie in de prullenbak, naast die van de ander.
    for (const mijn of [true, false]) {
        const [, a, b] = apparaten(2);
        a.zet("a.txt", "een"); a.bewaar(); b.kijk();
        a.werk.weg([a.thuis("a.txt")]); a.bewaar();
        b.zet("a.txt", "van b"); b.bewaar(() => mijn); a.kijk();
        for (const x of [a, b]) {
            assert.equal(x.fs.exists(x.thuis("a.txt")), mijn);
            assert.deepEqual(x.bak.lijst().map((d) => d.knoop.content).sort(), mijn ? ["een"] : ["een", "van b"]);
        }
    }
}
{
    // Teruggezet, en voor dat bewaard is komt de lijst van de server binnen, waar het nog in de prullenbak ligt. Dan ligt het er niet dubbel in.
    const [server, a] = apparaten(1);
    a.zet("a.txt"); a.werk.weg([a.thuis("a.txt")]); a.bewaar();
    a.werk.terug(a.bak.lijst().map((x) => x.id)); a.kijk();
    assert.deepEqual([a.bak.lijst(), a.fs.exists(a.thuis("a.txt"))], [[], true]);
    a.bewaar();
    assert.deepEqual(paden(server), ["~/a.txt"]);
}
{
    // Verplaatst naar een plek waar niets bewaard wordt, en dan toch de versie van het andere apparaat gekozen. Wat er nu op de oude plek
    // staat heeft niets meer met dat verplaatste bestand te maken, en wordt dus gewoon bewaard.
    const [server, a, b] = apparaten(2);
    a.zet("a.txt", "een"); a.fs.mkdir("/eigen"); a.bewaar(); b.kijk();
    a.werk.verplaats([a.thuis("a.txt")], "/eigen");
    b.zet("a.txt", "twee"); b.bewaar(); a.ververs(() => false);
    a.zet("a.txt", "drie"); a.bewaar();
    assert.deepEqual(server.lijst().map((r) => [r.path, r.content]), [["~/a.txt", "drie"]]);
    // Maar een nieuw bestand op de oude plek van iets dat nergens anders bewaard is, moet wachten: anders was dat na herladen weg.
    a.werk.verplaats([a.thuis("a.txt")], "/eigen"); a.zet("a.txt", "vier"); a.bewaar();
    assert.deepEqual(server.lijst().map((r) => [r.path, r.content]), [["~/a.txt", "drie"]]);
    assert.equal(a.v.verschil(GRENS).niet.get(a.thuis("a.txt")), "It belongs to a change that cannot be saved.");
}
{
    // Rare namen, en namen die alleen in hoofdletters verschillen: door de prullenbak, langs de server en terug op een ander apparaat.
    const [server, a, b] = apparaten(2);
    for (const map of ["w", "constructor", "__proto__"]) {
        a.fs.mkdir(a.thuis(map));
        for (const naam of ["__proto__", "constructor", "toString", "a.TXT", "A.txt", "a.txt", "-rf", ".x", "...a", "trash", "a  b", "x".repeat(64)]) assert.ok(a.zet(`${map}/${naam}`).ok, naam);
    }
    a.bewaar(); b.kijk();
    const voor = boom(a.fs, a.bak);
    assert.ok(a.werk.weg(["w", "constructor", "__proto__"].map(a.thuis)).ok); a.bewaar(); b.kijk();
    assert.deepEqual([b.bak.lijst().length, boom(b.fs, b.bak)], [3, boom(a.fs, a.bak)]);
    assert.ok(b.werk.terug(b.bak.lijst().map((x) => x.id)).ok); b.bewaar(); a.kijk();
    for (const x of [a, b]) assert.deepEqual(boom(x.fs, x.bak), voor);
}
{
    // Een script verplaatst een bewaard bestand naar een plek, een diepte of een naam die niet bewaard wordt. Dan geldt hetzelfde als in Files.
    for (const [naar, reden] of [["/eigen/a.txt", "Files in this place are not saved."], ["a: b.txt", "Names can have letters, numbers, spaces and . _ - ( )."], ["1/2/3/4/5/6/a.txt", "Folders can be 6 levels deep."]]) {
        for (const stond of [false, true]) {
            const [server, a] = apparaten(1);
            a.zet("a.txt", "mijn werk"); a.bewaar();
            if (stond) a.script(`files.write("${naar}", "stond er al, alleen in deze tab")`);
            a.script(`files.move("a.txt", "${naar}")`); a.bewaar();
            assert.ok(server.texten().has("mijn werk"), `${naar}: weg bij de server`);
            assert.ok([...a.v.verschil(GRENS).niet.values()].includes(`${reden} After a reload it is back in its old place.`), JSON.stringify([...a.v.verschil(GRENS).niet]));
        }
    }
    // En met een andere naam en daarna weg, in een run: dan ligt het in de prullenbak, ook na herladen.
    const [server, a] = apparaten(1);
    a.zet("a.txt", "mijn werk"); a.bewaar();
    a.script('files.move("a.txt", "oud.txt")\nfiles.delete("oud.txt")'); a.bewaar();
    assert.deepEqual(server.lijst().map((r) => [r.original_path, r.content]), [["~/oud.txt", "mijn werk"]]);
}
/** Laad deze rijen in een nieuwe VM, zoals een latere versie van de site dat doet. */
function later(rijen) {
    const server = maakServer(GRENS);
    const a = maakApparaat({ ...server, lijst: () => rijen }, dobbel(1), GRENS);
    return { ...a, werk: maakHandelingen(a.fs, a.bak), mee: () => a.v.verschil(GRENS).mee.map((w) => [w.path.replace(/^trash\/[a-z0-9]{8}/, "trash/*"), w.kind]).sort() };
}
{
    // Een latere versie van de site heeft een beginbestand niet meer, of een hele beginmap. Wat de speler zelf in die map zette, ligt nog
    // gewoon in de prullenbak, en er valt niets te bewaren.
    const [server, a] = apparaten(1);
    a.fs.write("/projects/scripts/van mij.py", "mijn script", { create: true }); a.werk.weg(["/projects/scripts"]); a.bewaar();
    const top = server.lijst().find((r) => r.original_path).path;
    const begin = server.lijst().filter((r) => r.kind === "start" && r.path !== top);
    assert.ok(begin.length > 1);
    for (const [wat, anders] of [["bestand", (r) => (r === begin[0].path ? `${top}/vroeger.py` : r)], ["map", (r) => r]]) {
        const rijen = server.lijst().map((r) => ({ ...r, path: anders(r.path), ...(wat === "map" && r.original_path && { original_path: "/projects/vroeger" }) }));
        const na = later(rijen);
        const [ding] = na.bak.lijst();
        assert.ok(ding, `${wat}: niet meer in de prullenbak te zien, en over dertig dagen gewist`);
        assert.equal(ding.knoop.children["van mij.py"].content, "mijn script");
        assert.equal(Object.keys(ding.knoop.children).length, wat === "map" ? 1 : begin.length);
        assert.deepEqual([na.mee(), [...na.v.verschil(GRENS).niet]], [[], []], wat);
        // Terugzetten of wissen haalt bij de server alles weg wat bij dit ding hoort, ook wat hier niet te zien was.
        const id = ding.id;
        if (wat === "map") na.werk.wis([id]);
        else na.werk.terug([id]);
        const mee = na.mee();
        assert.equal(mee.filter(([p, kind]) => p.startsWith("trash/*") && kind === null).length, begin.length + 2, "alles van dit ding, met de map zelf en het script erbij");
        assert.equal(mee.some(([p, kind]) => p === "/projects/scripts/van mij.py" && kind === "text"), wat === "bestand");
    }
    // Een beginbestand dat er niet meer is ligt er zelf in, of er staat iets in dat deze versie nog niet kent: dan blijven we eraf.
    a.werk.wis(a.bak.lijst().map((x) => x.id)); a.werk.weg([a.thuis("mission.txt")]); a.fs.mkdir(a.thuis("map")); a.zet("map/x.txt"); a.werk.weg([a.thuis("map")]); a.bewaar();
    const na = later(server.lijst().map((r) => (r.kind === "start" ? { ...r, original_path: "~/vroeger.txt" } : r.kind === "text" ? { ...r, kind: "tekening" } : r)));
    assert.deepEqual([na.bak.lijst(), na.mee().filter(([p]) => p.startsWith("trash/"))], [[], []]);
}
{
    // De opslag is vol, en twee apparaten veranderden hetzelfde bestand. Je kiest je eigen versie. Past de andere niet in de prullenbak, dan
    // blijft die bij de server staan tot er plek is, en dat staat erbij. Verhuisde de jouwe, dan kan de andere wel vast naar de prullenbak.
    const vol = { ...GRENS, files: 2 };
    for (const weg of [false, true]) {
        const [server, a, b] = apparaten(2, vol);
        a.zet("a.txt", "een"); a.zet("b.txt"); a.bewaar(); b.kijk();
        b.zet("a.txt", "van b"); b.bewaar();
        if (weg) a.werk.verplaats([a.thuis("a.txt")], "/projects"); else a.zet("a.txt", "van a");
        a.bewaar(() => true);
        assert.ok(server.texten().has("van b"), "de andere versie staat nergens meer bij de server");
        const niet = a.v.verschil(vol).niet;
        assert.deepEqual([...niet], (weg ? ["/projects/a.txt"] : [a.thuis("a.txt"), `trash/${a.bak.lijst()[0].id}`]).map((p) => [p, "Your storage is full (2 files). Emptying the Trash gives room."]));
        a.werk.weg([a.thuis("b.txt")]); a.werk.wis([a.bak.lijst().find((x) => x.van === a.thuis("b.txt")).id]); a.bewaar();
        assert.deepEqual(server.lijst().map((r) => [r.original_path ?? r.path, r.content]).sort(), [[weg ? "/projects/a.txt" : "~/a.txt", weg ? "een" : "van a"], ["~/a.txt", "van b"]].sort());
        assert.equal(a.v.verschil(vol).niet.size, 0);
    }
}
{
    // Je gaf een bestand of map een naam waar een ander apparaat net iets neerzette, en je kiest de versie van de ander. De jouwe gaat naar
    // de prullenbak, voor wat nieuw is en ook ruimte vraagt. Past hij daar niet, dan blijft hij bij de server op zijn oude plek.
    for (const [van, grens, staat] of [["a.txt", { ...GRENS, files: 3 }, ["trash/*", "~/d", "~/e", "~/los.txt"]], ["d", GRENS, ["~/d", "~/d/a.txt", "~/e", "~/los.txt"]]]) {
        const [server, a, b] = apparaten(2, grens);
        a.fs.mkdir(a.thuis("d")); a.zet(van === "d" ? "d/a.txt" : van, "belangrijk"); a.zet("los.txt"); a.bewaar(); b.kijk();
        b.zet("e", "van b"); b.bewaar();
        if (van === "d") a.zet("d/groot.txt", "x".repeat(24577)); else a.zet("nieuw.txt", "wacht op plek");
        a.werk.hernoem(a.thuis(van), a.thuis("e")); a.bewaar(() => false);
        assert.ok(server.texten().has("belangrijk"), `${van}: het enige bewaarde exemplaar is weg bij de server`);
        assert.deepEqual([paden(server), a.fs.read(a.thuis("e")).content], [staat, "van b"]);
        assert.deepEqual([...a.v.verschil(grens).niet.values()], [van === "d" ? "A saved file can be 24 KB at most. After a reload it is back in its old place." : "Your storage is full (3 files). Emptying the Trash gives room."]);
    }
}
{
    // Zonder antwoord weet niemand waar een bestand staat. Gaat het daarna naar een plek waar niets bewaard wordt, dan blijft het bij de server op
    // elke plek waar het misschien aankwam. Ook als daar eerst een ander bestand met dezelfde tekst heen ging.
    const [server, a] = apparaten(1);
    const stuur = (komtAan) => { const { mee } = a.v.verschil(GRENS); if (komtAan) assert.equal(server.bewaar(mee).status, 200); a.v.zonderAntwoord(mee); };
    a.fs.mkdir("/eigen"); a.zet("b.txt", "zelfde tekst"); a.bewaar();
    a.zet("plan.txt", "zelfde tekst"); stuur(false);
    a.fs.remove(a.thuis("plan.txt")); a.fs.move(a.thuis("b.txt"), a.thuis("plan.txt")); stuur(true);
    a.fs.move(a.thuis("plan.txt"), "/eigen/plan.txt"); a.bewaar();
    assert.deepEqual([paden(server), a.v.verschil(GRENS).niet.get("/eigen/plan.txt")], [["~/plan.txt"], "Files in this place are not saved. After a reload it is back in its old place."]);
}
{
    // Hetzelfde voor een versie die naast die van een ander apparaat kwam te staan: dat is hier een kopie, en bij de server nog steeds dat bestand.
    const [server, a, b] = apparaten(2);
    a.zet("a.txt", "mijn werk"); a.bewaar(); b.kijk(); b.zet("z.txt", "van b"); b.bewaar();
    a.werk.hernoem(a.thuis("a.txt"), a.thuis("p.txt"));
    const { mee } = a.v.verschil(GRENS);
    a.v.zonderAntwoord(mee, true);                 // dit ging weg toen de tab uit beeld raakte, en komt straks pas aan
    a.fs.move(a.thuis("p.txt"), a.thuis("z.txt")); a.zet("z.txt", "x".repeat(24577));
    a.ververs(() => null);
    assert.equal(server.bewaar(mee, undefined, 0, server.rev(), true).status, 200);
    a.bewaar(() => null);
    assert.ok(server.texten().has("mijn werk"), "het enige bewaarde exemplaar is weg bij de server");
    assert.deepEqual([...a.v.verschil(GRENS).niet], [[a.thuis("z (2).txt"), "A saved file can be 24 KB at most. After a reload it is back in its old place."]]);
}
{
    // Een beginbestand komt terug uit de prullenbak, zelf of met zijn map, en niemand weet of dat aankwam. Gaat het dan naar een plek waar niets bewaard
    // wordt, dan blijft het bij de server waar het misschien al terug was. Ook als er intussen nog een verzoek zonder antwoord bleef.
    const BESTAND = "/projects/examples/args_demo.py";
    for (const ding of [BESTAND, "/projects/examples"]) {
        for (const kwijt of [[true], [false], [true, false], [false, true]]) {
            const [server, a] = apparaten(1);
            const tekst = a.fs.read(BESTAND).content;
            a.werk.weg([ding]); a.bewaar();
            a.werk.terug([a.bak.lijst()[0].id]);
            for (const [i, komtAan] of kwijt.entries()) {
                if (i) { a.fs.mkdir("/eigen"); a.fs.move(BESTAND, "/eigen/a.py"); }
                const { mee } = a.v.verschil(GRENS);
                if (komtAan) assert.equal(server.bewaar(mee).status, 200);
                a.v.zonderAntwoord(mee);
            }
            if (kwijt.length < 2) { a.fs.mkdir("/eigen"); a.fs.move(BESTAND, "/eigen/a.py"); }
            a.bewaar();
            assert.ok(server.texten().has(tekst), `${ding} ${kwijt}: het beginbestand is weg bij de server`);
            a.kijk(); a.zet("los.txt"); a.bewaar();
            assert.ok(server.texten().has(tekst), `${ding} ${kwijt}: en daarna alsnog`);
            assert.match(a.v.verschil(GRENS).niet.get("/eigen/a.py"), /^Files in this place are not saved. After a reload it is back in (the Trash|its old place)[.]$/);
        }
    }
    // Gaat de map daarna nog een keer weg en sluit de tab, dan weet niemand of die map er bij de server stond. Zonder het bestand gaat ze niet.
    for (const komtAan of [true, false]) {
        const [server, a] = apparaten(1);
        const tekst = a.fs.read(BESTAND).content;
        a.werk.weg(["/projects/examples"]); a.bewaar(); a.werk.terug([a.bak.lijst()[0].id]);
        const { mee } = a.v.verschil(GRENS);
        if (komtAan) assert.equal(server.bewaar(mee).status, 200);
        a.v.zonderAntwoord(mee);
        a.fs.mkdir("/eigen"); a.fs.move(BESTAND, "/eigen/a.py"); a.werk.weg(["/projects/examples"]);
        assert.equal(server.bewaar(a.v.verschil(GRENS).mee, undefined, 0, server.rev(), true).status, 200);
        assert.ok(server.texten().has(tekst), `${komtAan}: het beginbestand is weg bij de server`);
    }
    // Wat er verder in die map staat en zelf niet mee kon, stond daar bij de server nooit. Een ander bestand op die plek wacht er dus niet op.
    const [, a] = apparaten(1);
    const nieuw = (tekst) => a.fs.write("/projects/examples/n.txt", tekst, { create: true });
    a.werk.weg(["/projects/examples"]); a.bewaar(); a.werk.terug([a.bak.lijst()[0].id]);
    nieuw("x".repeat(24577)); a.v.zonderAntwoord(a.v.verschil(GRENS).mee);
    a.fs.mkdir("/eigen"); a.fs.move("/projects/examples/n.txt", "/eigen/n.txt"); nieuw("goed");
    assert.ok(a.v.verschil(GRENS).mee.some((w) => w.content === "goed"), "een goed bestand wacht voor niets");
}
{
    // Een script zette een beginbestand op een plek waar niets bewaard wordt. Gaat de beginmap waar het uit komt daarna weg, of wordt die zelf een
    // bestand, dan zou het na herladen nergens meer zijn. Bij de server blijft de map dus zoals hij was.
    const MAP = "/projects/examples";
    for (const wordt of ["", "mijn notities"]) {
        const [server, a] = apparaten(1);
        const tekst = a.fs.read(`${MAP}/args_demo.py`).content;
        a.fs.mkdir("/eigen"); assert.ok(a.fs.move(`${MAP}/args_demo.py`, "/eigen/args_demo.py").ok);
        a.fs.remove(MAP, { recursive: true });
        if (wordt) a.fs.write(MAP, wordt, { create: true });
        a.zet("los.txt"); a.bewaar();
        assert.ok(server.texten().has(tekst), `${wordt || "weg"}: het beginbestand is weg bij de server`);
        assert.deepEqual(paden(server), ["~/los.txt"]);
        const { niet } = a.v.verschil(GRENS);
        assert.deepEqual([niet.get("/eigen/args_demo.py"), niet.get(MAP)], ["Files in this place are not saved. After a reload it is back in its old place.", wordt ? "It belongs to a change that cannot be saved." : undefined]);
        // Staat het ergens waar het wel kan, dan gaat alles alsnog mee.
        a.fs.move("/eigen/args_demo.py", "/projects/args.py"); a.bewaar();
        assert.deepEqual(paden(server), ["/projects/args.py", MAP, "~/los.txt"]);
    }
    // Deed een ander apparaat dat al, dan is er bij de server niets meer om op te wachten.
    const [server, a, b] = apparaten(2);
    a.fs.mkdir("/eigen"); a.fs.move(`${MAP}/args_demo.py`, "/eigen/args_demo.py");
    b.fs.remove(MAP, { recursive: true }); b.fs.write(MAP, "van b", { create: true }); b.bewaar(); a.kijk();
    a.fs.write(MAP, "van a"); a.bewaar();
    assert.deepEqual(server.lijst().map((r) => r.content), ["van a"]);
}
{
    // De VM is vol (duizend dingen) als je de versie van het andere apparaat kiest. Die past dan niet, en de jouwe is er in elk geval nog.
    const [, a, b] = apparaten(2);
    b.fs.write("/projects/reports/r.txt", "van b", { create: true }); b.bewaar();
    a.werk.weg(["/projects/reports"]); a.fs.write("/projects/reports", "mijn werk", { create: true });
    for (let i = 0; a.fs.write(`/projects/data/v${i}`, "", { create: true }).ok; i += 1);
    a.ververs(() => false);
    assert.ok(inApparaat(a.fs, a.bak).has("mijn werk"));
    assert.deepEqual(a.v.botsingen(), ["/projects/reports/r.txt"], "de vraag staat er nog");
    assert.equal(a.bak.lijst().length, 2, "jouw versie ligt nu naast de map die je zelf weggooide");
}
{
    // Je koos je eigen versie, en dat is bewaard. Daarna heeft het bestand uit de prullenbak er niets meer mee te maken.
    const [server, a, b] = apparaten(2);
    a.zet("p.txt", "een"); a.bewaar(); b.kijk();
    b.zet("p.txt", "van b"); b.bewaar(); a.zet("p.txt", "van a"); a.bewaar(() => true);
    a.werk.terug(a.bak.lijst().map((x) => x.id)); a.bewaar();
    a.zet("p (2).txt", "x".repeat(24577)); a.zet("p.txt", "nieuw werk"); a.bewaar();
    assert.ok(server.texten().has("nieuw werk"), "p.txt wacht op een ander bestand");
    assert.deepEqual([...a.v.verschil(GRENS).niet], [[a.thuis("p (2).txt"), "A saved file can be 24 KB at most."]]);
}
{
    // Waar iets bij de server staat, weet hij ook als dit apparaat het daar niet zelf neerzette: na het laden, en na een keuze voor de andere versie.
    // Gaat het dan naar een plek waar niets bewaard wordt, dan blijft het bij de server.
    const naarNergens = (x, naam) => {
        x.fs.mkdir("/eigen"); assert.ok(x.fs.move(plak(x.fs.homePath, naam), `/eigen/${naam}`).ok); x.bewaar();
        return x.v.verschil(GRENS).niet.get(`/eigen/${naam}`);
    };
    const [server, a, b] = apparaten(2);
    a.zet("a.txt", "werk"); a.zet("b.txt", "een"); a.bewaar(); b.kijk();
    assert.equal(naarNergens(maakApparaat(server, dobbel(9), GRENS), "a.txt"), "Files in this place are not saved. After a reload it is back in its old place.");
    b.zet("b.txt", "van b"); b.bewaar(); a.zet("b.txt", "van a"); a.ververs(() => false);
    assert.equal(naarNergens(a, "b.txt"), "Files in this place are not saved. After a reload it is back in its old place.");
    assert.deepEqual(["werk", "van b"].filter((t) => !server.texten().has(t)), [], "weg bij de server");
    // Gooide een ander apparaat een beginbestand weg, dan is het na herladen niet terug op zijn plek. Dat staat er dan ook niet.
    b.werk.weg([b.thuis("mission.txt")]); b.bewaar();
    assert.equal(naarNergens(a, "mission.txt"), "Files in this place are not saved. After a reload it is back in its old place.");
    a.ververs(() => true);
    assert.equal(a.v.verschil(GRENS).niet.get("/eigen/mission.txt"), "Files in this place are not saved.");
}
{
    // Een beginbestand staat alleen nog op een plek waar niets bewaard wordt, en op zijn oude plek kwam een map. Die wacht dan, met alles erin.
    const [server, a] = apparaten(1);
    a.fs.mkdir("/eigen"); a.fs.move(a.thuis("mission.txt"), "/eigen/mission.txt");
    a.fs.mkdir(a.thuis("mission.txt")); a.zet("mission.txt/in.txt"); a.zet("los.txt"); a.bewaar();
    assert.deepEqual([paden(server), a.v.verschil(GRENS).niet.get(a.thuis("mission.txt/in.txt"))], [["~/los.txt"], "It belongs to a change that cannot be saved."]);
    a.fs.move("/eigen/mission.txt", a.thuis("m.txt")); a.bewaar();
    assert.deepEqual(paden(server), ["~/los.txt", "~/m.txt", "~/mission.txt", "~/mission.txt/in.txt"]);
}
{
    // Iets is te groot, en wacht ook nog op een keuze van de speler. Dan staat er gewoon bij waarom het zelf niet kan.
    const [, a, b] = apparaten(2);
    a.zet("b.txt", "een"); a.bewaar(); b.kijk(); b.zet("c.txt", "van b"); b.bewaar();
    a.werk.hernoem(a.thuis("b.txt"), a.thuis("c.txt")); a.zet("b.txt", "x".repeat(24577));
    a.v.neemOver(b.server.lijst());
    assert.deepEqual([a.v.botsingen(), [...a.v.verschil(GRENS).niet]], [[a.thuis("c.txt")], [[a.thuis("b.txt"), "A saved file can be 24 KB at most."]]]);
}
{
    // Bijna vol, en misschien is dit het laatste verzoek. Wat plek geeft gaat dan voor, ook als het later in de lijst staat, en wat er al stond gaat
    // voor iets nieuws.
    const krap = { ...GRENS, bytes: 200 };
    for (const [was, wordt, nieuw, mee] of [[180, 10, 150, ["/downloads/a.txt", "~/b.txt"]], [100, 190, 80, ["~/b.txt"]]]) {
        const [, a] = apparaten(1, krap);
        a.zet("b.txt", "b".repeat(was)); a.bewaar();
        a.zet("b.txt", "b".repeat(wordt)); a.fs.write("/downloads/a.txt", "a".repeat(nieuw), { create: true });
        assert.deepEqual(a.v.verschil(krap).mee.map((w) => w.path), mee);
    }
}
{
    // Zonder antwoord weet niemand wat er aankwam. Is er weinig ruimte om op te ruimen, dan gaat het laatste voor, en iets uit de prullenbak gaat in
    // zijn geheel mee of niet.
    const [, a] = apparaten(1);
    const kwijt = () => a.v.zonderAntwoord(a.v.verschil(GRENS).mee);
    const [groot, kaal] = [(mee) => JSON.stringify(mee).length, () => a.v.verschil(GRENS, 0).mee];
    const erbij = (ruimte) => a.v.verschil(GRENS, groot(kaal()) + ruimte).mee.slice(kaal().length).map((w) => w.path.replace(/^trash\/[a-z0-9]{8}/, "trash/*"));
    a.zet("a.txt"); kwijt();
    for (const [van, naar] of ["ab", "bc"]) { a.werk.hernoem(a.thuis(`${van}.txt`), a.thuis(`${naar}.txt`)); kwijt(); }
    assert.deepEqual([erbij(0), erbij(60), erbij(100)], [[], ["~/b.txt"], ["~/b.txt", "~/a.txt"]]);
    a.fs.mkdir(a.thuis("map")); a.zet("map/x.txt"); a.zet("map/y.txt"); a.werk.weg([a.thuis("map")]); kwijt();
    a.werk.terug([a.bak.lijst()[0].id]);
    assert.deepEqual([erbij(120), erbij(200)], [[], ["trash/*", "trash/*/x.txt", "trash/*/y.txt"]]);
}
{
    // Na herladen zijn de datums zoals ze waren: hernoemen is geen wijziging, en een beginmap lijkt niet ineens van vandaag.
    const [server, a] = apparaten(1);
    a.zet("Documents/a.txt"); a.fs.get(a.thuis("Documents/a.txt")).modifiedAt = Date.UTC(2026, 11, 20);
    a.werk.weg([a.thuis("mission.txt")]); a.werk.hernoem(a.thuis("Documents/a.txt"), a.thuis("Documents/b.txt")); a.bewaar();
    const vers = maakApparaat(server, dobbel(1), GRENS);
    const op = (p) => vers.fs.get(plak(vers.fs.homePath, p)).modifiedAt;
    assert.deepEqual([op("Documents/b.txt"), op("Documents"), op("Desktop"), vers.fs.get(vers.fs.homePath).modifiedAt], [Date.UTC(2026, 11, 20), Date.UTC(2026, 11, 20), Date.UTC(2026, 11, 1, 12), Date.UTC(2026, 11, 1, 12)]);
}
for (const naam of ["bucky.py", "Sys", "__init__.py", "a/b", " a", "a ", ".", "..", "...", "é"]) assert.ok(naamRegel(naam), naam);
console.log(`opslag: ${REEKSEN} reeksen goed, ${botsingen} keuzes bij een botsing, ${Date.now() - begin} ms`);
