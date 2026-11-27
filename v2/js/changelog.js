/*
 * De openbare changelog (v2/changelog.html): wat er in Bucky veranderde, per release.
 *
 * BRON: alleen vier openbare GET-routes van de API, zonder cookies:
 *   /api/site/changelog          de lijst (?limit, ?kind, ?tag, ?before; `next` bladert door)
 *   /api/site/changelog/tags     de tags met uitleg en aantallen
 *   /api/site/changelog/<slug>   een bericht, met `related`
 *   (/api/site/version staat in de voet: ../../js/platform-version.js)
 * De pagina filtert niets "geheims" weg: wat niet openbaar is, geeft de API niet.
 *
 * TEKST BLIJFT TEKST. Alles uit de API gaat via maak() als tekstknoop de pagina in. In een
 * adres komt alleen een slug die door SLUG is gekomen. Niets van de API wordt bewaard in
 * localStorage of sessionStorage; het geheugen van dit tabblad is genoeg.
 *
 * ADRESSEN: ?kind=fixed&tag=economy is een deelbaar filter, #slug is een bericht. Statische
 * hosting: er zijn geen server-routes.
 *
 * VARIANTEN: dit bestand is de KERN (ophalen, stand, filters, zoeken, adressen, Load more, verwant, Copy link,
 * Previous/Next, staten, focus). Het uiterlijk is een eigen module, gekozen met data-variant op <html>:
 * changelog-var-<naam>.js (de opbouw van de pagina) en css/changelog-<naam>.css.
 * Een variant levert: model ("scherm" | "paneel" | "inline"), titelNiveau, terugTekst, shell(root) en
 * optioneel tag(), buurTekst, na(), plek(), zet(), leegDetail(), toets().
 */
import { API_URL } from "../../js/config.js";

const SOORTEN = { added: "Added", changed: "Changed", fixed: "Fixed", security: "Security" };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAANDEN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
    "November", "December"];
const PER_KEER = 10;            // zoveel berichten komen er per keer bij; ook het aantal releases per verzoek (elke release
                                // telt minstens een bericht, dus een verzoek is altijd genoeg voor de volgende stap)
const TRAAG_MS = 4000;          // daarna zegt de pagina dat het nog laadt
const GEDULD_MS = 12000;        // daarna geeft hij het op en biedt Retry
const MAX_INDEX = 10;           // hoogstens zoveel bladzijden voor Previous/Next release

const $ = (id) => document.getElementById(id);
let V = null;       // de gekozen variant (zie start())

/** Een element. Kinderen die tekst zijn, worden tekstknopen. */
function maak(tag, attrs = {}, ...kinderen) {
    const n = document.createElement(tag);
    for (const [naam, waarde] of Object.entries(attrs)) {
        if (waarde === null || waarde === undefined || waarde === false) continue;
        n.setAttribute(naam, waarde === true ? "" : String(waarde));
    }
    n.append(...kinderen.flat().filter((k) => k !== null && k !== undefined && k !== false));
    return n;
}

function datum(tekst, klasse = null) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tekst || "");
    const maand = m ? MAANDEN[Number(m[2]) - 1] : null;
    return maand ? maak("time", { datetime: tekst, class: klasse }, `${Number(m[3])} ${maand} ${m[1]}`) : null;
}

const slugGeldig = (s) => typeof s === "string" && s.length <= 60 && SLUG.test(s) && s !== "tags";
const tekst = (w) => (typeof w === "string" ? w : "");
const lijst = (w) => (Array.isArray(w) ? w : []);

/* ---- De API ----------------------------------------------------------------- */
class Fout extends Error {
    constructor(status) { super(`HTTP ${status}`); this.status = status; }
}

async function haal(pad) {
    const stop = new AbortController();
    const klok = setTimeout(() => stop.abort(), GEDULD_MS);
    try {
        const res = await fetch(`${API_URL}${pad}`, { credentials: "omit", signal: stop.signal });
        if (!res.ok) throw new Fout(res.status);
        const body = await res.json();
        if (!body || typeof body !== "object") throw new Fout(0);
        return body;
    } catch (e) {
        throw e instanceof Fout ? e : new Fout(0);
    } finally {
        clearTimeout(klok);
    }
}

/** Een bericht uit de lijst, of null als het niet de afgesproken vorm heeft. */
function kort(e) {
    if (!e || !slugGeldig(e.slug) || !tekst(e.title)) return null;
    return { slug: e.slug, title: e.title, summary: tekst(e.summary), kind: tekst(e.kind),
        tags: lijst(e.tags).filter((t) => typeof t === "string"), date: tekst(e.date) };
}

