/**
 * De terugknop van de telefoon (en de veeg terug): een stap terug binnen de VM, en pas als daar niets meer te doen is de pagina uit
 * (keuzes 102, S1D-14). Daarvoor liggen er extra regels in de geschiedenis. Alleen op een telefoon; op een tablet en een computer doet de
 * knop van de browser wat hij altijd doet.
 *
 * Een regel telt voor de terugknop pas na een aanraking of toets, en na een keer terug is er een nieuwe aanraking nodig: anders slaat Chrome
 * hem over en is de tweede druk op terug meteen de pagina uit. Daarom ligt er na een aanraking een stapeltje klaar, een voor elke druk. Een
 * vinger geeft de aanraking pas bij het loslaten, dus daar leggen we het. Er staat niets in een regel dan de hoeveelste hij is.
 */
const MERK = "osTerug";
/** Zo vaak achter elkaar terug, zonder het scherm aan te raken, blijft binnen de VM. */
const DIEP = 12;

const plekVan = (staat) => Number(staat && staat[MERK]) || 0;

/** Na herladen of uitloggen ligt het stapeltje er nog, maar is er niets om naar terug te gaan: zonder dit doet de knop eerst niets. */
export function terugNaarBegin() {
    const n = plekVan(history.state);
    if (n) history.go(-n);
}

/** `terug()` doet een stap terug in de VM en geeft true als er iets te doen was. */
export function maakTerugknop({ telefoon, terug }) {
    /** Op de hoeveelste regel we staan; 0 is de pagina zelf. */
    let plek = plekVan(history.state);
    /** Onderweg naar het begin om de pagina uit te gaan. */
    let uit = false;

    function leg() {
        if (uit || !telefoon()) return;
        while (plek < DIEP) history.pushState({ [MERK]: plek += 1 }, "");
    }

    const bijPop = (e) => {
        const was = plek;
        plek = plekVan(e.state);
        if (uit) {
            uit = false;
            history.back();
            return;
        }
        if (plek >= was) return;                    // vooruit
        if (telefoon() && terug()) return;
        // Niets te doen binnen de VM: dan gewoon de pagina uit.
        if (plek) {
            uit = true;
            history.go(-plek);
        } else history.back();
    };

    window.addEventListener("popstate", bijPop);
    window.addEventListener("pointerup", leg, true);
    window.addEventListener("keydown", leg, true);
    return {
        leg,
        stop() {
            window.removeEventListener("popstate", bijPop);
            window.removeEventListener("pointerup", leg, true);
            window.removeEventListener("keydown", leg, true);
        }
    };
}
