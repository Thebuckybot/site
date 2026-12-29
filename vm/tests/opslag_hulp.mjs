/**
 * Wat de twee simulaties van de opslag delen: een dobbelsteen, de server met zijn regels, en wat een speler zoal met bestanden doet.
 */
import assert from "node:assert/strict";
import { createFilesModule } from "../core/runtime/stdlib/files.js";
import { mapVan, plak, vast } from "../shell/bestanden.js";
import { maakHandelingen } from "../shell/handelingen.js";
import { maakSchijf } from "../shell/schijf.js";
import { maakBestanden } from "../shell/seed.js";
import { padFout } from "../shell/vergelijk.js";

export const GRENS = { file_bytes: 24 * 1024, files: 100, folders: 40, bytes: 256 * 1024, gone: 200, changes: 1360 };
/** Een halve emoji is geen tekst. Dat weigert de server, en de pagina ziet het pas aan het antwoord. */
export const HALF = "half \ud83d";
export const isHeel = (tekst) => tekst.isWellFormed();

/** Een eigen, herhaalbare dobbelsteen: een rode reeks is met zijn nummer weer op te roepen. */
export function dobbel(zaad) {
    let a = zaad >>> 0;
    const kans = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { kans, uit: (lijst) => lijst[Math.floor(kans() * lijst.length)] };
}

export const alleBestanden = (fs, map = "/") => fs.list(map).filter((k) => k.path !== "/system").flatMap((k) => (k.type === "dir" ? alleBestanden(fs, k.path) : [k.path]));
const boven = (p) => p.split("/").map((_n, i, delen) => delen.slice(0, i).join("/")).filter((q) => q && q !== "~");
/** De bestanden waar de VM mee begint: kort pad -> tekst. Die staan in de code van de site. */
const BEGIN = (() => {
    const fs = maakBestanden("operator", { emit() {} });
    return new Map(alleBestanden(fs).map((p) => [p.replace(fs.homePath, "~"), fs.read(p).content]));
})();
export const BEGINTEKSTEN = new Set(BEGIN.values());
/** Elke tekst die een vers apparaat met deze rijen zou laten zien, in de VM of in de prullenbak. */
function texten(rijen) {
    const uit = new Set();
    const mappen = new Set([...rijen.keys()].flatMap(boven));       // staat er iets onder, dan is het nu een map
    for (const [p, tekst] of BEGIN) if (!rijen.has(p) && !mappen.has(p) && !boven(p).some((q) => ["gone", "text"].includes(rijen.get(q)?.kind))) uit.add(tekst);
    for (const r of rijen.values()) {
        const top = r.kind === "start" && rijen.get(r.path.split("/", 2).join("/"));
        const tekst = top ? BEGIN.get(top.original_path + r.path.slice(top.path.length)) : r.kind === "text" ? r.content : undefined;
        if (tekst !== undefined) uit.add(tekst);
    }
    return uit;
}

const isTekst = (rijen, p) => rijen.get(p)?.kind === "text";
/** Wat onder een bestand staat. Dat kan niet: een bestand is geen map. */
const onderEenBestand = (rijen) => [...rijen].filter(([p, r]) => ["text", "dir", "start"].includes(r.kind) && boven(p).some((q) => isTekst(rijen, q))).map(([p]) => p);
/** Een plek naast dit pad die nog vrij is. Dezelfde regel als `_vrije_plek` in backend/services/vm_storage.py. */
export function vrijePlek(pad, rijen) {
    const af = (p) => p.slice(0, p.lastIndexOf("/"));
    let map = af(pad);
    while (map.lastIndexOf("/") > 0 && (map.length > 190 || [...boven(map), map].some((q) => isTekst(rijen, q)))) map = af(map);
    const naam = pad.slice(pad.lastIndexOf("/") + 1);
    const punt = naam.lastIndexOf(".");
    const staart = punt > 0 && naam.length - punt <= 16 ? naam.slice(punt) : "";
    const stam = naam.slice(0, naam.length - staart.length);
    for (let n = 2; ; n += 1) {
        const eind = ` (${n})${staart}`;
        const vrij = `${map}/${stam.slice(0, 64 - eind.length)}${eind}`;
        if (![...rijen.keys()].some((p) => p === vrij || p.startsWith(`${vrij}/`))) return vrij;
    }
}

/**
 * De server: alles of niets, met een rev per rij. Dezelfde regels als backend/services/vm_storage.py.
 *
 * `kwijt(tekst)` wordt geroepen voor elke tekst die na een stapel nergens meer bij de server staat: niet op zijn plek, niet ergens anders
 * en niet in de prullenbak.
 */
