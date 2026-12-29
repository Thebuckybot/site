/**
 * Zoeken in een map en alles daaronder, op naam en op de tekst in bestanden.
 *
 * Alles staat al in deze tab, dus er gaat niets naar de server. Een script kan honderden bestanden van een miljoen tekens maken. Daarom gaat
 * het werk in stukjes van een paar milliseconden, met de rest van de pagina ertussen.
 */
export const MAX_TREFFERS = 100;
const STUK = 200000;
const BEURT_MS = 8;
const TUSSEN_MS = 150;

/** Kleine letters, met elk teken op zijn eigen plek. De Turkse İ is de enige letter die als kleine letter twee tekens wordt. */
const klein = (tekst) => tekst.replaceAll("İ", "i").toLowerCase();
/** Waar `q` in de tekst staat, of -1. Hoofdletters maken niet uit. */
export const vind = (tekst, q) => klein(tekst).indexOf(klein(q));

/** De regel waar plek `p` in staat, met genoeg eromheen om hem te herkennen. */
function regelBij(tekst, p) {
    const van = Math.max(tekst.lastIndexOf("\n", p) + 1, p - 30);
    const eind = tekst.indexOf("\n", p);
    return tekst.slice(van, Math.min(eind < 0 ? tekst.length : eind, van + 160)).trim();
}

/**
 * `bij({ treffers, meer, klaar })` komt af en toe langs terwijl het zoeken loopt, en een keer aan het eind. Eerst wat zo heet, dan wat het erin
 * heeft staan (met `regel`); dichtbij gaat voor. `keur` zegt of iets mee mag doen (het filter). Geeft een functie die het zoeken stopt.
 */
export function zoekIn(fs, map, vraag, keur, bij) {
    const opNaam = [];
    const opTekst = [];

    function* plek(tekst) {
        for (let i = 0; i < tekst.length; i += STUK) {
            const j = vind(tekst.slice(i, i + STUK + vraag.length), vraag);
            if (j >= 0) return i + j;
            yield;
        }
        return -1;
    }
    function* werk() {
        const mappen = [map];
        for (const m of mappen) {                   // de lijst groeit terwijl we lopen
            for (const k of fs.list(m)) {
                if (k.type === "dir") mappen.push(k.path);
                if (!keur(k)) continue;
                if (vind(k.name, vraag) >= 0) opNaam.push(k);
                else if (k.type === "file" && !k.name.endsWith(".link")) {
                    const p = yield* plek(k.node.content);
                    if (p >= 0) opTekst.push({ ...k, regel: regelBij(k.node.content, p) });
                }
                if (opNaam.length > MAX_TREFFERS) return;
                yield;
            }
        }
    }

    const loop = werk();
    let klok = 0;
    let gezegd = performance.now();
    const beurt = () => {
        const tot = performance.now() + BEURT_MS;
        let klaar = false;
        while (!klaar && performance.now() < tot) klaar = loop.next().done;
        if (!klaar) klok = setTimeout(beurt);
        if (!klaar && performance.now() - gezegd < TUSSEN_MS) return;
        gezegd = performance.now();
        bij({ treffers: [...opNaam, ...opTekst].slice(0, MAX_TREFFERS), meer: opNaam.length + opTekst.length > MAX_TREFFERS, klaar });
    };
    klok = setTimeout(beurt);
    return () => clearTimeout(klok);
}
