/**
 * Browser: BuckyNet, het netwerk van bucky://-adressen, met tabbladen, geschiedenis, bladwijzers en een adresbalk die ook zoekt.
 *
 * De pagina's zelf komen ongewijzigd uit vm/apps/browser (buckynet.js, router.js, bookmarks.js en sites/). Ze geven HTML-tekst, en
 * die gaat altijd langs brug.js. Een pagina met eigen bediening (filters, zoeken, de code-opgave) meldt zich in
 * `window.__buckyInpage` en tekent alleen zijn eigen stuk.
 *
 * Een pagina staat er meteen; er is geen nagespeelde laadtijd. Komt er later iets van de server, dan roept de pagina
 * `bucky:hydrated` en tekent de Browser hem opnieuw, met behoud van waar je was: scroll, focus, en wat je in een veld typte.
 */
import { bookmarkStore } from "../../apps/browser/bookmarks.js";
import { getBuckyNet } from "../../apps/browser/buckynet.js";
import { buildSearchUrl, parseInput, parseUrl, pathSegments } from "../../apps/browser/router.js";
import { uitHtml } from "../brug.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { volgAdressen } from "../leesbaar.js";

const HUIS = "bucky://search";
const MAX_GESCHIEDENIS = 50;
const MAX_RECENT = 8;
/** Vier antwoorden vlak na elkaar zijn een keer opnieuw tekenen. */
const HERTEKEN_MS = 30;
const VELDEN = "input, textarea";

const naarAdres = (tekst) => {
    const p = parseInput(tekst);
    const adres = p.kind === "url" ? p.url : p.query ? buildSearchUrl(p.query) : HUIS;
    return adres === "bucky://" ? HUIS : adres;
};

