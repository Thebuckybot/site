/**
 * The other pages of the exchange: all companies, your shares, your orders, the news and how it works.
 * Every figure is one of the server. Sorting is the only thing that happens here.
 */
import { h, zetMaten } from "../../dom.js";
import { icoon } from "../../icons.js";
import { letterSize, sharesChart, spark, tiles } from "../trade/chart.js";
import { day, moment, number, plural, signed } from "../trade/format.js";
import { makePane } from "../trade/frame.js";
import { button, card, change, chip, empty, facts, link, meter, quiet, table } from "../trade/parts.js";
import { companyRow, MAKER, newsList, newsNote, range, stateNote } from "./company.js";

/** From this change on a tile has its full colour. */
const FULL_BP = 500;
const WAY = (bp) => (bp > 0 ? "up" : bp < 0 ? "down" : "flat");

/* ---------- all companies ---------- */
/** Where the trading is: a tile per company, the most traded one first, and larger when there is room for that. */
function heatmap(companies, open) {
    const el = h("div", { class: "os-tr-map" });
    const says = quiet("");
    const list = [...companies].sort((a, b) => b.traded - a.traded || b.change.bp - a.change.bp);
    const nobody = list.every((c) => !c.traded);
    const made = list.map((c) => {
        const b = h("button", { type: "button", class: `os-tr-tile is-${WAY(c.change.bp)}`, "data-k": `tile:${c.ticker}`, onclick: () => open(c.ticker) },
            h("b", { text: c.ticker }), h("span", { class: "os-tr-tile-name" }, c.status === "paused" ? [icoon("pause"), "Paused"] : c.name),
            spark(c.line, 0, 120, 40), h("span", { class: "os-tr-tile-price", text: number(c.price) }), change(c.change));
        zetMaten(b, { "--strength": `${Math.round(12 + Math.min(1, Math.abs(c.change.bp) / FULL_BP) * 26)}%` });
        return b;
    });
    el.append(...made);

    /** On a phone, and on a day without a trade, every tile is as large as the others. The order still says who comes first. */
    function grid(wide, tall) {
        const across = wide < 440 * letterSize(el) ? 2 : 4;
        const [w, t] = [wide / across, tall / Math.ceil(list.length / across)];
        return list.map((_, i) => ({ x: (i % across) * w, y: Math.floor(i / across) * t, wide: w, tall: t }));
    }
    const tooWide = (e) => e.scrollWidth > e.clientWidth;
    /**
     * Every tile in its place. The price and the change stand next to each other when there is room between them, and otherwise under
     * each other. Tiles of one size all do the same.
     */
    function place(places, same) {
        const px = (n) => `${Math.max(0, n).toFixed(1)}px`;
        const big = letterSize(el);
        places.forEach((p, i) => {
            zetMaten(made[i], { "--x": px(p.x), "--y": px(p.y), "--w": px(p.wide - 4), "--h": px(p.tall - 4) });
            made[i].classList.remove("is-narrow", "is-small");
        });
        const tight = made.map((b) => tooWide(b.querySelector(".os-tr-tile-price")));
        places.forEach((p, i) => {
            const narrow = same ? tight.includes(true) : tight[i];
            const look = made[i].classList;
            look.toggle("is-narrow", narrow);
            look.toggle("is-small", p.wide < 130 * big || p.tall < (narrow ? 115 : 100) * big);
            look.toggle("is-low", p.tall < 88 * big);
            look.toggle("has-line", !narrow && p.wide > 150 * big && p.tall > 130 * big);
        });
    }
    let size = "";
    const watcher = new ResizeObserver(() => {
        const [wide, tall] = [el.clientWidth, el.clientHeight];
        if (!wide || size === `${wide} ${tall}`) return;
        size = `${wide} ${tall}`;
        // A company with few trades still gets a tile somebody can read and press. If that does not work out, they are all as large.
        const sized = nobody || wide < 440 * letterSize(el) ? [] : tiles(list.map((c) => ({ size: Math.max(c.traded, list[0].traded * 0.3) })), 0, 0, wide, tall);
        let same = !sized.length || sized.some((p) => p.wide < 90 || p.tall < 56);
        if (!same) {
            place(sized, false);
            same = made.some((b) => tooWide(b.querySelector(".os-tr-tile-price")) || tooWide(b.lastElementChild));
        }
        if (same) place(grid(wide, tall), true);
        says.textContent = nobody ? "Nobody has traded today yet." : same ? "Most shares traded today first." : "Larger: more shares traded today.";
    });
    watcher.observe(el);
    return { el, says, stop: () => watcher.disconnect() };
}

