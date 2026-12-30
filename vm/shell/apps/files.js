/**
 * Files: de mappen en bestanden van deze sessie, met de prullenbak.
 *
 * Boven staan de open mappen, het pad en het zoekveld, daaronder wat je met een map of met de gekozen rijen kunt doen. Links de plekken, in het
 * midden de rijen (files/rijen.js), rechts het voorbeeld (files/kijk.js). Met de muis kiest de eerste klik en opent de tweede; met Enter of een
 * vinger opent het meteen. Meer rijen kies je met Ctrl, met Shift of met de knop Select. Wat met rechts klikken, vasthouden of slepen kan, zit
 * ook in een knop. Wat er dan gebeurt staat in handelingen.js, zodat Terminal hetzelfde doet.
 *
 * In een smal venster (een telefoon, een half tabletscherm) is er geen plek voor tabs. De plekken zitten dan onder een knop, met de mappen waar je
 * net was erbij.
 */
import { basis, dicht, kort, mapNaam, mapVan, naamFout, plak, vast } from "../bestanden.js";
import { h, menuBij, meteen, nieuwId } from "../dom.js";
import { kiesMap, vraagZeker } from "../files/kiezer.js";
import { bakUitleg, eigenschappen, maakKijk } from "../files/kijk.js";
import { aantal, maakRijen, omvang } from "../files/rijen.js";
import { maakSelectie } from "../files/selectie.js";
import { maakSlepen } from "../files/slepen.js";
import { BAK, BAK_KOLOMMEN, FILTERS, KOLOMMEN, RICHTING, VOLGORDES, VORMEN, beeld, ordenen, past, uitBak, volgende } from "../files/soorten.js";
import { MAX_TREFFERS, zoekIn } from "../files/zoeken.js";
import { icoon } from "../icons.js";
import { grootte, opslagRegel, tel } from "../status.js";
import { MAX_PINS } from "../vastgezet.js";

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
const NIETS = "Nothing selected.";
const stil = { preventScroll: true };

