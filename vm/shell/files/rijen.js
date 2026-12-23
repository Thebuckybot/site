/**
 * Het midden van Files: een tabel (Details), een lijst, tegels, of wat er bij het zoeken gevonden is.
 *
 * Een rij blijft dezelfde rij zolang zijn pad er staat. Komt er intussen iets van een ander apparaat binnen, dan veranderen alleen de teksten: de
 * focus, een open menu en de plek waar je was blijven. Tab gaat naar een rij tegelijk; de pijltjes lopen langs de rest.
 */
import { kort, mapVan } from "../bestanden.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { grootte, wanneer } from "../status.js";
import { KOLOMMEN, beeld, gewijzigd, soort } from "./soorten.js";

export const aantal = (n) => `${n} ${n === 1 ? "item" : "items"}`;
/** Hoe groot een bestand is, of hoeveel er in een map zit. */
export const omvang = (k) => (k.type === "dir" ? aantal(Object.keys(k.node.children).length) : grootte(k.node.size));

const zet = (el, tekst) => { if (el.textContent !== tekst) el.textContent = tekst; };

/** De regel waar het woord in staat, met dat woord erin gemerkt. */
function metMerk(regel, q) {
    const i = regel.toLowerCase().indexOf(q.toLowerCase());
    return i < 0 ? [regel] : [regel.slice(0, i), h("mark", { text: regel.slice(i, i + q.length) }), regel.slice(i + q.length)];
}

