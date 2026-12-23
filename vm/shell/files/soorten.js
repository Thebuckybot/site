/** Wat een bestand is, en in welke volgorde en met welk filter Files het toont. Zonder scherm, dus los te testen: vm/tests/files_sim.mjs. */
import { zelfdeDag } from "../status.js";

const SOORTEN = new Map(Object.entries({ txt: "Text", md: "Markdown", log: "Log", json: "JSON", csv: "CSV", py: "Script", js: "Script", link: "Shortcut" }));
const BEELD = { Folder: "folder", Shortcut: "forward", Script: "buckycode" };

export const soort = (k) => (k.type === "dir" ? "Folder" : (k.name.includes(".") && SOORTEN.get(k.name.split(".").pop().toLowerCase())) || "File");
export const beeld = (k) => BEELD[soort(k)] || "file";

/** Wanneer hier voor het laatst iets veranderde. Een map wordt bij elk bezoek opnieuw gemaakt, dus daar telt het nieuwste wat erin zit. */
export function gewijzigd(knoop) {
    const binnen = knoop.type === "dir" ? Object.values(knoop.children).map(gewijzigd) : [];
    return binnen.length ? Math.max(...binnen) : knoop.modifiedAt;
}

/* ---------- weergave en volgorde. De eerste is de standaard; dezelfde waarden staan in het register met instellingen (backend). ---------- */
export const VORMEN = [["details", "Details", "details"], ["list", "List", "list"], ["tiles", "Tiles", "apps"]];
export const KOLOMMEN = [["name", "Name"], ["modified", "Modified"], ["type", "Type"], ["size", "Size"]];
const AZ = [["asc", "A to Z"], ["desc", "Z to A"]];
/** Per kolom de twee richtingen, met voorop wat je verwacht als je hem kiest. */
export const RICHTING = {
    name: AZ,
    modified: [["desc", "Newest first"], ["asc", "Oldest first"]],
    type: AZ,
    size: [["desc", "Largest first"], ["asc", "Smallest first"]]
};
export const VOLGORDES = KOLOMMEN.flatMap(([op]) => RICHTING[op].map(([richting]) => `${op}-${richting}`));

/** Kies een kolom: een andere begint bij zijn gewone richting, dezelfde nog eens draait om. */
export function volgende(volgorde, op) {
    const [was, richting] = volgorde.split("-");
    return `${op}-${was === op ? (richting === "asc" ? "desc" : "asc") : RICHTING[op][0][0]}`;
}

/** Zoals een mens telt: file2 komt voor file10, en hoofdletters maken niet uit. */
const taal = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const opNaam = (a, b) => taal.compare(a.name, b.name) || (a.name < b.name ? -1 : 1);

/** Mappen staan altijd vooraan, en wat gelijk is staat op naam. */
export function ordenen(lijst, volgorde) {
    const [op, richting] = volgorde.split("-");
    const keer = richting === "desc" ? -1 : 1;
    const waarde = { modified: (k) => gewijzigd(k.node), type: soort, size: (k) => k.node.size || 0 }[op];
    const bij = new Map(lijst.map((k) => [k, waarde ? waarde(k) : 0]));
    const vergelijk = (a, b) => (op === "name" ? opNaam(a, b) : op === "type" ? taal.compare(bij.get(a), bij.get(b)) : bij.get(a) - bij.get(b));
    return [...lijst].sort((a, b) => (b.type === "dir") - (a.type === "dir") || keer * vergelijk(a, b) || opNaam(a, b));
}

/* ---------- filteren ---------- */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const FILTERS = [["all", "All types"], ["folder", "Folders"], ["text", "Text files"], ["script", "Scripts"], ["today", "Modified today"], ["week", "Last 7 days"]];

export function past(k, filter, nu = Date.now()) {
    const wat = soort(k);
    if (filter === "folder") return wat === "Folder";
    if (filter === "script") return wat === "Script";
    if (filter === "text") return !BEELD[wat];
    if (filter === "today") return zelfdeDag(gewijzigd(k.node), nu);
    return filter !== "week" || nu - gewijzigd(k.node) < WEEK_MS;
}
