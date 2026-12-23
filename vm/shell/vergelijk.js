/**
 * Wat staat hier, en wat staat bij de server? De rekenkant van de opslag, zonder netwerk en zonder scherm (die zitten in opslag.js).
 *
 * Er wordt alleen bewaard wat verschilt van de bestanden waar de VM mee begint: eigen bestanden en mappen, gewijzigde beginbestanden, en
 * welke beginbestanden zijn weggegooid ("gone", alleen het bovenste: wat erin zat is dan ook weg). Het verschil wordt steeds opnieuw
 * uitgerekend uit het hele bestandssysteem. Zo maakt het niet uit of een app, de terminal of een script iets deed.
 *
 * Een pad in de eigen map wordt bewaard als `~/...`: een naam bij Discord kan veranderen.
 */
import { mapVan, naamRegel } from "./bestanden.js";

/** De mappen in de wortel waar bewaard mag worden. Dezelfde lijst en grenzen als backend/services/vm_storage.py (keur_pad). */
const WORTELS = new Set(["downloads", "logs", "mail", "projects", "targets"]);
const MAX_DIEP = 6;
const MAX_PAD = 255;

const MAP = { kind: "dir", content: "", executable: false };
const WEG = { kind: "gone", content: "", executable: false };
const bytes = (tekst) => new TextEncoder().encode(tekst).length;
/** Een tekst heeft nooit minder bytes dan tekens. Wat al te lang is, wordt dus niet eerst omgezet: bij 850 grote bestanden stond de pagina anders stil. */
const teGroot = (tekst, hoogst) => tekst.length > hoogst || bytes(tekst) > hoogst;
const boven = (p) => p.slice(0, p.lastIndexOf("/"));
/** Twee keer niets is ook hetzelfde: allebei zoals de VM begint. */
export const zelfde = (a, b) => a === b || Boolean(a && b && a.kind === b.kind && a.content === b.content && a.executable === b.executable);

/** Waarom iets op dit (korte) pad niet bewaard kan worden, of null. */
export function padFout(pad) {
    const [begin, ...namen] = pad.split("/");
    const eigen = begin === "~" || (begin === "" && WORTELS.has(namen.shift()));
    if (!eigen || !namen.length) return "Files in this place are not saved.";
    if (pad.length > MAX_PAD) return "Its path is too long.";
    if (namen.length > MAX_DIEP) return `Folders can be ${MAX_DIEP} levels deep.`;
    return namen.map(naamRegel).find(Boolean) || null;
}