export function maakServer(grens, kwijt = () => {}) {
    const rijen = new Map();
    let rev = 1000;
    let begin = rev;
    /** Hoe ver elke geopende pagina was, met de stand die zij toen schreef: de laatste tien die iets bewaarden, de nieuwste achteraan. */
    const paginas = new Map();
    function keur(w) {
        const [, ding, rest] = /^(trash\/[a-z0-9]{8})(?:\/(.+))?$/.exec(w.path) || [];
        const top = Boolean(ding && w.kind && !rest);
        assert.equal(padFout(ding ? (top ? w.original_path : `~/${rest || "x"}`) : w.path), null, w.path);
        assert.equal(Boolean(w.original_path), top, `${w.path}: alleen wat er weggegooid is heeft een oude plek`);
        assert.ok(["text", "dir", ding ? "start" : "gone", null].includes(w.kind), `${w.path}: ${w.kind}`);
        assert.ok(w.kind === "text" ? typeof w.content === "string" && typeof w.executable === "boolean" : !w.content && !w.executable, w.path);
        assert.ok(w.updated_at === undefined || /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(w.updated_at), `${w.path}: ${w.updated_at}`);
        assert.ok(w.group === undefined || Number.isInteger(w.group), `${w.path}: ${w.group}`);
        assert.ok(w.replaces === undefined || (w.replaces === true && w.kind && !ding), `${w.path}: ${w.replaces}`);
    }
    return {
        grens,
        rev: () => rev,
        lijst: () => [...rijen.values()].map((r) => ({ ...r })),
        texten: () => texten(rijen),
        /** Alles weg, en daarna opnieuw voor bewaren gekozen. */
        wis() {
            rijen.clear();
            begin = rev += 1000;
            paginas.clear();
        },
        bewaar(mee, tab, nr = 0, gezien = rev, weg = false) {
            const [vorige, eigen] = paginas.get(tab) ?? [0, 0];
            if ((tab && nr <= vorige) || gezien < begin) return { status: 409 };    // een verzoek dat te laat aankomt
            if (mee.length > grens.changes) return { status: 400 };
            const stapel = new Map(mee.map((w) => [w.path, { ...w }]));
            assert.equal(stapel.size, mee.length, "een pad staat er twee keer in");
            mee.forEach(keur);
            // Wat niet mag houdt alles tegen: de pagina laat het weg en stuurt de rest opnieuw. Wie weggaat kan dat niet meer. Dan vervalt dat ene, en in de
            // groep waar het bij hoort gaat er niets weg en niets over een andere plek heen: misschien is dat juist de plek waar het vandaan komt.
            const fout = mee.filter((w) => w.kind === "text" && !isHeel(w.content));
            if (fout.length && !weg) return { status: 400, path: fout[0].path };
            const refused = Object.fromEntries(fout.map((w) => [w.path, "Only text can be saved."]));
            for (const p of Object.keys(refused)) stapel.delete(p);
            const blijft = (w) => (!w.kind || w.kind === "gone" || w.replaces) && w.group !== undefined && fout.some((f) => f.group === w.group);
            assert.deepEqual(onderEenBestand(stapel), [], "een bestand en een map met dezelfde naam in een stapel");
            const na = () => new Map([...new Map([...rijen, ...stapel])].filter(([, r]) => r.kind));
            // Onder een bestand staat niets. Komt dat door een rij die dit apparaat nog niet kende, dan is het ook een botsing.
            const botst = () => {
                const anders = [...stapel.values()].filter((w) => (rijen.get(w.path)?.rev || 0) !== w.rev && !(w.kind === null && !rijen.has(w.path))).map((w) => w.path);
                return anders.length ? anders : onderEenBestand(na());
            };
            // Wie weggaat hoorde misschien niet meer dat zijn vorige verzoek aankwam. Wat die pagina zelf schreef is geen botsing, en waar niets meer staat valt niets te bewaken.
            for (const w of weg ? stapel.values() : []) {
                const staat = rijen.get(w.path)?.rev || 0;
                if (blijft(w)) w.rev = -1;
                else if (!staat || staat === eigen) w.rev = staat;
            }
            const beside = {};
            const gebotst = botst().length > 0;
            if (gebotst && !weg) return { status: 409 };
            if (gebotst) {
                // Deze tab is niet meer in beeld. Wat er staat blijft, en wat daarmee botst wijkt: een tekst komt ernaast, de rest vervalt.
                const wijkt = new Map();
                for (let paden = botst(); paden.length; paden = botst()) {
                    for (const p of paden.flatMap((q) => (stapel.has(q) ? [q] : boven(q).filter((b) => isTekst(stapel, b))))) {
                        const w = stapel.get(p);
                        stapel.delete(p);
                        if (w?.kind === "text") wijkt.set(p, w);
                    }
                }
                for (const [p, w] of [...wijkt].sort(([x], [y]) => (x < y ? -1 : 1))) {
                    if (rijen.get(p)?.content === w.content) continue;             // precies hetzelfde staat er al
                    assert.ok(!p.startsWith("trash/"), `${p} lag al in de prullenbak, met iets anders erin`);
                    // Ook niet op de plek van iets dat deze pagina net weghaalt, of onder de naam van een tekst die niet mocht: die heeft zij nog.
                    beside[p] = vrijePlek(p, new Map([...fout.map((f) => [f.path, f]), ...rijen, ...na()]));
                    stapel.set(beside[p], { ...w, path: beside[p], rev: 0 });
                }
                assert.deepEqual(botst(), []);
                stapel.forEach((w) => keur(w));
            }
            const straks = na();
            for (const p of straks.keys()) assert.ok(!p.startsWith("trash/") || straks.has(p.split("/", 2).join("/")), `${p} hoort bij niets meer: dat ziet de speler nooit terug`);
            const tel = (m, ...soort) => [...m.values()].filter((r) => soort.includes(r.kind)).length;
            const groot = (m) => [...m.values()].reduce((n, r) => n + new TextEncoder().encode(r.content || "").length, 0);
            for (const [telt, hoogst] of [[(m) => tel(m, "text"), grens.files], [(m) => tel(m, "dir"), grens.folders], [groot, grens.bytes], [(m) => tel(m, "gone", "start"), grens.gone]]) {
                if (telt(straks) > hoogst * (weg ? 2 : 1) && telt(straks) > telt(rijen)) return { status: 413 };
            }
            const [was, wordt] = [texten(rijen), texten(straks)];
            for (const tekst of was) if (!wordt.has(tekst)) kwijt(tekst);
            rev += 1;
            paginas.delete(tab);
            if (tab) paginas.set(tab, [nr, rev]);
            if (paginas.size > 10) paginas.delete(paginas.keys().next().value);
            for (const w of stapel.values()) {
                if (!w.kind) rijen.delete(w.path);
                else rijen.set(w.path, { path: w.path, kind: w.kind, content: w.content, executable: w.executable, rev, updated_at: w.updated_at || "2026-12-24T03:00:00Z",
                    ...(w.path.startsWith("trash/") && { trashed_at: "2026-12-24T03:00:00Z", ...(w.original_path && { original_path: w.original_path }) }) });
            }
            return { status: 200, rev, ...(gebotst && { beside }), ...(fout.length && { refused }) };
        }
    };
}

