/**
 * Asking the server about the exchange and the market, and reading what came back. No DOM here.
 *
 * The VM only asks. The bot looks, works out every sum and moves the shards and the items (ADR 0020), so nothing here knows a price.
 *
 * Every request names the player of this window. If somebody else signed in in another tab, the server refuses it (scope="self" in
 * backend/api/route_policy.py), so an order never lands on another account. The files of the VM do the same (opslag.js).
 */

/** The server waits up to 15 seconds for the bot, and then says so itself. For an order that answer is worth waiting for. */
const READ_MS = 16000;
const WRITE_MS = 20000;

const SILENT = "Bucky did not answer. Check your connection and try again.";
const UNCLEAR = "Bucky sent something this page cannot read. Try again in a minute.";
const OTHER = "Somebody else is signed in to this browser now. Reload the page to go on as that player.";
const NOBODY = "You are signed out in this browser. Reload the page to sign in again.";
/** How the policy layer of the backend refuses a request that names another player than the one of the session. */
const NOT_YOU = "can only point to you";

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const sentence = (v, or) => (typeof v === "string" && v.trim() ? v.slice(0, 400) : or);

/**
 * What an answer means. One of these:
 *   { kind: "ok", data }
 *   { kind: "no", code, message, detail }    refused, and this request did nothing
 *   { kind: "off", message }                 switched off for everybody
 *   { kind: "other", message }               another player is signed in now, or nobody, and this request did nothing
 *   { kind: "lost", code, message }          nobody can say whether it did something
 */
export function read(r) {
    if (r.ok) {
        const body = r.data;
        if (isObject(body) && body.ok === true && isObject(body.data)) return { kind: "ok", data: body.data };
        return { kind: "lost", code: "unclear", message: UNCLEAR };
    }
    const reply = isObject(r.reply) ? r.reply : null;
    if (!reply) return { kind: "lost", code: r.status ? "unclear" : "silent", message: r.status ? UNCLEAR : SILENT };
    if (r.status === 503 && typeof reply.feature === "string") return { kind: "off", message: sentence(reply.error, "This is closed right now.") };
    const error = isObject(reply.error) ? reply.error : { code: reply.code, message: reply.error };
    const code = sentence(error.code, "unknown");
    const message = sentence(error.message, UNCLEAR);
    if (r.status >= 400 && r.status < 500) {
        if (r.status === 401) return { kind: "other", message: NOBODY };
        if (r.status === 400 && message.includes(NOT_YOU)) return { kind: "other", message: OTHER };
        // Bucky always gives a reason. Without one it came from somewhere else, and nobody can say what the request did.
        if (code !== "unknown") return { kind: "no", code, message, detail: Number.isSafeInteger(reply.detail) ? reply.detail : null };
    }
    return { kind: "lost", code, message };
}

/**
 * Two parts of the screen that ask for the same thing at the same moment get one answer. Whoever asks later gets a new one: what is on
 * its way by then may be older than the order that just ended.
 */
export function together(get) {
    let on = null;
    return () => {
        if (!on) {
            on = get();
            queueMicrotask(() => { on = null; });
        }
        return on;
    };
}

/** `gateway` is gatewayClient, `base` the address of the exchange or the market, `userId` the player of this window. */
export function makeAsk(gateway, base, userId) {
    const send = async (method, path, body) => {
        const address = `${base}${path}${path.includes("?") ? "&" : "?"}user_id=${encodeURIComponent(userId)}`;
        return read(await gateway.request(address, { method, ...(body !== undefined && { body }), timeout: method === "GET" ? READ_MS : WRITE_MS }));
    };
    return {
        get: (path) => send("GET", path),
        /** `body` is an object, or the text of a request that has to go out again exactly as it was. */
        send
    };
}
