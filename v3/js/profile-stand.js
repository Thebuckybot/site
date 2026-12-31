/* profile.html: what the page knows about your cards and what you changed but did not save yet. No DOM and no network here.
   Design: My Profile version 1 (30-12-2026). The bot stays the only writer; a change on this page lives in `wijzig` (card
   looks) or `delen` (profile content and reminders) until Save changes. */

export const ID = /^[a-z0-9_]{3,40}$/;
const SLEUTEL = /^[A-Za-z0-9_.:-]{1,60}$/;
const CONCEPT = "profiel_concept";

/** Per view: which [card, category] can be changed, in the order of the chips. The bank card skin belongs to the card "bank". */
export const WEERGAVEN = {
    profiel: {
        label: "Profile", commando: "+profile",
        cats: [["profiel", "banner"], ["profiel", "avatar"], ["profiel", "titelkader"], ["profiel", "titelachtergrond"],
               ["profiel", "kaartthema"], ["profiel", "rand"], ["profiel", "divider"]],
    },
    saldo: {
        label: "Balance", commando: "+balance",
        cats: [["bank", "bankkaart"], ["saldo", "bankbanner"], ["saldo", "kaartthema"], ["saldo", "rand"], ["saldo", "divider"]],
    },
};
export const KAARTEN = ["profiel", "saldo", "bank"];
export const CAT_NAAM = {
    banner: "Banner", bankbanner: "Banner", divider: "Divider", titelachtergrond: "Title plaque", titelkader: "Frame",
    avatar: "Avatar", kaartthema: "Theme", rand: "Border", bankkaart: "Bank card",
};
export const KAART_NAAM = { profiel: "profile", saldo: "balance", bank: "bank" };
export const BLOK_NAAM = { networth: "Net worth", stack: "Stack", range: "Range record", achievements: "Achievements", counters: "Statistics" };
export const BANK_MODI = [["tekst", "Plain text", "Just the numbers"], ["plaat", "Bank card", "A card with your bank"],
                          ["tegels", "Bank card with tiles", "Card plus shards and net worth"]];
export const HERINNERINGEN = [["vote", "Vote reminder", "When you can vote again"], ["daily", "Daily reminder", "When your daily is ready"],
                              ["work", "Work reminder", "When your next shift is ready"]];
const PROFIEL_DELEN = ["titel", "achievements", "statistieken", "zichtbaar"];
const DELEN = [...PROFIEL_DELEN, "bank_modus", "herinneringen"];
/** Which saved choice decides what a shared part is called in messages. */
export const DEEL_NAAM = {
    titel: "Title", achievements: "Achievements", statistieken: "Statistics", zichtbaar: "What others see",
    bank_modus: "How your bank shows", herinneringen: "Reminders",
};

export const S = {
    staat: null,                 // GET /api/v1/me/kaart
    catalogus: null,             // GET /api/v1/kaart/catalogus
    inst: null,                  // GET /api/v1/me/kaart/instellingen
    weergave: "profiel",
    cat: { profiel: "banner", saldo: "bankkaart" },
    wijzig: { profiel: {}, saldo: {}, bank: {} },
    delen: {},
    paskamer: null,              // {kaart, cat, id}: looking at something that is not yours yet; never saved
    premium: false,
};

const luisteraars = [];
export const opWijziging = (fn) => luisteraars.push(fn);
export const meld = () => { for (const fn of luisteraars) fn(); };

/* ---- the catalogue ---------------------------------------------------------- */
export function alleItems() {
    const lijst = new Map();
    for (const x of (S.catalogus && S.catalogus.items) || []) lijst.set(x.id, x);
    for (const x of (S.staat && S.staat.verborgen_bezit) || []) if (x && ID.test(x.id)) lijst.set(x.id, x);
    return lijst;
}

export function statusVan(id) {
    const s = S.staat && S.staat.items && S.staat.items[id];
    if (s) return s;
    if (((S.staat && S.staat.verborgen_bezit) || []).some((x) => x && x.id === id)) return "owned";
    return id.endsWith("_standaard") ? "free" : null;
}

export const KIESBAAR = ["free", "owned", "claimable"];
export const OP_SLOT = ["for_sale", "locked_level", "locked_tier"];
/** With premium off nothing premium is offered, also not what a tier would unlock. */
const premiumItem = (x, status) => status === "locked_tier" || (status === "for_sale" && (x.prijs || {}).soort === "cipher");

