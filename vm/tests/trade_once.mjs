/**
 * One press, one trade: the flow of vm/shell/apps/trade/once.js against a bot that keeps its promises and a network that does not.
 *
 *   node trade_once.mjs [rounds] [first seed]            thousands of random presses; prints what happened
 *   node trade_once.mjs [rounds] [first seed] broken     the same with a flow that makes a new request after a silence: has to fail
 *
 * The fake bot has the rules of ADR 0020: a key is one order, and a repeated request gets the first result back. The network loses
 * requests, loses answers, and turns answers into nonsense. What must hold, whatever happens:
 *   1. a confirmation is executed at most once;
 *   2. "done" means exactly once, with the sum of the confirmation, and "nothing happened" means never;
 *   3. as long as a request is open, no other one leaves.
 */
import assert from "node:assert/strict";
import { makeAsk, read, together } from "../shell/apps/trade/ask.js";
import { clock, day, moment, near, number, plural, short, signed, typed } from "../shell/apps/trade/format.js";
import { makeAction, makeOnce, PROOF } from "../shell/apps/trade/once.js";

const [rounds = 400, first = 0, mode = ""] = process.argv.slice(2);

/** A dice that rolls the same way every time: a red round can be played again with its number. */
function dice(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The exchange, as far as an order goes: a price per tick, a balance, and a book with one line per key. */
function makeBot(chance) {
    const book = [];
    let tick = 100;
    let coins = 1000;
    const no = (status, code, detail = null) => ({ ok: false, status, error: code, data: null, reply: { ok: false, error: { code, message: `Refused, ${code}.` }, detail } });
    return {
        book,
        move: () => { tick += 1; },
        pay: (n) => { coins += n; },
        quote: () => ({ tick, total: 10 + tick, key: `key-${Math.floor(chance() * 1e12)}` }),
        order(text) {
            const { key, tick: seen, total } = JSON.parse(text);
            // The doors in front: they come before the look in the book, so they say nothing about an earlier try.
            const door = chance();
            if (door < 0.05) return no(429, "too_fast");
            if (door < 0.10) return no(409, "busy");
            if (door < 0.13) return no(403, "not_open");
            if (door < 0.16) return no(503, "unavailable");
            const done = book.find((o) => o.key === key);
            if (done) return { ok: true, status: 200, error: null, data: { ok: true, data: { ...done, coins, repeated: true } } };
            if (seen !== tick) return no(409, "price_moved", 10 + tick);
            if (coins < total) return no(409, "not_enough_shards", coins);
            coins -= total;
            const row = { id: book.length + 1, key, total };
            book.push(row);
            if (chance() < 0.05) return no(500, "failed");            // done, and only the answer went wrong
            return { ok: true, status: 200, error: null, data: { ok: true, data: { ...row, coins, repeated: false } } };
        }
    };
}

/** What can happen to a request on its way there and back. */
function makeNetwork(chance, bot, sent) {
    const silence = { ok: false, status: 0, error: "network error", data: null };
    return async (action) => {
        sent.push(action.body);
        await Promise.resolve();
        if (chance() < 0.2) return silence;                                                             // never arrived
        const answer = bot.order(action.body);
        const back = chance();
        if (back < 0.15) return silence;                                                                // done, and nobody heard
        if (back < 0.20) return { ok: false, status: 502, error: "backend responded 502", data: null, reply: null };
        if (back < 0.23) return { ok: false, status: 200, error: "malformed backend response", data: null };
        if (back < 0.25) return { ok: true, status: 200, error: null, data: { ok: true } };
        return answer;
    };
}

async function round(seed) {
    const chance = dice(seed);
    const bot = makeBot(chance);
    const sent = [];
    const network = makeNetwork(chance, bot, sent);
    const byItself = [];
    let ends = [];
    const once = makeOnce({
        send: async (action) => {
            // The broken flow makes a new confirmation for the second try, as if the player pressed Buy again.
            const again = mode === "broken" && once.state().checks > 0;
            const used = again ? { ...action, body: JSON.stringify({ ...JSON.parse(action.body), key: `new-${chance()}` }) } : action;
            return read(await network(used));
        },
        later: (f) => byItself.push(f)
    });
    once.listen((_state, end) => { if (end) ends.push(end); });
    const seen = { done: 0, refused: 0, "let-go": 0 };
    let blocked = 0;

    for (let press = 0; press < 12; press += 1) {
        const quote = bot.quote();
        if (chance() < 0.2) bot.move();
        if (chance() < 0.1) bot.pay(200);
        const action = makeAction("order", "/orders", quote, { total: quote.total });
        const before = sent.length;
        const open = once.state().phase === "open";
        // A double click, or somebody who keeps pressing: all at once, before any answer is there.
        const presses = 1 + Math.floor(chance() * 3);
        const all = Array.from({ length: presses }, () => once.start(action));
        const answers = await Promise.all(all);
        assert.equal(answers.filter(Boolean).length, open ? 0 : 1, `seed ${seed}: more than one press counted`);
        if (open) {
            blocked += 1;
            assert.equal(sent.length, before, `seed ${seed}: another request left while one was open`);
        }
        while (once.state().phase === "open" && chance() < 0.8) {
            const { action: kept, checks } = once.state();
            if (chance() < 0.3) bot.move();
            if (!checks && byItself.length && chance() < 0.5) byItself.splice(0).forEach((f) => f());
            else once.check();
            await once.check();                                           // while it is on its way this one does nothing
            while (once.state().phase === "busy") await Promise.resolve();
            assert.ok(sent.slice(before).every((text) => text === sent[before] || text === kept.body) || mode === "broken");
        }
        byItself.length = 0;
        if (once.state().phase === "open" && chance() < 0.3) once.letGo();
        for (const end of ends) {
            seen[end.end] += 1;
            const { key, total } = JSON.parse(end.action.body);
            const lines = bot.book.filter((o) => o.key === key);
            if (end.end === "done") {
                assert.equal(lines.length, 1, `seed ${seed}: done, but ${lines.length} times in the book`);
                assert.equal(lines[0].total, total);
                assert.equal(end.data.total, total);
            }
            if (end.end === "refused") assert.equal(lines.length, 0, `seed ${seed}: "nothing happened", but it did`);
        }
        ends = [];
    }
    // Every line in the book belongs to a confirmation of the player, and to one only.
    const keys = bot.book.map((o) => o.key);
    assert.equal(new Set(keys).size, keys.length);
    const confirmed = new Set(sent.map((text) => JSON.parse(text).key));
    assert.ok(keys.every((k) => confirmed.has(k)));
    assert.ok(!keys.some((k) => k.startsWith("new-")), `seed ${seed}: an order nobody confirmed`);
    return { ...seen, blocked, orders: keys.length };
}

const sum = {};
for (let seed = Number(first); seed < Number(first) + Number(rounds); seed += 1) {
    for (const [name, n] of Object.entries(await round(seed))) sum[name] = (sum[name] || 0) + n;
}

/* ---------- the edges, one by one ---------- */
const answers = (...list) => { const left = [...list]; return async () => read(left.shift()); };
const good = { ok: true, status: 200, data: { ok: true, data: { total: 5, repeated: false } } };
const silent = { ok: false, status: 0, error: "x", data: null };
const no = (status, code, message = "No.") => ({ ok: false, status, error: "x", data: null, reply: { ok: false, error: { code, message }, detail: null } });
const buy = makeAction("order", "/orders", { key: "a", total: 5 }, { total: 5 });

{   // The text of a request is made once, and nobody can change it afterwards.
    assert.throws(() => { buy.body = "{}"; });
    assert.throws(() => { buy.about.total = 6; });
}
{   // Not before a check: letting go right away would invite a second order.
    const once = makeOnce({ send: answers(silent, silent), later: () => {} });
    assert.equal((await once.start(buy)).end, "open");
    assert.equal(once.letGo(), false);
    await once.check();
    assert.equal(once.letGo(), true);
    assert.equal(once.state().phase, "free");
}
{   // A door in front proves nothing about the first try, but it does when it was the first try itself.
    for (const code of ["busy", "too_fast", "rate_limited"]) {
        const now = await makeOnce({ send: answers(no(409, code)), later: () => {} }).start(buy);
        assert.deepEqual([now.end, now.again], ["refused", true], code);
        const once = makeOnce({ send: answers(silent, no(409, code)), later: () => {} });
        await once.start(buy);
        assert.equal((await once.check()).end, "open", code);
    }
    for (const code of ["not_open", "no_profile", "bad_request", "something_new"]) {
        const once = makeOnce({ send: answers(silent, no(409, code)), later: () => {} });
        await once.start(buy);
        assert.equal((await once.check()).end, "open", `${code} is no proof`);
    }
}
{   // Every code we call proof ends an open request, and only for its own kind.
    for (const [kind, codes] of Object.entries(PROOF)) {
        for (const code of codes) {
            const once = makeOnce({ send: answers(silent, no(409, code)), later: () => {} });
            await once.start(makeAction(kind, "/x", { a: 1 }, {}));
            assert.equal((await once.check()).end, "refused", `${kind} ${code}`);
        }
    }
}
{   // Another player in this browser: the first try did nothing, but a check by the wrong player says nothing about mine.
    const other = no(400, "bad_request", "This works on your own account; 'user_id' can only point to you.");
    assert.equal(read(other).kind, "other");
    assert.equal((await makeOnce({ send: answers(other), later: () => {} }).start(buy)).end, "refused");
    const once = makeOnce({ send: answers(silent, other), later: () => {} });
    await once.start(buy);
    assert.equal((await once.check()).end, "open");
}
{   // Switched off halfway: the first try did nothing, a later one says nothing.
    const off = { ok: false, status: 503, error: "x", data: null, reply: { error: "Closed for now.", feature: "stocks_vm" } };
    assert.deepEqual(read(off), { kind: "off", message: "Closed for now." });
    assert.equal((await makeOnce({ send: answers(off), later: () => {} }).start(buy)).end, "refused");
}
{   // A sender that throws is a silence, not a refusal.
    const once = makeOnce({ send: async () => { throw new Error("x"); }, later: () => {} });
    assert.equal((await once.start(buy)).end, "open");
}
{   // The check that goes by itself goes once, and not when the player was faster.
    let itself = null;
    let n = 0;
    const once = makeOnce({ send: async () => { n += 1; return read(silent); }, later: (f) => { itself = f; } });
    await once.start(buy);
    await once.check();
    itself();
    await Promise.resolve();
    assert.equal(n, 2);
}
{   // The request itself: the address names the player, the text goes out as it is.
    const seen = [];
    const ask = makeAsk({ request: async (path, options) => { seen.push([path, options]); return good; } }, "/api/v1/me/exchange", "100000000000000001");
    assert.equal((await ask.send("POST", "/orders", buy.body)).kind, "ok");
    await ask.get("/companies/GOLDWR?range=week");
    assert.equal(seen[0][0], "/api/v1/me/exchange/orders?user_id=100000000000000001");
    assert.equal(seen[0][1].body, buy.body);
    assert.equal(seen[1][0], "/api/v1/me/exchange/companies/GOLDWR?range=week&user_id=100000000000000001");
    assert.ok(!("body" in seen[1][1]));
}
{   // Two that ask at the same moment share one answer. Later there is a new one, even when the old one is still on its way.
    const waiting = [];
    const get = together(() => new Promise((done) => waiting.push(done)));
    const [a, b] = [get(), get()];
    await Promise.resolve();
    const c = get();
    assert.deepEqual([a === b, a === c, waiting.length], [true, false, 2]);
}
{   // Nonsense never becomes a yes.
    for (const data of [null, [], "ok", 5, {}, { ok: true }, { ok: true, data: [] }, { ok: false, data: {} }, { ok: "true", data: {} }]) {
        assert.equal(read({ ok: true, status: 200, data }).kind, "lost", JSON.stringify(data));
    }
    for (const status of [500, 502, 503, 504, 530]) assert.equal(read(no(status, "failed")).kind, "lost", String(status));
    assert.equal(read({ ok: false, status: 403, error: "x", data: null, reply: null }).kind, "lost", "a page of a proxy is no answer of the bot");
    // A refusal without a reason does not say that nothing happened: a conflict can be about the very first try (K4 of the review).
    for (const reply of [{ ok: false }, { ok: false, error: "Conflict" }, { ok: false, error: { message: "Conflict" } }, { ok: false, error: { code: "" } }]) {
        assert.equal(read({ ok: false, status: 409, error: "x", data: null, reply }).kind, "lost", JSON.stringify(reply));
        assert.equal((await makeOnce({ send: async () => read({ ok: false, status: 409, error: "x", data: null, reply }), later: () => {} }).start(buy)).end, "open");
    }
    assert.equal(read(no(409, "price_moved")).kind, "no");
}

/* ---------- numbers and times ---------- */
assert.deepEqual([0, 5, 1314123, -1068].map(number), ["0", "5", "1,314,123", "\u22121,068"]);
assert.deepEqual([0, 5, -5].map(signed), ["0", "+5", "\u22125"]);
assert.deepEqual([999999, 1250000, 24000000, 180000000, -2500000, 1e12].map(short), ["999,999", "1.25M", "24M", "180M", "\u22122.5M", "1000B"]);
assert.deepEqual([plural(1, "share"), plural(0, "share"), plural(1200, "share")], ["1 share", "0 shares", "1,200 shares"]);
assert.deepEqual([clock("2026-12-21T18:05:00Z"), day("2026-12-01T00:00:00Z"), moment("2026-12-21T18:00:00Z")], ["18:05", "1 Dec", "21 Dec, 18:00 UTC"]);
assert.deepEqual([near("2026-12-21T19:00:00Z", "2026-12-21T18:00:00Z"), near("2026-12-22T00:00:00Z", "2026-12-21T23:45:00Z")], ["19:00 UTC", "22 Dec, 00:00 UTC"]);
for (const [text, n] of [["10", 10], [" 1,000 ", 1000], ["1 000", 1000], ["12,345,678", 12345678], ["0", null], ["", null], ["-5", null], ["1.5", null], ["1.000", null], ["1,00", null], ["1e3", null], ["ten", null], ["99999999999999999999", null]]) {
    assert.equal(typed(text), n, `typed ${JSON.stringify(text)}`);
}
assert.equal(typed("101", 100), null);

console.log(`${rounds} rounds: ${Object.entries(sum).map(([k, n]) => `${n} ${k}`).join(", ")}`);
