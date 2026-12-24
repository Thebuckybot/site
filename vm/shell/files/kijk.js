/** Kijken zonder te openen: het voorbeeld rechts in Files, en Properties. Er wordt hier nooit iets uitgevoerd. */
import { dicht, kort, mapVan, snelkoppeling } from "../bestanden.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { leesbaar } from "../leesbaar.js";
import { grootte, tel, voluit, wanneer } from "../status.js";
import { aantal, omvang } from "./rijen.js";
import { BAK, VOLGORDES, beeld, erin, gewijzigd, ordenen, soort } from "./soorten.js";

/** Zoveel namen staan er van een map; de rest is een getal. */
const MAX_NAMEN = 30;
/** Zo lang bewaart de server wat er in de prullenbak ligt (backend/services/vm_storage.py). */
const BAK_MS = 30 * 24 * 60 * 60 * 1000;

const feiten = (rijen) => h("dl", { class: "os-status" }, rijen.filter(Boolean).map(([wat, is]) => [h("dt", { text: wat }), h("dd", { text: is })]));
const bestanden = (n) => `${n} ${n === 1 ? "file" : "files"}`;
const namen = (dingen) => {
    const rest = dingen.length - MAX_NAMEN;
    return h("ul", {}, dingen.slice(0, MAX_NAMEN).map((x) => h("li", {}, icoon(beeld(x)), h("span", { text: x.name }))), rest > 0 && h("li", { class: "os-stiltekst", text: `and ${rest} more` }));
};
/** Hoe lang iets in de prullenbak blijft. Bij een gast is dat zolang deze tab er is. */
export const bakUitleg = (opslag) => (opslag.stand() === "gast" ? "What you delete stays here until you close this tab." : "What you delete stays here for 30 days.");

/**
 * Het voorbeeld. `open(k)` opent wat er getoond wordt, `herstel(k)` zet het terug als het in de prullenbak ligt, en `sluit()` hoort bij het grote
 * voorbeeld dat over alles heen ligt.
 */
