/**
 * Wie zit er achter het scherm? Leest de bestaande Discord-sessie van de site (/api/me) en bewaart niets.
 *
 * Met opzet niet `haalLogin()` uit js/sessie.js: die zet de naam en de avatar in sessionStorage, en hij maakt van een storing
 * hetzelfde antwoord als van "uitgelogd". Hier zijn dat drie verschillende dingen: "in", "uit" en "stil" (geen bruikbaar
 * antwoord). Bij "stil" vragen we niemand om opnieuw in te loggen, want dat helpt dan niet.
 */
import { API_URL } from "../../js/config.js";
import { fetchMetDeadline, loginUrl, uitloggen } from "../../js/sessie.js";
import { startPagina } from "../core/launch.js";

/** De loginlink. Zonder schuine streep: de terugkeerlijst van de backend (safe_return_path) kent alleen een los .html-bestand. */
export const loginLink = (start) => loginUrl(startPagina(start));

/**
 * Een 401 is niet altijd "uitgelogd". De backend geeft hem ook als alleen Discord even niet antwoordt (backend/api/auth.py):
 * dan staat er een `error` bij, is de sessie gewoon nog goed, en mag je werk niet weg. Uitgelogd is alleen wat hier staat.
 */
function isUitgelogd(body) {
    if (!body || typeof body !== "object") return false;
    if (body.code === "not_signed_in" || body.code === "session_invalid") return true;
    return body.logged_in === false && !body.error;
}

export async function leesSessie() {
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/me`, { credentials: "include" });
        if (!res.ok && res.status !== 401) return { stand: "stil" };
        const body = await res.json();
        if (isUitgelogd(body)) return { stand: "uit" };
        const u = res.ok && body && body.logged_in === true && body.user;
        if (!u || !u.id || typeof u.username !== "string" || !u.username) return { stand: "stil" };
        return { stand: "in", user: { id: String(u.id), username: u.username, avatar: avatarUrl(u) } };
    } catch (_e) {
        return { stand: "stil" };
    }
}

/** Alleen een adres dat uit een echt id en een echte hash bestaat; anders null (dan tekent de schil een letter). */
function avatarUrl(u) {
    const id = String(u.id);
    const hash = String(u.avatar || "");
    if (!/^\d{5,20}$/.test(id) || !/^(a_)?[0-9a-f]{32}$/i.test(hash)) return null;
    return `https://cdn.discordapp.com/avatars/${id}/${hash}.webp?size=128`;
}

/** "uit" als de server het bevestigde, "nee" als hij weigerde, "stil" als er geen antwoord kwam (dan weten we het niet). */
export async function logUit() {
    try {
        return (await uitloggen()) ? "uit" : "nee";
    } catch (_e) {
        return "stil";
    }
}

/** Waar je ingelogd bent: een lijst, of null als de server het niet zei. */
export async function leesSessies() {
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/v1/auth/sessions`, { credentials: "include" });
        const body = await res.json();
        const items = res.ok && body && body.ok && body.data && body.data.items;
        return Array.isArray(items) ? items : null;
    } catch (_e) {
        return null;
    }
}

/** Overal uitloggen, ook hier. Dezelfde uitslag als `logUit`. */
export async function logUitOveral() {
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/v1/auth/logout-all`, { method: "POST", credentials: "include" });
        return res.ok ? "uit" : "nee";
    } catch (_e) {
        return "stil";
    }
}
