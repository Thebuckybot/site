/**
 * The two apps for trading: Exchange (shares) and Market (items). Each has its own switch, and they are off until the owner turns them on.
 *
 * Off means that the app is nowhere: not under Start and not under Apps. The switch hides; it does not protect. The server refuses
 * every request as long as it is off, whatever this page thinks.
 */
import { deelAan } from "../../../../js/vm-vlag.js";
import { laadBlad } from "../../diensten.js";
import { haalModule } from "../../haal.js";
import { laat } from "../laat.js";

/** The app and the stylesheet the two share. */
const both = (path, module) => async () => (await Promise.all([haalModule(new URL(path, import.meta.url), module), laadBlad("os-trade")]))[0].maak;

export const tradeApps = [
    deelAan("stocks_vm") && laat({ id: "exchange", naam: "Exchange", icoon: "exchange", maat: [1200, 740], uitleg: "Shares in invented companies, with play money." },
        both("../exchange/exchange.js", () => import("../exchange/exchange.js"))),
    deelAan("market_vm") && laat({ id: "market", naam: "Market", icoon: "market", maat: [1200, 740], uitleg: "Buy and sell items with other players." },
        both("../market/market.js", () => import("../market/market.js")))
].filter(Boolean);
