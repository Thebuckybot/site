import { vast } from "./bestanden.js";

/**
 * De bestanden zoals een script ze ziet. Alles is hetzelfde, op weggooien na: dat gaat naar de prullenbak, net als in Files en Terminal, en wat
 * van het systeem is blijft staan. Alleen wat een script in dezelfde run zelf maakte is meteen weg. Een script dat steeds iets tijdelijks maakt
 * en weer opruimt, vult de prullenbak dan niet.
 */
export function maakSchijf(fs, bus, doen) {
    /** Wat deze run maakte -> wanneer het script er voor het laatst in schreef. Heeft de speler het daarna veranderd, dan is het ook van de speler. */
    const eigen = new WeakMap();
    const zelfGemaakt = (k) => eigen.has(k) && (k.type === "dir" ? Object.values(k.children).every(zelfGemaakt) : eigen.get(k) === k.modifiedAt);
    const maakt = (doe) => (pad, ...rest) => {
        const was = fs.get(pad);
        if (was && was.type === "file" && !zelfGemaakt(was)) eigen.delete(was);
        const los = bus.on("fs:node-created", ({ node }) => { eigen.set(node, 0); });
        const r = doe(pad, ...rest);
        los();
        if (r.ok && eigen.has(r.node)) eigen.set(r.node, r.node.modifiedAt);
        return r;
    };
    const schijf = {
        ...fs,
        write: maakt(fs.write),
        mkdir: maakt(fs.mkdir),
        touch: maakt(fs.touch),
        remove(pad, opties = {}) {
            const k = fs.get(pad);
            if (!k || zelfGemaakt(k) || (k.type === "dir" && !opties.recursive)) return fs.remove(pad, opties);
            return doen.weg([fs.normalize(pad)], { stapel: false });
        },
        /** Het blijft dezelfde knoop, en dus van wie het was. Staat er al een bestand, dan gaat dat eerst weg zoals hierboven. */
        move(van, naar) {
            const r = fs.get(naar)?.type === "file" && !vast(fs, van) ? schijf.remove(naar) : { ok: true };
            return r.ok ? fs.move(van, naar) : r;
        }
    };
    return schijf;
}
