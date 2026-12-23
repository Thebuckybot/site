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
 *   4. vraagt de browser niets bij het sluiten, dan is er ook niets weg;
 *   5. is het rustig, dan ligt er niets meer dat nog weg moet, ook niet zonder dat de speler iets doet.
 */
import assert from "node:assert/strict";
import { createEventBus } from "../core/eventBus.js";
import { maakBestanden } from "../shell/seed.js";
import { maakKluis, maakOpslag } from "../shell/opslag.js";
import { padFout } from "../shell/vergelijk.js";
import { GRENS, boom, dobbel, maakHandelingen, maakServer } from "./opslag_hulp.mjs";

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
/** Het eerste dat aan de beurt is, en daarna alle beloftes die daardoor klaar zijn. */
async function tik() {
    assert.ok((tikken += 1) < 5000, "het komt niet tot rust");
    const a = agenda.reduce((x, y) => (y.op < x.op || (y.op === x.op && y.nr < x.nr) ? y : x));
    agenda.splice(agenda.indexOf(a), 1);
    nu = Math.max(nu, a.op);
    a.doe();
    await new Promise((klaar) => { setImmediate(klaar); });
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
        const r = server.bewaar(lichaam.changes, lichaam.tab, lichaam.nr, lichaam.rev);
        if (r.status !== 200) return [r.status, r.status === 409 ? { error: "This changed on another device.", code: "conflict" } : { error: "Full.", code: "storage_full", limit: "files" }];
        for (const w of lichaam.changes) historie.set(w.path, (historie.get(w.path) || new Set()).add(w.kind === "text" ? w.content : w.kind));
        return [200, { rev: r.rev, used: gebruik() }];
    }
    return { historie, instellingen, verlies, vlug: false, traag(_methode, _kant) { return this.vlug ? 5 : traag(); }, antwoord, d };
}
globalThis.fetch = (url, { method = "GET", body, signal, keepalive = false } = {}) => new Promise((geef, weiger) => {
    const [, pad] = new URL(url).pathname.split("/api/vm/");
    const lichaam = body && JSON.parse(new TextDecoder().decode(body));
    const pech = () => !net.vlug && net.d.kans() < net.verlies;
    signal.addEventListener("abort", () => weiger(new Error("te laat")));
    if (pech()) return void (net.d.kans() < 0.5 && zet(nu + net.traag(method, "heen"), () => weiger(new Error("geen verbinding"))));
    zet(nu + net.traag(method, "heen"), () => {
        const [status, inhoud] = pech() ? [503, {}] : net.antwoord(method, pad, lichaam);
        const kopie = JSON.parse(JSON.stringify(inhoud));
        if (!pech()) zet(nu + net.traag(method, "terug"), () => geef({ ok: status < 300, status, json: async () => kopie }));
    }, { heen: true, keepalive });
});

