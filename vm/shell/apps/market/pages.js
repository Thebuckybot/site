/**
 * The pages of the market: the most offered items, one item, all sell offers or bids, your own offers, your history, and posting.
 * The figures are those of the server, the same ones the cards in Discord show.
 */
import { h } from "../../dom.js";
import { icoon } from "../../icons.js";
import { daysChart } from "../trade/chart.js";
import { MINUS, day, moment, number, plural, signed } from "../trade/format.js";
import { makePane } from "../trade/frame.js";
import { button, card, change, empty, facts, link, numberField, picture, quiet, segment, table } from "../trade/parts.js";
import { lasts } from "./deal.js";

const NONE = "none yet";
const KINDS = [["sell", "Sell offer"], ["bid", "Bid"]];

/** `#116, rare`, or without the number as long as numbers are not shown. */
export const about = (item, ui) => [ui.numbers && `#${item.no}`, item.rarity].filter(Boolean).join(", ");
/** What the price check says about a price. The word says it, the colour repeats it. */
const level = (l) => l && h("span", { class: `os-tr-level is-${l.code}`, text: l.text });
const says = (text, icon = "info") => text && h("p", { class: "os-tr-says" }, icoon(icon), h("span", { text }));
const closed = (state) => says(!state.can_buy && "Buying is not open yet. You can look around, post offers and cancel them.");
const itemCell = (item, ui, open, key) => [picture(item),
    h("span", { class: "os-tr-who" }, link(item.name, () => open(item.no), { key }), h("span", { text: about(item, ui) }))];

/* ---------- most offered ---------- */
export function startPage({ frame, start, ui }) {
    return () => {
        const open = (no) => frame.go("item", no);
        const pane = makePane({
            waiting: "Looking at the market\u2026",
            get: start,
            draw(d) {
                frame.moment(d.as_of.text);
                return [closed(d.state),
                    h("p", { class: "os-stiltekst" }, `${plural(d.items_with_offers, "item")} with offers, ${plural(d.sell_offers, "sell offer")} in all. `,
                        link(`You have ${d.mine.open} of ${d.mine.most} open offers`, () => frame.go("mine"), { key: "start:mine" })),
                    d.popular.length ? h("div", { class: "os-tr-card" },
                        table([["Item"], ["Offers"], ["Lowest price"], ["Highest bid"], ["Price check", "is-left"]],
                            d.popular.map((p) => [itemCell(p.item, ui, open, `popular:${p.item.no}`), number(p.offers),
                        p.lowest_sell === null ? NONE : number(p.lowest_sell), p.highest_bid === null ? NONE : number(p.highest_bid), level(p.level) || ""]),
                        { label: "Most offered", narrow: "list" }),
                        quiet("Offers counts sell offers and bids together."),
                        d.state.can_buy && quiet("The price check compares the lowest price with what the item usually costs. A guide, not a guarantee."))
                        : empty("No offers yet", "Be the first.", button("Post an offer", () => frame.go("post"), { key: "start:post" }))];
            }
        });
        return { title: "Most offered", el: pane.el, load: pane.load, stop: pane.stop };
    };
}

/* ---------- rows of offers ---------- */
/** The offers of one kind. `item` false leaves the item out, because the page is about it already. */
function offerTable(offers, { kind, can, ui, deals, frame, item = true }) {
    const act = (o) => (o.mine ? link("Yours", () => frame.go("mine"), { key: `offer:${o.id}`, "aria-label": `Yours, M${o.id}` })
        // An offer that only goes as a whole (B8) is asked for all of it at once: the bot refuses a part of it.
        : can && button(kind === "sell" ? "Buy" : "Sell", () => deals.take(o.id, o.partial === false ? o.qty : 1),
            { key: `offer:${o.id}`, "aria-label": `${kind === "sell" ? "Buy" : "Sell"}, ${kind === "sell" ? "offer" : "bid"} M${o.id}` }));
    return table([[item ? "Item" : kind === "sell" ? "Offer" : "Bid"], ["Price each"], ["Left"], ["Ends in"], ["Price check", "is-left"],
        [h("span", { class: "os-lezer", text: "Action" }), "is-act"]],
        offers.map((o) => [
        item ? [picture(o.item),
            h("span", { class: "os-tr-who" }, link(o.item.name, () => frame.go("item", o.item.no), { key: `item:${o.id}` }),
                h("span", { text: `M${o.id}` }))] : `M${o.id}`,
        number(o.each), o.qty === o.qty_total ? number(o.qty) : `${number(o.qty)} of ${number(o.qty_total)}`, o.ends_in, level(o.level) || "", act(o)]),
        { label: kind === "sell" ? "Sell offers" : "Bids", narrow: "list" });
}

