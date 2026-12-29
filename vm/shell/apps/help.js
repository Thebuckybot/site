/**
 * Help (G-1, ontwerp-vm.md 49): links de artikelen met het zoekveld, rechts het artikel. Smal (een telefoon of een smal venster) is het een
 * lijst met daarachter het artikel, zoals Settings. De teksten staan in vm/help/artikelen.js; zoeken gaat in de browser, over titel en tekst.
 *
 * "For your role" toont wat bij deze speler past: gast of bewaard, wel of niet in een organisatie. Weet de VM het laatste niet, dan staan
 * beide er. SOC-rollen komen er pas bij met het SOC.
 */
import { ARTIKELEN, alleZinnen, artikelMet, leesbaar } from "../../help/artikelen.js";
import { segment } from "../../settings/bediening.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { haalOrg } from "./settings-rijen.js";

/** Smaller dan dit is er een vlak tegelijk. */
const SMAL = 620;

export function maak(ctx) {
    const appNaam = (id) => (ctx.apps().find((a) => a.id === id) || { naam: id }).naam;
    const zin = (z) => leesbaar(z, appNaam);
    let huidig = "getting-started";
    let stap = "lijst";
    let smal = ctx.schil() === "pocket";
    let filter = "alles";
    let org;
    let weg = false;

    const rollen = () => {
        const r = new Set([ctx.opslag.stand() === "gast" ? "guest" : "saver"]);
        if (org && org.naam) r.add("org");
        else if (org && org.naam === null) r.add("noorg");
        else r.add("org").add("noorg");
        return r;
    };
    const tekstVan = (a) => [a.titel, ...alleZinnen(a).map(zin)].join(" ").toLowerCase();

    /* ---------- de lijst ---------- */
    const veld = h("input", { type: "search", class: "os-set-veld", "aria-label": "Search help", placeholder: "Search help", autocomplete: "off", spellcheck: "false", enterkeyhint: "search" });
    const keus = segment({ naam: "Which articles", opties: [["alles", "All"], ["rol", "For your role"]], lees: () => filter, kies: (v) => { filter = v; tekenLijst(); meld(); } });
    keus.teken();
    const lijst = h("div", { class: "os-help-lijst" });
    const rond = h("button", { type: "button", class: "os-knop", onclick: () => ctx.rondleiding() }, icoon("forward"), h("span", { text: "Take the tour" }));
    const zij = h("nav", { class: "os-help-zij", "aria-label": "Help topics" }, veld, keus.el, lijst, rond);

    /* ---------- het artikel ---------- */
    const terugKnop = h("button", { type: "button", class: "os-icoonknop os-help-terug", "aria-label": "All help topics", title: "All help topics", onclick: () => naarLijst() }, icoon("back"));
    const titel = h("h2", { tabindex: "-1" });
    const inhoud = h("div", { class: "os-help-inhoud" });
    const detail = h("article", { class: "os-help-artikel", tabindex: "0", "aria-label": "Article" }, h("header", { class: "os-set-kop" }, terugKnop, titel), inhoud);
    const el = h("div", { class: "os-help" }, zij, detail);

    function gevonden() {
        const woorden = veld.value.toLowerCase().split(/\s+/).filter(Boolean);
        const mijn = rollen();
        return ARTIKELEN.filter((a) => (filter === "alles" || !a.voor || a.voor.some((x) => mijn.has(x))) && woorden.every((w) => tekstVan(a).includes(w)));
    }
    function tekenLijst() {
        const had = lijst.contains(document.activeElement) && document.activeElement.dataset.artikel;
        const alle = gevonden();
        const groep = (kop, rij) => rij.length > 0 && h("section", {}, h("h3", { text: kop }), h("ul", {}, rij.map((a) => h("li", {},
            h("button", { type: "button", "data-artikel": a.id, "aria-current": a.id === huidig && !(smal && stap === "lijst") ? "page" : null, onclick: () => kies(a.id) },
                h("span", { text: a.titel }))))));
        lijst.replaceChildren(...(alle.length ? [groep("Apps", alle.filter((a) => a.app)), groep("Topics", alle.filter((a) => !a.app))].filter(Boolean)
            : [h("p", { class: "os-leeg", text: "No help found. Try another word, or show all articles." })]));
        if (had) lijst.querySelector(`[data-artikel="${had}"]`)?.focus({ preventScroll: true });
    }
    let meldKlok = 0;
    function meld() {
        clearTimeout(meldKlok);
        meldKlok = setTimeout(() => {
            const n = gevonden().length;
            ctx.zeg(n === 1 ? "1 article" : `${n} articles`);
        }, 400);
    }

    function tekenArtikel() {
        const a = artikelMet(huidig);
        titel.textContent = a.titel;
        const zie = (a.zie || []).map(artikelMet).filter(Boolean);
        inhoud.replaceChildren(...[
            ...a.tekst.map((t) => (Array.isArray(t) ? h("ul", {}, t.map((r) => h("li", { text: zin(r) }))) : h("p", { text: zin(t) }))),
            a.app && a.app !== "help" && h("p", {}, h("button", { type: "button", class: "os-knop", onclick: () => ctx.open(a.app) }, icoon("forward"), h("span", { text: `Open ${appNaam(a.app)}` }))),
            zie.length > 0 && h("section", { class: "os-help-zie" }, h("h3", { text: "See also" }),
                h("div", { class: "os-acties" }, zie.map((b) => h("button", { type: "button", class: "os-knop", onclick: () => kies(b.id) }, h("span", { text: b.titel })))))
        ].filter(Boolean));
        detail.scrollTop = 0;
    }

    function weergave() {
        el.dataset.weergave = smal ? "smal" : "breed";
        el.dataset.stap = stap;
        ctx.titel("Help", smal && stap === "lijst" ? "" : artikelMet(huidig).titel);
    }
    function kies(id, focus = true) {
        huidig = id;
        stap = "artikel";
        tekenArtikel();
        weergave();
        tekenLijst();
        if (focus && smal) titel.focus({ preventScroll: true });
    }
    function naarLijst() {
        stap = "lijst";
        weergave();
        tekenLijst();
        (lijst.querySelector(`[data-artikel="${huidig}"]`) || veld).focus({ preventScroll: true });
    }

    veld.addEventListener("input", () => { tekenLijst(); meld(); });
    lijst.addEventListener("keydown", (e) => {
        const knoppen = [...lijst.querySelectorAll("button")];
        const i = knoppen.indexOf(document.activeElement);
        const naar = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: knoppen.length - 1 }[e.key];
        if (i < 0 || naar === undefined) return;
        e.preventDefault();
        knoppen[(naar + knoppen.length) % knoppen.length].focus();
    });
    el.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && smal && stap === "artikel") {
            e.preventDefault();
            e.stopPropagation();
            naarLijst();
        }
    });

    function vraag(v) {
        if (v && v.artikel && artikelMet(v.artikel)) kies(v.artikel, false);
    }

    const meter = new ResizeObserver(() => {
        if (!el.clientWidth) return;
        const nu = ctx.schil() === "pocket" || el.clientWidth < SMAL;
        if (nu === smal) return;
        smal = nu;
        weergave();
        tekenLijst();
    });
    meter.observe(el);

    tekenArtikel();
    weergave();
    tekenLijst();
    vraag(ctx.vraag);
    haalOrg().then((o) => {
        if (weg) return;
        org = o;
        tekenLijst();
    });

    return {
        el,
        vraag,
        terug() {
            if (!(smal && stap === "artikel")) return false;
            naarLijst();
            return true;
        },
        focus: () => (smal && stap === "artikel" ? titel : veld).focus({ preventScroll: true }),
        stop() {
            weg = true;
            clearTimeout(meldKlok);
            meter.disconnect();
        }
    };
}
