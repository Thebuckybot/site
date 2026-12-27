/** Drie vragen als paneel: naar welke map iets moet (Move to), welke bestanden mee gaan (Attach files), en of je iets echt voorgoed weg wilt hebben. */
import { dicht, kort, mapNaam, mapVan, snelkoppeling } from "../bestanden.js";
import { h, zetMaten } from "../dom.js";
import { icoon } from "../icons.js";
import { grootte } from "../status.js";
import { beeld } from "./soorten.js";

/** Zoveel mappen staan er in de lijst. Een script kan er honderden maken; dan typ je een stuk van de naam. */
const MAX_MAPPEN = 60;
/** Vanaf zoveel mappen staat er een zoekveld boven. */
const ZOEK_VANAF = 12;
const stil = { preventScroll: true };

function paneel(fly, kop, ...inhoud) {
    const titel = h("h2", { tabindex: "-1", text: kop });
    return h("section", { class: "os-paneel os-p-midden", role: "dialog", "aria-label": kop },
        h("div", { class: "os-p-kop" }, titel, h("button", { type: "button", class: "os-icoonknop", "aria-label": "Close", title: "Close", onclick: () => fly.sluit() }, icoon("close"))), ...inhoud);
}

/** Alle mappen waar je iets in mag zetten, zoals je ze in een boom ziet: eerst je eigen map, dan de rest. */
function mappen(fs, mag) {
    const uit = [];
    const loop = (map, naam, diep) => {
        if (dicht(fs, map)) return;
        uit.push({ map, naam, diep, uit: !mag(map) });
        for (const k of fs.list(map)) if (k.type === "dir" && !fs.homePath.startsWith(`${k.path}/`) && k.path !== fs.homePath) loop(k.path, k.name, diep + 1);
    };
    loop(fs.homePath, "Home", 0);
    loop("/", "Bucky VM", 0);
    return uit;
}

/**
 * Kies een map. `mag(map)` zegt of het daar kan; wat niet kan staat er wel, want anders mist er een map in de boom, maar je kunt hem niet kiezen.
 * `doe(map)` krijgt de keuze.
 */
export function kiesMap({ fs, fly }, { kop, mag, opener, doe }) {
    const alle = mappen(fs, mag);
    const lijst = h("ul", { class: "os-kiesmap", "aria-label": "Folders" });
    const rest = h("p", { class: "os-stiltekst", role: "status" });
    const veld = alle.length >= ZOEK_VANAF && h("input", { type: "search", "aria-label": "Find a folder", placeholder: "Find a folder", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: "100" });
    const teken = () => {
        const q = veld ? veld.value.trim().toLowerCase() : "";
        const raak = q ? alle.filter((m) => !m.uit && m.naam.toLowerCase().includes(q)) : alle;
        lijst.replaceChildren(...raak.slice(0, MAX_MAPPEN).map((m) => {
            const knop = h("button", { type: "button", "aria-disabled": m.uit ? "true" : null, onclick: () => {
                if (m.uit) return;
                fly.sluit();
                doe(m.map);
            } }, icoon("folder"), h("span", { text: m.naam }), q && h("span", { class: "os-stiltekst", text: kort(fs, mapVan(m.map)) }));
            zetMaten(knop, { "--diep": q ? 0 : m.diep });
            return h("li", {}, knop);
        }));
        rest.textContent = !raak.length ? "No folder by that name." : raak.length > MAX_MAPPEN ? `and ${raak.length - MAX_MAPPEN} more. Type part of the name.` : "";
    };
    teken();
    const el = paneel(fly, kop, veld && h("div", { class: "os-zoek" }, icoon("search"), veld), lijst, rest);
    const knoppen = () => [...lijst.querySelectorAll("button:not([aria-disabled])")];
    if (veld) veld.addEventListener("input", teken);
    el.addEventListener("keydown", (e) => {
        const alleKnoppen = knoppen();
        const i = alleKnoppen.indexOf(document.activeElement);
        if (e.key === "Enter" && e.target === veld && !e.isComposing) {
            e.preventDefault();
            if (veld.value.trim()) alleKnoppen[0]?.click();
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            alleKnoppen[Math.min(i + 1, alleKnoppen.length - 1)]?.focus();
        } else if (e.key === "ArrowUp" && i >= 0) {
            e.preventDefault();
            (alleKnoppen[i - 1] || veld || alleKnoppen[0]).focus();
        }
    });
    fly.toon(el, { opener, focus: () => (veld || knoppen()[0] || el.querySelector("button")).focus(stil) });
}

/** Zoveel bestanden staan er in de lijst, in een map of na het zoeken. */
const MAX_BESTANDEN = 100;

/** Alle bestanden van de VM die iemand mee kan geven. Een snelkoppeling zegt een ander niets. */
function bestanden(fs, map = "/") {
    return fs.list(map).flatMap((k) => (k.type === "dir" ? bestanden(fs, k.path) : snelkoppeling(fs, k.path) === null ? [k] : []));
}

/**
 * Kies een of meer bestanden. Je begint in je eigen map, klikt door naar een andere, of zoekt op naam in alles tegelijk; wat je aanvinkt blijft
 * gekozen. `keur(paden)` geeft { regel, mis }: wat er onderaan staat, en of het zo niet kan. `doe(paden)` krijgt de keuze.
 */
