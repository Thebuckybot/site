/**
 * Automatisch vergrendelen (instelling security.idle_lock). Geen beveiligingsgrens: het verbergt alleen je bureaublad, de sessie blijft
 * ingelogd. Er wordt op de klok van nu gerekend en niet met een aftellende timer, want een verborgen tabblad telt niet netjes door.
 */
const TIK_MS = 5000;
const TEKEN_VAN_LEVEN = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"];

/** `minuten()`: na zoveel minuten niets (0 is uit). `actief()`: staat het bureaublad er? `vergrendel()` zet het slot erop. */
export function maakWacht({ minuten, actief, vergrendel }) {
    let laatst = Date.now();

    function kijk() {
        const na = minuten() * 60000;
        if (!actief() || !na) {
            laatst = Date.now();
            return false;
        }
        if (Date.now() - laatst < na) return false;
        laatst = Date.now();
        vergrendel();
        return true;
    }
    /** Eerst kijken: wie na een uur terugkomt en de muis beweegt, krijgt alsnog het slot. */
    function bezig() {
        if (!kijk()) laatst = Date.now();
    }
    const terug = () => { if (document.visibilityState === "visible") kijk(); };

    const klok = setInterval(kijk, TIK_MS);
    for (const soort of TEKEN_VAN_LEVEN) document.addEventListener(soort, bezig, { capture: true, passive: true });
    document.addEventListener("visibilitychange", terug);
    return {
        stop() {
            clearInterval(klok);
            for (const soort of TEKEN_VAN_LEVEN) document.removeEventListener(soort, bezig, { capture: true });
            document.removeEventListener("visibilitychange", terug);
        }
    };
}