async function haalLijst({ limiet, soort = null, tag = null, voor = null }) {
    const q = new URLSearchParams({ limit: String(limiet) });
    if (soort) q.set("kind", soort);
    if (tag) q.set("tag", tag);
    if (voor) q.set("before", voor);
    const body = await haal(`/api/site/changelog?${q}`);
    if (!Array.isArray(body.versions)) throw new Fout(0);
    const releases = body.versions.map((v) => ({ version: tekst(v && v.version), date: tekst(v && v.date),
        entries: lijst(v && v.entries).map(kort).filter(Boolean) })).filter((v) => v.version && v.entries.length);
    return { releases, next: slugGeldig(body.next) ? body.next : null };
}

/* ---- De stand ---------------------------------------------------------------- */
const stand = {
    soort: null, tag: null, zoek: "",
    releases: [], next: null,     // alles wat geladen is
    aantal: PER_KEER,             // zoveel berichten daarvan staan er (zonder zoekwoord)
    fase: "leeg",            // "leeg" (nog niet gevraagd), "laden", "klaar", "fout"
    meer: "stil",            // "stil", "laden", "fout"
    tags: null,              // null = nog niet binnen
    ronde: 0,                // een oud antwoord na een nieuw filter telt niet
    getoond: undefined,      // de slug die nu open staat; null = de lijst
    laatste: null,           // het laatst geopende bericht (focus bij terugkeren)
    scroll: 0,
};
const berichten = new Map();     // slug -> volledig bericht (alleen in dit tabblad)
const index = { releases: [], next: null, begonnen: false };    // ongefilterd, voor Previous/Next release
let detailRonde = 0;
let huidig = null;      // wat er nu in het bericht-vak staat: {slug, nodes}, zodat het mee kan verhuizen naar een nieuwe rij

/* ---- Zoeken: zonder verzoek, in wat al geladen is ---------------------------- */
const vouw = (s) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Hoogstens `max` letters verschil (invoegen, weglaten, vervangen, twee verwisselen). */
function bijna(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const prijs = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + prijs);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
    }
    return d[a.length][b.length] <= max;
}

/** Elk zoekwoord moet voorkomen: letterlijk, of (vanaf 5 letters) bijna als een woord of woordbegin. */
function past(bericht, vraag) {
    const hooi = vouw(`${bericht.title} ${bericht.summary}`);
    const woorden = hooi.split(/[^\p{L}\p{N}+]+/u).filter(Boolean);
    return vouw(vraag).split(/\s+/).filter(Boolean).every((term) => {
        if (hooi.includes(term)) return true;
        if (term.length < 5) return false;        // bij vier letters is "shop" ook "show"
        const max = term.length >= 8 ? 2 : 1;
        return woorden.some((w) => bijna(term, w, max)
            || (w.length > term.length && bijna(term, w.slice(0, term.length), max)));
    });
}

/* ---- De lijst tekenen -------------------------------------------------------- */
const tagKnop = (t) => {
    const b = maak("button", { type: "button", class: "cl-tag", "data-tag": t }, t);
    b.addEventListener("click", () => kiesTag(t));
    return b;
};

function pillen(e, klik = Boolean(V.tagKlikbaar)) {
    return maak("p", { class: "cl-meta" },
        maak("span", { class: "cl-soort", "data-soort": SOORTEN[e.kind] ? e.kind : null }, SOORTEN[e.kind] || "Update"),
        lijst(e.tags).map((t) => (klik ? tagKnop(t) : maak("span", { class: "cl-tag" }, t))));
}

function bericht_link(e, klasse) {
    return maak("a", { class: klasse, href: `#${e.slug}`, "data-slug": e.slug }, e.title);
}

/** Een bericht als rij. Alle varianten delen deze opbouw; het uiterlijk is aan hun CSS. */
function kaart(e, niveau = "h3") {
    const inline = V.model === "inline" && niveau === "h3";
    const rij = maak("li", { class: "cl-kaart", "data-rij": inline ? e.slug : null },
        datum(e.date, "cl-rij-datum"),
        maak(niveau, { class: "cl-kaart-titel" }, bericht_link(e, "cl-kaart-link")),
        maak("p", { class: "cl-kaart-tekst" }, e.summary),
        e.kind || (e.tags && e.tags.length) ? pillen(e) : null,
        inline ? maak("div", { class: "cl-open", hidden: true }) : null);
    return rij;
}

const wisbaar = () => Boolean(stand.soort || stand.tag || stand.zoek.trim());

function melding(titel, uitleg, knop) {
    return maak("div", { class: "cl-staat" }, maak("h2", {}, titel), uitleg ? maak("p", {}, uitleg) : null, knop);
}

function knop(tekstOp, doe, attrs = {}) {
    const b = maak("button", { type: "button", ...attrs, class: `cl-knop ${attrs.class || ""}`.trim() }, tekstOp);
    b.addEventListener("click", doe);
    return b;
}