const SORTS = [["ticker", "Company"], ["price", "Price"], ["bp", "Today"], [null, "Lowest and highest today", "is-extra"], ["traded", "Shares traded"]];

export function allPage({ board, frame, ui, left }) {
    return () => {
        let map = null;
        const go = (ticker) => frame.go("company", ticker);
        const pane = makePane({ waiting: "Looking up the prices\u2026", get: board, draw });
        function draw(d) {
            if (map) map.stop();
            map = null;
            frame.moment(d.as_of ? d.as_of.text : "");
            if (!d.companies.length) return empty("No prices yet", "The first prices are on their way. Look again in a minute.");
            const [by, way] = ui.sort;
            const value = (c) => (by === "bp" ? c.change.bp : c[by]);
            const rows = [...d.companies].sort((a, b) => (value(a) < value(b) ? -way : value(a) > value(b) ? way : 0));
            const sorter = ([id, text]) => (id ? h("button", { type: "button", class: "os-tr-sort", "data-k": `sort:${id}`, onclick: () => {
                ui.sort = [id, by === id ? -way : id === "ticker" ? 1 : -1];
                pane.redraw();
            } }, h("span", { text }), by === id && icoon(way > 0 ? "up" : "down")) : text);
            const all = table(SORTS.map((s) => [sorter(s), s[2]]), rows.map((c) => [
                [link(c.ticker, () => go(c.ticker), { key: `row:${c.ticker}` }), h("span", { class: "os-stiltekst", text: c.name }),
                    c.status === "paused" && chip("Paused", { icon: "pause", look: "is-warn" })],
                number(c.price), change(c.change), range(c.low, c.high, c.change.from, c.price), number(c.traded)]), { label: "All companies", narrow: "list" });
            all.querySelectorAll("thead th").forEach((th,
                i) => { if (SORTS[i][0]) th.setAttribute("aria-sort", SORTS[i][0] === by ? (way > 0 ? "ascending" : "descending") : "none"); });
            map = heatmap(d.companies, go);
            return [stateNote(d.state, d.as_of.still),
                h("p", { class: "os-stiltekst", text: `${d.higher} of ${d.companies.length} are higher than at 00:00, ${d.lower} are lower.` }),
                d.fund && card("Fund", h("div", { class: "os-tr-list" }, companyRow(d.fund, frame.go)), quiet("All eight companies in one.")),
                h("div", { class: "os-tr-board" },
                    card("Where the trading is",
                        h("div", { class: "os-tr-scale" }, map.says,
                            h("span", { class: "os-tr-shades" }, [1, 2, 3, 4, 5].map(() => h("i")), h("span", { class: "os-stiltekst", text: "\u22125% to +5%" }))),
                        map.el),
                    card("Latest news", d.news.length ? newsList(d.news.slice(0, 4), d.as_of.time, go) : quiet("No news yet."),
                        h("div", {}, link("All news", () => frame.go("news"), { key: "all:news" })))),
                card("Prices", all)];
        }
        return { title: "All companies", el: pane.el, load: () => Promise.all([left().load(), pane.load()]), stop() { pane.stop(); if (map) map.stop(); } };
    };
}

