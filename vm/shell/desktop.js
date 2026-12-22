/**
 * Het bureaublad achter het lockscherm: pictogrammen, onderbalk, startmenu en de drie schillen (ontwerp-vm.md, sectie 10).
 *
 * De schil hangt van de breedte af, niet van het apparaat: tot 600 px Pocket, tot 1024 px Tablet, daarboven Desktop. Een telefoon
 * die op zijn kant ligt is laag en krijgt ook Pocket.
 */
import { createEventBus } from "../core/eventBus.js";
import { createVirtualFilesystem } from "../core/filesystem.js";
import { filesApp } from "./apps/files.js";
import { settingsApp } from "./apps/settings.js";
import { terminalApp } from "./apps/terminal.js";
import { textEditorApp } from "./apps/texteditor.js";
import { basis, mapVan, naamFout, plak } from "./bestanden.js";
import { h, opentBij } from "./dom.js";
import { maakFly } from "./fly.js";
import { icoon } from "./icons.js";
import { seed } from "./seed.js";
import { maakUiterlijk } from "./uiterlijk.js";
import { maakVensters } from "./vensters.js";

const APPS = [filesApp, terminalApp, textEditorApp, settingsApp];
const FS_SOORTEN = ["fs:node-created", "fs:node-updated", "fs:node-deleted"];

/** `kant` is de korte kant van het scherm zelf: het venster wordt ook laag als er een toetsenbord openklapt. */
export function schilVoor(b, kant) {
    if (b < 600 || (kant < 500 && b < 1024)) return "pocket";
    return b < 1024 ? "tablet" : "desktop";
}

const schilNu = () => schilVoor(window.innerWidth, Math.min(window.screen.width, window.screen.height));