/** Tekent de lijst en geeft de variant daarna de kans iets bij te werken (zijbalk, geopend bericht). */
function tekenLijst() {
    tekenLijstBinnen();
    if (V.model === "inline" && stand.fase === "klaar" && stand.getoond) heropen();
    if (V.na) V.na(stand);
}

/** Bij "inline": na elke nieuwe lijst klapt het open bericht weer open in zijn rij (of boven de lijst als de rij er niet is). */
function heropen() {
    const slug = stand.getoond;
    if (V.zet) V.zet(slug, null);
    if (huidig && huidig.slug === slug) plek(slug).replaceChildren(...huidig.nodes);     // dezelfde knopen: niets wordt opnieuw gevraagd
    else if (berichten.has(slug)) toonBericht(slug);
    mik(slug);
}

/** Het kader om de tijdlijn; op een breed scherm schuift het zelf (css/changelog-c.css), anders de pagina. */
const kader = () => $("cl-kader");

/** Moet `slug` nog in beeld gebracht worden (directe link, of een regel die er net bij kwam)? Zodra de lijst en het
 *  bericht er allebei zijn; tot die tijd na elke stap opnieuw. */
function mik(slug) {
    if (stand.scrollNaar !== slug) return;
    const rij = document.querySelector(`[data-rij="${CSS.escape(slug)}"]`);
    if (!rij) return;
    if (rij.querySelector(".cl-bericht, .cl-detail-titel")) stand.scrollNaar = null;
    naarRij(rij);
}

/** Een regel bovenaan in beeld. In een schuivend kader schuift eerst het kader (de regel net onder de bovenste uitloop);
 *  de pagina alleen als de regel dan nog buiten beeld staat. */
function naarRij(rij) {
    const k = kader();
    if (getComputedStyle(k).overflowY !== "auto") { rij.scrollIntoView({ block: "start", behavior: "instant" }); return; }
    k.scrollTop += rij.getBoundingClientRect().top - k.getBoundingClientRect().top - 32;
    const nav = document.querySelector("[data-nav]").offsetHeight;
    const top = rij.getBoundingClientRect().top;
    if (top > window.innerHeight - 160 || top < nav) window.scrollBy({ top: top - nav - 32, behavior: "instant" });
}

const geladen = () => stand.releases.flatMap((r) => r.entries);

/** Is `slug` al geladen maar nog niet in beeld? */
const verstopt = (slug) => !stand.zoek.trim() && geladen().findIndex((e) => e.slug === slug) >= stand.aantal;

function tekenLijstBinnen() {
    const doos = $("cl-releases");
    const status = $("cl-status");
    $("cl-laden").hidden = stand.fase !== "laden";
    $("cl-wis").hidden = !wisbaar();
    tekenMeer();
    doos.setAttribute("aria-busy", String(stand.fase === "laden"));
    if (stand.fase === "laden" || stand.fase === "leeg") {
        doos.replaceChildren();
        status.textContent = "";
        return;
    }
    if (stand.fase === "fout") {
        status.textContent = "";
        doos.replaceChildren(melding("The changelog is not available right now",
            "Nothing is wrong on your side. Please try again in a moment.",
            knop("Retry", () => { laadTags(); laad(); }, { id: "cl-opnieuw" })));
        return;
    }

    const vraag = stand.zoek.trim();
    // Een open bericht blijft in zijn eigen regel: de lijst loopt dan minstens tot daar.
    if (stand.getoond && verstopt(stand.getoond)) {
        stand.aantal = Math.ceil((geladen().findIndex((e) => e.slug === stand.getoond) + 1) / PER_KEER) * PER_KEER;
    }
    // Zoeken gaat door alles wat geladen is; zonder zoekwoord staan de eerste `aantal` berichten er.
    let over = stand.aantal;
    const zichtbaar = stand.releases
        .map((r) => {
            if (vraag) return { ...r, entries: r.entries.filter((e) => past(e, vraag)) };
            const entries = r.entries.slice(0, Math.max(0, over));
            over -= entries.length;
            return { ...r, entries };
        })
        .filter((r) => r.entries.length);
    const aantal = zichtbaar.reduce((n, r) => n + r.entries.length, 0);

    status.classList.toggle("sr-only", !zichtbaar.length);      // de kaart eronder zegt het al: alleen voor een schermlezer
    if (!zichtbaar.length) {
        if (!wisbaar()) {
            doos.replaceChildren(melding("No updates yet", "New releases will show up here."));
        } else {
            doos.replaceChildren(melding("No updates match",
                vraag && stand.next ? "Only the updates loaded so far are searched. Load more to search further back."
                    : "Try a different type, tag or search.",
                knop("Clear filters", wisFilters, { id: "cl-wis-leeg" })));
        }
        status.textContent = "No updates match.";
    } else {
        doos.replaceChildren(...zichtbaar.map((r) => {
            const id = `cl-r-${r.version.replace(/[^0-9a-z]/gi, "-")}`;
            return maak("section", { class: "cl-release", "aria-labelledby": id },
                maak("div", { class: "cl-release-kop" },
                    maak("h2", { id }, `Version ${r.version}`), maak("p", { class: "label" }, datum(r.date))),
                maak("ul", { class: "cl-kaarten" }, r.entries.map((e) => kaart(e))));
        }));
        status.textContent = `${aantal} ${aantal === 1 ? "update" : "updates"} in ${zichtbaar.length} `
            + `${zichtbaar.length === 1 ? "release" : "releases"}${kanMeer() ? ", more available" : ""}.`;
    }
    tekenMeer();
}