export function offersPage(kind, { ask, frame, deals, ui, start }) {
    return () => {
        const name = kind === "sell" ? "Sell offers" : "Bids";
        const pane = makePane({
            waiting: "Looking up the offers\u2026",
            async get() {
                const sort = ui.sort[kind];
                const [answer, first] = await Promise.all([ask.get(`/offers?kind=${kind}${sort ? `&sort=${sort}` : ""}`), start()]);
                return answer.kind !== "ok" ? answer : first.kind !== "ok" ? first : { kind: "ok", data: { ...answer.data, state: first.data.state } };
            },
            draw(d) {
                frame.moment(d.as_of.text);
                const sorts = [d.state.can_buy && ["fairest", "Fairest"], ["newest", "Newest"], ["ending", "Ending soon"]].filter(Boolean);
                return [closed(d.state),
                    h("div", { class: "os-tr-tools" }, segment("Sort", sorts, d.sort, (id) => { ui.sort[kind] = id; pane.load(); }, "sort"),
                        button(kind === "sell" ? "Post a sell offer" : "Post a bid", () => { ui.draft.kind = kind; frame.go("post"); },
                            { icon: "plus", key: "offers:post" })),
                    d.offers.length ? h("div", { class: "os-tr-card" }, offerTable(d.offers, { kind, can: d.state.can_buy, ui, deals, frame }),
                        quiet(d.total > d.offers.length ? `Showing the first ${number(d.offers.length)} of ${number(d.total)}. Narrow it down with an item.`
                            : `${plural(d.total, kind === "sell" ? "offer" : "bid")}. To compare prices of one item, open the item.`))
                        : empty(`No ${name.toLowerCase()} here yet`, "Be the first.")];
            }
        });
        return { title: name,
            sub: kind === "sell" ? "What players sell. You pay the price, without tax." : "What players ask for. You sell into a bid from your inventory.", el: pane.el,
            load: pane.load, stop: pane.stop };
    };
}

