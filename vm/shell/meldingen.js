/**
 * Meldingen: hoogstens twee tegelijk in beeld, in het ene role="status"-gebied van de pagina, en daarna terug te lezen in het
 * meldingencentrum (meldcentrum.js). Een melding met een knop (Undo) blijft langer staan, en zolang je hem aanwijst of er met Tab in
 * staat blijft hij.
 *
 * Hoe lang een melding blijft, en of hij in beeld komt, is een instelling (Settings, System). Staan de banners uit, of staat Do not
 * disturb aan, dan wordt hij alleen voorgelezen en terug te lezen, behalve als er iets op het spel staat: een knop erbij, of werk dat
 * verloren kan gaan. Een bron die je uitzet, is ook niet te horen en telt niet als ongelezen; in het centrum staat hij wel.
 *
 * Op slot komt er niets van een app in beeld: een melding noemt bestandsnamen. Wat een knop heeft of belangrijk is, komt na het
 * ontgrendelen. De geschiedenis bewaart de tekst, nooit de knop: een oude knop "Sign out anyway" mag niet nog eens te klikken zijn.
 */
import { h } from "./dom.js";
import { icoon } from "./icons.js";

const KORT_MS = 5000;
const LANG_MS = 14000;
export const BEWAAR = 50;
const TEGELIJK = 2;
/** Wat de VM zelf zegt, of over bewaren, is nooit uit te zetten. */
export const dempbaar = (bron) => bron !== "system" && bron !== "saving";

export function maakMeldingen() {
    // Niet atomic: bij twee meldingen leest een schermlezer alleen de nieuwe voor, niet allebei opnieuw.
    // `stil` is alleen te horen: iets dat op het scherm al te zien is, zoals hoeveel er gevonden is.
    const stil = h("p", { class: "os-lezer" });
    const el = h("div", { class: "os-toasts", role: "status", "aria-atomic": "false" }, stil);
    let geschiedenis = [];
    let nr = 0;
    let nietStoren = false;
    let gedempt = new Set();
    let opSlot = false;
    /** Kwam op slot binnen en moet na het ontgrendelen nog in beeld. */
    let wacht = [];
    const volgers = new Set();
    const zegVolgers = () => { for (const v of [...volgers]) v(); };
    /** Waar je was voor je met Tab in een melding kwam. Is die melding weg, dan ga je daar verder. */
    let vorige = null;
    el.addEventListener("focusin", (e) => { if (!el.contains(e.relatedTarget)) vorige = e.relatedTarget; });
    // Met de muis blijft de focus waar hij was: je klikt een melding weg, en de toetsen doen nog steeds wat ze deden.
    el.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
    function weg(toast) {
        const had = toast.contains(document.activeElement);
        toast.remove();
        if (had && vorige && vorige.isConnected) vorige.focus({ preventScroll: true });
    }

    const sluit = () => {
        stil.textContent = "";
        el.replaceChildren(stil);
    };

    /** `ms` 0: tot je hem wegklikt. */
    let keus = { banners: true, ms: KORT_MS };

    function toon(tekst, actie) {
        const toast = h("div", { class: "os-toast" }, h("p", { text: tekst }), h("div", { class: "os-toast-knoppen" },
            actie && h("button", { type: "button", class: "os-knop", text: actie.naam, onclick: () => { weg(toast); actie.doe(); } }),
            h("button", { type: "button", class: "os-icoonknop", "aria-label": "Dismiss", onclick: () => weg(toast) }, icoon("close"))));
        for (const oud of [...el.querySelectorAll(".os-toast")].slice(0, 1 - TEGELIJK)) weg(oud);
        el.append(toast);
        // Een knop krijgt altijd meer tijd, en "tot je hem wegklikt" geldt voor alles.
        const ms = keus.ms === 0 ? 0 : actie ? Math.max(LANG_MS, keus.ms * 2) : keus.ms;
        const loop = () => setTimeout(() => {
            if (!toast.isConnected) return;
            // Wie een andere tab bekijkt, heeft hem nog niet gezien. De tijd gaat dan pas in als hij terug is.
            if (document.hidden) document.addEventListener("visibilitychange", loop, { once: true });
            else if (toast.matches(":hover, :focus-within")) loop();
            else toast.remove();
        }, ms);
        if (ms) loop();
    }

    function meld(tekst, actie, belangrijk = false, bron = "system") {
        const uitgezet = dempbaar(bron) && gedempt.has(bron);
        geschiedenis.unshift({ id: nr += 1, tekst, bron, op: new Date(), gelezen: uitgezet });
        geschiedenis.length = Math.min(geschiedenis.length, BEWAAR);
        zegVolgers();
        const moet = Boolean(actie) || belangrijk;
        if (opSlot && bron !== "system") {
            if (moet) wacht = [...wacht, [tekst, actie]].slice(-TEGELIJK);
            return;
        }
        if (!moet && uitgezet) return;
        if (!moet && (!keus.banners || nietStoren)) return void (stil.textContent = tekst);
        toon(tekst, actie);
    }

    return {
        el,
        meld,
        stel({ banners = true, ms = KORT_MS } = {}) { keus = { banners, ms }; },
        zeg(tekst) { stil.textContent = tekst; },
        sluit,
        /** Het slot gaat erop of eraf. */
        vergrendel(aan) {
            opSlot = aan;
            if (aan) return;
            for (const [tekst, actie] of wacht.splice(0)) toon(tekst, actie);
        },
        geschiedenis: () => geschiedenis,
        ongelezen: () => geschiedenis.filter((m) => !m.gelezen).length,
        gezien() {
            // Op slot staat het centrum misschien nog open, maar er kijkt niemand naar.
            if (opSlot || !geschiedenis.some((m) => !m.gelezen)) return;
            for (const m of geschiedenis) m.gelezen = true;
            zegVolgers();
        },
        haalWeg(id) {
            geschiedenis = geschiedenis.filter((m) => m.id !== id);
            zegVolgers();
        },
        leeg() {
            geschiedenis = [];
            zegVolgers();
        },
        nietStoren: () => nietStoren,
        zetNietStoren(aan) {
            nietStoren = Boolean(aan);
            zegVolgers();
        },
        gedempt: () => [...gedempt],
        zetGedempt(lijst) {
            gedempt = new Set(lijst.filter((b) => typeof b === "string" && dempbaar(b)));
            zegVolgers();
        },
        bij(fn) {
            volgers.add(fn);
            return () => volgers.delete(fn);
        },
        /** Uitloggen: niets van de vorige blijft. */
        wis() {
            sluit();
            geschiedenis = [];
            wacht = [];
            nietStoren = false;
            gedempt = new Set();
            opSlot = false;
            zegVolgers();
        }
    };
}
