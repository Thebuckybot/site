// mount.js - hangt de drie spellen onder de Deck aan de pagina.
//
// Waarom dit een apart bestand is en niet in arcade.js staat: de spellen
// hoeven pas te bestaan als iemand er ook echt bij komt.
//
// Oversteken en Open Water worden pas geladen als de opening voorbij is
// (31-12-2026): hun wereld opbouwen kostte op een telefoon bijna een seconde,
// midden in de luiken. Wie eerder op Start drukt, wacht op het laden en speelt
// dan gewoon.

import { createWordle } from "./wordle.js";

const MINDER_BEWEGING = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Zet tekst in een aria-live-vak. textContent, nooit innerHTML. */
function statusIn(id) {
    const el = document.getElementById(id);
    return (tekst) => { if (el) el.textContent = tekst; };
}

/**
 * De streak, en waar hij NIET leeft.
 *
 * Hij staat in een variabele in deze module en nergens anders: geen
 * localStorage, geen server, geen profiel. Sluit je het tabblad, dan is hij
 * weg. Dat is met opzet en het is ook de enige eerlijke plek voor hem - een
 * streak die de browser bijhoudt kan de server niet controleren, dus hij mag
 * nooit ergens toe leiden. Hij is er voor de lol tijdens een sessie.
 *
 * Om diezelfde reden staat er "this session" bij op het scherm: niemand hoort
 * te denken dat hij ergens aan bouwt.
 */
function maakStreak(id) {
    const el = document.getElementById(id);
    let n = 0;
    const toon = () => {
        if (!el) return;
        el.textContent = n > 1 ? `Streak ${n} this session` : "";
    };
    return {
        raak() { n += 1; toon(); return n; },
        // De boot houdt zijn eigen streak bij (hij staat ook in zijn HUD) en
        // meldt de WAARDE. Die overnemen in plaats van er zelf bij op te tellen,
        // anders telt hetzelfde ding twee keer.
        zet(waarde) { n = Math.max(0, waarde | 0); toon(); },
        breek() { n = 0; toon(); },
        waarde() { return n; },
    };
}

/**
 * Een behendigheidsspel aan zijn canvas en knop hangen.
 *
 * DE KNOP DOET START EN STOP, want een spel dat begint zodra de pagina laadt is
 * op een lange pagina alleen maar lawaai, en iemand die verder wil scrollen moet
 * het kunnen stilzetten.
 */
function maakSpel(fabriek, canvas, knop, canvasId, statusId) {
    const zeg = statusIn(statusId);
    const streak = maakStreak(`${canvasId}-streak`);
    const spel = fabriek(canvas, { reducedMotion: MINDER_BEWEGING, onStatus: zeg });

    // Een gelukte poging telt op, een mislukte ronde zet hem terug. Wat "een
    // gelukte poging" is verschilt per spel en dat weet het spel zelf; hier
    // wordt alleen geteld.
    spel.on("score", () => streak.raak());
    spel.on("streak", (n) => streak.zet(n));

    spel.on("gameover", ({ score }) => {
        const had = streak.waarde();
        streak.breek();
        zeg(`Run over. Score ${score}.` + (had > 1 ? ` Streak of ${had} ended.` : "")
            + " Press Start to go again.");
        knop.textContent = "Start";
    });

    return {
        start() {
            if (!spel.isRunning()) {
                spel.start();
                knop.textContent = "Stop";
            }
            canvas.focus({ preventScroll: true });
        },
        stop() {
            if (!spel.isRunning()) return;
            spel.stop();
            knop.textContent = "Start";
            zeg("Paused.");
        },
        wissel() {
            if (spel.isRunning()) this.stop();
            else this.start();
        },
    };
}

/**
 * Het spel laden zodra `straks` klaar is, of eerder als iemand op Play of Start
 * drukt. `laad` geeft de fabriek van het spel.
 *
 * Het speelveld (`#stage-<naam>`) staat onder de kaarten en is dicht tot iemand
 * op Play drukt: dan gaat het open en begint het spel. Close pauzeert het en
 * klapt het veld weer dicht.
 */
function hangOp(laad, naam, straks) {
    const canvas = document.getElementById(`mg-${naam}`);
    const veld = document.getElementById(`stage-${naam}`);
    const knop = document.querySelector(`.mg-btn[data-game="${naam}"]`);
    const speel = document.querySelector(`[data-open="${naam}"]`);
    const sluit = document.querySelector(`[data-close="${naam}"]`);
    if (!canvas || !veld || !knop || !speel) return;
    const zeg = statusIn(`mg-${naam}-status`);

    let klaar = null;
    const spel = () => (klaar ??= laad().then(
        (fabriek) => maakSpel(fabriek, canvas, knop, `mg-${naam}`, `mg-${naam}-status`)));
    const doe = (actie) => spel().then(actie, () => {
        klaar = null;                 // volgende klik probeert opnieuw
        zeg("The game did not load. Reload the page to try again.");
    });
    knop.addEventListener("click", () => doe((s) => s.wissel()));
    speel.addEventListener("click", () => {
        veld.hidden = false;
        speel.setAttribute("aria-expanded", "true");
        veld.scrollIntoView({ block: "start" });
        // Intussen weer dichtgedaan (traag laden): dan niet starten.
        doe((s) => { if (!veld.hidden) s.start(); });
    });
    sluit?.addEventListener("click", () => {
        if (klaar) doe((s) => s.stop());
        veld.hidden = true;
        speel.setAttribute("aria-expanded", "false");
        speel.focus();
    });
    straks.then(spel).catch(() => { /* de knop meldt het als iemand speelt */ });
}

document.addEventListener("DOMContentLoaded", () => {
    const wordleRoot = document.getElementById("wordle-root");
    if (wordleRoot) {
        createWordle(wordleRoot, { onStatus: () => {} });
    }

    const opening = document.getElementById("arcade-opening");
    // Alleen de luiken, niet het vangnet op de laag zelf (arcade.css).
    const luiken = opening ? opening.getAnimations({ subtree: true }).filter((a) => a.effect.target !== opening) : [];
    const straks = Promise.allSettled(luiken.map((a) => a.finished));
    hangOp(() => import("./crossing.js").then((m) => m.createCrossing), "crossing", straks);
    hangOp(() => import("./boat.js").then((m) => m.createBoat), "boat", straks);
});