/* ---------- your shares ---------- */
export function sharesPage({ ask, frame, orders }) {
    return () => {
        let chart = null;
        const go = (ticker) => frame.go("company", ticker);
        const pane = makePane({
            waiting: "Looking up your shares\u2026",
            async get() {
                const [answer, mine] = await Promise.all([ask.get("/shares"), orders()]);
                return answer.kind === "ok" ? { kind: "ok", data: { ...answer.data, orders: mine } } : answer;
            },
            draw
        });
        function draw(d) {
            if (chart) chart.stop();
            chart = null;
            frame.moment(d.as_of ? d.as_of.text : "");
            const room = card("Room left", facts([
                ["Shards to spend", number(d.coins)],
                ["You can still buy for", number(d.limits.room)],
                ["Buys in 24 hours",
                    [h("span", { text: `${number(d.limits.buys_24h)} of ${number(d.limits.max_buys_24h)}` }), meter(d.limits.buys_24h, d.limits.max_buys_24h)]],
                ["Bought in 24 hours",
                    [h("span", { text: `${number(d.limits.bought_24h)} of ${number(d.limits.max_bought_24h)}` }), meter(d.limits.bought_24h, d.limits.max_bought_24h)]],
                ["In shares", [h("span", { text: `${number(d.paid)} of ${number(d.limits.shares)}` }), meter(d.paid, d.limits.shares)]]
            ]), quiet("Selling has no limit."));
            if (!d.shares.length) return [stateNote(d.state, d.as_of && d.as_of.still),
                empty("You have no shares yet", "Pick a company to see its price.", button("All companies", () => frame.go("all"), { key: "empty:all" })), room];
            const c = d.change;
            // From just before the first share, like the card in Discord: before that there is nothing to see.
            const first = d.path.findIndex((p) => p.worth || p.paid);
            const points = d.path.slice(Math.max(0, first - 1));
            const marks = points.map((p, i) => [i, day(p.time)]).filter(([i, text]) => i > 0 && text !== day(points[i - 1].time)).filter((_, i) => i % 5 === 4);
            chart = sharesChart({ label: "What your shares were worth in the last 30 days, and what you paid. Use the arrow keys to read it.",
                tall: () => (chart && chart.el.clientWidth < 560 ? 280 : 340), line: points, now: { worth: d.worth, paid: d.paid, result: c.shards },
                when: (p) => moment(p.time), marks, trades: d.orders });
            const state = { paused: "Paused", leaving: "Leaving" };
            return [stateNote(d.state, d.as_of.still),
                h("dl", { class: "os-tr-equation" }, h("div", {}, h("dt", { text: "Worth now" }), h("dd", { text: number(d.worth) })),
                    h("span", { "aria-hidden": "true", text: "\u2212" }), h("div", {}, h("dt", { text: "You paid" }), h("dd", { text: number(d.paid) })),
                    h("span", { "aria-hidden": "true", text: "=" }),
                    h("div", { class: `is-${WAY(c.bp)}` }, h("dt", {}, "Result ", change(c)), h("dd", { text: signed(c.shards) }))),
                quiet(`Worth is what they sell for right now, before the ${d.fee_percent}% fee.`),
                h("section", { class: "os-tr-card", "aria-label": "Your shares over time" }, h("h4", { text: "The last 30 days" }),
                    h("ul", { class: "os-tr-legend" }, h("li", { class: "is-worth", text: "Worth" }), h("li", { class: "is-paid", text: "Paid" }),
                        h("li", { class: "is-result", text: "Worth minus paid" }),
                        h("li", {}, h("b", { text: "B" }), h("b", { text: "S" }), "You bought or sold")),
                    chart.el),
                h("div", { class: "os-tr-with-side" },
                    card("Your companies", table([["Company"], ["Shares \u00d7 sell price"], ["Worth"], ["You paid"], ["Result"]], d.shares.map((r) => [
                        [h("span", { class: "os-tr-who" }, link(r.ticker, () => go(r.ticker), { key: `share:${r.ticker}` }), h("span", { text: r.name })),
                            state[r.status] && chip(state[r.status], { icon: "pause", look: "is-warn" })],
                        `${number(r.qty)} \u00d7 ${number(r.each)}`, number(r.worth), number(r.paid),
                        h("span", { class: "os-tr-result" }, h("span", { text: signed(r.change.shards) }), change(r.change))]),
                { label: "Your shares",
                    foot: ["Together", "", number(d.worth), number(d.paid), h("span", { class: "os-tr-result" }, h("span", { text: signed(c.shards) }), change(c))] })),
                room)];
        }
        return { title: "Your shares", el: pane.el, load: pane.load, stop() { pane.stop(); if (chart) chart.stop(); } };
    };
}

