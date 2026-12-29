/**
 * Het meldingencentrum (ontwerp-vm.md, 50.5): de meldingen van deze sessie (hoogstens vijftig), een teller voor ongelezen, Do not
 * disturb en per bron banners aan of uit. Geen geluid, geen pushmeldingen, niets op de server. Teksten komen als tekst in de pagina,
 * nooit als opmaak.
 *
 * Een paneel op breed scherm, een eigen scherm op een telefoon; de inhoud is dezelfde.
 */
import { h } from "./dom.js";
import { icoon } from "./icons.js";
import { dempbaar } from "./meldingen.js";

export function maakMeldcentrum({ meldingen, klok, bronNaam, zetGedempt }) {
    const kop = h("h2", { tabindex: "-1", text: "Notifications" });
    const stoor = h("button", { type: "button", class: "os-schakel", role: "switch", onclick: () => meldingen.zetNietStoren(!meldingen.nietStoren()) },
        h("span", { text: "Do not disturb" }), h("i", { "aria-hidden": "true" }));
    const wis = h("button", { type: "button", class: "os-knop os-meld-wis", text: "Clear all", onclick: () => { meldingen.leeg(); kop.focus({ preventScroll: true }); } });
    const lijst = h("div", { class: "os-meld-vak" });
    const bronVak = h("div", { class: "os-meld-bronnen" });
    const bronnen = h("details", {}, h("summary", { text: "Sources" }), bronVak);
    const el = h("div", { class: "os-meldcentrum" }, kop, stoor, lijst, wis, bronnen);
    const knoppenPerBron = new Map();

    /** Alleen bronnen die iets zeiden, of uitgezet zijn. */
    function alleBronnen() {
        return [...new Set([...meldingen.geschiedenis().map((m) => m.bron), ...meldingen.gedempt()])].filter(dempbaar);
    }
    function bronKnop(bron) {
        let knop = knoppenPerBron.get(bron);
        if (!knop) {
            knop = h("button", { type: "button", class: "os-schakel", role: "switch", onclick: () => {
                const uit = new Set(meldingen.gedempt());
                if (uit.has(bron)) uit.delete(bron);
                else uit.add(bron);
                zetGedempt([...uit]);
            } }, h("span", { text: `Banners from ${bronNaam(bron)}` }), h("i", { "aria-hidden": "true" }));
            knoppenPerBron.set(bron, knop);
        }
        knop.setAttribute("aria-checked", String(!meldingen.gedempt().includes(bron)));
        return knop;
    }

    function teken() {
        const had = lijst.contains(document.activeElement) ? [...lijst.querySelectorAll("button")].indexOf(document.activeElement) : -1;
        const alle = meldingen.geschiedenis();
        stoor.setAttribute("aria-checked", String(meldingen.nietStoren()));
        lijst.replaceChildren(alle.length
            ? h("ul", { class: "os-meldlijst" }, alle.map((m) => h("li", {},
                h("div", { class: "os-meld-tekst" }, h("p", { text: m.tekst }), h("p", { class: "os-stiltekst" }, `${bronNaam(m.bron)}, `, h("time", { text: klok.uur(m.op) }))),
                h("button", { type: "button", class: "os-icoonknop", "aria-label": `Dismiss: ${m.tekst.slice(0, 60)}`, title: "Dismiss", onclick: () => meldingen.haalWeg(m.id) }, icoon("close")))))
            : h("p", { class: "os-leeg", text: "Nothing to report. Enjoy it." }));
        wis.hidden = !alle.length;
        const rij = alleBronnen();
        bronnen.hidden = !rij.length;
        const nieuw = rij.map(bronKnop);
        // Alleen vervangen als er iets verandert: anders verliest een schakelaar de focus op zijn eigen klik.
        if (nieuw.length !== bronVak.children.length || nieuw.some((k, i) => bronVak.children[i] !== k)) bronVak.replaceChildren(...nieuw);
        if (had >= 0) {
            const knoppen = lijst.querySelectorAll("button");
            (knoppen[Math.min(had, knoppen.length - 1)] || kop).focus({ preventScroll: true });
        }
    }

    const los = meldingen.bij(() => {
        // Weg van het scherm: dan hoeft het niet meer bij te blijven.
        if (!el.isConnected) return los();
        teken();
        return meldingen.gezien();
    });
    teken();
    return {
        el,
        focus: () => kop.focus({ preventScroll: true }),
        /** Het staat in beeld: wat er nu is, heb je gezien. */
        gezien: () => meldingen.gezien()
    };
}