/* ---------- een apparaat ---------- */
let teller = 0;
const meldingen = [];
async function laad(d, naam) {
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
    const opslag = maakOpslag({ fs, bus, kluis, bewaard: { ...bewaard, mag: true }, meld: (tekst) => meldingen.push(tekst), geweigerd: () => assert.fail("de server kent deze speler gewoon") });
    const gebeurt = (soort) => {
        globalThis.window = globalThis.document = doel;
        for (const [s, fn] of luistert) if (s === soort) fn();
    };
    const dit = {
        naam, fs, opslag, gebeurt, anders: false, boom: () => boom(fs), stap: maakHandelingen(fs, d, bus, () => (d.kans() < 0.3 ? `tekst ${Math.floor(d.kans() * 4)}` : `uniek ${teller += 1}`)),
        zicht(aan) { doel.visibilityState = aan ? "visible" : "hidden"; gebeurt("visibilitychange"); },
        verborgen: () => doel.visibilityState === "hidden"
    };
    for (const soort of ["fs:node-created", "fs:node-updated", "fs:node-deleted"]) bus.on(soort, () => { dit.anders = true; });
    return dit;
}
const alsMap = (regels) => new Map(regels.map((r) => { const i = r.endsWith("/") ? r.length - 1 : r.search(/ [x-] "/); return [r.slice(0, i), r.slice(i + 1)]; }));
/** Staat er iets dieper dan bewaard kan worden? Dat blijft in de tab, met de reden erbij, en is na herladen dus weg. */
const teDiep = (x) => [...alsMap(x.boom()).keys()].some((pad) => padFout(pad.replace(x.fs.homePath, "~"))?.startsWith("Folders can be"));

const REEKSEN = Number(process.argv[2] || 100);
const EERSTE = Number(process.argv[3] || 1);
const tel = { keuzes: 0, vragen: 0, sluiten: 0 };
const begin = performance.now();
for (let zaad = EERSTE; zaad < EERSTE + REEKSEN; zaad += 1) {
    const d = dobbel(zaad);
    const server = maakServer(GRENS);
    const alleen = zaad % 2 === 0;
    const sluit = zaad % 4 === 0;                      // dan gaat er onderweg niets verloren: dat is de belofte die we nakijken
    agenda = [];
    net = maakNet(server, d, sluit ? 0 : [0, 0.04, 0.15][zaad % 3]);
    try {
        const allen = [await laad(d, "a")];
        if (!alleen) allen.push(await laad(d, "b"));
        const kies = (x) => { tel.keuzes += 1; x.opslag.losOp(d.kans() < 0.5); };
        /** Een handeling van de speler; `na` onthoudt hoe het er daarna uitziet. */
        const speler = (x, doe) => { doe(); x.na = x.boom(); x.anders = false; };
        for (const x of allen) x.na = x.boom();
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
                    const [was, wordt] = [alsMap(x.na), alsMap(is)];
                    for (const [pad, inhoud] of was) {
                        if (wordt.get(pad) === inhoud || pad.startsWith("/system")) continue;
                        const kort = pad.replace(x.fs.homePath, "~");
                        const tekst = inhoud && JSON.parse(inhoud.slice(2));
                        assert.ok(!inhoud || !/^(tekst|uniek|was een map|x$)/.test(tekst) || net.historie.get(kort)?.has(tekst), `onbewaard werk weg op ${x.naam}: ${pad} (${tekst})`);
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
                else if (d.kans() < 0.12) x.zicht(false);
                else if (x.opslag.botsingen().length && d.kans() < 0.5) speler(x, () => kies(x));
                else speler(x, x.stap);
            }, { speler: true });
        }
        while (agenda.some((a) => a.speler)) { await tik(); kijkNa(); }
        kijkNa(true);

        if (sluit) {
            const [x] = allen;
            if (x.verborgen()) x.zicht(true);
            speler(x, x.stap);
            for (let n = Math.floor(d.kans() * 4); n > 0 && agenda.length; n -= 1) { await tik(); kijkNa(); }
            if (d.kans() < 0.5) speler(x, x.stap);
            tel.sluiten += 1;
            if (x.opslag.mist()) { tel.vragen += 1; continue; }
            x.zicht(false);
            x.gebeurt("pagehide");
            const laatste = x.boom();
            agenda = agenda.filter((a) => a.heen && a.keepalive);      // de tab is weg; alleen kleine verzoeken lopen door
            net.vlug = true;
            while (agenda.some((a) => a.heen)) await tik();
            const vers = await laad(d, "a");
            if (server.lijst().length < 90 && !teDiep(x)) assert.deepEqual(vers.boom(), laatste, "zonder vraag gesloten, en toch werk weg");
            continue;
        }
        // Iedereen is klaar en het netwerk doet het weer.
        net.vlug = true;
        const rustig = () => { for (const x of allen) assert.ok(x.opslag.botsingen().length || !x.opslag.rest(), `er blijft iets liggen op ${x.naam}, met de regel "${x.opslag.regel()}"`); };
        for (let ronde = 0; ronde < 6; ronde += 1) {
            for (const x of allen) if (x.opslag.botsingen().length) speler(x, () => kies(x));
            while (agenda.length) { await tik(); kijkNa(); }
            rustig();
            nu += 61000;                               // lang genoeg weg om bij terugkomst weer te kijken wat er staat
            for (const x of allen) { x.zicht(false); x.zicht(true); }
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
        zet: (x, naam, tekst = naam) => x.fs.write(`${x.fs.homePath}/${naam}`, tekst, { create: true }),
        async kijk(x) { nu += 61000; x.zicht(false); x.zicht(true); await rust(); },
        staat: () => server.lijst().map((w) => w.path).sort().join()
    };
}
{
    // Een open vraag die het andere apparaat zelf oplost: wat daarop wachtte gaat alsnog mee, zonder dat hier iets gebeurt.
    const { a, b, rust, zet, kijk, staat } = await tweeApparaten({});
    a.fs.mkdir(`${a.fs.homePath}/map`); zet(a, "map/x.txt"); await rust(); await kijk(b);
    zet(b, "map/x.txt", "van b"); await rust();
    a.fs.remove(`${a.fs.homePath}/map`, { recursive: true }); zet(a, "map", "nu een bestand"); await rust();
    assert.equal(a.opslag.botsingen().length, 1);
    assert.equal(a.opslag.regel(), "Waiting for your choice.");
    b.fs.remove(`${b.fs.homePath}/map/x.txt`); await rust(); await kijk(a);
    assert.deepEqual([a.opslag.botsingen(), a.opslag.regel(), staat()], [[], "Saved.", "~/map"]);
    await kijk(b);
    assert.equal(b.fs.read(`${b.fs.homePath}/map`).content, "nu een bestand");
}
{
    // Weggooien, en terugzetten terwijl dat weggooien nog onderweg is. Nu sluiten zou het bestand kosten, dus dan vraagt de browser het.
    const { a, rust, zet } = await tweeApparaten({});
    zet(a, "a.txt"); await rust();
    assert.equal(a.opslag.mist(), false);
    a.fs.remove(`${a.fs.homePath}/a.txt`);
    while (!agenda.some((x) => x.heen)) await tik();
    assert.equal(a.opslag.mist(), false, "wat al onderweg is, komt ook na het sluiten aan");
    zet(a, "a.txt");
    assert.equal(a.opslag.mist(), true);
    await rust();
    assert.deepEqual([a.opslag.mist(), a.opslag.regel()], [false, "Saved."]);
}
{
    // Een lijst die terugkomt terwijl er iets onderweg is, kan dat al bevatten. Dat is geen ander apparaat.
    const { a, rust, zet: maak } = await tweeApparaten({});
    maak(a, "a.txt", "een"); await rust();
    net.traag = (methode, kant) => ({ GET: { heen: 100, terug: 10 }, POST: { heen: 20, terug: 500 } })[methode][kant];
    nu += 61000; a.zicht(false); a.zicht(true);                    // vraagt een lijst op
    maak(a, "a.txt", "twee");                                      // gaat na 50 ms weg, en is er eerder dan de lijst gelezen wordt
    zet(nu + 105, () => maak(a, "a.txt", "drie"));
    while (agenda.length) { await tik(); assert.deepEqual(a.opslag.botsingen(), [], "een botsing met jezelf"); }
    assert.deepEqual([a.opslag.regel(), a.fs.read(`${a.fs.homePath}/a.txt`).content], ["Saved.", "drie"]);
}
{
    // Je telefoon bewaarde net iets, en deze tab weet dat nog niet. Een nieuw bestand maken en meteen sluiten kost dan ook niets.
    const { a, b, rust, zet, staat } = await tweeApparaten({});
    zet(b, "telefoon.txt"); await rust();
    zet(a, "laptop.txt");
    assert.equal(a.opslag.mist(), false);
    a.zicht(false); a.gebeurt("pagehide");
    agenda = agenda.filter((x) => x.heen && x.keepalive);              // hier is de tab weg
    while (agenda.length) { const x = agenda.shift(); nu = x.op; x.doe(); agenda = []; }
    assert.equal(staat(), "~/laptop.txt,~/telefoon.txt");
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
    a.zicht(false);
    await new Promise((klaar) => { setImmediate(klaar); });          // wat al begonnen was, maakt de browser nog af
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
    zet(a, "3.txt"); await rust();
    assert.equal(a.opslag.regel(), "Saved, except 1 item.");
    assert.match(meldingen.at(-1), /^3\.txt is only kept in this tab\. Your storage is full \(2 files\)/);
    await kijk(b);
    b.fs.remove(`${b.fs.homePath}/1.txt`); await rust();
    assert.equal(staat(), "~/2.txt");
    await kijk(a);
    assert.equal(staat(), "~/2.txt,~/3.txt");
    assert.equal(a.opslag.regel(), "Saved.");
}
assert.ok(REEKSEN < 100 || (tel.keuzes > REEKSEN / 10 && tel.vragen > 0 && tel.vragen < tel.sluiten * 0.8), `dit bewijst te weinig: ${JSON.stringify(tel)}`);
console.log(`netwerk: ${REEKSEN} reeksen goed, ${tel.keuzes} keuzes bij een botsing, ${tel.sluiten} keer gesloten waarvan ${tel.vragen} met een vraag, ${Math.round(performance.now() - begin)} ms`);
