/** Een klok voor de hele schil: elk getoond uur loopt mee, en er tikt maar een timer, precies op de minuut. */
import { h } from "./dom.js";

export function maakKlok() {
    const tijdVorm = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
    const datumVorm = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const kortVorm = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
    const luisteraars = new Set();
    const nu = () => new Date();

    function vast(klasse, vorm) {
        const el = h("time", { class: klasse, text: vorm.format(nu()) });
        const bij = () => {
            if (el.isConnected) el.textContent = vorm.format(nu());
            else luisteraars.delete(bij);
        };
        // Pas na het ophangen in de pagina telt `isConnected`.
        queueMicrotask(() => luisteraars.add(bij));
        return el;
    }

    function tik() {
        for (const bij of [...luisteraars]) bij();
        setTimeout(tik, 60000 - (Date.now() % 60000) + 20);
    }
    setTimeout(tik, 60000 - (Date.now() % 60000) + 20);
    document.addEventListener("visibilitychange", () => { for (const bij of [...luisteraars]) bij(); });

    return {
        tijd: () => vast("os-clock", tijdVorm),
        datum: () => vast("os-date", datumVorm),
        kort: () => vast("os-date", kortVorm),
        bij: (fn) => { luisteraars.add(fn); return () => luisteraars.delete(fn); },
        tekst: () => `${tijdVorm.format(nu())}, ${datumVorm.format(nu())}`
    };
}
