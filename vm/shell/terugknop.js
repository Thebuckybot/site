/**
 * De terugknop van de telefoon (en de veeg terug): een stap terug binnen de VM, en pas als daar niets meer te doen is de pagina uit
 * (keuzes 102, S1D-14). Daarvoor ligt er een extra regel in de geschiedenis. Alleen op een telefoon; op een tablet en een computer doet de
 * knop van de browser wat hij altijd doet.
 *
 * Een regel zetten mag pas na een aanraking of toets: zonder die slaat Chrome hem over. Er staat niets in dan dat hij van de VM is.
 */
const MERK = "osTerug";

/** `terug()` doet een stap terug in de VM en geeft true als er iets te doen was. */
export function maakTerugknop({ telefoon, terug }) {
    /** Onze regel ligt bovenop. */
    let ligt = Boolean(history.state && history.state[MERK]);

    function leg() {
        if (ligt || !telefoon()) return;
        history.pushState({ [MERK]: true }, "");
        ligt = true;
    }

    const bijPop = (e) => {
        // Vooruit, weer op onze regel: dan ligt hij er.
        if (e.state && e.state[MERK]) {
            ligt = true;
            return;
        }
        if (!ligt) return;
        ligt = false;
        if (telefoon() && terug()) leg();
        else history.back();                // niets te doen binnen de VM: dan gewoon de pagina uit
    };

    window.addEventListener("popstate", bijPop);
    window.addEventListener("pointerdown", leg, true);
    window.addEventListener("keydown", leg, true);
    return {
        leg,
        stop() {
            window.removeEventListener("popstate", bijPop);
            window.removeEventListener("pointerdown", leg, true);
            window.removeEventListener("keydown", leg, true);
        }
    };
}
