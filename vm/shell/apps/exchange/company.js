/**
 * One company: its price, the chart with what was traded under it, the news, and next to it the block to buy and sell.
 * The page stays as it is when new figures come in; only what changed is drawn again, so nobody loses what they were typing.
 */
import { h, zetMaten } from "../../dom.js";
import { icoon } from "../../icons.js";
import { priceChart, spark } from "../trade/chart.js";
import { clock, day, moment, near, number, plural, signed } from "../trade/format.js";
import { makePane } from "../trade/frame.js";
import { button, card, change, chip, facts, link, quiet, segment, sum, table } from "../trade/parts.js";
import { makeOrder } from "./order.js";

/** A year only when the server offers it (`company.ranges`). */
const PERIODS = [["today", "Today"], ["week", "7 days"], ["month", "30 days"]];
const LOOKS = [["line", "Line"], ["candles", "Candles"], ["table", "Table"]];
/** Ticks (quarters of an hour) in one point of the chart. */
const SIZE = { today: 1, week: 4, month: 16, year: 96 };
const SINCE = { today: "at 00:00", week: "7 days ago", month: "30 days ago", year: "1 year ago" };
/** What the bot says when the chart of a year covers a whole year. */
const SINCE_YEAR = "in a year";
export const FUND_NOTE = "Equal parts, set again every quarter of an hour. When a company leaves the exchange, the next one takes its place.";
export const MAKER = "You trade with the Bucky Market Maker. It is a program, not a player: it buys and sells at the listed price, "
    + "never looks at pending orders, and your trades do not move the price.";

/** What is closed right now, in the words of Discord. */
export function stateNote({ can_buy, can_sell, closing }, still) {
    const text = [closing ? "The exchange is closing. Every share is paid out by itself, without a fee."
        : !can_buy && !can_sell ? "Buying and selling are closed right now. You can look around."
            : !can_buy ? "Buying is paused right now. Selling still works." : "", still ? "The prices stand still right now." : ""].filter(Boolean).join(" ");
    return text && h("p", { class: "os-tr-says" }, icoon("info"), h("span", { text }));
}

/** Where today's price is between the lowest and the highest of today. The numbers say the same. */
export function range(low, high, begin, price) {
    const at = (v) => (high > low ? ((v - low) / (high - low)) * 100 : 50).toFixed(1);
    const track = h("span", { class: `os-tr-track is-${price > begin ? "up" : price < begin ? "down" : "flat"}`, "aria-hidden": "true" }, h("i"), h("b"));
    zetMaten(track, { "--from": `${Math.min(at(begin), at(price))}%`, "--far": `${Math.abs(at(price) - at(begin)).toFixed(1)}%`, "--at": `${at(price)}%` });
    return h("span", { class: "os-tr-range-row" }, h("span", { text: number(low) }), h("span", { class: "os-lezer", text: "to" }), track,
        h("span", { text: number(high) }));
}

/** A line of news: when, what, and the step the price made in that quarter of an hour. `open` adds the company. */
export const newsList = (news, now, open) => h("ul", { class: "os-tr-news" }, news.map((n) => h("li", {},
    h("p", { class: "os-tr-headline", text: n.headline }),
    h("p", { class: "os-tr-news-line" }, open && n.ticker && link(n.ticker, () => open(n.ticker), { key: `news:${n.ticker}:${n.tick}` }), h("span", { text: moment(n.time) }),
        h("span", { class: "os-tr-kind", text: n.label })),
    n.change && change(n.change))));
/** Under a list of news. Without a single percentage in it there is nothing to explain about one (market news has none). */
export const newsNote = (news) => `${news.some((n) => n.change) ? "The percentage is the step the price made in that quarter of an hour. " : ""}`
    + "Every price moved at once, so reading it first does not help.";

/** Which points get a word along the bottom: every third hour, every day, every fifth day, or every second month. */
function marksOf(points, period) {
    if (period === "today") return points.map((p, i) => [i, clock(p.time)]).filter(([, text]) => text.endsWith(":00") && Number(text.slice(0, 2)) % 3 === 0);
    if (period === "year") {
        const month = (p) => day(p.time).split(" ")[1];
        return points.map((p, i) => [i, month(p)]).filter(([i, text]) => i > 0 && text !== month(points[i - 1])).filter((_, i) => i % 2 === 0);
    }
    const days = points.map((p, i) => [i, day(p.time)]).filter(([i, text]) => i > 0 && text !== day(points[i - 1].time));
    return period === "week" ? days : days.filter((_, i) => i % 5 === 4);
}

