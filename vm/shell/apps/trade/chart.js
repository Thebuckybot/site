/**
 * The charts of the exchange and the market, as SVG made with DOM calls.
 *
 * What is drawn comes from the server as it is. Nothing here works out a difference or a percentage: where the screen says one, the
 * server wrote it. Letters are drawn at their real size (the grid of the drawing is the width in px), so they never shrink along. With
 * another text size in Settings they are larger or smaller, like everywhere else.
 *
 * Mouse, finger and arrow keys walk past the same points, and the page next to the chart has the same numbers as a table.
 */
import { h, klem, zetMaten } from "../../dom.js";
import { MINUS, number, short } from "./format.js";

const NS = "http://www.w3.org/2000/svg";
/** Room on the right for the prices, and below for the time. */
const SIDE = 64;
const FOOT = 24;
/** Two labels closer than this read as one. */
const APART = 22;
/** How large the letters are here: 1, or what the player chose as text size. */
export const letterSize = (el) => Number(getComputedStyle(el).getPropertyValue("--tx")) || 1;
/** That of the drawing that is being made right now. */
let big = 1;

function s(tag, props = {}, ...children) {
    const el = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(props)) if (value != null && value !== false) el.setAttribute(name, value);
    el.append(...children.flat(3).filter((c) => c != null && c !== false));
    return el;
}
const r = (v) => Math.round(v * 10) / 10;
const path = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${r(x)} ${r(y)}`).join("");
let clips = 0;

/** Round numbers along the side: 8,300 and 8,400, never 8,317. */
export function steps(low, high, about) {
    const raw = (high - low) / about;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = Math.max(1, [1, 2, 2.5, 5, 10].map((k) => k * power).find((k) => k >= raw && k % 1 === 0) || 10 * power);
    const out = [];
    for (let v = Math.ceil(low / step) * step; v <= high; v += step) out.push(v);
    return out;
}

/* ---------- the shared parts of a plot ---------- */
/** A number on the side in a box. `filled` for now, outlined for where it began. */
const tag = (y, text, width, filled) => s("g", { class: filled ? "os-tr-tag is-now" : "os-tr-tag", "data-y": r(y) },
    s("rect", { x: width - SIDE + 2, y: r(y - 10), width: SIDE - 3, height: 20, rx: 4 }), s("text", { x: width - SIDE + 8, y: r(y + 4) }, text));
/** The numbers of the grid, without the ones that would stand under a tag. */
const side = (values, y, width, tags, write = short) => values.filter((v) => tags.every((t) => Math.abs(y(v) - t) > 18) && y(v) > 8)
    .map((v) => s("text", { class: "os-tr-axis", x: width - SIDE + 8, y: r(y(v) + 4), "data-y": r(y(v)) }, write(v)));
const across = (values, y, width) => values.map((v) => s("line", { class: "os-tr-grid", x1: 0, x2: width - SIDE, y1: r(y(v)), y2: r(y(v)) }));
/** The words along the bottom. A word that would touch the one before it, or the edge, stays away. */
function under(marks, x, width, height) {
    let last = -1e9;
    return marks.filter(([i, text]) => {
        const half = text.length * 3.4 * big + 2;
        if (x(i) - half < last + 12 || x(i) - half < 0 || x(i) + half > width - SIDE + 8) return false;
        last = x(i) + half;
        return true;
    }).map(([i, text]) => s("text", { class: "os-tr-axis", "text-anchor": "middle", x: r(x(i)), y: height - 7, "data-x": r(x(i)), "data-half": text.length * 3.6 * big },
    text));
}
/** Two tags that would touch: the second one moves away from the first. */
const beside = (y, other) => (Math.abs(y - other) < APART ? other + (y >= other ? APART : -APART) : y);
/** Above and below a line in two colours, cut exactly on the line. */
function twoSides(line, area, y, width, height, strong) {
    const id = `os-tr-clip-${clips += 1}`;
    const half = (name, top, tall, way) => [s("clipPath", { id: `${id}${name}` }, s("rect", { x: -4, y: r(top), width: width + 8, height: r(Math.max(0, tall)) })),
        s("g", { "clip-path": `url(#${id}${name})` }, s("path", { class: `os-tr-area is-${way}${strong ? " is-strong" : ""}`, d: area }),
            s("path", { class: `os-tr-line is-${way}`, d: line }))];
    return [half("a", -4, y + 4, "up"), half("b", y, height - y + 4, "down")];
}
const letter = (x, y, side_) => s("g", { class: "os-tr-own", transform: `translate(${r(x)} ${r(y)})` }, s("circle", { r: 9 }),
    s("text", { "text-anchor": "middle", y: 4 }, side_ === "buy" ? "B" : "S"));