export function maakVergelijker(fs) {
    const lang = (p) => (p === "~" || p.startsWith("~/") ? fs.homePath + p.slice(1) : p);
    const kort = (p) => (p === fs.homePath || p.startsWith(`${fs.homePath}/`) ? `~${p.slice(fs.homePath.length)}` : p);

    /** Alles wat er nu staat, op /system na: kort pad -> { kind, content, executable }. */
    function lees() {
        const uit = new Map();
        const loop = (map) => {
            for (const k of fs.list(map)) {
                if (k.path === "/system") continue;
                uit.set(kort(k.path), k.type === "dir" ? MAP : { kind: "text", content: k.node.content, executable: Boolean(k.node.flags && k.node.flags.executable) });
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

    /** De rijen die er bij de server horen te staan. */
    function gewenst() {
        const nu = lees();
        const uit = new Map([...nu].filter(([p, v]) => !zelfde(begin.get(p), v)));
        for (const p of begin.keys()) if (!nu.has(p) && nu.get(boven(p)) === MAP) uit.set(p, WEG);
        return uit;
    }

    /** Wat er naar de server moet (`mee`), en wat alleen in deze tab kan staan met de reden (`niet`). */
    function verschil(grens) {
        const wil = gewenst();
        const mee = [];
        const niet = new Map();
        const tel = { files: 0, folders: 0, bytes: 0 };
        const maat = (v) => ({ files: Number(v?.kind === "text"), folders: Number(v?.kind === "dir"), bytes: v ? bytes(v.content) : 0 });
        const telt = (v, keer) => { for (const [k, n] of Object.entries(maat(v))) tel[k] += keer * n; };
        for (const [p, d] of daar) {
            if (wil.has(p) || botst.has(p)) telt(d, 1);
            else mee.push({ path: p, kind: null, rev: d.rev });
        }
        for (const p of onbekend.keys()) if (!wil.has(p) && !daar.has(p) && !botst.has(p)) mee.push({ path: p, kind: null, rev: 0 });
        /** Past het erbij, dan telt het meteen mee. Wat er al te veel was, mag blijven zolang het niet groeit. */
        const vol = (v, d) => {
            const erbij = maat(v);
            const eraf = maat(d);
            const te = Object.keys(tel).find((k) => erbij[k] > eraf[k] && tel[k] + erbij[k] - eraf[k] > grens[k]);
            if (!te) Object.keys(tel).forEach((k) => { tel[k] += erbij[k] - eraf[k]; });
            return te && `Your storage is full (${te === "bytes" ? `${grens.bytes / 1024} KB` : `${grens[te]} ${te}`}).`;
        };
        /** Hangt dit aan een vraag die nog openstaat? Onder een bestand kan niets staan, en de server weigert dan alles tegelijk. */
        const wacht = (p, v) => [...botst].some((q) => {
            const d = daar.get(q);
            return q === p || Boolean(d) && ((v.kind === "text" && d.kind !== "gone" && q.startsWith(`${p}/`)) || (d.kind === "text" && p.startsWith(`${q}/`)));
        });
        /** Mappen die niet passen op een plek waar bij de server nog een bestand staat, met de reden. Wat erin zit kan dan ook niet weg. */
        const klem = [];
        for (const [p, v] of wil) {
            const d = daar.get(p);
            if ((zelfde(d, v) && !onbekend.has(p)) || wacht(p, v)) continue;
            const eerder = geweigerd.get(p);
            const reden = padFout(p) || (teGroot(v.content, grens.file_bytes) && `A saved file can be ${grens.file_bytes / 1024} KB at most.`)
                || (eerder && eerder.inhoud === v.content && eerder.reden) || klem.find(([map]) => p.startsWith(map))?.[1] || vol(v, d);
            if (reden) niet.set(lang(p), reden);
            if (reden && v.kind === "dir" && d?.kind === "text") klem.push([`${p}/`, reden]);
            if (!reden) mee.push({ path: p, ...v, rev: d ? d.rev : 0 });
        }
        return { mee, niet };
    }

    /** Haal weg wat hier staat, behalve wat `houd` wil houden en de mappen waar dat in zit. */
    function ruim(pad, houd) {
        for (const k of fs.list(pad)) ruim(k.path, houd);
        if (!houd(kort(pad)) && !fs.list(pad).length) fs.remove(pad);
    }

    /** Maak dat het hier zo staat. Zonder rij: zoals de VM begint. Geeft false als er iets in de weg staat dat moet blijven. */
    function zetNeer(p, rij, houd = () => false) {
        const wordt = rij ? [[p, rij]] : [...begin].filter(([q]) => q === p || q.startsWith(`${p}/`));
        if (!wordt.length || wordt[0][1].kind === "gone") {
            if (fs.exists(lang(p))) ruim(lang(p), houd);
            return true;
        }
        return wordt.every(([q, v]) => {
            const pad = lang(q);
            const isMap = v.kind === "dir";
            for (let m = mapVan(pad); m !== "/"; m = mapVan(m)) if (fs.exists(m) && !fs.isDir(m)) ruim(m, houd);
            if (fs.exists(pad) && fs.isDir(pad) !== isMap) ruim(pad, houd);
            if (!fs.mkdir(isMap ? pad : mapVan(pad), { recursive: true }).ok) return false;
            const r = isMap ? { ok: true, node: fs.get(pad) } : fs.write(pad, v.content, { create: true });
            if (!r.ok) return false;
            if (!isMap && Boolean(r.node.flags && r.node.flags.executable) !== v.executable) fs.setFlag(pad, "executable", v.executable);
            if (v.updated_at) r.node.modifiedAt = Date.parse(v.updated_at);
            return true;
        });
    }

    /**
     * De server heeft dit (een volledige lijst). Wat daar veranderde en hier niet, nemen we over; wat aan twee kanten veranderde, botst.
     * Ook het eerste keer laden gaat hierlangs: dan is er hier nog niets veranderd.
     */
    function neemOver(rijen) {
        const wil = gewenst();
        const oud = daar;
        const los = (p) => !zelfde(wil.get(p), oud.get(p));
        daar = new Map(rijen.map((r) => [r.path, r]));
        const rev = (m, p) => (m.has(p) ? m.get(p).rev : 0);
        const anders = [...new Set([...oud.keys(), ...daar.keys()])].filter((p) => rev(oud, p) !== rev(daar, p)).sort();
        const vanOns = (p) => (onbekend.get(p) || []).some((w) => (w.kind ? zelfde(daar.get(p), w) : !daar.has(p)));
        const doe = (p) => {
            botst.delete(p);
            if (vanOns(p) || zelfde(wil.get(p), daar.get(p))) return;
            if (los(p) || !zetNeer(p, daar.get(p), los)) botst.add(p);
        };
        // Weghalen van onder naar boven, neerzetten van boven naar onder.
        const staat = (p) => daar.has(p) && daar.get(p).kind !== "gone";
        anders.filter((p) => !staat(p)).reverse().forEach(doe);
        anders.filter(staat).forEach(doe);
        // Wat vanaf een oudere stand vertrok, komt niet meer aan. Staat er later toch hetzelfde, dan is dat werk van een ander apparaat.
        for (const [p, versies] of [...onbekend]) {
            const nog = versies.filter((w) => w.rev === rev(daar, p));
            if (nog.length) onbekend.set(p, nog);
            else onbekend.delete(p);
        }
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
        },
        /** Er kwam geen antwoord: misschien staat het er, misschien niet. */
        zonderAntwoord(mee) {
            for (const w of mee) {
                const eerder = onbekend.get(w.path) || [];
                if (!eerder.some((x) => x.rev === w.rev && zelfde(x, w))) onbekend.set(w.path, [...eerder, w]);
            }
        },
        weiger(wijziging, reden) { geweigerd.set(wijziging.path, { inhoud: wijziging.content, reden }); },
        botsingen: () => [...botst].map(lang),
        /** De speler koos: overal wat hier staat (`true`), of overal wat het andere apparaat bewaarde. */
        losOp(mijn) {
            const paden = [...botst].sort();
            botst.clear();
            // Past het hier niet, dan blijft de vraag staan: anders lijkt het straks alsof de speler het weggooide.
            if (!mijn) for (const p of paden) if (!zetNeer(p, daar.get(p))) botst.add(p);
        },
        /** Er is niets meer bewaard: vanaf nu telt alles hier als nieuw. */
        vergeet() {
            daar = new Map();
            botst.clear();
            geweigerd.clear();
            onbekend.clear();
        }
    };
}
