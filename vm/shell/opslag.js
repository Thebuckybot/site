/**
 * De opslag van de VM: wat de speler maakt staat bij Bucky, en is er na herladen weer. Alleen na zijn eigen keuze (keuze.js) en vanaf 16
 * jaar; de server kijkt dat bij elke keer bewaren opnieuw na. Wie die keuze niet maakt is gast: dan gaat er niets naar de server.
 *
 * Een wijziging gaat meteen weg, en daarna hooguit eens per twee seconden: steeds het hele verschil in een keer (vergelijk.js). Antwoordt
 * de server niet, dan staat dat er, en blijft de VM het proberen. In deze browser staat hooguit een ding: de instellingen die bij het
 * apparaat horen, onder `bucky.vm.device.v1`, en ook dat pas na de keuze.
 */
import { API_URL } from "../../js/config.js";
import { fetchMetDeadline } from "../../js/sessie.js";
import { basis } from "./bestanden.js";
import { maakVergelijker, zelfde } from "./vergelijk.js";

/** De tekst in keuze.js. Verandert die, dan verandert dit nummer, ook bij de server (services/vm_storage.py). */
const TEKSTVERSIE = "2026-12-23";
const APPARAAT = "bucky.vm.device.v1";
const TUSSEN_MS = 2000;
/** Zolang de server niet antwoordt: na zoveel tijd weer, de laatste steeds opnieuw. */
const OPNIEUW_MS = [5000, 15000, 60000];
const VERVERS_MS = 60000;
/** Een verzoek mag de tab overleven als het klein is; de browser staat 64 KB toe voor alles samen. */
const MAX_KEEPALIVE = 60000;
const STIL = "Bucky did not answer. Try again in a minute.";

const inBytes = (lichaam) => new TextEncoder().encode(JSON.stringify(lichaam));
const zin = (r) => (typeof r.body.error === "string" ? r.body.error : STIL);

/**
 * De server, voor een speler. Elk verzoek noemt zijn id. Is in een andere tab intussen iemand anders ingelogd, dan weigert de server
 * het verzoek, en komt het werk van de een nooit bij de ander terecht (scope="self" in backend/api/route_policy.py).
 */
export function maakKluis(user) {
    /** Geeft { ok, status, body }; status 0 als er geen bruikbaar antwoord kwam. */
    async function vraag(methode, pad, lichaam) {
        const lading = lichaam && inBytes(lichaam);
        try {
            const res = await fetchMetDeadline(`${API_URL}/api/vm/${pad}?user_id=${encodeURIComponent(user.id)}`, {
                method: methode, credentials: "include",
                ...(lading && { body: lading, headers: { "Content-Type": "application/json" }, keepalive: lading.length < MAX_KEEPALIVE })
            });
            return { ok: res.ok, status: res.status, body: (await res.json()) || {} };
        } catch (_e) {
            return { ok: false, status: 0, body: {} };
        }
    }
    return {
        vraag,
        /** Staat bewaren aan, en mag het? `null` als de server daar nu geen antwoord op heeft. */
        async keuze() {
            const r = await vraag("GET", "storage");
            return r.ok ? r.body : null;
        },
        /** "Save my workstation". Geeft `null` als het gelukt is, en anders de zin die uitlegt waarom niet. */
        async kies(age16) {
            const r = await vraag("PUT", "storage", { save: true, text_version: TEKSTVERSIE, age_16: age16 });
            return r.ok ? null : zin(r);
        },
        /** Alles wat er bewaard is, of `null` als dat niet te lezen was. */
        async haal() {
            const [bestanden, instellingen] = await Promise.all([vraag("GET", "files"), vraag("GET", "settings")]);
            return bestanden.ok && instellingen.ok ? { ...bestanden.body, s: instellingen.body.s } : null;
        }
    };
}

/** De instellingen van dit apparaat. Een browser zonder opslag, of met rommel erin, is een browser zonder instellingen. */
function leesApparaat() {
    try {
        const { s } = JSON.parse(window.localStorage.getItem(APPARAAT));
        return s && typeof s === "object" ? s : {};
    } catch (_e) {
        return {};
    }
}
function schrijfApparaat(s) {
    try {
        if (Object.keys(s).length) window.localStorage.setItem(APPARAAT, JSON.stringify({ v: 1, s }));
        else window.localStorage.removeItem(APPARAAT);
    } catch (_e) { /* dan geldt het alleen voor nu */ }
}

