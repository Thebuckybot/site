/** Een bestand om te lezen in plaats van te bewerken: markdown opgemaakt, JSON ingesprongen, al het andere als gewone tekst. */
import { isMarkdownName, renderMarkdown } from "../core/markdown.js";
import { uitHtml } from "./brug.js";
import { h } from "./dom.js";

/** Langer dan dit wordt niet opgemaakt: tienduizenden regels tegelijk opbouwen zet de tab vast. Als gewone tekst staat alles er nog. */
const MAX_OPMAAK = 40000;
/** Langer dan dit staat alleen het begin er. Een bestand dat bewaard wordt is altijd korter; een script kan het wel zo lang maken. */
const MAX_TEKST = 200000;
/** Dieper genest dan dit wordt inspringen onleesbaar, en is het resultaat vele malen langer dan het bestand. */
const MAX_DIEP = 30;

/**
 * JSON met een regel per waarde. De waarden zelf blijven precies zoals ze er staan: via JSON.parse en stringify zou een lang nummer (een id bij
 * Discord) een ander nummer worden. Is het geen goede JSON, dan blijft de tekst zoals hij is.
 */
export function springIn(tekst) {
    try {
        JSON.parse(tekst);
    } catch (_e) {
        return tekst;
    }
    let uit = "";
    let diep = 0;
    let leeg = false;
    for (const deel of tekst.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s"{}[\],:]+/g)) {
        const regel = () => `\n${"  ".repeat(diep)}`;
        if (deel === "}" || deel === "]") {
            diep -= 1;
            uit += (leeg ? "" : regel()) + deel;
        } else uit += (leeg ? regel() : "") + deel;
        leeg = deel === "{" || deel === "[";
        if (leeg) diep += 1;
        if (diep > MAX_DIEP) return tekst;
        if (deel === ",") uit += regel();
        if (deel === ":") uit += " ";
    }
    return uit;
}

/** `opAdres` krijgt het bucky://-adres waar iemand op klikt: dat is een pagina in de Browser, geen gewone link. */
export function leesbaar(naam, tekst, opAdres) {
    if (isMarkdownName(naam) && tekst.length <= MAX_OPMAAK) {
        const el = h("div", { class: "os-lees" }, uitHtml(renderMarkdown(tekst)));
        volgAdressen(el, opAdres);
        return el;
    }
    const netjes = /\.json$/i.test(naam) && tekst.length <= MAX_OPMAAK ? springIn(tekst) : tekst.slice(0, MAX_TEKST);
    const vlak = h("pre", { class: "os-lees is-tekst", text: netjes || "(empty file)" });
    return tekst.length <= MAX_TEKST ? vlak : h("div", {}, h("p", { class: "os-stiltekst", text: `This file is long. Here are the first ${MAX_TEKST / 1000} thousand characters.` }), vlak);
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
