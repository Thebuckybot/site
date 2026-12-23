/**
 * Files: de mappen en bestanden van deze sessie. Een lijst of tegels, met rechts een voorbeeld als er plek voor is.
 *
 * Elke rij is een gewone knop met daarnaast een knop "More": zo kan alles met toetsen en met een vinger, zonder dat er een
 * lijst- of rasterrol verzonnen hoeft te worden. Met de muis kiest de eerste klik (en verschijnt het voorbeeld), de tweede opent.
 */
import { basis, dicht, mapVan, naamFout, plak, snelkoppeling, vast, verplaats, verwijder } from "../bestanden.js";
import { h, nieuwId, opentBij } from "../dom.js";
import { icoon } from "../icons.js";
import { leesbaar } from "../leesbaar.js";
import { grootte, opslagRegel, wanneer } from "../status.js";

const SOORTEN = { txt: "Text", md: "Markdown", log: "Log", json: "Data", csv: "Data", py: "Script", js: "Script" };
const soort = (k) => (k.type === "dir" ? "Folder" : /\.link$/i.test(k.name) ? "Shortcut" : SOORTEN[k.name.split(".").pop().toLowerCase()] || "File");
const beeld = (k) => (k.type === "dir" ? "folder" : /\.link$/i.test(k.name) ? "forward" : /\.py$/i.test(k.name) ? "buckycode" : "file");
/** De mappen in de wortel die een eigen naam en teken krijgen; elke andere map komt er vanzelf bij. */
const WORTEL = { downloads: "download", mail: "mail", projects: "buckycode", system: "system" };

