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
import { siteVlaggen } from "./site-vlaggen.js";

let vraag = null;
let delen = null;

export function vmPaginaAan() {
    return siteVlaggen().then((stand) => {
        delen = stand;
        return deelAan("vm_pagina");
    });
}

export const deelAan = (naam) => Boolean(delen) && delen[naam] === true;
