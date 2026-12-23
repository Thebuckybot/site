/**
 * Numbers and times of the exchange and the market, written the way the cards in Discord write them. No DOM here.
 *
 * Counterpart: `number`, `signed` and `day_and_clock` in bucky1.0/cogs/stock_texts.py. Every time is UTC, there as well as here:
 * a price belongs to one quarter of an hour for everybody.
 */
export const MINUS = "\u2212";

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** `1,314,123`, `−12`. */
export const number = (v) => `${v < 0 ? MINUS : ""}${whole.format(Math.abs(v))}`;
/** With a plus in front when there is more. */
export const signed = (v) => `${v > 0 ? "+" : ""}${number(v)}`;
/** For the side of a chart, where there is no room for a long number: `1.25M`. */
export function short(v) {
    const size = Math.abs(v);
    if (size < 1e6) return number(v);
    const [by, letter] = size >= 1e9 ? [1e9, "B"] : [1e6, "M"];
    const rounded = size / by;
    return `${v < 0 ? MINUS : ""}${rounded >= 100 ? Math.round(rounded) : Number(rounded.toFixed(rounded >= 10 ? 1 : 2))}${letter}`;
}
export const plural = (n, word) => `${number(n)} ${word}${n === 1 ? "" : "s"}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");

/** `18:00`. */
export function clock(iso) {
    const d = new Date(iso);
    return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}
/** `21 Dec`. */
export function day(iso) {
    const d = new Date(iso);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** `21 Dec, 18:00 UTC`. */
export const moment = (iso) => `${day(iso)}, ${clock(iso)} UTC`;
/** `18:00 UTC` when it is on the same day as `now`, otherwise with the day. */
export const near = (iso, now) => (day(iso) === day(now) ? `${clock(iso)} UTC` : moment(iso));

/**
 * A whole number somebody typed, or `null`. `1,000` and `1 000` are a thousand. `1.000` is refused: it is a thousand for one player
 * and one for another, and this is about shards.
 */
export function typed(text, most = Number.MAX_SAFE_INTEGER) {
    const t = String(text).trim();
    if (!/^(\d+|\d{1,3}([, \u00a0]\d{3})+)$/.test(t)) return null;
    const n = Number(t.replace(/[, \u00a0]/g, ""));
    return Number.isSafeInteger(n) && n >= 1 && n <= most ? n : null;
}