/**
 * A plot in a box. `paint(width, height)` gives
 *   { layers, n, x(i), y(i), time(i), value(i), say(i), tip(i), lit(i) }
 * or `{ layers, n: 0 }` when there is nothing to walk past. The box draws itself again when its width changes.
 */
export function makeChart({ label, tall, paint }) {
    const tip = h("div", { class: "os-tr-tip", hidden: true });
    /** As wide as the box, and as high as a letter. Drawing changes the height of the box, so the box itself cannot be what we listen to. */
    const ruler = h("i", { class: "os-tr-ruler", "aria-hidden": "true" });
    const el = h("div", { class: "os-tr-chart", "data-k": "chart", role: "slider", tabindex: "0", "aria-label": label, "aria-valuemin": "0" }, ruler, tip);
    let plot = null;
    let width = 0;
    let letters = 1;
    let at = 0;
    let away = 0;

    function draw() {
        const height = tall();
        big = letters;
        zetMaten(el, { "--tall": `${height}px` });
        plot = paint(width, height);
        at = Math.max(0, plot.n - 1);
        const cross = plot.n > 0 && s("g", { class: "os-tr-cross", visibility: "hidden" }, s("line", { class: "v", y1: 0, y2: height - FOOT }),
            s("line", { class: "h", x1: 0, x2: width - SIDE }), s("circle", { r: 5 }),
            s("g", { class: "t" }, s("rect", { height: 20, rx: 4, y: height - 21 }), s("text", { "text-anchor": "middle", y: height - 7 })),
            s("g", { class: "p" }, s("rect", { x: width - SIDE + 2, width: SIDE - 3, height: 20, rx: 4 }), s("text", { x: width - SIDE + 8 })));
        plot.svg = s("svg", { viewBox: `0 0 ${width} ${height}`, width, height, "aria-hidden": "true", focusable: "false" }, plot.layers, cross);
        plot.cross = cross;
        el.replaceChildren(ruler, plot.svg, tip);
        tip.hidden = true;
        el.setAttribute("aria-valuemax", String(Math.max(0, plot.n - 1)));
        say();
    }
    function say() {
        el.setAttribute("aria-valuenow", String(at));
        el.setAttribute("aria-valuetext", plot.n ? plot.say(at) : "Nothing to show yet");
    }
    /** A word of the grid makes way for the word of the cross, so there is never half a number under it. */
    function makeWay(x, y, half) {
        for (const t of plot.svg.querySelectorAll("[data-y]")) t.classList.toggle("is-under", y !== null && Math.abs(Number(t.dataset.y) - y) < APART);
        for (const t of plot.svg.querySelectorAll("[data-x]")) t.classList.toggle("is-under",
            x !== null && Math.abs(Number(t.dataset.x) - x) < half + Number(t.dataset.half));
    }
    function hide() {
        clearTimeout(away);
        if (!plot || !plot.n) return;
        plot.cross.setAttribute("visibility", "hidden");
        tip.hidden = true;
        makeWay(null, null, 0);
        plot.lit(-1);
    }
    function show(i) {
        clearTimeout(away);
        if (!plot || !plot.n) return;
        at = klem(i, 0, plot.n - 1);
        const [x, y, time, value] = [plot.x(at), plot.y(at), plot.time(at), plot.value(at)];
        const half = time.length * 3.5 * big + 7;
        const middle = klem(x, half, Math.max(half, width - SIDE - half));
        const [v, line, dot, t, p] = plot.cross.children;
        for (const [node, props] of [[v, { x1: r(x), x2: r(x) }], [line, { y1: r(y), y2: r(y) }], [dot, { cx: r(x), cy: r(y) }],
            [t.firstChild, { x: r(middle - half), width: r(half * 2) }], [t.lastChild, { x: r(middle) }],
            [p.firstChild, { y: r(y - 10) }], [p.lastChild, { y: r(y + 4) }]]) for (const [name, n] of Object.entries(props)) node.setAttribute(name, n);
        t.lastChild.textContent = time;
        p.lastChild.textContent = value;
        plot.cross.setAttribute("visibility", "visible");
        makeWay(middle, y, half);
        plot.lit(at);
        tip.replaceChildren(...plot.tip(at).filter(Boolean));
        tip.hidden = false;
        const [w, tallTip] = [tip.offsetWidth, tip.offsetHeight];
        zetMaten(tip,
            { "--x": `${Math.round(Math.max(0, x + 16 + w > width - SIDE ? x - w - 16 : x + 16))}px`,
                "--y": `${Math.round(Math.max(0, y - tallTip - 12 < 0 ? y + 16 : y - tallTip - 12))}px` });
        say();
    }
    function near(e) {
        if (!plot || !plot.n) return;
        const x = e.clientX - plot.svg.getBoundingClientRect().left;
        let best = 0;
        for (let i = 1; i < plot.n; i += 1) if (Math.abs(plot.x(i) - x) < Math.abs(plot.x(best) - x)) best = i;
        show(best);
    }
    el.addEventListener("pointermove", near);
    el.addEventListener("pointerdown", near);
    el.addEventListener("pointerleave", (e) => {
        // A finger covers what it points at, so what it found stays for a moment after it is gone.
        if (e.pointerType === "touch") away = setTimeout(hide, 4000);
        else if (!el.matches(":focus-visible")) hide();
    });
    el.addEventListener("focus", () => { if (el.matches(":focus-visible")) show(at); });
    el.addEventListener("blur", hide);
    el.addEventListener("keydown", (e) => {
        if (!plot || !plot.n) return;
        const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowDown: at - 1, ArrowUp: at + 1, PageDown: at - 8, PageUp: at + 8, Home: 0, End: plot.n - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        show(to);
    });
    const watcher = new ResizeObserver(() => {
        const now = Math.round(ruler.clientWidth);
        const next = letterSize(el);
        if (now < 160 || (now === width && next === letters)) return;
        [width, letters] = [now, next];
        draw();
    });
    watcher.observe(ruler);
    return { el, stop: () => { watcher.disconnect(); clearTimeout(away); } };
}