/** Is er nog iets te tonen: op de server (`next`), of al geladen maar nog niet in beeld. */
const kanMeer = () => stand.fase === "klaar"
    && Boolean(stand.next || (!stand.zoek.trim() && geladen().length > stand.aantal));

/** Alleen de knop onder de lijst: tijdens het laden en na een fout blijft de lijst zelf staan. */
function tekenMeer() {
    $("cl-meer-vak").hidden = !kanMeer();
    const meer = $("cl-meer");
    meer.disabled = stand.meer === "laden";
    meer.textContent = stand.meer === "laden" ? "Loading…" : stand.meer === "fout" ? "Retry" : "Load more";
    $("cl-meer-fout").hidden = stand.meer !== "fout";
}

async function laad() {
    const ronde = ++stand.ronde;
    Object.assign(stand, { fase: "laden", meer: "stil", releases: [], next: null, aantal: PER_KEER });
    kader().scrollTop = 0;
    $("cl-traag").hidden = true;
    const klok = setTimeout(() => { if (ronde === stand.ronde) $("cl-traag").hidden = false; }, TRAAG_MS);
    tekenLijst();
    try {
        const uit = await haalLijst({ limiet: PER_KEER, soort: stand.soort, tag: stand.tag });
        if (ronde !== stand.ronde) return;
        Object.assign(stand, { releases: uit.releases, next: uit.next, fase: "klaar" });
    } catch {
        if (ronde !== stand.ronde) return;
        stand.fase = "fout";
    } finally {
        clearTimeout(klok);
    }
    tekenLijst();
}

async function laadMeer() {
    if (!kanMeer() || stand.meer === "laden") return;
    const ronde = stand.ronde;
    const links = () => [...document.querySelectorAll("#cl-releases a.cl-kaart-link")];
    const eerder = new Set(links().map((a) => a.dataset.slug));
    const doel = stand.aantal + PER_KEER;
    // Eerst wat al binnen is; de API pas als dat niet genoeg is (bij zoeken staat alles al in beeld: dan altijd).
    if (stand.next && (stand.zoek.trim() || geladen().length < doel)) {
        stand.meer = "laden";
        tekenMeer();
        try {
            const uit = await haalLijst({ limiet: PER_KEER, soort: stand.soort, tag: stand.tag, voor: stand.next });
            if (ronde !== stand.ronde) return;
            const bekend = new Set(geladen().map((e) => e.slug));
            for (const r of uit.releases) {
                const nieuw = r.entries.filter((e) => !bekend.has(e.slug));
                const bestaand = stand.releases.find((x) => x.version === r.version);
                if (bestaand) bestaand.entries.push(...nieuw);
                else if (nieuw.length) stand.releases.push({ ...r, entries: nieuw });
            }
            stand.next = uit.next;
        } catch (e) {
            if (ronde !== stand.ronde) return;
            // Het startpunt bestaat niet meer (het logboek is intussen veranderd): opnieuw beginnen.
            if (e.status === 400) { laad(); return; }
            stand.meer = "fout";
            tekenMeer();
            $("cl-meer").focus();
            return;
        }
    }
    stand.meer = "stil";
    stand.aantal = doel;
    const plekInKader = kader().scrollTop;
    tekenLijst();
    kader().scrollTop = plekInKader;
    // De focus gaat naar het eerste nieuwe bericht; kwam er niets bij (zoeken), dan blijft hij bij de knop.
    const eerste = links().find((a) => !eerder.has(a.dataset.slug));
    if (eerste) {
        eerste.focus();
        // In een schuivend kader niet onder de uitloop (de focus alleen schuift daar niet altijd ver genoeg voor).
        if (getComputedStyle(kader()).overflowY === "auto") eerste.closest(".cl-kaart").scrollIntoView({ block: "nearest", behavior: "instant" });
    } else (kanMeer() ? $("cl-meer") : $("cl-zoek")).focus();
}

