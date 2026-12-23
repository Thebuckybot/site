/**
 * Wat de twee simulaties van de opslag delen: een dobbelsteen, de server met zijn regels, en wat een speler zoal met bestanden doet.
 */
import assert from "node:assert/strict";
import { plak, vast, verplaats, verwijder } from "../shell/bestanden.js";
import { padFout } from "../shell/vergelijk.js";

export const GRENS = { file_bytes: 24 * 1024, files: 100, folders: 40, bytes: 256 * 1024 };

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

/** De server: alles of niets, met een rev per rij. Dezelfde regels als backend/services/vm_storage.py. */
export function maakServer(grens) {
    const rijen = new Map();
    let rev = 1000;
    let begin = rev;
    /** Hoe ver elke geopende pagina was: de laatste tien die iets bewaarden, de nieuwste achteraan. */
    const paginas = new Map();
    return {
        grens,
        rev: () => rev,
        lijst: () => [...rijen.values()].map((r) => ({ ...r })),
        /** Alles weg, en daarna opnieuw voor bewaren gekozen. */
        wis() {
            rijen.clear();
            begin = rev += 1000;
            paginas.clear();
        },
        bewaar(mee, tab, nr = 0, gezien = rev) {
            if ((tab && nr <= (paginas.get(tab) ?? 0)) || gezien < begin) return { status: 409 };    // een verzoek dat te laat aankomt
            assert.equal(new Set(mee.map((w) => w.path)).size, mee.length, "een pad staat er twee keer in");
            for (const w of mee) assert.equal(padFout(w.path), null, w.path);
            if (mee.some((w) => (rijen.get(w.path)?.rev || 0) !== w.rev && !(w.kind === null && !rijen.has(w.path)))) return { status: 409 };
            const straks = new Map(rijen);
            for (const w of mee) w.kind ? straks.set(w.path, w) : straks.delete(w.path);
            // Onder een bestand staat niets. Komt dat door een rij die dit apparaat nog niet kende, dan is het een botsing.
            const eronder = (m) => [...m].some(([p, r]) => r.kind && r.kind !== "gone" && [...m].some(([b, x]) => x.kind === "text" && p.startsWith(`${b}/`)));
            assert.ok(!eronder(new Map(mee.map((w) => [w.path, w]))), "een bestand en een map met dezelfde naam in een stapel");
            if (eronder(straks)) return { status: 409 };
            const tel = (m, soort) => [...m.values()].filter((r) => r.kind === soort).length;
            const groot = (m) => [...m.values()].reduce((n, r) => n + new TextEncoder().encode(r.content).length, 0);
            for (const [was, wordt, hoogst] of [[tel(rijen, "text"), tel(straks, "text"), grens.files], [tel(rijen, "dir"), tel(straks, "dir"), grens.folders], [groot(rijen), groot(straks), grens.bytes]]) {
                if (wordt > hoogst && wordt > was) return { status: 413 };
            }
            rev += 1;
            paginas.delete(tab);
            if (tab) paginas.set(tab, nr);
            if (paginas.size > 10) paginas.delete(paginas.keys().next().value);
            for (const w of mee) w.kind ? rijen.set(w.path, { path: w.path, kind: w.kind, content: w.content, executable: w.executable, rev }) : rijen.delete(w.path);
            return { status: 200, rev };
        }
    };
}

/** De hele boom als tekst, om te vergelijken. Zonder tijden en eigenaars. */
export function boom(fs, map = "/") {
    return fs.list(map).flatMap((k) => (k.type === "dir" ? [`${k.path}/`, ...boom(fs, k.path)] : [`${k.path} ${k.node.flags?.executable ? "x" : "-"} ${JSON.stringify(k.node.content)}`]));
}
const alleMappen = (fs, map = "/") => fs.list(map).filter((k) => k.type === "dir" && k.path !== "/system").flatMap((k) => [k.path, ...alleMappen(fs, k.path)]);
const alleBestanden = (fs, map = "/") => fs.list(map).filter((k) => k.path !== "/system").flatMap((k) => (k.type === "dir" ? alleBestanden(fs, k.path) : [k.path]));


/** Geeft een functie die een willekeurige handeling doet, zoals Files, de terminal en scripts dat doen. `tekst` geeft wat er in een bestand komt. */
export function maakHandelingen(fs, d, bus, tekst = () => `tekst ${Math.floor(d.kans() * 4)}`) {
    const herstel = [];
    const mappen = () => alleMappen(fs).filter((m) => m !== "/users" && m !== "/users/operator");
    const doe = {
        nieuw: () => fs.write(plak(d.uit(mappen()), `f${Math.floor(d.kans() * 6)}.txt`), tekst(), { create: true }),
        wijzig: () => { const b = alleBestanden(fs); if (b.length) fs.write(d.uit(b), tekst()); },
        map: () => fs.mkdir(plak(d.uit(mappen()), `m${Math.floor(d.kans() * 4)}`)),
        weg: () => { const p = d.uit([...mappen(), ...alleBestanden(fs)]); const terug = verwijder(fs, p); if (terug) herstel.push(terug); },
        terug: () => { const t = herstel.pop(); if (t) t(); },
        hernoem: () => {
            const p = d.uit([...mappen(), ...alleBestanden(fs)]);
            const naar = plak(d.uit(mappen()), d.uit(["f1.txt", "m1", "f2.txt", "omgezet"]));
            if (!vast(fs, p) && !fs.exists(naar)) verplaats(fs, p, naar, bus);
        },
        vlag: () => { const b = alleBestanden(fs); if (b.length) fs.setFlag(d.uit(b), "executable", d.kans() < 0.5); },
        ruil: () => {               // een bestand wordt een map, of andersom
            const p = d.uit([...mappen(), ...alleBestanden(fs)]);
            if (vast(fs, p)) return;
            const wasMap = fs.isDir(p);
            fs.remove(p, { recursive: true });
            if (wasMap) fs.write(p, "was een map", { create: true });
            else { fs.mkdir(p); fs.write(plak(p, "erin.txt"), "x", { create: true }); }
        },
        script: () => { for (const naam of fs.list(fs.homePath).map((k) => k.path)) if (d.kans() < 0.3) fs.remove(naam, { recursive: true }); }
    };
    // Een script dat van alles weggooit komt niet in elke reeks voor.
    const soorten = Object.keys(doe).flatMap((k) => Array({ nieuw: 5, wijzig: 5, map: 2, script: Number(d.kans() < 0.2) }[k] ?? 1).fill(k));
    return () => doe[d.uit(soorten)]();
}
