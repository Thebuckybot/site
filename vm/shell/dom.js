/**
 * Bouwstenen voor de schil van vm.html. Alles gaat via DOM-knopen en tekst, dus een bestandsnaam of een gebruikersnaam kan nooit
 * opmaak worden. HTML-tekst van de oudere modules gaat langs brug.js, en nergens anders.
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

/**
 * "Back to buckybot.app". Een echte link: met Ctrl, Shift of de middelste knop gaat de site ernaast open en blijft de VM staan. Een
 * gewone klik gaat via `onTerug(link)`, die eerst naar niet-opgeslagen werk kijkt. `icoonVan` is icoon() uit icons.js.
 */
export function naarSiteLink(naarSite, onTerug, klasse, icoonVan) {
    const link = h("a", { class: `${klasse} os-naar-site`, href: naarSite, onclick: (e) => {
        if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onTerug(link);
    } }, icoonVan("back"), h("span", { text: "Back to buckybot.app" }));
    return link;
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
/** Deze aanraking heeft al een menu geopend. Wat er bij het loslaten nog van komt (een klik, het menu van de browser) telt niet meer. Een
 * volgende aanraking of een toets begint opnieuw. */
let gedaan = false;
if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", (e) => {
        laatstePointer = e.pointerType || "mouse";
        gedaan = false;
    }, true);
    window.addEventListener("keydown", () => { gedaan = false; }, true);
    window.addEventListener("click", (e) => {
        if (gedaan && e.detail) {
            e.preventDefault();
            e.stopPropagation();
        }
        gedaan = false;
    }, true);
}

/** Opent deze klik meteen? Ja met een toets of een vinger; met de muis kiest de eerste klik alleen. */
export const meteen = (e) => e.detail === 0 || laatstePointer !== "mouse";

/**
 * Openen zoals op een bureaublad: met de muis kiest de eerste klik en opent de tweede, snel of langzaam. `gekozen()` zegt of dit ding
 * al gekozen was; `direct()` is waar op een telefoon.
 */
export function opentBij(knop, { kies, gekozen, open, direct }) {
    knop.addEventListener("click", (e) => {
        if (meteen(e) || direct() || gekozen()) open();
        else kies();
    });
}

const VASTHOUDEN_MS = 500;
/** Zoveel mag een vinger bewegen voor het schuiven heet in plaats van vasthouden. */
const SPELING = 10;

/**
 * Een contextmenu op alles in `el`: rechts klikken, de menutoets of Shift+F10, en vasthouden met een vinger (een iPhone kent daar geen
 * gebeurtenis voor, dus die tellen we zelf). `doe(e)` krijgt de plek en het element. In een tekstveld blijft het menu van de browser.
 */
export function menuBij(el, doe) {
    let klok = 0;
    let van = null;
    const stop = () => { clearTimeout(klok); };
    el.addEventListener("pointerdown", (e) => {
        stop();
        if (e.pointerType === "mouse" || !e.isPrimary || e.target.closest("input, textarea")) return;
        van = e;
        klok = setTimeout(() => {
            gedaan = true;
            doe(e);
        }, VASTHOUDEN_MS);
    });
    el.addEventListener("pointermove", (e) => { if (van && Math.hypot(e.clientX - van.clientX, e.clientY - van.clientY) > SPELING) stop(); });
    for (const soort of ["pointerup", "pointercancel"]) el.addEventListener(soort, stop);
    el.addEventListener("contextmenu", (e) => {
        if (e.target.closest("input, textarea")) return;
        e.preventDefault();
        stop();
        if (gedaan) return;
        gedaan = laatstePointer !== "mouse";
        doe(e);
    });
}