/* ---------- one item ---------- */
export function itemPage({ ask, frame, deals, ui, nameOf }) {
    return (no, title) => {
        const pic = h("span", { class: "os-tr-slot" });
        const sub = h("p", { class: "os-stiltekst" });
        const posts = h("div", { class: "os-acties" });
        let chart = null;
        const pane = makePane({ waiting: "Looking up this item\u2026", get: () => ask.get(`/items/${no}`), draw });
        const post = (kind, item) => { Object.assign(ui.draft, { kind, item }); frame.go("post"); };

        function draw(d) {
            const { item, mine, reference: ref } = d;
            if (chart) chart.stop();
            chart = null;
            frame.moment(d.as_of.text);
            title.textContent = item.name;
            pic.replaceChildren(picture(item));
            sub.textContent = about(item, ui);
            posts.replaceChildren(...[mine.can_sell && button("Post a sell offer", () => post("sell", item), { icon: "plus", key: "item:sell" }),
                button("Post a bid", () => post("bid", item), { icon: "plus", key: "item:bid" })].filter(Boolean));
            const known = d.sales !== null;
            const trend = !known ? null : d.trend === null ? quiet("Not enough sales for a trend.")
                : h("p", { class: "os-tr-trend" },
                    change({ bp: d.trend.percent, text: `${d.trend.percent > 0 ? "+" : d.trend.percent < 0 ? MINUS : ""}${number(Math.abs(d.trend.percent))}%` }),
                    h("span", { class: "os-stiltekst", text: "on the week before" }));
            if (known && d.days.length) {
                chart = daysChart({ label: `${item.name}, the last 14 days. Use the arrow keys to read it.`, tall: () => 280, days: d.days,
                    reference: ref && ref.basis === "sales" ? ref.price : null, base: item.base, when: (p) => day(`${p.date}T00:00:00Z`) });
            }
            const side = (kind, name, part, none) => card(name,
                part.offers.length ? [offerTable(part.offers, { kind, can: d.state.can_buy, ui, deals, frame, item: false }),
                    part.total > part.offers.length && quiet(`The best ${number(part.offers.length)} of ${number(part.total)}.`)] : quiet(none));
            return [closed(d.state), says(d.warning, "warn"),
                h("p", { class: "os-tr-price" }, h("strong", { text: ref ? number(ref.price) : "No price yet" }),
                    ref && h("span", { class: "os-stiltekst", text: ref.basis === "sales" ? "Recent median, shards each" : "Base value, shards each" })),
                trend,
                chart && h("section", { class: "os-tr-card", "aria-label": "The last 14 days" }, h("h4", { text: "Last 14 days" }),
                    h("ul", { class: "os-tr-legend" }, h("li", { class: "is-median", text: "Median of the day" }),
                        h("li", { class: "is-range", text: "Lowest to highest" }), h("li", { text: `${plural(d.sales, "sale")}, ${number(d.items_sold)} sold` })),
                    chart.el, dayTable(d.days)),
                facts([["Lowest price", d.lowest_sell === null ? NONE : number(d.lowest_sell)], ["Highest bid", d.highest_bid === null ? NONE : number(d.highest_bid)],
                    ["Base value", item.base === null ? "none" : number(item.base)], known && ["Average sale", d.average === null ? NONE : number(d.average)],
                    ["You own", `${number(mine.owned)}${mine.most_owned === null ? "" : ` of at most ${number(mine.most_owned)}`}`],
                    ["You have", `${number(mine.coins)} shards`]],
                    "is-row is-boxed"),
                h("div", { class: "os-tr-both" }, side("sell", "Sell offers", d.selling, "No sell offers here yet."),
                    side("bid", "Bids", d.bidding, "No bids here yet.")),
                quiet(d.guide)];
        }
        /** The same days as the chart, for who would rather read them. */
        const dayTable = (days) => {
            const all = h("div",
                { class: "os-tr-roll is-short", tabindex: "0", role: "region", "aria-label": "The last 14 days, as a table", "data-scroll": "days", "data-k": "days" },
                table([["Day"], ["Median"], ["Lowest"], ["Highest"], ["Sales"], ["Sold"]],
                    [...days].reverse().map((p) => [day(`${p.date}T00:00:00Z`), ...[p.median, p.low, p.high].map((v) => (v === null ? "no sales" : number(v))),
                        number(p.sales), number(p.items_sold)]),
                    { label: "The last 14 days", narrow: "table" }));
            all.hidden = !ui.days;
            const b = button(ui.days ? "Hide the table" : "Show as a table", () => { ui.days = !ui.days; pane.redraw(); },
                { key: "days:show", look: "os-stil", "aria-expanded": String(ui.days) });
            return h("div", { class: "os-tr-days" }, b, all);
        };
        return { title: nameOf(no), head: h("header", { class: "os-tr-head is-company" }, pic, h("div", { class: "os-tr-name" }, title, sub), posts), el: pane.el,
            load: pane.load, stop() { pane.stop(); if (chart) chart.stop(); } };
    };
}

/* ---------- your offers ---------- */
/** `2d 4h left`, or the words for an offer that is ending right now; the card in Discord says it the same way. */
const ends = (o) => (/^\d/.test(o.ends_in) ? `${o.ends_in} left` : o.ends_in);

