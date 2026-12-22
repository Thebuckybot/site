/**
 * Wie zit er achter het scherm? Leest de bestaande Discord-sessie van de site (/api/me) en bewaart niets.
 *
 * Met opzet niet `haalLogin()` uit js/sessie.js: die zet de naam en de avatar in sessionStorage, en hij maakt van een storing
 * hetzelfde antwoord als van "uitgelogd". Hier zijn dat drie verschillende dingen: "in", "uit" en "stil" (geen bruikbaar
 * antwoord). Bij "stil" vragen we niemand om opnieuw in te loggen, want dat helpt dan niet.
 */
import { API_URL } from "../../js/config.js";
import { fetchMetDeadline, loginUrl, uitloggen } from "../../js/sessie.js";

/** Zonder schuine streep: de terugkeerlijst van de backend (safe_return_path) kent alleen een los .html-bestand. */
export const LOGIN = loginUrl("vm.html");

export async function leesSessie() {
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/me`, { credentials: "include" });
        if (res.status === 401) return { stand: "uit" };
        if (!res.ok) return { stand: "stil" };
        const body = await res.json();
        if (body && body.logged_in === false) return { stand: "uit" };
        const u = body && body.logged_in === true && body.user;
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

/** `true` als de server het uitloggen bevestigde. */
export async function logUit() {
    try {
        return await uitloggen();
    } catch (_e) {
        return false;
    }
}
