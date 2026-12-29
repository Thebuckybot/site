/**
 * What both apps have around their pages: on the left what there is to choose, on the right one page of it, and on a narrow window one
 * of the two. It also asks for new figures when the old ones are due, and only while somebody can see them.
 */
import { h } from "../../dom.js";
import { icoon } from "../../icons.js";
import { makeDialog } from "./dialog.js";
import { makeFlow } from "./flow.js";
import { button, keep, loading, trouble } from "./parts.js";

/** How often we look whether something is due. A window that was put away catches up within this time. */
const LOOK_MS = 5000;

/**
 * A part of the screen that shows an answer: waiting, the answer, or why there is none. New figures take the place of the old ones in
 * one go. If asking again fails the old ones stay, and a line says that they are old.
 *
 * `get()` gives an answer of ask.js. `draw(data)` gives what to show, or nothing when it changed what was there by itself.
 */
export function makePane({ get, draw, waiting = "Loading…" }) {
    const note = h("p", { class: "os-tr-stale", role: "alert", hidden: true });
    const box = h("div", { class: "os-tr-in" }, loading(waiting));
    let data = null;
    let turn = 0;
    const show = () => keep(box, () => {
        const nodes = draw(data);
        if (nodes) box.replaceChildren(...[nodes].flat(3).filter(Boolean));
    });
    async function load() {
        const mine = turn += 1;
        const answer = await get();
        if (mine !== turn) return;
        const old = answer.kind !== "ok" && data !== null;
        note.hidden = !old;
        note.textContent = old ? `Could not refresh, so these figures are older. ${answer.message}` : "";
        if (answer.kind === "ok") {
            data = answer.data;
            show();
        } else if (!old) keep(box, () => box.replaceChildren(trouble(answer, load)));
    }
    return {
        el: h("div", { class: "os-tr-pane" }, note, box),
        load,
        data: () => data,
        /** The same figures again, because something else changed. */
        redraw: () => { if (data) show(); },
        stop: () => { turn = -1e9; }
    };
}

/**
 * `left(frame)` makes the left side: { el, load }. `pages` has for every name a function `(arg, title)` that makes the page:
 * { title, sub?, head?, el, load, stop?, changed?(end) }. `title` is the heading that gets the focus; a page with a `head` of its own puts it
 * there itself. `due()` is the moment from which new figures can be there.
 */
