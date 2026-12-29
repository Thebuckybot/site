/**
 * The small pieces both trading apps are made of. Everything is made with DOM calls and text, so a name can never become markup.
 */
import { h, nieuwId, zetMaten } from "../../dom.js";
import { icoon } from "../../icons.js";
import { number, typed } from "./format.js";

/** `key` is how the focus finds its way back after a redraw, see `keep`. */
export function button(text, act, { icon, look = "os-knop", key, ...rest } = {}) {
    return h("button", { type: "button", class: look, "data-k": key, onclick: act, ...rest }, icon && icoon(icon), h("span", { text }));
}
export const link = (text, act, { key, ...rest } = {}) => h("button", { type: "button", class: "os-tr-link", "data-k": key, onclick: act, text, ...rest });

/** One of a few, all in sight. `options` is [[id, text]]. */
export function segment(label, options, now, pick, key) {
    return h("div", { class: "os-tr-seg", role: "group", "aria-label": label }, options.map(([id, text]) =>
        h("button", { type: "button", "aria-pressed": String(id === now), "data-k": `${key}:${id}`, onclick: () => pick(id), text })));
}

const WAY = (bp) => (bp > 0 ? "up" : bp < 0 ? "down" : "flat");
/** A change as the server wrote it: arrow, sign and colour, so the colour never stands alone. `text` is something else than the percentage. */
export const change = (c, text = c.text) => h("span", { class: `os-tr-ch is-${WAY(c.bp)}` }, c.bp !== 0 && icoon(WAY(c.bp)), h("span", { text }));

export const chip = (text, { icon, look = "" } = {}) => h("span", { class: `os-tr-chip ${look}` }, icon && icoon(icon), h("span", { text }));
export const quiet = (text, props = {}) => h("p", { ...props, class: "os-stiltekst", text });

export function card(title, ...inside) {
    const id = nieuwId("trade");
    return h("section", { class: "os-tr-card", "aria-labelledby": id }, h("h4", { id, text: title }), ...inside);
}

/** A sum the way a receipt has it: numbers under each other, a line, the total. `rows` is [[what, number, isTotal]]. */
export function sum(rows) {
    return h("table", { class: "os-tr-sum" }, h("tbody", {}, rows.map(([what, value, total]) =>
        h("tr", { class: total ? "is-total" : null }, h("th", { scope: "row", text: what }), h("td", { text: value })))));
}

/** Pairs of a name and a value. A value is text or elements. */
export const facts = (pairs, look = "") => h("dl", { class: `os-tr-facts ${look}` },
    pairs.filter(Boolean).map(([name, value]) => h("div", {}, h("dt", { text: name }), h("dd", {}, value))));

/** How much of something is used. The words next to it say the same, so this is only for the eye. */
export function meter(part, whole) {
    const el = h("span", { class: "os-tr-meter", "aria-hidden": "true" }, h("i"));
    zetMaten(el, { "--part": `${whole > 0 ? Math.min(100, (part / whole) * 100).toFixed(1) : 0}%` });
    return el;
}

export const empty = (title, text, act) => h("div", { class: "os-tr-empty" }, h("h4", { text: title }), text && quiet(text), act);
export const loading = (text) => h("div", { class: "os-midden" }, quiet(text));

/** Nothing to show, and why: the sentence of the server, and a way to ask again when that can help. */
export function trouble(answer, again) {
    const closed = answer.kind === "off" || answer.code === "not_open" || answer.code === "buying_closed";
    return h("div", { class: "os-midden", role: "alert" }, icoon(closed ? "lock" : "warn"), h("p", { text: answer.message }),
        answer.kind === "other" ? button("Reload the page", () => window.location.reload(), { key: "again" }) : again && button("Try again", again, { key: "again" }));
}

/**
 * Draw again without taking anything out of the hands of the player: the focus goes back to the control with the same key, and
 * whatever was scrolled stays where it was.
 */
export function keep(root, draw) {
    const here = document.activeElement;
    const key = root.contains(here) && here.dataset ? here.dataset.k : null;
    const places = new Map([...root.querySelectorAll("[data-scroll]")].map((e) => [e.dataset.scroll, [e.scrollLeft, e.scrollTop]]));
    draw();
    for (const e of root.querySelectorAll("[data-scroll]")) if (places.has(e.dataset.scroll)) [e.scrollLeft, e.scrollTop] = places.get(e.dataset.scroll);
    if (!key || here.isConnected) return;
    const same = root.querySelector(`[data-k="${CSS.escape(key)}"]`);
    if (same) same.focus({ preventScroll: true });
}

/**
 * A field for a whole number. With `step` it gets a minus and a plus, with `quick` a row of numbers to pick. `value()` is the number,
 * or `null` as long as it is not one; `wrong(most)` is the sentence for that moment.
 */
