// wordle.js - de client voor het enige webspel dat uitbetaalt.
//
// DEZE MODULE WEET HET ANTWOORD NIET, EN DAT IS HET HELE PUNT.
// Hij stuurt een woord naar de server en krijgt groen/geel/grijs terug. Er is
// hier geen woordenlijst, geen vergelijking, geen "heb ik gewonnen"-berekening
// en geen bedrag. Wie deze code openslaat of in de console gaat rommelen vindt
// niets wat hem verder helpt, want alles wat de uitslag bepaalt staat in
// `backend/api/minigames.py`.
//
// Dat is ook waarom dit spel wel shards uitkeert en de twee andere niet: de
// server kan een woordgok narekenen en een uitgeweken auto niet.

import { API_URL } from "../config.js";
import { apiFetch } from "../dashboard.js";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const TOETSENBORD = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/**
 * Hangt de Wordle in `root`.
 * @returns {{destroy(): void}}
 */
export function createWordle(root, options = {}) {
    const zegStatus = options.onStatus || (() => {});

    let staat = null;       // de laatste servertoestand
    let invoer = "";        // wat de speler nu typt
    let bezig = false;      // een verzoek loopt
    let vernietigd = false;
    // ALLEEN IN DEZE SESSIE. Niet opgeslagen, niet naar de server, geen
    // beloning. Sluit je het tabblad, dan is hij weg - en dat hoort ook, want
    // een streak die de browser bijhoudt kan de server niet controleren.
    let streak = 0;
    // Wat de eerstvolgende winst oplevert. Komt van de server, wordt hier
    // alleen getoond.
    let volgendeBedrag = 0;

    // --- opbouw ------------------------------------------------------------
    const bord = document.createElement("div");
    bord.className = "wordle-board";

    const melding = document.createElement("p");
    melding.className = "wordle-message";
    // aria-live: een schermlezer hoort de uitslag zonder dat de focus verspringt.
    melding.setAttribute("role", "status");
    melding.setAttribute("aria-live", "polite");

    const toetsen = document.createElement("div");
    toetsen.className = "wordle-keyboard";

    const knop = document.createElement("button");
    knop.type = "button";
    knop.className = "mg-btn wordle-start";
    knop.textContent = "Play Word Break";

    // Wat de volgende winst oplevert, groot boven het bord. Alleen met een
    // bedrag van de server; zonder (uitgelogd, dicht, onbereikbaar) niet.
    const prijsregel = document.createElement("p");
    prijsregel.className = "wordle-prize";
    prijsregel.hidden = true;
    const prijsgetal = document.createElement("strong");
    const prijswoorden = document.createElement("span");
    prijsregel.append(prijsgetal, " ", prijswoorden);

    // HET WINMOMENT. Een regel tekst die verandert is te makkelijk te missen -
    // je kijkt naar het bord, niet naar de melding eronder. Dit legt een paneel
    // OVER het bord met het woord, het bedrag en een knop om door te gaan.
    //
    // Het is geen `alert` en geen ding dat vanzelf wegvalt: je sluit het zelf,
    // zodat je het bedrag kunt lezen en, als je wilt, eerst nog even naar je
    // eigen oplossing kunt kijken.
    const viering = document.createElement("div");
    viering.className = "wordle-win";
    viering.hidden = true;

    const bordhoes = document.createElement("div");
    bordhoes.className = "wordle-boardwrap";
    bordhoes.append(bord, viering);

    root.append(prijsregel, bordhoes, melding, toetsen, knop);

    // De vorm van het bord, los van een ronde. Komt van de server bij het
    // laden en blijft daarna staan, zodat het lege raster ook klopt als er
    // geen partij loopt. De waarden hier zijn alleen een terugval voor het
    // geval de server ze niet meestuurt.
    const bordmaat = { rijen: 6, lengte: 5 };

    // --- tekenen -----------------------------------------------------------
    function tekenBord() {
        bord.textContent = "";

        // ZONDER LOPENDE RONDE STOND HIER EEN LEEG VLAK. `tekenBord` sprong er
        // meteen uit als `staat` leeg was, en `staat` blijft leeg tot je op
        // start drukt - dus wie de pagina opende zag geen bord maar niets, en
        // dat leest als kapot in plaats van als "nog niet begonnen".
        //
        // Het lege raster is de uitnodiging: je ziet meteen dat het zes keer
        // vijf letters zijn. De maten komen van de server (`bordmaat`), zodat
        // ze hier niet nog een keer als getal in de code staan.
        const rijen = staat ? staat.max_guesses : bordmaat.rijen;
        const lengte = staat ? staat.length : bordmaat.lengte;
        if (!rijen || !lengte) return;
        const gedaan = (staat && staat.guesses) || [];

        for (let r = 0; r < rijen; r++) {
            const rij = document.createElement("div");
            rij.className = "wordle-row";
            const gok = gedaan[r];
            // `staat` mag hier leeg zijn (nog geen ronde), en dan is er ook
            // geen actieve rij. Zonder de controle erop gooide deze regel een
            // TypeError midden in het tekenen, en dat is de echte reden dat het
            // bord leeg bleef: niet omdat er niets werd getekend, maar omdat
            // het tekenen halverwege afbrak.
            const actief = !gok && staat !== null && r === gedaan.length
                && staat.status === "playing";

            for (let c = 0; c < lengte; c++) {
                const vak = document.createElement("div");
                vak.className = "wordle-tile";
                if (gok) {
                    // textContent, nooit innerHTML: dit komt van de server en
                    // hoort als tekst behandeld te worden.
                    vak.textContent = gok.word[c].toUpperCase();
                    vak.classList.add(`is-${gok.result[c]}`);
                    // NOOIT ALLEEN KLEUR (WCAG 1.4.1). Elke uitslag krijgt ook
                    // een woord mee dat een schermlezer voorleest, en de tegel
                    // draagt een symbool voor wie kleur niet onderscheidt.
                    vak.setAttribute("aria-label",
                        `${gok.word[c].toUpperCase()}, ${uitslagWoord(gok.result[c])}`);
                } else if (actief) {
                    vak.textContent = (invoer[c] || "").toUpperCase();
                    if (invoer[c]) vak.classList.add("is-filled");
                }
                rij.appendChild(vak);
            }
            bord.appendChild(rij);
        }
    }

    function uitslagWoord(soort) {
        if (soort === "correct") return "right letter, right place";
        if (soort === "present") return "right letter, wrong place";
        return "not in the word";
    }

    function toonPrijs(bedrag) {
        const n = Number(bedrag) || 0;
        prijsregel.hidden = n <= 0;
        prijsgetal.textContent = n.toLocaleString("en-GB");
        prijswoorden.textContent = `${n === 1 ? "shard" : "shards"} for your next win today`;
    }

    function tekenToetsen() {
        toetsen.textContent = "";
        // Zonder ronde valt er niets te typen: dan staat het toetsenbord er niet.
        toetsen.hidden = !staat;
        // Wat we van elke letter al weten, opgebouwd uit de beoordeelde gokken.
        const bekend = {};
        for (const g of (staat && staat.guesses) || []) {
            g.word.split("").forEach((letter, i) => {
                const nu = g.result[i];
                const rang = { absent: 1, present: 2, correct: 3 };
                if (!bekend[letter] || rang[nu] > rang[bekend[letter]]) {
                    bekend[letter] = nu;
                }
            });
        }

        for (const rij of TOETSENBORD) {
            const el = document.createElement("div");
            el.className = "wordle-keyrow";
            if (rij === "zxcvbnm") el.appendChild(maakToets("Enter", "enter"));
            for (const letter of rij) {
                el.appendChild(maakToets(letter.toUpperCase(), letter, bekend[letter]));
            }
            if (rij === "zxcvbnm") el.appendChild(maakToets("Back", "back"));
            toetsen.appendChild(el);
        }
    }

    function maakToets(label, waarde, stand) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "wordle-key";
        b.textContent = label;
        b.dataset.key = waarde;
        if (stand) {
            b.classList.add(`is-${stand}`);
            b.setAttribute("aria-label", `${label}, ${uitslagWoord(stand)}`);
        }
        b.addEventListener("click", () => typ(waarde));
        return b;
    }

    // --- invoer ------------------------------------------------------------
    function typ(waarde) {
        if (!staat || staat.status !== "playing" || bezig) return;
        if (waarde === "enter") return stuurGok();
        if (waarde === "back") {
            invoer = invoer.slice(0, -1);
            return tekenBord();
        }
        if (LETTERS.includes(waarde) && invoer.length < staat.length) {
            invoer += waarde;
            tekenBord();
        }
    }

    function opToets(e) {
        if (!staat || staat.status !== "playing") return;
        // Alleen ingrijpen op wat we echt gebruiken, zodat tabben en
        // paginascroll blijven werken.
        if (e.key === "Enter") { e.preventDefault(); typ("enter"); }
        else if (e.key === "Backspace") { e.preventDefault(); typ("back"); }
        else if (e.key.length === 1 && LETTERS.includes(e.key.toLowerCase())) {
            e.preventDefault();
            typ(e.key.toLowerCase());
        }
    }

    // --- server ------------------------------------------------------------
    async function haal(pad, opties) {
        // `apiFetch` GOOIT bij een netwerkfout, hij geeft dan geen response
        // terug. Zonder deze vangst rendert de kaart helemaal niets als de API
        // onbereikbaar is - geen bord, geen melding, alleen een leeg vlak. Dat
        // is precies wat er gebeurde toen dit lokaal werd getest.
        try {
            const res = await apiFetch(`${API_URL}/api/minigames/wordle/${pad}`, opties);
            let body = {};
            try { body = await res.json(); } catch { body = {}; }
            return { ok: res.ok, status: res.status, body };
        } catch {
            return { ok: false, status: 0, body: {} };
        }
    }

    function zeg(tekst) {
        melding.textContent = tekst;
        zegStatus(tekst);
    }

    async function laad() {
        // METEEN EEN BORD, VOOR DE SERVER IETS HEEFT GEZEGD. Elke uitgang
        // hieronder (niet ingelogd, server onbereikbaar, spel gesloten) sprong
        // eruit voordat er ooit getekend werd, dus in al die gevallen zag je
        // een leeg vlak in plaats van een bord met een uitleg eronder. Het
        // raster is de vorm van het spel en hangt niet van de server af.
        tekenBord();
        tekenToetsen();

        const { ok, status, body } = await haal("state");
        if (vernietigd) return;
        if (status === 401 || status === 403) {
            zeg("Log in with Discord to play for pixel shards.");
            knop.disabled = true;
            return;
        }
        if (status === 0) {
            zeg("We cannot reach the game server right now. Try again in a moment.");
            knop.disabled = true;
            return;
        }
        if (!ok || body.enabled === false) {
            zeg("The word game is closed right now.");
            knop.disabled = true;
            return;
        }
        if (Number.isInteger(body.max_guesses)) bordmaat.rijen = body.max_guesses;
        if (Number.isInteger(body.length)) bordmaat.lengte = body.length;
        staat = body.game;
        toonRuimte(body);
        tekenBord();
        tekenToetsen();
    }

    /**
     * WAT DE VOLGENDE WINST OPLEVERT, altijd zichtbaar (groot boven het bord).
     *
     * De uitbetaling loopt per winst af, dus een vast bedrag noemen zou
     * onwaar worden zodra je er een paar hebt gehad. De server rekent het
     * getal uit en stuurt het mee; hier wordt het alleen getoond. Niemand
     * hoort te spelen voor een bedrag dat achteraf lager blijkt.
     */
    function toonRuimte(body) {
        volgendeBedrag = body.next_reward || 0;
        toonPrijs(volgendeBedrag);
        if (staat && staat.status === "playing") {
            const shards = volgendeBedrag.toLocaleString("en-GB");
            zeg(`Guess the ${staat.length} letter word. This one pays ${shards} pixel shards.`);
        } else {
            zeg("Play as often as you like; the payout tapers as the day goes on.");
        }
    }

    async function start() {
        if (bezig) return;
        bezig = true;
        knop.disabled = true;
        const { ok, body } = await haal("start", { method: "POST" });
        bezig = false;
        if (vernietigd) return;
        if (!ok) {
            zeg(body.error || "That did not work. Try again in a moment.");
            return;
        }
        staat = body;
        invoer = "";
        viering.hidden = true;
        zeg(`Guess the ${staat.length} letter word.`);
        tekenBord();
        tekenToetsen();
        bord.focus();
    }

    async function stuurGok() {
        if (invoer.length !== staat.length || bezig) return;
        bezig = true;
        const { ok, body } = await haal("guess", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ guess: invoer }),
        });
        bezig = false;
        if (vernietigd) return;

        if (!ok) {
            zeg(body.error || "That guess was not accepted.");
            return;
        }
        staat = body;
        invoer = "";
        tekenBord();
        tekenToetsen();

        if (staat.status === "won") {
            streak += 1;
            // De tekst komt van de server, want die weet of er echt betaald is.
            zeg((body.reward && body.reward.message) || "Solved.");
            toonWinst(body.reward, staat);
            knop.textContent = "Play again";
            knop.disabled = false;
        } else if (staat.status === "lost") {
            const had = streak;
            streak = 0;
            zeg(`Out of guesses. The word was ${String(staat.answer || "").toUpperCase()}.`
                + (had > 1 ? ` That ends a run of ${had}.` : ""));
            knop.textContent = "Play again";
            knop.disabled = false;
        } else {
            const over = staat.max_guesses - staat.guesses.length;
            zeg(`${over} ${over === 1 ? "guess" : "guesses"} left.`);
        }
    }

    /**
     * Het winpaneel opbouwen. Alles met textContent: het bedrag en de tekst
     * komen van de server en horen als tekst behandeld te worden, niet als
     * markup.
     */
    function toonWinst(beloning, huidig) {
        viering.textContent = "";
        let volgendeRegel = null;

        const kop = document.createElement("p");
        kop.className = "wordle-win-kop";
        kop.textContent = streak > 1 ? `Solved  ·  ${streak} in a row` : "Solved";

        const woord = document.createElement("p");
        woord.className = "wordle-win-woord";
        woord.textContent = String(huidig.answer || "").toUpperCase();

        const pogingen = document.createElement("p");
        pogingen.className = "wordle-win-regel";
        const n = huidig.guesses.length;
        pogingen.textContent = `In ${n} ${n === 1 ? "guess" : "guesses"}.`;

        const prijs = document.createElement("p");
        prijs.className = "wordle-win-prijs";
        const betaald = beloning && beloning.paid;
        if (betaald) {
            prijs.textContent = `+${Number(betaald).toLocaleString("en-GB")} pixel shards`;
            // En meteen eerlijk over wat de volgende oplevert, zodat de
            // afloop geen verrassing is als je doorspeelt.
            if (beloning.next_reward) {
                volgendeBedrag = beloning.next_reward;
                toonPrijs(volgendeBedrag);
                volgendeRegel = document.createElement("p");
                volgendeRegel.className = "wordle-win-regel";
                volgendeRegel.textContent = "Next solve pays "
                    + Number(beloning.next_reward).toLocaleString("en-GB") + ".";
            }
        } else {
            // Ook zonder uitbetaling is winnen een moment. Alleen eerlijk zijn
            // over waarom er niets bij komt.
            prijs.classList.add("is-none");
            prijs.textContent = (beloning && beloning.message)
                || "No shards this time.";
        }

        const sluit = document.createElement("button");
        sluit.type = "button";
        sluit.className = "mg-btn wordle-win-sluit";
        sluit.textContent = "Nice";
        sluit.addEventListener("click", () => {
            viering.hidden = true;
            knop.focus();
        });

        viering.append(kop, woord, pogingen, prijs);
        if (volgendeRegel) viering.appendChild(volgendeRegel);
        viering.appendChild(sluit);
        viering.hidden = false;
        // De focus verplaatsen zodat een toetsenbordgebruiker in het paneel
        // staat en niet achter een onzichtbaar bord blijft typen.
        sluit.focus();
    }

    // --- aanhaken ----------------------------------------------------------
    bord.tabIndex = 0;
    bord.setAttribute("role", "group");
    bord.setAttribute("aria-label", "Word puzzle board. Type a word and press Enter.");
    bord.addEventListener("keydown", opToets);
    knop.addEventListener("click", start);

    laad();

    return {
        destroy() {
            vernietigd = true;
            bord.removeEventListener("keydown", opToets);
            knop.removeEventListener("click", start);
            root.textContent = "";
        },
    };
}