/* ---- De filters -------------------------------------------------------------- */
function zetAdres() {
    const q = new URLSearchParams(window.location.search);
    for (const [naam, waarde] of [["kind", stand.soort], ["tag", stand.tag]]) {
        if (waarde) q.set(naam, waarde); else q.delete(naam);
    }
    const s = q.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${s ? `?${s}` : ""}${window.location.hash}`);
}

function leesAdres() {
    const q = new URLSearchParams(window.location.search);
    const soort = (q.get("kind") || "").toLowerCase();
    const tag = (q.get("tag") || "").toLowerCase();
    stand.soort = Object.hasOwn(SOORTEN, soort) ? soort : null;
    stand.tag = tag.length <= 40 && SLUG.test(tag) ? tag : null;
}

function tekenKnoppen() {
    for (const b of document.querySelectorAll("#cl-soorten button")) {
        b.setAttribute("aria-pressed", String((b.dataset.soort || null) === stand.soort));
    }
    const vak = $("cl-tags");
    const metBerichten = lijst(stand.tags).filter((t) => t.count > 0 || t.tag === stand.tag);
    // Een gekozen tag blijft zichtbaar, ook als de tags niet te laden zijn: anders is hij niet uit te zetten.
    if (stand.tag && !metBerichten.some((t) => t.tag === stand.tag)) metBerichten.push({ tag: stand.tag, count: null });
    $("cl-tagveld").hidden = !metBerichten.length;
    const kies = (tag) => () => kiesTag(tag);
    const had = vak.contains(document.activeElement) ? document.activeElement.dataset.tag : null;
    vak.replaceChildren(...[{ tag: null }, ...metBerichten].map((t) => {
        const b = knop(t.tag === null ? "All" : t.tag, kies(t.tag), {
            class: "cl-chip", "data-tag": t.tag || "", "aria-pressed": String(t.tag === stand.tag), title: t.description || null });
        if (Number.isInteger(t.count)) {
            b.append(" ", maak("span", { class: "cl-aantal" }, String(t.count)));
        }
        return b;
    }));
    if (had !== null) {
        const terug = [...vak.children].find((b) => b.dataset.tag === had);
        if (terug) terug.focus();
    }
}

function kiesTag(tag) {
    if (stand.tag !== tag) { stand.tag = tag; filterGewijzigd(); }
}

function filterGewijzigd() {
    zetAdres();
    tekenKnoppen();
    laad();
}

function wisFilters() {
    const anders = Boolean(stand.soort || stand.tag);
    Object.assign(stand, { soort: null, tag: null, zoek: "" });
    $("cl-zoek").value = "";
    if (anders) filterGewijzigd();
    else tekenLijst();
    $("cl-zoek").focus();
}

async function laadTags() {
    if (stand.tags) return;
    try {
        const body = await haal("/api/site/changelog/tags");
        stand.tags = lijst(body.tags).filter((t) => t && typeof t.tag === "string" && Number.isInteger(t.count))
            .map((t) => ({ tag: t.tag, count: t.count, description: tekst(t.description) }));
    } catch {
        stand.tags = null;          // zonder tags werkt de rest; Retry vraagt ze opnieuw
    }
    tekenKnoppen();
}

/* ---- Een bericht -------------------------------------------------------------- */
async function haalBericht(slug) {
    if (berichten.has(slug)) return berichten.get(slug);
    const b = await haal(`/api/site/changelog/${encodeURIComponent(slug)}`);
    if (!tekst(b.title) || !Array.isArray(b.body)) throw new Fout(0);
    const uit = { slug, title: b.title, summary: tekst(b.summary), kind: tekst(b.kind), release: tekst(b.release),
        date: tekst(b.date), tags: lijst(b.tags).filter((t) => typeof t === "string"), body: b.body,
        related: lijst(b.related).filter((r) => r && slugGeldig(r.slug) && r.slug !== slug && tekst(r.title))
            .slice(0, 3).map((r) => ({ slug: r.slug, title: r.title, summary: tekst(r.summary) })) };
    berichten.set(slug, uit);
    return uit;
}

function blokken(body) {
    return body.map((blok) => {
        if (blok && blok.type === "list") return maak("ul", {}, lijst(blok.items).map((i) => maak("li", {}, tekst(i))));
        if (blok && blok.type === "paragraph") return maak("p", {}, tekst(blok.text));
        return null;
    });
}

/** Terug naar de lijst: een stap terug in de geschiedenis als die er is, anders het adres zonder #slug. */
function terugNaarLijst() {
    const diep = (window.history.state && window.history.state.cl) || 0;
    if (diep > 0) { window.history.go(-diep); return; }
    window.history.pushState({ cl: 0 }, "", window.location.pathname + window.location.search);
    route();
}

function terugLink() {
    const a = maak("a", { class: "cl-terug", href: window.location.pathname + window.location.search },
        maak("span", { "aria-hidden": "true", class: "cl-terug-pijl" }, "← "), V.terugTekst || "All updates");
    a.addEventListener("click", (e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        terugNaarLijst();
    });
    return a;
}

/** De vijf keuzes voor de soort (de variant zet ze in #cl-soorten). */
function soortKnoppen() {
    return [["", "All"], ...Object.entries(SOORTEN)].map(([soort, naam]) =>
        maak("button", { type: "button", class: "cl-knop cl-chip", "data-soort": soort, "aria-pressed": soort === "" ? "true" : "false" }, naam));
}

async function kopieer(slug, vak) {
    const adres = `${window.location.origin}${window.location.pathname}#${slug}`;
    try {
        await navigator.clipboard.writeText(adres);
        vak.replaceChildren("Link copied.");
    } catch {
        const veld = maak("input", { type: "text", readonly: true, value: adres, "aria-label": "Link to this update" });
        vak.replaceChildren("Copy this link: ", veld);
        veld.focus();
        veld.select();
    }
}