export function minePage({ ask, frame, deals, start }) {
    return () => {
        const pane = makePane({
            waiting: "Looking up your offers\u2026",
            async get() {
                const [answer, first] = await Promise.all([ask.get("/mine"), start()]);
                return answer.kind === "ok" ? { kind: "ok", data: { ...answer.data, first: first.kind === "ok" ? first.data : null } } : answer;
            },
            draw(d) {
                frame.moment(d.as_of.text);
                const w = d.waiting;
                const wait = [w.items && plural(w.items, "item"), w.shards && `${number(w.shards)} shards`].filter(Boolean).join(", ");
                return [h("p", { class: "os-tr-count" }, h("strong", { text: `${d.open} of ${d.most} open` }),
                    h("span", { class: "os-stiltekst", text: wait ? `Waiting: ${wait}` : "Nothing is waiting" })),
                    quiet("The value waits in escrow until it sells, expires or you cancel."),
                    d.offers.length ? h("div", { class: "os-tr-card" },
                        table([["Item"], ["Each"], ["Left"], ["Total"], ["Price check", "is-left"], [h("span", { class: "os-lezer", text: "Action" }), "is-act"]],
                            d.offers.map((o) => [
                        [picture(o.item),
                            h("span", { class: "os-tr-who" }, link(o.item.name, () => frame.go("item", o.item.no), { key: `mine:${o.id}` }),
                                h("span", { text: `M${o.id}, ${o.kind === "sell" ? "selling" : "bid"}, ${ends(o)}` }))],
                        number(o.each), o.qty === o.qty_total ? number(o.qty) : `${number(o.qty)} of ${number(o.qty_total)}`, number(o.total), level(o.level) || "",
                        h("div", { class: "os-acties" },
                            o.can_change_price && button("Edit price", () => deals.newPrice(o), { key: `price:${o.id}`, "aria-label": `Edit price of M${o.id}` }),
                            button("Cancel", () => deals.cancel(o), { key: `cancel:${o.id}`, "aria-label": `Cancel M${o.id}` }))]),
                        { label: "Your offers", narrow: "list" }))
                        : empty("You have no open offers", "Sell something you own, or ask for something you want.",
                            button("Post an offer", () => frame.go("post"), { key: "mine:post" })),
                    d.first && (d.first.state.can_message || d.first.messages) && messages(d.first)];
            }
        });
        function messages(first) {
            const b = h("button",
                { type: "button", role: "switch", class: "os-tr-switch", "aria-checked": String(first.messages), "data-k": "messages", onclick: async () => {
                b.setAttribute("aria-busy", "true");
                const answer = await ask.send(first.messages ? "DELETE" : "PUT", "/messages");
                b.removeAttribute("aria-busy");
                if (answer.kind !== "ok") frame.meld(answer.message);
                frame.refresh();
            } }, h("span", { text: "Send me a Discord message when somebody takes an offer" }), h("i", { "aria-hidden": "true" }));
            return b;
        }
        return { title: "Your offers", el: pane.el, load: pane.load, stop: pane.stop };
    };
}

/* ---------- your history ---------- */
export function historyPage({ ask, frame, ui }) {
    return () => {
        const pane = makePane({
            waiting: "Looking up your trades\u2026",
            get: () => ask.get("/history"),
            draw(d) {
                frame.moment(d.as_of.text);
                if (!d.trades.length) return empty("No trades yet", "Everything you buy or sell on the market is here for 30 days.",
                    button("Most offered", () => frame.go("start"), { key: "empty:start" }));
                return h("div", { class: "os-tr-card" },
                    table([["Trade"], ["When", "is-left"], ["Amount \u00d7 price"], ["Sum"], ["Tax"], ["You paid or got"]], d.trades.map((t) => [
                    [h("span", { class: `os-tr-letter is-${t.side}`, "aria-hidden": "true", text: t.side === "buy" ? "B" : "S" }),
                        h("span", { text: t.side === "buy" ? "Bought" : "Sold" }), link(t.item.name, () => frame.go("item", t.item.no), { key: `trade:${t.id}` })],
                    moment(t.time), `${number(t.qty)} \u00d7 ${number(t.each)}`, number(t.gross),
                    t.side === "buy" ? "no tax" : signed(-t.tax), h("strong", { text: number(t.total) })]), { label: "Your market history" }));
            }
        });
        return { title: "Your market history", sub: "Your completed trades of the last 30 days, at most 100 shown", el: pane.el, load: pane.load, stop: pane.stop };
    };
}

