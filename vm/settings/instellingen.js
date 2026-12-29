/**
 * De instellingen van deze speler: elke waarde gaat door het register (register.js), en elke keuze komt bij de opslag terecht die erbij
 * hoort. Bij een account-sleutel is dat het account (bij de server, na "Save my workstation"), bij een apparaat-sleutel deze browser.
 * De opslag zelf is vm/shell/opslag.js; wie alleen kijkt (toepassen.js, de Settings-app) luistert daar.
 *
 * Zolang het register er niet is (de server antwoordt niet) is er niets te keuren: dan geeft `waarde` niets en neemt `zet` niets aan, en
 * blijft het bij wat de pagina zelf al kan (thema en Reduce effects).
 */
import { maakRegister } from "./register.js";

export function maakInstellingen({ opslag, haal }) {
    let reg = null;
    let data = null;
    let bezig = null;
    const volgers = new Set();

    /** Haal het register een keer op. Ging het mis, dan mag een volgende aanroep het opnieuw proberen. */
    function laad() {
        bezig ??= haal().then((antwoord) => {
            if (!antwoord || !Array.isArray(antwoord.settings)) {
                bezig = null;
                return false;
            }
            data = antwoord;
            reg = maakRegister(antwoord);
            for (const v of [...volgers]) v();
            return true;
        }, () => {
            bezig = null;
            return false;
        });
        return bezig;
    }

    const gekozen = (sleutel) => {
        const ruw = opslag.waarde(sleutel);
        return ruw === undefined ? undefined : reg.controleer(sleutel, ruw);
    };

    return {
        laad,
        klaar: () => reg !== null,
        /** De lijsten van het register (accenten, achtergronden, tijdzones, woorden), of null. */
        lijsten: () => (data ? data.lists : null),
        sleutels: () => (reg ? reg.sleutels : []),
        regel: (sleutel) => (reg ? reg.van(sleutel) : undefined),
        /** De waarde die nu geldt: de keuze als die mag, en anders de standaard. */
        waarde(sleutel) {
            const s = reg && reg.van(sleutel);
            if (!s) return undefined;
            const goed = gekozen(sleutel);
            return goed === undefined ? s.default : goed;
        },
        /** Heeft de speler hier niets gekozen dat afwijkt? Dan is de knop Reset niet nodig. */
        standaard(sleutel) {
            if (!reg || !reg.van(sleutel)) return true;
            const goed = gekozen(sleutel);
            return goed === undefined || JSON.stringify(goed) === JSON.stringify(reg.van(sleutel).default);
        },
        /** Een keuze. Geeft `false` als het register hem niet kent of de waarde niet mag; er gebeurt dan niets. */
        zet(sleutel, waarde) {
            const goed = reg ? reg.controleer(sleutel, waarde) : undefined;
            if (goed === undefined) return false;
            const s = reg.van(sleutel);
            if (s.scope === "device") opslag.opApparaat(sleutel, JSON.stringify(goed) === JSON.stringify(s.default) ? undefined : goed);
            else opslag.instelling(sleutel, goed);
            return true;
        },
        /** Terug naar de standaard, voor elke sleutel die het register kent. */
        herstel(sleutels) {
            if (!reg) return;
            opslag.herstel(sleutels.map((sleutel) => ({ sleutel, scope: reg.van(sleutel)?.scope })).filter((x) => x.scope));
        },
        /** Als het register er is, en daarna bij elke verandering in de opslag. Geeft een functie die stopt. */
        bij(fn) {
            volgers.add(fn);
            const los = opslag.bij(fn);
            return () => {
                volgers.delete(fn);
                los();
            };
        }
    };
}
