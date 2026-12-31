/**
 * Uitloggen op de arcade, alleen onder v2 en v3 (13-10-2026, ronde 2 deel C).
 *
 * Onder v2 staat de arcade achter de login (js/site-version.js, data-gate); onder v3 ook, want de arcade is zelf geen
 * v3-pagina en doet dan wat hij onder v2 deed. Wie binnen is, moet er ook weer uit kunnen. De link komt op twee
 * plekken in de kop: rechts naast de themaknop (breed scherm) en onder in het uitklapmenu (smal). Zonder JavaScript
 * leidt de link naar de voorpagina, en dat is ook waar uitloggen eindigt.
 *
 * Dezelfde sessie als overal (js/sessie.js). Onder v1 doet dit bestand niets.
 */
import { loginStand } from "./login-stand.js";
import { leesSessieCache, uitloggen } from "./sessie.js";

function maakLink(klasse) {
    const a = document.createElement("a");
    a.href = "index.html";
    a.textContent = "Log out";
    a.setAttribute("data-uitloggen", "");
    if (klasse) a.className = klasse;
    a.addEventListener("click", async (e) => {
        e.preventDefault();
        try {
            await uitloggen();
        } catch (_e) {
            /* de cache is al gewist; de voorpagina toont de echte stand */
        }
        window.location.href = "index.html";
    });
    return a;
}

function zetKnop() {
    const rechts = document.querySelector(".nav-right");
    const onder = document.querySelector("#nav-menu .nav-sheet-extra");
    if (!rechts || !onder || onder.querySelector("[data-uitloggen]")) return;
    rechts.prepend(maakLink("nav-login"));
    onder.append(maakLink(""));
}

async function alsV2(versie) {
    if (versie !== "v2") return;
    if (leesSessieCache()) zetKnop();
    const stand = await loginStand();
    if (stand.loggedIn) zetKnop();
}

const bekend = window.BuckySiteVersion && window.BuckySiteVersion.versie;
if (bekend) {
    alsV2(bekend);
} else {
    document.addEventListener("bucky:site-versie", (e) => alsV2(e.detail), { once: true });
}