const word = (text, look) => h("span", { class: look, text });
/** Which point a moment belongs to: the first one that ends at or after it. */
const pointOf = (points, tick) => points.findIndex((p) => p.tick >= tick);

/* ---------- a price: line or candles, with what was traded under it ---------- */
/**
 * `points` is [{ tick, open, high, low, close, traded }], `size` how many ticks one of them takes, `begin` the line the colour goes
 * by. `when(point)` writes its moment, `marks` is [[i, text]] for the bottom. `news` and `trades` belong to a tick.
 */
export function priceChart({ label, tall, points, size, begin, now, candles, when, marks, news = [], trades = [] }) {
    const newsAt = new Map();
    for (const n of news) {
        const i = pointOf(points, n.tick);
        if (i >= 0) newsAt.set(i, [...(newsAt.get(i) || []), n]);
    }
    const tradesAt = new Map();
    for (const t of trades) {
        const i = points.length && t.tick > points[0].tick - size ? pointOf(points, t.tick) : -1;
        if (i >= 0) tradesAt.set(i, [...(tradesAt.get(i) || []), t]);
    }
    return makeChart({ label, tall, paint(width, height) {
        const n = points.length;
        const wide = width - SIDE;
        if (!n) return { n: 0, layers: s("text", { class: "os-tr-axis", x: 0, y: 24 }, "No prices in this period yet") };
        const volumeTall = Math.round(height * 0.17);
        const plotTall = height - FOOT - volumeTall - 34;
        const slot = wide / ((points[n - 1].tick - points[0].tick) / size + 1);
        const x = (i) => slot * ((points[i].tick - points[0].tick) / size + 0.5);
        const values = points.flatMap((p) => [p.low, p.high]).concat(begin, now);
        const pad = (Math.max(...values) - Math.min(...values)) * 0.07 || 5;
        const [low, high] = [Math.min(...values) - pad, Math.max(...values) + pad];
        const y = (v) => 6 + ((high - v) / (high - low)) * (plotTall - 12);
        const [nowY, beginY] = [y(now), y(begin)];
        const beginTag = beside(beginY, nowY);
        const grid = steps(low, high, height > 300 ? 6 : 4);
        const bottom = height - FOOT;
        const most = Math.max(1, ...points.map((p) => p.traded));
        const any = points.some((p) => p.traded);
        const bar = klem(slot - 2, 1.5, candles ? 14 : 12);
        const line = path(points.map((p, i) => [x(i), y(p.close)]));
        const shape = candles
            ? points.map((p, i) => s("g", { class: `os-tr-candle is-${p.close >= p.open ? "up" : "down"}` },
                s("line", { x1: r(x(i)), x2: r(x(i)), y1: r(y(p.high)), y2: r(y(p.low)) }),
                s("rect", { x: r(x(i) - bar / 2), width: r(bar), y: r(y(Math.max(p.open, p.close))), height: r(Math.max(2, Math.abs(y(p.open) - y(p.close)))), rx: 1 })))
            : n > 1 && twoSides(line, `${line}L${r(x(n - 1))} ${r(beginY)}L${r(x(0))} ${r(beginY)}Z`, beginY, wide, plotTall);
        const volume = points.map((p, i) => {
            const t = Math.max(2, (p.traded / most) * volumeTall);
            return p.traded > 0 && s("rect", { class: "os-tr-volume", "data-i": i, x: r(x(i) - bar / 2), width: r(bar), y: r(bottom - t), height: r(t), rx: 1.5 });
        });
        let last = -99;
        const papers = [...newsAt.keys()].sort((a, b) => a - b).map((i) => {
            if (x(i) - last < 20) return null;
            last = x(i);
            return s("g", { class: "os-tr-paper", "data-i": i, transform: `translate(${r(klem(x(i), 9, wide - 9))} ${plotTall + 11})` },
                s("rect", { x: -9, y: -9, width: 18, height: 18, rx: 4 }), s("path", { d: "M-4 -3.5h8M-4 0h8M-4 3.5h5" }));
        });
        const own = [...tradesAt].map(([i, list]) => letter(klem(x(i), 10, wide - 10),
            y(points[i].low) + 20 > plotTall - 8 ? y(points[i].high) - 18 : y(points[i].low) + 18, list[0].side));
        const layers = [
            across(grid, y, width), s("line", { class: "os-tr-grid", x1: 0, x2: wide, y1: bottom, y2: bottom }),
            side(grid.filter((v) => y(v) < plotTall), y, width, [nowY, beginTag]),
            any ? [s("text", { class: "os-tr-axis", x: wide + 8, y: bottom - volumeTall + 10 }, short(most)),
                s("text", { class: "os-tr-axis", x: wide + 8, y: bottom }, "shares")] : s("text", { class: "os-tr-axis", x: 0, y: bottom - 12 },
                "No trades in this period"),
            under(marks, x, width, height), volume, s("line", { class: "os-tr-begin", x1: 0, x2: wide, y1: r(beginY), y2: r(beginY) }), shape,
            !candles && s("circle", { class: `os-tr-end is-${now >= begin ? "up" : "down"}`, cx: r(x(n - 1)), cy: r(nowY), r: 4 }), papers, own,
            tag(beginTag, number(begin), width, false), tag(nowY, number(now), width, true)
        ];
        const lit = (i) => { for (const e of layers.flat(3)) if (e && e.dataset && e.dataset.i !== undefined) e.classList.toggle("is-lit", Number(e.dataset.i) === i); };
        const traded = (p) => (p.traded ? `${number(p.traded)} ${p.traded === 1 ? "share" : "shares"} traded` : "No trades");
        const whole = (p) => `Open ${number(p.open)}, high ${number(p.high)}, low ${number(p.low)}`;
        return { layers, n, x, lit, y: (i) => y(points[i].close), time: (i) => when(points[i]), value: (i) => number(points[i].close),
            say: (i) => [`${when(points[i])}: ${number(points[i].close)} shards`, (candles || size > 1) && whole(points[i]), traded(points[i]),
                ...(newsAt.get(i) || []).map((q) => `News: ${q.headline}`)].filter(Boolean).join(". "),
            tip: (i) => [h("strong", { text: `${number(points[i].close)} shards` }),
                (candles || size > 1) && word(whole(points[i])), word(traded(points[i])),
                ...(tradesAt.get(i) || []).map((t) => word(`You ${t.side === "buy" ? "bought" : t.origin === "order" ? "sold" : "were paid out"} ${number(t.qty)}${t.after_split ? ", before a split" : ` at ${number(t.each)}`}`)),
                ...(newsAt.get(i) || []).map((q) => word(q.headline, "is-news"))] };
    } });
}

