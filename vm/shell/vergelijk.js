/**
 * Wat staat hier, en wat staat bij de server? De rekenkant van de opslag, zonder netwerk en zonder scherm (die zitten in opslag.js).
 *
 * Er wordt alleen bewaard wat verschilt van de bestanden waar de VM mee begint: eigen bestanden en mappen, gewijzigde beginbestanden,
 * welke beginbestanden zijn weggegooid ("gone", alleen het bovenste: wat erin zat is dan ook weg) en wat er in de prullenbak ligt. Het
 * verschil wordt steeds opnieuw uitgerekend uit het hele bestandssysteem. Zo maakt het niet uit of een app, de terminal of een script
 * iets deed.
 *
 * Een pad in de eigen map wordt bewaard als `~/...`: een naam bij Discord kan veranderen. Wat in de prullenbak ligt heet `trash/<nummer>`,
 * met daaronder wat erin zat. In de VM zelf begint elk pad met `~` of `/`, dus die twee lopen nooit door elkaar.
 *
 * NIETS VERDWIJNT ZONDER WEG TERUG. Hernoemen, verplaatsen, weggooien en terugzetten zijn voor de server een rij weg en een rij erbij. De
 * rij gaat pas weg als dezelfde inhoud op zijn nieuwe plek ook echt mee kan. Is daar geen ruimte, of wacht die plek op een keuze, dan
 * blijft de oude rij staan, en is het bestand er na herladen dus nog.
 */
import { cloneNode, looseNode } from "../core/filesystem.js";
import { basis, mapVan, naamRegel, plak, vrijeNaam } from "./bestanden.js";

/** De mappen in de wortel waar bewaard mag worden. Dezelfde lijst en grenzen als backend/services/vm_storage.py (keur_pad). */
const WORTELS = new Set(["downloads", "logs", "mail", "projects", "targets"]);
const MAX_DIEP = 6;
const MAX_PAD = 255;

const WEG = { kind: "gone", content: "", executable: false };
/** Een beginbestand in de prullenbak waar niets aan veranderd is. De tekst staat al in de code van de site, dus die gaat niet mee. */
const BEGIN = { kind: "start", content: "", executable: false };
const MAP = { kind: "dir", content: "", executable: false };
const bytes = (tekst) => new TextEncoder().encode(tekst).length;
/** Een tekst heeft nooit minder bytes dan tekens. Wat al te lang is, wordt dus niet eerst omgezet: bij 850 grote bestanden stond de pagina anders stil. */
const teGroot = (tekst, hoogst) => tekst.length > hoogst || bytes(tekst) > hoogst;
const inBak = (p) => p.startsWith("trash/");
/** Staat dit er, dan is er op die plek geen map, en dus ook niets dat erin zat. */
const geenMap = (r) => r?.kind === "gone" || r?.kind === "text";
/** Elke map boven dit pad, de dichtstbijzijnde eerst. */
function hoger(p) {
    const uit = [];
    for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) uit.push(p.slice(0, i));
    return uit;
}
/** Het ding waar deze rij bij hoort: `trash/<nummer>`. */
const dingVan = (p) => p.split("/", 2).join("/");
/** Wat in de prullenbak ligt komt en gaat in zijn geheel, al het andere rij voor rij. */
const geheel = (p) => (inBak(p) ? dingVan(p) : p);
const datum = (ms) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
/** Andersom, voor wat van de server komt. */
const tijd = (iso) => Date.parse(iso) || Date.now();
/** Twee keer niets is ook hetzelfde: allebei zoals de VM begint. */
const zelfde = (a, b) => a === b || Boolean(a && b && a.kind === b.kind && a.content === b.content && a.executable === b.executable);

/** Hoe zwaar een rij telt voor de grenzen van de speler. */
const maat = (r) => ({ files: Number(r?.kind === "text"), folders: Number(r?.kind === "dir"), bytes: r ? bytes(r.content) : 0, gone: Number(r?.kind === "gone" || r?.kind === "start") });
const TELT = ["files", "folders", "bytes", "gone"];

/** Waarom iets op dit (korte) pad niet bewaard kan worden, of null. */
export function padFout(pad) {
    const [begin, ...namen] = pad.split("/");
    const eigen = begin === "~" || (begin === "" && WORTELS.has(namen.shift()));
    if (!eigen || !namen.length) return "Files in this place are not saved.";
    if (pad.length > MAX_PAD) return "Its path is too long.";
    if (namen.length > MAX_DIEP) return `Folders can be ${MAX_DIEP} levels deep.`;
    return namen.map(naamRegel).find(Boolean) || null;
}

