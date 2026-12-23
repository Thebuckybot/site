/**
 * Market: players sell and ask for items. The same offers as in Discord, and a trade from here is the same trade.
 *
 * This window asks and shows. The bot checks every request again and moves the items and the shards (ADR 0020).
 */
import { gatewayClient } from "../../../core/gatewayClient.js";
import { h } from "../../dom.js";
import { icoon } from "../../icons.js";
import { makeAsk, together } from "../trade/ask.js";
import { number, plural } from "../trade/format.js";
import { makeFrame, menu } from "../trade/frame.js";
import { keptFor, makeOnce } from "../trade/once.js";
import { keep, link, loading, picture, quiet, segment, trouble } from "../trade/parts.js";
import { makeDeals, marketWords } from "./deal.js";
import { about, historyPage, itemPage, minePage, offersPage, postPage, startPage } from "./pages.js";

const MENU = [["start", "Most offered", "market"], ["sell", "Sell offers", "tag"], ["bid", "Bids", "list"], ["mine", "Your offers", "wallet"],
    ["history", "History", "receipt"], ["post", "Post an offer", "plus"]];
/** Offers come and go. Every sum is asked for again before a trade, so a list may be a little old. */
const REFRESH_MS = 120000;

export function maak(ctx) {
    const ask = makeAsk(gatewayClient, "/api/v1/me/market", ctx.user.id);
    const once = keptFor(`market ${ctx.user.id}`, () => makeOnce({ send: (action) => ask.send("POST", action.path, action.body) }));
    const ui = { numbers: false, sort: { sell: null, bid: null }, days: false, which: "all", word: "", draft: { kind: "sell", item: null, qty: 1, each: "", hours: 72 } };
    let all = null;

    const start = together(async () => {
        const answer = await ask.get("");
        if (answer.kind === "ok") ui.numbers = answer.data.numbers === true;
        return answer;
    });
    const items = together(async () => {
        const answer = await ask.get("/items");
        if (answer.kind === "ok") all = answer.data.items;
        return answer;
    });

    /** Every item on the left: search it, or see only what is offered or what you own. */
    function left(frame) {
        const picks = h("div");
        const list = h("div", { class: "os-tr-list" }, loading("Looking up the items\u2026"));
        const input = h("input",
            { type: "search", "aria-label": "Search items", placeholder: "Search items", autocomplete: "off", "data-k": "search",
                oninput: () => { ui.word = input.value.trim().toLowerCase(); draw(); } });
        async function load() {
            const [answer] = await Promise.all([items(), start()]);
            if (answer.kind === "ok") draw();
            else if (!all) list.replaceChildren(trouble(answer, load));
        }
        const figure = (i) => (i.lowest_sell !== null ? [number(i.lowest_sell), plural(i.sell_offers, "offer")] : i.highest_bid !== null ? [number(i.highest_bid),
            "highest bid"] : null);
        function row(i) {
            const offered = figure(i);
            return h("button",
                { type: "button", class: "os-tr-choice is-item", "data-k": `item:${i.no}`, "data-page": "item", "data-arg": String(i.no),
                    onclick: () => frame.go("item", i.no) },
                picture(i),
                h("span", { class: "os-tr-who" }, h("b", { text: i.name }),
                    h("span", { text: i.owned > 0 ? [ui.numbers && `#${i.no}`, `you own ${number(i.owned)}`].filter(Boolean).join(", ") : about(i, ui) })),
                offered && h("span", { class: "os-tr-figure" }, h("b", { text: offered[0] }), h("span", { text: offered[1] })));
        }
        function draw() {
            keep(picks,
                () => picks.replaceChildren(segment("Which items", [["all", "All"], ["offered", "Offered"], ["owned", "Owned"]], ui.which,
                    (id) => { ui.which = id; draw(); }, "which")));
            if (!all) return;
            const wanted = { all: () => true, owned: (i) => i.owned > 0, offered: (i) => i.lowest_sell !== null || i.highest_bid !== null }[ui.which];
            const rows = all.filter((i) => wanted(i) && (!ui.word || i.name.toLowerCase().includes(ui.word)));
            const none = ui.word ? "No item here has that name." : ui.which === "owned" ? "You own nothing that can be traded yet." : "Nothing is offered right now.";
            keep(list,
                () => list.replaceChildren(rows.length ? h("ul", {}, rows.map((i) => h("li", {}, row(i)))) : h("div", { class: "os-tr-none" }, quiet(none),
                    (ui.which !== "all" || ui.word) && link("Show all items", () => { Object.assign(ui, { which: "all", word: "" }); input.value = ""; draw(); },
                        { key: "which:all" }))));
            frame.mark();
        }
        draw();
        return { el: h("div", {}, menu(MENU, frame.go), h("h3", { text: "Items" }), h("div", { class: "os-zoek" }, icoon("search"), input), picks, list), load };
    }

    const pages = {};
    const app = makeFrame({
        ctx, once, label: "Market", home: "Items", start: "start", pages, left,
        words: (frame) => {
            const deals = makeDeals({ ask, frame });
            const shared = { ask, frame, deals, ui, start, items, nameOf: (no) => ((all || []).find((i) => i.no === no) || { name: `Item ${no}` }).name };
            Object.assign(pages,
                { start: startPage(shared), item: itemPage(shared), sell: offersPage("sell", shared), bid: offersPage("bid", shared), mine: minePage(shared),
                    history: historyPage(shared), post: postPage(shared) });
            return marketWords(frame, () => deals);
        },
        due: () => Date.now() + REFRESH_MS
    });
    ctx.titel("Market", "Play money");
    return app;
}
