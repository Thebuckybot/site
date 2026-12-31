/**
 * De org-pagina van v2: ledentallen en de knop "Open the org app"
 * (13-10-2026, ronde 2 deel E). Tests: site/tests/test_v2_orgs.py.
 *
 * DE ROUTE:
 *   1. niet ingelogd  -> Discord-login, terug op deze pagina met ?flow=org, en
 *                        dan gaat het vanzelf verder (geen tweede klik);
 *   2. ingelogd       -> de VM, gemaximaliseerd, met de org-app open (deel 0.2),
 *                        op elk scherm. Ook op een telefoon (31-12-2026): vm.html
 *                        heeft daar een eigen indeling. Tot dan stuurde de bot op
 *                        een telefoon een DM.
 *
 * Dezelfde sessie als overal (../../js/sessie.js): /api/me en de bestaande
 * Discord-login.
 *
 * Alle tekst uit de API gaat via textContent de pagina in, nooit als HTML.
 */
import { API_URL } from "../../js/config.js";
import { fetchMetDeadline, haalLogin, loginUrl } from "../../js/sessie.js";

export const VM_URL = "../vm.html?app=org&maximize=1";
/** Waar de login naar terugkeert (backend: sessions.safe_return_path). */
export const TERUG = "v2/organisations.html?flow=org";

// --------------------------------------------------------------------------
// Kleine DOM-hulp: elementen met tekst, nooit innerHTML.
// --------------------------------------------------------------------------
function el(tag, attrs = {}, ...kinderen) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") n.className = v;
        else n.setAttribute(k, v);
    }
    for (const k of kinderen) {
        if (k == null) continue;
        n.append(typeof k === "string" ? document.createTextNode(k) : k);
    }
    return n;
}

function toon(vak, staat, ...inhoud) {
    vak.dataset.staat = staat;
    vak.replaceChildren(...inhoud);
    vak.hidden = false;
}

// --------------------------------------------------------------------------
// Ledentallen (publiek). Faalt dit, dan blijft het vak leeg: geen verzonnen getal.
// --------------------------------------------------------------------------
async function ledentallen() {
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/player/organizations`);
        if (!res.ok) return;
        const data = await res.json();
        const items = Array.isArray(data.items) ? data.items : [];
        for (const o of items) {
            const n = Number(o.members);
            const vak = document.querySelector(`[data-leden="${CSS.escape(String(o.id))}"]`);
            if (!vak || !Number.isFinite(n) || n < 0) continue;
            vak.textContent = `${n.toLocaleString("en-US")} ${n === 1 ? "member" : "members"}`;
        }
    } catch (_e) { /* het vak blijft leeg */ }
}

// --------------------------------------------------------------------------
// De route
// --------------------------------------------------------------------------
async function flow(vak, { naLogin = false } = {}) {
    toon(vak, "bezig", el("p", { class: "flow-tekst" }, "Checking your login…"));
    const { loggedIn } = await haalLogin();

    if (!loggedIn) {
        if (naLogin) {
            // Terug van Discord zonder sessie (afgebroken, of een cookie die niet
            // bleef hangen). Niet nog eens doorsturen: dat is een lus.
            toon(vak, "uitgelogd",
                el("p", { class: "flow-titel" }, "You're not logged in"),
                el("p", { class: "flow-tekst" }, "Log in with Discord to open the org app."),
                el("a", { class: "btn btn-signal flow-knop", href: loginUrl(TERUG) }, "Log in with Discord"));
            return;
        }
        toon(vak, "login", el("p", { class: "flow-tekst" }, "Taking you to Discord to log in…"));
        window.location.assign(loginUrl(TERUG));
        return;
    }

    toon(vak, "vm", el("p", { class: "flow-tekst" }, "Opening the org app…"));
    window.location.assign(VM_URL);
}

function start() {
    const blokken = [...document.querySelectorAll("[data-org-flow]")];
    for (const blok of blokken) {
        const knop = blok.querySelector("[data-org-cta]");
        const vak = blok.querySelector("[data-flow]");
        if (!knop || !vak) continue;
        knop.addEventListener("click", async () => {
            if (knop.getAttribute("aria-busy") === "true") return;
            knop.setAttribute("aria-busy", "true");
            try {
                await flow(vak);
            } finally {
                knop.removeAttribute("aria-busy");
            }
        });
    }

    ledentallen();

    // Terug van de login: de parameter weg (terugbladeren mag niet vanzelf weer
    // naar de VM gaan), en dan verder waar de bezoeker gebleven was.
    const params = new URLSearchParams(window.location.search);
    if (params.get("flow") === "org" && blokken.length) {
        params.delete("flow");
        const rest = params.toString();
        history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
        flow(blokken[0].querySelector("[data-flow]"), { naLogin: true });
    }
}

// Twee pagina's delen dit bestand: v2/organisations.html en v3/organisations.html. Alleen de pagina die bij de
// versie hoort, mag starten; de andere stuurt site-version.js weg, en een pagina die weggaat mag niets doen.
const hoortHier = (versie) => versie === (window.BuckySiteVersion && window.BuckySiteVersion.pagina);
const besloten = window.BuckySiteVersion && window.BuckySiteVersion.versie;
if (besloten) {
    if (hoortHier(besloten)) start();
} else {
    document.addEventListener("bucky:site-versie", (e) => { if (hoortHier(e.detail)) start(); }, { once: true });
}
