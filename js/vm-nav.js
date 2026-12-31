/**
 * De link "VM" in de navigatie (31-12-2026).
 *
 * Elke plek met `data-vm-nav` staat verborgen in de HTML en verschijnt alleen als de bezoeker is ingelogd EN de vlag
 * `vm_pagina` aan staat (js/vm-vlag.js: bij twijfel dicht). Uitgelogd vraagt deze module niets op.
 *
 * Wie de navigatie tekent, weet wie er is, en zegt het hier: nav-auth.js (klassiek), v2/js/v2.js, v3-kop.js, dashboard.js en
 * profile.js, en de arcade via arcade-uitloggen.js. Zo komt er geen tweede /api/me bij.
 */
import { deelAan, vmPaginaAan } from "./vm-vlag.js";

let binnen = false;

function teken(wortel) {
    const aan = binnen && deelAan("vm_pagina");
    for (const el of wortel.querySelectorAll("[data-vm-nav]")) el.hidden = !aan;
    // Een kop die op een vast aantal links is uitgemeten (v3) maakt hiermee ruimte.
    document.documentElement.classList.toggle("heeft-vm-nav", aan);
}

/** `ingelogd` is wat de navigatie net tekende. `wortel` voor een menu dat nog niet in het document hangt. */
export function zetVmNav(ingelogd, wortel = document) {
    binnen = Boolean(ingelogd);
    teken(wortel);
    if (binnen) vmPaginaAan().then(() => teken(wortel));
}