/** De ongefilterde releases tot en met de buur van `versie`. */
async function buren(versie) {
    for (let i = 0; i < MAX_INDEX; i++) {
        const plek = index.releases.findIndex((r) => r.version === versie);
        const klaar = index.begonnen && !index.next;
        if (plek >= 0 && (plek + 1 < index.releases.length || klaar)) {
            return { ouder: index.releases[plek + 1] || null, nieuwer: index.releases[plek - 1] || null };
        }
        if (klaar) break;
        const uit = await haalLijst({ limiet: 20, voor: index.next });
        index.releases.push(...uit.releases);
        index.next = uit.next;
        index.begonnen = true;
    }
    return null;
}

async function tekenBuren(b, vak, ronde) {
    let uit = null;
    try { uit = await buren(b.release); } catch { return; }       // zonder buren blijft het bericht gewoon leesbaar
    if (ronde !== detailRonde || !uit) return;
    const een = (r, richting, label) => {
        if (!r) return null;
        const e = r.entries[0];
        const naam = `${label} (${r.version})`;
        if (V.buurTekst === "pijl") {
            return maak("a", { class: `cl-buur is-${richting}`, href: `#${e.slug}`, "data-slug": e.slug, "aria-label": naam, title: naam },
                maak("span", { "aria-hidden": "true" }, richting === "ouder" ? "←" : "→"));
        }
        return maak("a", { class: `cl-buur is-${richting}`, href: `#${e.slug}`, "data-slug": e.slug }, naam);
    };
    vak.replaceChildren(...[een(uit.ouder, "ouder", "Previous release"), een(uit.nieuwer, "nieuwer", "Next release")]
        .filter(Boolean));
    vak.hidden = !vak.children.length;
}

function skelet() {
    return maak("div", { class: "cl-skelet cl-detail-skelet", "aria-hidden": "true" },
        maak("span", { class: "is-kort" }), maak("span", { class: "is-kop" }), maak("span"), maak("span"), maak("span", { class: "is-kort" }));
}

/** Waar het bericht komt te staan: bij "inline" in zijn eigen rij (of, zonder rij, boven de lijst), anders in #cl-detail. */
const plek = (slug) => (V.plek ? V.plek(slug) : null) || $("cl-detail");

/** Bij "inline": een gewone tekstlink die het bericht weer dichtklapt. */
function sluitLink() {
    const a = maak("a", { class: "cl-sluit", href: window.location.pathname + window.location.search }, "Close");
    a.addEventListener("click", (e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        terugNaarLijst();
    });
    return a;
}

