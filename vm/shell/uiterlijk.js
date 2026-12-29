/**
 * Thema en beweging. Het thema gaat via js/thema.js (`buckyThema.zet`), dat zelf niets opslaat; alleen een klik op een `data-thema-knop`
 * doet dat, en die staat hier niet. Wie zijn werkplek bewaart (opslag.js), houdt ook deze drie: het thema bij zijn account, Reduce effects
 * en de stand van Motion op dit apparaat. De VM heeft dan een eigen thema, los van dat van de site. Dit werkt ook zonder het register; de
 * rest van de instellingen staat in vm/settings/toepassen.js.
 *
 * Rustig is: Reduce effects aan, of Motion op "Reduced", of Motion op "Auto" en het apparaat vraagt minder beweging.
 */
import { wissel } from "../settings/bediening.js";
import { h, nieuwId } from "./dom.js";

const THEMAS = [["auto", "Auto"], ["licht", "Light"], ["donker", "Dark"]];
/** De sleutels uit vm/settings/register.json. De standaard daar is donker. */
const THEMA = "personalisation.mode";
const RUSTIG = "display.reduce_effects";
const BEWEGING = "display.motion";
const BEWAARD_ALS = { auto: "system", licht: "light", donker: "dark" };

/** `vers`: de speler koos net pas om te bewaren. Dan geldt wat hij nu ziet, en anders wat hij eerder in de VM koos. */
export function maakUiterlijk(os, opslag, vers) {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const bewaarThema = () => opslag.instelling(THEMA, BEWAARD_ALS[window.buckyThema.keuze()]);
    const volgers = new Set();
    const bij = () => { for (const v of [...volgers]) v(); };
    /** Wat we het laatst uit de opslag op de pagina zetten. Een gast die nooit koos, houdt het thema van de site. */
    let gezet;

    /** Minder beweging, omdat het apparaat daar om vraagt en de speler daar niet van afweek. */
    const vanApparaat = () => mq.matches && opslag.waarde(BEWEGING) !== "full" && opslag.waarde(BEWEGING) !== "reduce";
    const rustig = () => os.dataset.effecten === "uit" || opslag.waarde(BEWEGING) === "reduce" || vanApparaat();

    function volg() {
        const bewaard = opslag.waarde(THEMA) ?? (opslag.stand() !== "gast" || gezet !== undefined ? "dark" : undefined);
        if (bewaard !== undefined && bewaard !== gezet) {
            window.buckyThema.zet(Object.keys(BEWAARD_ALS).find((k) => BEWAARD_ALS[k] === bewaard));
            gezet = bewaard;
        }
        os.dataset.effecten = opslag.waarde(RUSTIG) === true ? "uit" : "aan";
        os.dataset.beweging = rustig() ? "rustig" : "vol";
    }

    if (vers) bewaarThema();
    volg();

    /** Thema als drie keuzes op een rij. Staat op meer plekken, en de plekken volgen elkaar. */
    function themaKeuze() {
        const groep = nieuwId("os-thema");
        const rondjes = THEMAS.map(([waarde, naam]) => h("input", { type: "radio", name: groep, value: waarde, onchange: () => { window.buckyThema.zet(waarde); bewaarThema(); bij(); } }));
        const el = h("fieldset", { class: "os-segment" }, h("legend", { text: "Theme" }), THEMAS.map(([, naam], i) => h("label", {}, rondjes[i], h("span", { text: naam }))));
        const teken = () => rondjes.forEach((r) => { r.checked = r.value === window.buckyThema.keuze(); });
        volgend(el, teken);
        return el;
    }

    /** De schakelaar Reduce effects. `uitleg` is het id van de tekst die erbij hoort. `kort`: in Settings staat de naam al in de rij, daar staat alleen On of Off. */
    function effectenSchakel(uitleg, kort = false) {
        const schakel = h("button", { type: "button", role: "switch", class: kort ? "os-schakel is-los" : "os-schakel", "aria-label": kort ? "Reduce effects" : null, "aria-describedby": uitleg, onclick: () => {
            if (vanApparaat()) return;
            opslag.opApparaat(RUSTIG, os.dataset.effecten === "uit" ? undefined : true);
        } }, !kort && h("span", { text: "Reduce effects" }), h("i", { "aria-hidden": "true" }));
        const w = kort ? wissel(schakel) : null;
        const el = w ? w.el : schakel;
        const teken = () => {
            const aan = os.dataset.effecten === "uit" || vanApparaat();
            if (w) w.teken(aan);
            else schakel.setAttribute("aria-checked", String(aan));
            if (vanApparaat()) schakel.setAttribute("aria-disabled", "true");
            else schakel.removeAttribute("aria-disabled");
        };
        volgend(el, teken);
        return el;
    }

    /** Teken nu, en daarna bij elke verandering zolang het op het scherm staat. */
    function volgend(el, teken) {
        const nog = () => (el.isConnected ? teken() : volgers.delete(nog));
        queueMicrotask(() => volgers.add(nog));
        teken();
    }

    const uitlegTekst = () => (vanApparaat() ? "Your device already asks for less motion." : opslag.stand() === "aan" ? "The theme is saved with your account, Reduce effects in this browser." : "Both last until you close this tab.");

    /** De twee knoppen die op meer plekken terugkomen (Quick controls, Profile). */
    function keuzes() {
        const uitleg = nieuwId("os-uitleg");
        const tekst = h("p", { id: uitleg, class: "os-stiltekst" });
        volgend(tekst, () => { tekst.textContent = uitlegTekst(); });
        return h("div", { class: "os-keuzes" }, themaKeuze(), effectenSchakel(uitleg), tekst);
    }

    const opnieuw = () => { volg(); bij(); };
    opslag.bij(opnieuw);
    mq.addEventListener("change", opnieuw);
    /** Het slot hoort bij de site en bij het apparaat: wat de speler koos is daar weg. */
    function stop() {
        mq.removeEventListener("change", opnieuw);
        os.dataset.effecten = "aan";
        delete os.dataset.beweging;
    }
    return { rustig, vanApparaat, keuzes, themaKeuze, effectenSchakel, bewaarThema, stop };
}