/** Een geval uit de gedeelde lijst (backend/tests/data/vm_opslag_paden.json, `leaving`) op deze server. Geeft het in dezelfde vorm terug. */
export function speel({ requests }) {
    const [server, revs, nrs] = [maakServer(GRENS), [0], {}];
    const uit = requests.map(({ tab, leaving, changes }) => {
        nrs[tab] = (nrs[tab] || 0) + 1;
        const mee = changes.map(([path, kind, content, gezien, van, group, replaces]) => ({ path, kind, rev: revs[gezien], ...(kind === "text" && { content, executable: false }), ...(van && { original_path: van }), ...(group && { group }), ...(replaces && { replaces }) }));
        const r = server.bewaar(mee, tab, nrs[tab], server.rev(), leaving);
        revs.push(r.rev || 0);
        return r;
    });
    return { status: uit.map((r) => r.status), beside: uit.at(-1).beside ?? null, refused: Object.keys(uit.at(-1).refused ?? {}), after: Object.fromEntries(server.lijst().map((r) => [r.path, [r.kind, r.content || ""]])) };
}

/** De hele boom als tekst, met de prullenbak erachter, om te vergelijken. Zonder tijden en eigenaars. */
export function boom(fs, bak) {
    const loop = (pad, k) => (k.type === "dir" ? [`${pad}/`, ...Object.values(k.children).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((x) => loop(`${pad === "/" ? "" : pad}/${x.name}`, x))]
        : [`${pad} ${k.flags?.executable ? "x" : "-"} ${JSON.stringify(k.content)}`]);
    return [...loop("/", fs.get("/")).slice(1), ...bak.lijst().sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap(({ id, van, knoop }) => [`${van} -> trash/${id}/`, ...loop(`trash/${id}`, knoop)])];
}
const alleMappen = (fs, map = "/") => fs.list(map).filter((k) => k.type === "dir" && k.path !== "/system").flatMap((k) => [k.path, ...alleMappen(fs, k.path)]);
export const inKnoop = (k) => (k.type === "dir" ? Object.values(k.children).flatMap(inKnoop) : [k.content]);
/** Elke tekst die op dit apparaat staat, ook in de prullenbak. */
export const inApparaat = (fs, bak) => new Set([...inKnoop(fs.get("/")), ...bak.lijst().flatMap(({ knoop }) => inKnoop(knoop))]);