async function toonBericht(slug) {
    const ronde = ++detailRonde;
    const inline = V.model === "inline";
    // De plek wordt bij elke schrijfbeurt bepaald: bij "inline" kan de rij er pas later zijn (de lijst laadt nog).
    const vak = { setAttribute: (n, w) => plek(slug).setAttribute(n, w),
        replaceChildren: (...n) => { huidig = { slug, nodes: n.filter(Boolean) }; plek(slug).replaceChildren(...n); } };
    const niveau = V.titelNiveau || "h1";
    const kop = (titel) => maak(niveau, { class: "title-l cl-detail-titel", tabindex: "-1" }, titel);
    const staat = (titel, uitleg, extra) => {
        const h = kop(titel);
        vak.replaceChildren(inline ? sluitLink() : terugLink(), h, maak("p", { class: "lead" }, uitleg), extra || "");
        document.title = "Changelog - Bucky";
        if (!inline) h.focus({ preventScroll: true });
    };
    const nietGevonden = () => staat("That update doesn't exist", "The link may be old or mistyped.");
    vak.setAttribute("aria-busy", "false");
    if (!slugGeldig(slug)) { nietGevonden(); return; }

    if (!berichten.has(slug)) {
        vak.setAttribute("aria-busy", "true");
        vak.replaceChildren(inline ? "" : terugLink(), maak("p", { class: "sr-only", role: "status" }, "Loading the update…"), skelet());
    }
    let b;
    try {
        b = await haalBericht(slug);
    } catch (e) {
        if (ronde !== detailRonde) return;
        vak.setAttribute("aria-busy", "false");
        if (e.status === 404) nietGevonden();
        else {
            staat("This update is not available right now", "Please try again in a moment.",
                knop("Retry", () => toonBericht(slug), { id: "cl-bericht-opnieuw" }));
        }
        return;
    }
    if (ronde !== detailRonde) return;
    vak.setAttribute("aria-busy", "false");

    const titel = inline ? null : kop(b.title);
    const gekopieerd = maak("span", { class: "cl-gekopieerd", role: "status" });
    const buurVak = maak("nav", { class: "cl-buren", "aria-label": "Releases", hidden: true });
    vak.replaceChildren(inline ? "" : terugLink(),
        maak("article", { class: "cl-bericht", "aria-label": inline ? b.title : null },
            maak("p", { class: "label cl-bericht-label" }, b.release ? `Version ${b.release} · ` : "", datum(b.date)),
            titel,
            pillen(b, false),
            maak("div", { class: "cl-tekst" }, blokken(b.body)),
            maak("div", { class: "cl-acties" },
                knop("Copy link", () => kopieer(b.slug, gekopieerd), { id: "cl-kopieer" }), gekopieerd,
                inline ? sluitLink() : null),
            buurVak),
        b.related.length ? maak("section", { class: "cl-verwant", "aria-labelledby": "cl-verwant-kop" },
            maak(inline ? "h4" : niveau === "h1" ? "h2" : "h3", { id: "cl-verwant-kop", class: "cl-verwant-kop" }, "More like this"),
            maak("ul", { class: "cl-verwant-lijst" }, b.related.map((r) => maak("li", {},
                maak("a", { href: `#${r.slug}`, "data-slug": r.slug }, r.title),
                V.verwantTekst && r.summary ? maak("span", { class: "cl-verwant-tekst" }, r.summary) : null)))) : "");
    document.title = `${b.title} - Changelog - Bucky`;
    if (titel) titel.focus({ preventScroll: true });
    mik(slug);
    tekenBuren(b, buurVak, ronde);
}

/* ---- Welk scherm ------------------------------------------------------------- */
function hashSlug() {
    const ruw = window.location.hash.slice(1);
    if (!ruw) return null;
    try { return decodeURIComponent(ruw); } catch { return ruw; }
}

const smal = () => window.matchMedia(`(max-width: ${V.stapelTot || 0}px)`).matches;
/** De link van de regel zelf: een releasepijl of "More like this" met dezelfde slug telt niet. */
const rijLink = (slug) => [...document.querySelectorAll("#cl-releases a.cl-kaart-link")].find((a) => a.dataset.slug === slug);

/** Na een link binnen een bericht (pijl, "More like this") of de terugknop daarvandaan: die link verdwijnt. De focus gaat
 *  naar de regel van het nieuwe bericht; staat het niet in de lijst, dan naar het vak erboven waarin het opent. */
function volgNaar(slug) {
    const link = rijLink(slug);
    if (link) { link.focus({ preventScroll: true }); return; }
    const los = $("cl-detail");
    los.setAttribute("tabindex", "-1");
    los.focus({ preventScroll: true });
    naarRij(los);
}

/** `vanBinnen`: de stap komt van een link in een geopend bericht. */
function route(vanBinnen) {
    const slug = hashSlug();
    if (slug === "main") return;                          // de skiplink is geen bericht
    if (slug === stand.getoond) return;
    const eerste = stand.getoond === undefined;
    const vorige = stand.getoond;
    // Voor het dichtklappen gemeten: daarna is de link (en de focus) weg.
    const volg = !eerste && slug !== null
        && (vanBinnen === true || Boolean(document.activeElement && document.activeElement.closest(".cl-open, #cl-detail")));
    stand.getoond = slug;
    $("cl-root").dataset.scherm = slug === null ? "lijst" : "bericht";
    if (V.markeer) V.markeer(slug);

    if (V.model === "inline") {            // de lijst blijft staan; het bericht klapt open in zijn rij
        detailRonde++;
        if (stand.fase === "leeg") laad();
        const erbij = slug !== null && stand.fase === "klaar" && verstopt(slug);
        if (erbij) { tekenLijstBinnen(); if (V.na) V.na(stand); }       // al geladen, nog niet in beeld: de regel komt erbij
        if (V.zet) V.zet(slug, vorige);
        if (slug !== null) {
            stand.laatste = slug;
            toonBericht(slug);
            stand.scrollNaar = eerste || erbij || volg ? slug : null;
            mik(slug);
            if (volg && stand.fase === "klaar") volgNaar(slug);
        } else {
            huidig = null;
            document.title = "Changelog - Bucky";
            const link = rijLink(vorige);
            if (link && !eerste) link.focus({ preventScroll: true });
        }
        return;
    }

    const paneel = V.model === "paneel" && !smal();       // naast elkaar: geen scherm dat wegschuift
    if (!eerste && vorige === null && !paneel) stand.scroll = window.scrollY;
    if (V.model === "scherm") {
        $("cl-lijst").hidden = slug !== null;
        $("cl-detail").hidden = slug === null;
    }
    if (V.model === "paneel" && stand.fase === "leeg") laad();
    if (slug !== null) {
        stand.laatste = slug;
        if (!paneel) window.scrollTo({ top: 0, behavior: "instant" });
        toonBericht(slug);
        return;
    }
    detailRonde++;
    const leeg = V.leegDetail ? V.leegDetail() : null;
    $("cl-detail").replaceChildren(...(leeg ? [leeg] : []));
    document.title = "Changelog - Bucky";
    if (stand.fase === "leeg") laad();
    if (eerste) return;
    if (!paneel) window.scrollTo({ top: stand.scroll, behavior: "instant" });
    (rijLink(stand.laatste) || $("cl-titel")).focus({ preventScroll: true });
}

