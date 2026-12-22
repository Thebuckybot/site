/**
 * vm.html, fase 1a: van lockscherm naar bureaublad en terug.
 *
 * Deze module weet drie dingen: wie er ingelogd is (van de server, nooit onthouden), of het lockscherm of het bureaublad te zien
 * is, en wanneer de sessie opnieuw nagekeken moet worden. De rest zit in desktop.js en de apps. Er wordt niets opgeslagen: geen
 * localStorage, sessionStorage, IndexedDB of cookie. Herladen is opnieuw beginnen.
 */
import { h } from "./dom.js";
import { maakWerkplek } from "./desktop.js";
import { maakKlok } from "./klok.js";
import { avatar, maakLock } from "./lock.js";
import { maakMeldingen } from "./meldingen.js";
import { leesSessie, logUit } from "./session.js";

/** Bij terugkeer naar de tab kijken we de sessie na, maar niet vaker dan dit. */
const NAKIJKEN_NA_MS = 60000;

export function start(body) {
    document.title = "Bucky VM";
    const klok = maakKlok();
    const os = h("div", { id: "os", class: "os", "data-stand": "boot", "data-effecten": "aan" });
    const toneel = h("div", { class: "os-toneel" });
    const meldingen = maakMeldingen();
    os.append(h("div", { class: "os-wall", "aria-hidden": "true" }), toneel, meldingen.el);
    body.append(os);

    let user = null;
    let werkplek = null;
    let slot = null;
    let gekeken = 0;
    let bezig = false;

    function toonLock(stand) {
        if (slot) slot.el.remove();
        slot = maakLock({ stand, user, klok, onOpen: openen, onUit: uitloggenVanaf });
        if (werkplek) werkplek.el.hidden = true;
        meldingen.sluit(); // een melding noemt bestandsnamen; terug te lezen achter de klok
        toneel.prepend(slot.el);
        os.dataset.stand = "lock";
        slot.focus();
    }

    function toonBureau() {
        const nieuw = !werkplek;
        if (nieuw) {
            werkplek = maakWerkplek({ os, user, klok, meldingen, avatar, vergrendel: () => toonLock("slot"), uitloggen: uitloggenVanaf });
            toneel.append(werkplek.el);
        }
        slot.el.remove();
        slot = null;
        werkplek.el.hidden = false;
        os.dataset.stand = "desk";
        werkplek.binnen(nieuw);
    }

    function ruimOp() {
        if (werkplek) {
            werkplek.stop();
            werkplek.el.remove();
        }
        werkplek = null;
        user = null;
        meldingen.wis();
    }

    /** Verwerk wat de server zei. Geeft terug of deze gebruiker gewoon door kan. */
    function verwerk(antwoord) {
        gekeken = Date.now();
        if (antwoord.stand === "in") {
            const zelfde = user && user.id === antwoord.user.id;
            if (zelfde) return true;
            // Iemand anders: die krijgt nooit de vensters en bestanden van de vorige te zien.
            ruimOp();
            user = antwoord.user;
            toonLock("welkom");
        } else if (antwoord.stand === "uit") {
            const was = Boolean(user);
            ruimOp();
            toonLock(was ? "verlopen" : "uit");
        } else if (!user || slot) {
            toonLock("stil");
        }
        return false;
    }

    async function nakijken() {
        if (bezig) return false;
        bezig = true;
        try {
            return verwerk(await leesSessie());
        } finally {
            bezig = false;
        }
    }

    /** De knop op het lockscherm: ontgrendelen kijkt altijd eerst bij de server of de sessie er nog is. */
    async function openen(knop) {
        const vers = !werkplek && user && Date.now() - gekeken < NAKIJKEN_NA_MS;
        if (vers) return toonBureau();
        knop.setAttribute("aria-busy", "true");
        const door = await nakijken();
        knop.removeAttribute("aria-busy");
        if (door && slot) toonBureau();
        return undefined;
    }

    async function uitloggenVanaf(knop) {
        if (bezig) return;
        bezig = true;
        if (knop) knop.setAttribute("aria-busy", "true");
        const gelukt = await logUit();
        bezig = false;
        if (knop) knop.removeAttribute("aria-busy");
        if (!gelukt) {
            meldingen.meld("Could not sign out. You are still signed in.");
            return;
        }
        ruimOp();
        toonLock("uit");
    }

    async function terugInBeeld() {
        if (document.visibilityState !== "visible" || Date.now() - gekeken < NAKIJKEN_NA_MS || os.dataset.stand === "boot") return;
        const antwoord = await leesSessie();
        // Geen antwoord is geen reden om iemand midden in zijn werk eruit te zetten.
        if (antwoord.stand !== "stil" && !bezig) verwerk(antwoord);
    }

    document.addEventListener("visibilitychange", terugInBeeld);
    window.addEventListener("pageshow", (e) => {
        if (!e.persisted) return;
        gekeken = 0;
        terugInBeeld();
    });

    toneel.append(h("main", { class: "os-boot" }, h("p", { text: "Bucky VM" }), h("div", { class: "os-boot-balk", "aria-hidden": "true" })));
    leesSessie().then((antwoord) => {
        toneel.replaceChildren();
        verwerk(antwoord);
    });
}