export function maak(ctx) {
    const recent = [];
    const tabs = [];
    let actief = null;
    let nr = 0;
    /** De tekst van de pagina zoals hij nu staat: komt er hetzelfde uit, dan blijft de pagina met rust. */
    let staat = "";

    /* ---------- vaste delen ---------- */
    const icoonknop = (naam, ic, doe) => h("button", { type: "button", class: "os-icoonknop", "aria-label": naam, title: naam, onclick: doe }, icoon(ic));
    const strook = h("ul", { class: "os-net-tabs", "aria-label": "Tabs" });
    const bTerug = icoonknop("Back", "back", () => stap(-1));
    const bVerder = icoonknop("Forward", "forward", () => stap(1));
    const bHerlaad = icoonknop("Reload", "reload", () => toon(true));
    const balk = h("input", { type: "text", "aria-label": "Address or search", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "go", inputmode: "url" });
    const adresbalk = h("form", { class: "os-net-adres", onsubmit: (e) => { e.preventDefault(); ga(naarAdres(balk.value)); naarPagina(); } }, icoon("search"), balk);
    const bSter = h("button", { type: "button", class: "os-icoonknop", onclick: ster });
    const bLijst = h("button", { type: "button", class: "os-icoonknop", "aria-label": "Bookmarks", title: "Bookmarks", "aria-expanded": "false", onclick: () => (blad.hidden ? openBlad() : sluitBlad(true)) }, icoon("list"));
    const blad = h("section", { class: "os-net-blad", "aria-label": "Bookmarks", hidden: true });
    const vlak = h("div", { class: "os-net-vlak", tabindex: "0", role: "region" });
    const el = h("div", { class: "os-net" },
        h("div", { class: "os-net-nav" }, bTerug, bVerder, bHerlaad), adresbalk,
        h("div", { class: "os-net-meer" }, bSter, bLijst, icoonknop("New tab", "plus", () => nieuw(HUIS))), blad, strook, vlak);
    balk.addEventListener("focus", () => balk.select());
    /** Het toetsenbord naar de pagina, zonder kader: dat kader is er voor wie er zelf met Tab komt. */
    const naarPagina = () => {
        vlak.classList.add("is-stil");
        vlak.focus({ preventScroll: true });
    };
    vlak.addEventListener("blur", () => vlak.classList.remove("is-stil"));

    /* ---------- een adres opzoeken ---------- */
    const melding = (kop, code, regel, adres) => ({ titel: kop, html: null, el: h("div", { class: "os-midden" }, h("p", { class: "os-merkje", text: code }), h("h2", { text: kop }), h("p", { text: regel }), h("p", {}, h("code", { text: adres })),
        h("button", { type: "button", class: "os-knop", text: "Return to PulseSearch", onclick: () => ga(HUIS) })) });

    function pagina(adres) {
        const { base, query } = parseUrl(adres);
        const net = getBuckyNet();
        const plek = net.resolve(base);
        if (!plek) return melding("Node not found on the Grid", "404", "BuckyNet has no page at this address.", adres);
        try {
            const uit = plek.render({ url: adres, base, query, segments: pathSegments(adres), registry: net, recent, runtime: null });
            return typeof uit === "string" ? { titel: plek.title || base, html: uit } : { titel: (uit && uit.title) || plek.title || base, html: (uit && uit.html) || "" };
        } catch (e) {
            console.error(`BuckyNet page ${base}`, e);
            return melding("This page broke while loading", "Error", "The rest of BuckyNet still works. Reload to try it again.", adres);
        }
    }

    /* ---------- tekenen ---------- */
    const adresNu = (tab = actief) => tab.paden[tab.i];

    /** `opnieuw`: dezelfde pagina nog eens, dus blijf waar je was. */
    function toon(opnieuw) {
        const tab = actief;
        const p = pagina(adresNu());
        tab.titel = p.titel;
        if (!opnieuw || p.html === null || p.html !== staat) {
            const was = opnieuw && onthoud();
            vlak.replaceChildren(p.html === null ? p.el : uitHtml(p.html));
            if (was) zetTerug(was);
            else vlak.scrollTop = 0;
        }
        staat = p.html;
        vlak.setAttribute("aria-label", p.titel);
        tekenBalk();
    }

    /** Waar iemand gebleven was. Velden en knoppen worden teruggevonden op soort en naam, en bij gelijke namen op volgorde. */
    const merk = (k) => [k.localName, k.type, k.name, k.getAttribute("aria-label"), k.getAttribute("placeholder"), ...[...k.attributes].filter((a) => a.name.startsWith("data-")).map((a) => a.name + a.value)].join("|");
    function vind(soort, m, i) {
        return [...vlak.querySelectorAll(soort)].filter((k) => merk(k) === m)[i];
    }
    const plekVan = (k, soort) => ({ soort, m: merk(k), i: [...vlak.querySelectorAll(soort)].filter((x) => merk(x) === merk(k)).indexOf(k) });
    function onthoud() {
        const nu = document.activeElement;
        const soort = nu && nu.matches(VELDEN) ? VELDEN : "button, a, summary, [tabindex]";
        return {
            schuif: vlak.scrollTop,
            velden: [...vlak.querySelectorAll(VELDEN)].map((k) => ({ ...plekVan(k, VELDEN), waarde: k.value })),
            focus: vlak !== nu && vlak.contains(nu) ? { ...plekVan(nu, soort), van: nu.selectionStart, tot: nu.selectionEnd } : null
        };
    }
    function zetTerug(was) {
        for (const v of was.velden) {
            const k = vind(VELDEN, v.m, v.i);
            if (k && k.value !== v.waarde) k.value = v.waarde;
        }
        vlak.scrollTop = was.schuif;
        if (!was.focus) return;
        const k = vind(was.focus.soort, was.focus.m, was.focus.i) || vlak;
        k.focus({ preventScroll: true });
        if (k.matches(VELDEN) && was.focus.van != null) k.setSelectionRange(was.focus.van, was.focus.tot);
    }

    function tekenBalk() {
        const adres = adresNu();
        const had = strook.contains(document.activeElement);
        strook.replaceChildren(...tabs.map((t) => h("li", { class: t === actief ? "is-voor" : null },
            h("button", { type: "button", class: "os-net-tab", "aria-current": t === actief ? "true" : null, title: t.titel, text: t.titel, onclick: () => kies(t) }),
            icoonknop(`Close ${t.titel}`, "close", () => sluitTab(t)))));
        if (had) strook.querySelector("[aria-current]").focus({ preventScroll: true });
        // Een tabblad heeft geen strook nodig: die komt erbij zodra je er een tweede opent.
        strook.classList.toggle("is-een", tabs.length === 1);
        strook.querySelector("[aria-current]").scrollIntoView({ block: "nearest", inline: "nearest" });
        if (document.activeElement !== balk) balk.value = adres;
        bTerug.disabled = actief.i === 0;
        bVerder.disabled = actief.i >= actief.paden.length - 1;
        const heeft = bookmarkStore.has(adres);
        bSter.setAttribute("aria-label", heeft ? "Remove bookmark" : "Bookmark this page");
        bSter.title = heeft ? "Remove bookmark" : "Bookmark this page";
        bSter.classList.toggle("is-aan", heeft);
        bSter.replaceChildren(icoon(heeft ? "starvol" : "star"));
        ctx.titel(actief.titel, "");
        if (!blad.hidden) tekenBlad();
    }

    /* ---------- bewegen ---------- */
    function ga(adres) {
        const tab = actief;
        tab.paden = [...tab.paden.slice(0, tab.i + 1), adres].slice(-MAX_GESCHIEDENIS);
        tab.i = tab.paden.length - 1;
        land();
    }
    function stap(n) {
        if (!actief.paden[actief.i + n]) return;
        actief.i += n;
        land();
        // De knop kan net uitgezet zijn, en een uitgezette knop houdt de focus niet.
        if (document.activeElement === document.body) naarPagina();
    }
    function land() {
        const adres = adresNu();
        const { base, query } = parseUrl(adres);
        const term = base === HUIS && String(query.q || "").trim();
        if (term) {
            const al = recent.findIndex((t) => t.toLowerCase() === term.toLowerCase());
            if (al >= 0) recent.splice(al, 1);
            recent.unshift(term);
            recent.length = Math.min(recent.length, MAX_RECENT);
        }
        sluitBlad();
        toon();
        balk.value = adres;
    }

    /* ---------- tabbladen ---------- */
    function nieuw(adres) {
        actief = { id: nr += 1, paden: [adres], i: 0, titel: "" };
        tabs.push(actief);
        land();
        if (ctx.schil() === "pocket") naarPagina();
        else balk.focus({ preventScroll: true });
    }
    function kies(tab) {
        if (tab === actief) return;
        actief = tab;
        land();
    }
    /** Het laatste tabblad dicht is het venster dicht. */
    function sluitTab(tab) {
        if (tabs.length === 1) return ctx.sluit();
        const i = tabs.indexOf(tab);
        tabs.splice(i, 1);
        if (tab === actief) {
            actief = tabs[Math.min(i, tabs.length - 1)];
            land();
        } else tekenBalk();
        return tabs.length > 1 ? strook.querySelector("[aria-current]").focus({ preventScroll: true }) : naarPagina();
    }

    /* ---------- bladwijzers: voor elk venster dezelfde, zolang dit tabblad open is ---------- */
    function ster() {
        bookmarkStore.toggle(adresNu(), actief.titel);
        tekenBalk();
    }
    function tekenBlad() {
        const alle = bookmarkStore.list();
        blad.replaceChildren(h("h3", { text: "Bookmarks" }), alle.length ? h("ul", {}, alle.map((b) => h("li", {},
            h("button", { type: "button", class: "os-rij", onclick: () => { ga(b.url); naarPagina(); } }, icoon("starvol"), h("span", { class: "os-rij-naam", text: b.title }), h("span", { class: "os-stiltekst", text: b.url })),
            icoonknop(`Remove ${b.title}`, "close", () => {
                bookmarkStore.remove(b.url);
                tekenBalk();
                (blad.querySelector("button") || bLijst).focus({ preventScroll: true });
            })))) : h("p", { class: "os-stiltekst", text: "No bookmarks yet. The star saves the page you are on." }));
    }
    function openBlad() {
        blad.hidden = false;
        bLijst.setAttribute("aria-expanded", "true");
        tekenBlad();
        (blad.querySelector("button") || bLijst).focus({ preventScroll: true });
    }
    function sluitBlad(terug) {
        blad.hidden = true;
        bLijst.setAttribute("aria-expanded", "false");
        if (terug) bLijst.focus({ preventScroll: true });
    }

    /* ---------- wat er op een pagina gebeurt ---------- */
    const bediening = (knoop) => {
        const vak = knoop.closest("[data-inpage]");
        const wie = vak && window.__buckyInpage && window.__buckyInpage[vak.getAttribute("data-inpage")];
        return wie ? { wie, vak } : null;
    };
    // Eerst de eigen bediening van de pagina: een filterknop in een blok dat ook een link is, is een filterknop.
    vlak.addEventListener("click", (e) => {
        const k = e.target.closest("[data-inpage-act]");
        const b = k && k.localName !== "input" && bediening(k);
        if (!b || !b.wie.onAction) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        b.wie.onAction(k.getAttribute("data-inpage-act"), k.getAttribute("data-inpage-val"), b.vak);
    });
    vlak.addEventListener("input", (e) => {
        const b = e.target.matches("[data-inpage-act='search']") && bediening(e.target);
        if (b && b.wie.onSearch) b.wie.onSearch(e.target.value, b.vak);
    });
    vlak.addEventListener("submit", (e) => {
        e.preventDefault();
        const veld = e.target.querySelector("input");
        if (!veld) return;
        ga(naarAdres(veld.value));
        naarPagina();
    });
    volgAdressen(vlak, (adres) => {
        ga(naarAdres(adres));
        naarPagina();
    });

    el.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !blad.hidden) {
            e.stopPropagation();
            sluitBlad(true);
        } else if (e.altKey && !e.ctrlKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            // Zonder dit gaat de echte browser een pagina terug, en dan is de hele VM weg.
            e.preventDefault();
            stap(e.key === "ArrowLeft" ? -1 : 1);
        }
    });
    el.addEventListener("pointerdown", (e) => { if (!blad.hidden && !blad.contains(e.target) && !bLijst.contains(e.target)) sluitBlad(); });

    let klokje = null;
    const binnen = () => {
        klokje ??= setTimeout(() => {
            klokje = null;
            toon(true);
        }, HERTEKEN_MS);
    };
    window.addEventListener("bucky:hydrated", binnen);

    nieuw(naarAdres(ctx.vraag.adres || HUIS));
    return {
        el,
        /** De terugknop van de telefoon: eerst de bladwijzers dicht, dan een pagina terug in dit tabblad. */
        terug() {
            if (!blad.hidden) sluitBlad(true);
            else if (actief.i > 0) stap(-1);
            else return false;
            return true;
        },
        focus: () => balk.focus({ preventScroll: true }),
        stop() {
            clearTimeout(klokje);
            window.removeEventListener("bucky:hydrated", binnen);
        }
    };
}