/** Gedeelde stukken van de opbouw: elke variant zet ze op haar eigen plek. */
const laadBlok = () => maak("div", { id: "cl-laden", hidden: true },
    maak("p", { class: "sr-only", role: "status" }, "Loading updates…"),
    [1, 2, 3].map(() => maak("div", { class: "cl-skelet", "aria-hidden": "true" },
        maak("span", { class: "is-kop" }), maak("span"), maak("span", { class: "is-kort" }))),
    maak("p", { class: "cl-traag", id: "cl-traag", hidden: true }, "Still loading…"));
const meerVak = () => maak("div", { class: "cl-meer-vak", id: "cl-meer-vak", hidden: true },
    maak("p", { id: "cl-meer-fout", role: "alert", hidden: true }, "Couldn't load more."),
    knop("Load more", () => {}, { id: "cl-meer" }));
const statusRegel = () => maak("p", { class: "cl-status", id: "cl-status", role: "status" });

async function start() {
    const root = $("cl-root");
    if (!root) return;
    const naam = document.documentElement.dataset.variant || "";
    try {
        if (!/^[a-z]$/.test(naam)) throw new Error("variant");
        V = (await import(`./changelog-var-${naam}.js`)).default({ maak, knop, datum, SOORTEN, soortKnoppen, terugNaarLijst, laadBlok, meerVak, statusRegel });
    } catch {
        root.append(maak("p", { class: "lead" }, "The changelog could not be loaded. Please reload the page."));
        return;
    }
    V.shell(root);
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    leesAdres();
    tekenKnoppen();
    laadTags();

    for (const b of document.querySelectorAll("#cl-soorten button")) {
        b.addEventListener("click", () => {
            const soort = b.dataset.soort || null;
            if (stand.soort !== soort) { stand.soort = soort; filterGewijzigd(); }
        });
    }
    $("cl-zoek").addEventListener("input", (e) => {
        stand.zoek = e.target.value;
        kader().scrollTop = 0;
        if (stand.fase === "klaar") tekenLijst();
        else $("cl-wis").hidden = !wisbaar();
    });
    $("cl-filters").addEventListener("submit", (e) => e.preventDefault());
    $("cl-wis").addEventListener("click", wisFilters);
    $("cl-meer").addEventListener("click", laadMeer);

    // Een bericht openen is een stap in de geschiedenis: de terugknop gaat terug.
    $("main").addEventListener("click", (e) => {
        const a = e.target.closest("a[data-slug]");
        if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (V.model === "inline" && a.dataset.slug === stand.getoond && a.classList.contains("cl-kaart-link")) { terugNaarLijst(); return; }
        const diep = (window.history.state && window.history.state.cl) || 0;
        window.history.pushState({ cl: diep + 1 }, "", `#${a.dataset.slug}`);
        route(Boolean(a.closest(".cl-open, #cl-detail")));
    });
    document.querySelector(".skip").addEventListener("click", (e) => {
        e.preventDefault();
        $("main").focus();
    });
    window.addEventListener("popstate", () => {
        const voor = `${stand.soort}|${stand.tag}`;
        leesAdres();
        if (`${stand.soort}|${stand.tag}` !== voor) {
            tekenKnoppen();
            stand.fase = "leeg";
            stand.ronde++;
            if (V.model !== "scherm" || (stand.getoond === null && hashSlug() === null)) laad();
        }
        route();
    });
    window.addEventListener("hashchange", route);
    if (V.toets) document.addEventListener("keydown", (e) => V.toets(e, { stand, terugNaarLijst, rijLink }));
    route();
}

start();
