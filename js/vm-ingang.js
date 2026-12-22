/**
 * De deur naar vm.html in de arcade (fase 1a, 22-12-2026).
 *
 * Een element met `data-vm-ingang` staat verborgen in de HTML en verschijnt alleen als de vlag `vm_pagina` aan staat. De oude VM
 * in de arcade blijft staan waar hij staat.
 */
import { vmPaginaAan } from "./vm-vlag.js";

const deuren = document.querySelectorAll("[data-vm-ingang]");
if (deuren.length && (await vmPaginaAan())) {
    for (const deur of deuren) deur.hidden = false;
}
