/**
 * Staat de nieuwe VM-pagina open? (fase 1a, 22-12-2026)
 *
 * Een vraag, een antwoord: `true` als en alleen als /api/site/features precies `vm_pagina: true` meldt. De vlag uit, een fout,
 * een time-out of een onleesbaar antwoord is `false`. Dat is hetzelfde patroon als js/kaart-ingang.js en het omgekeerde van
 * js/features.js (bij twijfel tonen).
 *
 * Gebruikt door js/vm-pagina.js (de pagina) en js/vm-ingang.js (de deur in de arcade). Er wordt niets onthouden.
 *
 * Hetzelfde antwoord zegt ook welke delen van de VM open zijn, zoals `stocks_vm` en `market_vm`: `deelAan(naam)`. Dat is pas te vragen
 * als `vmPaginaAan()` klaar is, en de schil wordt pas daarna geladen. Eerder, of bij twijfel, is elk deel dicht.
 */
import { API_URL } from "./config.js";
import { fetchMetDeadline } from "./sessie.js";

let belofte = null;
let delen = null;

export function vmPaginaAan() {
    if (!belofte) {
        belofte = (async () => {
            try {
                const res = await fetchMetDeadline(`${API_URL}/api/site/features`, { credentials: "include" });
                if (!res.ok) return false;
                const body = await res.json();
                delen = (body && body.features) || null;
                return deelAan("vm_pagina");
            } catch (_e) {
                return false;
            }
        })();
    }
    return belofte;
}

export const deelAan = (naam) => Boolean(delen) && delen[naam] === true;
