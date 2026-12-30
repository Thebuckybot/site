/**
 * Wenken (tooltips) bij pictogramknoppen (ontwerp-vm.md, 49; WCAG 2.2 1.4.13): bij zweven en bij focus met het toetsenbord, weg met Escape
 * zonder iets anders te sluiten, zelf aan te wijzen en blijvend zolang je erop staat. Nooit de enige plek van informatie: het is de naam
 * die de knop al heeft. Op een telefoon en bij een vinger zijn er geen: daar staat de tekst onder de knop.
 *
 * Een `title` wordt `data-tip`, zodat de browser niet zijn eigen ballon er nog een keer overheen legt.
 */
import { h, klem, nieuwId, zetMaten } from "./dom.js";

const WACHT_MS = 300;
/** Zo lang mag de muis onderweg zijn van de knop naar de wenk. */
const OVERSTEEK_MS = 120;

/** Een knop met alleen een pictogram. De naam staat dan alleen in `aria-label`. */
const alleenBeeld = (el) => el.matches("button[aria-label]") && !el.textContent.trim();

export function maakWenken(os) {
    const wenk = h("div", { id: nieuwId("os-wenk"), class: "os-wenk", role: "tooltip", hidden: true });
    os.append(wenk);
    let bij = null;
    let klok = 0;
    /** Na Escape komt dezelfde wenk niet terug tot de muis of de focus weg was. */
    let weggedrukt = null;
    let laatstAanraken = false;

    /** Neemt het `title` van een knop over: later kan de app een nieuw zetten, en dat wint. */
    function tekstVan(el) {
        if (el.hasAttribute("title")) {
            el.dataset.tip = el.getAttribute("title");
            // Was `title` de enige naam, dan blijft die naam er.
            if (!el.hasAttribute("aria-label") && !el.textContent.trim()) el.setAttribute("aria-label", el.dataset.tip);
            el.removeAttribute("title");
        }
        return el.dataset.tip || (alleenBeeld(el) ? el.getAttribute("aria-label") : "");
    }
    const doel = (e) => e.target instanceof Element && e.target.closest("[title], [data-tip], button[aria-label]");

    function verberg() {
        clearTimeout(klok);
        if (bij) bij.removeAttribute("aria-describedby");
        bij = null;
        wenk.hidden = true;
    }

    function toon(el) {
        const tekst = tekstVan(el);
        if (!tekst || !el.isConnected) return verberg();
        bij = el;
        wenk.textContent = tekst;
        wenk.hidden = false;
        // Zegt de wenk meer dan de naam, dan hoort een schermlezer hem erbij.
        if (tekst !== (el.getAttribute("aria-label") || el.textContent.trim())) el.setAttribute("aria-describedby", wenk.id);
        const o = os.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const w = wenk.getBoundingClientRect();
        const onder = r.bottom + 6 + w.height <= o.bottom;
        zetMaten(wenk, { "--x": `${Math.round(klem(r.left + r.width / 2 - w.width / 2 - o.left, 4, o.width - w.width - 4))}px`,
            "--y": `${Math.round((onder ? r.bottom + 6 : r.top - w.height - 6) - o.top)}px` });
        return null;
    }

    const mag = () => os.dataset.schil !== "pocket";

    function plan(el, ms) {
        if (!mag() || el === weggedrukt) return;
        if (el === bij) return void clearTimeout(klok);
        if (!tekstVan(el)) return;
        clearTimeout(klok);
        klok = setTimeout(() => toon(el), ms);
    }
    function sluitStraks() {
        clearTimeout(klok);
        klok = setTimeout(verberg, OVERSTEEK_MS);
    }

    const over = (e) => {
        if (e.pointerType === "touch" || wenk.contains(e.target)) return wenk.contains(e.target) ? clearTimeout(klok) : null;
        const el = doel(e);
        if (el) plan(el, bij ? 0 : WACHT_MS);
        return null;
    };
    const uit = (e) => {
        const naar = e.relatedTarget;
        if (naar instanceof Node && (wenk.contains(naar) || (bij && bij.contains(naar)))) return;
        const el = doel(e) || (wenk.contains(e.target) ? bij : null);
        if (el && el === weggedrukt) weggedrukt = null;
        sluitStraks();
    };
    const focus = (e) => {
        const el = doel(e);
        if (!el || laatstAanraken || !el.matches(":focus-visible")) return;
        plan(el, 0);
    };
    const focusWeg = (e) => {
        if (e.target === weggedrukt) weggedrukt = null;
        if (e.target === bij) verberg();
    };
    const toets = (e) => {
        if (e.key === "Escape" && !wenk.hidden) {
            // Alleen de wenk: het paneel of venster eronder blijft.
            e.preventDefault();
            e.stopImmediatePropagation();
            weggedrukt = bij;
            verberg();
        } else laatstAanraken = false;
    };
    /** Klikken doet iets; de wenk staat dan in de weg. */
    const druk = (e) => {
        laatstAanraken = e.pointerType === "touch";
        if (!wenk.contains(e.target)) verberg();
    };

    os.addEventListener("pointerover", over);
    os.addEventListener("pointerout", uit);
    os.addEventListener("focusin", focus);
    os.addEventListener("focusout", focusWeg);
    os.addEventListener("pointerdown", druk, true);
    os.addEventListener("click", verberg, true);          // ook met Enter: de knop kan daarna anders heten
    window.addEventListener("keydown", toets, true);

    return {
        verberg,
        stop() {
            verberg();
            wenk.remove();
            os.removeEventListener("pointerover", over);
            os.removeEventListener("pointerout", uit);
            os.removeEventListener("focusin", focus);
            os.removeEventListener("focusout", focusWeg);
            os.removeEventListener("pointerdown", druk, true);
            os.removeEventListener("click", verberg, true);
            window.removeEventListener("keydown", toets, true);
        }
    };
}
