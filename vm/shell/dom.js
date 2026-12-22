/**
 * Bouwstenen voor de schil van vm.html. Alles gaat via DOM-knopen en tekst: er is met opzet geen weg om een HTML-tekst in de
 * pagina te zetten, dus een bestandsnaam of een gebruikersnaam kan nooit opmaak worden.
 */

/** Maak een element. `on...` wordt een luisteraar, `text` de tekst; null en false vallen weg. */
export function h(tag, props = {}, ...kinderen) {
    const el = document.createElement(tag);
    for (const [naam, waarde] of Object.entries(props)) {
        if (waarde == null || waarde === false) continue;
        if (naam === "class") el.className = waarde;
        else if (naam === "text") el.textContent = waarde;
        else if (typeof waarde === "function") el.addEventListener(naam.slice(2), waarde);
        else el.setAttribute(naam, waarde === true ? "" : String(waarde));
    }
    el.append(...kinderen.flat(3).filter((k) => k != null && k !== false));
    return el;
}

/** Maten en plekken via CSSOM: dat mag onder de strikte CSP, een style-attribuut niet. */
export function zetMaten(el, maten) {
    for (const [naam, waarde] of Object.entries(maten)) el.style.setProperty(naam, waarde);
}

let teller = 0;
export function nieuwId(voor) {
    teller += 1;
    return `${voor}-${teller}`;
}

export function klem(waarde, laagst, hoogst) {
    return Math.max(laagst, Math.min(hoogst, waarde));
}

let laatstePointer = "mouse";
if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", (e) => { laatstePointer = e.pointerType || "mouse"; }, true);
}

/**
 * Openen zoals op een bureaublad: met de muis kiest een klik en opent een dubbelklik; met Enter, spatie of een vinger opent het
 * meteen. `direct()` is waar op een telefoon.
 */
export function opentBij(knop, { kies, open, direct }) {
    knop.addEventListener("click", (e) => {
        const toetsen = e.detail === 0;
        if (toetsen || laatstePointer !== "mouse" || direct()) open();
        else if (kies) kies();
    });
    knop.addEventListener("dblclick", () => {
        if (laatstePointer === "mouse" && !direct()) open();
    });
}
