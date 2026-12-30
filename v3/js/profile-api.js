/* buckybot.app: the calls of profile.html. Always with the session cookie; never throws.
   { ok, status, body }; status 0 means there was no usable answer. */
import { API_URL } from "../../js/config.js";
import { fetchMetDeadline } from "../../js/sessie.js";

export async function vraag(pad, { methode = "GET", lichaam = null } = {}) {
    try {
        const res = await fetchMetDeadline(`${API_URL}${pad}`, {
            method: methode, credentials: "include",
            ...(lichaam && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(lichaam) }),
        });
        let body = {};
        try { body = (await res.json()) || {}; } catch (_e) { /* not JSON: an empty object */ }
        return { ok: res.ok, status: res.status, body };
    } catch (_e) {
        return { ok: false, status: 0, body: {} };
    }
}

export const STIL = "Bucky did not answer. Try again in a minute.";

/** The sentence of an error answer, or the fallback. */
export const zin = (r) => (typeof r.body.error === "string" ? r.body.error : STIL);

export const getal = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString("en-US") : "0");
