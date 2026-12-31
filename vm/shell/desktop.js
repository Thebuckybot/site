/**
 * Het bureaublad achter het lockscherm: pictogrammen, onderbalk, panelen en de drie schillen (ontwerp-vm.md, sectie 10).
 *
 * De schil hangt van de breedte af, niet van het apparaat: tot 600 px Pocket, tot 1024 px Tablet, daarboven Desktop. Een telefoon
 * die op zijn kant ligt is laag en krijgt ook Pocket.
 */
import { createEventBus } from "../core/eventBus.js";
import { ARTIKELEN, alleZinnen, artikelVan, leesbaar } from "../help/artikelen.js";
import { maakInstellingen } from "../settings/instellingen.js";
import { maakToepassen } from "../settings/toepassen.js";
import { fromUsername } from "../core/mail/mailAddress.js";
import { APPS, appMet } from "./apps/index.js";
import { basis, naamFout, plak, snelkoppeling } from "./bestanden.js";
import { maakDiensten } from "./diensten.js";
import { h, naarSiteLink, opentBij } from "./dom.js";
import { maakFly } from "./fly.js";
import { maakHandelingen } from "./handelingen.js";
import { icoon } from "./icons.js";
import { maakKlembord } from "./klembord.js";
import { maakKlembordPaneel } from "./klembordpaneel.js";
import { maakMeldcentrum } from "./meldcentrum.js";
import { maakOpslag } from "./opslag.js";
import { maakPrullenbak } from "./prullenbak.js";
import { SLEUTEL as ROND_KLAAR, maakRondleiding } from "./rondleiding.js";
import { maakBestanden } from "./seed.js";
import { maakStart } from "./start.js";
import { ZONDER_REGISTER } from "./apps/settings-rijen.js";
import { rijenVoor, zoekRijen } from "../settings/rijen.js";
import { statusBlok } from "./status.js";
import { maakTerugknop } from "./terugknop.js";
import { maakUiterlijk } from "./uiterlijk.js";
import { maakVensters } from "./vensters.js";
import { maakVastgezet } from "./vastgezet.js";
import { maakVerslag } from "./verslag.js";
import { maakWacht } from "./wacht.js";
import { maakWenken } from "./wenken.js";
import { zoekAlles } from "./zoekalles.js";

const FS_SOORTEN = ["fs:node-created", "fs:node-updated", "fs:node-deleted"];
/** Wat alleen dit apparaat onthoudt, naast de instellingen (opslag.js): waar vensters staan, en welke bronnen geen banners tonen. */
const PLAATSEN = "windows.places";
const GEDEMPT = "notifications.muted";
/** Velden waar Insert uit het klembord in kan. */
const TEKSTVELD = "textarea, input[type=text], input[type=search], input:not([type])";
const SCHERMTITELS = { apps: "Open apps", profile: "Profile" };
const POCKET_SCHERMEN = ["apps", "profile", "zoeken", "meldingen", "klembord"];

/** `kant` is de korte kant van het scherm zelf: het venster wordt ook laag als er een toetsenbord openklapt. */
export function schilVoor(b, kant) {
    if (b < 600 || (kant < 500 && b < 1024)) return "pocket";
    return b < 1024 ? "tablet" : "desktop";
}

const schilNu = () => schilVoor(window.innerWidth, Math.min(window.screen.width, window.screen.height));
/** Zoveel breedte (na de schaal) heeft een tablet nodig voor twee vensters naast elkaar en alle knoppen in de balk. */
const TABLET_TWEE = 590;
const typt = (doel) => Boolean(doel && doel.closest && doel.closest("input, textarea, [contenteditable]"));

