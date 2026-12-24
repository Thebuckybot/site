/**
 * De opslag over een slecht netwerk nagespeeld: de echte vm/shell/opslag.js, met een klok die wij vooruitzetten, en verzoeken en antwoorden
 * die laat, door elkaar, dubbel of nooit aankomen. Wat er uitgerekend wordt staat in opslag_sim.mjs.
 *
 *   node vm/tests/opslag_net_sim.mjs [reeksen] [eerste]
 *
 * Wat waar moet blijven:
 *   1. op een apparaat verandert er niets vanzelf, en komt er nooit een vraag over een botsing;
 *   2. met twee apparaten verdwijnt er nooit iets dat nog niet bewaard was, tenzij de speler dat zelf koos;
 *   3. zodra het rustig is staat er "Saved.", en toont een nieuw geladen VM precies hetzelfde, op elk apparaat;
 *   4. vraagt de browser niets bij het sluiten, dan is er ook niets weg. Met een tweede apparaat erbij staat alles dan nog ergens, ook als ze
 *      net hetzelfde bestand veranderden, er een verzoek onderweg was of er nog een vraag openstond. Sluit de speler toch, dan is hooguit weg wat
 *      met een reden alleen in deze tab stond. Een tekst die de server weigert mag weg, en alleen die;
 *   5. is het rustig, dan ligt er niets meer dat nog weg moet, ook niet zonder dat de speler iets doet;
 *   6. geen tekst is ineens nergens meer, niet bij de server en niet op een apparaat, tenzij de speler hem zelf overschreef of wiste.
 */
import assert from "node:assert/strict";
import { createEventBus } from "../core/eventBus.js";
import { maakBestanden } from "../shell/seed.js";
import { maakKluis, maakOpslag } from "../shell/opslag.js";
import { padFout } from "../shell/vergelijk.js";
import { maakHandelingen } from "../shell/handelingen.js";
import { maakPrullenbak } from "../shell/prullenbak.js";
import { BEGINTEKSTEN, GRENS, HALF, alleBestanden, boom, dobbel, inApparaat, inKnoop, isHeel, maakServer, maakSpeler } from "./opslag_hulp.mjs";

/* ---------- de klok: niets wacht echt ---------- */
let nu = 1e12;
let nummer = 0;
let agenda = [];
let tikken = 0;
function zet(op, doe, extra = {}) {
    nummer += 1;
    agenda.push({ op, nr: nummer, doe, ...extra });
    return nummer;
}
globalThis.setTimeout = (doe, ms = 0) => zet(nu + Math.max(0, ms), doe);
globalThis.clearTimeout = (nr) => { agenda = agenda.filter((a) => a.nr !== nr); };
Date.now = () => nu;
/** Alles wat een gebeurtenis in gang zette en op niets hoeft te wachten: dat doet de browser af voor er een klok afgaat. */
const meteen = () => new Promise((klaar) => { setImmediate(klaar); });
/** Het eerste dat aan de beurt is, en daarna alle beloftes die daardoor klaar zijn. */
async function tik() {
    assert.ok((tikken += 1) < 5000, "het komt niet tot rust");
    const a = agenda.reduce((x, y) => (y.op < x.op || (y.op === x.op && y.nr < x.nr) ? y : x));
    agenda.splice(agenda.indexOf(a), 1);
    nu = Math.max(nu, a.op);
    a.doe();
    await meteen();
}

/* ---------- het netwerk ---------- */
let net;
function maakNet(server, d, verlies) {
    const historie = new Map();
    const instellingen = {};
    const traag = () => { const k = d.kans(); return k < 0.8 ? 20 + d.kans() * 280 : k < 0.95 ? 1000 + d.kans() * 3000 : 6000 + d.kans() * 6000; };
    const gebruik = () => ({ files: 0, folders: 0, bytes: 0 });
    function antwoord(methode, pad, lichaam) {
        if (pad === "storage") return [200, { saving: methode === "PUT", weg: methode === "DELETE" && server.wis() }];
        if (pad === "settings") return [200, { v: 1, saving: true, s: Object.assign(instellingen, lichaam?.set) }];
        if (methode === "GET") return [200, { rev: server.rev(), files: server.lijst(), used: gebruik(), limits: server.grens }];
        const r = server.bewaar(lichaam.changes, lichaam.tab, lichaam.nr, lichaam.rev, lichaam.leaving);
        tel.ernaast += Object.keys(r.beside || {}).length;
        if (r.status === 400) return [400, r.path ? { error: "Only text can be saved.", code: "not_text", path: r.path } : { error: "Send 1 to 1360 changes.", code: "bad_request" }];
        if (r.status !== 200) return [r.status, r.status === 409 ? { error: "This changed on another device.", code: "conflict" } : { error: "Full.", code: "storage_full", limit: "files" }];
        for (const w of lichaam.changes) for (const p of r.refused?.[w.path] ? [] : [w.path, r.beside?.[w.path]]) if (p) historie.set(p, (historie.get(p) || new Set()).add(w.kind === "text" ? w.content : w.kind));
        return [200, { rev: r.rev, used: gebruik(), ...(r.beside && { beside: r.beside }), ...(r.refused && { refused: r.refused }) }];
    }
    return { historie, instellingen, verlies, dicht: new Set(), los: 0, vlug: false, traag(_methode, _kant) { return this.vlug ? 5 : traag(); }, antwoord, d };
}
globalThis.fetch = (url, { method = "GET", body, signal, keepalive = false } = {}) => new Promise((geef, weiger) => {
    const [, pad] = new URL(url).pathname.split("/api/vm/");
    const [netwerk, wie] = [net, new URL(url).searchParams.get("user_id")];
    const weg = () => netwerk.dicht.has(wie);
    if (weg()) return;
    const lichaam = body && JSON.parse(new TextDecoder().decode(body));
    const pech = () => !net.vlug && net.d.kans() < net.verlies;
    // Wat de tab mag overleven, is bij elkaar hooguit 64 KB. Wat er niet bij past, weigert de browser meteen.
    if (keepalive && (netwerk.los += body.length) > 65536) { netwerk.los -= body.length; return void weiger(new TypeError("Failed to fetch")); }
    signal.addEventListener("abort", () => weiger(new Error("te laat")));
    if (pech()) return void ((netwerk.los -= keepalive ? body.length : 0), net.d.kans() < 0.5 && zet(nu + net.traag(method, "heen"), () => weiger(new Error("geen verbinding"))));
    zet(nu + net.traag(method, "heen"), () => {
        if (keepalive) netwerk.los -= body.length;
        if (weg() && !keepalive) return;
        const [status, inhoud] = pech() ? [503, {}] : net.antwoord(method, pad, lichaam);
        const kopie = JSON.parse(JSON.stringify(inhoud));
        if (!pech()) zet(nu + net.traag(method, "terug"), () => !weg() && geef({ ok: status < 300, status, json: async () => kopie }));
    }, { heen: true, keepalive });
});