/* ---------- your shares: what they are worth and what you paid, and under it the space between the two ---------- */
/** `line` is [{ tick, worth, paid }]. `now` is what the server says for this moment: { worth, paid, result }. */
export function sharesChart({ label, tall, line, now, when, marks, trades = [] }) {
    const tradesAt = new Map();
    for (const t of trades) {
        const i = line.length && t.tick > line[0].tick ? pointOf(line, t.tick) : -1;
        if (i >= 0) tradesAt.set(i, [...(tradesAt.get(i) || []), t]);
    }
    return makeChart({ label, tall, paint(width, height) {
        const n = line.length;
        const wide = width - SIDE;
        if (n < 2) return { n: 0, layers: s("text", { class: "os-tr-axis", x: 0, y: 24 }, "The line starts after your first quarter of an hour") };
        const underTall = Math.round((height - FOOT) * 0.36);
        const topTall = height - FOOT - underTall - 20;
        const top = topTall + 20;
        const x = (i) => ((line[i].tick - line[0].tick) / (line[n - 1].tick - line[0].tick)) * wide;
        const values = line.flatMap((p) => [p.worth, p.paid]).concat(now.worth, now.paid);
        const pad = (Math.max(...values) - Math.min(...values)) * 0.12 || 100;
        const [low, high] = [Math.max(0, Math.min(...values) - pad), Math.max(...values) + pad];
        const y = (v) => ((high - v) / (high - low)) * topTall;
        const gap = line.map((p) => p.worth - p.paid);          // only to draw with: no number on the screen comes from here
        const far = Math.max(1, ...gap.map(Math.abs), Math.abs(now.result)) * 1.12;
        const z = (v) => top + ((far - v) / (2 * far)) * underTall;
        const [worthY, resultY, zero] = [y(now.worth), z(now.result), z(0)];
        const paidTag = beside(y(now.paid), worthY);
        const grid = steps(low, high, 4);
        const lower = steps(-far, far, 4).filter(Boolean);
        const gapLine = path(gap.map((v, i) => [x(i), z(v)]));
        const layers = [
            across(grid, y, width), side(grid, y, width, [worthY, paidTag]), s("line", { class: "os-tr-begin", x1: 0, x2: wide, y1: r(zero), y2: r(zero) }),
            side(lower.filter((v) => z(v) > top + 4 && z(v) < top + underTall), z, width, [resultY, zero], (v) => `${v > 0 ? "+" : MINUS}${short(Math.abs(v))}`),
            Math.abs(zero - resultY) > 18 && s("text", { class: "os-tr-axis", x: wide + 8, y: r(zero + 4), "data-y": r(zero) }, "0"),
            under(marks, x, width, height),
            s("path", { class: "os-tr-paid", d: line.map((p, i) => (i ? `H${r(x(i))}V${r(y(p.paid))}` : `M0 ${r(y(p.paid))}`)).join("") }),
            s("path", { class: "os-tr-worth", d: path(line.map((p, i) => [x(i), y(p.worth)])) }),
            [...tradesAt].map(([i, list]) => letter(klem(x(i), 10, wide - 10), y(line[i].paid) < topTall - 28 ? y(line[i].paid) + 18 : y(line[i].paid) - 18,
                list[0].side)),
            twoSides(gapLine, `${gapLine}L${r(wide)} ${r(zero)}L0 ${r(zero)}Z`, zero, wide, height - FOOT, true),
            tag(paidTag, short(now.paid), width, false), tag(worthY, short(now.worth), width, true),
            tag(resultY, `${now.result > 0 ? "+" : ""}${short(now.result)}`, width, true)
        ];
        return { layers, n, x, lit: () => {}, y: (i) => y(line[i].worth), time: (i) => when(line[i]), value: (i) => short(line[i].worth),
            say: (i) => `${when(line[i])}: worth ${number(line[i].worth)}, paid ${number(line[i].paid)}`,
            tip: (i) => [h("strong", { text: `Worth ${number(line[i].worth)}` }), word(`You paid ${number(line[i].paid)}`),
                ...(tradesAt.get(i) || []).map((t) => word(`${t.side === "buy" ? "Bought" : t.origin === "order" ? "Sold" : "Paid out"} ${number(t.qty)} ${t.ticker}`))] };
    } });
}

