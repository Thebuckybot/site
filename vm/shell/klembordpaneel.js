/**
 * Wat er op het klembord van de VM staat (klembord.js): tekst invoegen waar je het laatst typte of naar je computer kopieren, en
 * bestanden weer klaarzetten voor Paste in Files. Een paneel op breed scherm, een eigen scherm op een telefoon.
 */
import { h } from "./dom.js";
import { icoon } from "./icons.js";

export function maakKlembordPaneel({ klembord, doen, invoegen, kopieer, meld, zeg }) {
    const kop = h("h2", { tabindex: "-1", text: "Clipboard" });
    const lijst = h("div", { class: "os-klem-vak" });
    const wis = h("button", { type: "button", class: "os-knop", text: "Clear", onclick: () => { doen.zetKlem(null); klembord.wis(); kop.focus({ preventScroll: true }); } });
    const uitleg = h("p", { class: "os-stiltekst", text: "Only inside this VM, and gone when you sign out. The VM never reads your computer's clipboard." });
    const el = h("div", { class: "os-klembord" }, kop, lijst, wis, uitleg);

    const knop = (tekst, doe, meer) => h("button", { type: "button", class: "os-knop", onclick: doe, text: tekst, ...meer });
    /** Weg is weg: ook Paste in Files geeft het dan niet meer. */
    function haalWeg(x) {
        if (x.soort === "bestanden" && doen.klembord() === x.klem) doen.zetKlem(null);
        klembord.weg(x.id);
    }
    const wegKnop = (x, naam) => h("button", { type: "button", class: "os-icoonknop", "aria-label": `Remove ${naam}`, title: "Remove", onclick: () => haalWeg(x) }, icoon("close"));
    const korteTekst = (t) => (t.length > 120 ? `${t.slice(0, 120)}…` : t);

    function rij(x) {
        if (x.soort === "tekst") {
            const naam = `text: ${x.tekst.slice(0, 40)}`;
            return h("li", {}, h("p", { class: "os-klem-tekst", text: korteTekst(x.tekst) }), h("div", { class: "os-acties" },
                knop("Insert", () => {
                    if (!invoegen(x.tekst)) meld("Click in a text field first, then choose Insert.");
                }),
                knop("Copy", () => kopieer(x.tekst, "system", { gelukt: "Copied to your computer.", mislukt: "Your browser did not allow copying." })),
                wegKnop(x, naam)));
        }
        const namen = x.klem.dingen.map(doen.naamNu);
        const titel = `${x.klem.knip ? "Cut" : "Copied"}: ${namen.length > 2 ? `${namen.slice(0, 2).join(", ")} and ${namen.length - 2} more` : namen.join(", ")}`;
        const klaar = doen.klembord() === x.klem;
        return h("li", {}, h("p", { class: "os-klem-tekst", text: titel }), h("div", { class: "os-acties" },
            klaar ? h("p", { class: "os-stiltekst", text: "Ready: use Paste in Files." })
                : knop("Use for Paste", () => {
                    doen.zetKlem(x.klem);
                    zeg(`Ready. Paste in Files now gives ${namen[0]}${namen.length > 1 ? " and more" : ""}.`);
                    teken();
                    kop.focus({ preventScroll: true });
                }),
            wegKnop(x, titel)));
    }

    function teken() {
        const had = lijst.contains(document.activeElement) ? [...lijst.querySelectorAll("button")].indexOf(document.activeElement) : -1;
        const alle = klembord.lijst();
        lijst.replaceChildren(alle.length ? h("ul", { class: "os-meldlijst" }, alle.map(rij))
            : h("p", { class: "os-leeg", text: "Nothing copied yet. Cut and Copy in Files, or a Copy button in an app, shows up here." }));
        wis.hidden = !alle.length;
        if (had >= 0) {
            const knoppen = lijst.querySelectorAll("button");
            (knoppen[Math.min(had, knoppen.length - 1)] || kop).focus({ preventScroll: true });
        }
    }

    const los = klembord.bij(() => (el.isConnected ? teken() : los()));
    teken();
    return { el, focus: () => kop.focus({ preventScroll: true }) };
}
