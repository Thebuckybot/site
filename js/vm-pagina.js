/**
 * De poort van vm.html: eerst de vlag, dan pas de schil.
 *
 * Met de vlag uit wordt er geen enkel bestand uit vm/ opgevraagd en ook niet gevraagd wie de bezoeker is. De vlag verbergt; hij
 * beveiligt niet (de bestanden staan op een publieke site). Er staat dan ook niets geheims in: alles wat straks telt, beslist
 * de server.
 */
import { vmPaginaAan } from "./vm-vlag.js";

/** Duurt het langer dan dit, dan staat er dat er geladen wordt. Korter zou alleen een flits zijn. */
const TRAAG_NA_MS = 500;

const poort = document.getElementById("vm-gate");
const wacht = document.getElementById("vm-wait");
const traag = setTimeout(() => { wacht.hidden = false; }, TRAAG_NA_MS);

function klaarMetWachten() {
    clearTimeout(traag);
    wacht.remove();
}

function toonDicht() {
    klaarMetWachten();
    poort.hidden = false;
}

function laadStijl() {
    return new Promise((klaar, mis) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("../vm/styles/os.css", import.meta.url).href;
        link.onload = klaar;
        link.onerror = () => mis(new Error("os.css"));
        document.head.append(link);
    });
}

(async () => {
    if (!(await vmPaginaAan())) return toonDicht();
    try {
        const [schil] = await Promise.all([import("../vm/shell/main.js"), laadStijl()]);
        klaarMetWachten();
        poort.remove();
        schil.start(document.body);
    } catch (fout) {
        console.error("vm.html", fout);
        if (poort.isConnected) toonDicht();
    }
    return undefined;
})();