/**
 * Een speler met weinig namen, die veel hernoemt: van a naar b, van b naar c, iets nieuws op a, en soms naar een plek waar niets bewaard wordt.
 * `tekst` geeft vaak iets dat de server weigert. Wat zo'n tekst verving hoort bij de server te blijven staan, dus dat komt pas in `gewist` als er
 * weer een goede tekst voor in de plaats komt, of als het bestand voorgoed weggaat.
 */
export function maakKetting(fs, bak, d, tekst, { gewist = new Set() }) {
    const werk = maakHandelingen(fs, bak);
    const NAMEN = ["a.txt", "b.txt", "c.txt", "d.txt", "mission.txt"].map((n) => plak(fs.homePath, n));
    const NERGENS = ["/a.txt", "/b.txt"];
    /** Wat er in een bestand stond voor er iets in kwam dat niet mag. */
    const eronder = new WeakMap();
    function weg(knoop) {
        for (const t of [knoop.content, ...(eronder.get(knoop) || [])]) gewist.add(t);
        eronder.delete(knoop);
    }
    function schrijf(p, nieuw) {
        const knoop = fs.get(p);
        if (knoop && isHeel(nieuw)) weg(knoop);
        else if (knoop && isHeel(knoop.content)) eronder.set(knoop, [...(eronder.get(knoop) || []), knoop.content]);
        fs.write(p, nieuw, { create: true });
    }
    const stap = () => {
        const er = [...NAMEN, ...NERGENS].filter((p) => fs.exists(p));
        const vrij = NAMEN.filter((p) => !fs.exists(p));
        const k = d.kans();
        if (k < 0.4 || !er.length) schrijf(d.uit(d.kans() < 0.6 && er.length ? er : NAMEN), tekst());
        else if (k < 0.7 && vrij.length) werk.hernoem(d.uit(er), d.uit(vrij));
        else if (k < 0.8) werk.weg([d.uit(er)]);
        else if (k < 0.9 && bak.lijst().length) werk.terug([d.uit(bak.lijst()).id]);
        else if (k < 0.93 && bak.lijst().length) {
            const ding = d.uit(bak.lijst());
            weg(ding.knoop);
            werk.wis([ding.id]);
        } else {
            const plek = NERGENS.find((p) => !fs.exists(p));
            if (plek) werk.hernoem(d.uit(er), plek);
        }
    };
    return Object.assign(stap, { schrijf });
}

/**
 * Geeft een functie die een willekeurige handeling doet, zoals Files, de terminal en scripts dat doen. `tekst` geeft wat er in een bestand
 * komt. In `gewist` komt elke tekst die de speler zelf wegdoet: overschreven, of voorgoed gewist. Alles wat niet in `gewist` staat, moet er
 * altijd nog ergens zijn. Met `overal` zetten scripts ook iets op plekken en onder namen die niet bewaard worden.
 */