/** `bewaard` is wat er bij de server stond, met `mag` (mag er iets bij) en `vers` (net pas gekozen); `null` voor een gast. */
export function maakWerkplek({ os, user, klok, meldingen, avatar, vergrendel, uitloggen, uitloggenOveral, kijk, kluis, bewaard, naarSite, onTerug }) {
    const bus = createEventBus();
    const fs = maakBestanden(user.username, bus);
    const bak = maakPrullenbak(bus);
    const doen = maakHandelingen(fs, bak);
    const klembord = maakKlembord();
    doen.bijKlem((klem, geplakt) => (geplakt ? klembord.geplakt(klem) : klembord.bestanden(klem)));
    /** Wie iets meldt, staat erbij: zo zet je in het centrum de banners van een app uit. */
    const meldVan = (bron) => (tekst, actie, belangrijk) => meldingen.meld(tekst, actie, belangrijk, bron);
    const bronNaam = (bron) => ({ system: "Bucky VM", saving: "Saving" })[bron] || (appMet(bron) || { naam: bron }).naam;
    const verslag = maakVerslag(fs, meldVan("files"));
    const geweigerd = () => kijk(true);
    // Eerst het werk van de speler terug, dan pas de rest: niemand luistert nog naar het bestandssysteem.
    const opslag = maakOpslag({ fs, bak, bus, kluis, bewaard, meld: meldVan("saving"), geweigerd });
    const pins = maakVastgezet({ fs, bus, opslag });
    const diensten = maakDiensten({ user, fs, bus, doen, geweigerd, voorScript: opslag.nu });
    const uiterlijk = maakUiterlijk(os, opslag, bewaard && bewaard.vers);
    // Elke instelling door het register van de server. Zonder antwoord blijft het bij thema en Reduce effects.
    const inst = maakInstellingen({ opslag, haal: async () => {
        const r = await kluis.vraag("GET", "settings/register");
        return r.ok ? r.body : null;
    } });
    const toepassen = maakToepassen({ os, inst, klok, meldingen });
    inst.laad();
    let schil = schilNu();
    let scherm = "home";
    let gekozen = null;
    let nieuwNr = 0;
    const recent = [];

    const icons = h("ul", { class: "os-icons", "aria-label": "Desktop" });
    const huisKop = h("div", { class: "os-huiskop os-op-beeld", "aria-hidden": "true" }, klok.tijd(), klok.datum());
    const hint = h("p", { class: "os-bureau-leeg os-op-beeld", hidden: true, text: "Your desktop is empty. Right-click it for a new folder or file. Every app is still under Start." });
    const pagina = h("div", { class: "os-pagina", hidden: true });
    const snap = h("div", { class: "os-snap", hidden: true, "aria-hidden": "true" });
    const huisBoven = h("div", { class: "os-huisboven" }, huisKop);
    const werk = h("main", { class: "os-werk", "aria-label": "Workstation" }, huisBoven, icons, hint, pagina, snap);
    const balk = h("nav", { class: "os-bar", "aria-label": "Taskbar" });
    const tabs = h("nav", { class: "os-tabs", "aria-label": "Workstation" });
    const botsing = h("section", { class: "os-botsing", role: "alert", hidden: true });
    const el = h("div", { class: "os-desk" }, botsing, werk, balk, tabs);
    const fly = maakFly(el);
    const meld = meldingen.meld;

    /* ---------- wat dit apparaat onthoudt ---------- */
    const plaatsen = () => {
        const p = opslag.waarde(PLAATSEN);
        return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    };
    const onthoud = { lees: (id) => plaatsen()[id], schrijf: (id, stand) => opslag.opApparaat(PLAATSEN, { ...plaatsen(), [id]: stand }) };
    function zetGedempt(lijst) {
        meldingen.zetGedempt(lijst);
        opslag.opApparaat(GEDEMPT, lijst.length ? meldingen.gedempt() : undefined);
    }
    /** Ook later opnieuw: een andere tab kan een bron uit- of aangezet hebben, en onze volgende keuze mag dat niet terugdraaien. */
    function volgGedempt() {
        const bewaardeLijst = opslag.waarde(GEDEMPT);
        const lijst = Array.isArray(bewaardeLijst) ? bewaardeLijst : [];
        if (lijst.join() !== meldingen.gedempt().join()) meldingen.zetGedempt(lijst);
    }
    volgGedempt();
    opslag.bij(volgGedempt);
    /** Bij "Reset desktop settings": ook dit weer zoals het begon. */
    function herstelExtra() {
        opslag.opApparaat(PLAATSEN, undefined);
        zetGedempt([]);
        meldingen.zetNietStoren(false);
    }

    /* ---------- klembord ---------- */
    function naarComputer(tekst, bron, { gelukt = "Copied.", mislukt = "Copied inside the VM. Your browser did not allow copying to your computer." } = {}) {
        const zeg = (zin) => meldingen.meld(zin, null, false, bron);
        if (!navigator.clipboard) return void zeg(mislukt);
        // Meteen in de klik: een browser staat schrijven alleen dan toe.
        return navigator.clipboard.writeText(tekst).then(() => zeg(gelukt), () => zeg(mislukt));
    }
    /** Een knop van een app die iets kopieert: op het klembord van de VM, en naar je computer. */
    function kopieer(tekst, bron, opties) {
        klembord.tekst(tekst, bron);
        return naarComputer(tekst, bron, opties);
    }
    /** Waar je het laatst typte, buiten de panelen: daar komt Insert. */
    let laatsteVeld = null;
    el.addEventListener("focusin", (e) => { if (e.target.matches(TEKSTVELD) && !e.target.closest(".os-paneel, .os-pagina")) laatsteVeld = e.target; });
    function invoegen(tekst) {
        const veld = laatsteVeld;
        if (!veld || !veld.isConnected || veld.disabled || veld.readOnly) return false;
        fly.sluit(false);
        const w = vensters.lijst().find((x) => x.el.contains(veld));
        if (w) {
            scherm = "app";
            vensters.kies(w, false);
            tekenPagina();
        }
        veld.focus({ preventScroll: true });
        if (document.activeElement !== veld) return false;
        const stuk = veld.tagName === "TEXTAREA" ? tekst : tekst.replace(/\r?\n/g, " ");
        // Via de browser zelf, zodat Ctrl+Z het ook weer ongedaan maakt.
        if (!document.execCommand("insertText", false, stuk)) {
            veld.setRangeText(stuk, veld.selectionStart, veld.selectionEnd, "end");
            veld.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return true;
    }

    /* ---------- zoeken over alles ---------- */
    let hulp = null;
    /** De codeverwijzing komt uit de modules van de scripts; die halen we pas als er gezocht wordt. */
    function laadHulp(dan) {
        if (hulp) return;
        hulp = [];
        import("../core/runtime/docs.js").then((m) => {
            hulp = [{ naam: "Coding reference", uitleg: "python help docs builtins", adres: "bucky://docs" },
                ...m.buildDocs().modules.map((x) => ({ naam: x.name, uitleg: `${x.description} ${x.members.map((l) => l.name).join(" ")}`, adres: `bucky://docs/${x.name}` }))];
            dan();
        }).catch((e) => {
            console.warn("help", e);
            hulp = null;
        });
    }
    const appNaam = (id) => appMet(id).naam;
    const artikelen = ARTIKELEN.map((a) => ({ naam: a.titel, uitleg: alleZinnen(a).map((z) => leesbaar(z, appNaam)).join(" "), artikel: a.id }));
    const zoek = (vraag) => zoekAlles({
        vraag, fs, apps: APPS, recent, hulp: artikelen, code: hulp || [],
        instellingen: zoekRijen(rijenVoor({ pocket: schil === "pocket" }).filter((r) => inst.klaar() || ZONDER_REGISTER.has(r.id)), inst)
    });
    function kies(doel) {
        fly.sluit(false);
        if (doel.soort === "app") openApp(doel.id);
        else if (doel.soort === "instelling") openApp("settings", { pagina: doel.pagina, rij: doel.rij });
        else if (doel.soort === "pad") openPad(doel.pad);
        else if (doel.soort === "help") openApp("help", { artikel: doel.artikel });
        else openApp("browser", { adres: doel.adres });
    }
    function startmenu(los) {
        const s = maakStart({ fs, apps: APPS, recent, open: openApp, openPad, kies, zeg: meldingen.zeg, los,
            // De codeverwijzing halen we pas bij de eerste letter; is zij er, dan tekenen we de uitkomst nog eens.
            zoek: (vraag) => { laadHulp(() => s.opnieuw()); return zoek(vraag); },
            voet: !los && [h("div", { class: "os-wieis" }, avatar(user), h("strong", { text: user.username })), laatste(), terugSite()] });
        return s;
    }
    const centrum = () => maakMeldcentrum({ meldingen, klok, bronNaam, zetGedempt });
    const klemPaneel = () => maakKlembordPaneel({ klembord, doen, invoegen, kopieer: naarComputer, meld, zeg: meldingen.zeg });

    /** Een smalle tablet met een grote schaal: dan een venster tegelijk en in de balk alleen de app die vooraan staat. */
    const krap = () => schil === "tablet" && window.innerWidth / (Number(os.style.getPropertyValue("--schaal")) || 1) < TABLET_TWEE;
    const vensters = maakVensters({
        werk, snap, fly, meld, schil: () => schil, krap, rustig: uiterlijk.rustig, naVerandering: tekenBalken, iconen: () => icons.offsetWidth, onthoud,
        hulp: (id) => openApp("help", { artikel: (artikelVan(id) || ARTIKELEN[0]).id }),
        leeg(app) {
            if (schil === "pocket") naarScherm("home");
            const doel = schil === "pocket" ? icons.querySelector(`[data-id="${app.id}"]`) : balk.querySelector(`[data-id="${app.id}"]:not([hidden])`);
            (doel || (schil === "pocket" ? tabs.querySelector("button") : start)).focus({ preventScroll: true });
        }
    });

    /* ---------- apps openen ---------- */
    function open(app, vraag = {}) {
        fly.sluit(false);
        scherm = "app";
        // Een venster per bestand. Zonder bestand is het een nieuw, leeg document, en daar mogen er meer van zijn.
        const los = app.meer || (app.perBestand && !vraag.pad);
        // Op een telefoon zonder vraag (een tik op Home): het laatste venster van die app weer, niet een leeg tweede.
        const laatst = los && schil === "pocket" && !Object.keys(vraag).length && vensters.lijst().filter((w) => w.app === app).sort((a, b) => b.z - a.z)[0];
        const sleutel = laatst ? laatst.sleutel : los ? `${app.id}#${nieuwNr += 1}` : app.perBestand ? `${app.id}:${vraag.pad}` : app.id;
        const { w, nieuw } = vensters.open(app, sleutel, (win) => ({
            fs, bak, doen, verslag, bus, user, avatar, vraag, uiterlijk, fly, meld: meldVan(app.id), zeg: meldingen.zeg, vergrendel, uitloggen, uitloggenOveral, openPad, opentIn, diensten, opslag, pins, kluis, inst,
            kopieer: (tekst, opties) => kopieer(tekst, app.id, opties), herstelExtra,
            apps: () => APPS,
            rondleiding: toonRondleiding,
            open: openApp,
            status: () => statusBlok({ fs, kijk, opslag }),
            schil: () => schil,
            voor: () => vensters.actief() === win && !el.hidden,
            titel: (t, sub) => vensters.titel(win, t, sub),
            /** Het bestand in dit venster heet nu anders: zo blijft het er een venster per bestand. */
            bestand: (pad) => { win.sleutel = `${app.id}:${pad}`; },
            sluit: () => vensters.sluit(win)
        }));
        if (!nieuw && w.inhoud.vraag) w.inhoud.vraag(vraag);
        tekenPagina();
        return w;
    }

    const openApp = (id, vraag) => open(appMet(id), vraag);
    /** Wat je opende of veranderde, het nieuwste voorop. */
    function bijhouden(pad) {
        const i = recent.indexOf(pad);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift(pad);
        recent.length = Math.min(recent.length, 12);
    }

    /** Waarin een bestand opent: "files" (voorbeeld) of "buckycode". Per soort te kiezen in Settings, Apps and software. */
    function opentIn(pad) {
        const m = /\.(txt|py|md)$/i.exec(pad);
        return m && inst.klaar() ? inst.waarde(`apps.assoc_${m[1].toLowerCase()}`) : "buckycode";
    }

    /** Een map in Files, een snelkoppeling in zijn app, en een bestand in de app van zijn soort. */
    function openPad(pad) {
        const app = appMet(snelkoppeling(fs, pad));
        if (app) open(app);
        else if (fs.isDir(pad)) openApp("files", { pad });
        else if (fs.exists(pad)) {
            const p = fs.normalize(pad);
            bijhouden(p);
            if (opentIn(p) === "files") openApp("files", { pad: p, toon: true });
            else openApp("buckycode", { pad: p });
        }
    }

    /* ---------- pictogrammen: wat er in ~/Desktop staat. Op een telefoon altijd alle apps. ---------- */
    function tekenIcons() {
        const had = icons.contains(document.activeElement) && document.activeElement.dataset.id;
        const maak = (id, naam, ic, doe) => {
            const knop = h("button", { type: "button", class: "os-icon", "data-id": id }, h("span", { class: "os-tegel" }, icoon(ic)), h("span", { class: "os-op-beeld", text: naam }));
            opentBij(knop, {
                kies: () => { kiesIcoon(id); knop.focus({ preventScroll: true }); },
                gekozen: () => gekozen === id,
                open: () => { kiesIcoon(null); doe(); },
                direct: () => schil === "pocket"
            });
            return h("li", {}, knop);
        };
        const inhoud = fs.list(fs.desktopPath);
        const links = inhoud.map((k) => appMet(snelkoppeling(fs, k.path)));
        // Een leeg bureaublad legt uit hoe er weer iets op komt (net als de oude VM). Pocket heeft altijd zijn apps.
        hint.hidden = schil === "pocket" || inhoud.length > 0;
        icons.replaceChildren(
            ...APPS.filter((a) => schil === "pocket" || links.includes(a)).map((a) => maak(a.id, a.naam, a.icoon, () => open(a))),
            ...inhoud.filter((_k, i) => !links[i]).map((k) => maak(k.path, k.name, k.type === "dir" ? "folder" : "file", () => openPad(k.path))));
        kiesIcoon(gekozen);
        if (had) focusIcoon(had);
    }
    function kiesIcoon(id) {
        gekozen = id;
        for (const k of icons.querySelectorAll("[data-id]")) k.classList.toggle("is-gekozen", k.dataset.id === id);
    }
    function focusIcoon(id) {
        const knop = [...icons.querySelectorAll("[data-id]")].find((k) => k.dataset.id === id);
        if (knop) knop.focus({ preventScroll: true });
    }

    function nieuwOpBureau(soort) {
        let naam = soort === "map" ? "New folder" : "New file.txt";
        for (let i = 2; naamFout(fs, fs.desktopPath, naam); i += 1) naam = soort === "map" ? `New folder ${i}` : `New file ${i}.txt`;
        const pad = plak(fs.desktopPath, naam);
        const r = soort === "map" ? fs.mkdir(pad) : fs.touch(pad);
        if (!r.ok) meld(`${naam} was not made: ${r.error}.`);
        tekenIcons();
        focusIcoon(pad);
    }

    werk.addEventListener("pointerdown", (e) => { if (!e.target.closest(".os-icon")) kiesIcoon(null); });
    werk.addEventListener("contextmenu", (e) => {
        if (e.target !== werk && e.target !== icons && e.target !== hint) return;
        e.preventDefault();
        fly.menu([
            { naam: "New folder", icoon: "folderplus", doe: () => nieuwOpBureau("map") },
            { naam: "New text file", icoon: "fileplus", doe: () => nieuwOpBureau("bestand") },
            null,
            { naam: "Open in Files", icoon: "files", doe: () => openPad(fs.desktopPath) },
            { naam: "Settings", icoon: "settings", doe: () => openApp("settings") }
        ], { bij: { x: e.clientX, y: e.clientY }, label: "Desktop" });
    });

    /* ---------- onderbalk (tablet en desktop) ---------- */
    const balkKnop = (props, ...inhoud) => h("button", { type: "button", "aria-haspopup": "dialog", "aria-expanded": "false", ...props, class: `os-taak ${props.class || ""}` }, ...inhoud);
    const start = balkKnop({ class: "os-startknop", "aria-label": "Start", title: "Start", onclick: toonStart }, icoon("start"));
    const appKnoppen = APPS.map((a) => {
        const knop = h("button", { type: "button", class: "os-taak", "data-id": a.id, title: a.naam, onclick: () => taak(a) }, icoon(a.icoon));
        knop.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            const eigen = vensters.lijst().filter((w) => w.app === a);
            fly.menu([
                { naam: a.meer || a.perBestand ? "New window" : `Open ${a.naam}`, icoon: a.icoon, doe: () => open(a) },
                { naam: eigen.length > 1 ? "Close all windows" : "Close window", icoon: "close", uit: !eigen.length, doe: () => eigen.forEach((w) => vensters.sluit(w)) }
            ], { bij: knop, opener: null, label: a.naam });
        });
        return knop;
    });
    const lijstKnop = balkKnop({ title: "Windows", onclick: toonLijst }, icoon("windows"));
    const klemKnop = balkKnop({ "aria-label": "Clipboard", title: "Clipboard", onclick: toonKlembord }, icoon("paste"));
    const regelKnop = balkKnop({ "aria-label": "Quick controls", title: "Quick controls", onclick: toonRegels }, icoon("controls"));
    const wieKnop = balkKnop({ class: "os-wieknop", "aria-label": `Account, ${user.username}`, title: user.username, onclick: toonWie }, avatar(user), h("span", { text: user.username }));
    const belStil = icoon("belstil", "os-belstil");
    const klokKnop = balkKnop({ class: "os-klokknop", onclick: toonMeldingen }, belStil, klok.tijd(), klok.kort());
    /** Staat de VM gedimd of warm, dan staat dat in de balk, met de weg terug: een te donker scherm mag je niet laten zoeken. */
    const helderTekst = h("span", {});
    const helderKnop = h("button", { type: "button", class: "os-taak os-helder", hidden: true, onclick: () => openApp("settings", { pagina: "display" }) }, icoon("preview"), helderTekst);
    balk.append(start, h("div", { class: "os-taken" }, appKnoppen), h("span", { class: "os-rek" }), helderKnop, lijstKnop, klemKnop, regelKnop, wieKnop, klokKnop);

    /** De tekst voor de knop in de balk en de regel op Profile, of null als het scherm gewoon is. */
    function schermStand() {
        if (!inst.klaar()) return null;
        const helder = inst.waarde("display.brightness");
        if (helder < 100) return `Brightness ${helder}%`;
        return inst.waarde("display.night") ? "Night mode" : null;
    }
    function tekenHelder() {
        const stand = schermStand();
        helderKnop.hidden = !stand;
        helderTekst.textContent = stand || "";
        helderKnop.setAttribute("aria-label", stand ? `${stand}. Open Display` : "Display");
        helderKnop.title = "Open Display";
    }
    const stopHelder = inst.bij(tekenHelder);

    /* ---------- de teller voor ongelezen, en Do not disturb ---------- */
    const huisKnop = (naam, ic, doel) => h("button", { type: "button", "data-scherm": doel, onclick: () => naarScherm(doel) }, icoon(ic), h("span", { text: naam }));
    const huisMeld = huisKnop("Notifications", "bell", "meldingen");
    const huisKnoppen = h("div", { class: "os-huisknoppen" }, huisKnop("Search", "search", "zoeken"), huisMeld, huisKnop("Clipboard", "paste", "klembord"));
    huisBoven.append(huisKnoppen);
    function tekenBel() {
        const n = meldingen.ongelezen();
        const stil = meldingen.nietStoren();
        const stand = `${n ? `, ${n} unread` : ""}${stil ? ", do not disturb on" : ""}`;
        klokKnop.dataset.aantal = n || "";
        huisMeld.dataset.aantal = n || "";
        belStil.classList.toggle("is-aan", stil);
        klokKnop.setAttribute("aria-label", `Notifications${stand}. ${klok.tekst()}`);
        huisMeld.setAttribute("aria-label", `Notifications${stand}`);
    }
    const stopBel = meldingen.bij(tekenBel);
    const stopKlok = klok.bij(tekenBel);

    /** Een klik op een app in de balk: openen, naar voren halen, of wegleggen als hij al voor staat. */
    function taak(a) {
        const eigen = vensters.lijst().filter((w) => w.app === a).sort((x, y) => y.z - x.z);
        const voor = vensters.actief();
        if (!eigen.length) open(a);
        else if (voor && voor.app === a && !voor.min) {
            if (eigen.length > 1) vensters.kies(eigen[eigen.length - 1]);
            else vensters.minimaliseer(voor);
        } else vensters.kies(eigen[0]);
    }

    /* ---------- onderbalk (pocket) ---------- */
    const tab = (id, naam, ic, doe) => h("button", { type: "button", "data-tab": id, onclick: doe }, icoon(ic), h("span", { text: naam }));
    tabs.append(tab("home", "Home", "home", () => naarScherm("home")), tab("apps", "Open", "windows", () => naarScherm("apps")), tab("profile", "Profile", "person", () => naarScherm("profile")));

    function naarScherm(naam) {
        scherm = naam;
        vensters.naarHuis();
        tekenPagina();
    }

    function tekenBalken() {
        const alle = vensters.lijst();
        const voor = vensters.actief();
        APPS.forEach((a, i) => {
            const knop = appKnoppen[i];
            const eigen = alle.filter((w) => w.app === a);
            // Een tablet heeft alleen plek voor de vaste apps; de rest staat daar in de lijst met vensters.
            knop.hidden = (!a.vast && (!eigen.length || schil !== "desktop")) || (krap() && !(voor && voor.app === a));
            knop.classList.toggle("is-open", eigen.length > 0);
            knop.classList.toggle("is-actief", Boolean(voor && voor.app === a));
            knop.setAttribute("aria-label", eigen.length ? `${a.naam}, ${eigen.length > 1 ? `${eigen.length} open` : "open"}` : a.naam);
        });
        lijstKnop.setAttribute("aria-label", `Windows, ${alle.length} open`);
        lijstKnop.dataset.aantal = alle.length || "";
        tekenBel();
        const nu = voor ? "app" : scherm;
        for (const knop of tabs.children) {
            if (knop.dataset.tab === nu) knop.setAttribute("aria-current", "page");
            else knop.removeAttribute("aria-current");
        }
        tabs.querySelector("[data-tab=apps]").dataset.aantal = alle.length || "";
        if (schil === "pocket" && voor) scherm = "app";
        icons.hidden = schil === "pocket" && nu !== "home";
        huisBoven.hidden = schil !== "pocket" || nu !== "home";
        pagina.hidden = !(schil === "pocket" && POCKET_SCHERMEN.includes(nu));
        const lijst = el.querySelector(".os-switch");
        if (lijst) lijst.replaceWith(vensterLijst());
    }

    /* ---------- de lijst met vensters: paneel op breed, scherm op smal ---------- */
    function vensterLijst() {
        const alle = vensters.lijst();
        if (!alle.length) return h("div", { class: "os-switch os-leeg" }, h("p", { text: "Nothing is open." }), h("p", { class: "os-stiltekst", text: "Suspiciously tidy." }));
        return h("div", { class: "os-switch" }, h("ul", {}, alle.map((w) => {
            const sub = w.min ? "Minimised" : "";
            return h("li", {},
                h("button", { type: "button", class: "os-rij", "aria-label": w.titel, "aria-current": vensters.actief() === w ? "true" : null, onclick: () => { fly.sluit(false); vensters.kies(w); } },
                    icoon(w.app.icoon), h("span", { class: "os-rij-naam", text: w.titel }), h("span", { class: "os-stiltekst", text: sub })),
                h("button", { type: "button", class: "os-icoonknop", "aria-label": `Close ${w.titel}`, title: "Close", onclick: () => {
                    vensters.sluit(w);
                    const doel = el.querySelector(".os-switch .os-rij") || (schil === "pocket" ? tabs.querySelector("[data-tab=apps]") : lijstKnop);
                    if (schil !== "pocket" && !vensters.lijst().length) fly.sluit(false);
                    doel.focus({ preventScroll: true });
                } }, icoon("close")));
        })));
    }

    const paneel = (klasse, naam, ...inhoud) => h("section", { class: `os-paneel ${klasse}`, role: "dialog", "aria-label": naam }, ...inhoud);

    function toonLijst() {
        const p = paneel("os-p-lijst", "Windows", h("h2", { text: "Windows" }), vensterLijst(), h("p", { class: "os-stiltekst", text: "Alt + ] and Alt + [ switch too." }));
        fly.toon(p, { opener: lijstKnop, focus: () => (p.querySelector(".os-rij") || lijstKnop).focus({ preventScroll: true }) });
    }

    /* ---------- wie je bent ---------- */
    const wie = (groot) => h("div", { class: "os-wieis" }, avatar(user, groot), h("div", {}, h("strong", { text: user.username }), h("p", { class: "os-stiltekst", text: fromUsername(user.username) }), h("p", { class: "os-stiltekst", text: "Signed in with Discord" })));
    const laatste = (blok) => h("div", { class: blok ? "os-acties is-blok" : "os-acties" },
        h("button", { type: "button", class: "os-knop", onclick: () => { fly.sluit(false); vergrendel(); } }, icoon("lock"), h("span", { text: "Lock" })),
        h("button", { type: "button", class: "os-knop", onclick: (e) => uitloggen(e.currentTarget) }, icoon("signout"), h("span", { text: "Sign out" })));

    /** De weg terug naar de site, bij Sign out: je blijft ingelogd (main.js, terugNaarSite). */
    const terugSite = () => naarSiteLink(naarSite, onTerug, "os-knop", icoon);

    function toonWie() {
        const kop = h("h2", { tabindex: "-1", text: "Account" });
        fly.toon(paneel("os-p-rechts", "Account", kop, wie(true), laatste(true), terugSite()), { opener: wieKnop, focus: () => kop.focus({ preventScroll: true }) });
    }

    /* ---------- pocket: open apps en Profile ---------- */
    function tekenPagina() {
        tekenBalken();
        if (pagina.hidden) {
            pagina.replaceChildren();
            return;
        }
        if (scherm === "zoeken") {
            const s = startmenu(true);
            pagina.replaceChildren(h("h2", { text: "Search" }), s.el);
            s.focus();
            return;
        }
        if (scherm === "meldingen" || scherm === "klembord") {
            const c = scherm === "meldingen" ? centrum() : klemPaneel();
            pagina.replaceChildren(c.el);
            c.focus();
            if (c.gezien) c.gezien();
            return;
        }
        const kop = h("h2", { tabindex: "-1", text: SCHERMTITELS[scherm] });
        if (scherm === "apps") pagina.replaceChildren(kop, vensterLijst());
        else {
            const helder = schermStand();
            pagina.replaceChildren(kop, h("div", { class: "os-profile" }, wie(true), uiterlijk.keuzes(),
                helder && h("button", { type: "button", class: "os-knop", onclick: () => openApp("settings", { pagina: "display" }) }, icoon("preview"), h("span", { text: `${helder}. Open Display` })),
                statusBlok({ fs, kijk, opslag }), laatste(true), terugSite()));
        }
        kop.focus({ preventScroll: true });
    }

    /* ---------- panelen in de balk ---------- */
    function toonStart() {
        const m = startmenu(false);
        fly.toon(m.el, { opener: start, focus: m.focus });
    }
    function toonKlembord() {
        const c = klemPaneel();
        fly.toon(paneel("os-p-rechts os-p-klem", "Clipboard", c.el), { opener: klemKnop, focus: c.focus });
    }

    function toonRegels() {
        const vol = document.fullscreenEnabled && h("button", { type: "button", class: "os-knop", onclick: () => {
            if (document.fullscreenElement) document.exitFullscreen();
            else document.documentElement.requestFullscreen().catch(() => meld("Your browser did not allow full screen."));
        } }, icoon("fullscreen"), h("span", { text: document.fullscreenElement ? "Leave full screen" : "Full screen" }));
        const p = paneel("os-p-rechts", "Quick controls", h("h2", { text: "Quick controls" }), uiterlijk.keuzes(), statusBlok({ fs, kijk, opslag }), vol);
        fly.toon(p, { opener: regelKnop, focus: () => p.querySelector("input:checked").focus({ preventScroll: true }) });
    }

    function toonMeldingen() {
        const c = centrum();
        if (fly.toon(paneel("os-p-rechts os-p-meld", "Notifications", c.el), { opener: klokKnop, focus: c.focus })) c.gezien();
    }

    /** Zet de focus in het voorste venster, of anders op het begin van het bureaublad. */
    function naarWerk() {
        const w = vensters.actief();
        if (w) vensters.kies(w);
        else (schil === "pocket" ? icons.querySelector("button") : start).focus({ preventScroll: true });
    }

    /* ---------- rondleiding, wenken en de terugknop van de telefoon ---------- */
    const rondleiding = maakRondleiding({ os, werk, schil: () => schil, opslag, zeg: meldingen.zeg, naarWerk });
    /** Uit Help opnieuw: op een telefoon eerst naar Home, anders ligt Help over wat de kaarten noemen. */
    function toonRondleiding() {
        if (schil === "pocket") naarScherm("home");
        rondleiding.start({ focus: true });
    }
    const wenken = maakWenken(os);
    /** Een stap terug binnen de VM: een paneel dicht, de rondleiding weg, in de app een niveau terug, en dan naar Home. */
    function stapTerug() {
        if (el.hidden) return false;
        if (fly.isOpen()) {
            fly.sluit();
            return true;
        }
        if (rondleiding.open()) {
            rondleiding.stop();
            opslag.instelling(ROND_KLAAR, true);
            return true;
        }
        const w = vensters.actief();
        if (w) {
            if (w.inhoud.terug && w.inhoud.terug()) return true;
            vensters.naarHuis();
            naarScherm("home");
            (icons.querySelector(`[data-id="${w.app.id}"]`) || tabs.querySelector("button")).focus({ preventScroll: true });
            return true;
        }
        if (scherm !== "home") {
            naarScherm("home");
            tabs.querySelector("button").focus({ preventScroll: true });
            return true;
        }
        return false;
    }
    const terugknop = maakTerugknop({ telefoon: () => schil === "pocket", terug: stapTerug });

    /* ---------- hier en op een ander apparaat veranderd: de speler kiest ---------- */
    let getoond = "";
    function tekenBotsing() {
        const paden = opslag.botsingen();
        if (paden.join() === getoond) return;
        getoond = paden.join();
        const had = botsing.contains(document.activeElement);
        const namen = paden.slice(0, 3).map(basis).join(", ") + (paden.length > 3 ? ` and ${paden.length - 3} more` : "");
        const kies = (naam, mijn) => h("button", { type: "button", class: "os-knop", text: naam, onclick: () => opslag.losOp(mijn) });
        botsing.hidden = !paden.length;
        botsing.replaceChildren(...(paden.length ? [icoon("warn"), h("p", { text: `Changed here and on another device: ${namen}. The version you do not pick goes to the Trash.` }), kies("Keep mine", true), kies("Use the other", false)] : []));
        vensters.teken();
        if (had) naarWerk();
    }
    opslag.bij(tekenBotsing);

    /* ---------- luisteren ---------- */
    let iconsGepland = false;
    const opFs = (e) => {
        if (e.parentPath === fs.desktopPath && !iconsGepland) {
            // Een script kan honderd bestanden achter elkaar neerzetten: dat is een keer opnieuw tekenen, niet honderd keer.
            iconsGepland = true;
            queueMicrotask(() => {
                iconsGepland = false;
                tekenIcons();
            });
        }
        if (!e.node || e.node.type !== "file" || e.path.endsWith(".link")) return;
        bijhouden(e.path);
    };
    for (const s of FS_SOORTEN) bus.on(s, opFs);
    // Een andere schaal verandert wat er past.
    const stopMaat = inst.bij(() => vensters.teken());

    const meet = () => {
        // Op een telefoon is de zichtbare hoogte kleiner zodra het toetsenbord open is; de app past zich daaraan aan.
        const vv = window.visualViewport;
        const ho = vv && Math.abs(vv.scale - 1) < 0.01 ? vv.height : window.innerHeight;
        os.style.setProperty("--os-hoogte", `${Math.round(ho)}px`);
        const nieuw = schilNu();
        if (nieuw !== schil) {
            schil = nieuw;
            os.dataset.schil = schil;
            fly.sluit(false);
            scherm = vensters.actief() ? "app" : "home";
            tekenIcons();
            vensters.herstel();
            tekenPagina();
            wenken.verberg();
            rondleiding.herteken();
        } else {
            vensters.teken();
            rondleiding.opnieuwPlaatsen();
        }
    };
    const toets = (e) => {
        if (el.hidden || e.ctrlKey) return;
        // Escape op een scherm van de telefoon dat je vanaf Home opende, gaat terug naar Home.
        if (e.key === "Escape" && schil === "pocket" && !e.defaultPrevented && pagina.contains(e.target) && ["zoeken", "meldingen", "klembord"].includes(scherm)) {
            const van = scherm;
            e.preventDefault();
            naarScherm("home");
            huisKnoppen.querySelector(`[data-scherm="${van}"]`).focus({ preventScroll: true });
            return;
        }
        if (e.metaKey && !e.altKey && e.key.startsWith("Arrow") && !typt(e.target)) {
            if (vensters.metWindowsToets(e.key)) e.preventDefault();
        } else if (e.altKey && !e.metaKey && (e.code === "BracketRight" || e.code === "BracketLeft")) {
            e.preventDefault();
            fly.sluit(false);
            vensters.draai(e.code === "BracketRight" ? 1 : -1);
        }
    };
    /**
     * Staat er in een venster tekst die nog in geen bestand staat? Dan `true`. Of loopt er iets dat doorgaat als je weggaat, zoals een
     * order? Dan geeft de app zelf de zin daarover.
     */
    const losseTekst = () => {
        const open = vensters.lijst().map((w) => w.inhoud.vuil && w.inhoud.vuil()).filter(Boolean);
        return open.includes(true) || Boolean(diensten.openKladje && diensten.openKladje()) || open[0] || false;
    };
    /** De browser vraagt alleen of je zeker weg wilt als er iets verloren gaat. */
    let weggaanMag = false;              // na "Leave anyway" is de vraag al gesteld; terug met de browser zet hem weer aan
    const bijSluiten = (e) => { if (!weggaanMag && (opslag.mist() || losseTekst())) e.preventDefault(); };
    const terugGekomen = () => { weggaanMag = false; };
    window.addEventListener("pageshow", terugGekomen);
    window.addEventListener("beforeunload", bijSluiten);
    window.addEventListener("resize", meet);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", meet);
    document.addEventListener("keydown", toets);

    os.dataset.schil = schil;
    tekenIcons();
    const wacht = maakWacht({ minuten: () => Number(inst.klaar() ? inst.waarde("security.idle_lock") : 0) || 0, actief: () => !el.hidden, vergrendel });

    return {
        el,
        opslag,
        /** Is er werk dat nog nergens bewaard is (`true`), of loopt er nog iets (een zin)? */
        rest: () => opslag.rest() || losseTekst(),
        /** Dit venster gaat zo naar de site, met de vraag al gesteld. */
        weg() { weggaanMag = true; },
        /** Het bureaublad komt in beeld: de eerste keer, of na het slot. `begin` is wat een link vroeg te openen. */
        binnen(eerste, begin) {
            meet();
            tekenPagina();
            tekenBotsing();
            naarWerk();
            if (eerste && begin && appMet(begin.app)) {
                const venster = openApp(begin.app);
                if (begin.maximize && schil !== "pocket") vensters.maximaliseer(venster);
            }
            // Bij de eerste start de rondleiding, tenzij die al klaar of overgeslagen is (help.tour_done).
            if (eerste && !opslag.waarde(ROND_KLAAR)) rondleiding.start();
            terugknop.leg();
            if (eerste && uiterlijk.rustig() === false) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
        },
        /** Het slot gaat ervoor: niets van de schil blijft er bovenop staan. */
        opSlot: () => wenken.verberg(),
        stop() {
            fly.stop();
            rondleiding.stop();
            wenken.stop();
            terugknop.stop();
            wacht.stop();
            stopHelder();
            stopMaat();
            toepassen.stop();
            uiterlijk.stop();
            stopKlok();
            stopBel();
            klembord.wis();
            vensters.stop();
            diensten.stop();
            opslag.stop();
            bus.clear();
            window.removeEventListener("beforeunload", bijSluiten);
            window.removeEventListener("pageshow", terugGekomen);
            window.removeEventListener("resize", meet);
            if (window.visualViewport) window.visualViewport.removeEventListener("resize", meet);
            document.removeEventListener("keydown", toets);
        }
    };
}