/** The items of one category on one card: {kies: [...], slot: [...]}, the free default first. */
export function itemsVoor(kaart, cat) {
    const kies = [];
    const slot = [];
    for (const x of alleItems().values()) {
        if (x.categorie !== cat || !Array.isArray(x.kaarten) || !x.kaarten.includes(kaart) || !ID.test(x.id)) continue;
        const status = statusVan(x.id);
        if (KIESBAAR.includes(status)) kies.push(x);
        else if (OP_SLOT.includes(status) && (S.premium || !premiumItem(x, status))) slot.push(x);
    }
    const rang = (x) => (x.id === `${cat}_standaard` ? 0 : statusVan(x.id) === "claimable" ? 2 : 1);
    kies.sort((a, b) => rang(a) - rang(b) || String(a.naam).localeCompare(String(b.naam)));
    slot.sort((a, b) => String(a.naam).localeCompare(String(b.naam)));
    return { kies, slot };
}

/** The categories of the view that the catalogue allows. */
export function catsVan(weergave) {
    return WEERGAVEN[weergave].cats.filter(([kaart, cat]) => {
        const toegestaan = S.catalogus && S.catalogus.kaarten && S.catalogus.kaarten[kaart];
        if (Array.isArray(toegestaan)) return toegestaan.includes(cat);
        const { kies, slot } = itemsVoor(kaart, cat);
        return kies.length + slot.length > 0;
    });
}

/* ---- card looks ------------------------------------------------------------- */
const perKaart = (kaart) => (S.staat && S.staat.per_kaart && S.staat.per_kaart[kaart]) || {};
export const getoond = (kaart, cat) => (perKaart(kaart).getoond || {})[cat] || `${cat}_standaard`;
export const opgeslagen = (kaart, cat) => (perKaart(kaart).gekozen || {})[cat] || null;
export const gekozen = (kaart, cat) => S.wijzig[kaart][cat] || getoond(kaart, cat);
/** With the Classic style Discord shows that card as text only. The bank card follows the balance card. */
export const isClassic = (kaart) => Boolean(S.staat && S.staat.classic && S.staat.classic[kaart === "bank" ? "saldo" : kaart] === true);

export function zetKaart(kaart, cat, id) {
    if (!ID.test(id)) return;
    S.paskamer = null;
    if (id === getoond(kaart, cat)) delete S.wijzig[kaart][cat];
    else S.wijzig[kaart][cat] = id;
}

/* ---- profile content and reminders ------------------------------------------ */
const lijst = (x) => (Array.isArray(x) ? [...x] : []);

export function bewaard(deel) {
    const i = S.inst || {};
    if (deel === "titel") return (i.titels && i.titels.gedragen) || "";
    if (deel === "achievements") return lijst(i.achievements && i.achievements.getoond);
    if (deel === "statistieken") return lijst(i.statistieken && i.statistieken.getoond);
    if (deel === "zichtbaar") return lijst(i.blokken).filter((b) => b.zichtbaar).map((b) => b.id);
    if (deel === "bank_modus") return i.bank_modus || (S.staat && S.staat.bank_modus) || "tekst";
    return { ...(i.herinneringen || {}) };
}

export function huidig(deel) {
    if (deel === "herinneringen") return { ...bewaard(deel), ...(S.delen.herinneringen || {}) };
    if (!(deel in S.delen)) return bewaard(deel);
    return Array.isArray(S.delen[deel]) ? [...S.delen[deel]] : S.delen[deel];
}

const gelijk = (deel, a, b) => {
    if (deel === "zichtbaar") return a.length === b.length && a.every((k) => b.includes(k));
    if (Array.isArray(a)) return a.length === b.length && a.every((k, i) => k === b[i]);
    return a === b;
};

export function zetDeel(deel, waarde) {
    S.paskamer = null;
    if (deel === "herinneringen") {
        const oud = bewaard(deel);
        const nieuw = { ...(S.delen.herinneringen || {}), ...waarde };
        for (const k of Object.keys(nieuw)) if (nieuw[k] === oud[k]) delete nieuw[k];
        if (Object.keys(nieuw).length) S.delen.herinneringen = nieuw;
        else delete S.delen.herinneringen;
        return;
    }
    if (gelijk(deel, waarde, bewaard(deel))) delete S.delen[deel];
    else S.delen[deel] = waarde;
}

