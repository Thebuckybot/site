/* buckybot.app v3: the behaviour of the shared components (css/v3-basis.css, part P).
   It starts itself on whatever is on the page:
     [data-usermenu]           a button with aria-expanded and aria-controls, and its panel
     [data-dialog-open="id"]   opens the <dialog id="id">; [data-dialog-close] inside it closes
   and it exports toast(). The homepage does not load this file.
   Text goes in with textContent only: names come from Discord. */

/* ---- user menu: Escape closes and returns the focus, a click outside or tabbing out closes ----
   Safari and Firefox on macOS do not focus a button that is clicked. So focusout only counts when the focus
   arrives on something else: not on nothing, and not on an ancestor (a click in the panel can land there). */
const EDGE = 8;     // px the panel keeps from the sides of the window
function userMenu(root) {
    const button = root.querySelector("[aria-controls]");
    const panel = button && document.getElementById(button.getAttribute("aria-controls"));
    if (!panel) return;
    // The panel lines up with the right edge of the button (v3-basis.css). Where that puts it outside the
    // window, it moves over as far as needed.
    const place = () => {
        panel.style.translate = "";
        if (panel.hidden) return;
        const box = panel.getBoundingClientRect();
        const max = document.documentElement.clientWidth - EDGE;
        const shift = box.left < EDGE ? EDGE - box.left : Math.min(0, max - box.right);
        if (shift) panel.style.translate = `${shift}px 0`;
    };
    const set = (open) => {
        button.setAttribute("aria-expanded", String(open));
        panel.hidden = !open;
        place();
    };
    window.addEventListener("resize", place);
    set(false);
    button.addEventListener("click", () => set(panel.hidden));
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || panel.hidden) return;
        const inside = root.contains(document.activeElement);
        set(false);
        if (inside) button.focus();
    });
    document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !root.contains(e.target)) set(false); });
    panel.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
    root.addEventListener("focusout", (e) => {
        const to = e.relatedTarget;
        if (to && !root.contains(to) && !to.contains(root)) set(false);
    });
}

/* ---- dialog: native, with the focus back on whatever opened it ---- */
function dialogs() {
    for (const opener of document.querySelectorAll("[data-dialog-open]")) {
        const dialog = document.getElementById(opener.dataset.dialogOpen);
        if (!dialog || typeof dialog.showModal !== "function") continue;
        opener.addEventListener("click", () => {
            dialog.addEventListener("close", () => opener.focus(), { once: true });
            dialog.showModal();
        });
    }
    for (const close of document.querySelectorAll("[data-dialog-close]")) {
        close.addEventListener("click", () => close.closest("dialog").close());
    }
}

/* ---- toast ----
   The page holds two empty live regions: [data-toasts] role="status" and, for errors the visitor must hear,
   [data-alerts] role="alert". A toast without an action leaves after 6 seconds, counted again from the moment
   the pointer and the focus have left it; one with an action stays until it is used or dismissed. A toast that
   goes away with the focus on it hands the focus back. */
const TOAST_MS = 6000;

/* Back to where the focus was, else to <main>, so the next Tab does not start at the top of the page. */
function giveBack(from) {
    if (from && from.isConnected) from.focus({ preventScroll: true });
    if (from && document.activeElement === from) return;
    const main = document.querySelector("main");
    if (!main) return;
    main.tabIndex = -1;     // only while it holds the focus
    main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
    main.focus({ preventScroll: true });
}

export function toast(message, { error = false, action = null } = {}) {
    const region = document.querySelector(error ? "[data-alerts]" : "[data-toasts]");
    if (!region) return null;
    const box = document.createElement("div");
    box.className = error ? "ui-toast ui-toast--error" : "ui-toast";
    const text = document.createElement("span");
    text.textContent = message;
    box.append(text);
    let timer = null, from = null, hovered = false, gone = false;
    const wait = () => {
        clearTimeout(timer);
        if (!action && !gone && !hovered) timer = setTimeout(remove, TOAST_MS);
    };
    const remove = () => {
        const held = box.contains(document.activeElement);
        gone = true;
        clearTimeout(timer);
        box.remove();
        if (held) giveBack(from);
    };
    box.addEventListener("pointerenter", () => { hovered = true; clearTimeout(timer); });
    box.addEventListener("pointerleave", () => { hovered = false; if (!box.contains(document.activeElement)) wait(); });
    box.addEventListener("focusin", (e) => {
        clearTimeout(timer);
        if (!box.contains(e.relatedTarget)) from = e.relatedTarget;
    });
    box.addEventListener("focusout", (e) => { if (!box.contains(e.relatedTarget)) wait(); });
    const button = (label, run) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn--page btn-line";
        b.textContent = label;
        b.addEventListener("click", () => { remove(); if (run) run(); });
        box.append(b);
    };
    if (action) button(action.label, action.run);
    button("Dismiss", null);
    wait();
    region.append(box);
    return box;
}

for (const root of document.querySelectorAll("[data-usermenu]")) userMenu(root);
dialogs();
