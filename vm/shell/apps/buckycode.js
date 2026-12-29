/**
 * BuckyCode: tekst en code bewerken, en een script draaien (stap 1a2; volgt de Text Editor van 1a op).
 *
 * Het tekstvak is de enige bron van wat er staat. De kleuren zitten in een laag erachter met precies dezelfde letters; het tekstvak
 * zelf is dan doorzichtig. Zo blijven cursor, selectie en ongedaan maken van de browser. Er wordt pas iets bewaard met Save,
 * Ctrl+S of Run. Een ander venster, de terminal of een script kan hetzelfde bestand veranderen: zolang je zelf niets getypt hebt
 * loopt het mee, en anders staat er een regel bij.
 */
import { highlight, languageForName } from "../../core/highlight.js";
import { isMarkdownName } from "../../core/markdown.js";
import { basis, dicht, kort as kortPad, mapVan, naamFout, plak } from "../bestanden.js";
import { uitHtml } from "../brug.js";
import { h, nieuwId } from "../dom.js";
import { icoon } from "../icons.js";
import { leesbaar } from "../leesbaar.js";
import { grootte } from "../status.js";

const INSPRING = "  ";
const MAX_TEKST = 200000;
/** Boven deze lengte geen kleuren meer: elke toets kleurt alles opnieuw, en dan loopt typen achter. */
const MAX_KLEUR = 40000;
const TALEN = { python: "Python", json: "JSON", javascript: "JavaScript", markdown: "Markdown", log: "Log", plain: "Text" };

