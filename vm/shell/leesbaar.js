/** Een bestand om te lezen in plaats van te bewerken: markdown opgemaakt, al het andere als gewone tekst. */
import { isMarkdownName, renderMarkdown } from "../core/markdown.js";
import { uitHtml } from "./brug.js";
import { h } from "./dom.js";

/** Langer dan dit wordt niet opgemaakt: tienduizenden regels tegelijk opbouwen zet de tab vast. Als gewone tekst staat alles er nog. */
const MAX_OPMAAK = 40000;

/** `opAdres` krijgt het bucky://-adres waar iemand op klikt: dat is een pagina in de Browser, geen gewone link. */
export function leesbaar(naam, tekst, opAdres) {
    if (!isMarkdownName(naam) || tekst.length > MAX_OPMAAK) return h("pre", { class: "os-lees is-tekst", text: tekst || "(empty file)" });
    const el = h("div", { class: "os-lees" }, uitHtml(renderMarkdown(tekst)));
    volgAdressen(el, opAdres);
    return el;
}

/** Een klik of Enter op alles met `data-bucky-link` in `el`. Een echte knop of link doet Enter zelf al. */
export function volgAdressen(el, doe) {
    const bij = (e) => {
        const a = e.target.closest("[data-bucky-link]");
        if (!a || !el.contains(a) || (e.type === "keydown" && (e.key !== "Enter" || a.matches("button, a[href]")))) return;
        e.preventDefault();
        doe(a.getAttribute("data-bucky-link"));
    };
    el.addEventListener("click", bij);
    el.addEventListener("keydown", bij);
}
