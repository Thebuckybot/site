/**
 * Het midden van Files: een tabel (Details), een lijst, tegels, of wat er bij het zoeken gevonden is. Welke rijen er gekozen zijn, houdt
 * selectie.js bij.
 *
 * Een rij blijft dezelfde rij zolang zijn pad er staat. Komt er intussen iets van een ander apparaat binnen, dan veranderen alleen de teksten: de
 * focus, een open menu en de plek waar je was blijven. Tab gaat naar een rij tegelijk; de pijltjes lopen langs de rest.
 *
 * Een grote map komt in stukken: 850 rijen in een keer neerzetten hield de pagina een of twee seconden vast.
 */
import { kort, mapVan } from "../bestanden.js";
import { h, nieuwId } from "../dom.js";
import { icoon } from "../icons.js";
import { grootte, wanneer } from "../status.js";
import { beeld, datumVan, soort, soortOfPlek } from "./soorten.js";
import { vind } from "./zoeken.js";

export const aantal = (n) => `${n} ${n === 1 ? "item" : "items"}`;
/** Hoe groot een bestand is, of hoeveel er in een map zit. */
export const omvang = (k) => (k.type === "dir" ? aantal(Object.keys(k.node.children).length) : grootte(k.node.size));

/** Zoveel rijen in een keer: meer dan er op een scherm past. De rest komt er meteen achteraan, en een klik of een toets kan er steeds tussen. */
const STUK = 40;
/** Zo ver onder de plek waar hij hoort zoekt hij nog naar een rij. */
const VOORUIT = 8;

const zet = (el, tekst) => { if (el.textContent !== tekst) el.textContent = tekst; };

/** De regel waar het woord in staat, met dat woord erin gemerkt. */
function metMerk(regel, q) {
    const i = vind(regel, q);
    return i < 0 ? [regel] : [regel.slice(0, i), h("mark", { text: regel.slice(i, i + q.length) }), regel.slice(i + q.length)];
}

