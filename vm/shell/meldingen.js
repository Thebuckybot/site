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
    const el = h("div", { class: "os-toasts", role: "status", "aria-atomic": "false" });
    const geschiedenis = [];

    const sluit = () => el.replaceChildren();

    function meld(tekst, actie) {
        geschiedenis.unshift({ tekst, op: new Date() });
        geschiedenis.length = Math.min(geschiedenis.length, BEWAAR);
        const toast = h("div", { class: "os-toast" }, h("p", { text: tekst }), h("div", { class: "os-toast-knoppen" },
            actie && h("button", { type: "button", class: "os-knop", text: actie.naam, onclick: () => { toast.remove(); actie.doe(); } }),
            h("button", { type: "button", class: "os-icoonknop", "aria-label": "Dismiss", onclick: () => toast.remove() }, icoon("close"))));
        while (el.childElementCount >= TEGELIJK) el.firstElementChild.remove();
        el.append(toast);
        const wacht = () => setTimeout(() => {
            if (!toast.isConnected) return;
            if (toast.matches(":hover, :focus-within")) wacht();
            else toast.remove();
        }, actie ? LANG_MS : KORT_MS);
        wacht();
    }

    return {
        el,
        meld,
        sluit,
        geschiedenis: () => geschiedenis,
        wis: () => { sluit(); geschiedenis.length = 0; }
    };
}