export function kiesBestanden({ fs, fly }, { kop, keur, opener, doe }) {
    const gekozen = new Set();
    let map = fs.homePath;
    const veld = h("input", { type: "search", "aria-label": "Find a file", placeholder: "Find a file", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: "100" });
    const plek = h("h3", { tabindex: "-1" });
    const omhoog = h("button", { type: "button", class: "os-icoonknop", onclick: () => ga(mapVan(map)) }, icoon("up"));
    const lijst = h("ul", { class: "os-kiesmap os-kiesbestand" });
    const rest = h("p", { class: "os-stiltekst", role: "status" });
    const regel = h("p", { class: "os-kies-regel", role: "status" });
    const ja = h("button", { type: "button", class: "os-primary", onclick: () => {
        if (ja.getAttribute("aria-disabled")) return;
        fly.sluit();
        doe([...gekozen]);
    } }, icoon("attach"), h("span", {}));

    function tekenKeuze() {
        const { regel: tekst, mis } = keur([...gekozen]);
        regel.textContent = tekst;
        regel.classList.toggle("is-fout", mis);
        ja.lastElementChild.textContent = gekozen.size > 1 ? `Attach ${gekozen.size} files` : "Attach file";
        if (mis || !gekozen.size) ja.setAttribute("aria-disabled", "true");
        else ja.removeAttribute("aria-disabled");
    }
    function rij(k, metPlek) {
        if (k.type === "dir") return h("li", {}, h("button", { type: "button", onclick: () => ga(k.path) }, icoon("folder"), h("span", { text: k.name }), icoon("chevron")));
        const vink = h("input", { type: "checkbox", checked: gekozen.has(k.path), onchange: () => {
            if (vink.checked) gekozen.add(k.path);
            else gekozen.delete(k.path);
            tekenKeuze();
        } });
        return h("li", {}, h("label", { class: "os-vink" }, vink, h("i"), icoon(beeld(k)), h("span", { text: k.name }), h("span", { class: "os-stiltekst", text: metPlek ? kort(fs, mapVan(k.path)) : grootte(k.node.size) })));
    }
    function teken() {
        const q = veld.value.trim().toLowerCase();
        // Een pad mag ook: ~/notes.txt, of een stuk als scripts/menu.
        const pad = q.includes("/") && (/^[~/]/.test(q) ? fs.resolve(map, veld.value.trim()).toLowerCase() : q);
        const alles = q ? bestanden(fs).filter((k) => (pad ? k.path.toLowerCase().includes(pad) : k.name.toLowerCase().includes(q))) : fs.list(map).filter((k) => k.type === "dir" || snelkoppeling(fs, k.path) === null);
        const op = (a, b) => Number(b.type === "dir") - Number(a.type === "dir") || a.name.localeCompare(b.name, "en", { numeric: true });
        lijst.replaceChildren(...alles.sort(op).slice(0, MAX_BESTANDEN).map((k) => rij(k, Boolean(q))));
        lijst.setAttribute("aria-label", q ? "Files found" : mapNaam(fs, map));
        plek.textContent = q ? "Everywhere" : mapNaam(fs, map);
        omhoog.hidden = Boolean(q) || map === "/";
        const naar = `Up to ${mapNaam(fs, mapVan(map))}`;
        omhoog.setAttribute("aria-label", naar);
        omhoog.title = naar;
        rest.textContent = !alles.length ? (q ? "No file by that name." : "This folder is empty.") : alles.length > MAX_BESTANDEN ? `and ${alles.length - MAX_BESTANDEN} more. Type part of the name.` : "";
    }
    /** Naar een andere map. De focus gaat naar de naam, want de knop waar je op klikte is er niet meer. */
    function ga(naar) {
        map = naar;
        teken();
        lijst.scrollTop = 0;
        plek.focus(stil);
    }

    const el = paneel(fly, kop, h("div", { class: "os-zoek" }, icoon("search"), veld), h("div", { class: "os-kies-plek" }, omhoog, plek), lijst, rest, regel,
        h("div", { class: "os-acties" }, ja, h("button", { type: "button", class: "os-knop", text: "Cancel", onclick: () => fly.sluit() })));
    veld.addEventListener("input", teken);
    el.addEventListener("keydown", (e) => {
        const dingen = [...lijst.querySelectorAll("button, input")];
        const i = dingen.indexOf(document.activeElement);
        if (e.key !== "ArrowDown" && !(e.key === "ArrowUp" && i >= 0)) return;
        e.preventDefault();
        (e.key === "ArrowDown" ? dingen[Math.min(i + 1, dingen.length - 1)] : dingen[i - 1] || veld)?.focus();
    });
    teken();
    tekenKeuze();
    fly.toon(el, { opener, focus: () => plek.focus(stil) });
}

/** Iets dat niet meer terug te draaien is. De focus begint op "Keep", zodat Enter niets wist. */
export function vraagZeker({ fly }, { kop, tekst, ja, doe, opener }) {
    const nee = h("button", { type: "button", class: "os-knop", text: "Keep", onclick: () => fly.sluit() });
    const el = paneel(fly, kop, h("p", { text: tekst }), h("div", { class: "os-acties" }, nee, h("button", { type: "button", class: "os-knop is-weg", onclick: () => {
        fly.sluit();
        doe();
    } }, icoon("trash"), h("span", { text: ja }))));
    el.setAttribute("role", "alertdialog");
    fly.toon(el, { opener, focus: () => nee.focus(stil) });
}
