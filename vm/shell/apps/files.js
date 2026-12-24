/**
 * Files: de mappen en bestanden van deze sessie.
 *
 * Boven staan de open mappen, het pad en het zoekveld, daaronder New, Sort, View en Filter. Links de plekken, in het midden de rijen
 * (files/rijen.js), rechts het voorbeeld (files/kijk.js). Met de muis kiest de eerste klik en opent de tweede; met Enter of een vinger opent het
 * meteen. Wat met rechts klikken of vasthouden kan, zit ook in de knop "More" op elke rij.
 *
 * In een smal venster (een telefoon, een half tabletscherm) is er geen plek voor tabs. De plekken zitten dan onder een knop, met de mappen waar je
 * net was erbij.
 */
import { basis, dicht, kort, mapVan, naamFout, plak, undo, vast, verplaats, verwijder } from "../bestanden.js";
import { h, menuBij, meteen, nieuwId } from "../dom.js";
import { eigenschappen, maakKijk } from "../files/kijk.js";
import { aantal, maakRijen, omvang } from "../files/rijen.js";
import { FILTERS, KOLOMMEN, RICHTING, VOLGORDES, VORMEN, beeld, ordenen, past, volgende } from "../files/soorten.js";
import { MAX_TREFFERS, zoekIn } from "../files/zoeken.js";
import { icoon } from "../icons.js";
import { grootte, opslagRegel } from "../status.js";

/** Tot deze breedte is er geen plek voor plekken en tabs naast de lijst. */
const SMAL = 560;
/** De mappen in de wortel die een eigen teken krijgen; elke andere map komt er vanzelf bij. */
const WORTEL = { downloads: "download", mail: "mail", projects: "buckycode", system: "system" };
const MAX_TABS = 8;
const MAX_LAATST = 5;
/** Zoveel eigen mappen uit de wortel staan in de zijbalk. De rest zie je in Bucky VM: een script maakt er zo honderden. */
const MAX_PLEKKEN = 30;
/** Een script kan honderd bestanden achter elkaar schrijven: dat is een paar keer opnieuw tekenen, niet honderd keer. */
const TEKEN_MS = 120;
const ZOEK_MS = 500;
const TYP_MS = 150;
const stil = { preventScroll: true };