/** Drop what is no longer a change (after a reload of the state). */
export function opschonen() {
    for (const kaart of KAARTEN) {
        for (const [cat, id] of Object.entries(S.wijzig[kaart])) if (id === getoond(kaart, cat)) delete S.wijzig[kaart][cat];
    }
    for (const deel of Object.keys(S.delen)) zetDeel(deel, S.delen[deel]);
}

/* ---- counting --------------------------------------------------------------- */
export function aantalDeel(deel) {
    if (!(deel in S.delen)) return 0;
    if (deel === "herinneringen") return Object.keys(S.delen[deel]).length;
    if (deel === "zichtbaar") {
        const oud = bewaard(deel);
        const nieuw = S.delen[deel];
        return new Set([...oud.filter((k) => !nieuw.includes(k)), ...nieuw.filter((k) => !oud.includes(k))]).size;
    }
    return 1;
}

export const aantalKaart = () => KAARTEN.reduce((n, k) => n + Object.keys(S.wijzig[k]).length, 0);
export const aantal = () => aantalKaart() + DELEN.reduce((n, d) => n + aantalDeel(d), 0);
export const raaktKaart = () => aantal() - aantalDeel("herinneringen") > 0;

/** Is there an unsaved change that the preview of this view shows? */
export function gewijzigdIn(weergave) {
    if (weergave === "profiel") return Object.keys(S.wijzig.profiel).length > 0 || PROFIEL_DELEN.some((d) => d in S.delen);
    return Object.keys(S.wijzig.saldo).length + Object.keys(S.wijzig.bank).length > 0 || "bank_modus" in S.delen;
}

export function ongedaan() {
    for (const k of KAARTEN) S.wijzig[k] = {};
    S.delen = {};
    S.paskamer = null;
}

/* ---- the preview request ----------------------------------------------------- */
export function voorbeeldVerzoek() {
    const kaart = S.weergave;
    const wijzig = { ...S.wijzig[kaart] };
    if (kaart === "saldo") Object.assign(wijzig, S.wijzig.bank);
    const p = S.paskamer;
    if (p && (p.kaart === kaart || (kaart === "saldo" && p.kaart === "bank"))) wijzig[p.cat] = p.id;
    const instellingen = {};
    for (const deel of kaart === "profiel" ? PROFIEL_DELEN : ["bank_modus"]) {
        if (deel in S.delen) instellingen[deel] = S.delen[deel];
    }
    return { kaart, wijzig, ...(Object.keys(instellingen).length && { instellingen }) };
}

/* ---- keeping your preview over a login ---------------------------------------- */
export function bewaarConcept() {
    try {
        window.sessionStorage.setItem(CONCEPT, JSON.stringify({ weergave: S.weergave, wijzig: S.wijzig, delen: S.delen }));
    } catch (_e) { /* no storage: the page itself still has it */ }
}

const schoneWaarde = (deel, v) => {
    if (deel === "titel") return v === "" || (typeof v === "string" && SLEUTEL.test(v));
    if (deel === "bank_modus") return BANK_MODI.some(([m]) => m === v);
    if (deel === "herinneringen") {
        return v !== null && typeof v === "object" && Object.entries(v).every(([k, a]) => HERINNERINGEN.some(([h]) => h === k) && typeof a === "boolean");
    }
    return Array.isArray(v) && v.length <= 16 && v.every((k) => typeof k === "string" && SLEUTEL.test(k));
};

/** Put a kept preview back (once). True when something was restored. */
export function herstelConcept() {
    let c = null;
    try {
        c = JSON.parse(window.sessionStorage.getItem(CONCEPT) || "null");
        window.sessionStorage.removeItem(CONCEPT);
    } catch (_e) {
        return false;
    }
    if (!c || typeof c !== "object" || !WEERGAVEN[c.weergave]) return false;
    S.weergave = c.weergave;
    for (const kaart of KAARTEN) {
        const bron = (c.wijzig && typeof c.wijzig[kaart] === "object" && c.wijzig[kaart]) || {};
        for (const [cat, id] of Object.entries(bron)) if (cat in CAT_NAAM && typeof id === "string" && ID.test(id)) S.wijzig[kaart][cat] = id;
    }
    for (const deel of DELEN) if (c.delen && deel in c.delen && schoneWaarde(deel, c.delen[deel])) S.delen[deel] = c.delen[deel];
    opschonen();
    return aantal() > 0;
}