export function maak(ctx) {
    const { fs, bus, diensten, meld, opslag } = ctx;
    let pad = ctx.vraag.pad && fs.get(ctx.vraag.pad) && !fs.isDir(ctx.vraag.pad) ? fs.normalize(ctx.vraag.pad) : null;
    /** Wat er in het bestand staat, of null als er (nog) geen bestand is. */
    let bewaard = pad ? fs.read(pad).content : null;
    /** Wat erin stond toen het wegging. Staat dat hier nog, dan is er niets getypt dat nergens anders staat. */
    let stondEr = null;
    let leest = false;
    let bezig = false;
    let vrij = false;

    const veld = h("textarea", { "aria-label": "Text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", maxlength: String(MAX_TEKST) });
    const kleur = h("pre", { class: "os-code-kleur", "aria-hidden": "true" });
    const vlak = h("div", { class: "os-code-vlak" }, kleur, veld);
    const lees = h("div", { class: "os-code-lees", tabindex: "0", role: "group", "aria-label": "Preview", hidden: true });
    const knop = (naam, ic, doe, titel) => h("button", { type: "button", class: "os-knop", title: titel || naam, onclick: doe }, icoon(ic), h("span", { text: naam }));
    const bSave = knop("Save", "save", bewaar, "Save (Ctrl+S)");
    const bAls = knop("Save as", "fileplus", () => vraagNaam());
    const bRun = knop("Run", "play", draai, "Run (Ctrl+Enter)");
    /** De keuze, of als er niets gekozen is het hele bestand: op het klembord van de VM en naar je computer. */
    const bKopie = knop("Copy", "copy", () => {
        const { value, selectionStart: a, selectionEnd: b } = veld;
        const keuze = !leest && b > a ? value.slice(a, b) : value;
        if (!keuze) return void meld("There is nothing to copy yet.");
        ctx.kopieer(keuze, { gelukt: b > a && !leest ? "Copied the selection." : "Copied the whole file." });
    }, "Copy the selection, or the whole file");
    const bLees = knop("Preview", "preview", () => { leest = !leest; teken(); (leest ? lees : veld).focus({ preventScroll: true }); });
    const stand = h("p", { class: "os-code-stand os-stiltekst" });
    const naamrij = h("form", { class: "os-code-naam", hidden: true, novalidate: true });
    const let_op = h("div", { class: "os-code-let-op", hidden: true, role: "alert" });
    const uitvoer = h("section", { class: "os-code-uit", hidden: true, "aria-label": "Output" });
    const voet = h("p", { class: "os-code-voet" });
    const el = h("div", { class: "os-code" }, h("div", { class: "os-code-balk" }, bRun, bSave, bAls, bLees, bKopie, stand), naamrij, let_op, h("div", { class: "os-code-werk" }, vlak, lees), uitvoer, voet);

    const kort = (p) => kortPad(fs, p);
    const naam = () => (pad ? basis(pad) : "Untitled");
    const vuil = () => veld.value !== (bewaard ?? "") || (bewaard === null && Boolean(pad));
    const slot = () => Boolean(pad) && dicht(fs, pad);
    const isScript = () => Boolean(pad) && /\.py$/i.test(pad);
    const taal = () => (pad ? languageForName(basis(pad)) : "plain");

    /* ---------- tekenen ---------- */
    function schuif() {
        kleur.scrollTop = veld.scrollTop;
        kleur.scrollLeft = veld.scrollLeft;
    }
    function tekenKleur() {
        const t = veld.value;
        const doe = taal() !== "plain" && t.length <= MAX_KLEUR;
        vlak.classList.toggle("is-kleur", doe);
        // De lege regel aan het eind telt in een <pre> anders niet mee in de hoogte.
        if (doe) kleur.replaceChildren(uitHtml(highlight(t, taal())), document.createTextNode("\n"));
        else kleur.replaceChildren();
        schuif();
    }
    function tekenStand() {
        const v = vuil();
        bSave.disabled = slot() || (!v && Boolean(pad));
        stand.textContent = slot() ? "Read only" : bewaard === null && pad ? "This file was deleted. Save puts it back." : v ? "Unsaved changes"
            : !pad ? "Not a file yet" : opslag.reden(pad) ? "Only kept in this tab" : "Saved";
        ctx.titel(naam(), v && !slot() ? "Unsaved" : "");
        voet.textContent = `${pad ? kort(pad) : "Not saved yet"}, ${TALEN[taal()]}, ${grootte(veld.value.length)}. Tab indents; press Esc first to leave the text.`;
    }
    function teken() {
        const md = Boolean(pad) && isMarkdownName(basis(pad));
        leest = leest && md;
        bRun.hidden = !isScript();
        bLees.hidden = !md;
        bLees.querySelector("span").textContent = leest ? "Edit" : "Preview";
        bLees.title = leest ? "Edit" : "Preview";
        vlak.hidden = leest;
        lees.hidden = !leest;
        if (leest) lees.replaceChildren(leesbaar(basis(pad), veld.value, (adres) => ctx.open("browser", { adres })));
        veld.readOnly = slot();
        // Code loopt door op een regel, gewone tekst breekt af op de rand.
        vlak.classList.toggle("is-code", ["python", "json", "javascript", "log"].includes(taal()));
        tekenKleur();
        tekenStand();
    }
    function zet(tekst) {
        veld.value = tekst;
        teken();
    }

    /* ---------- bewaren ---------- */
    function bewaar() {
        if (slot()) return false;
        if (!pad) return vraagNaam();
        if (!vuil()) return true;
        const oud = bewaard;
        bewaard = veld.value;
        const r = fs.write(pad, veld.value, { create: true, owner: fs.username, source: "save" });
        if (!r.ok) {
            bewaard = oud;
            return vraagNaam("The folder is gone. Pick another place.");
        }
        let_op.hidden = true;
        tekenStand();
        return true;
    }
    /** Een plek en een naam voor een nieuw bestand, als een gewoon pad. Bestaat het al, dan gaat het niet door. */
    function vraagNaam(mis = "") {
        const id = nieuwId("os-fout");
        const fout = h("p", { id, class: "os-fout", role: "alert", text: mis });
        const documents = plak(fs.homePath, "Documents");
        const map = pad && !slot() && fs.isDir(mapVan(pad)) ? mapVan(pad) : fs.isDir(documents) ? documents : fs.homePath;
        const invoer = h("input", { type: "text", "aria-label": "Save as", "aria-describedby": id, value: kort(plak(map, pad ? basis(pad) : "untitled.txt")), maxlength: "400", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
        naamrij.replaceChildren(h("span", { "aria-hidden": "true", text: "Save as" }), invoer, h("button", { type: "submit", class: "os-knop", text: "Save" }), h("button", { type: "button", class: "os-knop", text: "Cancel", onclick: sluitNaam }), fout);
        naamrij.hidden = false;
        naamrij.onsubmit = (e) => {
            e.preventDefault();
            const doel = fs.resolve(map, invoer.value.trim());
            const reden = !invoer.value.trim() ? "Type a name." : dicht(fs, doel) ? "That folder is read only." : !fs.isDir(mapVan(doel)) ? "That folder does not exist." : naamFout(fs, mapVan(doel), basis(doel));
            fout.textContent = reden || "";
            if (reden) return void invoer.focus();
            pad = doel;
            bewaard = stondEr = null;
            ctx.bestand(pad);
            naamrij.hidden = true;
            bewaar();
            teken();
            veld.focus({ preventScroll: true });
        };
        invoer.focus();
        const punt = invoer.value.lastIndexOf(".");
        invoer.setSelectionRange(invoer.value.lastIndexOf("/") + 1, punt > 0 ? punt : invoer.value.length);
        return false;
    }
    function sluitNaam() {
        naamrij.hidden = true;
        veld.focus({ preventScroll: true });
    }
    naamrij.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        sluitNaam();
    });

    /* ---------- draaien ---------- */
    function toonUitvoer(kop, regels, goed, extra) {
        const tekst = h("pre", { role: "log", "aria-label": "Script output", tabindex: "0", text: regels.join("\n") || "(no output)" });
        uitvoer.replaceChildren(h("div", { class: "os-code-uitkop" }, h("h3", { text: kop }), extra, h("button", { type: "button", class: "os-knop", text: "Clear", onclick: () => { uitvoer.hidden = true; veld.focus({ preventScroll: true }); } })), tekst);
        uitvoer.classList.toggle("is-fout", !goed);
        uitvoer.hidden = false;
    }
    async function draai() {
        if (!isScript() || bezig) return;
        // Draaien bewaart eerst. Staat er intussen iets anders in het bestand, dan kies je dat eerst zelf: laden, of Save.
        if (!let_op.hidden && vuil()) return void let_op.querySelector("button").focus();
        if (!slot() && !bewaar()) return;
        bezig = true;
        bRun.setAttribute("aria-busy", "true");
        toonUitvoer("Running…", [], true);
        const dit = pad;
        try {
            const m = await diensten.scripts(dit);
            const r = await m.executeFile(dit, { user: diensten.speler, notify: (kop, tekst) => meld(tekst ? `${kop}: ${tekst}` : String(kop)) });
            const slotregels = r.ok ? m.completeBanner(r.durationMs) : r.errorInfo ? m.errorBlock(basis(dit), r.errorInfo) : [r.error];
            // Een vraag stellen kan alleen in de terminal; dan is dat een klik verder.
            const vraagt = !r.ok && r.errorInfo && /input\(\)/.test(String(r.errorInfo.problem));
            toonUitvoer(vraagt ? "This script has a question" : r.ok ? "Output" : "Run failed", [...m.runBanner(basis(dit)), ...(r.output || []), ...(vraagt ? ["It waits for an answer from input(). You can give one in the Terminal, where the script starts from the top."] : slotregels)], r.ok || vraagt,
                vraagt && h("button", { type: "button", class: "os-knop", text: "Run in Terminal", onclick: () => ctx.open("terminal", { script: dit }) }));
        } catch (e) {
            console.error("run", e);
            toonUitvoer("Run failed", ["The script engine did not load. Check your connection and try again."], false);
        }
        bezig = false;
        bRun.removeAttribute("aria-busy");
    }

    /* ---------- typen ---------- */
    /** Via de browser zelf, zodat Ctrl+Z het ook weer ongedaan maakt. */
    function typ(tekst) {
        if (!document.execCommand("insertText", false, tekst)) {
            veld.setRangeText(tekst, veld.selectionStart, veld.selectionEnd, "end");
            veld.dispatchEvent(new Event("input"));
        }
    }
    function inspringen(terug) {
        const { value, selectionStart: a, selectionEnd: b } = veld;
        if (a === b && !terug) return typ(INSPRING);
        // Hele regels tegelijk: van het begin van de eerste tot het eind van de laatste.
        const van = value.lastIndexOf("\n", a - 1) + 1;
        const tot = value.indexOf("\n", b > a && value[b - 1] === "\n" ? b - 1 : b);
        const eind = tot < 0 ? value.length : tot;
        const oud = value.slice(van, eind);
        const nieuw = oud.split("\n").map((r) => (terug ? r.replace(/^( {1,2}|\t)/, "") : INSPRING + r)).join("\n");
        if (nieuw === oud) return undefined;
        veld.setSelectionRange(van, eind);
        typ(nieuw);
        return a === b ? veld.setSelectionRange(Math.max(van, a - (oud.length - nieuw.length)), Math.max(van, a - (oud.length - nieuw.length))) : veld.setSelectionRange(van, van + nieuw.length);
    }
    veld.addEventListener("input", () => { tekenKleur(); tekenStand(); });
    veld.addEventListener("scroll", schuif);
    veld.addEventListener("blur", () => { vrij = false; });
    veld.addEventListener("keydown", (e) => {
        if (e.key === "Escape") vrij = true;
        else if (e.key === "Tab" && !vrij && !veld.readOnly && !e.ctrlKey && !e.altKey && !e.metaKey) {
            e.preventDefault();
            inspringen(e.shiftKey);
        } else if (e.key !== "Shift") vrij = e.key === "Tab" && vrij;
    });
    el.addEventListener("keydown", (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (e.key.toLowerCase() === "s") {
            e.preventDefault();
            bewaar();
        } else if (e.key === "Enter") {
            e.preventDefault();
            draai();
        }
    });

    /* ---------- meelopen met de rest van de VM ---------- */
    /** Er staat nu iets anders in dit bestand. Typte je hier niets, dan laden we dat. Anders kies jij. */
    function anders(inhoud, typte) {
        bewaard = inhoud;
        const zelfde = veld.value === inhoud;
        let_op.hidden = zelfde || !typte;
        if (!zelfde && !typte) return zet(inhoud);
        if (!zelfde) let_op.replaceChildren(h("p", { text: "Something else changed this file. Saving overwrites that." }), h("button", { type: "button", class: "os-knop", text: "Load the other version", onclick: () => { let_op.hidden = true; zet(bewaard); veld.focus({ preventScroll: true }); } }));
        return tekenStand();
    }
    /** De tekst van een venster dat dichtging zonder te bewaren. `stond` is de versie waar de speler op verder typte. */
    function heropen(tekst, stond) {
        zet(tekst);
        if (bewaard !== null && bewaard !== stond) anders(bewaard, true);
    }
    const los = [
        opslag.bij(tekenStand),
        bus.on("fs:node-updated", (e) => { if (e.path === pad && e.node.content !== bewaard) anders(e.node.content, vuil()); }),
        // Uit de prullenbak terug, of er kwam een ander bestand op deze plek.
        bus.on("fs:node-created", (e) => { if (e.path === pad && e.node.type !== "dir" && bewaard === null) anders(e.node.content, veld.value !== stondEr); }),
        bus.on("fs:node-deleted", (e) => {
            if (!pad || (e.path !== pad && !pad.startsWith(`${e.path}/`)) || fs.exists(pad)) return;
            stondEr = bewaard ?? stondEr;
            bewaard = null;
            let_op.hidden = true;                               // er is even geen andere versie om te laden
            tekenStand();
        }),
        bus.on("fs:node-moved", ({ from, to }) => {
            if (!pad || (pad !== from && !pad.startsWith(`${from}/`))) return;
            pad = to + pad.slice(from.length);
            ctx.bestand(pad);
            teken();
        })
    ];

    if (typeof ctx.vraag.tekst === "string") heropen(ctx.vraag.tekst, ctx.vraag.stond);
    else zet(bewaard ?? "");
    veld.setSelectionRange(0, 0);
    const mist = () => vuil() && !slot() && Boolean(veld.value);
    return {
        el,
        vuil: mist,
        focus: () => (leest ? lees : veld).focus({ preventScroll: true }),
        /** Heropenen terwijl dit bestand alweer openstaat. Is hier intussen ook getypt, dan komt de oude tekst in een eigen venster. */
        vraag({ tekst, stond }) {
            if (typeof tekst !== "string") return;
            if (vuil()) ctx.open("buckycode", { tekst });
            else heropen(tekst, stond);
        },
        stop(reden) {
            los.forEach((f) => f());
            if (reden !== "dicht" || !mist()) return;
            const tekst = veld.value;
            const was = pad;
            const stond = let_op.hidden ? bewaard : undefined;  // een vraag die nog open stond, komt mee terug
            meld(`Closed ${naam()} without saving.`, { naam: "Reopen", doe: () => ctx.open("buckycode", { pad: was && fs.exists(was) ? was : null, tekst, stond }) });
        }
    };
}