export function maakSpeler(fs, bak, d, tekst, { gewist = new Set(), bus, overal = false }) {
    const werk = maakHandelingen(fs, bak);
    const mappen = () => alleMappen(fs).filter((m) => m !== "/users" && m !== "/users/operator");
    const alles = () => [...mappen(), ...alleBestanden(fs)];
    const doetWeg = (k) => inKnoop(k).forEach((t) => gewist.add(t));
    const paar = (lijst) => (d.kans() < 0.3 ? [d.uit(lijst), d.uit(lijst)] : [d.uit(lijst)]);
    const wis = (dingen) => { dingen.forEach((x) => doetWeg(x.knoop)); werk.wis(dingen.map((x) => x.id)); };
    const doe = {
        nieuw: () => { const p = plak(d.uit(mappen()), `f${Math.floor(d.kans() * 6)}.txt`); if (fs.get(p)) doetWeg(fs.get(p)); fs.write(p, tekst(), { create: true }); },
        wijzig: () => { const b = alleBestanden(fs); if (b.length) { const p = d.uit(b); doetWeg(fs.get(p)); fs.write(p, tekst()); } },
        map: () => fs.mkdir(plak(d.uit(mappen()), `m${Math.floor(d.kans() * 4)}`)),
        weg: () => werk.weg(paar(alles())),
        terug: () => { if (bak.lijst().length) werk.terug(paar(bak.lijst()).map((x) => x.id).filter((x, i, a) => a.indexOf(x) === i)); },
        wis: () => { if (bak.lijst().length) wis([d.uit(bak.lijst())]); },
        leeg: () => { if (d.kans() < 0.2) wis(bak.lijst()); },
        hernoem: () => { const p = d.uit(alles()); werk.hernoem(p, plak(d.kans() < 0.5 ? mapVan(p) : d.uit(mappen()), d.uit(["f1.txt", "m1", "f2.txt", "omgezet"]))); },
        verplaats: () => werk.verplaats(paar(alles()), d.uit(mappen())),
        kopieer: () => werk.kopieer(paar(alles()), d.uit(mappen())),
        knip: () => { werk.onthoudVoorPlakken(paar(alles()), d.kans() < 0.7); if (d.kans() < 0.5) doe[d.uit(["hernoem", "weg", "nieuw"])](); werk.plak(d.uit(mappen())); },
        ongedaan: () => werk.laatste()?.(),
        vlag: () => { const b = alleBestanden(fs); if (b.length) fs.setFlag(d.uit(b), "executable", d.kans() < 0.5); },
        ruil: () => {               // een bestand wordt een map, of andersom
            const p = d.uit(alles());
            if (vast(fs, p)) return;
            const wasMap = fs.isDir(p);
            doetWeg(fs.get(p));
            fs.remove(p, { recursive: true });
            if (wasMap) fs.write(p, "was een map", { create: true });
            else { fs.mkdir(p); fs.write(plak(p, "erin.txt"), "x", { create: true }); }
        },
        script: () => { for (const k of fs.list(fs.homePath)) if (d.kans() < 0.3) maakSchijf(fs, bus, werk).remove(k.path, { recursive: true }); },
        /**
         * Een script dat verplaatst, kopieert, schrijft en opruimt. Lukt iets niet, dan gaat het door met het volgende. Wat het zelf maakte mag het ook
         * weer weggooien of overschrijven; al het andere is werk van de speler.
         */
        opruimer() {
            const eigen = new Set();
            let maakt = false;
            const los = bus.on("fs:node-created", ({ node }) => { if (maakt) eigen.add(node); });
            const files = createFilesModule({ filesystem: maakSchijf(fs, bus, werk), caps: { require() {} }, cwd: fs.homePath });
            const roep = (naam, ...args) => { try { files[naam](args); } catch (e) { assert.equal(e.buckyType, "FileError", e.stack); } };
            const plek = () => plak(d.uit(overal && d.kans() < 0.4 ? ["/eigen", plak(fs.homePath, "1/2/3/4/5/6")] : mappen()), d.uit(["f1.txt", "f2.txt", "m1/f3.txt", ...(overal ? ["a: b.txt"] : [])]));
            for (let n = 1 + Math.floor(d.kans() * 3), laatst = null; n > 0; n -= 1) {
                const b = alleBestanden(fs);
                const van = laatst && fs.exists(laatst) && d.kans() < 0.6 ? laatst : d.uit(b);
                const naar = plek();
                const soort = d.uit(["move", "move", "copy", "write", "delete"]);
                if (["copy", "write"].includes(soort) && fs.get(naar)?.type === "file") doetWeg(fs.get(naar));      // overschrijven heeft geen weg terug (keuze 115)
                for (const p of soort === "delete" ? [van] : soort === "move" && van !== naar ? [naar] : []) if (eigen.has(fs.get(p)) && fs.get(p).type === "file") doetWeg(fs.get(p));
                maakt = ["copy", "write"].includes(soort);
                if (soort === "delete") roep("delete", van);
                else if (soort === "write") roep("write", naar, tekst());
                else roep(soort, van, naar);
                laatst = soort === "delete" ? null : naar;
            }
            los();
        }
    };
    // Een script dat van alles weggooit komt niet in elke reeks voor.
    const soorten = Object.keys(doe).flatMap((k) => Array({ nieuw: 6, wijzig: 5, map: 2, weg: 3, terug: 2, hernoem: 2, verplaats: 2, ongedaan: 2, opruimer: 4, script: Number(d.kans() < 0.2) }[k] ?? 1).fill(k));
    return () => doe[d.uit(soorten)]();
}
