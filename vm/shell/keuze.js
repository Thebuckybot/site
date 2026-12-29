/**
 * Bewaren of gast: de keuze op het lockscherm, en voor een gast later ook in Settings. Twee knoppen van gelijk gewicht, met erbij wat er
 * bewaard wordt. Verandert die tekst, dan verandert TEKSTVERSIE in opslag.js en in backend/services/vm_storage.py mee.
 */
import { h, nieuwId } from "./dom.js";

export const ONDER_16 = "Saving your workstation is for players aged 16 or older. Everything else works, and mail stays.";

/**
 * `gevraagd`: het account zei nog nooit of deze speler 16 is, dus vragen we het hier. `bewaar(knop, age16)` geeft een zin terug als het
 * niet lukte. Zonder `gast` (in Settings) is er alleen de knop om te bewaren.
 */
export function maakKeuze({ gevraagd, bewaar, gast }) {
    const id = nieuwId("os-keuze");
    const vink = gevraagd && h("input", { type: "checkbox" });
    const mis = h("p", { id, class: "os-fout", role: "alert" });
    const knop = h("button", { type: "button", class: "os-keuze-knop", "aria-describedby": id, onclick: async () => {
        mis.textContent = vink && !vink.checked ? "Tick the box first. Saving is for players aged 16 or older." : "";
        if (mis.textContent) return void vink.focus();
        mis.textContent = (await bewaar(knop, Boolean(vink))) || "";
    } }, h("span", { text: "Save my workstation" }));
    return h("div", { class: "os-keuze" },
        h("ul", {},
            h("li", { text: "We save the files and folders you make or change, and your settings. What you delete stays in your Trash for 30 days, or until you empty it." }),
            h("li", { text: "They are stored with your Bucky account. No other player can see them. Do not put real passwords in them." }),
            h("li", { text: "Download or delete everything in Settings, whenever you like. After 12 months without opening the VM it is deleted." })),
        vink && h("label", { class: "os-vink" }, vink, h("i", { "aria-hidden": "true" }), h("span", { text: "I am 16 or older" })),
        h("div", {}, h("div", { class: "os-keuze-knoppen" }, knop, gast && h("button", { type: "button", class: "os-keuze-knop", onclick: (e) => gast(e.currentTarget) }, h("span", { text: "Use as guest" }))), mis),
        gast && h("p", { class: "os-klein", text: "As a guest everything works too, but your files are gone when you close this tab. Mail always stays." }));
}
