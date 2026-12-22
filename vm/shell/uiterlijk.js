/**
 * Thema en beweging, alleen voor dit bezoek. Het thema gaat via js/thema.js (`buckyThema.zet`), dat zelf niets opslaat; alleen een
 * klik op een `data-thema-knop` doet dat, en die staat hier niet.
 */
import { h, nieuwId } from "./dom.js";

const THEMAS = [["auto", "Auto"], ["licht", "Light"], ["donker", "Dark"]];

export function maakUiterlijk(os) {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const rustig = () => mq.matches || os.dataset.effecten === "uit";
    const volgers = new Set();
    const bij = () => { for (const v of [...volgers]) v(); };

    /** De twee knoppen die op drie plekken terugkomen (Settings, Quick controls, Profile) en elkaar volgen. */
    function keuzes() {
        const groep = nieuwId("os-thema");
        const uitleg = nieuwId("os-uitleg");
        const rondjes = THEMAS.map(([waarde, naam]) => h("input", { type: "radio", name: groep, value: waarde, onchange: () => { window.buckyThema.zet(waarde); bij(); } }));
        const schakel = h("button", { type: "button", role: "switch", class: "os-schakel", "aria-describedby": uitleg, onclick: () => {
            if (mq.matches) return;
            os.dataset.effecten = os.dataset.effecten === "uit" ? "aan" : "uit";
            bij();
        } }, h("span", { text: "Reduce effects" }), h("i", { "aria-hidden": "true" }));
        const tekst = h("p", { id: uitleg, class: "os-stiltekst" });
        const el = h("div", { class: "os-keuzes" },
            h("fieldset", { class: "os-segment" }, h("legend", { text: "Theme" }), THEMAS.map(([, naam], i) => h("label", {}, rondjes[i], h("span", { text: naam })))),
            schakel, tekst);
        const teken = () => {
            rondjes.forEach((r) => { r.checked = r.value === window.buckyThema.keuze(); });
            schakel.setAttribute("aria-checked", String(rustig()));
            if (mq.matches) schakel.setAttribute("aria-disabled", "true");
            else schakel.removeAttribute("aria-disabled");
            tekst.textContent = mq.matches ? "Your device already asks for less motion." : "Both last until you close this tab.";
        };
        const volg = () => (el.isConnected ? teken() : volgers.delete(volg));
        queueMicrotask(() => volgers.add(volg));
        teken();
        return el;
    }

    return { rustig, keuzes };
}