export function maakWerkplek({ os, user, klok, meldingen, avatar, vergrendel, uitloggen }) {
    const bus = createEventBus();
    const fs = createVirtualFilesystem(user.username, bus, { seed });
    const uiterlijk = maakUiterlijk(os);
    let schil = schilNu();
    let scherm = "home";
    const recent = [];

    const icons = h("ul", { class: "os-icons", "aria-label": "Desktop" });
    const huisKop = h("div", { class: "os-huiskop os-op-beeld", "aria-hidden": "true" }, klok.tijd(), klok.datum());
    const pagina = h("div", { class: "os-pagina", hidden: true });
    const snap = h("div", { class: "os-snap", hidden: true, "aria-hidden": "true" });
    const werk = h("main", { class: "os-werk", "aria-label": "Workstation" }, huisKop, icons, pagina, snap);
    const balk = h("nav", { class: "os-bar", "aria-label": "Taskbar" });
    const tabs = h("nav", { class: "os-tabs", "aria-label": "Workstation" });
    const el = h("div", { class: "os-desk" }, werk, balk, tabs);
    const fly = maakFly(el);
    const meld = meldingen.meld;

    const vensters = maakVensters({
        werk, snap, fly, meld, schil: () => schil, rustig: uiterlijk.rustig, naVerandering: tekenBalken,
        leeg(app) {
            if (schil === "pocket") naarScherm("home");
            const doel = schil === "pocket" ? icons.querySelector(`[data-id="${app.id}"]`) : balk.querySelector(`[data-id="${app.id}"]`);
            (doel || tabs.querySelector("button")).focus({ preventScroll: true });
        }
    });

    /* ---------- apps openen ---------- */
    function open(app, vraag = {}) {
        fly.sluit(false);
        scherm = "app";
        const sleutel = app.perBestand ? `${app.id}:${vraag.pad || ""}` : app.id;
        const { w, nieuw } = vensters.open(app, sleutel, (win) => ({
            fs, bus, user, avatar, vraag, uiterlijk, fly, meld, vergrendel, uitloggen, openPad,
            schil: () => schil,
            titel: (t, sub) => vensters.titel(win, t, sub),
            sluit: () => vensters.sluit(win)
        }));
        if (!nieuw && w.inhoud.vraag) w.inhoud.vraag(vraag);
        tekenPagina();
    }

    /** Een map in Files, een bestand in de editor. */
    function openPad(pad) {
        if (fs.isDir(pad)) open(filesApp, { pad });
        else if (fs.exists(pad)) open(textEditorApp, { pad });
    }

    /* ---------- pictogrammen: de apps, en wat er in ~/Desktop staat ---------- */
    function tekenIcons() {
        const maak = (id, naam, ic, doe) => {
            const knop = h("button", { type: "button", class: "os-icon", "data-id": id }, h("span", { class: "os-tegel" }, icoon(ic)), h("span", { class: "os-op-beeld", text: naam }));
            opentBij(knop, { kies: () => knop.focus({ preventScroll: true }), open: doe, direct: () => schil !== "desktop" });
            return h("li", {}, knop);
        };
        icons.replaceChildren(
            ...APPS.map((a) => maak(a.id, a.naam, a.icoon, () => open(a))),
            ...fs.list(fs.desktopPath).map((k) => maak(k.path, k.name, k.type === "dir" ? "folder" : "file", () => openPad(k.path))));
    }

    function nieuwOpBureau(soort) {
        let naam = soort === "map" ? "New folder" : "New file.txt";
        for (let i = 2; naamFout(fs, fs.desktopPath, naam); i += 1) naam = soort === "map" ? `New folder ${i}` : `New file ${i}.txt`;
        const pad = plak(fs.desktopPath, naam);
        if (soort === "map") fs.mkdir(pad);
        else fs.touch(pad);
        const knop = [...icons.querySelectorAll("[data-id]")].find((k) => k.dataset.id === pad);
        if (knop) knop.focus({ preventScroll: true });
    }

    werk.addEventListener("contextmenu", (e) => {
        if (e.target !== werk && e.target !== icons) return;
        e.preventDefault();
        fly.menu([
            { naam: "New folder", icoon: "folderplus", doe: () => nieuwOpBureau("map") },
            { naam: "New text file", icoon: "fileplus", doe: () => nieuwOpBureau("bestand") },
            null,
            { naam: "Open in Files", icoon: "files", doe: () => open(filesApp, { pad: fs.desktopPath }) },
            { naam: "Settings", icoon: "settings", doe: () => open(settingsApp) }
        ], { bij: { x: e.clientX, y: e.clientY }, label: "Desktop" });
    });

    /* ---------- onderbalk (tablet en desktop) ---------- */
    const start = h("button", { type: "button", class: "os-taak os-startknop", "aria-label": "Start", title: "Start", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: toonStart }, icoon("start"));
    const appKnoppen = APPS.map((a) => {
        const knop = h("button", { type: "button", class: "os-taak", "data-id": a.id, onclick: () => taak(a) }, icoon(a.icoon));
        knop.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            const eigen = vensters.lijst().filter((w) => w.app === a);
            fly.menu([
                { naam: `Open ${a.naam}`, icoon: a.icoon, doe: () => open(a) },
                { naam: eigen.length > 1 ? "Close all windows" : "Close window", icoon: "close", uit: !eigen.length, doe: () => eigen.forEach((w) => vensters.sluit(w)) }
            ], { bij: knop, opener: null, label: a.naam });
        });
        return knop;
    });
    const lijstKnop = h("button", { type: "button", class: "os-taak", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: toonLijst }, icoon("windows"));
    const regelKnop = h("button", { type: "button", class: "os-taak", "aria-label": "Quick controls", title: "Quick controls", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: toonRegels }, icoon("controls"));
    const klokKnop = h("button", { type: "button", class: "os-taak os-klokknop", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: toonMeldingen }, klok.tijd(), klok.kort());
    balk.append(start, h("div", { class: "os-taken" }, appKnoppen), h("span", { class: "os-rek" }), lijstKnop, regelKnop, klokKnop);

    const zegTijd = () => klokKnop.setAttribute("aria-label", `Notifications. ${klok.tekst()}`);
    const stopKlok = klok.bij(zegTijd);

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
    tabs.append(tab("home", "Home", "home", () => naarScherm("home")), tab("apps", "Apps", "windows", () => naarScherm("apps")), tab("profile", "Profile", "person", () => naarScherm("profile")));

    function naarScherm(naam) {
        scherm = naam;
        vensters.naarHuis();
        tekenPagina();
    }

    function tekenBalken() {
        const alle = vensters.lijst();
        const voor = vensters.actief();
        for (const knop of appKnoppen) {
            const a = APPS.find((x) => x.id === knop.dataset.id);
            const eigen = alle.filter((w) => w.app === a);
            const hier = Boolean(voor && voor.app === a);
            knop.classList.toggle("is-open", eigen.length > 0);
            knop.classList.toggle("is-actief", hier);
            knop.setAttribute("aria-label", eigen.length ? `${a.naam}, ${eigen.length > 1 ? `${eigen.length} open` : "open"}` : a.naam);
            knop.title = a.naam;
        }
        lijstKnop.setAttribute("aria-label", `Windows, ${alle.length} open`);
        lijstKnop.title = "Windows";
        lijstKnop.dataset.aantal = alle.length || "";
        zegTijd();
        const nu = voor ? "app" : scherm;
        for (const knop of tabs.children) {
            if (knop.dataset.tab === nu) knop.setAttribute("aria-current", "page");
            else knop.removeAttribute("aria-current");
        }
        tabs.querySelector("[data-tab=apps]").dataset.aantal = alle.length || "";
        if (schil === "pocket" && voor) scherm = "app";
        icons.hidden = schil === "pocket" && nu !== "home";
        huisKop.hidden = schil !== "pocket" || nu !== "home";
        pagina.hidden = !(schil === "pocket" && (nu === "apps" || nu === "profile"));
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

    /* ---------- pocket: Apps en Profile ---------- */
    function tekenPagina() {
        tekenBalken();
        if (pagina.hidden) {
            pagina.replaceChildren();
            return;
        }
        const kop = h("h2", { tabindex: "-1", text: scherm === "apps" ? "Open apps" : "Profile" });
        if (scherm === "apps") pagina.replaceChildren(kop, vensterLijst());
        else {
            pagina.replaceChildren(kop, h("div", { class: "os-profile" },
                h("div", { class: "os-wieis" }, avatar(user, true), h("div", {}, h("strong", { text: user.username }), h("p", { class: "os-stiltekst", text: "Signed in with Discord" }))),
                uiterlijk.keuzes(), laatste(true),
                h("p", { class: "os-stiltekst", text: "Nothing is saved yet. Files and windows last as long as this tab." })));
        }
        kop.focus({ preventScroll: true });
    }

    const laatste = (blok) => h("div", { class: blok ? "os-acties is-blok" : "os-acties" },
        h("button", { type: "button", class: "os-knop", onclick: () => { fly.sluit(false); vergrendel(); } }, icoon("lock"), h("span", { text: "Lock" })),
        h("button", { type: "button", class: "os-knop", onclick: (e) => uitloggen(e.currentTarget) }, icoon("signout"), h("span", { text: "Sign out" })));

    /* ---------- start ---------- */
    function vind(vraag) {
        const v = vraag.trim().toLowerCase();
        const treffers = APPS.filter((a) => a.naam.toLowerCase().includes(v)).map((a) => ({ naam: a.naam, sub: "App", icoon: a.icoon, doe: () => open(a) }));
        const loop = (map) => {
            for (const k of fs.list(map)) {
                if (treffers.length >= 9) return;
                if (k.name.toLowerCase().includes(v)) treffers.push({ naam: k.name, sub: kort(mapVan(k.path)), icoon: k.type === "dir" ? "folder" : "file", doe: () => openPad(k.path) });
                if (k.type === "dir") loop(k.path);
            }
        };
        loop(fs.homePath);
        return treffers;
    }
    const kort = (pad) => (pad === fs.homePath ? "Home" : pad.startsWith(`${fs.homePath}/`) ? pad.slice(fs.homePath.length + 1) : pad);

    function toonStart() {
        const veld = h("input", { type: "search", "aria-label": "Search apps and files", placeholder: "Search apps and files", autocomplete: "off", spellcheck: "false", enterkeyhint: "go" });
        const vak = h("div", { class: "os-start-vak" });
        const rij = (t) => h("button", { type: "button", class: "os-rij", onclick: t.doe }, icoon(t.icoon), h("span", { class: "os-rij-naam", text: t.naam }), h("span", { class: "os-stiltekst", text: t.sub }));
        const teken = () => {
            if (veld.value.trim()) {
                const treffers = vind(veld.value);
                vak.replaceChildren(treffers.length ? h("div", { class: "os-lijst" }, treffers.map(rij)) : h("p", { class: "os-leeg", text: "Nothing by that name." }));
                return;
            }
            const paden = recent.filter((p) => fs.exists(p)).slice(0, 4);
            vak.replaceChildren(
                h("h3", { text: "Apps" }),
                h("div", { class: "os-start-apps" }, APPS.map((a) => h("button", { type: "button", class: "os-start-app", onclick: () => open(a) }, h("span", { class: "os-tegel" }, icoon(a.icoon)), h("span", { text: a.naam })))),
                h("h3", { text: "Recent files" }),
                paden.length ? h("div", { class: "os-lijst" }, paden.map((p) => rij({ naam: basis(p), sub: kort(mapVan(p)), icoon: "file", doe: () => openPad(p) })))
                    : h("p", { class: "os-leeg", text: "Files you change show up here." }));
        };
        veld.addEventListener("input", teken);
        const p = paneel("os-start", "Start", h("div", { class: "os-zoek" }, icoon("search"), veld), vak,
            h("footer", {}, h("div", { class: "os-wieis" }, avatar(user), h("strong", { text: user.username })), laatste()));
        p.addEventListener("keydown", (e) => {
            const knoppen = [...vak.querySelectorAll("button")];
            const i = knoppen.indexOf(document.activeElement);
            if (e.key === "Enter" && e.target === veld && veld.value.trim() && knoppen[0]) {
                e.preventDefault();
                knoppen[0].click();
            } else if (e.key === "ArrowDown" && knoppen.length) {
                e.preventDefault();
                knoppen[Math.min(i + 1, knoppen.length - 1)].focus();
            } else if (e.key === "ArrowUp" && i >= 0) {
                e.preventDefault();
                (knoppen[i - 1] || veld).focus();
            }
        });
        teken();
        fly.toon(p, { opener: start, focus: () => veld.focus({ preventScroll: true }) });
    }

    /* ---------- rechts in de balk ---------- */
    function toonRegels() {
        const vol = document.fullscreenEnabled && h("button", { type: "button", class: "os-knop", onclick: () => {
            if (document.fullscreenElement) document.exitFullscreen();
            else document.documentElement.requestFullscreen().catch(() => meld("Your browser did not allow full screen."));
        } }, icoon("fullscreen"), h("span", { text: document.fullscreenElement ? "Leave full screen" : "Full screen" }));
        const p = paneel("os-p-rechts", "Quick controls", h("h2", { text: "Quick controls" }), uiterlijk.keuzes(), vol);
        fly.toon(p, { opener: regelKnop, focus: () => p.querySelector("input:checked").focus({ preventScroll: true }) });
    }

    function toonMeldingen() {
        const tijd = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
        const alle = meldingen.geschiedenis();
        const kop = h("h2", { tabindex: "-1", text: "Notifications" });
        const p = paneel("os-p-rechts", "Notifications", kop, alle.length
            ? h("ul", { class: "os-meldlijst" }, alle.map((m) => h("li", {}, h("p", { text: m.tekst }), h("time", { class: "os-stiltekst", text: tijd.format(m.op) }))))
            : h("p", { class: "os-leeg", text: "Nothing to report. Enjoy it." }));
        fly.toon(p, { opener: klokKnop, focus: () => kop.focus({ preventScroll: true }) });
    }

    /* ---------- luisteren ---------- */
    const opFs = (e) => {
        if (e.parentPath === fs.desktopPath) tekenIcons();
        if (!e.node || e.node.type !== "file" || !e.path.startsWith(`${fs.homePath}/`)) return;
        const i = recent.indexOf(e.path);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift(e.path);
        recent.length = Math.min(recent.length, 12);
    };
    for (const s of FS_SOORTEN) bus.on(s, opFs);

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
            vensters.herstel();
            tekenPagina();
        } else vensters.teken();
    };
    const toets = (e) => {
        if (el.hidden || !e.altKey || e.ctrlKey || e.metaKey || (e.code !== "BracketRight" && e.code !== "BracketLeft")) return;
        e.preventDefault();
        fly.sluit(false);
        vensters.draai(e.code === "BracketRight" ? 1 : -1);
    };
    window.addEventListener("resize", meet);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", meet);
    document.addEventListener("keydown", toets);

    os.dataset.schil = schil;
    tekenIcons();

    return {
        el,
        /** Het bureaublad komt in beeld: de eerste keer, of na het slot. */
        binnen(eerste) {
            meet();
            tekenPagina();
            const w = vensters.actief();
            if (w) vensters.kies(w);
            else (schil === "pocket" ? icons.querySelector("button") : start).focus({ preventScroll: true });
            if (eerste && uiterlijk.rustig() === false) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
        },
        stop() {
            fly.stop();
            stopKlok();
            vensters.stop();
            bus.clear();
            window.removeEventListener("resize", meet);
            if (window.visualViewport) window.visualViewport.removeEventListener("resize", meet);
            document.removeEventListener("keydown", toets);
        }
    };
}