export const filesApp = {
    id: "files",
    naam: "Files",
    icoon: "files",
    maat: [1040, 700],
    vast: true,
    uitleg: "Browse, search, preview, move and delete your files.",
    maak(ctx) {
        const { fs, bak, doen, verslag, bus, meld, zeg, fly, opslag, pins } = ctx;
        const voorkeur = (sleutel, mag) => (mag.includes(opslag.waarde(sleutel)) ? opslag.waarde(sleutel) : mag[0]);
        const onthoud = (sleutel, waarde, standaard) => opslag.opApparaat(sleutel, waarde === standaard ? undefined : waarde);
        let vorm = voorkeur("files.view", VORMEN.map(([id]) => id));
        let volgorde = voorkeur("files.sort", VOLGORDES);
        /** De prullenbak heeft een eigen volgorde: het laatst weggegooide staat vooraan. */
        let bakVolgorde = "modified-desc";
        let paneel = opslag.waarde("files.preview") !== false;
        const tabs = [{ map: fs.homePath, terug: [], heen: [] }];
        let tab = tabs[0];
        /** De mappen waar je was, de laatste vooraan. */
        let laatst = [];
        let filter = "all";
        const sel = maakSelectie();
        /** De knop Select staat aan: elke klik of tik kiest er een bij of haalt er een af, en elke rij heeft een vinkje. */
        let kiest = false;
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
        /** Een knop voor wat er gekozen is. `klasse` zegt waar hij thuishoort: in een map of in de prullenbak, en in een smal venster wanneer. */
        const doeknop = (naam, ic, toetsen, klasse, doe, tekst) => h("button", { type: "button", class: `os-files-doe ${klasse}`, "aria-label": naam, title: toetsen ? `${naam} (${toetsen})` : naam, onclick: (e) => doe(gekozen(), e.currentTarget) },
            icoon(ic), tekst && h("span", { text: tekst }));

        /* ---------- wat er staat ---------- */
        const strook = h("nav", { class: "os-files-strook", "aria-label": "Open folders" });
        const bBack = knop("Previous folder", "back", () => stap("terug", "heen"));
        const bNext = knop("Next folder", "forward", () => stap("heen", "terug"));
        const bUp = knop("Parent folder", "up", omhoog);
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
        const bCut = doeknop("Cut", "cut", "Ctrl+X", "is-map-knop is-keuze", (ks) => pak(ks, true));
        const bCopy = doeknop("Copy", "copy", "Ctrl+C", "is-map-knop is-keuze", (ks) => pak(ks, false));
        const bPaste = doeknop("Paste", "paste", "Ctrl+V", "is-map-knop is-plak", () => plakIn(tab.map));
        const bRename = doeknop("Rename", "rename", "F2", "is-map-knop", ([k]) => begin({ pad: k.path }));
        const bMove = doeknop("Move to...", "moveto", "", "is-map-knop is-keuze", naarMap);
        const bTrash = doeknop("Move to Trash", "trash", "Delete", "is-map-knop is-keuze", weg);
        const bUndo = doeknop("Undo", "undo", "Ctrl+Z", "is-map-knop", draaiTerug);
        const bRestore = doeknop("Restore", "undo", "", "is-bak-knop is-keuze", herstel, "Restore");
        const bErase = doeknop("Delete permanently", "trash", "Delete", "is-bak-knop is-keuze", wis, "Delete");
        const bEmpty = doeknop("Empty Trash", "trash", "", "is-bak-knop is-altijd", (_ks, b) => wis(inhoud(), b, true), "Empty");
        const bAlles = h("button", { type: "button", class: "os-files-doe is-alles", "aria-label": "Select all", title: "Select all (Ctrl+A)", onclick: kiesAlles }, h("span", { text: "All" }));
        const bKies = doeknop("Select", "select", "", "is-altijd", () => zetKiezen(!kiest));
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
        const kijk = maakKijk(ctx, { open: (k) => (k.type === "dir" || /\.link$/i.test(k.name) ? open(k) : inEditor(k)), herstel: (k) => herstel([k]), sluit: sluitGroot });
        const rijen = maakRijen({ fs, lijst, sorteer: (op) => zetVolgorde(volgende(nuVolgorde(), op)),
            meer: (p, b) => {
                sel.kies(p);
                toonKeuze();
                menuKeuze(b, b);
            },
            vink: (p) => {
                sel.wissel(p);
                toonKeuze(true);
            } });
        const el = h("div", { class: "os-files" }, strook, h("div", { class: "os-files-balk" }, bBack, bNext, bUp, padvak, zoekvak, bPlekken, bZoek),
            h("div", { class: "os-files-tools", role: "group", "aria-label": "Folder tools" }, bNew, bCut, bCopy, bPaste, bRename, bMove, bTrash, bUndo, bRestore, bErase, bEmpty,
                h("span", { class: "os-rek" }), bAlles, bKies, bSort, bView, bFilter, bPaneel), zij, lijst, voet, kijk.el);
        zetKies(bNew, "New");
        bKies.setAttribute("aria-pressed", "false");

        const inBak = () => tab.map === BAK;
        const bestaat = (map) => map === BAK || fs.isDir(map);
        const naamVan = (map) => (map === BAK ? "Trash" : mapNaam(fs, map));
        /** Hier kan niets bij: de map is alleen om te lezen, of het is de prullenbak. */
        const slot = () => inBak() || dicht(fs, tab.map);
        const nuVolgorde = () => (inBak() ? bakVolgorde : volgorde);
        /** Wat er in deze map staat, of in de prullenbak. */
        const inhoud = () => (inBak() ? bak.lijst().map((d) => uitBak(fs, d)) : fs.list(tab.map));
        /** De map waar je in staat, in de vorm van een rij. */
        const hier = () => ({ name: naamVan(tab.map), type: "dir", path: tab.map, node: inBak() ? { type: "dir", modifiedAt: 0, children: Object.fromEntries(bak.lijst().map((d) => [d.id, d.knoop])) } : fs.get(tab.map) });
        /** Waar een knop, een toets of het menu over gaat: de gekozen rijen, van boven naar beneden. */
        const gekozen = () => rijen.volgorde().filter(sel.heeft).map(rijen.item);
        const samen = (ks) => (ks.length === 1 ? ks[0].name : aantal(ks.length));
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
            const map = naar === BAK ? BAK : fs.normalize(naar);
            if (!bestaat(map)) return;
            stopZoek();
            zetPlekken(false);
            bewerk = null;
            if (map !== tab.map) {
                kiest = false;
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
                sel.kies(van.startsWith(binnen) ? binnen + van.slice(binnen.length).split("/")[0] : null);
            }
            teken();
            lijst.scrollTop = 0;
            if (sel.enige()) rijen.inZicht(sel.enige());
        }
        function omhoog() { if (!inBak()) ga(mapVan(tab.map)); }
        function stap(uit, naar) {
            let doel = tab[uit].pop();
            while (doel && (!bestaat(doel) || doel === tab.map)) doel = tab[uit].pop();
            if (!doel) return teken();
            tab[naar].push(tab.map);
            return ga(doel, false);
        }
        /** Zet Settings dit soort bestand op Files, dan is openen hier het voorbeeld in het groot. */
        const hierTonen = (k) => k.type !== "dir" && !/\.link$/i.test(k.name) && ctx.opentIn(k.path) === "files";
        const inEditor = (k) => ctx.open("buckycode", { pad: k.path });
        /** Uit de prullenbak opent niets: je kijkt ernaar, en je zet het terug als je het nodig hebt. */
        function open(k) {
            if (inBak() || hierTonen(k)) return toonGroot(k);
            if (k.type !== "dir") return ctx.openPad(k.path);
            ga(k.path);
            return naarRij();
        }
        function wijsAan(...paden) {
            sel.alles(paden);
            toonKeuze();
            rijen.inZicht(paden[0]);
            rijen.focus(paden[0]);
        }

        function naarTab(t) {
            tab = t;
            filter = "all";
            bewerk = null;
            kiest = false;
            sel.kies(null);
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
            const veld = h("input", { type: "text", "aria-label": "Path", value: kort(fs, inBak() ? fs.homePath : tab.map), maxlength: "1024", autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go" });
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
                const doel = fs.resolve(inBak() ? fs.homePath : tab.map, tekst || ".");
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
                let doel = plak(tab.map, naam);
                bewerk = null;
                if (oud && doel !== oud) {
                    if (!verslag.zeg("renamed", doen.hernoem(oud, doel), weerHier)) doel = oud;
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

        /* ---------- wat je met de gekozen rijen doet ---------- */
        /** Wat bij de VM hoort blijft zoals het is. Met een toets kun je het toch proberen: dan staat er waarom er niets gebeurt. */
        function vanSysteem(ks) {
            const k = ks.find((x) => vast(fs, x.path));
            if (k) meld(`${k.name} belongs to the system.`);
            return Boolean(k);
        }
        const paden = (ks) => ks.map((k) => k.path);
        /** Teken opnieuw en ga verder bij wat er nu staat: wat hier net neerkwam, anders wat gekozen blijft (`houd`), en anders bij rij `buur`. */
        function verder(buur, klaar = [], houd = []) {
            const nieuw = klaar.map((k) => k.pad).filter((p) => p && mapVan(p) === tab.map);
            kiest = false;
            if (zoekt && nieuw.length) stopZoek();
            sel.kies(null);
            teken();
            const staat = (nieuw.length ? nieuw : houd).filter(rijen.item);
            if (staat.length) wijsAan(...staat);
            else naarRij(buur);
        }
        /** Undo, ook in een melding. Sta je intussen in een ander venster, dan blijf je daar. */
        const weerHier = (klaar) => { if (el.closest(".os-win.is-actief")) verder(undefined, klaar); };
        function weg(ks) {
            if (!ks.length || vanSysteem(ks)) return;
            const buur = rijen.buur(paden(ks));
            if (verslag.zeg("trashed", doen.weg(paden(ks)), weerHier)) verder(buur);
        }
        /** Kan dit daarheen? Een map gaat niet in zichzelf, en wat er al staat hoeft niet. */
        const mag = (ps, map, kopie) => !dicht(fs, map) && !ps.some((p) => map === p || map.startsWith(`${p}/`)) && (kopie || ps.some((p) => mapVan(p) !== map));
        function verhuis(ps, map, kopie = false) {
            const buur = rijen.buur(ps.filter(rijen.item));
            const r = kopie ? doen.kopieer(ps, map) : doen.verplaats(ps, map);
            if (verslag.zeg(kopie ? "copied" : "moved", r, weerHier)) verder(buur, r.klaar, kopie ? ps : []);
        }
        function naarMap(ks, opener) {
            if (!ks.length || vanSysteem(ks)) return;
            kiesMap(ctx, { kop: `Move ${samen(ks)} to`, mag: (map) => mag(paden(ks), map), opener, doe: (map) => verhuis(paden(ks), map) });
        }
        /** Knippen of kopieren. Er verandert nog niets: dat komt bij het plakken. */
        function pak(ks, knip) {
            if (!ks.length || (knip && vanSysteem(ks))) return;
            doen.onthoudVoorPlakken(paden(ks), knip);
            const een = ks.length === 1;
            meld(knip ? `${samen(ks)} ${een ? "moves" : "move"} when you paste ${een ? "it" : "them"}.` : `${samen(ks)} ${een ? "is" : "are"} ready to paste.`);
            kiest = false;
            teken();
        }
        function plakIn(map) {
            const klem = doen.klembord();
            const r = doen.plak(map);
            if (verslag.zeg(klem && klem.knip ? "moved" : "copied", r, weerHier)) verder(map === tab.map ? undefined : map, r.klaar);
        }
        function draaiTerug() {
            const stap = doen.laatste();
            if (stap) verslag.terug(stap, weerHier);
            else meld("Nothing to undo.");
        }
        function herstel(ks) {
            if (!ks.length) return;
            const buur = rijen.buur(paden(ks));
            if (verslag.zeg("back", doen.terug(ks.map((k) => k.id)))) verder(buur);
        }
        /** Voorgoed, dus eerst de vraag. */
        function wis(ks, opener, alles = false) {
            if (!ks.length) return;
            const buur = rijen.buur(paden(ks).filter(rijen.item));
            vraagZeker(ctx, { kop: alles ? "Empty the Trash?" : "Delete permanently?", ja: alles ? "Empty Trash" : "Delete", opener,
                tekst: `${samen(ks)} ${ks.length === 1 ? "is" : "are"} gone for good after this. There is no way back.`,
                doe: () => {
                    doen.wis(ks.map((k) => k.id));
                    meld(alles ? "The Trash is empty." : `Deleted ${samen(ks)} for good.`);
                    verder(buur);
                } });
        }
        function zetKiezen(aan) {
            kiest = aan;
            if (!aan) sel.kies(null);
            teken();
        }
        function kiesAlles() {
            sel.alles(rijen.volgorde());
            toonKeuze(true);
        }

        /* ---------- wat er gekozen is, en het voorbeeld ervan ---------- */
        function kies(p) {
            sel.kies(p);
            toonKeuze();
        }
        /** Zet de keuze op het scherm: in de rijen, de knoppen, het voorbeeld en onderaan. Met `hardop` hoort een schermlezer hoeveel het er zijn. */
        function toonKeuze(hardop = false) {
            sel.zeef((p) => Boolean(rijen.item(p)));
            rijen.kies(sel.paden(), sel.laatst());
            const ks = gekozen();
            if (ks.length !== 1) zetGroot(false);
            keus.textContent = ks.length === 1 ? `${ks[0].name}, ${omvang(ks[0])}.` : ks.length ? `${ks.length} selected, ${grootte(tel(...ks.map((k) => k.node)).tekens)}.` : kiest ? NIETS : "";
            kijk.teken(ks, hier());
            const vrij = ks.length > 0 && !inBak() && !ks.some((k) => vast(fs, k.path));
            bCut.disabled = bMove.disabled = bTrash.disabled = !vrij;
            bRename.disabled = !vrij || ks.length > 1;
            bCopy.disabled = bRestore.disabled = bErase.disabled = !ks.length;
            bPaste.disabled = !doen.klembord() || slot();
            bUndo.disabled = !doen.laatste();
            bEmpty.disabled = !bak.lijst().length;
            if (hardop) zeg(keus.textContent || NIETS);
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
            naarRij(sel.laatst());
        }
        kijk.el.addEventListener("keydown", (e) => {
            if (e.key !== "Escape" || !kijkt) return;
            e.stopPropagation();
            sluitGroot();
        });

        /* ---------- menu's ---------- */
        function kopieerPad(p) {
            const tekst = kort(fs, p);
            ctx.kopieer(tekst, { gelukt: `Copied ${tekst}`, mislukt: `Your browser did not allow copying. The path is ${tekst}` });
        }
        const inTerminal = (map) => ({ naam: "Open in Terminal", icoon: "terminal", doe: () => ctx.open("terminal", { map }) });
        const nieuw = () => [{ naam: "New folder", icoon: "folderplus", doe: () => begin({ soort: "map" }) }, { naam: "New file", icoon: "fileplus", doe: () => begin({ soort: "bestand" }) }];

        /** Een map vastzetten in de zijbalk, of weer los. Wat er al vast in staat, hoeft dat niet. */
        function vastknop(p, daarna) {
            const los = pins.lijst().includes(p);
            if (!los && vastePlekken().flatMap(([, rij]) => rij).some(([, , doel]) => doel === p)) return false;
            return { naam: los ? "Unpin from sidebar" : "Pin to sidebar", icoon: "pin", doe: () => {
                if (!pins.zet(p, !los)) return void meld(`You can pin ${MAX_PINS} folders at most.`);
                teken();
                daarna();
                return zeg(`${naamVan(p)} is ${los ? "no longer pinned" : "pinned to the sidebar"}.`);
            } };
        }

        /** Alles wat met de gekozen rijen kan. Wat hier niets doet, staat er niet tussen. */
        function menuKeuze(bij, opener) {
            const ks = gekozen();
            const [k] = ks;
            const een = ks.length === 1;
            const map = een && k.type === "dir";
            const vrij = !ks.some((x) => vast(fs, x.path));
            const doe = (naam, ic, actie) => ({ naam, icoon: ic, doe: actie });
            const eigen = een && doe("Properties", "info", () => eigenschappen(ctx, k, rijen.knop(k.path)));
            const items = inBak() ? [
                doe("Restore", "undo", () => herstel(ks)),
                een && doe("Preview", "preview", () => toonGroot(k)),
                doe("Delete permanently", "trash", () => wis(ks, rijen.knop(k.path))),
                een && null, eigen
            ] : [
                een && doe("Open", beeld(k), () => open(k)),
                een && hierTonen(k) && doe("Edit in BuckyCode", "buckycode", () => inEditor(k)),
                map && Boolean(strook.offsetParent) && doe("Open in new tab", "plus", () => { nieuweTab(k.path); naarRij(); }),
                map && inTerminal(k.path),
                map && vastknop(k.path, () => naarRij(k.path)),
                een && /\.py$/i.test(k.name) && doe("Run in Terminal", "play", () => ctx.open("terminal", { script: k.path })),
                een && !map && doe("Preview", "preview", () => toonGroot(k)),
                een && Boolean(zoekt) && doe("Show in folder", "folder", () => { ga(mapVan(k.path)); wijsAan(k.path); }),
                een && null,
                vrij && doe("Cut", "cut", () => pak(ks, true)),
                doe("Copy", "copy", () => pak(ks, false)),
                map && Boolean(doen.klembord()) && !dicht(fs, k.path) && doe("Paste into", "paste", () => plakIn(k.path)),
                vrij && een && doe("Rename", "rename", () => begin({ pad: k.path })),
                vrij && doe("Move to...", "moveto", () => naarMap(ks, rijen.knop(k.path))),
                vrij && doe("Move to Trash", "trash", () => weg(ks)),
                een && null,
                een && doe("Copy path", "copy", () => kopieerPad(k.path)),
                eigen
            ];
            fly.menu(items.filter((x) => x !== false), { bij, opener, label: samen(ks) });
        }
        function menuHier(bij) {
            const opener = rijen.knop() || bNew;
            const plakbaar = !slot() && Boolean(doen.klembord()) && { naam: "Paste", icoon: "paste", doe: () => plakIn(tab.map) };
            fly.menu([
                ...(slot() ? [] : nieuw()),
                plakbaar,
                Boolean(doen.laatste()) && !inBak() && { naam: "Undo", icoon: "undo", doe: draaiTerug },
                !slot() && null,
                { naam: "Sort by", icoon: "sort", doe: () => menuSort(bij, opener) },
                { naam: "View", icoon: "details", doe: () => menuView(bij, opener) },
                rijen.volgorde().length > 0 && { naam: "Select all", icoon: "select", doe: kiesAlles },
                null,
                inBak() ? Boolean(bak.lijst().length) && { naam: "Empty Trash", icoon: "trash", doe: () => wis(inhoud(), opener, true) } : inTerminal(tab.map),
                !inBak() && { naam: "Properties", icoon: "info", doe: () => eigenschappen(ctx, hier(), opener) }
            ].filter((x) => x !== false), { bij, opener, label: naamVan(tab.map) });
        }
        function menuNew(bij, opener) { fly.menu(nieuw(), { bij, opener, label: "New" }); }
        function menuSort(bij, opener) {
            const nu = nuVolgorde();
            const [op, richting] = nu.split("-");
            fly.menu([...(inBak() ? BAK_KOLOMMEN : KOLOMMEN).map(([id, naam]) => ({ naam, aan: id === op, doe: () => zetVolgorde(id === op ? nu : `${id}-${RICHTING[id][0][0]}`) })), null,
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
            if (inBak()) bakVolgorde = v;
            else {
                volgorde = v;
                onthoud("files.sort", v, VOLGORDES[0]);
            }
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
            if (!sel.heeft(p)) kies(p);
            // Met de menutoets is er geen plek van een muis: dan hoort het menu bij de naam.
            const r = e.target.getBoundingClientRect();
            const raak = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
            menuKeuze(raak ? { x: e.clientX, y: e.clientY } : rijen.knop(p), rijen.knop(p));
        });

        menuBij(zij, (e) => {
            const b = e.target.closest(".is-pins [data-doel]");
            if (!b) return;
            const p = b.dataset.doel;
            fly.menu([
                { naam: "Open", icoon: "folder", doe: () => ga(p) },
                Boolean(strook.offsetParent) && { naam: "Open in new tab", icoon: "plus", doe: () => { nieuweTab(p); naarRij(); } },
                vastknop(p, () => naarRij())
            ].filter(Boolean), { bij: b, opener: b, label: naamVan(p) });
        });

        /* ---------- muis en toetsen in de lijst ---------- */
        lijst.addEventListener("click", (e) => {
            if (e.target.closest(".os-icoonknop, .os-vink, .is-naam, thead")) return;
            const p = rijen.bij(e.target);
            if (!p) return void (kiest || kies(null));
            const erbij = e.ctrlKey || e.metaKey;
            if (e.shiftKey && !kiest) sel.reeks(rijen.volgorde(), p, erbij);
            else if (erbij || kiest) sel.wissel(p);
            else if (meteen(e) || ctx.schil() === "pocket" || sel.enige() === p) return void open(rijen.item(p));
            else sel.kies(p);
            toonKeuze(e.shiftKey || erbij || kiest);
            rijen.focus(p);
        });
        // Met Shift erbij kiest de browser anders ook tekst.
        lijst.addEventListener("mousedown", (e) => { if (e.shiftKey && rijen.bij(e.target)) e.preventDefault(); });
        /** Spatie opende net het grote voorbeeld; bij het loslaten klikt Firefox anders meteen op de knop die daar de focus kreeg. */
        let losser = false;
        el.addEventListener("keyup", (e) => {
            if (losser && e.key === " ") e.preventDefault();
            losser = false;
        });
        /** Met een pijltje kies je de rij waar je heen gaat. Met Shift komt die erbij, en met Ctrl gaat alleen de focus. */
        function loop(e, van, naar) {
            if (e.shiftKey) {
                if (!sel.aantal()) sel.kies(van);
                sel.reeks(rijen.volgorde(), naar);
            } else if (!e.ctrlKey && !e.metaKey) sel.kies(naar);
            toonKeuze(e.shiftKey);
            rijen.focus(naar, false);
        }
        function stopKiezen(p) {
            zetKiezen(false);
            naarRij(p);
        }
        el.addEventListener("keydown", (e) => {
            const vinkje = e.target.matches(".os-files-vink input");
            if ((e.target.closest("input, textarea") && !vinkje) || kijkt) return;
            const p = vinkje || e.target.matches(".os-files-naam") ? rijen.bij(e.target) : null;
            const k = p && rijen.item(p);
            // Waar een toets over gaat: wat er gekozen is, en anders de rij waar je op staat.
            const ks = sel.aantal() || !k ? gekozen() : [k];
            const mod = e.ctrlKey || e.metaKey;
            const eigen = ks.length === 1 ? ks[0] : hier();
            const lezen = kijk.el.contains(e.target);      // in het voorbeeld kies en kopieer je gewone tekst
            const doe = e.altKey ? !mod && { Enter: () => { if (ks.length < 2 && eigen.path !== BAK) eigenschappen(ctx, eigen, k ? rijen.knop(p) : e.target); } }[e.key]
                : mod ? !lezen && {
                    a: () => kiesAlles(),
                    c: String(window.getSelection()) ? undefined : () => pak(inBak() ? [] : ks, false),
                    x: () => pak(inBak() ? [] : ks, true),
                    v: () => { if (!inBak()) plakIn(tab.map); },
                    z: e.shiftKey ? undefined : () => draaiTerug(),
                    backspace: e.metaKey ? () => (inBak() ? wis(ks, e.target) : weg(ks)) : undefined,
                    " ": k && (() => { sel.wissel(p); toonKeuze(true); })
                }[e.key.toLowerCase()] : {
                    Backspace: () => { if (tab.map !== "/" && !inBak()) { omhoog(); naarRij(); } },
                    "/": inBak() ? undefined : () => { el.classList.add("is-zoekt"); zoekveld.focus(); },
                    ...(!lezen && { Delete: () => (inBak() ? wis(ks, e.target) : weg(ks)) }),
                    ...(kiest || sel.aantal() > 1 ? { Escape: () => stopKiezen(p) } : zoekt && { Escape: wisZoek }),
                    ...(k && {
                        " ": vinkje ? undefined : kiest ? () => { sel.wissel(p); toonKeuze(true); } : () => { losser = true; toonGroot(k); },
                        F2: () => { if (!inBak() && ks.length === 1 && !vanSysteem(ks)) begin({ pad: ks[0].path }); }
                    })
                }[e.key];
            const naar = !e.altKey && k && rijen.naar(e.key, p);
            if (!doe && !naar) return;
            e.preventDefault();
            if (doe) doe();
            else loop(e, p, naar);
        });
        const slepen = maakSlepen({
            el, lijst, bij: rijen.bij,
            begin(p) {
                if (!rijen.item(p) || bewerk) return null;
                if (!sel.heeft(p)) kies(p);
                return samen(gekozen());
            },
            doel(plek, kopie) {
                const ks = gekozen();
                const rij = rijen.bij(plek);
                const knopje = plek.closest("[data-doel]");
                const map = rij ? !inBak() && rijen.item(rij)?.type === "dir" && rij : knopje && knopje.dataset.doel;
                if (!map || !ks.length) return null;
                const vrij = !ks.some((k) => vast(fs, k.path));
                const wat = rij ? plek.closest("[data-rij]") : knopje;
                if (map === BAK) return !inBak() && vrij && !kopie ? { el: wat, naam: "Trash", doe: () => weg(ks) } : null;
                // Uit de prullenbak gaat alles terug naar waar het stond. Een andere map kan daarna.
                if (inBak() || !mag(paden(ks), map, kopie) || !(vrij || kopie)) return null;
                return { el: wat, naam: naamVan(map), doe: (alsKopie) => verhuis(paden(ks), map, alsKopie) };
            }
        });

        /* ---------- tekenen ---------- */
        /** Home, Desktop, Documents en de prullenbak, en daarna de mappen in de wortel. `users` zit al in Home; System en de wortel zelf staan achteraan. */
        function vastePlekken() {
            const mappen = fs.list("/").filter((k) => k.type === "dir" && k.name !== "users").sort((a, b) => (a.name === "system") - (b.name === "system"));
            let zelf = 0;
            const wortel = mappen.filter((k) => k.node.owner === "system" || (zelf += 1) <= MAX_PLEKKEN);
            const over = mappen.length - wortel.length;
            const eigen = [["Home", "home", fs.homePath], ["Desktop", "desktop", fs.desktopPath], ["Documents", "folder", plak(fs.homePath, "Documents")], ["Trash", "trash", BAK]].filter(([, , doel]) => bestaat(doel));
            const vm = [...wortel.map((k) => [k.name.charAt(0).toUpperCase() + k.name.slice(1), Object.hasOwn(WORTEL, k.name) ? WORTEL[k.name] : "folder", k.path]), ["Bucky VM", "files", "/"]];
            return [["Quick access", eigen], ["This VM", vm, "", over > 0 && `and ${over} more in Bucky VM`]];
        }
        /** De hele zijbalk: wat de speler vastzette, waar hij net was (op een smal scherm), en de vaste plekken. */
        function plekken() {
            const vaste = vastePlekken();
            const los = (p) => [basis(p), "folder", p];
            const gepind = pins.lijst();
            const staatAl = new Set([...gepind, ...vaste.flatMap(([, rij]) => rij).map(([, , doel]) => doel)]);
            const net = laatst.filter((p) => p !== tab.map && !staatAl.has(p) && fs.isDir(p)).slice(0, MAX_LAATST);
            return [["Pinned", gepind.map(los), "is-pins"], ["Recent", net.map(los), "is-smal"], ...vaste].filter(([, rij]) => rij.length);
        }
        function kruimels() {
            if (inBak()) return [["Trash", BAK]];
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
                : filter !== "all" ? ["Nothing here matches this filter."] : inBak() ? ["Trash is empty.", bakUitleg(opslag)] : ["This folder is empty.", "Give it time."];
            return h("div", { class: "os-leeg" }, h("p", { text: kop }), sub && h("p", { class: "os-stiltekst", text: sub }),
                filter !== "all" && h("button", { type: "button", class: "os-knop", text: "Show everything", onclick: () => { zetFilter("all"); naarRij(); } }));
        };

        function teken() {
            const had = document.activeElement;
            if (!bestaat(tab.map)) {
                tab.map = fs.homePath;
                stopZoek();
                bewerk = null;
            }
            // Wat je een naam gaf is intussen ergens anders verplaatst of weggegooid: dan valt er niets meer te typen.
            if (bewerk && bewerk.pad && !fs.exists(bewerk.pad)) bewerk = null;
            const map = tab.map;
            el.classList.toggle("is-bak", inBak());
            el.classList.toggle("is-kiezen", kiest);
            bKies.setAttribute("aria-pressed", String(kiest));
            deel(strook, JSON.stringify([tabs.map((t) => t.map), tabs.indexOf(tab)]), () => [h("ul", {}, tabs.map((t) => h("li", { class: t === tab ? "is-hier" : null, "data-doel": t.map },
                h("button", { type: "button", "aria-current": t === tab ? "page" : null, onclick: () => naarTab(t) }, icoon("folder"), h("span", { text: naamVan(t.map) })),
                tabs.length > 1 && h("button", { type: "button", class: "os-icoonknop", "aria-label": `Close ${naamVan(t.map)}`, title: "Close", onclick: () => sluitTab(t) }, icoon("close"))))),
            knop("New tab", "plus", () => nieuweTab(tab.map))]);
            deel(pad, map, () => kruimels().flatMap(([naam, doel], i, alle) => [i > 0 && icoon("chevron"), h("button", { type: "button", "aria-current": i === alle.length - 1 ? "location" : null, "data-doel": doel, onclick: () => ga(doel), text: naam })].filter(Boolean)));
            pad.scrollLeft = pad.scrollWidth;
            const groepen = plekken();
            deel(zij, JSON.stringify([map, groepen]), () => groepen.map(([kop, rij, klasse, rest]) => h("div", { class: klasse }, h("h3", { text: kop }),
                h("ul", {}, rij.map(([naam, ic, doel]) => h("li", {}, h("button", { type: "button", "aria-current": doel === map ? "true" : null, "data-doel": doel, title: klasse ? kort(fs, doel) : null, onclick: () => ga(doel) }, icoon(ic), h("span", { text: naam }))))),
                rest && h("p", { class: "os-stiltekst", text: rest }))));
            bBack.disabled = !tab.terug.length;
            bNext.disabled = !tab.heen.length;
            bUp.disabled = map === "/" || inBak();
            bNew.disabled = slot();
            // Zoeken gaat over mappen. De prullenbak is er geen.
            zoekveld.disabled = bZoek.disabled = inBak();
            // Bij het zoeken staat het beste bovenaan: dan valt er niets te sorteren.
            bSort.disabled = bView.disabled = Boolean(zoekt);
            const koppen = inBak() ? BAK_KOLOMMEN : KOLOMMEN;
            const op = koppen.find(([id]) => nuVolgorde().startsWith(id))[1];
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

            const alles = inhoud();
            const items = zoekt ? zoekt.treffers.filter((k) => fs.exists(k.path)) : ordenen(alles.filter((k) => past(k, filter)), nuVolgorde());
            rijen.toon({ items, als: zoekt ? "zoek" : vorm, volgorde: nuVolgorde(), naam: zoekt ? `Results for ${zoekt.vraag}` : naamVan(map), q: zoekt ? zoekt.vraag : "", typ: bewerk, leeg, kiest, koppen });
            const n = items.length;
            telling.textContent = !zoekt ? (filter === "all" ? `${aantal(n)}.` : `${n} of ${aantal(alles.length)}.`)
                : !zoekt.klaar ? "Searching…" : zoekt.meer ? `The first ${MAX_TREFFERS} results.` : `${n} ${n === 1 ? "result" : "results"}.`;
            ctx.titel("Files", map === fs.homePath ? "" : naamVan(map));
            toonKeuze();
            // Een knop die onder je vingers uitgaat (Previous folder, bij de eerste) geeft de focus aan de lijst.
            if (had && had.disabled && el.contains(had)) naarRij();
        }

        let klok = 0;
        let laatstGetekend = 0;
        const opFs = ({ path, parentPath }) => {
            const map = tab.map;
            if (!(parentPath === "/" || path === map || path.startsWith(map === "/" ? "/" : `${map}/`) || map.startsWith(`${path}/`))) return;
            if (zoekt) herzoek();
            straksTekenen();
        };
        function straksTekenen() {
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
        }
        const los = ["fs:node-created", "fs:node-updated", "fs:node-deleted"].map((s) => bus.on(s, opFs));
        los.push(bus.on("os:trash", straksTekenen));
        // Een map met een andere naam blijft gewoon open, en wat gekozen was blijft gekozen.
        los.push(bus.on("fs:node-moved", ({ from, to }) => {
            const volg = (p) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
            for (const t of tabs) Object.assign(t, { map: volg(t.map), terug: t.terug.map(volg), heen: t.heen.map(volg) });
            laatst = laatst.map(volg);
            sel.verhuis(volg);
            straksTekenen();
        }));
        // Of iets bewaard is, staat bij het voorbeeld.
        los.push(opslag.bij(() => { if (bestaat(tab.map)) kijk.teken(gekozen(), hier()); }));

        /** Een map openen, of een bestand aanwijzen in zijn map, en met `toon` het voorbeeld in het groot erbij. */
        function vraag({ pad: doel, toon }) {
            if (!doel || !fs.exists(doel)) return false;
            const p = fs.normalize(doel);
            if (fs.isDir(p)) return void ga(p);
            ga(mapVan(p));
            wijsAan(p);
            const [k] = gekozen();
            if (toon && k) toonGroot(k);
            return true;
        }
        // Een venster dat even weg is, is nul breed: dan blijft het zoals het was.
        const meter = new ResizeObserver(() => { if (el.clientWidth) el.classList.toggle("is-nauw", ctx.schil() === "pocket" || el.clientWidth <= SMAL); });
        meter.observe(el);
        teken();
        vraag(ctx.vraag);
        /** De terugknop van de telefoon: een stap terug in wat er open staat, en dan in de mappen. Niets te doen: false, dan gaat de schil verder. */
        function terug() {
            if (kijkt) sluitGroot();
            else if (el.classList.contains("is-plekken")) {
                zetPlekken(false);
                bPlekken.focus(stil);
            } else if (zoekt || el.classList.contains("is-zoekt")) wisZoek();
            else if (kiest) zetKiezen(false);
            else if (bewerk) {
                bewerk = null;
                teken();
                naarRij();
            } else if (tab.terug.length) stap("terug", "heen");
            else return false;
            return true;
        }
        return {
            el,
            vraag,
            terug,
            stop() {
                meter.disconnect();
                clearTimeout(klok);
                klok = 0;
                stopZoek();
                rijen.stop();
                slepen.stop();
                los.forEach((f) => f());
            }
        };
    }
};