export function makeFrame({ ctx, once, words, label, home, left, pages, start, due }) {
    const nav = h("nav", { class: "os-tr-nav", "aria-label": label });
    const moment = h("p", { class: "os-stiltekst os-tr-moment" });
    const again = button("Refresh", () => refresh(), { icon: "reload", look: "os-stil", key: "refresh" });
    const back = button(home, () => toList(), { icon: "back", look: "os-stil os-tr-back", key: "back" });
    const place = h("div");
    const page = h("div", { class: "os-tr-page" }, h("div", { class: "os-tr-top" }, back, moment, again), place);
    const rest = h("div", { class: "os-tr-rest" });
    const el = h("div", { class: "os-tr", tabindex: "-1", "data-pane": "list" }, rest);
    const dialog = makeDialog(el, rest, ctx.voor);
    let now = null;
    let busy = false;
    let more = false;
    let gone = false;
    let dueAt = Infinity;

    const frame = {
        el, dialog, ctx, go, refresh, mark,
        /** A message of this app. Without its window nothing else says it: then it also comes into view after the lock, or with the banners off. */
        meld: (text, act) => ctx.meld(text, act, gone),
        /** The moment the figures are of, in words. */
        moment: (text) => { moment.textContent = text; },
        /** What was in the hands of the player is gone from the page. */
        focusTitle: () => now.title.focus({ preventScroll: true })
    };
    const flow = makeFlow({
        ctx, once, dialog, meld: frame.meld, words: words(frame), focusBack: () => frame.focusTitle(),
        changed(far, end) {
            if (now && now.made.changed) now.made.changed(end);
            if (far) refresh();
        }
    });
    frame.flow = flow;
    const side = left(frame);
    nav.append(side.el);
    rest.append(flow.bar, nav, page);

    const visible = () => !document.hidden && el.clientWidth > 0;

    async function refresh() {
        // What is on its way may have been asked before the order that just ended. Then it has to be asked once more.
        more = busy;
        if (busy || gone) return;
        busy = true;
        again.setAttribute("aria-busy", "true");
        try {
            do {
                more = false;
                await Promise.all([side.load(), now && now.made.load()]);
            } while (more && !gone);
        } finally {
            busy = false;
            again.removeAttribute("aria-busy");
            dueAt = due();
        }
    }

    function go(name, arg, { focus = true } = {}) {
        dialog.leave();
        if (now && now.made.stop) now.made.stop();
        const title = h("h3", { class: "os-tr-title", tabindex: "-1" });
        const made = pages[name](arg, title);
        title.textContent = made.title;
        now = { name, arg, made, title };
        place.replaceChildren(made.head || h("header", { class: "os-tr-head" }, title, made.sub && h("p", { class: "os-stiltekst", text: made.sub })), made.el);
        page.scrollTop = 0;
        el.dataset.pane = "page";
        mark();
        made.load();
        if (focus) title.focus({ preventScroll: true });
    }

    /** Which line on the left belongs to the page on the right. */
    function mark() {
        for (const b of nav.querySelectorAll("[data-page]")) {
            if (now && b.dataset.page === now.name && (b.dataset.arg || "") === String(now.arg ?? "")) b.setAttribute("aria-current", "page");
            else b.removeAttribute("aria-current");
        }
    }

    /** Only on a narrow window: back to what there is to choose, on the line somebody came from. */
    function toList() {
        el.dataset.pane = "list";
        const here = nav.querySelector('[aria-current="page"]') || nav.querySelector("button");
        if (here) here.focus({ preventScroll: true });
    }

    const look = () => { if (Date.now() >= dueAt && visible()) refresh(); };
    const clock = setInterval(look, LOOK_MS);
    document.addEventListener("visibilitychange", look);

    /** Another part of the VM asks for a page: `ctx.open("market", { page: "mine" })`. A question that is open goes first. */
    const asked = (what) => { if (what && Object.hasOwn(pages, what.page) && !dialog.open()) go(what.page); };

    go(start, undefined, { focus: false });
    // On a narrow window the list comes first; on a wide one both are there.
    el.dataset.pane = "list";
    side.load().then(() => { dueAt = due(); });
    asked(ctx.vraag);

    return {
        el,
        focus: () => {
            // A question that is open keeps the focus where it was: on its own title.
            const target = dialog.open() ? el.querySelector(".os-tr-ask h3") : page.clientWidth > 0 ? now.title : nav.querySelector("button");
            (target || el).focus({ preventScroll: true });
        },
        vraag: asked,
        /** The back button of a phone: out of the question, then from the page to the list. False: nothing to go back to in here. */
        terug() {
            if (dialog.open()) return dialog.back();
            if (el.dataset.pane !== "page" || !back.offsetWidth) return false;
            toList();
            return true;
        },
        /** The shell asks this when somebody signs out or leaves the page: is there something on its way? */
        vuil: () => !flow.free(),
        stop(reason) {
            gone = true;
            clearInterval(clock);
            document.removeEventListener("visibilitychange", look);
            dialog.leave();
            if (now && now.made.stop) now.made.stop();
            flow.stop(reason);
        }
    };
}

/** The lines on the left that open a page. `items` is [[name, text, icon]]. */
export const menu = (items, go) => h("ul", { class: "os-tr-menu" }, items.map(([name, text, icon]) =>
    h("li", {},
        h("button", { type: "button", class: "os-tr-choice", "data-k": `menu:${name}`, "data-page": name, onclick: () => go(name) }, icoon(icon), h("span", { text })))));
