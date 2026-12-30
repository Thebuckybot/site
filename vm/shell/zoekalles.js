/**
 * Zoeken over alles (ontwerp-vm.md, 50.6): apps, instellingen, je eigen bestanden op naam en tekst, en de codeverwijzing. Wat je onlangs
 * veranderde staat in elke groep bovenaan. Nooit andere spelers (hun mappen onder /users worden niet eens bekeken) en de zoektekst
 * wordt nergens bewaard. Niets gaat naar de server. Geen DOM, dus node test het rechtstreeks.
 *
 * Elke treffer zegt alleen wat hij is (`doel`); openen doet het bureaublad.
 */
import { zoekInstellingen } from "../settings/zoeken.js";
import { basis, mapVan } from "./bestanden.js";

export const PER_GROEP = 6;
/** Groter dan dit wordt niet op tekst doorzocht, anders hapert elke toets. */
export const MAX_INHOUD = 256 * 1024;
const RAND = 30;

const klein = (t) => String(t).toLowerCase();

/** De regel waar de treffer in staat, ingekort tot het stuk eromheen. */
function fragment(tekst, i, lengte) {
    const begin = tekst.lastIndexOf("\n", i) + 1;
    const einde = tekst.indexOf("\n", i);
    const regel = tekst.slice(begin, einde < 0 ? tekst.length : einde);
    const bij = i - begin;
    const van = Math.max(0, bij - RAND);
    const tot = Math.min(regel.length, bij + lengte + RAND);
    return `${van ? "…" : ""}${regel.slice(van, tot).trim()}${tot < regel.length ? "…" : ""}`;
}

/** `hulp`: { naam, uitleg, artikel } voor de help van de VM. `code`: { naam, uitleg, adres } voor de codeverwijzing in de Browser; die
 * heeft zijn eigen groep, anders drukt de een de ander weg. */
export function zoekAlles({ vraag, fs, apps, instellingen = [], recent = [], hulp = [], code = [] }) {
    const v = klein(vraag ?? "").trim();
    if (!v) return [];
    const kort = (pad) => (pad === fs.homePath ? "Home" : pad.startsWith(`${fs.homePath}/`) ? pad.slice(fs.homePath.length + 1) : pad);
    const rang = (pad) => {
        const i = recent.indexOf(pad);
        return i < 0 ? recent.length : i;
    };

    const opNaam = apps.filter((a) => klein(a.naam).includes(v));
    const opUitleg = apps.filter((a) => !opNaam.includes(a) && klein(a.uitleg || "").includes(v));
    const appTreffers = [...opNaam, ...opUitleg].map((a) => ({ naam: a.naam, sub: "App", icoon: a.icoon, doel: { soort: "app", id: a.id } }));

    const namen = [];
    const inhoud = [];
    const loop = (map, eigen) => {
        for (const k of fs.list(map)) {
            const zelf = k.path === fs.homePath;
            if (!zelf && !k.name.endsWith(".link")) {
                if (klein(k.name).includes(v)) namen.push({ k, eigen });
                // Alleen in je eigen bestanden kijken we in de tekst.
                else if (eigen && k.type === "file" && typeof k.node.content === "string" && k.node.content.length <= MAX_INHOUD) {
                    const i = klein(k.node.content).indexOf(v);
                    if (i >= 0) inhoud.push({ k, stuk: fragment(k.node.content, i, v.length) });
                }
            }
            if (k.type === "dir" && !zelf) loop(k.path, eigen);
        }
    };
    loop(fs.homePath, true);
    for (const k of fs.list("/")) if (k.type === "dir" && k.name !== "users") loop(k.path, false);
    // Eerst je eigen map, daarbinnen het laatst veranderde eerst.
    namen.sort((a, b) => Number(b.eigen) - Number(a.eigen) || rang(a.k.path) - rang(b.k.path));
    inhoud.sort((a, b) => rang(a.k.path) - rang(b.k.path));

    const past = (m) => klein(m.naam).includes(v) || klein(m.uitleg || "").includes(v);
    const groepen = [
        ["Apps", appTreffers],
        ["Settings", zoekInstellingen(instellingen, v, PER_GROEP).map(({ rij }) => ({ naam: rij.label, sub: `${rij.catNaam}, ${rij.groep}`, icoon: "settings", doel: { soort: "instelling", pagina: rij.cat, rij: rij.id } }))],
        ["Files", namen.map(({ k }) => ({ naam: k.name, sub: kort(mapVan(k.path)), icoon: k.type === "dir" ? "folder" : "file", doel: { soort: "pad", pad: k.path } }))],
        ["Text in your files", inhoud.map(({ k, stuk }) => ({ naam: basis(k.path), sub: stuk, icoon: "file", doel: { soort: "pad", pad: k.path } }))],
        ["Help", hulp.filter(past).map((m) => ({ naam: m.naam, sub: "Help", icoon: "help", doel: { soort: "help", artikel: m.artikel } }))],
        ["Coding reference", code.filter(past).map((m) => ({ naam: m.naam, sub: "Coding reference", icoon: "info", doel: { soort: "web", adres: m.adres } }))]
    ];
    return groepen.map(([groep, treffers]) => ({ groep, treffers: treffers.slice(0, PER_GROEP) })).filter((g) => g.treffers.length);
}