/** `ui` remembers the period and the look for the next company. `orders()` gives the own orders, for the B and the S in the chart. */
export function companyPage({ ask, frame, quote, orders, ui, board }) {
    return (ticker, title) => {
        const seen = (board() ? [board().fund, ...board().companies] : []).find((c) => c && c.ticker === ticker);
        const where = h("p", { class: "os-stiltekst" });
        const chips = h("div", { class: "os-tr-chips" });
        const watch = h("button", { type: "button", class: "os-knop", "data-k": "watch", onclick: toggle }, icoon("osint"), h("span"));
        const [note, price, plot, tail, news, own, inside] = Array.from({ length: 7 }, () => h("div", { class: "os-tr-slot" }));
        const order = makeOrder({ ask, frame, quote, ticker });
        let chart = null;

        const pane = makePane({
            waiting: `Looking up ${ticker}\u2026`,
            async get() {
                const [answer, mine] = await Promise.all([ask.get(`/companies/${encodeURIComponent(ticker)}?range=${ui.period}`), orders()]);
                return answer.kind === "ok" ? { kind: "ok", data: { ...answer.data, orders: mine.filter((o) => o.ticker === ticker) } } : answer;
            },
            draw
        });

        function draw(data) {
            const { company: c, mine, state } = data;
            const now = c.as_of.time;
            title.textContent = c.name;
            where.textContent = `${c.ticker}, ${c.sector}`;
            chips.replaceChildren(...[c.org && chip(`Linked to ${c.org_name}`, { look: `is-${c.org}` }),
                c.status === "paused" && chip(c.reopens ? `Paused until ${near(c.reopens, now)}` : "Paused", { icon: "pause", look: "is-warn" })].filter(Boolean));
            watch.setAttribute("aria-pressed", String(mine.watching));
            watch.lastElementChild.textContent = mine.watching ? "Watching" : "Watch";
            watch.hidden = false;
            note.replaceChildren(...[stateNote(state, c.as_of.still)].filter(Boolean));
            price.replaceChildren(h("p", { class: "os-tr-price" }, h("strong", { text: number(c.price) }), h("span", { class: "os-stiltekst", text: "shards" }),
                change(c.range_change), h("span", { class: "os-stiltekst", text: `${signed(c.range_change.shards)} ${c.range_since}` })));
            drawPlot(data);
            tail.replaceChildren(facts([["Lowest and highest today", range(c.low, c.high, c.change.from, c.price)], ["Traded today", plural(c.traded, "share")],
                c.status === "paused" ? ["Opens again", c.reopens ? near(c.reopens, now) : "Later today"] : c.as_of.still ? ["Next price", "Later"] : ["Next price",
                    near(c.as_of.next, now)]],
                "is-row"));
            news.replaceChildren(card(`News about ${c.name}`, c.news.length ? newsList(c.news, now) : quiet("No news yet."), c.news.length > 0 && quiet(newsNote(c.news))));
            own.replaceChildren(card("Your shares",
                mine.qty ? [sum([[`${number(mine.qty)} \u00d7 ${number(c.sell)}`, number(mine.worth), true], ["You paid, with fees", number(mine.paid)]]),
                    quiet("What they sell for right now, before the fee.")]
                : quiet(`You own no ${ticker} yet.`), h("div", {}, link("All your shares", () => frame.go("shares"), { key: "own:shares" }))));
            drawInside(c);
            order.set(data);
            frame.moment(`${c.as_of.text}`);
            // The grid of a wide page places these by their number, so only the fund has a block of its own for what is in it.
            const fund = c.kind === "fund";
            return pane.el.contains(plot) ? null : h("div", { class: fund ? "os-tr-company is-fund" : "os-tr-company" }, note,
                h("div", { class: "os-tr-main" }, price, h("section", { class: "os-tr-card", "aria-label": "Price and trades" }, plot, tail)), order.el, own,
                fund && inside, news, h("p", { class: "os-stiltekst os-tr-maker", text: MAKER }));
        }

        /** The fund only: the companies in it and what they did. */
        function drawInside(c) {
            if (c.kind !== "fund") return;
            inside.replaceChildren(card("What is in it", quiet(c.about),
                table([["Company", "is-left"], ["Part"], ["30 days"], ["1 year"]], c.inside.map((r) => [
                    [link(r.ticker, () => frame.go("company", r.ticker), { key: `inside:${r.ticker}` }), h("span", { class: "os-stiltekst", text: r.name })],
                    `1 of ${c.inside.length}`, change(r.month),
                    r.year_since ? [change(r.year), h("span", { class: "os-stiltekst", text: r.year_since })] : change(r.year)]),
                    { label: "What is in the fund", narrow: "list" }),
                quiet(FUND_NOTE)));
        }

        function drawPlot({ company: c, orders: mine }) {
            const { look } = ui;
            const narrow = () => plot.clientWidth < 560;
            // A year that is not a year old yet starts at the first price; the bot says since when in `range_since`.
            const since = c.range === "year" && c.range_since !== SINCE_YEAR ? "at the start" : SINCE[c.range];
            const hint = look === "candles" ? "Solid: closed higher. Hollow: closed lower."
                : look === "line" ? `Dotted line: the price ${since}, ${number(c.begin)}.` : "Times are in UTC. Each line is the time until that moment.";
            const what = `${c.name}, ${c.range_label}`;
            const tools = h("div", { class: "os-tr-tools" }, segment("Period", c.ranges || PERIODS, c.range, (id) => { ui.period = id; pane.load(); }, "period"),
                segment("Show as", LOOKS, look, (id) => { ui.look = id; pane.redraw(); }, "look"));
            if (chart) chart.stop();
            chart = null;
            const when = c.range === "today" ? (p) => `${clock(p.time)} UTC` : (p) => moment(p.time);
            const body = look === "table"
                ? h("div", { class: "os-tr-roll", tabindex: "0", role: "region", "aria-label": `${what}, as a table`, "data-scroll": "points", "data-k": "points" },
                    table([["Until", "is-left"], ["Open"], ["High", "is-extra"], ["Low", "is-extra"], ["Close"], ["Shares"]],
                    [...c.points].reverse().map((p) => [when(p), number(p.open), number(p.high), number(p.low), number(p.close), number(p.traded)]),
                    { label: what, narrow: "table" }))
                : (chart = priceChart({ label: `Chart of ${what}. Use the arrow keys to read it.`, tall: () => (narrow() ? 280 : 356), points: c.points,
                    size: SIZE[c.range], begin: c.begin, now: c.price, candles: look === "candles",
                    when, marks: marksOf(c.points, c.range), news: c.news, trades: mine })).el;
            plot.replaceChildren(tools, quiet(hint), body);
        }

        async function toggle() {
            const on = watch.getAttribute("aria-pressed") !== "true";
            watch.setAttribute("aria-busy", "true");
            const answer = await ask.send(on ? "PUT" : "DELETE", `/watchlist/${encodeURIComponent(ticker)}`);
            watch.removeAttribute("aria-busy");
            if (answer.kind !== "ok") return frame.meld(answer.message);
            return frame.refresh();
        }

        watch.hidden = true;
        return {
            title: seen ? seen.name : ticker,
            head: h("header", { class: "os-tr-head is-company" }, h("span", { class: "os-tr-pic", "aria-hidden": "true", text: ticker.slice(0, 2) }),
                h("div", { class: "os-tr-name" }, title, where), chips, watch),
            el: pane.el,
            load: pane.load,
            changed: order.redraw,
            stop() {
                pane.stop();
                order.stop();
                if (chart) chart.stop();
            }
        };
    };
}

/** A company as a line to choose: on the left, and nowhere else twice. */
export const companyRow = (c, go) => h("button",
    { type: "button", class: "os-tr-choice is-company", "data-k": `company:${c.ticker}`, "data-page": "company", "data-arg": c.ticker,
        onclick: () => go("company", c.ticker) },
    h("span", { class: "os-tr-who" }, h("b", { text: c.ticker }), h("span", { text: c.name })),
    c.status === "paused" ? chip("Paused", { look: "is-warn" }) : spark(c.line, c.change.bp),
    h("span", { class: "os-tr-figure" }, h("b", { text: number(c.price) }), change(c.change)));
