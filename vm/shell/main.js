/**
 * vm.html: van lockscherm naar bureaublad en terug.
 *
 * Deze module weet drie dingen: wie er ingelogd is (van de server, nooit onthouden), of het lockscherm of het bureaublad te zien
 * is, en wanneer de sessie opnieuw nagekeken moet worden. De rest zit in desktop.js en de apps. Er wordt niets opgeslagen: geen
 * localStorage, sessionStorage, IndexedDB of cookie. Herladen is opnieuw beginnen.
 */
import { leesStart } from "../core/launch.js";
import { h } from "./dom.js";
import { maakWerkplek } from "./desktop.js";
import { maakKlok } from "./klok.js";
import { avatar, maakLock } from "./lock.js";
import { maakMeldingen } from "./meldingen.js";
import { leesSessie, loginLink, logUit } from "./session.js";

/** Bij terugkeer naar de tab kijken we de sessie na, maar niet vaker dan dit. */
const NAKIJKEN_NA_MS = 60000;
/** Een antwoord dat jonger is dan dit telt nog als "nu", voor wie alleen de verbinding wil zien. */
const VERS_MS = 10000;

export function start(body) {
    document.title = "Bucky VM";
    const klok = maakKlok();
    const os = h("div", { id: "os", class: "os", "data-stand": "boot", "data-effecten": "aan" });
    const toneel = h("div", { class: "os-toneel" });
    const meldingen = maakMeldingen();
    os.append(h("div", { class: "os-wall", "aria-hidden": "true" }), toneel, meldingen.el);
    body.append(os);

    const begin = leesStart(window.location.search);
    let user = null;
    let werkplek = null;
    let slot = null;
    let gekeken = 0;
    let bezig = false;
    /** Gaat omhoog zodra er iemand komt of gaat, en ook bij een klik op Sign out. Een antwoord van ervoor telt niet meer. */
    let tijdperk = 0;
    /** Er heeft op deze pagina al een bureaublad gestaan. */
    let gebruikt = false;

    function toonLock(stand) {
        if (slot) slot.el.remove();
        slot = maakLock({ stand, user, klok, login: loginLink(begin), onOpen: openen, onUit: uitloggenVanaf });
        if (werkplek) werkplek.el.hidden = true;
        meldingen.sluit(); // een melding noemt bestandsnamen; terug te lezen achter de klok
        toneel.prepend(slot.el);
        os.dataset.stand = "lock";
        slot.focus();
    }

    function toonBureau() {
        const nieuw = !werkplek;
        if (nieuw) {
            werkplek = maakWerkplek({ os, user, klok, meldingen, avatar, kijk, vergrendel: () => toonLock("slot"), uitloggen: uitloggenVanaf });
            gebruikt = true;
            toneel.append(werkplek.el);
        }
        slot.el.remove();
        slot = null;
        werkplek.el.hidden = false;
        os.dataset.stand = "desk";
        werkplek.binnen(nieuw, begin);
    }

    function ruimOp() {
        tijdperk += 1;
        if (werkplek) {
            werkplek.stop();
            werkplek.el.remove();
        }
        werkplek = null;
        user = null;
        meldingen.wis();
    }

    /** Vraag de server wie er is. Kwam of ging er intussen iemand, dan gaat dit antwoord over vroeger en is het null. */
    async function vraag() {
        const toen = tijdperk;
        const om = Date.now();
        const antwoord = await leesSessie();
        if (toen !== tijdperk) return null;
        if (antwoord.stand !== "stil") gekeken = om;
        return antwoord;
    }

    /** Verwerk wat de server zei. Geeft terug of deze gebruiker gewoon door kan. */
    function verwerk(antwoord) {
        if (!antwoord) return false;
        if (antwoord.stand === "in") {
            if (user && user.id === antwoord.user.id) return true;
            // Iemand anders, of opnieuw ingelogd: die krijgt nooit iets van de vorige te zien. De vensters gaan weg, en stond er al
            // een bureaublad, dan begint de hele pagina opnieuw. Zo kan ook in geen enkele module nog iets van de vorige staan.
            ruimOp();
            if (gebruikt) {
                window.location.reload();
                return false;
            }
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

    /** Een knop die op de server wacht. Zolang dat duurt doen de andere knoppen op het slot niets, en dat is te zien. */
    async function metKnop(knop, doe) {
        bezig = true;
        if (knop) knop.setAttribute("aria-busy", "true");
        if (slot) slot.wacht(knop);
        try {
            return await doe();
        } finally {
            bezig = false;
            if (knop) knop.removeAttribute("aria-busy");
            if (slot) slot.wacht(null);
        }
    }

    /** De knop op het lockscherm: ontgrendelen kijkt altijd eerst bij de server of de sessie er nog is. */
    async function openen(knop) {
        if (bezig) return;
        const vers = !werkplek && user && Date.now() - gekeken < NAKIJKEN_NA_MS;
        if (!vers && !(await metKnop(knop, async () => verwerk(await vraag())))) return;
        if (slot) toonBureau();
    }

    async function uitloggenVanaf(knop) {
        if (bezig) return;
        tijdperk += 1; // een vraag die nog onderweg is, mag je straks niet weer binnenzetten
        const uitslag = await metKnop(knop, logUit);
        if (uitslag === "uit") {
            ruimOp();
            toonLock("uit");
            return;
        }
        gekeken = 0;
        meldingen.meld(uitslag === "nee" ? "Could not sign out. You are still signed in." : "Bucky did not answer. You may still be signed in, so try again.");
    }

    async function terugInBeeld() {
        if (bezig || document.visibilityState !== "visible" || Date.now() - gekeken < NAKIJKEN_NA_MS || os.dataset.stand === "boot") return;
        const antwoord = await vraag();
        // Geen antwoord is geen reden om iemand midden in zijn werk eruit te zetten.
        if (antwoord && antwoord.stand !== "stil" && !bezig) verwerk(antwoord);
    }

    /** Is er verbinding? "in", "uit" of "stil". Blijkt de sessie weg, dan gaat meteen het slot erop. `nu` slaat het geheugen over. */
    async function kijk(nu = false) {
        if (!nu && user && Date.now() - gekeken < VERS_MS) return "in";
        const antwoord = await vraag();
        if (!antwoord) return "stil";
        if (antwoord.stand !== "stil" && !bezig) verwerk(antwoord);
        return antwoord.stand;
    }

    document.addEventListener("visibilitychange", terugInBeeld);
    window.addEventListener("pageshow", (e) => {
        if (!e.persisted) return;
        // Terug met de knop van de browser: intussen kan er uitgelogd zijn. Dus eerst het slot, en dan pas kijken.
        if (werkplek && !slot) toonLock("slot");
        gekeken = 0;
        terugInBeeld();
    });

    toneel.append(h("main", { class: "os-boot" }, h("p", { text: "Bucky VM" }), h("div", { class: "os-boot-balk", "aria-hidden": "true" })));
    vraag().then((antwoord) => {
        toneel.replaceChildren();
        verwerk(antwoord);
    });
}