/* ---------- an item: the median of every day, how far the prices went, and how many were sold ---------- */
/** `days` is [{ date, median, low, high, items_sold }]; a day without a sale has no median, and then there is a gap. */
export function daysChart({ label, tall, days, reference, base, when }) {
    return makeChart({ label, tall, paint(width, height) {
        const n = days.length;
        const wide = width - SIDE;
        const volumeTall = Math.round(height * 0.17);
        const plotTall = height - FOOT - volumeTall - 24;
        const values = days.flatMap((d) => (d.median === null ? [] : [d.low, d.high])).concat([reference, base].filter((v) => v != null));
        if (!n || !values.length) return { n: 0, layers: s("text", { class: "os-tr-axis", x: 0, y: 24 }, "No sales in the last 14 days") };
        const pad = (Math.max(...values) - Math.min(...values)) * 0.09 || Math.max(1, Math.max(...values) * 0.05);
        const [low, high] = [Math.max(0, Math.min(...values) - pad), Math.max(...values) + pad];
        const slot = wide / n;
        const x = (i) => slot * (i + 0.5);
        const y = (v) => 6 + ((high - v) / (high - low)) * (plotTall - 12);
        const bottom = height - FOOT;
        const most = Math.max(1, ...days.map((d) => d.items_sold));
        const main = reference ?? base;
        const mainY = y(main);
        const baseTag = base != null && base !== main ? beside(y(base), mainY) : null;
        const grid = steps(low, high, 4);
        const bar = klem(slot - 6, 3, 16);
        const layers = [
            across(grid, y, width), s("line", { class: "os-tr-grid", x1: 0, x2: wide, y1: bottom, y2: bottom }),
            side(grid.filter((v) => y(v) < plotTall), y, width, [mainY, baseTag ?? -99]),
            days.some((d) => d.items_sold) && [s("text", { class: "os-tr-axis", x: wide + 8, y: bottom - volumeTall + 10 }, short(most)),
                s("text", { class: "os-tr-axis", x: wide + 8, y: bottom }, "sold")],
            // As many dates as fit with the same distance between them, and always the last one.
            under(days.map((d, i) => [i, when(d)]).filter(([i]) => (n - 1 - i) % Math.ceil(64 / slot) === 0), x, width, height),
            baseTag !== null && s("line", { class: "os-tr-base", x1: 0, x2: wide, y1: r(y(base)), y2: r(y(base)) }),
            s("line", { class: "os-tr-begin", x1: 0, x2: wide, y1: r(mainY), y2: r(mainY) }),
            days.map((d,
                i) => { const t = Math.max(2, (d.items_sold / most) * volumeTall); return d.items_sold > 0 && s("rect",
                    { class: "os-tr-volume", "data-i": i, x: r(x(i) - bar / 2), width: r(bar), y: r(bottom - t), height: r(t), rx: 1.5 }); }),
            days.map((d, i) => d.median !== null && s("line",
                { class: "os-tr-range", x1: r(x(i)), x2: r(x(i)), y1: r(y(d.high)), y2: r(Math.max(y(d.low), y(d.high) + 2)) })),
            days.map((d, i) => i > 0 && d.median !== null && days[i - 1].median !== null && s("line",
                { class: "os-tr-between", x1: r(x(i - 1)), y1: r(y(days[i - 1].median)), x2: r(x(i)), y2: r(y(d.median)) })),
            days.map((d, i) => d.median !== null && s("circle", { class: "os-tr-median", "data-i": i, cx: r(x(i)), cy: r(y(d.median)), r: 5 })),
            baseTag !== null && tag(baseTag, short(base), width, false), tag(mainY, short(main), width, true)
        ];
        const lit = (i) => { for (const e of layers.flat(3)) if (e && e.dataset && e.dataset.i !== undefined) e.classList.toggle("is-lit", Number(e.dataset.i) === i); };
        const sold = (d) => (d.items_sold ? `${number(d.items_sold)} sold` : "Nothing sold");
        return { layers, n, x, lit, y: (i) => y(days[i].median ?? main), time: (i) => when(days[i]),
            value: (i) => (days[i].median === null ? "no sales" : short(days[i].median)),
            say: (i) => `${when(days[i])}: ${days[i].median === null ? "no sales" : `median ${number(days[i].median)}, from ${number(days[i].low)} to ${number(days[i].high)}, ${sold(days[i])}`}`,
            tip: (i) => (days[i].median === null ? [h("strong", { text: "No sales" })] : [h("strong", { text: `Median ${number(days[i].median)}` }),
                word(`From ${number(days[i].low)} to ${number(days[i].high)}`), word(sold(days[i]))]) };
    } });
}

