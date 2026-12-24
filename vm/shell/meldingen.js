/**
 * Meldingen: hoogstens twee tegelijk in beeld, in het ene role="status"-gebied van de pagina, en daarna terug te lezen in het
 * paneel achter de klok. Een melding met een knop (Undo) blijft langer staan, en zolang je hem aanwijst of er met Tab in staat
 * blijft hij.
 */
import { h } from "./dom.js";
import { icoon } from "./icons.js";

const KORT_MS = 7000;
const LANG_MS = 14000;
const BEWAAR = 20;
const TEGELIJK = 2;

export function maakMeldingen() {
    // Niet atomic: bij twee meldingen leest een schermlezer alleen de nieuwe voor, niet allebei opnieuw.
    // `stil` is alleen te horen: iets dat op het scherm al te zien is, zoals hoeveel er gevonden is.
    const stil = h("p", { class: "os-lezer" });
    const el = h("div", { class: "os-toasts", role: "status", "aria-atomic": "false" }, stil);
    const geschiedenis = [];
    /** Waar je was voor je met Tab in een melding kwam. Is die melding weg, dan ga je daar verder. */
    let vorige = null;
    el.addEventListener("focusin", (e) => { if (!el.contains(e.relatedTarget)) vorige = e.relatedTarget; });
    // Met de muis blijft de focus waar hij was: je klikt een melding weg, en de toetsen doen nog steeds wat ze deden.
    el.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
    function weg(toast) {
        const had = toast.contains(document.activeElement);
        toast.remove();
        if (had && vorige && vorige.isConnected) vorige.focus({ preventScroll: true });
    }

    const sluit = () => {
        stil.textContent = "";
        el.replaceChildren(stil);
    };

    function meld(tekst, actie) {
        geschiedenis.unshift({ tekst, op: new Date() });
        geschiedenis.length = Math.min(geschiedenis.length, BEWAAR);
        const toast = h("div", { class: "os-toast" }, h("p", { text: tekst }), h("div", { class: "os-toast-knoppen" },
            actie && h("button", { type: "button", class: "os-knop", text: actie.naam, onclick: () => { weg(toast); actie.doe(); } }),
            h("button", { type: "button", class: "os-icoonknop", "aria-label": "Dismiss", onclick: () => weg(toast) }, icoon("close"))));
        for (const oud of [...el.querySelectorAll(".os-toast")].slice(0, 1 - TEGELIJK)) weg(oud);
        el.append(toast);
        const wacht = () => setTimeout(() => {
            if (!toast.isConnected) return;
            // Wie een andere tab bekijkt, heeft hem nog niet gezien. De tijd gaat dan pas in als hij terug is.
            if (document.hidden) document.addEventListener("visibilitychange", wacht, { once: true });
            else if (toast.matches(":hover, :focus-within")) wacht();
            else toast.remove();
        }, actie ? LANG_MS : KORT_MS);
        wacht();
    }

    return {
        el,
        meld,
        zeg(tekst) { stil.textContent = tekst; },
        sluit,
        geschiedenis: () => geschiedenis,
        wis: () => { sluit(); geschiedenis.length = 0; }
    };
}
