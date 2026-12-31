/**
 * Staat de nieuwe VM-pagina open? (fase 1a, 22-12-2026)
 *
 * Een vraag, een antwoord: `true` als en alleen als /api/site/features precies `vm_pagina: true` meldt. De vlag uit, een fout,
 * een time-out of een onleesbaar antwoord is `false`. Dat is hetzelfde patroon als js/kaart-ingang.js en het omgekeerde van
 * js/features.js (bij twijfel tonen).
 *
 * Gebruikt door js/vm-pagina.js (de pagina), js/vm-ingang.js (de deur in de arcade) en js/vm-nav.js (de link in de balk).
 * Het antwoord geldt voor deze paginalading; er wordt niets bewaard.
 *
 * Hetzelfde antwoord zegt ook welke delen van de VM open zijn, zoals `stocks_vm` en `market_vm`: `deelAan(naam)`. Dat is pas te vragen
 * als `vmPaginaAan()` klaar is, en de schil wordt pas daarna geladen. Eerder, of bij twijfel, is elk deel dicht.
 */
import { API_URL } from "./config.js";
import { fetchMetDeadline } from "./sessie.js";

let vraag = null;
let delen = null;

/**
 * De vlaggen van de site, een keer per pagina opgehaald en gedeeld (ook met js/kaart-ingang.js). Bij twijfel `null`.
 */
export function siteVlaggen() {
    if (!vraag) {
        vraag = (async () => {
            try {
                const res = await fetchMetDeadline(`${API_URL}/api/site/features`, { credentials: "include" });
                if (!res.ok) return null;
                const body = await res.json();
                return (body && body.features) || null;
            } catch (_e) {
                return null;
            }
        })();
    }
    return vraag;
}

export function vmPaginaAan() {
    return siteVlaggen().then((stand) => {
        delen = stand;
        return deelAan("vm_pagina");
    });
}

export const deelAan = (naam) => Boolean(delen) && delen[naam] === true;