/* ---------- small and still ---------- */
/** The price of today as a small line. The numbers stand next to it, so it says nothing to a screen reader. */
export function spark(values, bp, wide = 44, high = 28) {
    const [low, top] = [Math.min(...values), Math.max(...values)];
    const line = values.length > 1 ? path(values.map((v, i) => [(i / (values.length - 1)) * wide,
        2 + ((top - v) / (top - low || 1)) * (high - 4)])) : `M0 ${high / 2}H${wide}`;
    return s("svg",
        { class: `os-tr-spark is-${bp > 0 ? "up" : bp < 0 ? "down" : "flat"}`, viewBox: `0 0 ${wide} ${high}`, width: wide, height: high, "aria-hidden": "true",
            focusable: "false" },
        s("path", { d: line }));
}

/**
 * Tiles that fill a box, each as large as its `size`: cut in two halves that are about equal, again and again. Rather flat than narrow,
 * because what is in a tile is a line of text.
 */
export function tiles(items, x, y, wide, tall) {
    if (items.length < 2) return items.map((item) => ({ item, x, y, wide, tall }));
    const total = (list) => list.reduce((n, i) => n + i.size, 0);
    const all = total(items);
    let cut = 1;
    let best = Infinity;
    for (let i = 1; i < items.length; i += 1) {
        const off = Math.abs(total(items.slice(0, i)) - all / 2);
        if (off < best) [best, cut] = [off, i];
    }
    const [a, b] = [items.slice(0, cut), items.slice(cut)];
    const part = total(a) / all;
    return wide >= tall * 1.6 ? [...tiles(a, x, y, wide * part, tall), ...tiles(b, x + wide * part, y, wide * (1 - part), tall)]
        : [...tiles(a, x, y, wide, tall * part), ...tiles(b, x, y + tall * part, wide, tall * (1 - part))];
}
