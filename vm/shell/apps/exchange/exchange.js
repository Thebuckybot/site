/**
 * Exchange: shares in invented companies, with the shards of the game. The same prices as the Discord bot, at the same moment.
 *
 * This window asks and shows. The bot has the prices, works out every sum and carries out every order (ADR 0020).
 */
import { gatewayClient } from "../../../core/gatewayClient.js";
import { h } from "../../dom.js";
import { makeAsk, together } from "../trade/ask.js";
import { makeFrame, menu } from "../trade/frame.js";
import { keptFor, makeOnce } from "../trade/once.js";
import { keep, link, loading, quiet, segment, trouble } from "../trade/parts.js";
import { companyPage, companyRow } from "./company.js";
import { makeQuote, orderWords } from "./order.js";
import { allPage, guidePage, newsPage, ordersPage, sharesPage } from "./pages.js";

const MENU = [["all", "All companies", "exchange"], ["shares", "Your shares", "wallet"], ["orders", "Your orders", "receipt"], ["news", "News", "news"],
    ["guide", "How it works", "info"]];
/** The prices of a quarter of an hour are there within a few seconds. The spread keeps everybody from asking in the same one. */
const AFTER_MS = 5000 + Math.random() * 10000;
/** Not there yet, or no answer: once more after this. */
const AGAIN_MS = 60000;

export function maak(ctx) {
    const ask = makeAsk(gatewayClient, "/api/v1/me/exchange", ctx.user.id);
    const once = keptFor(`exchange ${ctx.user.id}`, () => makeOnce({ send: (action) => ask.send("POST", action.path, action.body) }));
    const ui = { period: "today", look: "line", sort: ["traded", -1], which: "all" };
    let last = null;
    let side = null;
    let own = [];

    const board = together(async () => {
        const answer = await ask.get("");
        if (answer.kind === "ok") last = answer.data;
        return answer;
    });
    /** Your own orders, for the B and the S in a chart. Without an answer the chart is still right, so nobody is bothered with it. */
    const orders = together(async () => {
        const answer = await ask.get("/orders");
        if (answer.kind === "ok") own = answer.data.orders;
        return own;
    });

    /** The companies on the left, and what you chose to see of them. */
    function left(frame) {
        const picks = h("div");
        const list = h("div", { class: "os-tr-list" }, loading("Looking up the prices\u2026"));
        /** The fund has a place of its own above the companies, and is there only when the exchange has one. */
        const fund = h("div", { hidden: true });
        let owned = [];
        async function load() {
            const [answer, shares] = await Promise.all([board(), ui.which === "owned" ? ask.get("/shares") : null]);
            if (shares && shares.kind === "ok") owned = shares.data.shares.map((s) => s.ticker);
            if (answer.kind === "ok") draw();
            else if (!last) list.replaceChildren(trouble(answer, load));
        }
        function draw() {
            keep(picks, () => picks.replaceChildren(segment("Which companies", [["all", "All"], ["watching", "Watching"], ["owned", "Owned"]], ui.which, (id) => {
                ui.which = id;
                if (id === "owned") load();
                draw();
            }, "which")));
            if (!last) return;
            fund.hidden = !last.fund;
            keep(fund, () => fund.replaceChildren(...(last.fund
                ? [h("h3", { text: "Fund" }), h("div", { class: "os-tr-list" }, h("ul", {}, h("li", {}, companyRow(last.fund, frame.go))))] : [])));
            const chosen = ui.which === "all" ? null : ui.which === "watching" ? last.watching : owned;
            const rows = last.companies.filter((c) => !chosen || chosen.includes(c.ticker));
            const none = {
                watching: "You are not watching anything yet. Open a company and press Watch.",
                owned: "You have no shares yet. Pick a company to see its price."
            }[ui.which] || "The first prices are on their way. Look again in a minute.";
            const onlyFund = last.fund && chosen && chosen.includes(last.fund.ticker) ? "No company here. The fund is above." : "";
            keep(list,
                () => list.replaceChildren(rows.length ? h("ul", {}, rows.map((c) => h("li", {}, companyRow(c, frame.go)))) : h("div", { class: "os-tr-none" },
                    quiet(onlyFund || none), ui.which !== "all" && link("Show all companies", () => { ui.which = "all"; draw(); }, { key: "which:all" }))));
            frame.mark();
        }
        side = { el: h("div", {}, menu(MENU, frame.go), fund, h("h3", { text: "Companies" }), picks, list), load };
        draw();
        return side;
    }

    const shared = { ask, ui, orders };
    const pages = {};
    const app = makeFrame({
        ctx, once, label: "Exchange", home: "Companies", start: "all", pages,
        words: (frame) => {
            Object.assign(shared, { frame });
            const quote = makeQuote(shared);
            Object.assign(pages, {
                all: allPage({ ...shared, board, left: () => side }), company: companyPage({ ...shared, quote, board: () => last }), shares: sharesPage(shared),
                orders: ordersPage(shared), news: newsPage(shared), guide: guidePage(shared)
            });
            return orderWords(frame, quote);
        },
        left,
        due() {
            if (!last || !last.as_of) return Date.now() + AGAIN_MS;
            return Math.max(Date.now() + AGAIN_MS, Date.parse(last.as_of.next) + AFTER_MS);
        }
    });
    ctx.titel("Exchange", "Play money");
    return app;
}
