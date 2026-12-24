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
    /** De speler koos zijn eigen versie. De andere (deze knoop) ligt in de prullenbak, en stond bij de server op dit pad. */
    const vervangen = new WeakMap();
    /** Onder welk pad de server een knoop heeft. Een knoop houdt zijn plek in het geheugen als hij verhuist, dus zo is te zien waarheen. */
    let bekend = new WeakMap();
    const vanBegin = new WeakMap([...begin].map(([p, { knoop }]) => [knoop, p]));
    const vandaan = (knoop) => bekend.get(knoop) ?? vanBegin.get(knoop);
    /** De server heeft deze knoop nu op dit pad. Voor welke versie hij ooit moest wijken, doet er dan niet meer toe. */
    const staatOp = (knoop, p) => {
        bekend.set(knoop, p);
        vervangen.delete(knoop);
    };
    /** Een kopie die naar de prullenbak gaat in plaats van het origineel. Voor de server is het hetzelfde ding, dat verhuist. */
    function erf(van, naar) {
        for (const m of [bekend, vanBegin]) if (m.has(van)) m.set(naar, m.get(van));
        for (const w of [...onbekend.values()].flat()) if (knoopVan.get(w) === van) knoopVan.set(w, naar);
        if (van.type === "dir") for (const k of Object.values(van.children)) erf(k, naar.children[k.name]);
    }
    /** Bij een stapel van `verschil`: welke knoop er in een wijziging zit, en waar elke knoop staat als de server de stapel aanneemt. */
    const knoopVan = new WeakMap();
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
     * Elke rij die moet veranderen is een stap. Verhuisde er iets, dan horen de stap op de oude en op de nieuwe plek bij elkaar, en gaan ze
     * samen mee of samen niet. Een ding in de prullenbak is ook een geheel: van een map waar een deel van ontbreekt, is niet te zien wat. Wat bij
     * elkaar hoort heeft in `mee` hetzelfde nummer (`group`), zodat ook de server het niet uit elkaar haalt.
     */
    function verschil(grens) {
        const { alles, wil } = gewenst();
        const stappen = new Map();
        const stap = (p, v) => {
            const s = { p, v, d: daar.get(p), was: null };
            s.groep = { stappen: [s] };
            stappen.set(p, s);
        };
        const laatStaan = (p) => vreemd.has(dingVan(p)) || (vreemd.has(p) && alles.has(dingVan(p)));
        for (const p of new Set([...daar.keys(), ...onbekend.keys()])) if (!wil.has(p) && !botst.has(p) && !laatStaan(p)) stap(p, null);
        for (const [p, v] of wil) if (!zelfde(daar.get(p), v) || onbekend.has(p)) stap(p, v);

        function samen(a, b) {
            const [groot, klein] = a.groep.stappen.length < b.groep.stappen.length ? [b.groep, a.groep] : [a.groep, b.groep];
            if (groot === klein) return;
            for (const s of klein.stappen) s.groep = groot;
            groot.stappen.push(...klein.stappen);
        }
        const dingen = new Map();
        for (const s of stappen.values()) {
            const ding = inBak(s.p) && dingVan(s.p);
            if (dingen.has(ding)) samen(dingen.get(ding), s);
            else if (ding) dingen.set(ding, s);
        }
        /** Waar een knoop misschien ook staat: elke plek waar we hem heen stuurden zonder antwoord. */
        const gestuurd = new Map();
        for (const [p, versies] of onbekend) for (const k of versies.map((w) => knoopVan.get(w)).filter(Boolean)) gestuurd.set(k, [...(gestuurd.get(k) || []), p]);
        for (const [p, { knoop }] of alles) {
            if (!stappen.has(p)) continue;
            // Jouw versie gaat pas over de andere heen als die andere ook echt in de prullenbak past.
            const over = stappen.get(vervangen.get(knoop));
            if (over) samen(stappen.get(p), over);
            const was = vandaan(knoop);
            const opZijnPlek = alles.get(was);
            const kopie = opZijnPlek && vandaan(opZijnPlek.knoop) === was;          // daar staat een ander, dus van die plek verhuisde niets
            for (const plek of [...(gestuurd.get(knoop) || []), ...(was === undefined || kopie ? [] : [was])]) {
                if (plek === p) continue;
                // De stap die de oude plek leegmaakt: die rij zelf, of een beginmap erboven die nu weg is of een bestand werd.
                const uit = [plek, ...hoger(plek)].find((q) => stappen.has(q) && !botst.has(q) && (q === plek || (geenMap(stappen.get(q).v) && !geenMap(daar.get(q)))));
                if (!uit) continue;
                stappen.get(p).was = uit;
                samen(stappen.get(p), stappen.get(uit));
            }
        }
        const groepen = [...new Set([...stappen.values()].map((s) => s.groep))];
        groepen.filter((g) => g.stappen.length > 1).forEach((g, i) => { g.nummer = i + 1; });

        /** Waarom een stap niet kan. Leeg: hij wacht op een keuze van de speler, en daar staat al een vraag over. */
        function reden({ p, v }) {
            if (botst.has(p)) return "";
            if (!v) return undefined;
            const eerder = geweigerd.get(p);
            return padFout(v.oud ?? p) || (teGroot(v.content, grens.file_bytes) && `A saved file can be ${grens.file_bytes / 1024} KB at most.`)
                || (eerder && eerder.inhoud === v.content && eerder.reden) || undefined;
        }
        for (const g of groepen) {
            for (const s of g.stappen) {
                if (g.reden) break;
                g.reden = reden(s) ?? g.reden;
                if (g.reden) g.door = s;
            }
            if (g.reden !== undefined) continue;
            g.erbij = Object.fromEntries(TELT.map((k) => [k, 0]));
            for (const { v, d } of g.stappen) for (const [r, keer] of [[v, 1], [d, -1]]) for (const [k, n] of Object.entries(maat(r))) g.erbij[k] += keer * n;
        }

        const open = (p) => Boolean(stappen.get(p)?.v) && stappen.get(p).groep.reden === undefined;
        /** Onder een bestand kan niets staan: de server weigert dan alles tegelijk. Blijft er zo'n rij staan, dan wacht wat ermee botst ook. */
        function pas() {
            const na = new Map(daar);
            for (const { p, v, groep } of stappen.values()) {
                if (groep.reden !== undefined) continue;
                if (v) na.set(p, v);
                else na.delete(p);
            }
            for (const [p, r] of na) {
                for (const b of r.kind === "gone" ? [] : hoger(p)) {
                    if (na.get(b)?.kind !== "text") continue;
                    const [wacht, om] = open(p) ? [p, b] : [b, p];
                    if (open(wacht)) stappen.get(wacht).groep.reden = stappen.get(om)?.groep.reden || "";
                }
            }
        }
        // Wat plek vrijmaakt gaat eerst, dan wat al bewaard was of verhuist, dan pas wat nieuw is. Wat er al te veel was, mag blijven zolang het niet groeit.
        const rang = (g) => (!g.erbij || TELT.every((k) => g.erbij[k] <= 0) ? 0 : g.stappen.length > 1 || g.stappen[0].d ? 1 : 2);
        const volgorde = groepen.map((g) => [rang(g), g]).sort(([a], [b]) => a - b).map(([, g]) => g);
        const al = Object.fromEntries(TELT.map((k) => [k, 0]));
        for (const d of daar.values()) for (const [k, n] of Object.entries(maat(d))) al[k] += n;
        const vol = (te) => `${te === "gone" ? "Too many start files were removed." : `Your storage is full (${te === "bytes" ? `${grens.bytes / 1024} KB` : `${grens[te]} ${te}`}).`}${bak.lijst().length ? " Emptying the Trash gives room." : ""}`;
        for (let dicht = -1, nu = 0; nu !== dicht;) {
            dicht = nu;
            pas();
            const tel = { ...al };
            for (const g of volgorde) {
                if (g.reden !== undefined) continue;
                const te = TELT.find((k) => g.erbij[k] > 0 && tel[k] + g.erbij[k] > grens[k]);
                if (te) g.reden = vol(te);
                else for (const k of TELT) tel[k] += g.erbij[k];
            }
            nu = groepen.filter((g) => g.reden !== undefined).length;
        }

        const mee = [];
        /** Plekken waar misschien nog iets van ons aankwam, en waar niets hoort te staan. Is er veel anders, dan gaan die een volgende keer mee. */
        const opruimen = [];
        const niet = new Map();
        for (const s of stappen.values()) {
            const { p, v, d, was, groep } = s;
            if (groep.reden === undefined) {
                const w = v ? { path: p, kind: v.kind, content: v.content, executable: v.executable, rev: d ? d.rev : 0, ...(v.original_path && { original_path: v.original_path }), ...(v.knoop && { updated_at: datum(v.op) }) }
                    : { path: p, kind: null, rev: d ? d.rev : 0 };
                if (groep.nummer) w.group = groep.nummer;
                if (v) knoopVan.set(w, v.knoop);
                (v || d ? mee : opruimen).push(w);
            } else if (groep.reden && v && (v.kind !== "gone" || groep.stappen.length === 1)) {
                const wat = inBak(p) ? dingVan(p) : lang(p);
                const zin = !groep.door || groep.door === s || inBak(p) ? groep.reden : "It belongs to a change that cannot be saved.";
                if (was || !niet.has(wat)) niet.set(wat, `${zin}${was ? ` After a reload it is back in ${inBak(was) ? "the Trash" : "its old place"}.` : ""}`);
            }
        }
        mee.push(...opruimen.slice(0, Math.max(0, grens.changes - mee.length)));
        naBewaren.set(mee, [...alles].filter(([p]) => !stappen.has(p) || stappen.get(p).groep.reden === undefined).map(([p, { knoop }]) => [knoop, p]));
        return { mee, niet };
    }

    /** Onthoud waar de server alles heeft wat hier en daar hetzelfde is. */
    function herken() {
        const { alles, wil } = gewenst();
        for (const [p, { knoop }] of alles) if (zelfde(daar.get(p), wil.get(p))) staatOp(knoop, p);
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
        const heeftRij = (q) => daar.has(q) || hoger(q).some((m) => geenMap(daar.get(m)));
        const wordt = rij ? [[p, rij]] : [...begin].filter(([q]) => (q === p || q.startsWith(`${p}/`)) && !heeftRij(q));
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
        const los = (p) => !zelfde(wil.get(p), oud.get(p)) && !legdeErnaast(p);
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
            for (const w of versies) if (w.kind && knoopVan.get(w) && zelfde(daar.get(p), w)) staatOp(knoopVan.get(w), p);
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
                onbekend.delete(path);
                if (kind) daar.set(path, { path, kind, content, executable, rev });
                else daar.delete(path);
            }
            for (const [knoop, p] of naBewaren.get(mee) || []) staatOp(knoop, p);
        },
        /** Er kwam geen antwoord: misschien staat het er, misschien niet. `weg`: dit ging mee toen de pagina uit beeld ging. */
        zonderAntwoord(mee, weg = false) {
            for (const w of mee) {
                const eerder = onbekend.get(w.path) || [];
                const al = eerder.find((x) => x.rev === w.rev && zelfde(x, w));
                if (al) knoopVan.set(al, knoopVan.get(w));          // dezelfde tekst, en misschien nu van een ander bestand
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
                    vervangen.set(ander, p);
                    bak.leg(lang(p), ander);
                    continue;
                }
                // Wat hier staat. Komt er iets, dan kan dat ook een bestand zijn op de plek van een map erboven: daar komt dan een map.
                const komt = d ? d.kind !== "gone" : begin.has(p);
                const pad = [p, ...(komt ? hoger(p) : [])].map(lang).find((q) => fs.exists(q) && (q === lang(p) || !fs.isDir(q)));
                const mijne = pad && fs.get(pad);
                const kopie = mijne && cloneNode(mijne, fs.username);
                if (kopie) erf(mijne, kopie);
                const past = zetNeer(p, d);
                // Past het hier niet, dan blijft de vraag staan: anders lijkt het straks alsof de speler het weggooide.
                if (!past) botst.add(p);
                if (!kopie || (!past && fs.get(pad) === mijne)) continue;
                const naast = mijn === null && fs.graft(plak(mapVan(pad), vrijeNaam(fs, mapVan(pad), basis(pad), mijne.type === "dir")), kopie);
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
