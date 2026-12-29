/**
 * A question inside the window of an app: what you are about to do, line by line, and one button that repeats the amount.
 *
 * As long as it is there the rest of the app cannot be used; other windows can. The focus goes to the title and never to the button
 * that does it, and that button takes a moment before it listens. Somebody who still holds Enter, or whose second click comes late,
 * must not confirm something they have not read.
 *
 * An answer can take seconds. Who went on in another window, or in Start, keeps the keyboard; the title gets it when they come back.
 */
import { h, nieuwId } from "../../dom.js";

/** A double click is over by then, and nobody reads a sum faster. */
const LISTENS_AFTER_MS = 600;
/** From here on it is worth saying that we are waiting: for a sum, and for something that is on its way. */
const SLOW_SUM_MS = 500;
const SLOW_MS = 1500;

/** `root` is the element of the app, `rest` everything in it that has to wait. `front()` says whether its window is the one in use. */
export function makeDialog(root, rest, front) {
    let here = null;
    /** Goes up with every page. */
    let visit = 0;

    /** The body has the focus when what had it is gone: the button of the step before this one. */
    function toTitle() {
        const now = document.activeElement;
        if (front() && (!now || now === document.body || root.contains(now))) here.head.focus({ preventScroll: true });
    }

    /** Back to the button that opened it. The page may have been drawn again since; then to the same button there. */
    function close() {
        if (!here) return;
        const { veil, opener, slow } = here;
        clearTimeout(slow);
        here = null;
        rest.inert = false;
        const had = veil.contains(document.activeElement);
        veil.remove();
        if (!had) return;
        const key = opener && opener.dataset.k;
        const back = opener && opener.isConnected ? opener : key && root.querySelector(`[data-k="${CSS.escape(key)}"]`);
        (back && !back.disabled ? back : root).focus({ preventScroll: true });
    }

    /**
     * Show a question, or the next step of the one that is open.
     *   about    what it is about; `is(about)` tells later whether this is still in sight
     *   title, sub, body
     *   main     { text, look, act, off }   look: "is-go", "is-stop" or nothing
     *   others   [{ text, act }]            without `act` it closes
     */
    function show({ about, title, sub, body, main, others = [{ text: "Cancel" }] }) {
        const [t, d] = [nieuwId("ask"), nieuwId("ask")];
        const head = h("h3", { id: t, tabindex: "-1", text: title });
        const wait = h("p", { class: "os-stiltekst", hidden: true });
        const go = main && h("button", { type: "button", class: "os-knop", onclick: () => { if (performance.now() >= here.listensFrom) here.act(); } });
        const buttons = [go, ...others.map(({ text, act }) => h("button", { type: "button", class: "os-knop", text, onclick: act || close }))].filter(Boolean);
        const inside = h("div", { id: d, class: "os-tr-ask-body" }, body);
        const box = h("section", { class: "os-tr-ask", role: "alertdialog", "aria-labelledby": t, "aria-describedby": d },
            h("header", {}, head, sub && h("p", { class: "os-stiltekst", text: sub })), inside, wait, h("div", { class: "os-tr-ask-buttons" }, buttons));
        if (here) {
            clearTimeout(here.slow);
            here.veil.replaceChildren(box);
        } else {
            const veil = h("div", { class: "os-tr-veil" }, box);
            here = { veil, opener: root.contains(document.activeElement) ? document.activeElement : null };
            veil.addEventListener("keydown", (e) => {
                if (e.key !== "Escape" || here.waits) return;
                e.preventDefault();
                e.stopPropagation();
                close();
            });
            rest.inert = true;
            root.append(veil);
        }
        Object.assign(here, { about, box, buttons, go, head, inside, wait, waits: false, asks: false, slow: 0 });
        if (main) setMain(main);
        toTitle();
    }

    /** The button that does it says something else now, for another amount. It has to be read again, so it waits again. */
    function setMain({ text, look = "", act, off = false }) {
        const { box, go } = here;
        const until = performance.now() + LISTENS_AFTER_MS;
        Object.assign(here, { act: act || close, listensFrom: until });
        go.className = `os-knop ${look}`;
        go.textContent = text;
        go.disabled = off;
        delete box.dataset.listens;
        setTimeout(() => { if (here && here.box === box && here.listensFrom === until && !off) box.dataset.listens = ""; }, LISTENS_AFTER_MS);
    }

    /** It is on its way: nothing here can be pressed any more. Leaving is only possible when nothing is at stake. */
    function busy(text, canLeave = false) {
        if (!here) return;
        const { buttons, go, inside, wait } = here;
        here.waits = !canLeave;
        toTitle();
        inside.inert = true;
        for (const b of canLeave ? [go] : buttons) if (b) b.disabled = true;
        if (go) go.textContent = text;
        here.slow = setTimeout(() => {
            wait.textContent = "Waiting for Bucky. This can take a moment.";
            wait.hidden = false;
        }, SLOW_MS);
    }

    /**
     * A sum was asked for. A question that is open says so at once; without one the screen says it when it takes long, and there is a way
     * back. Gives a function for when the answer is there: it stops the waiting, and says whether the player still wants to know. That is
     * so on the same page, with the same screen still there, or still none.
     */
    function asking() {
        const from = visit;
        let screen = here;
        busy("Asking\u2026", true);
        const timer = setTimeout(() => {
            // Two sums asked for right after each other share one screen, so leaving it leaves both.
            if (from !== visit || (here && !here.asks)) return;
            show({ about: null, title: "Asking Bucky", body: h("p", { text: "This can take a moment. Nothing moves yet." }) });
            here.asks = true;
            screen = here;
        }, SLOW_SUM_MS);
        return () => {
            clearTimeout(timer);
            return from === visit && here === screen;
        };
    }

    /** The back button of a phone. False while something is on its way: then this question stays, and the player may still leave the app. */
    function back() {
        if (!here || here.waits) return false;
        close();
        return true;
    }

    return {
        show,
        close,
        back,
        busy,
        asking,
        /** To another page: a sum that is on its way for this one is not wanted any more. */
        leave: () => { visit += 1; },
        main: setMain,
        is: (about) => Boolean(here) && here.about === about,
        open: () => Boolean(here),
        /** The question that is in sight became this request. */
        becomes(about) { if (here) here.about = about; }
    };
}
