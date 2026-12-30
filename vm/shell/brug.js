/**
 * De brug naar de oudere modules (stap 1a2).
 *
 * De pagina's in de Browser (vm/apps/browser/sites) en de Organization-app maken hun scherm als HTML-tekst, en de markdown- en
 * kleurmodules ook. Op vm.html gaat zo'n tekst nooit rechtstreeks de pagina in. Hij wordt een keer gelezen in een los document,
 * waar niets draait en niets laadt, en daarna opnieuw opgebouwd uit de lijsten hieronder. Wat er niet op staat, valt weg:
 * scripts, `on...`, stijlattributen, links naar elders dan https, en plaatjes van een andere plek dan de site of Discord.
 *
 * Dit is de enige plek in vm/shell waar HTML-tekst wordt gelezen; tests/test_vm_pagina.py bewaakt dat.
 */
import { nieuwId } from "./dom.js";

const TAGS = new Set(("a article aside b blockquote br button code dd del details div dl dt em footer form h1 h2 h3 h4 h5 h6 header hr i "
    + "img input label li main mark nav ol p pre s section small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul").split(" "));

/** Op elk element toegestaan, naast `aria-...` en `data-...`. */
const OVERAL = new Set(["class", "title", "role", "hidden", "tabindex", "lang", "dir"]);
const PER_TAG = {
    button: ["type", "disabled", "name", "value"],
    details: ["open"],
    form: ["autocomplete", "novalidate"],
    img: ["alt", "width", "height", "loading"],
    input: ["autocapitalize", "autocomplete", "checked", "disabled", "inputmode", "max", "maxlength", "min", "minlength", "name", "pattern",
        "placeholder", "readonly", "required", "spellcheck", "step", "value"],
    li: ["value"],
    ol: ["start"],
    td: ["colspan", "rowspan"],
    textarea: ["autocapitalize", "autocomplete", "disabled", "maxlength", "name", "placeholder", "readonly", "required", "rows", "spellcheck"],
    th: ["colspan", "rowspan", "scope"],
    time: ["datetime"]
};
/** Verwijzingen naar een id: elke keer dat iets wordt getekend krijgt een id een nieuw nummer, dus twee vensters botsen niet. */
const VERWIJST = new Set(["for", "aria-labelledby", "aria-describedby", "aria-controls", "aria-owns"]);
const INVOER = new Set(["text", "search", "number", "checkbox", "radio", "range"]);

/** Stijl gaat via CSSOM, en alleen deze eigenschappen met deze waarden. */
const MAAT = /^-?\d+(\.\d+)?(%|px|em|rem|ch)?$/;
const KLEUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|hsla?\([\d\s.,%/deg]+\))$/i;
const STIJL = {
    width: MAAT,
    margin: MAAT,
    "text-align": /^(left|right|center)$/,
    "--fill": MAAT,
    "--row": KLEUR,
    "--vm-org-accent": KLEUR,
    "--shot": "beeld"
};

/** Wat er is weggevallen, voor de test die alle pagina's langsloopt: daar moet dit leeg blijven. */
export const geweigerd = [];
function weiger(wat) {
    if (geweigerd.length < 100) geweigerd.push(wat);
}

/** Het adres van een plaatje: van de site zelf of van Discord. Alles anders geeft null. */
export function beeldAdres(ruw) {
    let url;
    try {
        url = new URL(String(ruw), location.href);
    } catch (_e) {
        return null;
    }
    // De orgs bewaren hun banner als https://buckybot.app/assets/...: dat is deze site, ook als hij lokaal draait.
    if (url.protocol === "https:" && url.host === "buckybot.app") return location.origin + url.pathname + url.search;
    if (url.origin === location.origin) return url.href;
    return url.protocol === "https:" && url.host === "cdn.discordapp.com" ? url.href : null;
}

