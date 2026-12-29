/**
 * Slepen met de muis: rijen naar een map in de lijst, een plek, een stuk van het pad, een tab of de prullenbak. Met Ctrl of Option wordt het
 * een kopie. Met een vinger schuift de lijst gewoon. Alles wat je kunt slepen, kan ook met "Move to...".
 *
 * Dit is met opzet niet het slepen van de browser zelf: in Firefox begint dat niet op een knop, en de naam van elke rij is een knop.
 */
import { h, klem, zetMaten } from "../dom.js";

/** Zoveel mag de muis bewegen voor een klik slepen heet. */
const SPELING = 6;
/** Zo dicht bij de rand schuift de lijst mee, met zoveel per keer. */
const RAND = 28;
const SCHUIF = 10;

/**
 * `begin(pad)` geeft de naam van wat er mee gaat, of niets als dat niet kan. `doel(el, kopie)` geeft { el, naam, doe } als je het daar los mag laten.
 */
export function maakSlepen({ el, lijst, bij, begin, doel }) {
    const blok = h("div", { class: "os-files-sleep", "aria-hidden": "true", hidden: true });
    /** De knop is ingedrukt op deze rij. */
    let pak = null;
    let naam = null;
    let raak = null;
    let muis = null;
    let klok = 0;
    el.append(blok);

    const kopie = (e) => e.ctrlKey || e.altKey;
    function toon(e) {
        const onder = document.elementFromPoint(muis.x, muis.y);
        const nieuw = onder && el.contains(onder) ? doel(onder, kopie(e)) : null;
        if (raak) raak.el.classList.remove("is-doel");
        raak = nieuw;
        if (raak) raak.el.classList.add("is-doel");
        blok.textContent = raak ? `${kopie(e) ? "Copy" : "Move"} ${naam} to ${raak.naam}` : naam;
        blok.classList.toggle("is-raak", Boolean(raak));
        const r = el.getBoundingClientRect();
        const f = el.offsetWidth ? r.width / el.offsetWidth : 1;      // Scale in Settings: de muis telt in schermpixels, dit vak niet
        zetMaten(blok, { "--x": `${Math.round(klem((muis.x - r.left) / f + 14, 4, Math.max(4, r.width / f - blok.offsetWidth - 4)))}px`, "--y": `${Math.round(klem((muis.y - r.top) / f + 14, 4, r.height / f - blok.offsetHeight - 4))}px` });
    }
    function schuif() {
        const r = lijst.getBoundingClientRect();
        if (muis.x > r.left && muis.x < r.right) lijst.scrollTop += muis.y < r.top + RAND ? -SCHUIF : muis.y > r.bottom - RAND ? SCHUIF : 0;
    }
    function stop() {
        clearInterval(klok);
        if (raak) raak.el.classList.remove("is-doel");
        blok.hidden = true;
        el.classList.remove("is-sleep");
        pak = naam = raak = muis = null;
    }

    const neer = (e) => {
        if (pak) stop();
        if (e.button !== 0 || e.pointerType === "touch" || e.target.closest(".os-icoonknop, .os-vink, .is-naam, thead")) return;
        const pad = bij(e.target);
        if (pad) pak = { x: e.clientX, y: e.clientY, pad, nr: e.pointerId };
    };
    const beweeg = (e) => {
        if (!pak || e.pointerId !== pak.nr) return;
        if (!(e.buttons & 1)) return void stop();
        if (naam === null) {
            if (Math.hypot(e.clientX - pak.x, e.clientY - pak.y) < SPELING) return;
            naam = begin(pak.pad);
            if (!naam) return void stop();
            el.setPointerCapture(pak.nr);           // ook buiten het venster horen we dat je loslaat
            el.classList.add("is-sleep");
            blok.hidden = false;
            klok = setInterval(schuif, 30);
        }
        muis = { x: e.clientX, y: e.clientY };
        toon(e);
    };
    const los = (e) => {
        if (!pak || e.pointerId !== pak.nr) return;
        const klaar = naam !== null && raak;
        if (naam !== null) {
            // De klik die nog volgt hoort bij het slepen en kiest of opent dus niets.
            const slik = (k) => { k.stopPropagation(); k.preventDefault(); };
            window.addEventListener("click", slik, true);
            setTimeout(() => window.removeEventListener("click", slik, true));
        }
        const doe = klaar && raak.doe;
        stop();
        if (doe) doe(kopie(e));
    };
    const toets = (e) => {
        if (naam === null || !muis) return;
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            stop();
        } else toon(e);                              // Ctrl erbij of eraf: het wordt een kopie, of juist niet
    };
    lijst.addEventListener("pointerdown", neer);
    const overal = [["pointermove", beweeg], ["pointerup", los], ["pointercancel", stop], ["keydown", toets], ["keyup", toets]];
    for (const [soort, doe] of overal) document.addEventListener(soort, doe, true);
    return {
        stop() {
            stop();
            for (const [soort, doe] of overal) document.removeEventListener(soort, doe, true);
        }
    };
}
