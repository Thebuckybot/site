/**
 * De ingangen naar de kaarteditor (11-11-2026): "My cards" in het menu van het account-bolletje en de tegel op het dashboard.
 *
 * ALLEEN ALS DE VLAG `kaart_editor` AAN STAAT. Een element met `data-kaart-ingang` staat in de HTML met `hidden`; deze module
 * haalt `/api/site/features` op en maakt het pas zichtbaar als die precies `kaart_editor: true` meldt. Alles anders - de vlag uit,
 * de aanroep mislukt, een onleesbaar antwoord, een netwerkfout - laat het verborgen en doet niets. Dat is het omgekeerde van
 * features.js (bij twijfel TONEN): een ingang naar iets dat uit kan staan hoort er pas te zijn als de server het zegt.
 *
 * De server beslist ook zelf: met de vlag uit geven de routes 503, dus een verborgen ingang is geen beveiliging maar een
 * uitnodiging die er niet is zolang er niets te doen valt.
 *
 * MY PROFILE (VM-stap 1c). Staat de vlag `my_profile` aan, dan heet dezelfde ingang "My Profile" en wijst hij naar
 * profile.html, waar de kaarteditor een onderdeel van is; hij verschijnt dan ook als alleen die vlag aan staat.
 */
import { API_URL } from "./config.js";

const PROFIEL = new URL("../profile.html", import.meta.url).href;

let belofte = null;

/** De vlaggen van de site; bij twijfel niets aan. Nooit een uitzondering. */
function vlaggen() {
    if (!belofte) {
        belofte = (async () => {
            try {
                const res = await fetch(`${API_URL}/api/site/features`, { credentials: "include" });
                if (!res.ok) return {};
                const body = await res.json();
                return (body && body.features) || {};
            } catch (_e) {
                return {};
            }
        })();
    }
    return belofte;
}

/** True als en alleen als de site meldt dat de kaarteditor aan staat. */
export async function kaartEditorAan() {
    return (await vlaggen()).kaart_editor === true;
}

/** "My cards" wordt "My Profile": de tekst, of bij een knop met alleen een icoon de naam ervan. */
function naarProfiel(e) {
    const a = e.matches("a") ? e : e.querySelector("a");
    if (!a) return;
    a.setAttribute("href", PROFIEL);
    if (a.hasAttribute("aria-label")) a.setAttribute("aria-label", "Open My Profile");
    else a.textContent = "My Profile";
}

/** Maak elke ingang zichtbaar als een van de vlaggen aan staat. Geeft het aantal getoonde ingangen terug. */
export async function toonIngangen(wortel = document) {
    const stand = await vlaggen();
    const profiel = stand.my_profile === true;
    if (!profiel && stand.kaart_editor !== true) return 0;
    let n = 0;
    for (const e of wortel.querySelectorAll("[data-kaart-ingang]")) {
        if (profiel) naarProfiel(e);
        e.hidden = false;
        e.removeAttribute("aria-hidden");
        n += 1;
    }
    return n;
}

if (typeof document !== "undefined" && document.querySelector("[data-kaart-ingang]")) {
    toonIngangen();
}
