/**
 * De vlaggen van de site (`features` uit /api/site/features), een keer per paginalading (31-12-2026). Voor js/vm-vlag.js,
 * js/features.js en js/kaart-ingang.js. Een eigen bestand, zodat een oud js/vm-vlag.js in de browser (GitHub Pages
 * bewaart tien minuten) een nieuwe pagina niet kan breken. Bij twijfel `null`, en dan vraagt de volgende het opnieuw.
 */
import { API_URL } from "./config.js";
import { fetchMetDeadline } from "./sessie.js";

//: Zo lang wacht dit op het antwoord dat js/site-version.js al had gevraagd, voor het zelf vraagt.
const WACHT_MS = 8000;

let vraag = null;

async function haal() {
    // Vroeg js/site-version.js ze net zelf op (eerste bezoek), dan is dat het antwoord.
    const van = window.BuckySiteVersion && window.BuckySiteVersion.vlaggen;
    if (van) {
        const eerder = await Promise.race([van, new Promise((klaar) => setTimeout(klaar, WACHT_MS, null))]);
        if (eerder) return eerder;
    }
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/site/features`, { credentials: "include" });
        if (!res.ok) return null;
        const body = await res.json();
        return (body && body.features) || null;
    } catch (_e) {
        return null;
    }
}

export function siteVlaggen() {
    if (!vraag) {
        vraag = haal().then((uit) => {
            if (!uit) vraag = null;
            return uit;
        });
    }
    return vraag;
}
