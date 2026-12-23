/** Kijken zonder te openen: het voorbeeld rechts in Files, en Properties. Er wordt hier nooit iets uitgevoerd. */
import { dicht, kort, mapVan, snelkoppeling } from "../bestanden.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { leesbaar } from "../leesbaar.js";
import { grootte, tel, voluit, wanneer } from "../status.js";
import { omvang } from "./rijen.js";
import { VOLGORDES, beeld, gewijzigd, ordenen, soort } from "./soorten.js";

/** Zoveel namen staan er van een map; de rest is een getal. */
const MAX_NAMEN = 30;

const feiten = (rijen) => h("dl", { class: "os-status" }, rijen.filter(Boolean).map(([wat, is]) => [h("dt", { text: wat }), h("dd", { text: is })]));

/** Het voorbeeld. `open(k)` opent wat er getoond wordt, `sluit()` hoort bij het grote voorbeeld dat over alles heen ligt. */
export function maakKijk(ctx, { open, sluit }) {
    const { fs, opslag } = ctx;
    const el = h("aside", { class: "os-files-kijk", "aria-label": "Preview" });
    const dichtknop = h("button", { type: "button", class: "os-icoonknop os-kijk-sluit", "aria-label": "Close preview", title: "Close preview", onclick: sluit }, icoon("close"));
    let getoond = {};

    function inhoud(k, app) {
        if (app) return h("p", { text: `Opens ${app.naam}.` });
        if (k.type === "dir") {
            const erin = ordenen(fs.list(k.path), VOLGORDES[0]);
            if (!erin.length) return h("p", { text: "This folder is empty." });
            const rest = erin.length - MAX_NAMEN;
            return h("ul", {}, erin.slice(0, MAX_NAMEN).map((x) => h("li", {}, icoon(beeld(x)), h("span", { text: x.name }))), rest > 0 && h("li", { class: "os-stiltekst", text: `and ${rest} more` }));
        }
        return leesbaar(k.name, k.node.content, (adres) => ctx.open("browser", { adres }));
    }

    return {
        el,
        dichtknop,
        /** Toon `k`, of de map waar je in staat (`hier`) als er niets gekozen is. Staat het er al zo, dan blijft het staan, met zijn plek. */
        teken(k, hier) {
            const wat = k || hier;
            const reden = opslag.reden(wat.path);
            const tekst = wat.type === "dir" ? Object.keys(wat.node.children).join("/") : wat.node.content;
            const nu = { pad: wat.path, gekozen: Boolean(k), tekst, reden, regels: `${omvang(wat)} ${wanneer(gewijzigd(wat.node))}` };
            if (Object.keys(nu).every((x) => nu[x] === getoond[x])) return;
            const plek = el.querySelector(".os-kijk-inhoud");
            const boven = plek && getoond.pad === nu.pad ? plek.scrollTop : 0;
            const knoppen = () => [...el.querySelectorAll("button, .os-kijk-inhoud")];
            const had = knoppen().indexOf(document.activeElement);
            getoond = nu;
            const app = k && ctx.apps().find((a) => a.id === snelkoppeling(fs, k.path));
            const map = wat.type === "dir";
            const vlak = k ? h("div", { class: "os-kijk-inhoud", tabindex: "0", role: "group", "aria-label": "Contents" }, inhoud(k, app)) : h("p", { class: "os-stiltekst", text: "Select a file to look inside." });
            el.replaceChildren(...[
                h("div", { class: "os-kijk-kop" }, h("h3", { text: k ? k.name : hier.name }), dichtknop),
                feiten([["Type", soort(wat)], [map ? "Contains" : "Size", omvang(wat)], ["Owner", wat.node.owner || "unknown"], ["Modified", wanneer(gewijzigd(wat.node))], reden && ["Not saved", reden]]),
                k && h("button", { type: "button", class: "os-knop", onclick: () => open(k) }, icoon(app ? app.icoon : map ? "folder" : "buckycode"), h("span", { text: app ? `Open ${app.naam}` : map ? "Open" : "Open in BuckyCode" })),
                vlak].filter(Boolean));
            if (boven) vlak.scrollTop = boven;
            if (had >= 0) knoppen()[had]?.focus({ preventScroll: true });
        }
    };
}

/** Alles wat de VM van dit bestand of deze map weet, als paneel. Een datum van maken staat er niet bij: die bewaart de server niet. */
export function eigenschappen({ fs, opslag, fly }, k, opener) {
    const vanVm = dicht(fs, k.path);
    const reden = opslag.reden(k.path);
    const { aantal: bestanden, tekens } = tel(fs, k.path);
    const stand = opslag.regel();
    const kop = h("h2", { tabindex: "-1", text: k.name });
    const el = h("section", { class: "os-paneel os-p-midden", role: "dialog", "aria-label": `Properties of ${k.name}` },
        h("div", { class: "os-p-kop" }, icoon(beeld(k), k.type === "dir" ? "is-map" : ""), kop, h("button", { type: "button", class: "os-icoonknop", "aria-label": "Close properties", title: "Close", onclick: () => fly.sluit() }, icoon("close"))),
        feiten([
            ["Type", soort(k)],
            ["Where", k.path === "/" ? "The top of this VM" : kort(fs, mapVan(k.path))],
            k.type === "dir" ? ["Contains", `${bestanden} ${bestanden === 1 ? "file" : "files"}, ${grootte(tekens)}`] : ["Size", grootte(k.node.size)],
            ["Modified", voluit(gewijzigd(k.node))],
            ["Owner", k.node.owner || "unknown"],
            ["Saving", vanVm ? "Not needed, it comes with the VM." : reden ? `Only kept in this tab. ${reden}` : stand.startsWith("Saved") ? "Saved." : stand],
            ["Who can see this", vanVm ? "Everyone. It comes with the VM." : "You, and no other player."]
        ]));
    fly.toon(el, { opener, focus: () => kop.focus({ preventScroll: true }) });
}
