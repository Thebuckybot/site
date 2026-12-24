/** Twee vragen als paneel: naar welke map iets moet (Move to), en of je iets echt voorgoed weg wilt hebben. */
import { dicht, kort, mapVan } from "../bestanden.js";
import { h, zetMaten } from "../dom.js";
import { icoon } from "../icons.js";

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