export function maakKijk(ctx, { open, herstel, sluit }) {
    const { fs, opslag } = ctx;
    const el = h("aside", { class: "os-files-kijk", "aria-label": "Preview" });
    const dichtknop = h("button", { type: "button", class: "os-icoonknop os-kijk-sluit", "aria-label": "Close preview", title: "Close preview", onclick: sluit }, icoon("close"));
    let getoond = {};

    function inhoud(k, app) {
        if (app) return h("p", { text: `Opens ${app.naam}.` });
        if (k.type !== "dir") return leesbaar(k.name, k.node.content, (adres) => ctx.open("browser", { adres }));
        const dingen = ordenen(erin(k.node), VOLGORDES[0]);
        return dingen.length ? namen(dingen) : h("p", { text: "This folder is empty." });
    }
    function knopVoor(k, app) {
        const [ic, naam, doe] = k.uit !== undefined ? ["undo", "Restore", herstel] : app ? [app.icoon, `Open ${app.naam}`, open] : k.type === "dir" ? ["folder", "Open", open] : ["buckycode", "Open in BuckyCode", open];
        return h("button", { type: "button", class: "os-knop", onclick: () => doe(k) }, icoon(ic), h("span", { text: naam }));
    }

    return {
        el,
        dichtknop,
        /** Toon wat er gekozen is (`ks`), of de map waar je in staat (`hier`) als dat niets is. Staat het er al zo, dan blijft het staan, met zijn plek. */
        teken(ks, hier) {
            const k = ks.length === 1 ? ks[0] : null;
            const veel = ks.length > 1;
            const wat = k || hier;
            const reden = !veel && opslag.reden(wat.path);
            const tekst = veel ? ks.map((x) => x.path).join("/") : wat.type === "dir" ? Object.keys(wat.node.children).join("/") : wat.node.content;
            const { aantal: n, tekens } = veel ? tel(...ks.map((x) => x.node)) : {};
            const nu = { pad: veel ? "" : wat.path, gekozen: ks.length, tekst, reden, regels: veel ? `${n} ${tekens}` : `${wat.name} ${omvang(wat)} ${wanneer(gewijzigd(wat.node))} ${opslag.stand()}` };
            if (Object.keys(nu).every((x) => nu[x] === getoond[x])) return;
            const plek = el.querySelector(".os-kijk-inhoud");
            const boven = plek && getoond.pad === nu.pad ? plek.scrollTop : 0;
            const knoppen = () => [...el.querySelectorAll("button, .os-kijk-inhoud")];
            const had = knoppen().indexOf(document.activeElement);
            getoond = nu;
            const inBak = wat.path === BAK || wat.uit !== undefined;
            const app = k && !inBak && ctx.apps().find((a) => a.id === snelkoppeling(fs, k.path));
            const map = wat.type === "dir";
            const vlak = ks.length ? h("div", { class: "os-kijk-inhoud", tabindex: "0", role: "group", "aria-label": "Contents" }, veel ? namen(ks) : inhoud(k, app))
                : wat.path !== BAK || tekst ? h("p", { class: "os-stiltekst", text: inBak ? bakUitleg(opslag) : "Select a file to look inside." }) : null;
            el.replaceChildren(...[
                h("div", { class: "os-kijk-kop" }, h("h3", { text: veel ? aantal(ks.length) : wat.name }), dichtknop),
                feiten(veel ? [["Contains", bestanden(n)], ["Size", grootte(tekens)]] : [
                    wat.path !== BAK && ["Type", soort(wat)], [map ? "Contains" : "Size", omvang(wat)],
                    k && inBak ? ["Was in", wat.uit] : !inBak && ["Owner", wat.node.owner || "unknown"],
                    wat.path !== BAK && [k && inBak ? "Deleted" : "Modified", wanneer(k && inBak ? wat.op : gewijzigd(wat.node))], reden && ["Not saved", reden]]),
                k && knopVoor(k, app),
                vlak].filter(Boolean));
            if (boven) vlak.scrollTop = boven;
            if (had >= 0) knoppen()[had]?.focus({ preventScroll: true });
        }
    };
}

/** Alles wat de VM van dit bestand of deze map weet, als paneel. Een datum van maken staat er niet bij: die bewaart de server niet. */
export function eigenschappen({ fs, opslag, fly }, k, opener) {
    const uitBak = k.uit !== undefined;
    const vanVm = !uitBak && dicht(fs, k.path);
    const reden = opslag.reden(k.path);
    const { aantal: n, tekens } = tel(k.node);
    const stand = opslag.regel();
    const kop = h("h2", { tabindex: "-1", text: k.name });
    const el = h("section", { class: "os-paneel os-p-midden", role: "dialog", "aria-label": `Properties of ${k.name}` },
        h("div", { class: "os-p-kop" }, icoon(beeld(k), k.type === "dir" ? "is-map" : ""), kop, h("button", { type: "button", class: "os-icoonknop", "aria-label": "Close properties", title: "Close", onclick: () => fly.sluit() }, icoon("close"))),
        feiten([
            ["Type", soort(k)],
            uitBak ? ["Was in", k.uit] : ["Where", k.path === "/" ? "The top of this VM" : kort(fs, mapVan(k.path))],
            k.type === "dir" ? ["Contains", `${bestanden(n)}, ${grootte(tekens)}`] : ["Size", grootte(k.node.size)],
            ["Modified", voluit(gewijzigd(k.node))],
            uitBak && ["Deleted", voluit(k.op)],
            uitBak && ["Kept until", opslag.stand() === "gast" || reden ? "You close this tab" : voluit(k.op + BAK_MS)],
            ["Owner", k.node.owner || "unknown"],
            ["Saving", vanVm ? "Not needed, it comes with the VM." : reden ? `Only kept in this tab. ${reden}` : stand.startsWith("Saved") ? "Saved." : stand],
            ["Who can see this", vanVm ? "Everyone. It comes with the VM." : "You, and no other player."]
        ]));
    fly.toon(el, { opener, focus: () => kop.focus({ preventScroll: true }) });
}