/* ---------- post an offer ---------- */
/** First what, then how many, for how much and how long. The bot looks at it before anything is posted. */
export function postPage({ frame, deals, items, start, ui }) {
    return () => {
        const { draft } = ui;
        const pane = makePane({
            async get() {
                const [all, first] = await Promise.all([items(), start()]);
                return all.kind !== "ok" ? all : first.kind !== "ok" ? first : { kind: "ok",
                    data: { items: all.data.items, coins: all.data.coins, hours: first.data.hours, tax: first.data.tax_percent } };
            },
            draw
        });
        let drawn = "";
        function draw(d) {
            const chosen = draft.item && d.items.find((i) => i.no === draft.item.no);
            // While somebody is typing, new figures do not touch the form.
            const view = `${draft.kind} ${chosen ? chosen.no : ""}`;
            if (chosen && drawn === view) return null;
            drawn = view;
            frame.moment("");
            const kinds = segment("What do you want to post", KINDS, draft.kind, (id) => { draft.kind = id; pane.redraw(); }, "kind");
            kinds.classList.add("os-tr-kinds");
            return chosen ? [kinds, form(d, chosen)] : [kinds, choose(d)];
        }
        function choose(d) {
            const selling = draft.kind === "sell";
            const list = h("ul", { class: "os-tr-pick" });
            const input = h("input",
                { type: "search", class: "os-tr-input", "aria-label": "Search items", placeholder: "Search items", autocomplete: "off", "data-k": "pick",
                    oninput: fill });
            function fill() {
                const word = input.value.trim().toLowerCase();
                const rows = d.items.filter((i) => (!selling || (i.owned && i.can_sell)) && (!word || i.name.toLowerCase().includes(word)));
                list.replaceChildren(...rows.slice(0,
                    60).map((i) => h("li", {},
                        h("button",
                            { type: "button", class: "os-tr-choice", "data-k": `pick:${i.no}`, onclick: () => { draft.item = i; pane.redraw(); frame.focusTitle(); } },
                            picture(i),
                            h("span", { class: "os-tr-who" }, h("b", { text: i.name }),
                                h("span", { text: [about(i, ui), `you own ${number(i.owned)}`].filter(Boolean).join(", ") }))))),
                    ...(rows.length ? rows.length > 60 ? [h("li", {}, quiet(`${number(rows.length - 60)} more. Type a name to find them.`))] : [] : [h("li", {},
                        quiet(word ? "No item has that name." : "You own nothing that can be sold here. You can post a bid instead."))]));
            }
            fill();
            return card(selling ? "Which item do you sell?" : "Which item do you want?", h("div", { class: "os-zoek" }, icoon("search"), input), list);
        }
        function form(d, item) {
            const selling = draft.kind === "sell";
            const reason = h("p", { class: "os-tr-reason", role: "alert", hidden: true });
            const whole = (example) => () => `Type a whole number, like ${example}.`;
            const qty = numberField({ label: selling ? "How many" : "How many do you want", key: "qty", start: draft.qty, most: 1e6, wrong: whole("5"),
                quick: selling && item.owned > 1 ? [[1, "1"], [item.owned, `All ${number(item.owned)}`]] : [], hint: selling ? `You own ${number(item.owned)}.` : "",
                on: (n) => { draft.qty = n || ""; } });
            const each = numberField({ label: "Price each, in shards", key: "each", start: draft.each, most: 1e15, step: false, wrong: whole("1,500"),
                hint: [item.base && `Base value ${number(item.base)}`, item.lowest_sell && `lowest price ${number(item.lowest_sell)}`,
                    item.highest_bid && `highest bid ${number(item.highest_bid)}`].filter(Boolean).join(", "),
                on: (n) => { draft.each = n || ""; } });
            const ends = h("div");
            const drawEnds = () => ends.replaceChildren(segment("Ends after", d.hours.map((n) => [n, lasts(n)]), draft.hours,
                (n) => { draft.hours = n; drawEnds(); ends.querySelector('[aria-pressed="true"]').focus(); }, "hours"));
            drawEnds();
            const go = button("Check and review", async () => {
                const missing = qty.value() === null ? qty : each.value() === null ? each : null;
                reason.hidden = !missing;
                if (missing) {
                    reason.textContent = missing === qty ? "How many? Type a whole number." : "What price? Type a whole number of shards.";
                    missing.input.focus();
                    return;
                }
                go.setAttribute("data-waits", "");
                await deals.post({ kind: draft.kind, item: item.no, qty: qty.value(), each: each.value(), hours: draft.hours },
                    (text) => { reason.textContent = text; reason.hidden = false; });
                go.removeAttribute("data-waits");
            }, { key: "review", look: "os-knop is-wide" });
            return h("div", { class: "os-tr-card os-tr-form" },
                h("div", { class: "os-tr-chosen" }, picture(item), h("span", { class: "os-tr-who" }, h("b", { text: item.name }), h("span", { text: about(item, ui) })),
                    button("Another item", () => { draft.item = null; drawn = ""; pane.redraw(); frame.focusTitle(); }, { key: "another", look: "os-stil" })),
                qty.el, each.el, h("div", { class: "os-tr-field" }, h("span", { class: "os-tr-label", "aria-hidden": "true", text: "Ends after" }), ends), reason, go,
                quiet(selling ? `The items wait in escrow. When they sell, a tax of ${d.tax}% comes off. Nothing is posted until you confirm.`
                    : `The shards wait in escrow. You have ${number(d.coins)}. Nothing is posted until you confirm.`));
        }
        return {
            title: "Post an offer", el: pane.el, load: pane.load, stop: pane.stop,
            /** Posted: the form starts empty, so the same offer is not posted again by accident. */
            changed(end) {
                if (!end || end.end !== "done" || end.action.kind !== "post") return;
                Object.assign(draft, { item: null, qty: 1, each: "" });
                drawn = "";
            }
        };
    };
}
