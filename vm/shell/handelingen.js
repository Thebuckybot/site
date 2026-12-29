/**
 * Wat je met bestanden doet: hernoemen, verplaatsen, kopieren, weggooien, terugzetten en wissen. Files, Terminal, het bureaublad en
 * scripts gaan hier allemaal langs, dus overal geldt hetzelfde:
 *
 *   - Er wordt nooit iets vervangen. Typ je zelf een naam die al bestaat, dan gaat het niet door. Komt iets in een map waar die naam al
 *     is, dan krijgt het er een nummer bij.
 *   - Weggooien is verplaatsen naar de prullenbak (prullenbak.js). Alleen wat je daar wist, is voorgoed weg.
 *   - Een paar dingen tegelijk lukt helemaal, of helemaal niet.
 *   - Hernoemen, verplaatsen en weggooien kun je terugdraaien, tot twintig keer terug.
 *
 * Elke functie geeft { ok: false, error, pad } met een reden die na een dubbele punt past, of { ok: true, klaar } met per ding waar het
 * vandaan kwam (`van`) en waar het nu staat (`pad`). Bij terugzetten en terugdraaien is `van` de plek waar het weer hoort. Kun je het
 * terugdraaien, dan doet `ongedaan()` dat.
 */
import { basis, dicht, mapVan, naamFout, plak, vast, vrijeNaam } from "./bestanden.js";

const MAX_TERUG = 20;
const fout = (error, extra) => ({ ok: false, error, ...extra });
/** Dit komt niet meer goed, dus nog eens proberen heeft geen zin. */
const kwijt = (error) => fout(error, { voorgoed: true });

/** Elk pad een keer, en niets dat al in een andere map van de lijst zit: dat gaat vanzelf mee. */
export const buitenste = (paden) => [...new Set(paden)].filter((p) => !paden.some((q) => p !== q && p.startsWith(`${q}/`)));

