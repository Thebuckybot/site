/** Een klok voor de hele schil: elk getoond uur loopt mee, en er tikt maar een timer, precies op de minuut. */
import { h } from "./dom.js";

const VORMEN = {
    tijd: { hour: "2-digit", minute: "2-digit" },
    datum: { weekday: "long", day: "numeric", month: "long" },
    kort: { weekday: "short", day: "numeric", month: "short" }
};

export function maakKlok() {
    let vormen = {};
    let zoneNu;
    /** De tijdzone uit Settings, of die van de computer. Een naam die deze browser niet kent, telt als die van de computer. */
    function zone(naam) {
        zoneNu = naam;
        const maak = (soort, z) => new Intl.DateTimeFormat("en-GB", { ...VORMEN[soort], ...(z && { timeZone: z }) });
        vormen = Object.fromEntries(Object.keys(VORMEN).map((soort) => {
            try {
                return [soort, maak(soort, naam)];
            } catch (_e) {
                return [soort, maak(soort)];
            }
        }));
    }
    zone();
    const luisteraars = new Set();
    const nu = () => new Date();

    function vast(klasse, soort) {
        const el = h("time", { class: klasse, text: vormen[soort].format(nu()) });
        const bij = () => {
            if (el.isConnected) el.textContent = vormen[soort].format(nu());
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
        tijd: () => vast("os-clock", "tijd"),
        datum: () => vast("os-date", "datum"),
        kort: () => vast("os-date", "kort"),
        bij: (fn) => { luisteraars.add(fn); return () => luisteraars.delete(fn); },
        tekst: () => `${vormen.tijd.format(nu())}, ${vormen.datum.format(nu())}`,
        /** Een andere tijdzone: alles wat er staat, meteen opnieuw. */
        zone(naam) {
            if (naam === zoneNu) return;
            zone(naam);
            for (const bij of [...luisteraars]) bij();
        },
        /** Een tijdstip zoals de klok hem toont (achter de klok, en waar een moment bij hoort). */
        uur: (moment) => vormen.tijd.format(moment)
    };
}