/* ---------- een apparaat ---------- */
let teller = 0;
const meldingen = [];
async function laad(d, naam, gewist, { mag = true, overal = false, half = false } = {}) {
    tikken = 0;
    const kluis = maakKluis({ id: naam });
    let bewaard;
    net.vlug = true;
    kluis.haal().then((v) => { bewaard = v; });
    while (bewaard === undefined) await tik();
    net.vlug = false;
    const luistert = [];
    const doel = { addEventListener: (soort, fn) => luistert.push([soort, fn]), removeEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, visibilityState: "visible" };
    globalThis.window = globalThis.document = doel;
    const bus = createEventBus();
    const fs = maakBestanden("operator", bus);
    const bak = maakPrullenbak(bus);
    const opslag = maakOpslag({ fs, bak, bus, kluis, bewaard: { ...bewaard, mag }, meld: (tekst) => meldingen.push(tekst), geweigerd: () => assert.fail("de server kent deze speler gewoon") });
    const gebeurt = (soort) => {
        globalThis.window = globalThis.document = doel;
        for (const [s, fn] of luistert) if (s === soort) fn();
    };
    const dit = {
        naam, fs, bak, opslag, gebeurt, anders: false, boom: () => boom(fs, bak), werk: maakHandelingen(fs, bak),
        stap: maakSpeler(fs, bak, d, () => (d.kans() < 0.3 ? `tekst ${Math.floor(d.kans() * 4)}` : `${half && d.kans() < 0.15 ? HALF : "uniek"} ${teller += 1}`), { gewist, bus, overal }),
        zicht(aan) { doel.visibilityState = aan ? "visible" : "hidden"; gebeurt("visibilitychange"); },
        verborgen: () => doel.visibilityState === "hidden",
        /** Even naar een andere tab en weer terug. */
        async even() { for (const aan of [false, true]) { dit.zicht(aan); await meteen(); } }
    };
    for (const soort of ["fs:node-created", "fs:node-updated", "fs:node-deleted", "os:trash"]) bus.on(soort, () => { dit.anders = true; });
    return dit;
}
/** De tab is weg. Kleine verzoeken lopen door, en niemand leest het antwoord. Tussen twee berichten van de browser door loopt de pagina gewoon door. */
async function sluitTab(x, eerst) {
    for (const wat of eerst) {
        if (wat === "hidden") x.zicht(false); else x.gebeurt(wat);
        await meteen();
    }
    net.dicht.add(x.naam);
}
const alsMap = (regels) => new Map(regels.map((r) => { const i = r.endsWith("/") ? r.length - 1 : r.search(/ [x-] "/); return [r.slice(0, i), r.slice(i + 1)]; }));
/** Staat er iets dieper dan bewaard kan worden? Dat blijft in de tab, met de reden erbij, en staat na herladen dus ergens anders. */
const teDiep = (x) => x.opslag.regel().startsWith("Saved, except") || [...alsMap(x.boom()).keys()].some((pad) => padFout(pad.replace(x.fs.homePath, "~"))?.startsWith("Folders can be"));

/** Elke tekst waar in deze VM bij staat dat hij alleen hier is, met de reden. */
const alleenHier = (x) => new Set([
    ...alleBestanden(x.fs).filter((p) => x.opslag.reden(p)).map((p) => x.fs.read(p).content),
    ...x.bak.lijst().filter(({ id }) => x.opslag.reden(`trash/${id}`)).flatMap(({ knoop }) => inKnoop(knoop))
]);

const REEKSEN = Number(process.argv[2] || 100);
const EERSTE = Number(process.argv[3] || 1);
const tel = { keuzes: 0, vragen: 0, sluiten: 0, open: 0, ernaast: 0 };
const begin = performance.now();
for (let zaad = EERSTE; zaad < EERSTE + REEKSEN; zaad += 1) {
    const d = dobbel(zaad);
    const alleen = zaad % 2 === 0;
    const gewist = new Set();
    const server = maakServer(GRENS, (tekst) => assert.ok(gewist.has(tekst) || (!alleen && BEGINTEKSTEN.has(tekst)), `na een stapel nergens meer bij de server: ${JSON.stringify(tekst)}`));
    const sluit = zaad % 4 < 2;                        // dan gaat er onderweg niets verloren: dat is de belofte die we nakijken
    // Met scripts die iets neerzetten waar niets bewaard wordt, en met teksten die de server weigert.
    const anders = { overal: zaad % 10 < 2, half: zaad % 14 < 4 };
    agenda = [];
    net = maakNet(server, d, sluit ? 0 : [0, 0.04, 0.15][zaad % 3]);
    try {
        const allen = [await laad(d, "a", gewist, anders)];
        if (!alleen) allen.push(await laad(d, "b", gewist, anders));
        const kies = (x) => { tel.keuzes += 1; x.opslag.losOp(d.kans() < 0.5); };
        /** Een handeling van de speler; `na` onthoudt hoe het er daarna uitziet. */
        const speler = (x, doe) => { doe(); x.na = x.boom(); x.teksten = inApparaat(x.fs, x.bak); x.anders = false; };
        for (const x of allen) speler(x, () => {});
        /** Er gebeurde iets zonder de speler. */
        function kijkNa(alles = false) {
            for (const x of allen) {
                if (alleen) assert.deepEqual(x.opslag.botsingen(), [], "een botsing met jezelf");
                if (!x.anders && !alles) continue;
                x.anders = false;
                const is = x.boom();
                if (alleen) {
                    assert.deepEqual(is, x.na, "er veranderde iets vanzelf");
                } else {
                    const [heeft, daar] = [inApparaat(x.fs, x.bak), server.texten()];
                    for (const t of x.teksten) assert.ok(heeft.has(t) || daar.has(t) || gewist.has(t) || BEGINTEKSTEN.has(t), `nergens meer: ${JSON.stringify(t)}`);
                    x.teksten = heeft;
                    const [was, wordt] = [alsMap(x.na), alsMap(is)];
                    for (const [pad, inhoud] of was) {
                        if (wordt.get(pad) === inhoud || pad.startsWith("/system")) continue;
                        const kort = pad.replace(x.fs.homePath, "~");
                        const tekst = inhoud && !inhoud.startsWith("-> ") && JSON.parse(inhoud.slice(2));
                        // Of het ligt er nu naast, zelf of met de map eromheen, met een nummer erachter: dan was er niemand om te kiezen.
                        const ernaast = [...wordt].some(([p, i]) => i === inhoud && / \(\d+\)(\.[^./]*)?(\/|$)/.test(p) && was.get(p) !== i);
                        assert.ok(!inhoud || !/^(tekst|uniek|half|was een map|x$)/.test(tekst) || net.historie.get(kort)?.has(tekst) || ernaast, `onbewaard werk weg op ${x.naam}: ${pad} (${tekst})`);
                    }
                    x.na = is;
                }
            }
        }
        for (let i = 0, wanneer = nu; i < 45; i += 1) {
            wanneer += d.kans() < 0.75 ? d.kans() * 900 : d.kans() * 70000;
            zet(wanneer, () => {
                const x = d.uit(allen);
                if (x.verborgen()) x.zicht(true);
                else if (d.kans() < 0.12) {
                    if (d.kans() < 0.3) x.gebeurt("pagehide");      // naar een andere pagina, en straks met de terugknop weer hierheen
                    x.zicht(false);
                }
                else if (x.opslag.botsingen().length && d.kans() < 0.5) speler(x, () => kies(x));
                else speler(x, x.stap);
            }, { speler: true });
        }
        while (agenda.some((a) => a.speler)) { await tik(); kijkNa(); }
        kijkNa(true);

        if (sluit) {
            const x = d.uit(allen);
            if (x.verborgen()) x.zicht(true);
            if (!alleen && d.kans() < 0.4) {
                // Een vraag die openstaat op het moment van sluiten komt uit zichzelf bijna niet voor. Daarom schrijven ze hier allebei in hetzelfde.
                const ander = allen.find((y) => y !== x);
                if (ander.verborgen()) ander.zicht(true);
                const pad = d.uit(alleBestanden(ander.fs));
                for (const y of [ander, x]) {
                    speler(y, () => { if (y.fs.exists(pad) && !y.fs.isDir(pad)) gewist.add(y.fs.read(pad).content); y.fs.write(pad, `uniek ${teller += 1}`, { create: true }); });
                    while (agenda.length) { await tik(); kijkNa(); }
                }
            }
            speler(x, x.stap);
            for (let n = Math.floor(d.kans() * 4); n > 0 && agenda.length; n -= 1) { await tik(); kijkNa(); }
            if (d.kans() < 0.5) speler(x, x.stap);
            tel.sluiten += 1;
            const [open, vraagt] = [x.opslag.botsingen().length > 0, x.opslag.mist()];
            tel.vragen += Number(vraagt && !open);
            tel.open += Number(open);
            const laatste = x.boom();
            await sluitTab(x, d.uit([["pagehide", "hidden"], ["hidden", "pagehide"]]));
            const erop = inApparaat(x.fs, x.bak);
            net.vlug = true;
            while (agenda.length) await tik();
            const vers = await laad(d, "vers");
            const erna = new Set([vers, ...allen.filter((y) => y !== x)].flatMap((y) => [...inApparaat(y.fs, y.bak)]));
            const hier = alleenHier(x);
            assert.ok(vraagt || !hier.size, `alleen in deze tab, en de browser vroeg niets: ${JSON.stringify([...hier])}`);
            for (const t of erop) assert.ok(erna.has(t) || gewist.has(t) || BEGINTEKSTEN.has(t) || hier.has(t) || !isHeel(t), `na het sluiten nergens meer: ${JSON.stringify(t)}`);
            if (alleen && !hier.size && [...erop].every(isHeel)) assert.deepEqual(vers.boom(), laatste, "zonder vraag gesloten, en toch werk weg");
            continue;
        }
        // Iedereen is klaar en het netwerk doet het weer.
        net.vlug = true;
        const rustig = () => { for (const x of allen) assert.ok(x.opslag.botsingen().length || !x.opslag.rest() || x.opslag.regel().startsWith("Saved, except"), `er blijft iets liggen op ${x.naam}, met de regel "${x.opslag.regel()}"`); };
        for (let ronde = 0; ronde < 6; ronde += 1) {
            for (const x of allen) if (x.opslag.botsingen().length) speler(x, () => kies(x));
            while (agenda.length) { await tik(); kijkNa(); }
            rustig();
            nu += 61000;                               // lang genoeg weg om bij terugkomst weer te kijken wat er staat
            for (const x of allen) await x.even();
            while (agenda.length) { await tik(); kijkNa(); }
            rustig();
        }
        if (server.lijst().length > 90 || allen.some(teDiep)) continue;     // vol of te diep: dan blijft er met reden iets achter
        const vers = await laad(d, "vers");
        for (const x of allen) {
            assert.equal(x.opslag.regel(), "Saved.", `${x.naam} is niet klaar`);
            assert.deepEqual(x.boom(), vers.boom(), `na herladen staat er iets anders dan op ${x.naam}`);
        }
    } catch (e) {
        console.error(`reeks ${zaad}:`);
        throw e;
    }
}

/* ---------- losse gevallen ---------- */
/** Twee apparaten op een snel netwerk. `kijk`: de tab komt weer in beeld. */
async function tweeApparaten(grens) {
    const d = dobbel(1);
    const server = maakServer({ ...GRENS, ...grens });
    agenda = [];
    net = maakNet(server, d, 0);
    const [a, b] = [await laad(d, "a"), await laad(d, "b")];
    net.vlug = true;
    const rust = async () => { while (agenda.length) await tik(); };
    return {
        a, b, rust,
        thuis: (naam) => `${a.fs.homePath}/${naam}`,
        zet: (x, naam, tekst = naam) => x.fs.write(`${x.fs.homePath}/${naam}`, tekst, { create: true }),
        async kijk(x) { nu += 61000; await x.even(); await rust(); },
        /** De tab gaat dicht. Wat al onderweg is komt aan, en niemand leest het antwoord. */
        async dicht(x, eerst = ["pagehide", "hidden"]) { await sluitTab(x, eerst); await rust(); },
        staat: () => server.lijst().map((w) => w.path).sort().join(),
        texten: () => server.lijst().filter((w) => w.kind === "text").map((w) => [w.path.replace(/^trash\/.*/, "trash"), w.content]).sort()
    };
}
{
    // Een open vraag die het andere apparaat zelf oplost: wat daarop wachtte gaat alsnog mee. Dit apparaat hoort dat omdat iets anders botst.
    const { a, b, rust, zet, kijk, staat } = await tweeApparaten({});
    a.fs.mkdir(`${a.fs.homePath}/map`); zet(a, "map/x.txt"); await rust(); await kijk(b);
    zet(b, "map/x.txt", "van b"); await rust();
    a.fs.remove(`${a.fs.homePath}/map`, { recursive: true }); zet(a, "map", "nu een bestand"); await rust();
    assert.equal(a.opslag.botsingen().length, 1);
    assert.equal(a.opslag.regel(), "Waiting for your choice.");
    b.fs.remove(`${b.fs.homePath}/map/x.txt`); zet(b, "ook.txt", "hetzelfde"); await rust();
    zet(a, "ook.txt", "hetzelfde"); await rust();
    assert.deepEqual([a.opslag.botsingen(), a.opslag.regel(), staat()], [[], "Saved.", "~/map,~/ook.txt"]);
    await kijk(b);
    assert.equal(b.fs.read(`${b.fs.homePath}/map`).content, "nu een bestand");
}
{
    // Op de plek van een beginbestand staat hier een map. Een ander apparaat gooit de map daarboven weg, of zet het beginbestand terug, net voor
    // hier iets in die map komt. Dat is dan al bewaard, en blijft dus staan, op alle twee.
    const MAP = "/projects/examples";
    const IN = `${MAP}/args_demo.py`;
    for (const terug of [false, true]) {
        const { a, b, rust, kijk, texten } = await tweeApparaten({});
        const begin = a.fs.read(IN).content;
        a.fs.remove(IN); a.fs.mkdir(IN); await rust(); await kijk(b);
        assert.equal(b.fs.isDir(IN), true);
        if (terug) { b.fs.remove(IN, { recursive: true }); b.fs.write(IN, begin, { create: true }); } else b.fs.remove(MAP, { recursive: true });
        await rust();
        a.fs.write(`${IN}/werk.txt`, "werk", { create: true }); await rust();
        for (let i = 0; i < 3; i += 1) for (const x of [a, b]) { await kijk(x); assert.deepEqual(x.opslag.botsingen(), [], "hier valt niets te kiezen"); }
        assert.deepEqual(texten(), [[`${IN}/werk.txt`, "werk"]], `terug: ${terug}`);
        for (const x of [a, b]) {
            assert.deepEqual([x.opslag.botsingen(), x.opslag.regel(), x.fs.read(`${IN}/werk.txt`).content], [[], "Saved.", "werk"], `${x.naam}, terug: ${terug}`);
            assert.equal(x.fs.exists(`${MAP}/leaks_demo.py`), terug, `${x.naam}, terug: ${terug}`);
        }
    }
}
{
    // Een map waar de VM mee begint ging weg, en kwam leeg terug. Een apparaat dat dat laat hoort, zet er niet alles weer in.
    const { a, b, rust, kijk, staat } = await tweeApparaten({});
    a.fs.remove("/projects/examples", { recursive: true }); await rust(); await kijk(b);
    assert.equal(b.fs.exists("/projects/examples"), false);
    a.fs.mkdir("/projects/examples"); a.fs.write("/projects/examples/eigen.txt", "van mij", { create: true }); await rust();
    const was = staat();
    await kijk(b); await kijk(a);
    for (const x of [a, b]) assert.deepEqual(x.fs.list("/projects/examples").map((k) => k.name), ["eigen.txt"], x.naam);
    assert.equal(staat(), was);
}
{
    // Weggooien, en terugzetten of verder typen terwijl dat nog onderweg is. Ook wie dan sluit, vindt het straks terug zoals het was. Welk van
    // de twee verzoeken het eerst aankomt maakt niet uit.
    for (const daarna of ["terug", "anders", null]) {
        for (const eerst of [[20, 60], [60, 20]]) {
            const { a, rust, zet, texten, dicht } = await tweeApparaten({});
            zet(a, "a.txt"); zet(a, "b.txt"); await rust();
            assert.equal(a.opslag.mist(), false);
            const heen = [...eerst];
            net.traag = (_methode, kant) => (kant === "heen" && heen.length ? heen.shift() : 5);
            a.fs.remove(`${a.fs.homePath}/a.txt`); zet(a, "b.txt", "twee");
            while (!agenda.some((x) => x.heen)) await tik();
            if (daarna) { zet(a, "a.txt", daarna === "terug" ? "a.txt" : "iets nieuws"); zet(a, "b.txt", "drie"); }
            assert.equal(a.opslag.mist(), false, "alles gaat nog mee, dus er valt niets te vragen");
            await dicht(a);
            assert.deepEqual(texten(), !daarna ? [["~/b.txt", "twee"]] : [["~/a.txt", daarna === "terug" ? "a.txt" : "iets nieuws"], ["~/b.txt", "drie"]], `${daarna}, ${eerst}`);
        }
    }
}
{
    // Wat er samen niet in past, laat de browser vallen zodra de tab weg is. Dan vraagt hij het dus wel.
    const { a, rust, zet } = await tweeApparaten({});
    for (const n of ["1", "2", "3"]) zet(a, `${n}.txt`, n.repeat(11000));
    assert.equal(a.opslag.mist(), false);
    while (!agenda.some((x) => x.heen)) await tik();
    assert.equal(a.opslag.mist(), true);
    await rust();
    assert.deepEqual([a.opslag.mist(), a.opslag.regel()], [false, "Saved."]);
}
{
    // Een lijst die terugkomt terwijl er iets onderweg is, kan dat al bevatten. Dat is geen ander apparaat.
    const { a, rust, zet: maak } = await tweeApparaten({});
    maak(a, "a.txt", "een"); await rust();
    net.traag = (methode, kant) => ({ GET: { heen: 100, terug: 10 }, POST: { heen: 20, terug: 500 } })[methode][kant];
    nu += 61000; await a.even();                                   // vraagt een lijst op
    maak(a, "a.txt", "twee");                                      // gaat na 50 ms weg, en is er eerder dan de lijst gelezen wordt
    zet(nu + 105, () => maak(a, "a.txt", "drie"));
    while (agenda.length) { await tik(); assert.deepEqual(a.opslag.botsingen(), [], "een botsing met jezelf"); }
    assert.deepEqual([a.opslag.regel(), a.fs.read(`${a.fs.homePath}/a.txt`).content], ["Saved.", "drie"]);
}
{
    // Je telefoon bewaarde net iets, en deze tab weet dat nog niet. Een nieuw bestand maken en meteen sluiten kost dan ook niets.
    const { a, b, rust, zet, staat, dicht } = await tweeApparaten({});
    zet(b, "telefoon.txt"); await rust();
    zet(a, "laptop.txt");
    assert.equal(a.opslag.mist(), false);
    await dicht(a);
    assert.equal(staat(), "~/laptop.txt,~/telefoon.txt");
}
{
    // Terug in deze tab terwijl het laatste nog onderweg is. Zodra dat klaar is, kijkt hij alsnog wat er elders gebeurde.
    const { a, b, rust, zet, kijk } = await tweeApparaten({});
    zet(b, "telefoon.txt"); await rust();
    zet(a, "laptop.txt"); await kijk(a);
    assert.equal(a.fs.exists(`${a.fs.homePath}/telefoon.txt`), true);
}
{
    // Naar een andere app op een telefoon, terwijl er al veel onderweg is. Samen is dat te veel voor de browser, dus dan gaat het na elkaar. De
    // klok staat dan al stil.
    const { a, zet, texten } = await tweeApparaten({});
    for (const n of ["1", "2"]) zet(a, `${n}.txt`, n.repeat(16000));
    while (!agenda.some((x) => x.heen)) await tik();
    zet(a, "3.txt", "3".repeat(8000));
    a.zicht(false); await meteen();
    agenda = agenda.filter((x) => x.heen);
    while (agenda.length) await tik();
    assert.deepEqual(texten().map(([p]) => p), ["~/1.txt", "~/2.txt", "~/3.txt"]);
}
{
    // En is het hetzelfde bestand, dan kan niemand meer kiezen: de tab is weg. Allebei blijven ze dan staan, naast elkaar. Ook als het verzoek
    // al onderweg was toen de tab dichtging, en ook op een telefoon, waar de pagina eerst uit beeld gaat.
    for (const onderweg of [false, true]) {
        for (const eerst of [["pagehide", "hidden"], ["hidden", "pagehide"], []]) {
            const { a, b, rust, zet, kijk, texten, dicht } = await tweeApparaten({});
            zet(a, "a.txt", "een"); zet(a, "b.txt"); await rust(); await kijk(b);
            zet(b, "a.txt", "van b"); await rust();
            zet(a, "a.txt", "van a"); zet(a, "c.txt"); a.fs.remove(`${a.fs.homePath}/b.txt`);
            if (onderweg) while (!agenda.some((x) => x.heen)) await tik();
            assert.equal(a.opslag.mist(), false, "er gaat niets verloren, dus er valt niets te vragen");
            if (!eerst.length) { a.zicht(false); await meteen(); await rust(); }      // een telefoon zet hem pas na een paar tellen stil, en meldt dat niet
            await dicht(a, eerst);
            assert.deepEqual(texten(), [["~/a (2).txt", "van a"], ["~/a.txt", "van b"], ["~/c.txt", "c.txt"]], `${eerst}, onderweg: ${onderweg}`);
        }
    }
}
{
    // Is er niets gebotst, dan komt er ook niets bij: het tweede verzoek zegt hetzelfde als het eerste.
    const { a, rust, zet, texten, dicht } = await tweeApparaten({});
    zet(a, "a.txt", "een"); await rust();
    zet(a, "a.txt", "twee"); zet(a, "map.txt");
    while (!agenda.some((x) => x.heen)) await tik();
    await dicht(a);
    assert.deepEqual(texten(), [["~/a.txt", "twee"], ["~/map.txt", "map.txt"]]);
}
{
    // De tab ging alleen uit beeld, en komt terug. Er is dan niets meer te kiezen, en er staat waar jouw versie is.
    const { a, b, rust, zet, kijk, texten } = await tweeApparaten({});
    zet(a, "a.txt", "een"); await rust(); await kijk(b);
    zet(b, "a.txt", "van b"); await rust();
    zet(a, "a.txt", "van a"); a.zicht(false); await meteen(); await rust(); a.zicht(true); await rust();
    assert.deepEqual([a.opslag.botsingen(), a.opslag.regel()], [[], "Saved."]);
    assert.equal(meldingen.at(-1), "a.txt changed on another device too. Your version is a (2).txt.");
    await kijk(b);
    for (const x of [a, b]) assert.deepEqual(["a.txt", "a (2).txt"].map((n) => x.fs.read(`${x.fs.homePath}/${n}`).content), ["van b", "van a"], x.naam);
    assert.deepEqual(texten(), [["~/a (2).txt", "van a"], ["~/a.txt", "van b"]]);
}
{
    // Een script werkt door in een tab die uit beeld is. Ook wat dat bewaart, botst zonder vraag: de tab kan elk moment weg zijn.
    const { a, b, rust, zet, kijk, texten } = await tweeApparaten({});
    zet(a, "a.txt", "een"); await rust(); await kijk(b);
    a.zicht(false); await rust();
    zet(b, "a.txt", "van b"); await rust();
    zet(a, "a.txt", "van het script"); await rust();
    assert.deepEqual([a.opslag.botsingen(), texten()], [[], [["~/a (2).txt", "van het script"], ["~/a.txt", "van b"]]]);
}
{
    // Er stond nog een vraag open toen de tab dichtging, of toen een telefoon hem weggooide zonder iets te zeggen. Wie niet kiest, houdt ze
    // allebei, ook als de opslag vol is.
    for (const files of [100, 1]) {
        for (const eerst of [["pagehide", "hidden"], ["hidden"]]) {
            const { a, b, rust, zet, kijk, texten, dicht } = await tweeApparaten({ files });
            zet(a, "a.txt", "een"); await rust(); await kijk(b);
            zet(b, "a.txt", "van b"); await rust(); zet(a, "a.txt", "van a"); await rust();
            assert.deepEqual([a.opslag.botsingen().length, a.opslag.mist()], [1, true]);
            await dicht(a, eerst);
            assert.deepEqual(texten(), [["~/a (2).txt", "van a"], ["~/a.txt", "van b"]], `${files}, ${eerst}`);
        }
    }
}
{
    // Wat door de grens alleen in deze tab staat, komt er door even naar een andere tab te gaan niet alsnog bij.
    const { a, rust, zet, texten } = await tweeApparaten({ files: 1 });
    zet(a, "1.txt"); zet(a, "2.txt"); await rust();
    a.zicht(false); await meteen(); await rust(); a.zicht(true); await rust();
    assert.deepEqual([texten().length, a.opslag.regel(), a.opslag.mist()], [1, "Saved, except 1 item.", true]);
}
{
    // Het andere apparaat maakte de opslag vol, en deze tab weet dat niet. Bij het sluiten mag het dan een keer over de grens.
    const { a, b, rust, zet, texten, dicht } = await tweeApparaten({ files: 2 });
    zet(b, "1.txt"); zet(b, "2.txt"); await rust();
    zet(a, "3.txt");
    assert.equal(a.opslag.mist(), false);
    await dicht(a);
    assert.deepEqual(texten().map(([p]) => p), ["~/1.txt", "~/2.txt", "~/3.txt"]);
}
{
    // Bewaren staat stil omdat dit account niet meer 16+ is. Wat je dan nog verandert staat alleen in deze tab, dus sluiten en uitloggen vragen het.
    const d = dobbel(1);
    agenda = [];
    net = maakNet(maakServer(GRENS), d, 0);
    const a = await laad(d, "a", undefined, { mag: false });
    assert.deepEqual([a.opslag.stand(), a.opslag.mist(), a.opslag.rest()], ["pauze", false, false]);
    a.fs.write(`${a.fs.homePath}/a.txt`, "x", { create: true });
    assert.deepEqual([a.opslag.mist(), a.opslag.rest()], [true, true]);
}
{
    // Een verzoek blijft hangen, de browser geeft het op, en de speler gooit het bestand weer weg. Komt het eerste dan alsnog aan, dan is
    // het te laat en verandert er niets meer.
    const { a, rust, zet: maak, staat } = await tweeApparaten({});
    const heen = [9000];
    net.traag = (methode, kant) => (methode === "POST" && kant === "heen" && heen.length ? heen.pop() : 5);
    maak(a, "a.txt");
    zet(nu + 8100, () => { a.fs.remove(`${a.fs.homePath}/a.txt`); a.zicht(false); });
    await rust();
    assert.deepEqual([staat(), a.opslag.regel()], ["", "Saved."]);
}
{
    // Even naar een andere tab terwijl er nog een verzoek liep. Het laatste verzoek van toen komt pas aan als je alweer terug bent en de lijst van
    // daarvoor hebt gezien. Ook dat is geen ander apparaat.
    const { a, rust, zet: maak, texten } = await tweeApparaten({});
    maak(a, "a.txt", "een"); await rust(); nu += 61000;
    const post = { heen: [5, 9000], terug: [3000] };
    net.traag = (methode, kant) => (methode === "POST" && post[kant].length ? post[kant].shift() : 5);
    maak(a, "a.txt", "twee");
    while (post.terug.length) await tik();                         // staat bij de server, en het antwoord is nog onderweg
    a.zicht(false);
    zet(nu + 8100, () => a.zicht(true));
    zet(nu + 9500, () => maak(a, "a.txt", "drie"));
    while (agenda.length) { await tik(); assert.deepEqual(a.opslag.botsingen(), [], "een botsing met jezelf"); }
    assert.deepEqual([texten(), a.opslag.regel()], [[["~/a.txt", "drie"]], "Saved."]);
}
{
    // Alles gewist, opnieuw voor bewaren gekozen, en pas dan komt er een verzoek van daarvoor aan. Wat gewist is, blijft weg.
    const { a, rust, zet: maak, staat } = await tweeApparaten({});
    const heen = [15000];
    net.traag = (methode, kant) => (methode === "POST" && kant === "heen" && heen.length ? heen.pop() : 5);
    maak(a, "a.txt");
    zet(nu + 8100, () => {
        a.fs.remove(`${a.fs.homePath}/a.txt`);
        a.opslag.wis().then(() => a.opslag.zetAan(true));
    });
    await rust();
    assert.deepEqual([staat(), a.boom().some((r) => r.includes("a.txt")), a.opslag.regel()], ["", false, "Saved."]);
}
{
    // Als gast twee keer tegelijk voor bewaren kiezen. De tweede lijst is gelezen voor het eerste bewaren, en komt pas daarna aan.
    const { a, rust, zet: maak, staat } = await tweeApparaten({});
    a.opslag.wis(); await rust();
    maak(a, "a.txt");
    const terug = [5, 5, 3000, 3000];
    net.traag = (methode, kant) => (methode === "GET" && kant === "terug" && terug.length ? terug.shift() : 5);
    for (let i = 0; i < 2; i += 1) a.opslag.zetAan(true);
    await rust();
    assert.deepEqual([staat(), a.fs.exists(`${a.fs.homePath}/a.txt`), a.opslag.regel()], ["~/a.txt", true, "Saved."]);
}
{
    // Een telefoon die een tab wegzet, zet ook de klok ervan stil. Wat er nog lag, moet dus op dat moment weg.
    const { a, rust, zet: maak, staat } = await tweeApparaten({});
    maak(a, "a.txt"); await rust();
    maak(a, "b.txt");
    assert.equal(agenda.some((x) => x.heen), false, "de tweede wacht nog op de klok");
    a.zicht(false); await meteen();
    agenda = agenda.filter((x) => x.heen);
    while (agenda.length) await tik();
    assert.equal(staat(), "~/a.txt,~/b.txt");
}
{
    // Snel wisselen: de laatste keuze wint, ook als het eerste verzoek langer onderweg is.
    const { a, rust } = await tweeApparaten({});
    const heen = [400, 20, 20];
    net.traag = (_methode, kant) => (kant === "heen" ? heen.shift() : 5);
    for (const keuze of ["light", "system", "dark"]) a.opslag.instelling("personalisation.mode", keuze);
    await rust();
    assert.deepEqual([net.instellingen, a.opslag.waarde("personalisation.mode")], [{ "personalisation.mode": "dark" }, "dark"]);
}
{
    // Vol. Maakt een ander apparaat plek, dan gaat wat achterbleef vanzelf mee zodra deze tab weer bekeken wordt.
    const { a, b, rust, zet, kijk, staat } = await tweeApparaten({ files: 2 });
    zet(a, "1.txt"); zet(a, "2.txt"); await rust();
    assert.deepEqual([a.opslag.mist(), a.opslag.rest()], [false, false]);
    zet(a, "3.txt"); await rust();
    assert.equal(a.opslag.regel(), "Saved, except 1 item.");
    assert.deepEqual([a.opslag.mist(), a.opslag.rest()], [true, true], "sluiten of uitloggen kost 3.txt, en niemand vraagt iets");
    assert.match(meldingen.at(-1), /^3\.txt is only kept in this tab\. Your storage is full \(2 files\)/);
    await kijk(b);
    b.fs.remove(`${b.fs.homePath}/1.txt`); await rust();
    assert.equal(staat(), "~/2.txt");
    await kijk(a);
    assert.equal(staat(), "~/2.txt,~/3.txt");
    assert.deepEqual([a.opslag.regel(), a.opslag.mist(), a.opslag.rest()], ["Saved.", false, false]);
}
{
    // Een bestand dat de server weigert gaat samen met ander werk weg, en de tab gaat dicht. Dan kan de pagina het niet nog eens proberen zonder
    // dat ene. De rest komt gewoon aan. Verhuisde er een bestand en kwam er daarna iets in dat niet mag, dan blijft op zijn oude plek wat er stond.
    for (const eerst of [["pagehide", "hidden"], ["hidden"]]) {
        const { a, rust, zet, thuis, texten, dicht } = await tweeApparaten({});
        zet(a, "verhaal.txt", "een"); zet(a, "oud.txt", "zo was het"); await rust();
        zet(a, "verhaal.txt", "een en twee"); zet(a, "nieuw.txt"); zet(a, "fout.txt", HALF);
        a.werk.hernoem(thuis("oud.txt"), thuis("ander.txt")); zet(a, "ander.txt", HALF);
        const wil = [["~/nieuw.txt", "nieuw.txt"], ["~/oud.txt", "zo was het"], ["~/verhaal.txt", "een en twee"]];
        if (eerst.length > 1) { await dicht(a, eerst); assert.deepEqual(texten(), wil); continue; }
        // De telefoon komt terug: dan staat erbij wat er niet mee kon, en waarom.
        a.zicht(false); await meteen(); await rust(); a.zicht(true); await rust();
        assert.deepEqual([texten(), a.opslag.regel(), a.opslag.mist()], [wil, "Saved, except 2 items.", true]);
        assert.deepEqual(["fout.txt", "ander.txt"].map((n) => a.opslag.reden(thuis(n))), ["Only text can be saved.", "Only text can be saved. After a reload it is back in its old place."]);
        // Het geweigerde bestand heeft nooit bij de server gestaan. Gaat het weg, dan hoeft die daar dus niets van te weten.
        const { rev } = net.antwoord("GET", "files")[1];
        a.fs.remove(thuis("fout.txt")); await rust();
        assert.equal(net.antwoord("GET", "files")[1].rev, rev);
        zet(a, "ander.txt", "weer goed"); await rust();
        assert.deepEqual([texten(), a.opslag.regel()], [[["~/ander.txt", "weer goed"], ["~/nieuw.txt", "nieuw.txt"], ["~/verhaal.txt", "een en twee"]], "Saved."]);
    }
}
{
    // Twee keer verplaatst. De eerste keer staat al bij de server, maar dat hoorde de pagina niet. De tweede keer gaat naar een plek waar niets
    // bewaard wordt. Bij de server blijft dan staan wat er staat, ook als de tab nu weggaat.
    for (const weg of ["", "1/2/3/4/5"]) {
        for (const eerst of [["pagehide", "hidden"], ["hidden"], null]) {
            const { a, rust, zet, thuis, texten, dicht } = await tweeApparaten({});
            a.fs.mkdir(thuis("1/2/3/4/5"), { recursive: true }); a.fs.mkdir(thuis("map")); zet(a, "map/dagboek.txt", "al weken bewaard"); await rust();
            const terug = [1500];
            net.traag = (_methode, kant) => (kant === "terug" && terug.length ? terug.pop() : 5);
            a.werk.hernoem(thuis("map"), thuis("werk"));
            while (!agenda.some((x) => x.heen)) await tik();
            while (agenda.some((x) => x.heen)) await tik();             // staat bij de server, en het antwoord is nog onderweg
            const naar = weg ? thuis(weg) : "/";
            a.werk.verplaats([thuis("werk")], naar);
            if (eerst) await dicht(a, eerst); else await rust();
            assert.deepEqual(texten(), [["~/werk/dagboek.txt", "al weken bewaard"]], `naar ${naar}, ${eerst}`);
            if (!eerst) assert.match(a.opslag.reden(`${naar === "/" ? "" : naar}/werk/dagboek.txt`), /After a reload it is back in its old place\.$/);
        }
    }
}
{
    // Uit beeld, en het laatste verzoek is nog onderweg. Een script schrijft dan in een bestand dat ook op een ander apparaat veranderde. Er is
    // niemand om te kiezen, dus ook die versie komt ernaast, en blijft niet in de tab liggen.
    for (const naam of ["a.txt", "verslag.txt"]) {
        const { a, b, rust, zet, kijk, texten } = await tweeApparaten({});
        zet(a, "a.txt", "een"); zet(a, "verslag.txt", "een"); await rust(); await kijk(b);
        zet(b, "a.txt", "van b"); zet(b, "verslag.txt", "van b"); await rust();
        zet(a, "a.txt", "van a"); a.zicht(false);
        while (!agenda.some((x) => x.heen)) await tik();
        zet(a, naam, "van het script"); await rust();
        assert.deepEqual([a.opslag.botsingen(), a.opslag.mist()], [[], false], naam);
        for (const t of ["van a", "van b", "van het script"]) assert.ok(texten().some(([, x]) => x === t), `${naam}: ${t} is nergens meer`);
    }
}
{
    // De opslag is vol en er staat een vraag open. De browser zegt twee keer dat de tab weggaat, en het tweede verzoek haalt het eerste in. Of hij
    // zegt het maar een keer.
    for (const eerst of [["pagehide", "hidden"], ["hidden", "pagehide"], ["pagehide"]]) {
        for (const volgorde of [[20, 60], [60, 20]]) {
            const { a, b, rust, zet, kijk, texten, dicht } = await tweeApparaten({ files: 2 });
            zet(a, "a.txt", "een"); zet(a, "b.txt", "een"); await rust(); await kijk(b);
            zet(b, "a.txt", "van b"); await rust(); zet(a, "a.txt", "van a"); await rust();
            zet(a, "b.txt", "twee");
            assert.equal(a.opslag.botsingen().length, 1);
            const heen = [...volgorde];
            net.traag = (methode, kant) => (methode === "POST" && kant === "heen" && heen.length ? heen.shift() : 5);
            await dicht(a, eerst);
            assert.deepEqual(texten(), [["~/a (2).txt", "van a"], ["~/a.txt", "van b"], ["~/b.txt", "twee"]], `${eerst}, ${volgorde}`);
        }
    }
}
{
    // Alleen voor zo'n versie mag een pagina die uit beeld is over de grens. Wat een script daarna nog maakt, past niet, en dat staat erbij.
    const { a, b, rust, zet, kijk, thuis, texten } = await tweeApparaten({ files: 2 });
    zet(a, "a.txt", "een"); zet(a, "b.txt", "een"); await rust(); await kijk(b);
    zet(b, "a.txt", "van b"); await rust(); zet(a, "a.txt", "van a"); await rust();
    assert.equal(a.opslag.botsingen().length, 1);
    a.zicht(false); await rust();
    assert.equal(texten().length, 3);
    zet(a, "script.txt"); await rust();
    assert.deepEqual([texten().length, a.opslag.reden(thuis("script.txt"))], [3, "Your storage is full (2 files)."]);
}
{
    // Gaat de pagina weg zonder dat de browser eerst zegt dat hij uit beeld is, dan blijven er ook twee versies.
    const { a, b, rust, zet, kijk, texten, dicht } = await tweeApparaten({});
    zet(a, "a.txt", "een"); await rust(); await kijk(b);
    zet(b, "a.txt", "van b"); await rust(); zet(a, "a.txt", "van a");
    await dicht(a, ["pagehide"]);
    assert.deepEqual(texten(), [["~/a (2).txt", "van a"], ["~/a.txt", "van b"]]);
}
{
    // Een open vraag over een groot bestand, en een ander groot bestand is al onderweg. Samen is dat te veel, dus gaat het na elkaar. De klok van
    // de telefoon staat dan al stil, en de opslag is vol.
    const { a, b, rust, zet, kijk, texten } = await tweeApparaten({ files: 2 });
    zet(a, "a.txt", "een"); zet(a, "b.txt", "een"); await rust(); await kijk(b);
    zet(b, "a.txt", "van b"); await rust(); zet(a, "a.txt", "a".repeat(23000)); await rust();
    assert.equal(a.opslag.botsingen().length, 1);
    zet(a, "b.txt", "b".repeat(22000));
    while (!agenda.some((x) => x.heen)) await tik();
    a.zicht(false); await meteen();
    agenda = agenda.filter((x) => x.heen);
    while (agenda.length) await tik();
    assert.deepEqual(texten().map(([p, t]) => [p, t.length]), [["~/a (2).txt", 23000], ["~/a.txt", 5], ["~/b.txt", 22000]]);
}
{
    // Tijdens een traag verzoek komt er iets bij dat niet meer past. Daarna staat er niet zomaar "Saved.".
    const { a, rust, zet, thuis } = await tweeApparaten({ files: 2 });
    zet(a, "1.txt"); zet(a, "2.txt"); await rust();
    net.traag = (methode, kant) => (methode === "POST" && kant === "terug" ? 3000 : 5);
    zet(a, "1.txt", "anders");
    while (!agenda.some((x) => x.heen)) await tik();
    zet(a, "3.txt"); meldingen.length = 0; await rust();
    assert.deepEqual([a.opslag.regel(), a.opslag.mist(), Boolean(a.opslag.reden(thuis("3.txt"))), meldingen.length], ["Saved, except 1 item.", true, true, 1]);
}
{
    // Een tijd geen verbinding, en intussen een volle map vaak hernoemd. Van elke plek waar die stond weet niemand of hij aankwam. Dat past op den
    // duur niet meer in een verzoek, en toch wordt alles weer bewaard.
    const { a, b, rust, zet, thuis, kijk, staat } = await tweeApparaten({});
    a.fs.mkdir(thuis("m0"));
    for (let i = 0; i < 60; i += 1) zet(a, `m0/${i}.txt`);
    await rust();
    Object.assign(net, { vlug: false, verlies: 1 });
    for (let i = 0; i < 40; i += 1) {
        a.werk.hernoem(thuis(`m${i}`), thuis(`m${i + 1}`));
        for (const tot = nu + 65000; agenda.some((x) => x.op <= tot);) await tik();
        nu += 1000;
    }
    Object.assign(net, { vlug: true, verlies: 0 });
    zet(a, "later.txt"); await rust(); await kijk(b);
    assert.deepEqual([a.opslag.regel(), staat().split(",").length, b.fs.read(thuis("later.txt")).ok, b.fs.list(thuis("m40")).length, b.fs.exists(thuis("m39"))], ["Saved.", 62, true, 60, false]);
}
{
    // Een browser die alleen meldt dat de pagina weggaat, en niet dat hij uit beeld raakt. Komt hij terug met de terugknop, dan kiest de speler
    // weer zelf.
    const { a, b, rust, zet, kijk } = await tweeApparaten({});
    zet(a, "a.txt", "een"); await rust(); await kijk(b);
    a.gebeurt("pagehide"); await meteen(); await rust(); a.gebeurt("pageshow"); await rust();
    zet(b, "a.txt", "van b"); await rust(); zet(a, "a.txt", "van a"); await rust();
    assert.equal(a.opslag.botsingen().length, 1);
}
assert.ok(REEKSEN < 100 || (tel.keuzes > REEKSEN / 10 && tel.vragen < tel.sluiten * 0.4 && tel.open > 0 && tel.ernaast > 0), `dit bewijst te weinig: ${JSON.stringify(tel)}`);
console.log(`netwerk: ${REEKSEN} reeksen goed, ${tel.keuzes} keuzes bij een botsing, ${tel.sluiten} keer gesloten waarvan ${tel.vragen} met een vraag en ${tel.open} met een open botsing, ${tel.ernaast} keer ernaast gelegd, ${Math.round(performance.now() - begin)} ms`);
