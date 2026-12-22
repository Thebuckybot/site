/**
 * Meldingen: een tegelijk in beeld, in het ene role="status"-gebied van de pagina, en daarna terug te lezen in het paneel achter
 * de klok. Een melding met een knop (Undo) blijft langer staan, en zolang je hem aanwijst of er met Tab in staat blijft hij.
 */
import { h } from "./dom.js";
import { icoon } from "./icons.js";

const KORT_MS = 7000;
const LANG_MS = 14000;
const BEWAAR = 20;

export function maakMeldingen() {
    const el = h("div", { class: "os-toasts", role: "status" });
    const geschiedenis = [];
    const volgers = new Set();
    let timer = 0;

    function sluit() {
        clearTimeout(timer);
        el.replaceChildren();
    }

    function meld(tekst, actie) {
        geschiedenis.unshift({ tekst, op: new Date() });
        geschiedenis.length = Math.min(geschiedenis.length, BEWAAR);
        const toast = h("div", { class: "os-toast" }, h("p", { text: tekst }),
            actie && h("button", { type: "button", class: "os-knop", text: actie.naam, onclick: () => { sluit(); actie.doe(); } }),
            h("button", { type: "button", class: "os-icoonknop", "aria-label": "Dismiss", onclick: sluit }, icoon("close")));
        el.replaceChildren(toast);
        const wacht = () => {
            clearTimeout(timer);
            timer = setTimeout(() => (toast.matches(":hover, :focus-within") ? wacht() : sluit()), actie ? LANG_MS : KORT_MS);
        };
        wacht();
        for (const v of volgers) v();
    }

    return {
        el,
        meld,
        sluit,
        geschiedenis: () => geschiedenis,
        volg: (fn) => { volgers.add(fn); return () => volgers.delete(fn); },
        wis: () => { sluit(); geschiedenis.length = 0; }
    };
}
