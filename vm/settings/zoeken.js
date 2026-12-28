/**
 * Zoeken in Settings (ontwerp-vm.md 32.4): in het label, de groep, de categorie en de trefwoorden van een rij, ook Nederlandse.
 * De zoektekst wordt nergens bewaard en komt in geen log. Geen DOM, dus node test het rechtstreeks.
 */
const klein = (t) => t.toLowerCase();

function score(rij, q, woorden) {
    const label = klein(rij.label);
    if (label.startsWith(q)) return 100;
    if (label.split(/\s+/).some((w) => w.startsWith(q))) return 80;
    if (label.includes(q)) return 60;
    const trefwoorden = klein(rij.woorden || "");
    if (trefwoorden.split(/\s+/).some((w) => w.startsWith(q))) return 40;
    const alles = `${label} ${klein(rij.groep)} ${klein(rij.catNaam)} ${trefwoorden}`;
    return woorden.every((w) => alles.includes(w)) ? 20 : 0;
}

/** De beste treffers, hoogstens `max`. `stuk` is [begin, eind] van het getypte deel in het label, of null. */
export function zoekInstellingen(rijen, vraag, max = 8) {
    const q = klein(String(vraag ?? "")).trim();
    if (!q) return [];
    const woorden = q.split(/\s+/);
    return rijen.map((rij, i) => ({ rij, i, punten: score(rij, q, woorden) }))
        .filter((t) => t.punten > 0)
        .sort((a, b) => b.punten - a.punten || a.i - b.i)
        .slice(0, max)
        .map(({ rij }) => {
            const van = klein(rij.label).indexOf(q);
            return { rij, stuk: van < 0 ? null : [van, van + q.length] };
        });
}
