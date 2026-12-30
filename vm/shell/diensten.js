/**
 * Wat er achter de apps zit: de server, de post en het draaien van scripts.
 *
 * Alles wat zwaar is wordt pas opgehaald als iemand het gebruikt. De script-interpreter komt dus pas de pagina in bij de eerste Run
 * of `run x.py`, en hij is de versie die vm/tests/sandbox_escapes.mjs aanvalt: een script kan niet bij de pagina, de sessie of het
 * netwerk. Die test hoort bij de tests van deze pagina (tests/test_vm_pagina.py), dus is hij rood, dan is de pagina rood.
 */
import { API_URL } from "../../js/config.js";
import { gatewayClient } from "../core/gatewayClient.js";
import { setHtmlWriter } from "../core/htmlSink.js";
import { zetHtml } from "./brug.js";
import { haalModule } from "./haal.js";
import { maakSchijf } from "./schijf.js";

/** Zegt de server tegen een app dat de sessie weg is, dan kijkt de pagina dat na, maar niet vaker dan dit. */
const NAKIJKEN_MS = 5000;

const kern = (pad, module) => haalModule(new URL(`../core/${pad}`, import.meta.url), module);

window.BUCKY_API_BASE = API_URL;
setHtmlWriter(zetHtml);

const bladen = new Map();

/** Haal de opmaak van een app op die zijn eigen stylesheet heeft. Een keer per pagina; een mislukking mag opnieuw. */
export function laadBlad(naam) {
    if (!bladen.has(naam)) {
        bladen.set(naam, new Promise((goed, fout) => {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = new URL(`../styles/${naam}.css`, import.meta.url).href;
            link.onload = goed;
            link.onerror = () => {
                link.remove();
                bladen.delete(naam);
                fout(new Error(`${naam}.css did not load`));
            };
            document.head.append(link);
        }));
    }
    return bladen.get(naam);
}

/** Een keer doen en het antwoord bewaren, behalve als het misging. */
function eenmaal(doe) {
    let belofte = null;
    return () => {
        belofte ??= doe().catch((e) => {
            belofte = null;
            throw e;
        });
        return belofte;
    };
}

/** `geweigerd` wordt geroepen als de server de sessie niet meer aanneemt, `voorScript` vlak voordat er een bestand gaat draaien. */
export function maakDiensten({ user, fs, bus, doen, geweigerd, voorScript }) {
    // De sessie zelf is een cookie waar geen script bij kan. Dit zegt alleen: er is iemand ingelogd, dus stuur hem mee.
    gatewayClient.setAuthToken(true);
    let gemeld = 0;
    gatewayClient.onSessionRefused(() => {
        if (Date.now() - gemeld < NAKIJKEN_MS) return;
        gemeld = Date.now();
        geweigerd();
    });
    const speler = { id: user.id, username: user.username };
    let geladen = null;

    /** De postbus. Zonder verbinding met een ingelogde speler werkt hij op de voorbeeldmail (mailSeed.js). */
    const mail = eenmaal(async () => {
        const m = await kern("mail/mailService.js", () => import("../core/mail/mailService.js"));
        return m.setMailService(m.createMailService({ user: speler, bus, filesystem: fs, gateway: gatewayClient }));
    });
    const gevuld = eenmaal(async () => {
        const antwoord = await (await mail()).hydrate();
        if (!antwoord.ok) throw new Error("no answer");
    });

    /** De scriptmotor. Eerst de postbus, want scripts lezen `mail` uit dezelfde. */
    const motor = eenmaal(async () => {
        await mail();
        geladen = await kern("execution.js", () => import("../core/execution.js"));
        const { startSession, executeFile } = geladen;
        // Elke run krijgt een eigen schijf (schijf.js), zodat een app niet per ongeluk het bestandssysteem zelf meegeeft.
        return { ...geladen, startSession: (pad, opties) => startSession(maakSchijf(fs, bus, doen), pad, opties), executeFile: (pad, opties) => executeFile(maakSchijf(fs, bus, doen), pad, opties) };
    });

    return {
        speler,
        mail,
        /** Klaar om dit bestand te draaien. Leest het script mail, dan staat de echte postbus er al in. */
        async scripts(pad) {
            const m = await motor();
            const r = pad && fs.read(pad);
            if (r && r.ok && /\bmail\b/.test(r.content)) await gevuld().catch(() => {});
            voorScript();
            return m;
        },
        /** Een bijlage draaien: geen bestanden, geen profiel, geen mail, geen server. Alleen tekst erin en tekst eruit. */
        async losScript(bron) {
            const [{ createRuntime }, { ATTACHMENT_CAPABILITIES }] = await kern("runtime/index.js", () => Promise.all([import("../core/runtime/index.js"), import("../core/runtime/capabilities.js")]));
            return createRuntime({ filesystem: null, granted: ATTACHMENT_CAPABILITIES, user: {}, snapshot: { online: false }, owner: "mail-attachment", processes: null }).run(bron, { argv: [] });
        },
        /** De lijst met processen, of null zolang er op deze pagina nog nooit een script gedraaid heeft. */
        processen: () => geladen && geladen.sessionProcesses(),
        stop() {
            gatewayClient.clearAuthToken();
            gatewayClient.onSessionRefused(null);
        }
    };
}
