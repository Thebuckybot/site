/**
 * De VM openen vanaf een link: `vm.html?app=org&maximize=1`. Oude links naar de VM in de arcade stuurt js/vm-oude-link.js
 * hierheen (31-12-2026).
 *
 * WAAROM DIT BESTAAT (13-10-2026). De org-pagina stuurt een bezoeker met een
 * groot genoeg scherm naar de VM, en daar hoort hij meteen in de org-app te
 * staan, niet voor een bureaublad waarop hij zelf moet zoeken.
 *
 * WAT HIER WEL EN NIET GEBEURT. Dit leest alleen. De schil (vm/shell/desktop.js)
 * opent de app en maximaliseert het venster na de klik op het lockscherm.
 * Zonder parameters verandert er niets aan de VM.
 *
 * ALLEEN APPS UIT DEZE LIJST. Een link mag geen willekeurige app openen; de
 * org-app is de enige waar een pagina buiten de VM naartoe wijst.
 */
export const START_APPS = Object.freeze(["org"]);

/**
 * @param {string} search  location.search, bijv. "?app=org&maximize=1"
 * @returns {{app: string|null, maximize: boolean}|null}  null = gewoon opstarten
 */
export function leesStart(search) {
    let params;
    try {
        params = new URLSearchParams(search || "");
    } catch (_e) {
        return null;
    }
    const app = (params.get("app") || "").toLowerCase();
    const gekozen = START_APPS.includes(app) ? app : null;
    const maximize = params.get("maximize") === "1";
    if (!gekozen && !maximize) return null;
    return { app: gekozen, maximize };
}

/** De losse VM-pagina, met wat `leesStart` herkende. De ruwe adresbalk gaat nooit mee. */
export function startPagina(start) {
    const delen = start ? [start.app && `app=${start.app}`, start.maximize && "maximize=1"].filter(Boolean) : [];
    return delen.length ? `vm.html?${delen.join("&")}` : "vm.html";
}
