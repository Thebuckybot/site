/* buckybot.app: the calls of profile.html. Always with the session cookie; never throws.
   { ok, status, body }; status 0 means there was no usable answer. */
import { API_URL } from "../../js/config.js";

/** How long a call may take. A preview and a save wait for the bot, so they get longer than a read. */
const DEADLINE = 8000;
export const TRAAG = 15000;

export async function vraag(pad, { methode = "GET", lichaam = null, deadline = DEADLINE } = {}) {
    const ctl = new AbortController();
    const klok = setTimeout(() => ctl.abort(), deadline);
    try {
        const res = await fetch(`${API_URL}${pad}`, {
            method: methode, credentials: "include", signal: ctl.signal,
            ...(lichaam && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(lichaam) }),
        });
        let body = {};
        try { body = (await res.json()) || {}; } catch (_e) { /* not JSON: an empty object */ }
        return { ok: res.ok, status: res.status, body };
    } catch (_e) {
        return { ok: false, status: 0, body: {} };
    } finally {
        clearTimeout(klok);
    }
}

/**
 * A call to /api/v1: {ok, status, data, code, bericht, feature, retry, netwerk}. A 503 of a switched-off flag has `feature`
 * instead of a code; `retry` is in the body because the Retry-After header is not readable from the browser.
 */
export async function v1(pad, opties) {
    const r = await vraag(pad, opties);
    const obj = r.body && typeof r.body === "object" && !Array.isArray(r.body) ? r.body : {};
    const fout = obj.error !== null && typeof obj.error === "object" ? obj.error : null;
    const retry = Number(obj.retry_after);
    return {
        ok: r.ok && obj.ok === true,
        status: r.status,
        data: obj.ok === true && obj.data && typeof obj.data === "object" ? obj.data : null,
        code: fout && typeof fout.code === "string" ? fout.code : null,
        bericht: fout && typeof fout.message === "string" ? fout.message : null,
        feature: typeof obj.feature === "string" ? obj.feature : null,
        retry: Number.isFinite(retry) && retry > 0 ? Math.min(3600, Math.ceil(retry)) : null,
        netwerk: r.status === 0,
    };
}

export const STIL = "Bucky did not answer. Try again in a minute.";

/** The sentence of an error answer, or the fallback. */
export const zin = (r) => (typeof r.body.error === "string" ? r.body.error : STIL);

export const getal = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString("en-US") : "0");

const KORT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** 1200000 -> "1.2M". */
export const kort = (n) => (Number.isFinite(Number(n)) ? KORT.format(Number(n)) : "0");
