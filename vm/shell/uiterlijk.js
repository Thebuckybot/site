/**
 * Thema en beweging. Het thema gaat via js/thema.js (`buckyThema.zet`), dat zelf niets opslaat; alleen een klik op een `data-thema-knop`
 * doet dat, en die staat hier niet. Wie zijn werkplek bewaart (opslag.js), houdt ook deze twee: het thema bij zijn account, minder
 * beweging op dit apparaat. De VM heeft dan een eigen thema, los van dat van de site.
 */
import { h, nieuwId } from "./dom.js";

const THEMAS = [["auto", "Auto"], ["licht", "Light"], ["donker", "Dark"]];
/** De sleutels uit vm/settings/register.json. De standaard daar is donker. */
const THEMA = "personalisation.mode";
const RUSTIG = "display.reduce_effects";
const BEWAARD_ALS = { auto: "system", licht: "light", donker: "dark" };

/** `vers`: de speler koos net pas om te bewaren. Dan geldt wat hij nu ziet, en anders wat hij eerder in de VM koos. */
export function maakUiterlijk(os, opslag, vers) {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const bewaarThema = () => opslag.instelling(THEMA, BEWAARD_ALS[window.buckyThema.keuze()]);
    if (vers) bewaarThema();
    else if (opslag.stand() !== "gast") window.buckyThema.zet(Object.keys(BEWAARD_ALS).find((k) => BEWAARD_ALS[k] === (opslag.waarde(THEMA) ?? "dark")));
    os.dataset.effecten = opslag.waarde(RUSTIG) === true ? "uit" : "aan";
    const rustig = () => mq.matches || os.dataset.effecten === "uit";
    const volgers = new Set();
    const bij = () => { for (const v of [...volgers]) v(); };

    /** De twee knoppen die op drie plekken terugkomen (Settings, Quick controls, Profile) en elkaar volgen. */
    function keuzes() {
        const groep = nieuwId("os-thema");
        const uitleg = nieuwId("os-uitleg");
        const rondjes = THEMAS.map(([waarde, naam]) => h("input", { type: "radio", name: groep, value: waarde, onchange: () => { window.buckyThema.zet(waarde); bewaarThema(); bij(); } }));
        const schakel = h("button", { type: "button", role: "switch", class: "os-schakel", "aria-describedby": uitleg, onclick: () => {
            if (mq.matches) return;
            os.dataset.effecten = os.dataset.effecten === "uit" ? "aan" : "uit";
            opslag.opApparaat(RUSTIG, os.dataset.effecten === "uit" || undefined);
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
            tekst.textContent = mq.matches ? "Your device already asks for less motion." : opslag.stand() === "aan" ? "The theme is saved with your account, Reduce effects in this browser." : "Both last until you close this tab.";
        };
        const volg = () => (el.isConnected ? teken() : volgers.delete(volg));
        queueMicrotask(() => volgers.add(volg));
        teken();
        return el;
    }

    opslag.bij(bij);
    return { rustig, keuzes, bewaarThema };
}