/** Een link naar buiten: https, of een eigen .html-pagina van de site. */
function linkAdres(ruw) {
    const tekst = String(ruw).trim();
    if (/^[\w./-]+\.html([?#][\w=&%.-]*)?$/.test(tekst) && !tekst.startsWith("//")) return new URL(tekst, location.href).href;
    try {
        const url = new URL(tekst);
        return url.protocol === "https:" ? url.href : null;
    } catch (_e) {
        return null;
    }
}

function zetStijl(el, tekst) {
    // Een adres kan een puntkomma bevatten, dus die binnen url('...') telt niet als scheiding.
    for (const deel of tekst.match(/(?:url\((?:'[^']*'|"[^"]*"|[^)]*)\)|[^;])+/g) || []) {
        const i = deel.indexOf(":");
        const naam = deel.slice(0, i).trim().toLowerCase();
        const waarde = deel.slice(i + 1).trim();
        if (i < 1 || !waarde) continue;
        const regel = Object.hasOwn(STIJL, naam) && STIJL[naam];
        if (regel === "beeld") {
            const m = /^url\((['"]?)(.*)\1\)$/.exec(waarde);
            const adres = m && beeldAdres(m[2]);
            if (adres) el.style.setProperty(naam, `url("${adres.replace(/["\\\n]/g, encodeURIComponent)}")`);
            else weiger(`stijl ${naam}: ${waarde}`);
        } else if (regel && regel.test(waarde)) el.style.setProperty(naam, waarde);
        else weiger(`stijl ${naam}: ${waarde}`);
    }
}

function zetEigenschappen(bron, el, tag, ids) {
    const eigen = PER_TAG[tag] || [];
    for (const { name: naam, value: waarde } of bron.attributes) {
        if (naam === "data-stijl") zetStijl(el, waarde);
        else if (naam === "id") el.id = ids(waarde);
        else if (VERWIJST.has(naam)) el.setAttribute(naam, waarde.split(/\s+/).filter(Boolean).map(ids).join(" "));
        else if (naam === "src" && tag === "img") {
            const adres = beeldAdres(waarde);
            if (adres) el.src = adres;
            else weiger(`beeld ${waarde}`);
        } else if (naam === "href" && tag === "a") {
            const adres = linkAdres(waarde);
            if (adres) {
                el.href = adres;
                el.target = "_blank";
                el.rel = "noopener noreferrer";
            } else if (waarde !== "#") weiger(`link ${waarde}`);
        } else if (naam === "type" && tag === "input") el.type = INVOER.has(waarde) ? waarde : "text";
        else if (OVERAL.has(naam) || eigen.includes(naam) || naam.startsWith("aria-") || naam.startsWith("data-")) el.setAttribute(naam, waarde);
        else if (!(tag === "a" && (naam === "target" || naam === "rel"))) weiger(`${tag} ${naam}`);
    }
    // Een adres binnen Bucky heeft geen href. Zonder deze twee regels kan een toetsenbord er niet bij.
    if (tag === "a" && el.hasAttribute("data-bucky-link")) {
        el.setAttribute("role", "link");
        el.tabIndex = 0;
    }
}

function kopie(bron, naar, ids) {
    for (const knoop of bron.childNodes) {
        if (knoop.nodeType === Node.TEXT_NODE) naar.append(document.createTextNode(knoop.data));
        if (knoop.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = knoop.localName;
        if (knoop.namespaceURI !== "http://www.w3.org/1999/xhtml" || !TAGS.has(tag)) {
            weiger(`<${tag}>`);
            continue;
        }
        const el = document.createElement(tag);
        zetEigenschappen(knoop, el, tag, ids);
        kopie(knoop, el, ids);
        naar.append(el);
    }
}

/** Bouw HTML-tekst van een oudere module opnieuw op. Geeft een DocumentFragment. */
export function uitHtml(html) {
    // Eerst hernoemen, dan pas lezen: een stijlattribuut geeft onder deze CSP al een melding op het moment dat het wordt gelezen.
    // Alleen binnen een tag, zodat een script waarin ` style="` staat gewoon zo op het scherm komt.
    const tekst = String(html).replace(/<[a-z][^>]*>/gi, (tag) => tag.replace(/(\s)style="/gi, '$1data-stijl="'));
    const doc = new DOMParser().parseFromString(tekst, "text/html");
    const nieuw = new Map();
    const ids = (oud) => {
        if (!nieuw.has(oud)) nieuw.set(oud, nieuwId("os-web"));
        return nieuw.get(oud);
    };
    const uit = document.createDocumentFragment();
    kopie(doc.body, uit, ids);
    return uit;
}

/** Zet die tekst in een element, in plaats van wat er stond. Dit is de schrijver die core/htmlSink.js op vm.html gebruikt. */
export function zetHtml(el, html) {
    el.replaceChildren(uitHtml(html));
}