export function numberField({ label, key, start = "", most, wrong, step = true, quick = [], hint, on = () => {} }) {
    const id = nieuwId("number");
    const input = h("input",
        { id, class: "os-tr-input", "data-k": key, inputmode: "numeric", autocomplete: "off", maxlength: "24", value: start === "" ? null : number(start),
            "aria-describedby": `${id}-note` });
    const note = h("p", { id: `${id}-note`, class: "os-tr-note" });
    const picks = h("div", { class: "os-tr-quick", hidden: !quick.length });
    const value = () => typed(input.value, most);
    function tell() {
        const bad = value() === null && input.value.trim() !== "";
        if (bad) input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
        note.textContent = bad ? wrong(most) : hint || "";
        note.classList.toggle("is-bad", bad);
        note.hidden = !note.textContent;
    }
    function put(n, quietly) {
        input.value = number(Math.min(Math.max(1, n), most || Number.MAX_SAFE_INTEGER));
        tell();
        if (!quietly) on(value());
    }
    const drawPicks = (list) => {
        picks.hidden = !list.length;
        picks.replaceChildren(...list.map(([n, text, name]) => h("button",
            { type: "button", class: "os-knop", "data-k": `${key}:${text}`, "aria-label": name, onclick: () => put(n), text })));
    };
    const by = (n, name, icon) => h("button",
        { type: "button", class: "os-knop", "aria-label": name, "data-k": `${key}:${icon}`, onclick: () => put((value() || 0) + n) }, icoon(icon));
    input.addEventListener("input", () => { tell(); on(value()); });
    input.addEventListener("blur", () => { if (value() !== null) input.value = number(value()); });
    drawPicks(quick);
    tell();
    return {
        el: h("div", { class: "os-tr-field" }, h("label", { for: id, text: label }),
            step ? h("div", { class: "os-tr-step" }, by(-1, "One less", "min"), input, by(1, "One more", "plus")) : input, picks, note),
        input,
        value,
        put,
        quick: drawPicks,
        /** Another most, or another hint. */
        set({ most: m = most, hint: t = hint }) {
            most = m;
            hint = t;
            tell();
        }
    };
}

/** The picture of an item: its emoji, or its first letter as in Discord. */
export const picture = (item) => h("span",
    { class: item.emoji ? "os-tr-pic is-emoji" : "os-tr-pic", "aria-hidden": "true", text: item.emoji || item.name.slice(0, 1).toUpperCase() });

/**
 * Does the table fit in its card? How wide it is hangs on the amounts, the names and the text size, so it is measured. A fixed width would
 * cut off the last column some day, and that is the one that says what somebody paid. What we listen to is a strip above the table: as
 * wide as the card, and its height hangs on the size of the letters alone.
 */
const fits = new ResizeObserver((seen) => {
    for (const { target: strip } of seen) {
        const look = strip.nextElementSibling.classList;
        look.remove("is-narrow");
        look.toggle("is-narrow", strip.nextElementSibling.offsetWidth > strip.offsetWidth + 1);
    }
});

/**
 * A table; `columns` is [[text, look]]. Where it does not fit, every row becomes a small receipt in which every figure says what it is.
 * `narrow: "list"` puts those figures next to each other (rows to choose from), `narrow: "table"` leaves it a table. A column with
 * nothing in it is left out, like the price check as long as buying is closed. The roles are written out because some browsers forget
 * that something is a table when its rows get another layout.
 */
export function table(columns, rows, { label, foot, narrow = "receipt" } = {}) {
    const used = (_cell, i) => !i || !rows.length || rows.some((row) => row[i]);
    // The head of a column can also be a button to sort by.
    const name = ([text]) => (typeof text === "string" ? text : text.textContent);
    const head = columns.filter(used).map(([text, look]) => h("th", { scope: "col", role: "columnheader", class: look }, text));
    const cells = (row) => row.map((cell, i) => h(i ? "td" : "th", {
        scope: i ? null : "row", role: i ? "cell" : "rowheader", class: columns[i][1], "data-name": i ? name(columns[i]) : null
    }, h("div", { class: "os-tr-cell" }, cell))).filter(used);
    const line = (what) => h("tr", { role: "row" }, what);
    const el = h("table", { class: narrow === "list" ? "os-tr-table is-list" : "os-tr-table", role: "table", "aria-label": label },
        h("thead", { role: "rowgroup" }, line(head)), h("tbody", { role: "rowgroup" }, rows.map((row) => line(cells(row)))),
        foot && h("tfoot", { role: "rowgroup" }, line(cells(foot))));
    if (narrow === "table") return el;
    const strip = h("i", { class: "os-tr-ruler", "aria-hidden": "true" });
    fits.observe(strip);
    return h("div", { class: "os-tr-fit" }, strip, el);
}
