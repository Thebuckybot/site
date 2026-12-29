/**
 * Apps die pas worden opgehaald als je ze opent, en het scherm voor een app die niet start.
 *
 * Een fout in een app blijft in zijn eigen venster: de rest van het bureaublad merkt er niets van.
 */
import { h } from "../dom.js";
import { icoon } from "../icons.js";

/** Het venster van een app die het niet doet, met een knop om het nog eens te proberen. */
export function foutVlak(app, opnieuw) {
    const knop = h("button", { type: "button", class: "os-knop", onclick: opnieuw, text: "Try again" });
    return {
        el: h("div", { class: "os-midden", role: "alert" }, icoon("warn"), h("h3", { text: `${app.naam} did not start` }),
            h("p", { class: "os-stiltekst", text: "The rest of your desktop is fine." }), knop),
        focus: () => knop.focus({ preventScroll: true })
    };
}

/** `kop` is wat de schil moet weten voordat de app er is; `haal` haalt de module op en geeft zijn `maak`. */
export function laat(kop, haal) {
    return {
        ...kop,
        maak(ctx) {
            const el = h("div", { class: "os-laat", tabindex: "-1" });
            const vragen = [];
            let app = null;
            let weg = false;
            const zet = (nieuw) => {
                const hier = document.activeElement === el || (el.contains(document.activeElement) && el !== document.activeElement);
                app = nieuw;
                el.replaceChildren(app.el);
                if (hier && app.focus && ctx.schil() !== "pocket") app.focus();
            };
            const probeer = async () => {
                const bezig = h("p", { class: "os-midden os-stiltekst", text: `Opening ${kop.naam}…` });
                if (el.contains(document.activeElement)) el.focus({ preventScroll: true });
                el.replaceChildren(bezig);
                try {
                    const maak = await haal();
                    if (weg) return;
                    zet(maak(ctx));
                    for (const v of vragen.splice(0)) if (app.vraag) app.vraag(v);
                } catch (e) {
                    console.error(`${kop.naam} did not start`, e);
                    if (!weg) zet(foutVlak(kop, probeer));
                }
            };
            probeer();
            return {
                el,
                focus: () => (app && app.focus ? app.focus() : el.focus({ preventScroll: true })),
                vraag: (v) => { if (app && app.vraag) app.vraag(v); else vragen.push(v); },
                vuil: () => (app && app.vuil ? app.vuil() : false),
                terug: () => Boolean(app && app.terug && app.terug()),
                stop: (reden) => {
                    weg = true;
                    if (app && app.stop) app.stop(reden);
                }
            };
        }
    };
}
