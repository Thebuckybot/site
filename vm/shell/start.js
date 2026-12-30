/**
 * Het startmenu: alle apps, wat je het laatst opende of veranderde, en zoeken over alles (zoekalles.js). Op een telefoon is het zoeken een
 * eigen scherm (`los`), zonder de tegels van de apps.
 *
 * Zoeken is een keuzelijst onder een veld: de focus blijft in het veld, pijltjes kiezen, Enter opent. De zoektekst wordt niet bewaard.
 */
import { basis, mapVan } from "./bestanden.js";
import { h, nieuwId } from "./dom.js";
import { icoon } from "./icons.js";

export function maakStart({ fs, apps, recent, open, openPad, zoek, kies, zeg, voet, los }) {
    const kort = (pad) => (pad === fs.homePath ? "Home" : pad.startsWith(`${fs.homePath}/`) ? pad.slice(fs.homePath.length + 1) : pad);
    const lijstId = nieuwId("os-zoek-lijst");
    const veld = h("input", { type: "search", role: "combobox", "aria-label": "Search apps and files", "aria-autocomplete": "list", "aria-controls": lijstId, "aria-expanded": "false",
        placeholder: "Search apps and files", autocomplete: "off", spellcheck: "false", enterkeyhint: "go" });
    const vak = h("div", { class: "os-start-vak" });
    /** De opties van nu, in volgorde; `keus` is de aangewezen. */
    let opties = [];
    let keus = 0;

    function wijs(n) {
        keus = opties.length ? (n + opties.length) % opties.length : -1;
        opties.forEach((o, i) => o.el.setAttribute("aria-selected", String(i === keus)));
        if (keus >= 0) {
            veld.setAttribute("aria-activedescendant", opties[keus].el.id);
            opties[keus].el.scrollIntoView({ block: "nearest" });
        } else veld.removeAttribute("aria-activedescendant");
    }

    function optie(t) {
        const el = h("div", { id: nieuwId("os-zoek-optie"), class: "os-rij os-optie", role: "option", "aria-selected": "false", onclick: () => kies(t.doel), onpointerdown: (e) => e.preventDefault() },
            icoon(t.icoon), h("span", { class: "os-rij-naam", text: t.naam }), h("span", { class: "os-stiltekst", text: t.sub }));
        opties.push({ el, doel: t.doel });
        return el;
    }

    const knopRij = (t) => h("button", { type: "button", class: "os-rij", onclick: t.doe }, icoon(t.icoon), h("span", { class: "os-rij-naam", text: t.naam }), h("span", { class: "os-stiltekst", text: t.sub }));

    function ruststand() {
        const paden = recent.filter((p) => fs.exists(p)).slice(0, 4);
        return [
            !los && h("h3", { text: "Apps" }),
            !los && h("div", { class: "os-start-apps" }, apps.map((a) => h("button", { type: "button", class: "os-start-app", onclick: () => open(a.id) }, h("span", { class: "os-tegel" }, icoon(a.icoon)), h("span", { text: a.naam })))),
            h("h3", { text: "Recent files" }),
            paden.length ? h("div", { class: "os-lijst" }, paden.map((p) => knopRij({ naam: basis(p), sub: kort(mapVan(p)), icoon: fs.isDir(p) ? "folder" : "file", doe: () => openPad(p) })))
                : h("p", { class: "os-leeg", text: "Files you open or change show up here." })
        ];
    }

    let geteld = "";
    function teken() {
        const vraag = veld.value.trim();
        opties = [];
        if (!vraag) {
            veld.setAttribute("aria-expanded", "false");
            veld.removeAttribute("aria-activedescendant");
            keus = -1;
            vak.replaceChildren(...ruststand().filter(Boolean));
            geteld = "";
            return;
        }
        const groepen = zoek(vraag);
        const lijst = h("div", { id: lijstId, class: "os-zoek-uit", role: "listbox", "aria-label": "Results" }, groepen.map((g) => {
            const kopId = nieuwId("os-zoek-groep");
            return h("div", { role: "group", "aria-labelledby": kopId }, h("p", { id: kopId, class: "os-zoek-kop", role: "presentation", text: g.groep }), g.treffers.map(optie));
        }));
        vak.replaceChildren(groepen.length ? lijst : h("p", { class: "os-leeg", text: "Nothing by that name." }));
        veld.setAttribute("aria-expanded", String(Boolean(groepen.length)));
        wijs(0);
        const zin = opties.length === 1 ? "1 result." : `${opties.length} results.`;
        if (zin !== geteld) zeg(groepen.length ? zin : "Nothing by that name.");
        geteld = zin;
    }
    veld.addEventListener("input", teken);

    const inhoud = [h("div", { class: "os-zoek" }, icoon("search"), veld), vak];
    const el = los ? h("div", { class: "os-zoekscherm" }, inhoud)
        : h("section", { class: "os-paneel os-start", role: "dialog", "aria-label": "Start" }, inhoud, h("footer", {}, voet));

    el.addEventListener("keydown", (e) => {
        if (e.target === veld && opties.length) {
            const naar = { ArrowDown: keus + 1, ArrowUp: keus - 1 }[e.key];
            if (naar !== undefined) {
                e.preventDefault();
                wijs(naar);
            } else if (e.key === "Enter" && opties[keus]) {
                e.preventDefault();
                kies(opties[keus].doel);
            }
            return;
        }
        const knoppen = [...vak.querySelectorAll("button")];
        const i = knoppen.indexOf(document.activeElement);
        if (e.key === "ArrowDown" && knoppen.length) {
            e.preventDefault();
            knoppen[Math.min(i + 1, knoppen.length - 1)].focus();
        } else if (e.key === "ArrowUp" && i >= 0) {
            e.preventDefault();
            (knoppen[i - 1] || veld).focus();
        }
    });
    teken();
    return {
        el,
        focus: () => veld.focus({ preventScroll: true }),
        /** Er is iets bijgekomen om in te zoeken (de codeverwijzing). Help staat achteraan, dus de keus blijft op dezelfde plek. */
        opnieuw() {
            if (!veld.value.trim()) return;
            const was = keus;
            teken();
            if (was > 0) wijs(was);
        }
    };
}
