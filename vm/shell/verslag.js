/**
 * Zeggen wat er met bestanden gebeurde: dezelfde zinnen in Files en in Terminal, met een knop Undo als het terug te draaien is. Wat er
 * gebeurt staat in handelingen.js.
 */
import { basis, mapNaam, mapVan } from "./bestanden.js";

/** Per handeling wat er staat als het lukte, en hoe het heet als het niet lukte. */
const DAAD = { moved: ["Moved", "moved"], copied: ["Copied", "copied"], trashed: ["Moved", "moved to the Trash"], renamed: ["Renamed", "renamed"] };

export function maakVerslag(fs, meld) {
    const zonderPunt = (tekst) => tekst.replace(/\.$/, "");

    /** `wat` is moved, copied, trashed, back, of renamed als iemand de naam zelf typte; `klaar` komt van handelingen.js. */
    function zin(wat, klaar) {
        const [{ van, pad }] = klaar;
        const veel = klaar.length > 1;
        const naam = veel ? `${klaar.length} items` : basis(van);
        if (wat === "trashed") return `Moved ${naam} to the Trash.`;
        if (wat === "renamed") return mapVan(van) === mapVan(pad) ? `Renamed ${naam} to ${basis(pad)}.` : `Moved ${naam} to ${mapNaam(fs, mapVan(pad))}${basis(pad) === naam ? "" : ` as ${basis(pad)}`}.`;
        // Een nummer erbij, of een andere map dan waar het stond: dat hoor je, anders zoek je het op de verkeerde plek.
        const nummers = klaar.filter((k) => basis(k.pad) !== basis(k.van));
        const nummer = !nummers.length ? "." : veel ? `. ${nummers.length === 1 ? "One name was" : `${nummers.length} names were`} taken, so there is a number behind it.` : ` as ${basis(pad)}, because that name was taken.`;
        if (wat !== "back") return `${DAAD[wat][0]} ${naam} to ${mapNaam(fs, mapVan(pad))}${nummer}`;
        const elders = klaar.some((k) => mapVan(k.pad) !== mapVan(k.van)) ? ` ${veel ? "Not every old folder is there any more" : "Its old folder is gone"}.` : "";
        const waar = klaar.some((k) => mapVan(k.pad) !== mapVan(pad)) ? "" : ` in ${mapNaam(fs, mapVan(pad))}`;
        return `${naam} ${veel ? "are" : "is"} back${waar}${nummer}${elders}`;
    }
    function mis(wat, { error, pad }) {
        const reden = `${zonderPunt(error)}.`;
        if (wat === "back") return pad ? `Could not put ${basis(pad)} back: ${reden}` : `Could not undo that: ${reden}`;
        return pad ? `${basis(pad)} was not ${DAAD[wat][1]}: ${reden}` : `Nothing was ${DAAD[wat][1]}: ${reden}`;
    }

    /** Draai terug en zeg hoe het ging. Lukt het nu niet, dan staat de knop er weer: maak plek, en probeer het nog eens. `na(klaar)` volgt als het lukt. */
    function terug(stap, na) {
        const r = stap();
        meld(r.ok ? zin("back", r.klaar) : mis("back", r), r.ok || r.voorgoed ? null : { naam: "Undo", doe: () => terug(stap, na) });
        if (r.ok && na) na(r.klaar);
    }
    return {
        /** Zeg hoe het ging. Geeft terug of het gelukt is. `na(klaar)` volgt als iemand in de melding op Undo drukt en dat lukt. */
        zeg(wat, r, na) {
            if (r.ok) meld(zin(wat, r.klaar), r.ongedaan && { naam: "Undo", doe: () => terug(r.ongedaan, na) });
            else meld(mis(wat, r));
            return r.ok;
        },
        terug
    };
}