export const filesApp = {
    id: "files",
    naam: "Files",
    icoon: "files",
    maat: [920, 560],
    vast: true,
    uitleg: "Browse, preview, rename and delete your files.",
    maak(ctx) {
        const { fs, bus, meld, fly, opslag } = ctx;
        let map = fs.homePath;
        let gekozen = null;
        let bewerk = null;
        let tegels = false;
        /** Alleen in een smal venster: het voorbeeld ligt dan over de lijst heen. */
        let kijkt = false;
        let gepland = false;
        const terug = [];
        const heen = [];

        const knop = (naam, ic, doe, tekst) => h("button", { type: "button", class: tekst ? "os-knop" : "os-icoonknop", "aria-label": naam, title: naam, onclick: doe }, icoon(ic), tekst && h("span", { text: naam }));
        const bBack = knop("Previous folder", "back", () => stap(terug, heen));
        const bNext = knop("Next folder", "forward", () => stap(heen, terug));
        const bUp = knop("Parent folder", "up", () => ga(mapVan(map)));
        const bVorm = knop("Show as tiles", "apps", () => { tegels = !tegels; teken(); });
        const pad = h("nav", { class: "os-kruimels", "aria-label": "Folder path" });
        const zij = h("nav", { class: "os-files-zij", "aria-label": "Places" });
        const lijst = h("div", { class: "os-files-lijst" });
        const kijk = h("aside", { class: "os-files-kijk", "aria-label": "Preview" });
        const telling = h("span");
        const voet = h("p", { class: "os-files-voet" }, telling, " ", opslagRegel("span", opslag, opslag.regel));
        const nieuwMap = knop("New folder", "folderplus", () => begin({ soort: "map" }), true);
        const nieuwFile = knop("New file", "fileplus", () => begin({ soort: "bestand" }), true);
        const el = h("div", { class: "os-files" }, h("div", { class: "os-files-balk" }, bBack, bNext, bUp, pad, bVorm, h("div", { class: "os-files-nieuw" }, nieuwMap, nieuwFile)), zij, lijst, voet, kijk);

        function ga(naar, onthoud = true) {
            if (!fs.isDir(naar) || naar === map) return;
            if (onthoud) {
                terug.push(map);
                heen.length = 0;
            }
            map = naar;
            gekozen = null;
            bewerk = null;
            kijkt = false;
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
                const naam = veld.value.trim(); // een telefoon zet graag een spatie achter een woord
                const mis = naamFout(fs, map, naam, bewerk.pad ? basis(bewerk.pad) : null);
                fout.textContent = mis || "";
                veld.setAttribute("aria-invalid", String(Boolean(mis)));
                if (mis) return veld.focus();
                const { pad: oud, soort: wat } = bewerk;
                const doel = plak(map, naam);
                bewerk = null;
                if (oud && doel !== oud) {
                    const r = verplaats(fs, oud, doel, bus);
                    if (!r.ok) meld(`${r.error}.`);
                } else if (!oud) {
                    const r = wat === "map" ? fs.mkdir(doel, { owner: fs.username }) : fs.touch(doel, { owner: fs.username });
                    if (!r.ok) meld(`${naam} was not made: ${r.error}.`);
                }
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
            teken();
            const eerste = lijst.querySelector(".os-files-rij button");
            return (eerste || nieuwMap).focus({ preventScroll: true });
        }

        /* ---------- het voorbeeld ---------- */
        function kies(doel) {
            gekozen = doel;
            for (const b of lijst.querySelectorAll("[data-pad]")) b.closest("li").classList.toggle("is-gekozen", b.dataset.pad === gekozen);
            tekenKijk();
        }
        function tekenKijk() {
            const knoop = gekozen && fs.get(gekozen);
            if (!knoop) kijkt = false;
            el.classList.toggle("is-kijk", kijkt);
            if (!knoop) {
                kijk.replaceChildren(h("p", { class: "os-stiltekst", text: "Select a file to look inside." }));
                return;
            }
            const k = { name: knoop.name, type: knoop.type, path: gekozen, node: knoop };
            const app = ctx.apps().find((a) => a.id === snelkoppeling(fs, gekozen));
            const n = fs.list(gekozen).length;
            const inhoud = app ? h("p", { text: `Opens ${app.naam}.` }) : k.type === "dir" ? h("p", { text: `${n} ${n === 1 ? "item" : "items"} inside.` })
                : leesbaar(k.name, knoop.content, (adres) => ctx.open("browser", { adres }));
            kijk.replaceChildren(
                h("div", { class: "os-kijk-kop" }, h("h3", { text: k.name }), h("button", { type: "button", class: "os-icoonknop os-kijk-sluit", "aria-label": "Close preview", title: "Close preview", onclick: sluitKijk }, icoon("close"))),
                h("dl", { class: "os-status" }, h("dt", { text: "Kind" }), h("dd", { text: soort(k) }), k.type === "file" && [h("dt", { text: "Size" }), h("dd", { text: grootte(knoop.size) })],
                    h("dt", { text: "Owner" }), h("dd", { text: knoop.owner || "unknown" }), h("dt", { text: "Changed" }), h("dd", { text: wanneer(knoop.modifiedAt) }),
                    opslag.reden(gekozen) && [h("dt", { text: "Not saved" }), h("dd", { text: opslag.reden(gekozen) })]),
                h("button", { type: "button", class: "os-knop", onclick: () => open(k) }, icoon(app ? app.icoon : k.type === "dir" ? "folder" : "buckycode"), h("span", { text: app ? `Open ${app.naam}` : k.type === "dir" ? "Open" : "Open in BuckyCode" })),
                h("div", { class: "os-kijk-inhoud", tabindex: "0", role: "group", "aria-label": "Contents" }, inhoud));
        }
        function toonKijk(k) {
            kijkt = true;
            kies(k.path);
            [...kijk.querySelectorAll("button")].find((b) => b.offsetParent).focus({ preventScroll: true });
        }
        function sluitKijk() {
            const was = gekozen;
            kijkt = false;
            tekenKijk();
            focusRij(was);
        }
        kijk.addEventListener("keydown", (e) => {
            if (e.key !== "Escape" || !kijkt) return;
            e.stopPropagation();
            sluitKijk();
        });

        /* ---------- de lijst ---------- */
        function meer(k, bij, opener) {
            const op_slot = vast(fs, k.path);
            fly.menu([
                { naam: "Open", icoon: beeld(k), doe: () => open(k) },
                { naam: "Preview", icoon: "preview", doe: () => toonKijk(k) },
                { naam: "Rename", icoon: "rename", uit: op_slot, doe: () => begin({ pad: k.path }) },
                null,
                { naam: "Delete", icoon: "trash", uit: op_slot, doe: () => weg(k) }
            ], { bij, opener, label: k.name });
        }

        function rij(k) {
            const b = h("button", { type: "button", class: "os-files-naam", "data-pad": k.path, text: k.name });
            opentBij(b, { kies: () => { kies(k.path); b.focus({ preventScroll: true }); }, gekozen: () => gekozen === k.path, open: () => open(k), direct: () => ctx.schil() === "pocket" });
            const m = h("button", { type: "button", class: "os-icoonknop", "aria-label": `More for ${k.name}`, "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => meer(k, m, m) }, icoon("more"));
            const li = h("li", { class: "os-files-rij" }, icoon(beeld(k), k.type === "dir" ? "is-map" : ""), b,
                h("span", { class: "os-kol", text: soort(k) }), h("span", { class: "os-kol is-getal", text: k.type === "dir" ? "" : grootte(k.node.size) }),
                h("span", { class: "os-kol is-getal", text: wanneer(k.node.modifiedAt) }), m);
            li.addEventListener("contextmenu", (e) => { e.preventDefault(); kies(k.path); meer(k, { x: e.clientX, y: e.clientY }, b); });
            b.addEventListener("keydown", (e) => {
                const namen = [...lijst.querySelectorAll(".os-files-naam")];
                const i = namen.indexOf(b);
                const rijlengte = tegels ? Math.max(1, namen.filter((x) => x.closest("li").offsetTop === namen[0].closest("li").offsetTop).length) : 1;
                const naar = { ArrowDown: i + rijlengte, ArrowUp: i - rijlengte, Home: 0, End: namen.length - 1, ...(tegels && { ArrowRight: i + 1, ArrowLeft: i - 1 }) }[e.key];
                if (naar !== undefined && namen[naar]) {
                    e.preventDefault();
                    namen[naar].focus();
                    kies(namen[naar].dataset.pad);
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

        /** Home, Desktop en Documents, en daarna elke map in de wortel. `users` zit al in Home; System en de wortel zelf staan achteraan. */
        function plekken() {
            const wortel = fs.list("/").filter((k) => k.type === "dir" && k.name !== "users").sort((a, b) => (a.name === "system") - (b.name === "system"));
            return [["Home", "home", fs.homePath], ["Desktop", "desktop", fs.desktopPath], ["Documents", "folder", plak(fs.homePath, "Documents")],
                ...wortel.map((k) => [k.name.charAt(0).toUpperCase() + k.name.slice(1), WORTEL[k.name] || "folder", k.path]), ["Bucky VM", "files", "/"]].filter(([, , doel]) => fs.isDir(doel));
        }

        function teken() {
            if (!fs.isDir(map)) map = fs.homePath;
            if (gekozen && !fs.exists(gekozen)) gekozen = null;
            const inhoud = fs.list(map);
            const thuis = map === fs.homePath || map.startsWith(`${fs.homePath}/`);
            const delen = [[thuis ? "Home" : "Bucky VM", thuis ? fs.homePath : "/"]];
            let p = delen[0][1];
            for (const d of map.slice(p.length).split("/").filter(Boolean)) {
                p = plak(p, d);
                delen.push([d, p]);
            }
            pad.replaceChildren(...delen.flatMap(([naam, doel], i) => [i > 0 && icoon("chevron"), h("button", { type: "button", "aria-current": i === delen.length - 1 ? "location" : null, onclick: () => ga(doel), text: naam })].filter(Boolean)));
            zij.replaceChildren(...plekken().map(([naam, ic, doel]) => h("button", { type: "button", "aria-current": doel === map ? "true" : null, onclick: () => ga(doel) }, icoon(ic), h("span", { text: naam }))));
            const rijen = inhoud.map((k) => (bewerk && bewerk.pad === k.path ? naamRij() : rij(k)));
            if (bewerk && !bewerk.pad) rijen.unshift(naamRij());
            lijst.replaceChildren(rijen.length
                ? h("ul", { "aria-label": basis(map), class: tegels ? "is-tegels" : null }, rijen)
                : h("div", { class: "os-leeg" }, h("p", { text: "This folder is empty." }), h("p", { class: "os-stiltekst", text: "Give it time." })));
            telling.textContent = `${inhoud.length} ${inhoud.length === 1 ? "item" : "items"}.`;
            bBack.disabled = !terug.length;
            bNext.disabled = !heen.length;
            bUp.disabled = map === "/";
            bVorm.setAttribute("aria-label", tegels ? "Show as list" : "Show as tiles");
            bVorm.title = tegels ? "Show as list" : "Show as tiles";
            bVorm.replaceChildren(icoon(tegels ? "list" : "apps"));
            nieuwMap.disabled = nieuwFile.disabled = dicht(fs, map);
            ctx.titel("Files", map === fs.homePath ? "" : basis(map));
            kies(gekozen);
        }

        /** Een script kan honderd bestanden achter elkaar schrijven: dat is een keer opnieuw tekenen, niet honderd keer. */
        const opFs = (e) => {
            if (gepland || !(e.parentPath === map || e.parentPath === "/" || e.path === map || e.path === gekozen || map.startsWith(`${e.path}/`))) return;
            gepland = true;
            queueMicrotask(() => {
                gepland = false;
                // Niet onder iemands handen vandaan tekenen terwijl hij een naam typt.
                if (bewerk) return;
                const had = lijst.contains(document.activeElement) && document.activeElement.dataset.pad;
                teken();
                if (had) focusRij(had);
            });
        };
        const los = ["fs:node-created", "fs:node-updated", "fs:node-deleted"].map((s) => bus.on(s, opFs));

        /** Een map openen, of een bestand aanwijzen in zijn map. */
        function vraag({ pad: doel }) {
            if (!doel || !fs.exists(doel)) return;
            const p = fs.normalize(doel);
            if (fs.isDir(p)) return void ga(p);
            ga(mapVan(p));
            kies(p);
            focusRij(p);
        }
        teken();
        vraag(ctx.vraag);
        return { el, vraag, stop: () => los.forEach((f) => f()) };
    }
};
