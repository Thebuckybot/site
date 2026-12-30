/**
 * One press, one trade. This is the part of the exchange and the market that guards the shards of a player. No DOM here.
 *
 * WHAT THE SERVER PROMISES (ADR 0020): the same request twice is one trade. On the exchange the key of the sum sees to that, on the
 * market `after` and `version` do. WHAT THIS FILE PROMISES: as long as nobody knows how a request ended, no other request that buys,
 * sells or posts goes out. The text of the first one is kept to the letter, and only that same text goes out again.
 *
 *   free  start   > busy
 *   busy  yes     > free   done, once
 *         no      > free   refused, and nothing happened
 *         silence > open   it may have happened
 *   open  check   > busy   the same text again
 *         let go  > free   only after a check that did not help; the player looks in the history instead
 */

/** Not now, but the same request may go again: nothing happened, and nothing about it changed. */
const NOT_NOW = new Set(["busy", "too_fast", "rate_limited"]);

/**
 * Which refusals of a REPEATED request prove that the first one did nothing either.
 *
 * The bot first looks whether this request already happened, and gives that result back. So a refusal it can only give after that
 * look is proof, and so is one that hangs on the text of the request alone. Any other refusal comes from an earlier door ("wait a
 * minute", "not available") and says nothing about the first try. A code that is not in the list is no proof.
 * Counterpart: `order` in stock_store.py, `_settled` and the plans in market_store.py. tests/test_vm_trade_chain.py checks it there.
 */
export const PROOF = {
    order: new Set(["bad_value", "key_used", "trading_closed", "buying_closed", "closing", "halted", "price_moved", "too_small", "too_young",
        "not_enough_shards", "not_enough_shares", "player_limit", "exchange_limit", "bids_and_shares", "company_player_limit",
        "too_many_buys", "bought_too_much", "company_full", "exchange_full", "almost_full"]),
    // `bot` is not here: it is said before the bot looks at the version of the offer.
    take: new Set(["bad_value", "gone", "changed", "expired", "own_offer", "not_enough_left", "no_item", "not_tradable", "buyer_max",
        "bidder_full", "not_enough_shards", "not_enough_items", "price_check_changed", "confirm_extreme",
        // Who may sell, and offers that only go as a whole: all said after the version of the offer was checked.
        "on_hold", "level_too_low", "too_young", "whole_only"]),
    // `changed` is not here: it can also mean that this very offer is there, and got another price since.
    post: new Set(["bad_value", "too_large", "too_young", "level_too_low", "too_many_offers", "not_enough_items", "not_enough_shards",
        "bid_limit", "bid_limit_shares"])
};

/** After a silence the same request goes out once by itself, this much later. A short hiccup then solves itself. */
const BY_ITSELF_MS = 3000;

/** Something the player confirmed. `values` become the text of the request now, once; `about` is what the screen says about it. */
export function makeAction(kind, path, values, about) {
    return Object.freeze({ kind, path, body: JSON.stringify(values), about: Object.freeze({ ...about }) });
}

/** `send(action)` gives an answer as `read` in ask.js makes it. `later(do)` starts the check that goes by itself. */
export function makeOnce({ send, later = (f) => setTimeout(f, BY_ITSELF_MS) }) {
    const ears = new Set();
    let state = Object.freeze({ phase: "free", action: null, checks: 0, answer: null });

    function put(phase, action, checks, answer, end = null) {
        state = Object.freeze({ phase, action, checks, answer });
        for (const ear of [...ears]) ear(state, end);
        return end;
    }

    /** How did it end? `null` means: we do not know. */
    function judge(action, answer, repeated) {
        if (answer.kind === "ok") return { end: "done", action, data: answer.data };
        const proof = repeated ? answer.kind === "no" && PROOF[action.kind].has(answer.code) : answer.kind !== "lost";
        return proof ? { end: "refused", action, answer, again: answer.kind === "no" && NOT_NOW.has(answer.code) } : null;
    }

    async function go(action, checks) {
        put("busy", action, checks, null);
        let answer;
        try {
            answer = await send(action);
        } catch (_e) {
            answer = { kind: "lost", code: "silent", message: "Bucky did not answer." };
        }
        const end = judge(action, answer, checks > 0);
        if (end) return put("free", null, 0, null, end);
        put("open", action, checks, answer);
        if (!checks) later(() => { if (state.phase === "open" && state.action === action && !state.checks) check(); });
        return { end: "open", action, answer };
    }

    /** Ask again, with exactly the same text. Does nothing unless a request is open. */
    function check() {
        return state.phase === "open" ? go(state.action, state.checks + 1) : Promise.resolve(null);
    }

    return {
        state: () => state,
        /** The first press. A second one while the first is on its way, or while an older one is still open, does nothing at all. */
        start: (action) => (state.phase === "free" ? go(action, 0) : Promise.resolve(null)),
        check,
        /** The player stops asking. Not before the same request went out a second time. */
        letGo() {
            if (state.phase !== "open" || !state.checks) return false;
            put("free", null, 0, null, { end: "let-go", action: state.action });
            return true;
        },
        /** `ear(state, end)` hears every change; `end` is there when a request ended. Gives the way to stop listening. */
        listen(ear) {
            ears.add(ear);
            return () => ears.delete(ear);
        }
    };
}

const kept = new Map();

/** One of these per player and per app, for as long as the page lives: an open request outlives the window it came from. */
export function keptFor(name, make) {
    if (!kept.has(name)) kept.set(name, make());
    return kept.get(name);
}