export function maakRijen({ fs, lijst, meer, sorteer, vink }) {
    /** "details", "list", "tiles" of "zoek". */
    let vorm = "";
    let vraag = "";
    /** Staat er achter elke rij een vinkje om hem te kiezen, in plaats van de knop More? */
    let vinken = false;
    let kolommen = [];
    /** Waar de rijen in staan (`bak`) en wat er in de lijst staat (`heel`); bij een tabel zijn dat er twee. */
    let bak = null;
    let heel = null;
    let koppen = [];
    /** Wat er in de lijst hoort en in welke volgorde, de rijen die er al zijn, en hoeveel er daarvan op hun plek staan. */
    let dingen = new Map();
    let volg = [];
    let rijen = new Map();
    let klaar = 0;
    /** Wat er nog neergezet moet worden. */
    let rest = null;
    let klok = 0;
    let gekozen = new Set();
    let houder = null;
    /** Zijn er meer rijen gekozen, dan zegt een schermlezer dit erbij. */
    const uitleg = h("span", { id: nieuwId("os-gekozen"), hidden: true, text: "Selected" });

    function maakRij(k) {
        const naam = h("button", { type: "button", class: "os-files-naam", tabindex: "-1", "data-pad": k.path }, h("span", { text: k.name }));
        /** Wat er achteraan staat, en het deel daarvan dat de focus krijgt. */
        const knop = vinken ? h("input", { type: "checkbox", tabindex: "-1", "aria-label": `Select ${k.name}`, onchange: () => vink(k.path) })
            : h("button", { type: "button", class: "os-icoonknop", tabindex: "-1", "aria-label": `More for ${k.name}`, title: "More", "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => meer(k.path, knop) }, icoon("more"));
        const achter = vinken ? h("label", { class: "os-vink os-files-vink" }, knop, h("i", { "aria-hidden": "true" })) : knop;
        const onder = h("span", { class: "os-files-onder" });
        const vast = [icoon(beeld(k), k.type === "dir" ? "is-map" : ""), naam, onder];
        const r = { naam, knop, k };
        if (vorm === "details") {
            const cel = { modified: h("td"), type: h("td"), size: h("td") };
            r.el = h("tr", { class: "os-files-rij" }, h("th", { scope: "row" }, h("div", { class: "os-files-cel" }, vast)), Object.values(cel), h("td", {}, achter));
            r.zet = () => {
                const tijd = wanneer(datumVan(r.k));
                zet(cel.modified, tijd);
                zet(cel.type, soortOfPlek(r.k));
                zet(cel.size, omvang(r.k));
                zet(onder, `${r.k.uit ? `from ${r.k.uit}` : soort(r.k)}, ${tijd}`);
            };
        } else {
            const regel = h("span", { class: "os-files-regel" });
            r.el = h("li", { class: "os-files-rij" }, vast, k.regel !== undefined && regel, achter);
            r.zet = () => {
                zet(onder, vorm === "zoek" ? `in ${kort(fs, mapVan(k.path))}` : r.k.uit && vorm === "list" ? `from ${r.k.uit}` : omvang(r.k));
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
        koppen = kolommen.map(([op, naam]) => h("th", { scope: "col", "data-op": op }, h("button", { type: "button", onclick: () => sorteer(op) }, h("span", { text: naam }), icoon("omlaag"))));
        bak = h("tbody");
        heel = h("table", { class: "os-files-tabel" }, h("thead", {}, h("tr", {}, koppen, h("th", { scope: "col" }, h("span", { class: "os-lezer", text: vinken ? "Selected" : "More" })))), bak);
    }

    /** De rijen op hun plek zetten, een stuk per keer. Wat al goed staat blijft staan, en wie de focus heeft ook: die raakt een rij kwijt als je hem verplaatst. */
    function* leg(typ) {
        const metFocus = () => {
            const el = document.activeElement.closest("[data-rij], .is-naam");
            return el && (el === typ?.el || (dingen.has(el.dataset.rij) && el.dataset.rij !== typ?.pad)) ? el : null;
        };
        let hier = bak.firstChild;
        let blijft = metFocus();
        let nieuw = 0;
        const ruim = (tot) => {
            while (hier !== tot) {
                const weg = hier;
                hier = hier.nextSibling;
                weg.remove();
            }
        };
        const zetNeer = (el) => {
            // Ligt hij hier vlak onder, dan gaan de rijen ertussen eruit: die horen verderop. Anders moet alles wat hierna komt verhuizen.
            let ver = hier;
            for (let i = 0; ver && ver !== el && (el === blijft || (ver !== blijft && i < VOORUIT)); i += 1) ver = ver.nextSibling;
            if (ver === el) {
                ruim(el);
                hier = el.nextSibling;
            } else {
                bak.insertBefore(el, hier);
                nieuw += 1;
            }
        };
        if (typ && !typ.pad) zetNeer(typ.el);
        for (const [pad, k] of dingen) {
            const r = rijen.get(pad) || maakRij(k);
            if (!rijen.has(pad)) {
                rijen.set(pad, r);
                if (gekozen.has(pad)) merk(pad, true);
                if (pad === houder) houd(pad);
            }
            r.k = k;
            r.zet();
            zetNeer(typ && typ.pad === pad ? typ.el : r.el);
            klaar += 1;
            if (nieuw < STUK) continue;
            nieuw = 0;
            yield;
            blijft = metFocus();
        }
        ruim(null);
    }
    function stuk() {
        if (rest?.next().done) rest = null;
    }
    function verder() {
        stuk();
        klok = rest ? setTimeout(verder) : 0;
    }
    function stop() {
        clearTimeout(klok);
        rest = null;
    }
    /** Deze rij is nu nodig: staat hij er nog niet, dan komt alles tot en met deze er in een keer bij. */
    function nu(pad) {
        const i = volg.indexOf(pad);
        while (rest && i >= klaar) stuk();
        return rijen.get(pad);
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
        if (vinken) r.knop.checked = aan;
        // Een rij is "deze hier"; bij meer rijen heeft elke rij erbij staan dat hij gekozen is.
        for (const [naam, als] of [["aria-current", aan && gekozen.size === 1 && "true"], ["aria-describedby", aan && gekozen.size > 1 && uitleg.id]]) {
            if (als) r.naam.setAttribute(naam, als);
            else r.naam.removeAttribute(naam);
        }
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
         * als er niets is. Met `kiest` staan er vinkjes. `koppen` zijn de namen van de kolommen.
         */
        toon({ items, als, volgorde, naam, q, typ, leeg, kiest, koppen: namen }) {
            const anders = als !== vorm || q !== vraag || namen !== kolommen;
            const metPlek = !anders && kiest !== vinken && lijst.scrollTop;
            if (anders || kiest !== vinken) {
                vorm = als;
                vraag = q;
                vinken = kiest;
                kolommen = namen;
                bouw();
            }
            stop();
            dingen = new Map(items.map((k) => [k.path, k]));
            volg = [...dingen.keys()];
            for (const [p, r] of rijen) {
                if (dingen.get(p)?.type === r.k.type) continue;
                r.el.remove();
                rijen.delete(p);
            }
            klaar = 0;
            rest = leg(typ);
            verder();
            heel.setAttribute("aria-label", naam);
            if (vorm === "details") {
                const [op, richting] = volgorde.split("-");
                for (const th of koppen) {
                    if (th.dataset.op === op) th.setAttribute("aria-sort", richting === "asc" ? "ascending" : "descending");
                    else th.removeAttribute("aria-sort");
                }
            }
            const wat = volg.length || typ ? heel : leeg();
            if (wat !== heel || lijst.firstChild !== heel) lijst.replaceChildren(wat, uitleg);
            houd(dingen.has(houder) ? houder : volg[0]);
            if (metPlek) {
                this.stukTot(metPlek + lijst.clientHeight);
                lijst.scrollTop = metPlek;
            }
            if (!anders) return;
            // Een andere weergave begint bovenaan, of bij wat er gekozen is. Treffers altijd bovenaan: daar staan de beste.
            lijst.scrollTop = 0;
            const [eerste] = gekozen;
            if (dingen.has(eerste) && vorm !== "zoek") this.inZicht(eerste);
        },
        /** Wijs deze rijen aan, en geen andere. Tab komt uit op `laatst`. */
        kies(paden, laatst) {
            const was = gekozen;
            gekozen = paden;
            for (const p of new Set([...was, ...paden])) merk(p, paden.has(p));
            if (dingen.has(laatst)) houd(laatst);
        },
        stop,
        /** Zet alles neer wat boven deze hoogte valt. */
        stukTot(hoogte) { while (rest && lijst.scrollHeight < hoogte) stuk(); },
        item: (pad) => dingen.get(pad) || null,
        /** Alle paden zoals ze onder elkaar staan. */
        volgorde: () => volg,
        bij: (el) => el.closest("[data-rij]")?.dataset.rij,
        /** De knop met de naam: van dit pad, of van de rij waar Tab uitkomt. */
        knop: (pad = houder) => nu(pad)?.naam || null,
        focus(pad = houder, stil = true) {
            const r = nu(pad);
            if (r) r.naam.focus({ preventScroll: stil });
            return Boolean(r);
        },
        inZicht: (pad) => nu(pad)?.el.scrollIntoView({ block: "nearest" }),
        /** Waar een pijltje heen gaat, of niets als deze toets geen pijltje is. Tegels staan naast elkaar, de rest onder elkaar. */
        naar(toets, pad) {
            const i = volg.indexOf(pad);
            const boven = (n) => rijen.get(volg[n])?.el.offsetTop;
            let breed = 1;
            if (vorm === "tiles") while (boven(breed) === boven(0)) breed += 1;
            // Is de onderste rij korter, dan is recht eronder niets: dan het laatste.
            const eind = volg.length - 1;
            const onder = i + breed > eind && Math.floor(i / breed) < Math.floor(eind / breed) ? eind : i + breed;
            const j = { ArrowDown: onder, ArrowUp: i - breed, Home: 0, End: eind, ...(vorm === "tiles" && { ArrowRight: i + 1, ArrowLeft: i - 1 }) }[toets];
            return j === undefined ? undefined : volg[j] || pad;
        },
        /** Wie er na deze rijen komt als ze weg zijn. */
        buur(paden) {
            const eind = Math.max(0, ...paden.map((p) => volg.indexOf(p)));
            const blijft = (p) => !paden.includes(p);
            return volg.slice(eind + 1).find(blijft) || volg.slice(0, eind).filter(blijft).pop();
        }
    };
}