/* ---------- your orders ---------- */
const DID = (o) => (o.side === "buy" ? "Bought" : o.origin === "order" ? "Sold" : "Paid out");

export function ordersPage({ ask, frame }) {
    return () => {
        const pane = makePane({
            waiting: "Looking up your orders\u2026",
            get: () => ask.get("/orders"),
            draw({ orders }) {
                frame.moment("");
                if (!orders.length) return empty("No orders yet", "Everything you buy or sell is here for 30 days.",
                    button("All companies", () => frame.go("all"), { key: "empty:all" }));
                return [quiet("Shares times price, then the fee. On top when you buy, off when you sell."),
                    h("div", { class: "os-tr-card" },
                        table([["Order"], ["When", "is-left"], ["Shares \u00d7 price"], ["Sum"], ["Fee"], ["You paid or got"], ["Result"]], orders.map((o) => [
                    [h("span", { class: `os-tr-letter is-${o.side}`, "aria-hidden": "true", text: o.side === "buy" ? "B" : "S" }), h("span", { text: DID(o) }),
                        link(o.ticker, () => frame.go("company", o.ticker), { key: `order:${o.id}` })],
                    moment(o.time), [`${number(o.qty)} \u00d7 ${number(o.each)}`, o.after_split && h("span", { class: "os-stiltekst", text: "after a split" })],
                    number(o.gross),
                    o.fee ? signed(o.side === "buy" ? o.fee : -o.fee) : "no fee", h("strong", { text: number(o.total) }),
                    o.profit === null ? "" : change({ bp: o.profit }, signed(o.profit))]),
                    { label: "Your orders of the last 30 days" }))];
            }
        });
        return { title: "Your orders", sub: "The last 30 days, at most 100 shown", el: pane.el, load: pane.load, stop: pane.stop };
    };
}

/* ---------- news and how it works ---------- */
export function newsPage({ ask, frame }) {
    return () => {
        const pane = makePane({
            waiting: "Looking up the news\u2026",
            get: () => ask.get("/news"),
            draw(d) {
                frame.moment(d.as_of ? d.as_of.text : "");
                return d.news.length ? h("div", { class: "os-tr-card is-wide" }, newsList(d.news, d.as_of.time, (ticker) => frame.go("company", ticker)),
                    quiet(newsNote(d.news))) : empty("No news yet", "News comes when something happens to a company.");
            }
        });
        return { title: "Exchange news", sub: "The last 30 days", el: pane.el, load: pane.load, stop: pane.stop };
    };
}

export function guidePage({ ask, frame }) {
    return () => {
        const pane = makePane({
            get: () => ask.get("/guide"),
            draw(d) {
                frame.moment("");
                return h("div", { class: "os-tr-card os-tr-guide" }, h("p", {}, h("strong", { text: d.advice })),
                    d.guide.map((g) => h("section", {}, h("h4", { text: g.title }), h("p", { text: g.text }))));
            }
        });
        return { title: "How the exchange works", el: pane.el, load: pane.load, stop: pane.stop };
    };
}