/**
 * `bewaard` komt van `kluis.haal()`, met `mag` (er mag ook iets bij), of is `null` voor een gast. `geweigerd` kijkt na of de sessie er
 * nog is. Het bestandssysteem is nog zoals de VM begint; na deze aanroep staat het werk van de speler erin.
 */
export function maakOpslag({ fs, bus, kluis, bewaard, meld, geweigerd }) {
    const boek = maakVergelijker(fs);
    const volgers = new Set();
    /** "gast": alles staat alleen in deze tab. "aan". "pauze": wat er staat blijft, maar er komt niets meer bij (niet meer 16+). */
    let stand = "gast";
    let grens = null;
    let gebruik = null;
    let account = {};
    let apparaat = {};
    /** Wat alleen in deze tab staat, met de reden. */
    let niet = new Map();
    /** De server antwoordt niet, en er is iets dat hij nog moet krijgen. */
    let stil = false;
    let pogingen = 0;
    let timer = 0;
    let laatst = 0;
    let lopend = null;
    /** De wijzigingen die nu op weg zijn naar de server. */
    let onderweg = [];
    /** Instellingen gaan een voor een: anders wint bij snel wisselen soms de vorige keuze. */
    let rij = Promise.resolve();
    /** De nieuwste stand van de server die we kennen (`rev` telt per speler alleen maar op, ook over een wissing heen). */
    let gezien = 0;
    /** Elke keer bewaren heeft een nummer. Komt er een aan die we al hadden opgegeven, dan ziet de server dat hij te laat is. */
    const tab = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(36).padStart(2, "0")).join("");
    let nr = 0;
    /** Er mag nu niets naar de server: we zijn aan het wissen, of dit bureaublad is weg. */
    let dicht = false;
    let gekeken = Date.now();

    const zeg = () => { for (const v of [...volgers]) v(); };
    const schrijft = () => stand === "aan" && !dicht;
    /** Wat er nog weg moet. */
    const open = () => (schrijft() ? boek.verschil(grens).mee : []);
    /** Hier en op een ander apparaat veranderd: wacht op de speler. */
    const botsingen = () => (stand === "aan" ? boek.botsingen() : []);

    function begin(alles, magErbij) {
        stand = magErbij ? "aan" : "pauze";
        grens = alles.limits;
        gebruik = alles.used;
        account = alles.s;
        gezien = alles.rev;
        boek.neemOver(alles.files);
    }
    function stopKlok() {
        clearTimeout(timer);
        timer = 0;
    }
    /** Terug naar gast, met wat er nu in de tab staat. */
    function wordtGast() {
        stand = "gast";
        stil = false;
        pogingen = 0;
        niet = new Map();
        account = {};
        gebruik = null;
        stopKlok();
        boek.vergeet();
        schrijfApparaat({});
        zeg();
    }
    function elders() {
        wordtGast();
        meld("Your saved data was deleted on another device. What you see here is gone when you close this tab.");
    }

    /** Een paar tellen: een map hernoemen is veel wijzigingen achter elkaar, en die horen in een keer weg. */
    function plan(ms = Math.max(50, laatst + TUSSEN_MS - Date.now())) {
        if (!schrijft() || timer) return;
        timer = setTimeout(bewaar, ms);
        zeg();
    }

    /** Een reden die er nog niet stond, melden we een keer. */
    function toonNiet(nieuw) {
        const vers = [...nieuw].filter(([p, reden]) => niet.get(p) !== reden);
        niet = nieuw;
        if (vers.length) meld(`${basis(vers[0][0])}${vers.length > 1 ? ` and ${vers.length - 1} more are` : " is"} only kept in this tab. ${vers[0][1]}`);
    }

    /** Haal op wat er bij de server staat en voeg het samen met wat hier staat. */
    async function ververs(moet = false) {
        gekeken = Date.now();
        const r = await kluis.vraag("GET", "files");
        if (dicht || stand === "gast") return false;
        if (r.body.code === "saving_off") elders();
        if (!r.ok) return false;
        if (!moet && (lopend || r.body.rev < gezien)) {
            // Er is of wordt intussen iets bewaard. Is deze lijst ouder, dan zet hij dat werk terug; is hij nieuwer, dan lijkt ons eigen
            // werk van een ander. Na de volgende keer bewaren kijken we weer.
            gekeken = 0;
            return false;
        }
        gezien = r.body.rev;
        gebruik = r.body.used;
        boek.neemOver(r.body.files);
        if (!lopend && open().length) plan();                   // er is plek bij gekomen, of hier stond al iets nieuwers
        zeg();
        return true;
    }

    /** Stuur wat er veranderd is. Geeft `false` als het later nog eens moet. */
    async function stuur() {
        for (let botste = 0; schrijft();) {
            const { mee, niet: blijft } = boek.verschil(grens);
            toonNiet(blijft);
            if (!mee.length) return true;
            onderweg = mee;
            nr += 1;
            const r = await kluis.vraag("POST", "files", { tab, nr, rev: gezien, changes: mee });
            onderweg = [];
            if (r.ok) {
                gezien = r.body.rev;
                gebruik = r.body.used;
                boek.bevestigd(mee, r.body.rev);
                return true;
            }
            if (!r.status || r.status >= 500) boek.zonderAntwoord(mee);
            if (!schrijft()) return true;
            const mis = mee.find((w) => w.path === r.body.path);
            if (r.body.code === "saving_off") elders();
            else if (r.body.code === "age_16_required") {
                stand = "pauze";
                meld(`${zin(r)} What you change from now on is gone when you close this tab.`);
            } else if (mis) boek.weiger(mis, zin(r));
            else if ((r.status === 409 || r.body.limit) && botste < 3) {
                // Een ander apparaat was eerder. Haal op wat er staat; echt dubbel werk legt desktop.js aan de speler voor.
                botste += 1;
                if (!(await ververs(true)) && schrijft()) return false;
            } else {
                // Geen sessie meer, of de sessie van een ander (dat antwoord heeft geen code): laat de pagina dat nakijken.
                if (r.status === 401 || (r.status === 400 && !r.body.code)) geweigerd();
                return false;
            }
        }
        return true;
    }
    /** Nu bewaren. Loopt er al iets, dan wacht dit daarop. */
    function bewaar() {
        stopKlok();
        if (!schrijft()) return Promise.resolve();
        lopend ??= stuur().catch((e) => {
            console.error("save", e);
            return false;
        }).then((goed) => {
            lopend = null;
            if (!schrijft()) return;
            if (goed) {
                if (stil) meld("Everything is saved again.");
                stil = false;
                pogingen = 0;
                if (open().length) plan();                      // intussen veranderd
                if (!gekeken) ververs();
            } else {
                if (!stil) meld("Your last changes are not saved yet. We keep trying, so leave this tab open.");
                stil = true;
                pogingen += 1;
                stopKlok();
                plan(OPNIEUW_MS[Math.min(pogingen, OPNIEUW_MS.length) - 1]);
            }
            zeg();
        });
        laatst = Date.now();
        zeg();
        return lopend;
    }
    async function klaar() {
        await lopend;
        await bewaar();
    }

    function inBeeld() {
        if (document.visibilityState === "hidden") klaar();     // ook wat er bij komt terwijl het vorige nog onderweg is
        else if (stand !== "gast" && !dicht && !lopend && Date.now() - gekeken > VERVERS_MS) ververs();
    }
    const verbinding = () => { if (stil) bewaar(); };
    document.addEventListener("visibilitychange", inBeeld);
    window.addEventListener("pagehide", bewaar);
    window.addEventListener("online", verbinding);

    if (bewaard) {
        apparaat = leesApparaat();
        begin(bewaard, bewaard.mag);
    }
    for (const soort of ["fs:node-created", "fs:node-updated", "fs:node-deleted"]) bus.on(soort, () => plan());

    return {
        stand: () => stand,
        /** In een paar woorden hoe het ervoor staat. */
        regel() {
            if (stand === "gast") return "Only kept in this tab.";
            if (stand === "pauze") return "Saving is off for this account.";
            if (stil) return "Not saved yet. We keep trying.";
            if (lopend || timer) return "Saving…";
            if (botsingen().length) return "Waiting for your choice.";
            return niet.size ? `Saved, except ${niet.size} ${niet.size === 1 ? "item" : "items"}.` : "Saved.";
        },
        /** Waarom dit bestand alleen in deze tab staat, of `null`. */
        reden: (pad) => (stand === "aan" && niet.get(pad)) || null,
        /** Wat er bij de server staat en hoeveel er past, of `null` voor een gast. */
        gebruik: () => gebruik && { nu: gebruik, van: grens },
        botsingen,
        losOp(mijn) {
            boek.losOp(mijn);
            plan();
            zeg();
        },
        bij(fn) {
            volgers.add(fn);
            return () => volgers.delete(fn);
        },
        nu: bewaar,
        /** Voor uitloggen: eerst alles weg wat nog moest. */
        klaar,
        /** Is er iets dat de server nog niet heeft? */
        rest: () => open().length + botsingen().length > 0,
        /**
         * Gaat er iets verloren als de tab nu dichtgaat? Wat klein is geven we bij het sluiten nog mee, maar niet naast een verzoek dat al
         * loopt. Dan telt alles wat er sindsdien veranderde, ook wat is teruggedraaid.
         */
        mist() {
            const mee = open();
            const sindsdien = lopend && (mee.length !== onderweg.length || mee.some((w) => !onderweg.some((o) => o.path === w.path && zelfde(o, w))));
            return botsingen().length > 0 || Boolean(sindsdien) || (mee.length > 0 && (stil || inBytes({ tab, nr, rev: gezien, changes: mee }).length >= MAX_KEEPALIVE));
        },
        /** Een gast kiest er alsnog voor. Alles wat hij in deze tab al maakte, gaat mee. Geeft de zin als het niet lukte. */
        async zetAan(age16) {
            const mis = await kluis.kies(age16);
            if (mis) return mis;
            const alles = await kluis.haal();
            if (!alles) return "Saving is on, but Bucky did not answer after that. Try again.";
            if (stand !== "gast") return null;                  // het stond intussen al aan, en deze lijst is dan misschien ouder
            begin(alles, true);
            schrijfApparaat(apparaat);
            await bewaar();
            return null;
        },
        /** "Delete my VM data". Wat er in deze tab staat, blijft tot hij dichtgaat. Geeft de zin als het niet lukte. */
        async wis() {
            dicht = true;
            stopKlok();
            await lopend;
            const r = await kluis.vraag("DELETE", "storage");
            dicht = false;
            if (r.ok) wordtGast();
            else plan();
            return r.ok ? null : zin(r);
        },
        /** Alles van de speler, met de instellingen van dit apparaat erbij. Of de zin waarom het niet lukte. */
        async exporteer() {
            await klaar();
            const r = await kluis.vraag("GET", "storage/export");
            return r.ok ? { ...r.body, this_device: apparaat } : zin(r);
        },
        waarde: (sleutel) => apparaat[sleutel] ?? account[sleutel],
        /** Een keuze die bij het account hoort. Bij een gast geldt hij alleen voor nu, en dat staat er dan ook. */
        async instelling(sleutel, waarde) {
            if (!schrijft()) return;
            account[sleutel] = waarde;
            rij = rij.then(() => kluis.vraag("PATCH", "settings", { set: { [sleutel]: waarde } }));
            const r = await rij;
            if (!r.ok && schrijft()) meld("That setting is not saved. It lasts until you close this tab.");
        },
        /** Een keuze die bij dit apparaat hoort. Alleen wat afwijkt van de standaard staat in de browser. */
        opApparaat(sleutel, waarde) {
            if (waarde === undefined) delete apparaat[sleutel];
            else apparaat[sleutel] = waarde;
            if (stand !== "gast") schrijfApparaat(apparaat);
        },
        stop() {
            dicht = true;
            stopKlok();
            volgers.clear();
            document.removeEventListener("visibilitychange", inBeeld);
            window.removeEventListener("pagehide", bewaar);
            window.removeEventListener("online", verbinding);
        }
    };
}
