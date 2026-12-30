/**
 * Buying and selling shares: how many, the two sums next to each other, and the question before anything happens.
 *
 * Every number comes from the server: first for the block, and then once more, with a key, for the question. What the question said goes
 * back exactly as it was, and the bot works it out again (ADR 0020).
 */
import { h } from "../../dom.js";
import { number, plural, signed } from "../trade/format.js";
import { makeAction } from "../trade/once.js";
import { button, card, numberField, quiet, sum } from "../trade/parts.js";

/** After the last key, so a sum is asked for the number somebody meant. */
const AFTER_TYPING_MS = 300;
const MOST_SHARES = 1e9;
const VERB = { buy: ["Buy", "Bought", "bought"], sell: ["Sell", "Sold", "sold"] };

const compared = (profit) => (profit ? `That is ${number(Math.abs(profit))} ${profit > 0 ? "more" : "less"} than you paid for them.` : "That is exactly what you paid for them.");
/** The fee as the sum has it: on top when you buy, off when you sell. */
const fee = (side, n) => (n ? signed(side === "buy" ? n : -n) : "0");
const lines = (t, percent) => [[`${number(t.qty)} \u00d7 ${number(t.each)}`, number(t.gross)], [percent, fee(t.side, t.fee)],
    [t.side === "buy" ? "You pay" : "You get", number(t.total), true]];

/** What the exchange says when an order ends, for flow.js. `askAgain(ticker, side, qty)` shows the new sum. */
export const orderWords = (frame, askAgain) => ({
    app: { id: "exchange", name: "Exchange" },
    history: () => ({ text: "Your orders", act: () => frame.go("orders") }),
    letGo: () => "Look in your orders to see whether it went through.",
    done({ data }) {
        const paid = data.side === "buy" ? `You paid ${number(data.total)} shards.` : `You got ${number(data.total)} shards. ${compared(data.profit)}`;
        return {
            title: `${VERB[data.side][1]} ${number(data.qty)} ${data.ticker}`,
            text: `${paid} You now have ${number(data.coins)}.`,
            body: [sum(lines(data, "Fee")), h("p", { text: `${data.side === "sell" ? `${compared(data.profit)} ` : ""}You now have ${number(data.coins)} shards.` }),
                data.repeated && quiet("Bucky already had this order, so it counted once.")],
            others: [{ text: "Your shares", act: () => { frame.dialog.close(); frame.go("shares"); } }]
        };
    },
    refused({ action, answer }) {
        const { ticker, side, qty } = action.about;
        return {
            title: `Nothing was ${VERB[side][2]}`,
            text: answer.message,
            next: answer.code === "price_moved" || answer.code === "key_used" ? { text: "Show the new sum", act: () => askAgain(ticker, side, qty) } : null
        };
    }
});

/** Ask for the sum, then show the question. A sum moves nothing, so it can be asked for as often as somebody likes. */
export function makeQuote({ ask, frame }) {
    let turn = 0;
    /** From the block, or from a question that is open and needs a new sum. Gives the answer when it is not a sum, so the block can say why. */
    async function quote(ticker, side, qty) {
        const mine = turn += 1;
        const again = frame.dialog.open();
        const wanted = frame.dialog.asking();
        const answer = await ask.send("POST", "/quote", { ticker, side, qty });
        // Closed the question, gone to another page, or asked for something else since.
        if (!wanted() || mine !== turn) return null;
        if (answer.kind !== "ok") {
            if (again) frame.dialog.show({ about: null, title: `Nothing was ${VERB[side][2]}`, body: h("p", { text: answer.message }), others: [{ text: "Close" }] });
            else frame.dialog.close();
            return answer;
        }
        const q = answer.data;
        const text = `${VERB[side][0]} ${number(q.qty)} ${q.ticker} for ${number(q.total)}`;
        const action = makeAction("order", "/orders", { ticker: q.ticker, side: q.side, qty: q.qty, each: q.each, total: q.total, tick: q.tick, key: q.key },
            { text, ticker: q.ticker, side: q.side, qty: q.qty });
        frame.dialog.show({
            about: action, title: `${VERB[side][0]} ${number(q.qty)} ${q.ticker}?`, sub: q.name,
            body: [sum(lines(q, `Fee ${q.fee_percent}%, rounded up`)),
                h("p", { text: `${number(q.coins)} shards now, ${number(q.coins_after)} after this. The price holds until ${q.until}.` }),
                q.note && quiet(q.note),
                side === "sell" && q.profit !== null && h("p", { text: compared(q.profit) })],
            main: { text: `${VERB[side][0]} for ${number(q.total)}`, look: side === "buy" ? "is-go" : "is-stop", act: () => frame.flow.send(action) }
        });
        return null;
    }
    return quote;
}