export function maakVergelijker(fs, bak) {
    const lang = (p) => (p === "~" || p.startsWith("~/") ? fs.homePath + p.slice(1) : p);
    const kort = (p) => (p === fs.homePath || p.startsWith(`${fs.homePath}/`) ? `~${p.slice(fs.homePath.length)}` : p);
    /** `op` is de datum van nu: aan een beginbestand kan daarna nog van alles veranderen. */
    const rij = (knoop) => ({ ...(knoop.type === "dir" ? MAP : { kind: "text", content: knoop.content, executable: Boolean(knoop.flags && knoop.flags.executable) }), knoop, op: knoop.modifiedAt });

    /** Alles wat er nu staat, op /system na: kort pad -> { kind, content, executable, knoop }. */
    function lees() {
        const uit = new Map();
        const loop = (map) => {
            for (const k of fs.list(map)) {
                if (k.path === "/system") continue;
                uit.set(kort(k.path), rij(k.node));
                if (k.type === "dir") loop(k.path);
            }
        };
        loop("/");
        return uit;
    }

    const begin = lees();
    /** Wat de server heeft, met de `rev` die hij erbij gaf. */
    let daar = new Map();
    /** Hier en ergens anders veranderd. Daar gaat niets mee tot de speler kiest. */
    const botst = new Set();
    /** Wat de server niet wilde hebben: pad -> { inhoud, reden }. Pas met een andere inhoud proberen we het weer. */
    const geweigerd = new Map();
    /**
     * Gestuurd zonder antwoord: pad -> elke versie. Staat er straks een bij de server, dan kwam die van ons en is het geen botsing. Tot we
     * dat weten sturen we zo'n pad steeds mee, ook als het hier intussen weer weg is of terug bij hoe het was.
     */
    const onbekend = new Map();
    /**
     * Versies uit een verzoek dat de server ook vanaf een oudere stand aanneemt: dat van een pagina die uit beeld ging. Zo'n verzoek kan nog
     * aankomen tot de server een later verzoek heeft aangenomen.
     */
    let komtNog = new WeakSet();
    /**
     * Rijen in de prullenbak waar deze versie van de site niets van kan maken: een beginbestand dat er niet meer is, of een heel ding. Die laten
     * we bij de server staan, een beginbestand zolang het ding waar het in zat hier in de prullenbak ligt.
     */
    const vreemd = new Set();
    /**
     * Wie een bestand of map is. Een knoop houdt zijn plek in het geheugen als hij verhuist, dus zo is te zien waarheen. Alleen als er een andere
     * versie voor in de plaats komt, gaat hier een kopie verder. Voor alles hieronder is die kopie dan hetzelfde ding, ook voor een verzoek dat nog
     * onderweg is.
     */
    const namen = new WeakMap();
    function wie(knoop) {
        if (!namen.has(knoop)) namen.set(knoop, {});
        return namen.get(knoop);
    }
    /** De speler koos zijn eigen versie. De andere (dit ding) ligt in de prullenbak, en stond bij de server op dit pad. */
    const vervangen = new WeakMap();
    /** Waar de server een ding heeft: [pad, rev]. Een beginbestand zonder rij heeft rev 0. */
    let bekend = new WeakMap();
    const vanBegin = new WeakMap([...begin].map(([p, { knoop }]) => [wie(knoop), p]));
    /** De server heeft dit ding nu op dit pad. Voor welke versie het ooit moest wijken, doet er dan niet meer toe. */
    const staatOp = (ding, p) => {
        bekend.set(ding, [p, daar.get(p)?.rev ?? 0]);
        vervangen.delete(ding);
    };
    /** Staat dit beginbestand er bij de server nog zoals het begon? */
    const nogBegin = (p) => begin.has(p) && !daar.has(p) && !hoger(p).some((m) => geenMap(daar.get(m)));
    /** Waar dit ding na herladen staat, of undefined. Kwam er op die plek intussen iets anders, dan staat het daar niet meer. */
    function plekBij(ding) {
        const [p, rev] = bekend.get(ding) ?? [vanBegin.get(ding), 0];
        return (rev ? daar.get(p)?.rev === rev : nogBegin(p)) ? p : undefined;
    }
    /**
     * Bij een wijziging uit `verschil`: wat er daarna bij de server staat, ding -> pad. Dat is het bestand dat erin zit. Haalt de wijziging een
     * "gone" weg, dan is het elk beginbestand dat daarmee terug is, want dat staat zelf niet in de stapel.
     */
    const dingIn = new WeakMap();
    /** Bij een hele stapel: waar elk ding staat als de server hem aanneemt. */
    const naBewaren = new WeakMap();

    /** `alles`: wat er in de VM en in de prullenbak staat. `wil`: de rijen die er bij de server horen te staan. */
    function gewenst() {
        const alles = lees();
        const wil = new Map([...alles].filter(([p, v]) => !zelfde(begin.get(p), v)));
        for (const p of begin.keys()) if (!alles.has(p) && alles.get(hoger(p)[0])?.kind === "dir") wil.set(p, WEG);
        for (const { id, van, knoop } of bak.lijst()) {
            const loop = (k, p, oud, extra) => {
                const r = rij(k);
                // Een beginmap die deze versie van de site niet meer heeft, is hier een gewone map (zie `bouw`). Bij de server verandert er niets.
                const vanVroeger = r.kind === "dir" && daar.get(p)?.kind === "start";
                const v = { ...r, ...((vanVroeger || zelfde(begin.get(oud), r)) && BEGIN), oud, ...extra };
                alles.set(p, v);
                wil.set(p, v);
                if (k.type === "dir") for (const kind of Object.values(k.children)) loop(kind, `${p}/${kind.name}`, `${oud}/${kind.name}`);
            };
            loop(knoop, `trash/${id}`, kort(van), { original_path: kort(van) });
        }
        return { alles, wil };
    }

    /**
     * Wat er naar de server moet (`mee`), en wat alleen in deze tab kan staan met de reden (`niet`: pad, of `trash/<nummer>`).
     *
     * Elke rij die moet veranderen is een stap. Wat de oude plek van iets leegmaakt of overschrijft, mag pas mee als dat ding op zijn nieuwe plek
     * ook mee kan. Andersom niet: blijft de oude plek vol, dan staat het er alleen dubbel. Een ding in de prullenbak is een geheel: van een map
     * waar een deel van ontbreekt, is niet te zien wat. Wat aan elkaar vastzit heeft in `mee` hetzelfde nummer (`group`), en wat er een oude plek
     * overneemt `replaces`. Dan kan ook de server er iets uit weglaten zonder dat er iets verdwijnt.
     *
     * Plekken waar misschien nog iets van ons aankwam en waar nu niets hoort te staan, ruimen we op zolang dat past, ook in `ruimte` bytes.
     */
    function verschil(grens, ruimte = Infinity) {
        const { alles, wil } = gewenst();
        const stappen = new Map();
        const stap = (p, v) => stappen.set(p, { p, v, d: daar.get(p), eist: [], voor: [], reden: undefined, door: null });
        const laatStaan = (p) => vreemd.has(dingVan(p)) || (vreemd.has(p) && alles.has(dingVan(p)));
        for (const p of new Set([...daar.keys(), ...onbekend.keys()])) if (!wil.has(p) && !botst.has(p) && !laatStaan(p)) stap(p, null);
        for (const [p, v] of wil) if (!zelfde(daar.get(p), v) || onbekend.has(p)) stap(p, v);

        /** `s` mag alleen mee als `van` ook mee kan. */
        function eis(s, van) {
            s.eist.push(van);
            van.voor.push(s);
        }
        const dingen = new Map();
        for (const s of stappen.values()) {
            if (!inBak(s.p)) continue;
            const top = dingen.get(dingVan(s.p));
            if (top) {
                eis(s, top);
                eis(top, s);
            } else dingen.set(dingVan(s.p), s);
        }
        /** `u` gaat over de plek heen waar nu nog staat wat hier in `s` zit. Komt daar een map, dan doet alles wat daarin komt dat ook. */
        function gaatOver(u, s) {
            if (!u || u === s) return;
            u.vervangt = true;
            const erin = u.v?.kind === "dir" ? [...stappen.values()].filter((x) => x.v && x !== s && x.p.startsWith(`${u.p}/`)) : [];
            for (const x of [u, ...erin]) eis(x, s);
        }
        /** Waar iets misschien ook staat: elke plek waar we het heen stuurden zonder antwoord. */
        const gestuurd = new Map();
        for (const w of [...onbekend.values()].flat()) for (const [ding, p] of dingIn.get(w)) gestuurd.set(ding, [...(gestuurd.get(ding) || []), p]);
        for (const [p, { knoop }] of alles) {
            const s = stappen.get(p);
            if (!s) continue;
            const ding = wie(knoop);
            // Jouw versie gaat pas over de andere heen als die andere ook echt in de prullenbak past.
            gaatOver(stappen.get(vervangen.get(ding)), s);
            for (const plek of [...(gestuurd.get(ding) || []), plekBij(ding)].filter(Boolean)) {
                // De stap die de oude plek leegmaakt: die rij zelf, of een beginmap erboven die nu weg is of een bestand werd.
                const maaktLeeg = (q) => stappen.has(q) && (q === plek || geenMap(stappen.get(q).v));
                gaatOver(stappen.get([plek, ...hoger(plek)].find(maaktLeeg)), s);
            }
        }

        const kan = (s) => s.reden === undefined;
        const kanNiet = (s, reden, door = s) => Object.assign(s, { reden, door });
        /** Deze stappen kunnen niet. Wat een ervan nodig heeft, kan dan ook niet. */
        function geefDoor(rij) {
            for (const s of rij) for (const x of s.voor) if (kan(x)) rij.push(kanNiet(x, s.reden, s.door));
        }
        /** Waarom dit op deze plek niet kan, los van al het andere. */
        function eigenReden({ p, v }) {
            const eerder = geweigerd.get(p);
            return v && (padFout(v.oud ?? p) || (teGroot(v.content, grens.file_bytes) && `A saved file can be ${grens.file_bytes / 1024} KB at most.`)
                || (eerder && eerder.inhoud === v.content && eerder.reden));
        }
        // Zonder reden: dit wacht op een keuze van de speler, en daar staat al een vraag over.
        const wacht = [...botst].filter((p) => stappen.has(p)).map((p) => kanNiet(stappen.get(p), ""));
        geefDoor([...stappen.values()].filter((s) => kan(s) && eigenReden(s)).map((s) => kanNiet(s, eigenReden(s))));
        geefDoor(wacht);

        /** Onder een bestand kan niets staan: de server weigert dan alles tegelijk. Blijft er zo'n rij staan, dan wacht wat ermee botst ook. */
        function pas() {
            const na = new Map(daar);
            for (const s of stappen.values()) {
                if (!kan(s)) continue;
                if (s.v) na.set(s.p, s.v);
                else na.delete(s.p);
            }
            // Wat misschien aankwam kan er ook staan, zolang we die plek zelf niet meesturen.
            for (const [p, ws] of onbekend) if (!(stappen.has(p) && kan(stappen.get(p))) && ws.some((w) => w.kind === "text")) na.set(p, { kind: "text" });
            const open = (p) => Boolean(stappen.get(p)?.v) && kan(stappen.get(p));
            for (const [p, r] of na) {
                for (const b of r.kind === "gone" ? [] : hoger(p)) {
                    if (na.get(b)?.kind !== "text") continue;
                    const [een, ander] = open(p) ? [p, b] : [b, p];
                    if (open(een)) geefDoor([kanNiet(stappen.get(een), stappen.get(ander)?.reden || "")]);
                }
            }
        }
        /** Wat nog kan, in groepen van stappen die aan elkaar vastzitten. */
        function groepen() {
            const uit = [];
            const gehad = new Set();
            for (const eerste of stappen.values()) {
                if (!kan(eerste) || gehad.has(eerste)) continue;
                const groep = new Set([eerste]);
                for (const s of groep) for (const x of [...s.eist, ...s.voor]) if (kan(x)) groep.add(x);
                for (const s of groep) gehad.add(s);
                uit.push([...groep]);
            }
            return uit;
        }
        /** Wat een stap erbij zet, per grens. Uitrekenen kost tijd bij veel tekst, dus hooguit een keer. */
        function erbij(s) {
            if (!s.erbij) {
                const [v, d] = [maat(s.v), maat(s.d)];
                s.erbij = Object.fromEntries(TELT.map((k) => [k, v[k] - d[k]]));
            }
            return s.erbij;
        }
        const al = Object.fromEntries(TELT.map((k) => [k, 0]));
        for (const d of daar.values()) for (const [k, n] of Object.entries(maat(d))) al[k] += n;
        const vol = (te) => `${te === "gone" ? "Too many start files were removed." : `Your storage is full (${te === "bytes" ? `${grens.bytes / 1024} KB` : `${grens[te]} ${te}`}).`}${bak.lijst().length ? " Emptying the Trash gives room." : ""}`;
        /** Een groep past, of past niet. Wat plek vrijmaakt gaat eerst, dan wat al bewaard was of verhuist, dan pas wat nieuw is. */
        function verdeel() {
            const tel = { ...al };
            const rij = groepen().map((g) => {
                const bij = Object.fromEntries(TELT.map((k) => [k, g.reduce((n, s) => n + erbij(s)[k], 0)]));
                return { g, bij, rang: TELT.every((k) => bij[k] <= 0) ? 0 : g.length > 1 || g[0].d ? 1 : 2 };
            });
            for (const { g, bij } of rij.sort((a, b) => a.rang - b.rang)) {
                // Wat er al te veel was, mag blijven zolang het niet groeit.
                const te = TELT.find((k) => bij[k] > 0 && tel[k] + bij[k] > grens[k]);
                if (te) for (const s of g) kanNiet(s, vol(te), s.v?.kind === "gone" && g.length > 1 ? null : s);
                else for (const k of TELT) tel[k] += bij[k];
            }
        }
        for (let dicht = -1, nu = 0; nu !== dicht;) {
            dicht = nu;
            pas();
            verdeel();
            nu = [...stappen.values()].filter((s) => !kan(s)).length;
        }

        const mee = [];
        const opruimen = new Map();
        groepen().filter((g) => g.length > 1).forEach((g, i) => g.forEach((s) => { s.nummer = i + 1; }));
        for (const { p, v, d, nummer, vervangt } of [...stappen.values()].filter(kan)) {
            const w = v ? { path: p, kind: v.kind, content: v.content, executable: v.executable, rev: d ? d.rev : 0, ...(v.original_path && { original_path: v.original_path }), ...(v.knoop && { updated_at: datum(v.op) }) }
                : { path: p, kind: null, rev: d ? d.rev : 0 };
            if (nummer) w.group = nummer;
            if (vervangt && v && v.kind !== "gone") w.replaces = true;
            const terug = v || !begin.has(p) ? [] : [...alles].filter(([q]) => !wil.has(q) && (q === p || q.startsWith(`${p}/`)));
            dingIn.set(w, new Map((v?.knoop ? [[p, v]] : terug).map(([q, { knoop }]) => [wie(knoop), q])));
            if (v || d || alles.has(p)) mee.push(w);
            else opruimen.set(geheel(p), [...(opruimen.get(geheel(p)) || []), w]);
        }
        // Van het laatste is de kans het grootst dat het er staat, dus dat gaat voor.
        const groot = (rijen) => (ruimte < Infinity ? bytes(JSON.stringify(rijen)) : 0);
        let vrij = ruimte - groot(mee);
        for (const rijen of [...opruimen.values()].reverse()) {
            vrij -= groot(rijen);
            if (vrij < 0 || mee.length + rijen.length > grens.changes) break;
            mee.push(...rijen);
        }
        naBewaren.set(mee, [...alles].filter(([p]) => !stappen.has(p) || kan(stappen.get(p))).map(([p, { knoop }]) => [wie(knoop), p]));

        const niet = new Map();
        const blijft = [...stappen.values()].filter((s) => s.reden && s.v && (s.v.kind !== "gone" || s.door === s));
        // Wat zelf niet kan eerst: van de rest is dat de reden.
        for (const { p, reden, door } of blijft.sort((a, b) => Number(b.door === b) - Number(a.door === a))) {
            const wat = geheel(p);
            if (niet.has(lang(wat))) continue;
            const oud = alles.has(wat) && plekBij(wie(alles.get(wat).knoop));
            niet.set(lang(wat), `${door?.p === p || inBak(p) ? reden : "It belongs to a change that cannot be saved."}${oud && oud !== wat ? ` After a reload it is back in ${inBak(oud) ? "the Trash" : "its old place"}.` : ""}`);
        }
        return { mee, niet };
    }

    /** Wat we ooit zonder antwoord naar deze plek stuurden, en wat er bij de server nu echt staat: kwam het aan, of kwam een later verzoek met hetzelfde aan? */
    function herkenGestuurd(p) {
        for (const w of onbekend.get(p) || []) for (const [ding, q] of dingIn.get(w)) if (w.kind ? zelfde(daar.get(p), w) : nogBegin(q)) staatOp(ding, q);
    }
    /** Onthoud waar de server alles heeft wat hier en daar hetzelfde is. */
    function herken() {
        const { alles, wil } = gewenst();
        for (const [p, { knoop }] of alles) if (zelfde(daar.get(p), wil.get(p))) staatOp(wie(knoop), p);
    }

    /** Doe iets op dit pad zonder dat de map erboven daardoor vandaag veranderd lijkt. */
    function metDatum(pad, doe) {
        const map = fs.get(mapVan(pad));
        const was = map && map.modifiedAt;
        const uit = doe();
        if (map) map.modifiedAt = Math.max(was, fs.get(pad)?.modifiedAt || 0);
        return uit;
    }
    /** Staat hier iets bij de server? */
    const staat = (p) => daar.has(p) && daar.get(p).kind !== "gone";
    /**
     * Haal weg wat hier staat. Wat `houd` wil houden blijft, en dan is het antwoord false. Ook wat de server hieronder heeft blijft: een ander
     * apparaat gooide deze map dan weg zonder te weten dat er intussen iets bij kwam. De mappen waar dat in zit, blijven ook.
     */
    function ruim(pad, houd, boven = true) {
        let kon = true;
        for (const k of fs.list(pad)) kon = ruim(k.path, houd, false) && kon;
        if (houd(kort(pad))) return false;
        if ((boven || !staat(kort(pad))) && !fs.list(pad).length) metDatum(pad, () => fs.remove(pad));
        return kon;
    }
    /**
     * Maak dat het hier zo staat. Zonder rij is dat zoals de VM begint, behalve wat zelf een rij heeft en wat in iets zit dat weg is. Geeft
     * false als er iets in de weg staat dat moet blijven.
     */
    function zetNeer(p, rij, houd = () => false) {
        const wordt = rij ? [[p, rij]] : [...begin].filter(([q]) => (q === p || q.startsWith(`${p}/`)) && nogBegin(q));
        if (!wordt.length || wordt[0][1].kind === "gone") {
            if (fs.exists(lang(p))) ruim(lang(p), houd);
            return true;
        }
        return wordt.every(([q, v]) => {
            const pad = lang(q);
            const isMap = v.kind === "dir";
            for (let m = mapVan(pad); m !== "/"; m = mapVan(m)) if (fs.exists(m) && !fs.isDir(m)) ruim(m, houd);
            if (fs.exists(pad) && fs.isDir(pad) !== isMap) {
                const kon = ruim(pad, houd);
                if (fs.exists(pad)) return kon;             // de server heeft er iets in staan, dus daar is dit ook een map
            }
            return metDatum(pad, () => {
                if (!fs.mkdir(isMap ? pad : mapVan(pad), { recursive: true }).ok) return false;
                const r = isMap ? { ok: true, node: fs.get(pad) } : fs.write(pad, v.content, { create: true });
                if (!r.ok) return false;
                if (!isMap && Boolean(r.node.flags && r.node.flags.executable) !== v.executable) fs.setFlag(pad, "executable", v.executable);
                r.node.modifiedAt = v.op ?? tijd(v.updated_at);
                return true;
            });
        });
    }

    /** Elke knoop van een map, met die op dezelfde plek in de kopie ervan. */
    const naastElkaar = (was, wordt) => [[was, wordt], ...(was.type === "dir" ? Object.values(was.children).flatMap((k) => naastElkaar(k, wordt.children[k.name])) : [])];
    /** Een vrije plek naast dit pad. Wordt dat te lang om te bewaren, dan een map hoger, net als bij de server. */
    function plekNaast(pad, isMap, map = mapVan(pad)) {
        const vrij = plak(map, vrijeNaam(fs, map, basis(pad), isMap));
        return kort(vrij).length > MAX_PAD ? plekNaast(pad, isMap, mapVan(map)) : vrij;
    }
    const maakLos = (pad, rij, r = rij) => looseNode(basis(pad), rij.kind === "dir" ? null : rij.content, { owner: fs.username, executable: rij.executable, modifiedAt: tijd(r.updated_at) });
    /**
     * Een ding uit de prullenbak van de server, met alles erin. Een beginbestand dat deze versie van de site niet meer heeft, slaan we over: daar
     * zit geen werk van de speler in. Zat er in zo'n beginmap wel iets, dan is het hier een gewone map. Staat er iets in dat we niet kennen, dan
     * is het antwoord null.
     */
    function bouw(rijen) {
        const [top] = rijen;
        if (!inBak(top.path) || !top.original_path) return null;
        const mappen = new Set(rijen.map((r) => hoger(r.path)[0]));
        const knopen = new Map();
        for (const r of rijen) {
            const oud = top.original_path + r.path.slice(top.path.length);
            const w = r.kind !== "start" ? r : mappen.has(r.path) ? MAP : begin.get(oud);
            const map = knopen.get(hoger(r.path)[0]);
            if (!w && r !== top) {
                vreemd.add(r.path);
                continue;
            }
            if (!w || !["text", "dir"].includes(w.kind) || (r !== top && map?.type !== "dir")) return null;
            const knoop = maakLos(oud, w, r);
            knopen.set(r.path, knoop);
            if (map) map.children[knoop.name] = knoop;
        }
        return knopen.get(top.path);
    }
    /** Een ding komt of gaat altijd in zijn geheel, en verandert nooit. Er valt hier dus niets te kiezen. */
    function neemBakOver(oud, vanOns) {
        const perDing = (m) => {
            const uit = new Map();
            for (const r of [...m.values()].filter((x) => inBak(x.path)).sort((x, y) => (x.path < y.path ? -1 : 1))) uit.set(dingVan(r.path), [...(uit.get(dingVan(r.path)) || []), r]);
            return uit;
        };
        const [was, is] = [perDing(oud), perDing(daar)];
        const id = (ding) => ding.slice("trash/".length);
        for (const ding of was.keys()) if (!is.has(ding)) bak.pak(id(ding));        // ergens anders teruggezet of gewist, of verlopen
        vreemd.clear();
        for (const [ding, rijen] of is) {
            const knoop = bouw(rijen);
            if (!knoop) vreemd.add(ding);
            else if (!was.has(ding) && !bak.geef(id(ding)) && !vanOns(ding)) bak.leg(lang(rijen[0].original_path), knoop, { id: id(ding), op: tijd(rijen[0].trashed_at) });
        }
    }

    /**
     * De server heeft dit (een volledige lijst). Wat daar veranderde en hier niet, nemen we over; wat aan twee kanten veranderde, botst.
     * Ook het eerste keer laden gaat hierlangs: dan is er hier nog niets veranderd. Onze versie van wat in `ernaast` staat (oude plek -> nieuwe
     * plek) heeft de server al naast de andere gezet. Is er hier sindsdien niets aan veranderd, dan valt er dus niets meer te kiezen. `zeker`: de
     * server nam net een verzoek van deze pagina aan. Wat daarvoor wegging en er nu niet staat, komt dus ook niet meer.
     */
    function neemOver(rijen, ernaast = {}, zeker = false) {
        const { wil } = gewenst();
        const oud = daar;
        const legdeErnaast = (p) => Object.hasOwn(ernaast, p) && (onbekend.get(p) || []).some((w) => zelfde(w, wil.get(p)));
        // Is er iets onbevestigds van ons onderweg dat anders is dan wat hier nu staat, dan kan de server al verder zijn dan wat we weten. Ook dan
        // is het hier veranderd: anders verving een nieuw bestand van een ander stil wat de speler net heen en weer hernoemde.
        const onderweg = (p) => (onbekend.get(p) || []).some((w) => (w.kind ? !zelfde(w, wil.get(p)) : wil.has(p)));
        const los = (p) => (!zelfde(wil.get(p), oud.get(p)) || onderweg(p)) && !legdeErnaast(p);
        daar = new Map(rijen.map((r) => [r.path, r]));
        const rev = (m, p) => (m.has(p) ? m.get(p).rev : 0);
        const anders = [...new Set([...oud.keys(), ...daar.keys()])].filter((p) => !inBak(p) && rev(oud, p) !== rev(daar, p)).sort();
        const vanOns = (p) => (onbekend.get(p) || []).some((w) => (w.kind ? zelfde(daar.get(p), w) : !daar.has(p)));
        const doe = (p) => {
            botst.delete(p);
            if (vanOns(p) || zelfde(wil.get(p), daar.get(p))) return;
            if (los(p) || !zetNeer(p, daar.get(p), los)) botst.add(p);
        };
        // Weghalen van onder naar boven, neerzetten van boven naar onder.
        anders.filter((p) => !staat(p)).reverse().forEach(doe);
        anders.filter(staat).forEach(doe);
        neemBakOver(oud, vanOns);
        // Wat vanaf een oudere stand vertrok, komt niet meer aan, op `komtNog` na. Staat er later toch hetzelfde, dan is dat werk van een ander apparaat.
        for (const [p, versies] of [...onbekend]) {
            herkenGestuurd(p);
            const nog = zeker ? [] : versies.filter((w) => w.rev === rev(daar, p) || komtNog.has(w));
            if (nog.length) onbekend.set(p, nog);
            else onbekend.delete(p);
        }
        herken();
    }

    return {
        verschil,
        neemOver,
        /** De server heeft deze wijzigingen aangenomen. */
        bevestigd(mee, rev) {
            for (const { path, kind, content, executable } of mee) {
                if (kind) daar.set(path, { path, kind, content, executable, rev });
                else daar.delete(path);
            }
            for (const { path } of mee) {
                herkenGestuurd(path);
                onbekend.delete(path);
            }
            for (const [ding, p] of naBewaren.get(mee) || []) staatOp(ding, p);
        },
        /** Kwam er ooit iets niet aan, voor zover we weten, en staat dat nog open? */
        twijfelt: () => onbekend.size > 0,
        /** Er kwam geen antwoord: misschien staat het er, misschien niet. `weg`: dit ging mee toen de pagina uit beeld ging. */
        zonderAntwoord(mee, weg = false) {
            for (const w of mee) {
                const eerder = onbekend.get(w.path) || [];
                const al = eerder.find((x) => x.rev === w.rev && zelfde(x, w));
                if (al) dingIn.set(al, new Map([...dingIn.get(al), ...dingIn.get(w)]));      // dezelfde tekst, en misschien nu van een ander bestand
                else onbekend.set(w.path, [...eerder, w]);
                if (weg) komtNog.add(al || w);
            }
        },
        /** De server nam een verzoek aan. Wat eerder wegging en nog onderweg is, komt nu te laat. */
        aangenomen() { komtNog = new WeakSet(); },
        weiger(wijziging, reden) { geweigerd.set(wijziging.path, { inhoud: wijziging.content, reden }); },
        botsingen: () => [...botst].map(lang),
        /**
         * De speler koos: overal wat hier staat (`true`), of overal wat het andere apparaat bewaarde (`false`). Wat hij niet kiest, gaat naar de
         * prullenbak. Met `null` kiest niemand, omdat de pagina weggaat: dan komt onze versie naast de andere te staan, met een nummer. Geeft
         * daarvan de oude en de nieuwe plek.
         */
        losOp(mijn) {
            const paden = [...botst].sort();
            const ernaast = {};
            botst.clear();
            for (const p of paden) {
                const d = daar.get(p);
                if (mijn) {
                    if (d?.kind !== "text") continue;
                    const ander = maakLos(lang(p), d);
                    vervangen.set(wie(ander), p);
                    bak.leg(lang(p), ander);
                    continue;
                }
                // Wat hier staat. Komt er iets, dan kan dat ook een bestand zijn op de plek van een map erboven: daar komt dan een map.
                const komt = d ? d.kind !== "gone" : begin.has(p);
                const pad = [p, ...(komt ? hoger(p) : [])].map(lang).find((q) => fs.exists(q) && (q === lang(p) || !fs.isDir(q)));
                const mijne = pad && fs.get(pad);
                const kopie = mijne && cloneNode(mijne, fs.username);
                const paren = kopie ? naastElkaar(mijne, kopie) : [];
                const past = zetNeer(p, d);
                // Past het hier niet, dan blijft de vraag staan: anders lijkt het straks alsof de speler het weggooide.
                if (!past) botst.add(p);
                if (!kopie) continue;
                for (const [was, wordt] of paren) {
                    namen.set(wordt, wie(was));
                    namen.delete(was);                          // hier staat nu de andere versie in
                }
                const naast = mijn === null && fs.graft(plekNaast(pad, mijne.type === "dir"), kopie);
                if (naast && naast.ok) ernaast[kort(pad)] = kort(naast.path);
                else bak.leg(pad, kopie);
            }
            herken();
            return ernaast;
        },
        /** Er is niets meer bewaard: vanaf nu telt alles hier als nieuw. */
        vergeet() {
            daar = new Map();
            botst.clear();
            geweigerd.clear();
            onbekend.clear();
            vreemd.clear();
            bekend = new WeakMap();
        }
    };
}
