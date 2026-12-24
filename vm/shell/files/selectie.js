/**
 * Welke rijen er gekozen zijn. Een klik kiest er een. Met Ctrl of Cmd komt er een bij of gaat er een af, en met Shift kies je alles tussen
 * het begin van de reeks en waar je klikt. Zonder scherm, dus los te testen: vm/tests/files_sim.mjs.
 */
export function maakSelectie() {
    let paden = new Set();
    /** Waar een reeks met Shift begint, en de rij die het laatst aan de beurt was: daar komt Tab uit. */
    let anker = null;
    let laatst = null;

    return {
        paden: () => paden,
        laatst: () => laatst,
        aantal: () => paden.size,
        heeft: (pad) => paden.has(pad),
        /** De ene rij die gekozen is. Zijn het er geen of meer, dan `null`. */
        enige: () => (paden.size === 1 ? [...paden][0] : null),
        kies(pad) {
            paden = new Set(pad ? [pad] : []);
            anker = laatst = pad || null;
        },
        wissel(pad) {
            paden = new Set(paden);
            if (!paden.delete(pad)) paden.add(pad);
            anker = laatst = pad;
        },
        /** Alles van het begin van de reeks tot en met `pad`. `volg` is de volgorde op het scherm. Met `erbij` blijft de rest gekozen. */
        reeks(volg, pad, erbij = false) {
            if (!volg.includes(anker)) anker = volg.includes(laatst) ? laatst : pad;
            const [a, b] = [volg.indexOf(anker), volg.indexOf(pad)].sort((x, y) => x - y);
            paden = new Set([...(erbij ? paden : []), ...volg.slice(a, b + 1)]);
            laatst = pad;
        },
        alles(volg) {
            paden = new Set(volg);
            if (!paden.has(laatst)) laatst = volg[0] || null;
            anker = laatst;
        },
        /** Wat er niet meer staat, kan ook niet gekozen zijn: een handeling gaat nooit over iets dat je niet ziet. */
        zeef(staat) {
            paden = new Set([...paden].filter(staat));
            if (laatst && !staat(laatst)) laatst = [...paden].pop() || null;
            if (anker && !staat(anker)) anker = null;
        },
        /** Er kreeg iets een andere naam. `volg` geeft het nieuwe pad. */
        verhuis(volg) {
            paden = new Set([...paden].map(volg));
            anker = anker && volg(anker);
            laatst = laatst && volg(laatst);
        }
    };
}
