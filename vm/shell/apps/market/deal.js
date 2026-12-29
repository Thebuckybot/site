/**
 * Everything on the market that moves shards or items: buying, selling into a bid, posting, another price, and cancelling.
 *
 * Each of them starts with a sum of the server and ends with exactly that sum going back. The bot checks it again and carries it out.
 * Buying and posting go through once.js, so a request is never made twice. Another price and cancelling set something: the same
 * request a second time changes nothing more.
 */
import { h } from "../../dom.js";
import { icoon } from "../../icons.js";
import { number, plural, signed } from "../trade/format.js";
import { makeAction } from "../trade/once.js";
import { numberField, quiet, sum } from "../trade/parts.js";

const AFTER_TYPING_MS = 350;
const MOST = 1e15;
const NAMES = { 24: "24 hours", 72: "3 days", 168: "7 days" };
export const lasts = (hours) => NAMES[hours] || `${number(hours)} hours`;
export const things = (qty, item) => `${number(qty)}x ${item.name}`;
const LOOK_AGAIN = new Set(["changed", "price_check_changed", "not_enough_left", "confirm_extreme"]);

/** The price check, in the sentences of the bot. A warning has a sign and a word, never only a colour. */
export const checkLines = (check) => check && h("div", { class: "os-tr-check" }, h("h4", { text: "Price check" }),
    check.lines.map((l) => h("p", { class: l.warning ? "is-warning" : null }, l.warning && icoon("warn"), h("span", { text: l.text }))), quiet(check.guide));
const warning = (text) => text && h("p", { class: "os-tr-warning" }, icoon("warn"), h("span", { text }));
const shardsLine = (q) => `${number(q.coins)} shards now, ${number(q.coins_after)} after this.`;

/** What the market says when buying, selling or posting ends, for flow.js. `deals()` has the functions below. */
export const marketWords = (frame, deals) => ({
    app: { id: "market", name: "Market" },
    history: ({ kind }) => (kind === "take" ? { text: "History", act: () => frame.go("history") } : { text: "Your offers", act: () => frame.go("mine") }),
    letGo: ({ kind }) => (kind === "take" ? "Look in your history to see whether it went through." : "Look in your offers to see whether it was posted."),
    done({ action, data }) {
        const repeated = data.repeated && quiet("Bucky already had this request, so it counted once.");
        if (action.kind === "post") {
            const { offer } = data;
            const what = `${offer.kind === "sell" ? "Offer" : "Bid"} M${offer.id}`;
            const open = data.status === "open";
            const text = `${things(offer.qty_total, offer.item)} at ${number(offer.each)} each. ${open ? `It ends in ${offer.ends_in}.` : "It is not open any more, so look in your history."}`;
            return {
                title: open ? `${what} is open` : `${what} was posted`, text,
                body: [h("p", { text }), h("p", { text: `You now have ${number(data.coins)} shards and ${number(data.owned)} of this item.` }), repeated],
                others: [{ text: "Your offers", act: () => { frame.dialog.close(); frame.go("mine"); } }]
            };
        }
        const bought = data.side === "buy";
        return {
            title: `${bought ? "Bought" : "Sold"} ${things(data.qty, data.item)}`,
            text: `You ${bought ? "paid" : "got"} ${number(data.total)} shards. You now have ${number(data.coins)}.`,
            body: [sum(tradeLines(data)), h("p", { text: `You now have ${number(data.coins)} shards and ${number(data.owned)} of this item.` }), repeated],
            others: [{ text: "History", act: () => { frame.dialog.close(); frame.go("history"); } }]
        };
    },
    refused({ action, answer }) {
        const { kind, about } = action;
        const again = kind === "take" ? LOOK_AGAIN.has(answer.code) && { text: "Look again",
            act: () => deals().take(about.offer, answer.code === "not_enough_left" && answer.detail > 0 ? answer.detail : about.qty) }
            : (answer.code === "changed" || answer.code === "confirm_price") && { text: "Look again", act: () => deals().post(about.draft) };
        return { title: kind === "post" ? "Nothing was posted" : about.side === "buy" ? "Nothing was bought" : "Nothing was sold", text: answer.message,
            next: again || null };
    }
});