export function maakRijen({ fs, lijst, meer, sorteer }) {
    /** "details", "list", "tiles" of "zoek". */
    let vorm = "";
    let vraag = "";
    /** Waar de rijen in staan (`bak`) en wat er in de lijst staat (`heel`); bij een tabel zijn dat er twee. */
    let bak = null;
    let heel = null;
    let koppen = [];
    let rijen = new Map();
    let volg = [];
    let gekozen = null;
    let houder = null;

    function maakRij(k) {
        const naam = h("button", { type: "button", class: "os-files-naam", tabindex: "-1", "data-pad": k.path }, h("span", { text: k.name }));
        const knop = h("button", { type: "button", class: "os-icoonknop", tabindex: "-1", "aria-label": `More for ${k.name}`, title: "More", "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => meer(k.path, knop) }, icoon("more"));
        const onder = h("span", { class: "os-files-onder" });
        const vast = [icoon(beeld(k), k.type === "dir" ? "is-map" : ""), naam, onder];
        const r = { naam, knop, k };
        if (vorm === "details") {
            const cel = { modified: h("td"), type: h("td"), size: h("td") };
            r.el = h("tr", { class: "os-files-rij" }, h("th", { scope: "row" }, h("div", { class: "os-files-cel" }, vast)), Object.values(cel), h("td", {}, knop));
            r.zet = () => {
                const [wat, tijd] = [soort(r.k), wanneer(gewijzigd(r.k.node))];
                zet(cel.modified, tijd);
                zet(cel.type, wat);
                zet(cel.size, omvang(r.k));
                zet(onder, `${wat}, ${tijd}`);
            };
        } else {
            const regel = h("span", { class: "os-files-regel" });
            r.el = h("li", { class: "os-files-rij" }, vast, k.regel !== undefined && regel, knop);
            r.zet = () => {
                zet(onder, vorm === "zoek" ? `in ${kort(fs, mapVan(k.path))}` : omvang(r.k));
                if (r.k.regel !== undefined && regel.textContent !== r.k.regel) regel.replaceChildren(...metMerk(r.k.regel, vraag));
            };
        }
        r.el.dataset.rij = k.path;
        return r;
    }

    function bouw() {
        rijen = new Map();
        if (vorm !== "details") {
            heel = bak = h("ul", { class: { tiles: "is-tegels", zoek: "is-zoek" }[vorm] });
            return;
        }
        koppen = KOLOMMEN.map(([op, naam]) => h("th", { scope: "col", "data-op": op }, h("button", { type: "button", onclick: () => sorteer(op) }, h("span", { text: naam }), icoon("omlaag"))));
        bak = h("tbody");
        heel = h("table", { class: "os-files-tabel" }, h("thead", {}, h("tr", {}, koppen, h("th", { scope: "col" }, h("span", { class: "os-lezer", text: "More" })))), bak);
    }

    /** Op deze rij komt Tab uit. */
    function houd(pad) {
        for (const p of [houder, pad]) {
            const r = rijen.get(p);
            if (r) r.naam.tabIndex = r.knop.tabIndex = p === pad ? 0 : -1;
        }
        houder = pad;
    }
    function merk(pad, aan) {
        const r = rijen.get(pad);
        if (!r) return;
        r.el.classList.toggle("is-gekozen", aan);
        if (aan) r.naam.setAttribute("aria-current", "true");
        else r.naam.removeAttribute("aria-current");
    }
    lijst.addEventListener("focusin", (e) => {
        const el = e.target.closest("[data-rij]");
        if (el && el.dataset.rij !== houder) houd(el.dataset.rij);
    });
    // Een naam die niet past staat afgekapt; met de muis erop zie je hem heel.
    lijst.addEventListener("pointerover", (e) => {
        const naam = e.target.closest(".os-files-naam");
        if (naam) naam.title = naam.scrollWidth > naam.clientWidth || naam.firstChild.scrollWidth > naam.firstChild.clientWidth || naam.firstChild.scrollHeight > naam.firstChild.clientHeight + 2 ? naam.textContent : "";
    });

    return {
        /**
         * `items` op volgorde. `typ` is de rij waarin iemand een naam typt: die komt op de plek van `typ.pad`, of bovenaan. `leeg` is wat er staat
         * als er niets is.
         */
        toon({ items, als, volgorde, naam, q, typ, leeg }) {
            if (als !== vorm || q !== vraag) {
                vorm = als;
                vraag = q;
                bouw();
            }
            const nieuw = new Map();
            for (const k of items) {
                const oud = rijen.get(k.path);
                const r = oud && oud.k.type === k.type ? oud : maakRij(k);
                r.k = k;
                r.zet();
                nieuw.set(k.path, r);
            }
            for (const [p, r] of rijen) if (nieuw.get(p) !== r) r.el.remove();
            rijen = nieuw;
            volg = [...rijen.keys()];
            const els = volg.map((p) => (typ && typ.pad === p ? typ.el : rijen.get(p).el));
            if (typ && !typ.pad) els.unshift(typ.el);
            // Wat al goed staat blijft staan: een verplaatste rij raakt zijn focus kwijt.
            let hier = bak.firstChild;
            for (const el of els) {
                if (el === hier) hier = hier.nextSibling;
                else bak.insertBefore(el, hier);
            }
            while (hier) {
                const weg = hier;
                hier = hier.nextSibling;
                weg.remove();
            }
            heel.setAttribute("aria-label", naam);
            if (vorm === "details") {
                const [op, richting] = volgorde.split("-");
                for (const th of koppen) {
                    if (th.dataset.op === op) th.setAttribute("aria-sort", richting === "asc" ? "ascending" : "descending");
                    else th.removeAttribute("aria-sort");
                }
            }
            const wat = els.length ? heel : leeg();
            if (wat !== heel || lijst.firstChild !== heel) lijst.replaceChildren(wat);
            this.kies(gekozen);
        },
        /** Wijs een rij aan, of niets. Geeft het pad terug als die rij er is. */
        kies(pad) {
            merk(gekozen, false);
            gekozen = rijen.has(pad) ? pad : null;
            merk(gekozen, true);
            houd(gekozen || (rijen.has(houder) ? houder : volg[0]));
            return gekozen;
        },
        item: (pad) => (rijen.has(pad) ? rijen.get(pad).k : null),
        bij: (el) => el.closest("[data-rij]")?.dataset.rij,
        /** De knop met de naam: van dit pad, of van de rij waar Tab uitkomt. */
        knop: (pad = houder) => rijen.get(pad)?.naam || null,
        focus(pad = houder, stil = true) {
            const r = rijen.get(pad);
            if (r) r.naam.focus({ preventScroll: stil });
            return Boolean(r);
        },
        inZicht: (pad) => rijen.get(pad)?.el.scrollIntoView({ block: "nearest" }),
        /** Waar een pijltje heen gaat, of niets als deze toets geen pijltje is. Tegels staan naast elkaar, de rest onder elkaar. */
        naar(toets, pad) {
            const i = volg.indexOf(pad);
            const boven = (p) => rijen.get(p).el.offsetTop;
            const breed = vorm === "tiles" ? Math.max(1, volg.filter((p) => boven(p) === boven(volg[0])).length) : 1;
            // Is de onderste rij korter, dan is recht eronder niets: dan het laatste.
            const eind = volg.length - 1;
            const onder = i + breed > eind && Math.floor(i / breed) < Math.floor(eind / breed) ? eind : i + breed;
            const j = { ArrowDown: onder, ArrowUp: i - breed, Home: 0, End: eind, ...(vorm === "tiles" && { ArrowRight: i + 1, ArrowLeft: i - 1 }) }[toets];
            return j === undefined ? undefined : volg[j] || pad;
        },
        /** Wie er na deze komt als hij weg is. */
        buur(pad) {
            const i = volg.indexOf(pad);
            return volg[i + 1] || volg[i - 1];
        }
    };
}
