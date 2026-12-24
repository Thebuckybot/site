/**
 * De mappen die een speler vastzette in de zijbalk van Files. Ze horen bij het account en staan er dus op elk apparaat; op een gedeelde
 * computer ziet de volgende speler ze niet. Bewaard wordt het korte pad: een naam bij Discord kan veranderen.
 *
 * Hernoem of verhuis je de map, waar dan ook, dan loopt hij mee. Ligt hij in de prullenbak, dan staat hij er even niet.
 */
import { kort } from "./bestanden.js";

const SLEUTEL = "files.pins";
/** Dezelfde grens staat in het register van de server (backend/data/vm_settings_register.json). */
export const MAX_PINS = 10;

export function maakVastgezet({ fs, bus, opslag }) {
    const alles = () => {
        const w = opslag.waarde(SLEUTEL);
        return Array.isArray(w) ? w.filter((p) => p && typeof p === "string") : [];
    };
    bus.on("fs:node-moved", ({ from, to }) => {
        const was = alles();
        const nu = was.map((q) => {
            const p = fs.normalize(q);
            return p === from || p.startsWith(`${from}/`) ? kort(fs, to + p.slice(from.length)) : q;
        });
        if (nu.some((p, i) => p !== was[i])) opslag.instelling(SLEUTEL, [...new Set(nu)]);
    });
    return {
        /** De hele paden, in de volgorde waarin ze zijn vastgezet. */
        lijst: () => alles().filter((p) => fs.isDir(p)).map((p) => fs.normalize(p)),
        /** Zet een map vast of haal hem los. Geeft `false` als er geen plaats meer is. */
        zet(pad, aan) {
            const p = kort(fs, pad);
            let nu = alles().filter((q) => q !== p);
            if (aan && nu.length >= MAX_PINS) nu = nu.filter((q) => fs.isDir(q));       // wat er niet meer is, maakt plaats
            if (aan && nu.length >= MAX_PINS) return false;
            opslag.instelling(SLEUTEL, aan ? [...nu, p] : nu);
            return true;
        }
    };
}