export function maakHandelingen(fs, bak) {
    /** Wat je kunt terugdraaien, het nieuwste achteraan. */
    const stapel = [];
    /** Het klembord van de VM: { knip, dingen: [{ pad, knoop }] }, of null. */
    let klem = null;
    const klemVolgers = new Set();

    /** Onthoud de datum van elke map, ook in de prullenbak, en geef een functie die ze terugzet. Terugdraaien is geen wijziging. */
    function datums() {
        const mappen = [];
        const loop = (k) => {
            if (k.type !== "dir") return;
            mappen.push([k, k.modifiedAt]);
            Object.values(k.children).forEach(loop);
        };
        loop(fs.get("/"));
        for (const { knoop } of bak.lijst()) loop(knoop);
        return () => mappen.forEach(([k, datum]) => { k.modifiedAt = datum; });
    }

    /** Doe het voor elk ding. Lukt er een niet, dan draaien we terug wat al gedaan was, en is er niets veranderd. */
    function samen(dingen, doe) {
        const klaar = [];
        const zetDatums = datums();
        for (const ding of dingen) {
            const r = doe(ding);
            if (!r.ok) {
                for (const k of klaar.reverse()) k.herstel();
                zetDatums();
                return { pad: typeof ding === "string" ? ding : ding.van, ...r };
            }
            klaar.push(r);
        }
        return { ok: true, klaar };
    }
    /** Zet `doe` op de stapel. Het mag maar een keer lukken, of je nu op de knop bij de melding drukt of op Ctrl + Z. */
    function onthoud(r, doe) {
        if (!r.ok || !r.klaar.length) return r;
        const stap = () => {
            if (!stapel.includes(stap)) return kwijt("that is already undone");
            const uit = doe();
            if (uit.ok || uit.voorgoed) stapel.splice(stapel.indexOf(stap), 1);
            return uit;
        };
        stapel.push(stap);
        if (stapel.length > MAX_TERUG) stapel.shift();
        return { ...r, ongedaan: stap };
    }

    /** Waar staat deze knoop nu? Hij kan intussen verhuisd zijn, en op zijn oude plek kan iets anders staan. */
    function waar(knoop, map = "/") {
        for (const k of fs.list(map)) {
            if (k.node === knoop) return k.path;
            const dieper = k.type === "dir" && waar(knoop, k.path);
            if (dieper) return dieper;
        }
        return null;
    }
    const vrij = (map, naam, knoop) => plak(map, vrijeNaam(fs, map, naam, knoop.type === "dir"));

    function verhuis(van, naar) {
        const knoop = fs.get(van);
        if (knoop && vast(fs, van)) return fout("that belongs to the system");
        const r = fs.move(van, naar);
        return r.ok ? { ok: true, van, pad: r.path, knoop, herstel: () => fs.move(r.path, van) } : r;
    }
    const terugverhuizen = (klaar) => () => samen([...klaar].reverse(), ({ van, knoop }) => {
        const nu = waar(knoop);
        if (nu === van) return { ok: true, van, pad: van, knoop, herstel: () => {} };
        return nu ? { ...verhuis(nu, vrij(mapVan(van), basis(van), knoop)), van } : kwijt("it is not there any more");
    });
    function dupliceer(van, naar) {
        const r = fs.copy(van, naar);
        return r.ok ? { ok: true, van, pad: r.path, knoop: r.node, herstel: () => fs.remove(r.path, { recursive: true }) } : r;
    }
    /** Mag hier iets met deze naam komen, als iemand die naam zelf koos? */
    function plek(naar) {
        const map = mapVan(naar);
        if (dicht(fs, naar)) return "this folder is read only";
        return fs.isDir(map) ? naamFout(fs, map, basis(naar)) : "that folder does not exist";
    }
    const erin = (map) => (dicht(fs, map) ? "this folder is read only" : fs.isDir(map) ? null : "that folder does not exist");

    function terug(ids) {
        // Eerst een map, dan wat eruit kwam: zo komt alles weer op zijn eigen plek.
        const dingen = ids.map((id) => bak.geef(id) || { id, van: "/" }).sort((a, b) => (a.van < b.van ? -1 : 1));
        return samen(dingen, ({ id, van, op, knoop }) => {
            if (!knoop) return { ...kwijt("that is no longer in the Trash"), pad: null };
            const map = [mapVan(van), plak(fs.homePath, "Documents"), fs.homePath].find((m) => fs.isDir(m));
            const r = fs.graft(vrij(map, basis(van), knoop), knoop);
            if (!r.ok) return r;
            bak.pak(id);
            return { ok: true, van, pad: r.path, knoop, herstel: () => {
                bak.leg(van, knoop, { id, op });
                fs.remove(r.path, { recursive: true });
            } };
        });
    }

    const dienst = {
        /** Hernoemen, of verplaatsen naar een naam die de speler zelf koos. */
        hernoem(van, naar) {
            const mis = plek(naar);
            const r = mis ? fout(mis) : samen([van], () => verhuis(van, naar));
            return onthoud(r, r.ok && terugverhuizen(r.klaar));
        },
        verplaats(paden, map) {
            const mis = erin(map);
            if (mis) return fout(mis);
            const dingen = buitenste(paden).filter((p) => mapVan(p) !== map);
            if (!dingen.length) return fout("it is already there");
            const r = samen(dingen, (p) => verhuis(p, fs.exists(p) ? vrij(map, basis(p), fs.get(p)) : plak(map, basis(p))));
            return onthoud(r, r.ok && terugverhuizen(r.klaar));
        },
        kopieerNaar(van, naar) {
            const mis = plek(naar);
            return mis ? fout(mis) : samen([van], () => dupliceer(van, naar));
        },
        kopieer(paden, map) {
            const mis = erin(map);
            return mis ? fout(mis) : samen(buitenste(paden), (p) => dupliceer(p, fs.exists(p) ? vrij(map, basis(p), fs.get(p)) : plak(map, basis(p))));
        },
        /** Naar de prullenbak. Wat een script weggooit komt niet op de stapel: Ctrl + Z gaat over wat je zelf deed. */
        weg(paden, { stapel: opStapel = true } = {}) {
            const op = Date.now();                              // wat samen weggaat, blijft in de prullenbak op naam bij elkaar staan
            const r = samen(buitenste(paden), (van) => {
                const knoop = fs.get(van);
                if (!knoop) return fout("it does not exist");
                if (vast(fs, van)) return fout("that belongs to the system");
                if (bak.vol()) return fout("the Trash is full, empty it first");
                // Eerst erin, dan pas weg: zo is er geen moment waarop het nergens is.
                const { id } = bak.leg(van, knoop, { op });
                const r = fs.remove(van, { recursive: true });
                if (!r.ok) {
                    bak.pak(id);
                    return r;
                }
                return { ok: true, van, pad: null, knoop, id, herstel: () => {
                    fs.graft(van, knoop);
                    bak.pak(id);
                } };
            });
            return opStapel ? onthoud(r, r.ok && (() => terug(r.klaar.map((k) => k.id)))) : r;
        },
        /** Uit de prullenbak: naar de oude plek, met een nummer als de naam bezet is, of naar Documents als die map er niet meer is. */
        terug,
        /** Voorgoed. Vraag het eerst. */
        wis(ids) { for (const id of ids) bak.pak(id); },
        /** Het laatste dat terug te draaien is, als functie. Of `null` als er niets meer is. */
        laatste: () => stapel[stapel.length - 1] || null,

        /* Knippen en plakken: alleen binnen de VM. */
        klembord: () => klem,
        onthoudVoorPlakken(paden, knip) {
            klem = { knip, dingen: buitenste(paden).map((pad) => ({ pad, knoop: fs.get(pad) })) };
            for (const v of klemVolgers) v(klem, false);
        },
        /** Iets uit de klembordgeschiedenis weer klaarzetten om te plakken. */
        zetKlem(oud) { klem = oud; },
        /** Hoe iets op het klembord nu heet: het kan sinds het kopieren hernoemd zijn. */
        naamNu: ({ pad, knoop }) => basis(waar(knoop) || pad),
        /** `fn(klem, geplakt)`: er kwam iets op het klembord, of een knipsel is geplakt en staat er niet meer op. */
        bijKlem(fn) {
            klemVolgers.add(fn);
            return () => klemVolgers.delete(fn);
        },
        plak(map) {
            if (!klem) return fout("the VM clipboard is empty");
            // Wat intussen een andere naam kreeg, gaat gewoon mee. Knippen gaat over dit ene ding, en niet over iets nieuws met dezelfde naam.
            const paden = klem.dingen.map(({ pad, knoop }) => waar(knoop) || (klem.knip ? null : pad));
            const weg = paden.indexOf(null);
            if (weg >= 0) return fout("it is not there any more", { pad: klem.dingen[weg].pad });
            const r = klem.knip ? dienst.verplaats(paden, map) : dienst.kopieer(paden, map);
            if (r.ok && klem.knip) {
                const geplakt = klem;
                klem = null;
                for (const v of klemVolgers) v(geplakt, true);
            }
            return r;
        }
    };
    return dienst;
}
