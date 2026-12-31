/**
 * Wie er is, een keer per paginalading (31-12-2026). Een eigen bestand en niet in js/sessie.js: een browser die sessie.js
 * nog van voor de uitrol heeft (GitHub Pages bewaart tien minuten), moet een nieuwe pagina niet kunnen breken.
 */
import { clearUserData, haalLogin } from "./sessie.js";

let stand = null;

/** Wacht tot js/site-version.js weet welke versie het is: pas dan heeft zijn login-poort eventueel al gevraagd. */
function versieBekend() {
    const s = window.BuckySiteVersion;
    if (!s || s.versie) return Promise.resolve();
    return new Promise((klaar) => document.addEventListener("bucky:site-versie", () => klaar(), { once: true }));
}

/**
 * `{loggedIn, user}`, gedeeld door alles op de pagina. Heeft de login-poort van js/site-version.js /api/me al gevraagd,
 * dan is dat het antwoord; anders (of als dat verzoek mislukte) vraagt haalLogin. Voor pagina's die de stand alleen
 * tonen; een knop die opnieuw moet kijken, gebruikt haalLogin.
 */
export function loginStand() {
    if (!stand) {
        stand = versieBekend().then(() => {
            const poort = window.BuckySiteVersion && window.BuckySiteVersion.sessie;
            if (!poort) return haalLogin();
            return poort.then((uit) => { if (!uit.loggedIn) clearUserData(); return uit; }, () => haalLogin());
        });
    }
    return stand;
}