export const filesApp = {
    id: "files",
    naam: "Files",
    icoon: "files",
    maat: [1040, 660],
    vast: true,
    uitleg: "Browse, search, preview, rename and delete your files.",
    maak(ctx) {
        const { fs, bus, meld, zeg, fly, opslag } = ctx;
        const voorkeur = (sleutel, mag) => (mag.includes(opslag.waarde(sleutel)) ? opslag.waarde(sleutel) : mag[0]);
        const onthoud = (sleutel, waarde, standaard) => opslag.opApparaat(sleutel, waarde === standaard ? undefined : waarde);
        let vorm = voorkeur("files.view", VORMEN.map(([id]) => id));
        let volgorde = voorkeur("files.sort", VOLGORDES);
        let paneel = opslag.waarde("files.preview") !== false;
        const tabs = [{ map: fs.homePath, terug: [], heen: [] }];
        let tab = tabs[0];
        /** De mappen waar je was, de laatste vooraan. */
        let laatst = [];
        let filter = "all";
        let gekozen = null;
        /** Er wordt een naam getypt: { pad } bij hernoemen of { soort } bij iets nieuws, met de rij (`el`) en het veld. */
        let bewerk = null;
        /** Er wordt gezocht: { vraag, treffers, meer, klaar } en hoe het te stoppen is. */
        let zoekt = null;
        /** Het grote voorbeeld ligt over alles heen. */
        let kijkt = false;

        const knop = (naam, ic, doe) => h("button", { type: "button", class: "os-icoonknop", "aria-label": naam, title: naam, onclick: doe }, icoon(ic));
        /** Een knop met een menu eronder. Wat er nu gekozen is, staat erop. */
        const kiesknop = (ic, menu) => {
            const b = h("button", { type: "button", class: "os-files-kies", "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => menu(b, b) }, icoon(ic), h("span"), icoon("omlaag"));
            return b;
        };
        const zetKies = (b, tekst, naam = tekst) => {
            b.querySelector("span").textContent = tekst;
            b.setAttribute("aria-label", naam);
            b.title = naam;
        };

        /* ---------- wat er staat ---------- */
        const strook = h("nav", { class: "os-files-strook", "aria-label": "Open folders" });
        const bBack = knop("Previous folder", "back", () => stap("terug", "heen"));
        const bNext = knop("Next folder", "forward", () => stap("heen", "terug"));
        const bUp = knop("Parent folder", "up", () => ga(mapVan(tab.map)));
        const pad = h("nav", { class: "os-kruimels", "aria-label": "Folder path" });
        const bTyp = h("button", { type: "button", class: "os-files-typknop", "aria-label": "Type a path", title: "Type a path", onclick: typPad });
        const padvak = h("div", { class: "os-files-pad" }, pad, bTyp);
        const zoekveld = h("input", { type: "search", "aria-label": "Search this folder", placeholder: "Search this folder", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: "100", enterkeyhint: "search" });
        const bWis = knop("Clear search", "close", () => wisZoek());
        const zoekvak = h("div", { class: "os-files-zoek os-zoek", role: "search" }, icoon("search"), zoekveld, bWis);
        const bPlekken = knop("Locations", "plekken", () => zetPlekken(!el.classList.contains("is-plekken")));
        const bZoek = knop("Search", "search", () => { el.classList.add("is-zoekt"); zoekveld.focus(); });
        bPlekken.setAttribute("aria-expanded", "false");
        bPlekken.classList.add("is-smal");
        bZoek.classList.add("is-smal");
        const bNew = kiesknop("plus", menuNew);
        const bSort = kiesknop("sort", menuSort);
        const bView = kiesknop("details", menuView);
        const bFilter = kiesknop("filter", menuFilter);
        const bPaneel = knop("Preview pane", "preview", () => { paneel = !paneel; onthoud("files.preview", paneel, true); teken(); });
        bPaneel.classList.add("os-files-paneelknop");
        const zij = h("nav", { class: "os-files-zij", "aria-label": "Places" });
        const lijst = h("div", { class: "os-files-lijst" });
        const telling = h("span");
        const keus = h("span", { class: "os-files-keus" });
        const ruimte = () => {
            const g = opslag.gebruik();
            return g ? `${grootte(g.nu.bytes)} of ${g.van.bytes / 1024} KB used` : "";
        };
        const voet = h("p", { class: "os-files-voet" }, telling, " ", keus, " ", opslagRegel("span", opslag, opslag.regel), " ", opslagRegel("span", opslag, ruimte));
        const kijk = maakKijk(ctx, { open, sluit: sluitGroot });
        const rijen = maakRijen({ fs, lijst, meer: (p, bij) => menuRij(p, bij, bij), sorteer: (op) => zetVolgorde(volgende(volgorde, op)) });
        const el = h("div", { class: "os-files" }, strook, h("div", { class: "os-files-balk" }, bBack, bNext, bUp, padvak, zoekvak, bPlekken, bZoek),
            h("div", { class: "os-files-tools", role: "group", "aria-label": "Folder tools" }, bNew, h("span", { class: "os-rek" }), bSort, bView, bFilter, bPaneel), zij, lijst, voet, kijk.el);
        zetKies(bNew, "New");

        const naamVan = (map) => (map === fs.homePath ? "Home" : map === "/" ? "Bucky VM" : basis(map));
        /** De map waar je in staat, in de vorm van een rij. */
        const hier = () => ({ name: naamVan(tab.map), type: "dir", path: tab.map, node: fs.get(tab.map) });
        /** Een deel alleen opnieuw tekenen als er iets aan veranderde, en de focus erin houden: wat er van een ander apparaat binnenkomt mag je niet wegduwen. */
        const getekend = new Map();
        function deel(vak, sleutel, maak) {
            if (getekend.get(vak) === sleutel) return;
            getekend.set(vak, sleutel);
            const had = vak.contains(document.activeElement);
            vak.replaceChildren(...maak());
            if (had) (vak.querySelector("[aria-current]") || vak.querySelector("button")).focus(stil);
        }

        /** De focus op een rij; staat er geen, dan op de knop die daar het dichtst bij ligt. */
        const naarRij = (p) => rijen.focus(p || undefined) || (bNew.disabled ? bFilter : bNew).focus(stil);

        /* ---------- waar je bent ---------- */
        function ga(naar, onthouden = true) {
            const map = fs.normalize(naar);
            if (!fs.isDir(map)) return;
            stopZoek();
            zetPlekken(false);
            bewerk = null;
            if (map !== tab.map) {
                const van = tab.map;
                if (onthouden) {
                    tab.terug.push(van);
                    tab.heen.length = 0;
                }
                laatst = [van, ...laatst.filter((p) => p !== van)].slice(0, 3 * MAX_LAATST);
                tab.map = map;
                filter = "all";
                // Terug naar boven: dan is de map waar je uit komt aangewezen.
                const binnen = map === "/" ? "/" : `${map}/`;
                gekozen = van.startsWith(binnen) ? binnen + van.slice(binnen.length).split("/")[0] : null;
            }
            teken();
            lijst.scrollTop = 0;
            if (gekozen) rijen.inZicht(gekozen);
        }
        function stap(uit, naar) {
            let doel = tab[uit].pop();
            while (doel && (!fs.isDir(doel) || doel === tab.map)) doel = tab[uit].pop();
            if (!doel) return teken();
            tab[naar].push(tab.map);
            return ga(doel, false);
        }
        function open(k) {
            if (k.type !== "dir") return ctx.openPad(k.path);
            ga(k.path);
            return naarRij();
        }
        function wijsAan(p) {
            kies(p);
            rijen.inZicht(p);
            rijen.focus(p);
        }

        function naarTab(t) {
            tab = t;
            filter = "all";
            gekozen = bewerk = null;
            stopZoek();
            teken();
            lijst.scrollTop = 0;
        }
        function nieuweTab(map) {
            if (tabs.length >= MAX_TABS) return meld(`Files can have ${MAX_TABS} folders open. Close one first.`);
            tabs.push({ map, terug: [], heen: [] });
            return naarTab(tabs[tabs.length - 1]);
        }
        function sluitTab(t) {
            const i = tabs.indexOf(t);
            tabs.splice(i, 1);
            if (t === tab) naarTab(tabs[Math.min(i, tabs.length - 1)]);
            else teken();
        }

        /** Het pad typen in plaats van klikken. Een pad dat niet bestaat geeft een melding; je blijft waar je was. */
        function typPad() {
            const veld = h("input", { type: "text", "aria-label": "Path", value: kort(fs, tab.map), maxlength: "1024", autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go" });
            let bezig = true;
            // Een veld met de focus weghalen geeft nog een `blur`: dan is het al gedaan.
            const klaar = () => {
                if (!bezig) return;
                bezig = false;
                pad.hidden = bTyp.hidden = false;
                vak.remove();
            };
            const vak = h("form", { class: "os-files-typ", novalidate: true, onsubmit: (e) => {
                e.preventDefault();
                const tekst = veld.value.trim();
                const doel = fs.resolve(tab.map, tekst || ".");
                if (!fs.exists(doel)) {
                    meld(`There is nothing at ${tekst.slice(0, 80)}.`);
                    return veld.select();
                }
                klaar();
                return vraag({ pad: doel }) || naarRij();
            } }, veld);
            veld.addEventListener("blur", klaar);
            veld.addEventListener("keydown", (e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                e.stopPropagation();
                klaar();
                bTyp.focus(stil);
            });
            pad.hidden = bTyp.hidden = true;
            padvak.append(vak);
            veld.focus();
            veld.select();
        }

        function zetPlekken(aan) {
            if (el.classList.contains("is-plekken") === aan) return;
            el.classList.toggle("is-plekken", aan);
            bPlekken.setAttribute("aria-expanded", String(aan));
            if (aan) (zij.querySelector("[aria-current]") || zij.querySelector("button")).focus(stil);
        }
        zij.addEventListener("keydown", (e) => {
            if (e.key !== "Escape" || !el.classList.contains("is-plekken")) return;
            e.stopPropagation();
            zetPlekken(false);
            bPlekken.focus(stil);
        });

        /* ---------- zoeken ---------- */
        let typt = 0;
        function zoek(tekst, weer = false) {
            clearTimeout(typt);
            const was = zoekt;
            const q = tekst.trim();
            if (was) was.stop();
            zoekt = null;
            if (!q) return teken();
            bewerk = null;
            const nu = { vraag: q, treffers: weer ? was.treffers : [], meer: weer && was.meer, klaar: weer, bezig: true, wacht: 0 };
            const los = zoekIn(fs, tab.map, q, (k) => past(k, filter), (r) => {
                if (weer && !r.klaar) return;                   // eerst alles, dan pas wisselen: anders springt de lijst
                Object.assign(nu, r, { bezig: !r.klaar });
                teken();
                if (r.klaar && !weer) zeg(telling.textContent);
                if (r.klaar && nu.oud) herzoek();
            });
            nu.stop = () => { los(); clearTimeout(nu.wacht); };
            zoekt = nu;
            return weer || teken();
        }
        /** Er veranderde iets terwijl er treffers staan: zoek het nog eens na, hooguit twee keer per seconde. */
        function herzoek() {
            zoekt.oud = true;
            if (zoekt.bezig || zoekt.wacht) return;
            zoekt.wacht = setTimeout(() => zoek(zoekt.vraag, true), ZOEK_MS);
        }
        function stopZoek() {
            clearTimeout(typt);
            if (zoekt) zoekt.stop();
            zoekt = null;
            zoekveld.value = "";
            el.classList.remove("is-zoekt");
        }
        function wisZoek() {
            stopZoek();
            teken();
            (bZoek.offsetParent ? bZoek : zoekveld).focus(stil);
        }
        zoekveld.addEventListener("input", () => {
            clearTimeout(typt);
            typt = setTimeout(() => zoek(zoekveld.value), zoekveld.value.trim() ? TYP_MS : 0);
        });
        zoekveld.addEventListener("keydown", (e) => {
            if (e.isComposing) return;
            if (e.key === "Escape" && (zoekveld.value || el.classList.contains("is-zoekt"))) {
                e.preventDefault();
                e.stopPropagation();
                wisZoek();
            } else if (e.key === "Enter") {
                e.preventDefault();
                zoek(zoekveld.value);
            } else if (e.key === "ArrowDown") {
                e.preventDefault();
                rijen.focus();
            }
        });

        /* ---------- een naam typen: nieuw of hernoemen, in de lijst zelf ---------- */
        function begin(wat) {
            const map = wat.pad ? mapVan(wat.pad) : tab.map;
            if (zoekt || map !== tab.map) ga(map);
            if (!wat.pad) filter = "all";
            bewerk = { ...wat };
            Object.assign(bewerk, naamRij());
            teken();
            bewerk.veld.focus();
            bewerk.veld.select();
        }
        function naamRij() {
            const { pad: oud, soort: wat } = bewerk;
            const isMap = oud ? fs.isDir(oud) : wat === "map";
            const id = nieuwId("os-fout");
            const fout = h("p", { id, class: "os-fout", role: "alert" });
            const veld = h("input", { type: "text", "aria-label": "Name", "aria-describedby": id, value: oud ? basis(oud) : isMap ? "New folder" : "New file.txt", maxlength: "200", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
            const klaar = () => {
                const naam = veld.value.trim(); // een telefoon zet graag een spatie achter een woord
                const mis = naamFout(fs, tab.map, naam, oud ? basis(oud) : null);
                fout.textContent = mis || "";
                veld.setAttribute("aria-invalid", String(Boolean(mis)));
                if (mis) return veld.focus();
                const doel = plak(tab.map, naam);
                bewerk = null;
                if (oud && doel !== oud) {
                    const r = verplaats(fs, oud, doel);
                    if (!r.ok) meld(`${basis(oud)} was not renamed: ${r.error}.`);
                } else if (!oud) {
                    const r = isMap ? fs.mkdir(doel, { owner: fs.username }) : fs.touch(doel, { owner: fs.username });
                    if (!r.ok) meld(`${naam} was not made: ${r.error}.`);
                }
                teken();
                return wijsAan(doel);
            };
            const stop = () => {
                bewerk = null;
                teken();
                if (oud) naarRij(oud);
                else bNew.focus(stil);
            };
            veld.addEventListener("keydown", (e) => {
                if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
                e.preventDefault();
                if (e.key === "Enter") klaar();
                else stop();
            });
            const vak = h("div", { class: "os-files-typrij" }, icoon(isMap ? "folder" : "file"), h("div", { class: "os-files-naamvak" }, veld, fout),
                h("button", { type: "button", class: "os-knop", onclick: klaar, text: "Save" }), h("button", { type: "button", class: "os-knop", onclick: stop, text: "Cancel" }));
            return { veld, el: vorm === "details" ? h("tr", { class: "is-naam" }, h("td", {}, vak)) : h("li", { class: "is-naam" }, vak) };
        }
        /** Wat bij de VM hoort blijft zoals het is. Met een toets kun je het toch proberen: dan staat er waarom er niets gebeurt. */
        function vanSysteem(k) {
            const is = vast(fs, k.path);
            if (is) meld(`${k.name} belongs to the system.`);
            return is;
        }
        function weg(k) {
            const buur = rijen.buur(k.path);
            const herstel = !vanSysteem(k) && verwijder(fs, k.path);
            if (!herstel) return;
            meld(`Deleted ${k.name}.`, undo(meld, k.name, herstel));
            teken();
            naarRij(buur);
        }

        /* ---------- het voorbeeld ---------- */
        function kies(p) {
            gekozen = rijen.kies(p);
            const k = gekozen && rijen.item(gekozen);
            if (!k) zetGroot(false);
            keus.textContent = k ? `${k.name}, ${omvang(k)}.` : "";
            kijk.teken(k, hier());
        }
        function zetGroot(aan) {
            if (kijkt === aan) return;
            kijkt = aan;
            el.classList.toggle("is-kijk", aan);
            for (const d of el.children) if (d !== kijk.el) d.inert = aan;
        }
        function toonGroot(k) {
            kies(k.path);
            zetGroot(true);
            kijk.dichtknop.focus(stil);
        }
        function sluitGroot() {
            zetGroot(false);
            naarRij(gekozen);
        }
        kijk.el.addEventListener("keydown", (e) => {
            if (e.key !== "Escape" || !kijkt) return;
            e.stopPropagation();
            sluitGroot();
        });

        /* ---------- menu's ---------- */
        function kopieerPad(p) {
            const tekst = kort(fs, p);
            const mis = () => meld(`Your browser did not allow copying. The path is ${tekst}`);
            if (!navigator.clipboard) return mis();
            return navigator.clipboard.writeText(tekst).then(() => meld(`Copied ${tekst}`), mis);
        }
        const inTerminal = (map) => ({ naam: "Open in Terminal", icoon: "terminal", doe: () => ctx.open("terminal", { map }) });
        const nieuw = () => [{ naam: "New folder", icoon: "folderplus", doe: () => begin({ soort: "map" }) }, { naam: "New file", icoon: "fileplus", doe: () => begin({ soort: "bestand" }) }];

        /** Alles wat met dit bestand of deze map kan. Wat hier niets doet, staat er niet tussen. */
        function menuRij(p, bij, opener) {
            const k = rijen.item(p);
            const map = k.type === "dir";
            fly.menu([
                { naam: "Open", icoon: beeld(k), doe: () => open(k) },
                map && Boolean(strook.offsetParent) && { naam: "Open in new tab", icoon: "plus", doe: () => { nieuweTab(p); naarRij(); } },
                map && inTerminal(p),
                /\.py$/i.test(k.name) && { naam: "Run in Terminal", icoon: "play", doe: () => ctx.open("terminal", { script: p }) },
                !map && { naam: "Preview", icoon: "preview", doe: () => toonGroot(k) },
                Boolean(zoekt) && { naam: "Show in folder", icoon: "folder", doe: () => { ga(mapVan(p)); wijsAan(p); } },
                ...(vast(fs, p) ? [] : [null, { naam: "Rename", icoon: "rename", doe: () => begin({ pad: p }) }, { naam: "Delete", icoon: "trash", doe: () => weg(k) }]),
                null,
                { naam: "Copy path", icoon: "copy", doe: () => kopieerPad(p) },
                { naam: "Properties", icoon: "info", doe: () => eigenschappen(ctx, k, rijen.knop(p)) }
            ].filter((x) => x !== false), { bij, opener, label: k.name });
        }
        function menuHier(bij) {
            const opener = rijen.knop() || bNew;
            fly.menu([
                ...(dicht(fs, tab.map) ? [] : [...nieuw(), null]),
                { naam: "Sort by", icoon: "sort", doe: () => menuSort(bij, opener) },
                { naam: "View", icoon: "details", doe: () => menuView(bij, opener) },
                null,
                inTerminal(tab.map),
                { naam: "Properties", icoon: "info", doe: () => eigenschappen(ctx, hier(), opener) }
            ], { bij, opener, label: naamVan(tab.map) });
        }
        function menuNew(bij, opener) { fly.menu(nieuw(), { bij, opener, label: "New" }); }
        function menuSort(bij, opener) {
            const [op, richting] = volgorde.split("-");
            fly.menu([...KOLOMMEN.map(([id, naam]) => ({ naam, aan: id === op, doe: () => zetVolgorde(id === op ? volgorde : `${id}-${RICHTING[id][0][0]}`) })), null,
                ...RICHTING[op].map(([id, naam]) => ({ naam, aan: id === richting, doe: () => zetVolgorde(`${op}-${id}`) }))], { bij, opener, label: "Sort by" });
        }
        function menuView(bij, opener) {
            fly.menu(VORMEN.map(([id, naam]) => ({ naam, aan: id === vorm, doe: () => {
                vorm = id;
                bewerk = null;
                onthoud("files.view", id, VORMEN[0][0]);
                teken();
            } })), { bij, opener, label: "View" });
        }
        function menuFilter(bij, opener) {
            const keuze = ([id, naam]) => ({ naam, aan: id === filter, doe: () => zetFilter(id) });
            fly.menu([...FILTERS.slice(0, 4).map(keuze), null, ...FILTERS.slice(4).map(keuze)], { bij, opener, label: "Filter" });
        }
        function zetVolgorde(v) {
            volgorde = v;
            onthoud("files.sort", v, VOLGORDES[0]);
            teken();
        }
        function zetFilter(f) {
            filter = f;
            if (zoekt) return zoek(zoekt.vraag);
            teken();
            return zeg(telling.textContent);
        }
        menuBij(lijst, (e) => {
            const p = rijen.bij(e.target);
            if (!p && e.target.closest(".is-naam")) return;
            if (!p) return void menuHier({ x: e.clientX, y: e.clientY });
            kies(p);
            // Met de menutoets is er geen plek van een muis: dan hoort het menu bij de naam.
            const r = e.target.getBoundingClientRect();
            const raak = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
            menuRij(p, raak ? { x: e.clientX, y: e.clientY } : rijen.knop(p), rijen.knop(p));
        });

        /* ---------- muis en toetsen in de lijst ---------- */
        lijst.addEventListener("click", (e) => {
            if (e.target.closest(".os-icoonknop, .is-naam, thead")) return;
            const p = rijen.bij(e.target);
            if (!p) kies(null);
            else if (meteen(e) || ctx.schil() === "pocket" || gekozen === p) open(rijen.item(p));
            else {
                kies(p);
                rijen.focus(p);
            }
        });
        /** Spatie opende net het grote voorbeeld; bij het loslaten klikt Firefox anders meteen op de knop die daar de focus kreeg. */
        let losser = false;
        el.addEventListener("keyup", (e) => {
            if (losser && e.key === " ") e.preventDefault();
            losser = false;
        });
        el.addEventListener("keydown", (e) => {
            if (e.target.closest("input, textarea") || e.ctrlKey || e.metaKey || kijkt) return;
            const p = e.target.matches(".os-files-naam") ? rijen.bij(e.target) : null;
            const k = p && rijen.item(p);
            const doe = e.altKey ? { Enter: () => eigenschappen(ctx, k || hier(), k ? rijen.knop(p) : e.target) }[e.key] : {
                Backspace: () => { if (tab.map !== "/") { ga(mapVan(tab.map)); naarRij(); } },
                "/": () => { el.classList.add("is-zoekt"); zoekveld.focus(); },
                ...(zoekt && { Escape: wisZoek }),
                ...(k && {
                    " ": () => { losser = true; toonGroot(k); },
                    F2: () => { if (!vanSysteem(k)) begin({ pad: p }); },
                    Delete: () => weg(k)
                })
            }[e.key];
            const naar = k && !e.altKey && rijen.naar(e.key, p);
            if (!doe && !naar) return;
            e.preventDefault();
            if (doe) return void doe();
            kies(naar);
            rijen.focus(naar, false);
        });

        /* ---------- tekenen ---------- */
        /** Home, Desktop en Documents, en daarna de mappen in de wortel. `users` zit al in Home; System en de wortel zelf staan achteraan. */
        function plekken() {
            const mappen = fs.list("/").filter((k) => k.type === "dir" && k.name !== "users").sort((a, b) => (a.name === "system") - (b.name === "system"));
            let zelf = 0;
            const wortel = mappen.filter((k) => k.node.owner === "system" || (zelf += 1) <= MAX_PLEKKEN);
            const over = mappen.length - wortel.length;
            const eigen = [["Home", "home", fs.homePath], ["Desktop", "desktop", fs.desktopPath], ["Documents", "folder", plak(fs.homePath, "Documents")]].filter(([, , doel]) => fs.isDir(doel));
            const vm = [...wortel.map((k) => [k.name.charAt(0).toUpperCase() + k.name.slice(1), Object.hasOwn(WORTEL, k.name) ? WORTEL[k.name] : "folder", k.path]), ["Bucky VM", "files", "/"]];
            const vaste = new Set([...eigen, ...vm].map(([, , doel]) => doel));
            const net = laatst.filter((p) => p !== tab.map && !vaste.has(p) && fs.isDir(p)).slice(0, MAX_LAATST).map((p) => [basis(p), "folder", p]);
            return [["Recent", net, "is-smal"], ["Quick access", eigen], ["This VM", vm, "", over > 0 && `and ${over} more in Bucky VM`]].filter(([, rij]) => rij.length);
        }
        function kruimels() {
            const thuis = tab.map === fs.homePath || tab.map.startsWith(`${fs.homePath}/`);
            const delen = [[thuis ? "Home" : "Bucky VM", thuis ? fs.homePath : "/"]];
            let p = delen[0][1];
            for (const d of tab.map.slice(p.length).split("/").filter(Boolean)) {
                p = plak(p, d);
                delen.push([d, p]);
            }
            return delen;
        }
        const leeg = () => {
            if (zoekt && !zoekt.klaar) return h("p", { class: "os-leeg", text: "Searching…" });
            const [kop, sub] = zoekt ? [`Nothing found for "${zoekt.vraag}".`, `Files looked in ${naamVan(tab.map)} and everything below it.`]
                : filter !== "all" ? ["Nothing here matches this filter."] : ["This folder is empty.", "Give it time."];
            return h("div", { class: "os-leeg" }, h("p", { text: kop }), sub && h("p", { class: "os-stiltekst", text: sub }),
                filter !== "all" && h("button", { type: "button", class: "os-knop", text: "Show everything", onclick: () => { zetFilter("all"); naarRij(); } }));
        };

        function teken() {
            const had = document.activeElement;
            if (!fs.isDir(tab.map)) {
                tab.map = fs.homePath;
                stopZoek();
                bewerk = null;
            }
            const map = tab.map;
            deel(strook, JSON.stringify([tabs.map((t) => t.map), tabs.indexOf(tab)]), () => [h("ul", {}, tabs.map((t) => h("li", { class: t === tab ? "is-hier" : null },
                h("button", { type: "button", "aria-current": t === tab ? "page" : null, onclick: () => naarTab(t) }, icoon("folder"), h("span", { text: naamVan(t.map) })),
                tabs.length > 1 && h("button", { type: "button", class: "os-icoonknop", "aria-label": `Close ${naamVan(t.map)}`, title: "Close", onclick: () => sluitTab(t) }, icoon("close"))))),
            knop("New tab", "plus", () => nieuweTab(tab.map))]);
            deel(pad, map, () => kruimels().flatMap(([naam, doel], i, alle) => [i > 0 && icoon("chevron"), h("button", { type: "button", "aria-current": i === alle.length - 1 ? "location" : null, onclick: () => ga(doel), text: naam })].filter(Boolean)));
            pad.scrollLeft = pad.scrollWidth;
            const groepen = plekken();
            deel(zij, JSON.stringify([map, groepen]), () => groepen.map(([kop, rij, klasse, rest]) => h("div", { class: klasse }, h("h3", { text: kop }),
                h("ul", {}, rij.map(([naam, ic, doel]) => h("li", {}, h("button", { type: "button", "aria-current": doel === map ? "true" : null, onclick: () => ga(doel) }, icoon(ic), h("span", { text: naam }))))),
                rest && h("p", { class: "os-stiltekst", text: rest }))));
            bBack.disabled = !tab.terug.length;
            bNext.disabled = !tab.heen.length;
            bUp.disabled = map === "/";
            bNew.disabled = dicht(fs, map);
            // Bij het zoeken staat het beste bovenaan: dan valt er niets te sorteren.
            bSort.disabled = bView.disabled = Boolean(zoekt);
            const op = KOLOMMEN.find(([id]) => volgorde.startsWith(id))[1];
            const [, vormNaam, vormIcoon] = VORMEN.find(([id]) => id === vorm);
            const filterNaam = FILTERS.find(([id]) => id === filter)[1];
            zetKies(bSort, op, `Sort by ${op}`);
            zetKies(bView, vormNaam, `View: ${vormNaam}`);
            bView.firstChild.replaceWith(icoon(vormIcoon));
            zetKies(bFilter, filterNaam, `Filter: ${filterNaam}`);
            bFilter.classList.toggle("is-aan", filter !== "all");
            bPaneel.setAttribute("aria-pressed", String(paneel));
            el.classList.toggle("is-zonder", !paneel);
            bWis.classList.toggle("is-leeg", !zoekveld.value);

            const alles = fs.list(map);
            const items = zoekt ? zoekt.treffers.filter((k) => fs.exists(k.path)) : ordenen(alles.filter((k) => past(k, filter)), volgorde);
            rijen.toon({ items, als: zoekt ? "zoek" : vorm, volgorde, naam: zoekt ? `Results for ${zoekt.vraag}` : naamVan(map), q: zoekt ? zoekt.vraag : "", typ: bewerk, leeg });
            const n = items.length;
            telling.textContent = !zoekt ? (filter === "all" ? `${aantal(n)}.` : `${n} of ${aantal(alles.length)}.`)
                : !zoekt.klaar ? "Searching…" : zoekt.meer ? `The first ${MAX_TREFFERS} results.` : `${n} ${n === 1 ? "result" : "results"}.`;
            ctx.titel("Files", map === fs.homePath ? "" : naamVan(map));
            kies(gekozen);
            // Een knop die onder je vingers uitgaat (Previous folder, bij de eerste) geeft de focus aan de lijst.
            if (had && had.disabled && el.contains(had)) naarRij();
        }

        let klok = 0;
        let laatstGetekend = 0;
        const opFs = ({ path, parentPath }) => {
            const map = tab.map;
            if (!(parentPath === "/" || path === map || path.startsWith(map === "/" ? "/" : `${map}/`) || map.startsWith(`${path}/`))) return;
            if (zoekt) herzoek();
            if (klok) return;
            const straks = () => {
                if (!klok) return;      // het venster ging intussen dicht
                klok = 0;
                laatstGetekend = performance.now();
                teken();
            };
            // De eerste wijziging staat er meteen, de rest hooguit een paar keer per seconde.
            const over = laatstGetekend + TEKEN_MS - performance.now();
            klok = over > 0 ? setTimeout(straks, over) : -1;
            if (klok < 0) queueMicrotask(straks);
        };
        const los = ["fs:node-created", "fs:node-updated", "fs:node-deleted"].map((s) => bus.on(s, opFs));
        // Of iets bewaard is, staat bij het voorbeeld.
        los.push(opslag.bij(() => { if (fs.isDir(tab.map)) kijk.teken(gekozen && rijen.item(gekozen), hier()); }));

        /** Een map openen, of een bestand aanwijzen in zijn map. */
        function vraag({ pad: doel }) {
            if (!doel || !fs.exists(doel)) return false;
            const p = fs.normalize(doel);
            if (fs.isDir(p)) return void ga(p);
            ga(mapVan(p));
            wijsAan(p);
            return true;
        }
        // Een venster dat even weg is, is nul breed: dan blijft het zoals het was.
        const meter = new ResizeObserver(() => { if (el.clientWidth) el.classList.toggle("is-nauw", ctx.schil() === "pocket" || el.clientWidth <= SMAL); });
        meter.observe(el);
        teken();
        vraag(ctx.vraag);
        return {
            el,
            vraag,
            stop() {
                meter.disconnect();
                clearTimeout(klok);
                klok = 0;
                stopZoek();
                rijen.stop();
                los.forEach((f) => f());
            }
        };
    }
};
