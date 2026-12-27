/**
 * Wat Mail met tekst doet: de dag boven een rij, wie een antwoord krijgt, en waar een antwoord of een doorgestuurd bericht mee begint.
 * Zonder scherm, dus los te testen: vm/tests/mail_tekst_sim.mjs.
 */
import { bare, isReserved, parse } from "../../core/mail/mailAddress.js";

/** Wat er in een mail past, net als bij de server (backend/services/mail_service.py). */
export const MAX_TEKST = 100 * 1024;
export const MAX_BIJLAGEN = 10;
export const MAX_BIJLAGEN_BYTES = 128 * 1024;
const MAX_ONDERWERP = 255;
/** Zoveel van een ander bericht gaat er mee. De rest van de ruimte is voor wat je er zelf bij schrijft. */
const MAX_CITAAT = 60 * 1024;
const MAX_DOOR = 90 * 1024;
const DAG = 86400000;

const klok = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dagMaand = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const metJaar = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const maand = new Intl.DateTimeFormat("en-GB", { month: "long" });
const maandJaar = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const heel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const beginDag = (ms) => new Date(ms).setHours(0, 0, 0, 0);
const dagenOud = (ms, nu) => Math.round((beginDag(nu) - beginDag(ms)) / DAG);
const ditJaar = (ms, nu) => new Date(ms).getFullYear() === new Date(nu).getFullYear();

export const voluit = (ms) => heel.format(ms);
export const uur = (ms) => klok.format(ms);
/** Het kopje boven een rij: vandaag, gisteren, en daarvoor de maand. */
export function kopje(ms, nu = Date.now()) {
    const dagen = dagenOud(ms, nu);
    return dagen <= 0 ? "Today" : dagen === 1 ? "Yesterday" : (ditJaar(ms, nu) ? maand : maandJaar).format(ms);
}
/** Wat er in de rij staat. Onder Today en Yesterday is dat de tijd. */
export const kort = (ms, nu = Date.now()) => (dagenOud(ms, nu) <= 1 ? klok : ditJaar(ms, nu) ? dagMaand : metJaar).format(ms);

export const bytes = (tekst) => new TextEncoder().encode(tekst).length;
/** Het begin van een tekst, hoogstens zoveel bytes, zonder een letter doormidden te snijden. */
function begin(tekst, hoogst) {
    const b = new TextEncoder().encode(tekst);
    return b.length <= hoogst ? tekst : `${new TextDecoder().decode(b.slice(0, hoogst)).replace(/\uFFFD$/, "")}\n[The rest did not fit.]`;
}

/** Twee letters voor in het vakje. Een naam als `_.robin___` begint niet met een letter. */
export function initialen(naam) {
    const woorden = String(naam).split("@")[0].match(/[\p{L}\p{N}]+/gu) || ["?"];
    return (woorden.length > 1 ? [...woorden[0]][0] + [...woorden[1]][0] : [...woorden[0]].slice(0, 2).join("")).toUpperCase();
}

/** "Naam <adres>", of alleen het adres als dat de naam al is. */
export const afzender = (m) => (!m.fromDisplay || m.fromDisplay === m.from ? m.from : `${m.fromDisplay} <${m.from}>`);

/** Een speler die zich naar Bucky zelf heeft genoemd. Echte post van Bucky heeft `system`, en dat zegt alleen de server. */
export const lijktOpBucky = (m) => !m.system && /bucky|security|support|system|operator|admin|moderator/i.test(`${m.fromDisplay} ${(parse(m.from) || { local: "" }).local}`);

const gelijk = (a, b) => a.toLowerCase() === b.toLowerCase();
/** Leest er iemand mee op dit adres? Bucky zelf doet dat niet, en een account dat weg is ook niet. */
const leest = (adres) => Boolean(bare(adres)) && !isReserved(adres);

/**
 * Wie een antwoord krijgt. `ik` is je eigen adres. Op iets dat je zelf stuurde antwoord je de mensen die het kregen. `allen` is null als dat niemand
 * extra is. Sta je zelf niet bij To of Cc, dan kreeg je een Bcc: allen antwoorden zou de rest vertellen dat jij meelas. Een rij in de lijst zegt bij
 * ontvangen mail niet wie hem nog meer kreeg; dan telt alleen `een`.
 */
export function antwoordAan({ box, from, system, to: aan = [], cc = [] }, ik) {
    const zonder = (lijst, ...weg) => lijst.filter((a, i) => leest(a) && !weg.some((w) => gelijk(a, w)) && lijst.findIndex((b) => gelijk(a, b)) === i);
    const zelf = box === "sent";
    const een = { to: zelf ? zonder(aan) : system ? [] : zonder([from]), cc: [] };
    // Een mail aan jezelf beantwoord je aan jezelf.
    const to = zelf ? een.to : [...een.to, ...zonder(aan, ik, from)];
    const alle = { to, cc: zonder(cc, ik, ...to) };
    const zichtbaar = zelf || [...aan, ...cc].some((a) => gelijk(a, ik));
    return { een: een.to.length ? een : null, allen: een.to.length && zichtbaar && alle.to.length + alle.cc.length > een.to.length ? alle : null };
}

/** `Re:` of `Fwd:` ervoor, maar niet twee keer. */
function onderwerp(voor, was) {
    const tekst = was.trim() || "(no subject)";
    return [...(tekst.toLowerCase().startsWith(`${voor.toLowerCase()}:`) ? tekst : `${voor}: ${tekst}`)].slice(0, MAX_ONDERWERP).join("");
}

export function antwoord(m, ik, allen) {
    const { een, allen: alle } = antwoordAan(m, ik);
    // Eerst de tekens ervoor en dan pas afsnijden: een tekst van alleen lege regels wordt er drie keer zo lang van.
    const citaat = begin(m.body.trimEnd().split("\n").map((r) => (r.startsWith(">") ? `>${r}` : `> ${r}`)).join("\n"), MAX_CITAAT);
    return { ...(allen ? alle : een), subject: onderwerp("Re", m.subject), body: `\n\nOn ${voluit(m.createdAt)}, ${afzender(m)} wrote:\n${citaat}\n`, replyTo: m.id };
}

/** Wie het als Bcc kreeg gaat er niet in mee: dat weet de volgende lezer dan ook. */
export function doorsturen(m) {
    const kop = [["From", afzender(m)], ["Date", voluit(m.createdAt)], ["Subject", m.subject || "(no subject)"], ["To", m.to.join(", ")], ["Cc", m.cc.join(", ")]].filter(([, w]) => w).map(([naam, w]) => `${naam}: ${w}`).join("\n");
    return { to: [], cc: [], subject: onderwerp("Fwd", m.subject), body: begin(`\n\nForwarded message\n${kop}\n\n${m.body}`, MAX_DOOR) };
}
