/**
 * De rondleiding bij de eerste start (G-1, ontwerp-vm.md 49): op een groot scherm zes wolkjes bij wat ze noemen, op een telefoon vier
 * kaarten onderin. Niets wordt tegengehouden: alles eromheen blijft te gebruiken. Skip, Back en Next; Escape in een wolkje is Skip.
 *
 * Klaar of overgeslagen is `help.tour_done`: bij wie bewaart op het account, bij een gast tot de tab dichtgaat. Daarna komt hij niet meer
 * vanzelf, wel uit Help. Uit zichzelf verzet hij de focus niet; uit Help komt de focus erheen.
 */
import { h, klem, nieuwId, zetMaten } from "./dom.js";

export const SLEUTEL = "help.tour_done";

/** `bij`: waar het wolkje bij hoort. Staat dat niet in beeld, dan komt het gewoon onderaan. */
const GROOT = [
    { bij: ".os-bar", titel: "The taskbar", tekst: "Your apps are here. Start lists all of them, and the clock opens your notifications." },
    { bij: '.os-bar [data-id="files"]', titel: "Files", tekst: "Your folders and files. What you delete goes to the Trash for 30 days, so you can get it back." },
    { bij: '.os-bar [data-id="terminal"]', titel: "Terminal", tekst: "Commands and scripts on the same files. Type help to see them." },
    { bij: ".os-startknop", titel: "Help", tekst: "Help is in Start. The question mark in every window title opens the article for that app." },
    { bij: '.os-bar [data-id="settings"]', titel: "Settings", tekst: "Background, text size, motion, notifications and more." },
    { bij: ".os-wieknop", titel: "My profile", tekst: "Your account: lock or sign out here. Your profile and computer name are in Settings, under Account." }
];
const TELEFOON = [
    { bij: ".os-tabs", titel: "Home, Open, Profile", tekst: "Home shows your apps. Open shows what is running. Profile is your account. The back button of your phone goes one step back." },
    { bij: '.os-icons [data-id="files"]', titel: "Files and Terminal", tekst: "Tap an app to open it. Deleted files go to the Trash for 30 days." },
    { bij: '.os-icons [data-id="help"]', titel: "Help", tekst: "Help has an article for every app. The question mark in an app title opens its article." },
    { bij: '.os-tabs [data-tab="profile"]', titel: "Profile", tekst: "Your account: lock or sign out here. Your computer name is in Settings, under Account." }
];

export function maakRondleiding({ os, werk, schil, opslag, zeg, naarWerk }) {
    let stap = -1;
    let gemarkeerd = null;
    const stappen = () => (schil() === "pocket" ? TELEFOON : GROOT);
    const titelId = nieuwId("os-rond-titel");
    const teller = h("p", { class: "os-stiltekst" });
    const kop = h("h2", { id: titelId });
    const tekst = h("p", {});
    const bOver = h("button", { type: "button", class: "os-stil", "data-rond": "skip", text: "Skip tour", onclick: () => klaar() });
    const bTerug = h("button", { type: "button", class: "os-knop", "data-rond": "back", text: "Back", onclick: () => ga(stap - 1) });
    const bVerder = h("button", { type: "button", class: "os-knop", "data-rond": "next", onclick: () => (stap + 1 >= stappen().length ? klaar() : ga(stap + 1)) });
    const el = h("section", { class: "os-rondleiding", role: "dialog", "aria-modal": "false", "aria-labelledby": titelId },
        teller, kop, tekst, h("div", { class: "os-rond-knoppen" }, bOver, h("span", { class: "os-rek" }), bTerug, bVerder));
    el.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        klaar();
    });

    function markeer(doel) {
        if (gemarkeerd) gemarkeerd.classList.remove("is-rond");
        gemarkeerd = doel;
        if (doel) doel.classList.add("is-rond");
    }

    function plaats() {
        if (stap < 0 || !el.isConnected) return;
        const s = stappen()[stap];
        const doel = os.querySelector(s.bij);
        const zichtbaar = doel && doel.checkVisibility();
        markeer(zichtbaar ? doel : null);
        // Op een telefoon staat de kaart onderin; Home houdt zoveel ruimte vrij, zodat je er nog bij kunt (os.css).
        if (schil() === "pocket") return void zetMaten(os, { "--rond-hoogte": `${Math.ceil(el.getBoundingClientRect().height)}px` });
        const w = werk.getBoundingClientRect();
        const m = el.getBoundingClientRect();
        const r = zichtbaar ? doel.getBoundingClientRect() : null;
        const midden = r ? r.left + r.width / 2 - w.left : w.width / 2;
        const boven = os.dataset.balk === "top";
        zetMaten(el, { "--x": `${Math.round(klem(midden - m.width / 2, 8, Math.max(8, w.width - m.width - 8)))}px`,
            "--y": `${Math.round(boven ? 8 : Math.max(8, w.height - m.height - 8))}px` });
    }

    /** Nooit helemaal over wat de focus heeft (WCAG 2.2, 2.4.11): dan naar de andere rand. */
    function wijk(e) {
        if (stap < 0 || el.contains(e.target) || schil() === "pocket") return;
        const r = e.target.getBoundingClientRect();
        const k = el.getBoundingClientRect();
        if (r.top < k.top || r.bottom > k.bottom || r.left < k.left || r.right > k.right) return;
        const hoog = werk.getBoundingClientRect().height;
        zetMaten(el, { "--y": `${os.dataset.balk === "top" ? Math.round(Math.max(8, hoog - k.height - 8)) : 8}px` });
    }

    function ga(n) {
        const lijst = stappen();
        stap = klem(n, 0, lijst.length - 1);
        const s = lijst[stap];
        teller.textContent = `Step ${stap + 1} of ${lijst.length}`;
        kop.textContent = s.titel;
        tekst.textContent = s.tekst;
        bTerug.hidden = stap === 0;
        bVerder.textContent = stap + 1 >= lijst.length ? "Done" : "Next";
        plaats();
        zeg(`Tour, step ${stap + 1} of ${lijst.length}: ${s.titel}. ${s.tekst}`);
        // Was de focus op Back en is die knop nu weg, dan naar Next.
        if (bTerug.hidden && document.activeElement === bTerug) bVerder.focus({ preventScroll: true });
    }

    function start({ focus = false } = {}) {
        if (!el.isConnected) werk.append(el);
        os.addEventListener("focusin", wijk);
        el.hidden = false;
        ga(0);
        if (focus) bVerder.focus({ preventScroll: true });
    }

    function weg() {
        const binnen = el.contains(document.activeElement);
        stap = -1;
        markeer(null);
        os.removeEventListener("focusin", wijk);
        el.remove();
        return binnen;
    }

    /** Klaar of overgeslagen: niet meer vanzelf. */
    function klaar() {
        const binnen = weg();
        if (!opslag.waarde(SLEUTEL)) opslag.instelling(SLEUTEL, true);
        if (binnen) naarWerk();
    }

    return {
        start,
        /** Na een schilwissel: dezelfde stap, met de teksten en de plek van die schil. */
        herteken() {
            if (stap >= 0 && el.isConnected) ga(stap);
        },
        opnieuwPlaatsen: plaats,
        /** Alleen als je hem ziet: de terugknop sluit niets wat niet in beeld staat. */
        open: () => stap >= 0 && el.isConnected && el.checkVisibility(),
        stop: weg
    };
}
