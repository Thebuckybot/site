/**
 * Text Editor: een bestand uit het geheugen bewerken. Er is geen knop Save, want er is niets om naar op te slaan: elke wijziging
 * staat meteen in het bestand en Files en Terminal zien hem direct.
 */
import { basis, naamFout, plak } from "../bestanden.js";
import { h } from "../dom.js";

export const textEditorApp = {
    id: "texteditor",
    naam: "Text Editor",
    icoon: "texteditor",
    maat: [680, 500],
    perBestand: true,
    maak(ctx) {
        const { fs, bus } = ctx;
        let pad = ctx.vraag.pad || null;
        let eigen = false;
        const veld = h("textarea", { "aria-label": "Text", spellcheck: "false", autocapitalize: "off", autocomplete: "off", placeholder: "Start typing. A file appears in Documents." });
        const stand = h("p", { class: "os-editor-voet" });
        const el = h("div", { class: "os-editor" }, veld, stand);

        const alleenLezen = () => Boolean(pad && !pad.startsWith(`${fs.homePath}/`));
        function teken() {
            const regels = veld.value.split("\n").length;
            const plaats = pad ? pad.replace(fs.homePath, "Home").split("/").filter(Boolean).join(" / ") : "Not a file yet";
            stand.textContent = `${plaats}. ${regels} ${regels === 1 ? "line" : "lines"}, ${veld.value.length} characters. ${alleenLezen() ? "Read only." : "Kept in memory only."}`;
            veld.readOnly = alleenLezen();
            ctx.titel(pad ? basis(pad) : "Untitled", "Text Editor");
        }
        function lees() {
            const r = pad ? fs.read(pad) : null;
            if (r && r.ok) veld.value = r.content;
        }
        /** Een nieuw document wordt pas een bestand als er iets in staat. */
        function maakBestand() {
            const docs = plak(fs.homePath, "Documents");
            const map = fs.isDir(docs) ? docs : fs.homePath;
            let naam = "Untitled.txt";
            for (let i = 2; naamFout(fs, map, naam); i += 1) naam = `Untitled ${i}.txt`;
            pad = plak(map, naam);
        }
        veld.addEventListener("input", () => {
            if (!pad) maakBestand();
            eigen = true;
            fs.write(pad, veld.value, { create: true, owner: "operator" });
            eigen = false;
            teken();
        });
        const bij = (e) => {
            if (eigen || e.path !== pad) return;
            const plek = veld.selectionStart;
            lees();
            veld.setSelectionRange(plek, plek);
            teken();
        };
        const weg = (e) => {
            if (!pad || (e.path !== pad && !pad.startsWith(`${e.path}/`))) return;
            // Het bestand is weg, de tekst niet: verder typen maakt een nieuw bestand.
            pad = null;
            teken();
        };
        const los = [bus.on("fs:node-updated", bij), bus.on("fs:node-deleted", weg)];
        lees();
        teken();
        return { el, focus: () => veld.focus({ preventScroll: true }), stop: () => los.forEach((f) => f()) };
    }
};
