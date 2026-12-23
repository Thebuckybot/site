/**
 * De deur naar vm.html in de arcade (fase 1a, 22-12-2026).
 *
 * Een element met `data-vm-ingang` staat verborgen in de HTML en verschijnt alleen als de vlag `vm_pagina` aan staat. De oude VM
 * in de arcade blijft staan waar hij staat. Een oude link die de VM met een app opent (`arcade.html?app=org&maximize=1#the-vm`,
 * onder andere van de org-pagina) gaat dan door naar vm.html. Met de vlag uit verandert er niets.
 */
import { leesStart, startPagina } from "../vm/core/launch.js";
import { vmPaginaAan } from "./vm-vlag.js";

const deuren = document.querySelectorAll("[data-vm-ingang]");
if (deuren.length && (await vmPaginaAan())) {
    const start = leesStart(window.location.search);
    if (start) window.location.replace(startPagina(start));
    for (const deur of deuren) deur.hidden = false;
}