/** Price times amount, what the tax takes, and what is left. A buyer pays no tax. */
function tradeLines(q, percent) {
    const buying = q.side === "buy";
    return [[`${number(q.qty)} \u00d7 ${number(q.each)}`, number(q.gross)], !buying && [percent ? `Tax ${percent}%` : "Tax", signed(-q.tax)],
        [buying ? "You pay" : "You get", number(q.total), true]].filter(Boolean);
}

export function makeDeals({ ask, frame }) {
    let turn = 0;
    let timer = 0;

    /** As long as nobody knows how the last request ended, nothing new starts. */
    function waits() {
        if (frame.flow.free()) return false;
        frame.dialog.show({ about: null, title: "One request has no answer yet",
            body: h("p", { text: "First see how that one ended. Press Check again at the top; it can never count twice." }), others: [{ text: "Close" }] });
        return true;
    }

    /**
     * One question to the server from a button or from an open dialog. Gives the sum, or null when there is nothing to show any more.
     * A refusal is shown in the dialog that was open; without one it goes to `tell`.
     */
    async function sumOf(path, body, tell) {
        const mine = turn += 1;
        const again = frame.dialog.open();
        const wanted = frame.dialog.asking();
        const answer = await ask.send("POST", path, body);
        if (!wanted() || mine !== turn) return null;
        if (answer.kind === "ok") return answer.data;
        const text = answer.kind === "lost" ? `${answer.message} Nothing was moved.` : answer.message;
        if (again || !tell) frame.dialog.show({ about: null, title: "That did not work", body: h("p", { text }), others: [{ text: "Close" }] });
        else {
            frame.dialog.close();
            tell(text);
        }
        if (answer.kind === "no") frame.refresh();
        return null;
    }

    /* ---------- buying from an offer, or selling into a bid ---------- */
    async function take(offer, qty = 1) {
        if (waits()) return;
        const first = await sumOf(`/offers/${offer}/quote`, { qty });
        if (!first) return;
        const about = {};
        const inside = h("div", { class: "os-tr-ask-body" });
        const wrong = h("p", { class: "os-tr-reason", role: "alert", hidden: true });
        const verb = first.side === "buy" ? "Buy" : "Sell";
        let q = first;

        function send(confirmed) {
            const text = `${verb} ${things(q.qty, q.item)} for ${number(q.total)}`;
            frame.flow.send(makeAction("take", `/offers/${offer}/take`,
                { qty: q.qty, version: q.version, level: q.check.level, total: q.total, after: q.after, confirmed }, { text, offer, qty: q.qty, side: q.side }));
        }
        function areYouSure() {
            frame.dialog.show({
                about: {}, title: "Are you sure?", sub: `${first.side === "buy" ? "Offer" : "Bid"} M${offer}`,
                body: [h("p",
                    { text: q.side === "buy" ? `You pay ${number(q.total)} shards for ${things(q.qty, q.item)}.` : `You give ${things(q.qty, q.item)} for ${number(q.total)} shards.` }),
                    warning(q.second_question)],
                main: { text: verb === "Buy" ? "I understand, buy" : "I understand, sell", look: "is-stop", act: () => send(true) }
            });
        }
        const main = () => (q.second_question ? { text: `Review and ${verb.toLowerCase()}`, look: "is-stop",
            act: areYouSure } : { text: `${verb} ${number(q.qty)} for ${number(q.total)}`, look: verb === "Buy" ? "is-go" : "is-stop", act: () => send(false) });
        function draw() {
            inside.replaceChildren(sum(tradeLines(q, q.tax_percent)), checkLines(q.check),
                h("p", { class: "os-stiltekst", text: `${shardsLine(q)} You own ${number(q.owned)} now, ${number(q.owned_after)} after this.` }),
                h("p", { class: "os-stiltekst", text: `The poster made ${plural(q.poster_trades, "market trade")} in the last 30 days.` }));
        }
        /** Another amount is another sum. Until it is there the button does nothing. */
        function typed(n) {
            clearTimeout(timer);
            const mine = turn += 1;
            wrong.hidden = true;
            frame.dialog.main({ text: n === null ? verb : "Working it out\u2026", off: true });
            if (n === null) return;
            timer = setTimeout(async () => {
                const answer = await ask.send("POST", `/offers/${offer}/quote`, { qty: n });
                if (mine !== turn || !frame.dialog.is(about)) return;
                if (answer.kind === "ok") {
                    q = answer.data;
                    draw();
                    frame.dialog.main(main());
                } else {
                    wrong.textContent = answer.message;
                    wrong.hidden = false;
                    frame.dialog.main({ text: verb, off: true });
                }
            }, AFTER_TYPING_MS);
        }
        /** An offer that only goes as a whole has no amount to choose: the sum is for all of it. */
        const whole = first.partial === false && first.left > 1;
        const field = whole ? null : numberField({ label: "How many", key: "take", start: q.qty, most: q.left,
            wrong: (most) => `Type a whole number. There ${most === 1 ? "is" : "are"} ${number(most)} left.`,
            quick: q.most > 1 ? [[1, "1"], [q.most, `${q.most === q.left ? "All" : "Max"} ${number(q.most)}`]] : [], on: typed });
        draw();
        frame.dialog.show({ about, title: first.side === "buy" ? `Buy from offer M${offer}` : `Sell into bid M${offer}`, sub: first.item.name,
            body: [whole && h("p", { text: `This one only goes as a whole: all ${number(first.left)} at once.` }), field && first.left > 1 && field.el, wrong, inside],
            main: main() });
    }

    /* ---------- a new offer ---------- */
    /** `draft` is { kind, item, qty, each, hours }. `tell(text)` says in the form why it cannot be posted. */
    async function post(draft, tell) {
        if (waits()) return;
        const q = await sumOf("/quote", draft, tell);
        if (!q) return;
        const selling = q.kind === "sell";
        const send = () => {
            const text = `Post ${selling ? "" : "a bid for "}${things(q.qty, q.item)}, ${number(q.gross)} in all`;
            frame.flow.send(makeAction("post", "/offers",
                { kind: q.kind, item: q.item.no, qty: q.qty, each: q.each, hours: q.hours, total: q.gross, after: q.after, confirmed: q.warning !== null },
                { text, draft, side: selling ? "sell" : "buy" }));
        };
        frame.dialog.show({
            about: {}, title: selling ? "Post a sell offer" : "Post a bid", sub: q.item.name,
            body: [sum([[`${number(q.qty)} \u00d7 ${number(q.each)}`, number(q.gross), !selling], selling && [`Tax ${q.tax_percent}%`, signed(-q.tax)],
                selling && ["You receive if all of it sells", number(q.total), true]].filter(Boolean)),
                h("p",
                    { text: selling ? `${things(q.qty, q.item)} moves into escrow now. Cancelling returns it in full.` : `${number(q.gross)} shards move into escrow now. Cancelling returns them in full.` }),
                h("p",
                    { class: "os-stiltekst",
                        text: `It ends after ${lasts(q.hours)}. ${selling ? `You own ${number(q.owned)} now, ${number(q.owned_after)} after this.` : shardsLine(q)}` }),
                checkLines(q.check), warning(q.warning)],
            main: { text: `${q.warning ? "Post anyway" : selling ? "Post offer" : "Post bid"}, ${number(q.gross)}`, look: q.warning ? "is-stop" : "is-go", act: send }
        });
    }

    /* ---------- another price, cancelling, messages ---------- */
    /**
     * Something that sets a value. No answer is not a problem here: trying again cannot count twice. `what` says what it is in a few
     * words, and `done(data)` what happened. `unsure` is true when an earlier try got no answer: then a refusal says nothing about that one.
     */
    async function set(method, path, body, what, done, unsure = false) {
        const about = {};
        frame.dialog.becomes(about);
        frame.dialog.busy("Sending\u2026");
        const answer = await ask.send(method, path, body);
        if (!frame.dialog.is(about)) return;
        if (answer.kind === "ok") {
            frame.dialog.close();
            frame.meld(done(answer.data));
        } else {
            const lost = answer.kind === "lost";
            const title = lost ? "No answer yet" : unsure ? "That did not work" : "Nothing was changed";
            const earlier = !lost && unsure && "An earlier try may have gone through.";
            frame.dialog.show({ about, title,
                body: [h("p", { text: lost ? `${answer.message} It may have gone through. Trying again cannot count twice.` : answer.message }),
                    earlier && h("p", { text: `${earlier} Look at Your offers to see how it is now.` })],
                main: lost ? { text: "Try again", act: () => set(method, path, body, what, done, true) } : null, others: [{ text: "Close" }] });
            // The window is closed, or something else is in front of it: then nobody sees that question.
            if (!frame.ctx.voor()) frame.meld([`${title}: ${what}.`, lost ? "It may have gone through." : answer.message, earlier].filter(Boolean).join(" "),
                { naam: "Your offers", doe: () => frame.ctx.open("market", { page: "mine" }) });
        }
        frame.refresh();
    }

    function cancel(o) {
        if (waits()) return;
        const what = `${o.kind === "sell" ? "offer" : "bid"} M${o.id}`;
        frame.dialog.show({
            about: {}, title: `Cancel ${what}?`, sub: things(o.qty, o.item),
            body: h("p", { text: `Cancelling is free. ${o.kind === "sell" ? "The items come back to your inventory." : "The shards come back to you."}` }),
            others: [{ text: "Keep it" }],
            main: { text: `Cancel ${what}`, look: "is-stop",
                act: () => set("DELETE", `/offers/${o.id}`, undefined, `Cancel ${what}`,
                    (d) => `${o.kind === "sell" ? "Offer" : "Bid"} M${o.id} is cancelled. ${d.back.items ? things(d.back.items, d.item) : `${number(d.back.shards)} shards`} came back to you.`) }
        });
    }

    /** First the new price, then what it does, then it changes. */
    function newPrice(o) {
        if (waits()) return;
        const wrong = h("p", { class: "os-tr-reason", role: "alert", hidden: true });
        const field = numberField({ label: "New price each", key: "price", start: o.each, most: MOST, step: false, wrong: () => "Type a whole number, like 1,500." });
        const title = `Change the price of M${o.id}`;
        async function check() {
            const each = field.value();
            if (each === null || each === o.each) {
                wrong.textContent = each === null ? "Type a whole number, like 1,500." : "That is the price it has now.";
                wrong.hidden = false;
                field.input.focus();
                return;
            }
            const q = await sumOf(`/offers/${o.id}/price/quote`, { each });
            if (!q) return;
            frame.dialog.show({
                about: {}, title, sub: things(q.qty, q.item),
                body: [sum([["Now", `${number(q.each_now)} each`], ["New", `${number(q.each)} each`, true],
                    [`${number(q.qty)} \u00d7 ${number(q.each)}`, number(q.gross)]]),
                    q.kind === "bid" && h("p", { text: shardsLine(q) }), checkLines(q.check), warning(q.warning)],
                main: { text: `${q.warning ? "Change anyway" : "Change"} to ${number(q.each)}`, look: q.warning ? "is-stop" : "is-go",
                    act: () => set("PUT", `/offers/${o.id}/price`, { each: q.each, version: q.version, confirmed: q.warning !== null }, title,
                        (d) => `M${o.id} now asks ${number(d.offer.each)} each.`) },
                others: [{ text: "Keep current" }]
            });
        }
        frame.dialog.show({ about: {}, title, sub: things(o.qty, o.item), body: [field.el, wrong], main: { text: "Check this price", act: check } });
        field.input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) check(); });
        if (frame.ctx.schil() !== "pocket") field.input.select();
    }

    return { take, post, cancel, newPrice };
}