/** The block next to the chart. `quote` is the one of makeQuote. `set(company page)` gives it the newest figures. */
export function makeOrder({ ask, frame, quote, ticker }) {
    const body = h("div", { class: "os-tr-order" });
    const reason = h("p", { class: "os-tr-reason", role: "alert", hidden: true });
    const buy = button("Buy", () => press("buy"), { key: "buy" });
    const sell = button("Sell", () => press("sell"), { key: "sell" });
    const why = h("p", { class: "os-stiltekst", hidden: true });
    const purse = h("p", { class: "os-stiltekst" });
    const field = numberField({ label: "Shares", key: "qty", start: 10, most: MOST_SHARES, wrong: () => "Type a whole number, like 10.", on: typed });
    let now = null;
    let sums = null;
    let timer = 0;
    let turn = 0;
    let waits = false;

    async function load() {
        const qty = field.value();
        const mine = turn += 1;
        if (qty === null) return;
        body.dataset.waits = "";
        const answer = await ask.get(`/companies/${encodeURIComponent(ticker)}/sums?qty=${qty}`);
        if (mine !== turn) return;
        delete body.dataset.waits;
        // No sum now is not a problem: the question that follows has its own.
        if (answer.kind === "ok") sums = answer.data;
        draw();
    }
    function typed() {
        reason.hidden = true;
        clearTimeout(timer);
        timer = setTimeout(load, AFTER_TYPING_MS);
        draw();
    }

    async function press(side) {
        const qty = field.value();
        if (waits || qty === null || !frame.flow.free()) return;
        waits = true;
        reason.hidden = true;
        draw();
        const no = await quote(ticker, side, qty);
        waits = false;
        draw();
        if (!no) return;
        reason.textContent = no.kind === "lost" ? `${no.message} Nothing was bought or sold.` : no.message;
        reason.hidden = false;
    }

    /** Why a button is off, in words: [for buying, for selling]. */
    function off() {
        const { state, mine, company } = now;
        if (!frame.flow.free()) return ["There is an order without an answer. First see how that one ended."];
        if (company.status === "paused") return ["Paused after a big move. You can trade again when it opens."];
        if (!state.can_buy && !state.can_sell) return ["Buying and selling are closed right now."];
        return [state.can_buy ? null : "Buying is paused right now.",
            state.can_sell ? mine.qty ? null : `You own no ${ticker} yet, so there is nothing to sell.` : "Selling is closed right now."];
    }

    function draw() {
        if (!now) return;
        const { company, mine } = now;
        const qty = field.value();
        const s = sums && sums.tick === company.tick ? sums : null;
        const at = (side, name) => (s ? s[side][name] : null);
        const show = (v, f = number) => (v === null ? "\u2026" : f(v));
        body.replaceChildren(h("table", { class: "os-tr-sum" },
            h("thead", {}, h("tr", {}, h("td", {}), h("th", { scope: "col", text: "Buy" }), h("th", { scope: "col", text: "Sell" }))), h("tbody", {}, [
            ["Price per share", number(company.buy), number(company.sell)],
            [`${s ? number(s.qty) : "\u2026"} \u00d7 price`, show(at("buy", "gross")), show(at("sell", "gross"))],
            [s ? `Fee ${s.fee_percent}%` : "Fee", show(at("buy", "fee"), (n) => fee("buy", n)), show(at("sell", "fee"), (n) => fee("sell", n))],
            ["You pay or get", show(at("buy", "total")), show(at("sell", "total")), true]
        ].map(([name, a, b, total]) => h("tr", { class: total ? "is-total" : null }, h("th", { scope: "row", text: name }), h("td", { text: a }),
            h("td", { text: b }))))));
        const [noBuy, noSell = noBuy] = off();
        for (const [b, side, no] of [[buy, "buy", noBuy], [sell, "sell", noSell]]) {
            b.lastElementChild.textContent = qty === null ? VERB[side][0] : `${VERB[side][0]} ${number(qty)}`;
            b.disabled = Boolean(no) || qty === null;
            b.toggleAttribute("data-waits", waits);
        }
        why.textContent = [noBuy, noSell === noBuy ? null : noSell].filter(Boolean).join(" ");
        why.hidden = !why.textContent;
        purse.textContent = `You have ${number(mine.coins)} shards${mine.enough_for ? `, enough for ${plural(mine.enough_for, "share")}` : ""}.`;
    }

    return {
        el: card(`Trade ${ticker}`, field.el, body, h("div", { class: "os-tr-two" }, buy, sell), reason, why, purse),
        set(data) {
            now = data;
            const { qty } = data.mine;
            field.quick([[1, "1", "1 share"], [10, "10", "10 shares"], [100, "100", "100 shares"],
                ...(qty ? [[qty, `All ${number(qty)}`, `All ${plural(qty, "share")} you own`]] : [])]);
            draw();
            if (!sums || sums.tick !== data.company.tick) load();
        },
        /** Something else is on its way, or is not any more. */
        redraw: draw,
        stop: () => { clearTimeout(timer); turn = -1e9; }
    };
}
