/**
 * Files: de mappen en bestanden van deze sessie. Een lijst met kolommen op breed, een enkele kolom op smal.
 *
 * Elke rij is een gewone knop met daarnaast een knop "More": zo kan alles met toetsen en met een vinger, zonder dat er een
 * lijst- of rasterrol verzonnen hoeft te worden.
 */
import { basis, mapVan, naamFout, plak, vast, verplaats, verwijder } from "../bestanden.js";
import { h, nieuwId, opentBij } from "../dom.js";
import { icoon } from "../icons.js";

const SOORTEN = { txt: "Text", md: "Text", log: "Log", json: "Data", csv: "Data", py: "Script", js: "Script", sh: "Script" };
const soort = (k) => (k.type === "dir" ? "Folder" : SOORTEN[k.name.split(".").pop().toLowerCase()] || "File");

export function grootte(n) {
    return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

export const filesApp = {
    id: "files",
    naam: "Files",
    icoon: "files",
    maat: [860, 540],
    maak(ctx) {
        const { fs, bus, meld, fly } = ctx;
        const tijd = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
        const plekken = [["Home", "home", fs.homePath], ["Desktop", "desktop", fs.desktopPath], ["Documents", "files", plak(fs.homePath, "Documents")],
            ["Downloads", "download", plak(fs.homePath, "Downloads")], ["System", "system", "/system"]];
        let map = fs.homePath;
        let gekozen = null;
        let bewerk = null;
        const terug = [];
        const heen = [];

        const knop = (naam, ic, doe, tekst) => h("button", { type: "button", class: tekst ? "os-knop" : "os-icoonknop", "aria-label": naam, title: naam, onclick: doe }, icoon(ic), tekst && h("span", { text: naam }));
        const bBack = knop("Previous folder", "back", () => stap(terug, heen));
        const bNext = knop("Next folder", "forward", () => stap(heen, terug));
        const bUp = knop("Parent folder", "up", () => ga(mapVan(map)));
        const pad = h("nav", { class: "os-kruimels", "aria-label": "Folder path" });
        const zij = h("nav", { class: "os-files-zij", "aria-label": "Places" });
        const lijst = h("div", { class: "os-files-lijst" });
        const voet = h("p", { class: "os-files-voet" });
        const nieuwMap = knop("New folder", "folderplus", () => begin({ soort: "map" }), true);
        const nieuwFile = knop("New file", "fileplus", () => begin({ soort: "bestand" }), true);
        const el = h("div", { class: "os-files" }, h("div", { class: "os-files-balk" }, bBack, bNext, bUp, pad, h("div", { class: "os-files-nieuw" }, nieuwMap, nieuwFile)), zij, lijst, voet);

        function ga(naar, onthoud = true) {
            if (!fs.isDir(naar) || naar === map) return;
            if (onthoud) {
                terug.push(map);
                heen.length = 0;
            }
            map = naar;
            gekozen = null;
            bewerk = null;
            teken();
        }
        function stap(uit, naar) {
            let doel = uit.pop();
            while (doel && !fs.isDir(doel)) doel = uit.pop();
            if (!doel) return teken();
            naar.push(map);
            return ga(doel, false);
        }

        function open(k) {
            if (k.type === "dir") {
                ga(k.path);
                const eerste = lijst.querySelector(".os-files-rij button");
                if (eerste) eerste.focus({ preventScroll: true });
            } else ctx.openPad(k.path);
        }

        /* ---------- een naam typen: nieuw of hernoemen, in de lijst zelf ---------- */
        function begin(wat) {
            bewerk = wat;
            teken();
            const veld = lijst.querySelector("input");
            veld.focus();
            veld.select();
        }
        function naamRij() {
            const id = nieuwId("os-fout");
            const fout = h("p", { id, class: "os-fout", role: "alert" });
            const veld = h("input", { type: "text", "aria-label": "Name", "aria-describedby": id, value: bewerk.pad ? basis(bewerk.pad) : bewerk.soort === "map" ? "New folder" : "New file.txt", maxlength: "200", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
            const klaar = () => {
                const naam = veld.value;
                const mis = naamFout(fs, map, naam, bewerk.pad ? basis(bewerk.pad) : null);
                fout.textContent = mis || "";
                veld.setAttribute("aria-invalid", String(Boolean(mis)));
                if (mis) return veld.focus();
                const { pad: oud, soort: wat } = bewerk;
                const doel = plak(map, naam);
                bewerk = null;
                if (oud && doel !== oud) {
                    const r = verplaats(fs, oud, doel);
                    if (!r.ok) meld(`${r.error}.`);
                } else if (!oud && wat === "map") fs.mkdir(doel);
                else if (!oud) fs.touch(doel);
                gekozen = doel;
                teken();
                return focusRij(doel);
            };
            const stop = () => {
                const was = bewerk && bewerk.pad;
                bewerk = null;
                teken();
                if (was) focusRij(was);
                else nieuwMap.focus({ preventScroll: true });
            };
            veld.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    klaar();
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    stop();
                }
            });
            const map_ = bewerk.pad ? fs.isDir(bewerk.pad) : bewerk.soort === "map";
            return h("li", { class: "os-files-rij is-naam" }, icoon(map_ ? "folder" : "file"), h("div", { class: "os-files-naamvak" }, veld, fout),
                h("button", { type: "button", class: "os-knop", onclick: klaar, text: "Save" }), h("button", { type: "button", class: "os-knop", onclick: stop, text: "Cancel" }));
        }
        function focusRij(doel) {
            const k = [...lijst.querySelectorAll("[data-pad]")].find((x) => x.dataset.pad === doel);
            if (k) k.focus({ preventScroll: true });
        }

        function weg(k) {
            const herstel = verwijder(fs, k.path);
            if (!herstel) return meld(`${k.name} belongs to the system.`);
            meld(`Deleted ${k.name}.`, { naam: "Undo", doe: () => { if (!herstel()) meld("That folder is gone, so there was nowhere to put it."); } });
            const eerste = lijst.querySelector(".os-files-rij button");
            return (eerste || nieuwMap).focus({ preventScroll: true });
        }

        function meer(k, bij, opener) {
            const dicht = vast(fs, k.path);
            fly.menu([
                { naam: "Open", icoon: k.type === "dir" ? "folder" : "texteditor", doe: () => open(k) },
                { naam: "Rename", icoon: "rename", uit: dicht, doe: () => begin({ pad: k.path }) },
                null,
                { naam: "Delete", icoon: "trash", uit: dicht, doe: () => weg(k) }
            ], { bij, opener, label: k.name });
        }

        function rij(k) {
            const b = h("button", { type: "button", class: "os-files-naam", "data-pad": k.path, text: k.name });
            opentBij(b, { kies: () => { gekozen = k.path; kleur(); b.focus({ preventScroll: true }); }, open: () => open(k), direct: () => ctx.schil() !== "desktop" });
            const m = h("button", { type: "button", class: "os-icoonknop", "aria-label": `More for ${k.name}`, "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => meer(k, m, m) }, icoon("more"));
            const li = h("li", { class: "os-files-rij" }, icoon(k.type === "dir" ? "folder" : "file", k.type === "dir" ? "is-map" : ""), b,
                h("span", { class: "os-kol", text: soort(k) }), h("span", { class: "os-kol is-getal", text: k.type === "dir" ? "" : grootte(k.node.size) }),
                h("span", { class: "os-kol is-getal", text: tijd.format(k.node.modifiedAt) }), m);
            li.addEventListener("contextmenu", (e) => { e.preventDefault(); gekozen = k.path; kleur(); meer(k, { x: e.clientX, y: e.clientY }, b); });
            b.addEventListener("keydown", (e) => {
                const namen = [...lijst.querySelectorAll(".os-files-naam")];
                const i = namen.indexOf(b);
                const naar = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: namen.length - 1 }[e.key];
                if (naar !== undefined && namen[naar]) {
                    e.preventDefault();
                    namen[naar].focus();
                } else if (e.key === "F2" && !vast(fs, k.path)) {
                    e.preventDefault();
                    begin({ pad: k.path });
                } else if (e.key === "Delete") {
                    e.preventDefault();
                    weg(k);
                }
            });
            return li;
        }
        function kleur() {
            for (const b of lijst.querySelectorAll("[data-pad]")) b.closest("li").classList.toggle("is-gekozen", b.dataset.pad === gekozen);
        }

        function teken() {
            if (!fs.isDir(map)) map = fs.homePath;
            const inhoud = fs.list(map);
            const thuis = map === fs.homePath || map.startsWith(`${fs.homePath}/`);
            const delen = [[thuis ? "Home" : "Bucky VM", thuis ? fs.homePath : "/"]];
            let p = delen[0][1];
            for (const d of map.slice(p.length).split("/").filter(Boolean)) {
                p = plak(p, d);
                delen.push([d, p]);
            }
            pad.replaceChildren(...delen.flatMap(([naam, doel], i) => [i > 0 && icoon("chevron"), h("button", { type: "button", "aria-current": i === delen.length - 1 ? "location" : null, onclick: () => ga(doel), text: naam })].filter(Boolean)));
            zij.replaceChildren(...plekken.filter(([, , doel]) => fs.isDir(doel)).map(([naam, ic, doel]) => h("button", { type: "button", "aria-current": doel === map ? "true" : null, onclick: () => ga(doel) }, icoon(ic), h("span", { text: naam }))));
            const rijen = inhoud.map((k) => (bewerk && bewerk.pad === k.path ? naamRij() : rij(k)));
            if (bewerk && !bewerk.pad) rijen.unshift(naamRij());
            lijst.replaceChildren(rijen.length
                ? h("ul", { "aria-label": basis(map) }, rijen)
                : h("div", { class: "os-leeg" }, h("p", { text: "This folder is empty." }), h("p", { class: "os-stiltekst", text: "Give it time." })));
            voet.textContent = `${inhoud.length} ${inhoud.length === 1 ? "item" : "items"}. Kept in memory only.`;
            bBack.disabled = !terug.length;
            bNext.disabled = !heen.length;
            bUp.disabled = map === "/";
            nieuwMap.disabled = nieuwFile.disabled = map === "/" || map.startsWith("/system");
            ctx.titel("Files");
            kleur();
        }

        const opFs = (e) => {
            // Niet onder iemands handen vandaan tekenen terwijl hij een naam typt.
            if (!bewerk && (e.parentPath === map || e.path === map || map.startsWith(`${e.path}/`))) {
                const had = lijst.contains(document.activeElement) && document.activeElement.dataset.pad;
                teken();
                if (had) focusRij(had);
            }
        };
        const los = ["fs:node-created", "fs:node-updated", "fs:node-deleted"].map((s) => bus.on(s, opFs));
        if (ctx.vraag.pad && fs.isDir(ctx.vraag.pad)) map = ctx.vraag.pad;
        teken();
        return { el, vraag: (v) => { if (v.pad) ga(v.pad); }, stop: () => los.forEach((f) => f()) };
    }
};
