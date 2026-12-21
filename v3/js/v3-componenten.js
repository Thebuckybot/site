/* buckybot.app v3: the behaviour of the shared components (css/v3-basis.css, part P).
   It starts itself on whatever is on the page:
     [data-usermenu]           a button with aria-expanded and aria-controls, and its panel
     [data-dialog-open="id"]   opens the <dialog id="id">; [data-dialog-close] inside it closes
   and it exports toast(). The homepage does not load this file.
   Text goes in with textContent only: names come from Discord. */

/* ---- user menu: Escape closes and returns the focus, a click outside closes ----
   Not on focusout: Safari and Firefox on macOS do not focus a button that is clicked. */
function userMenu(root) {
    const button = root.querySelector("[aria-controls]");
    const panel = button && document.getElementById(button.getAttribute("aria-controls"));
    if (!panel) return;
    const set = (open) => {
        button.setAttribute("aria-expanded", String(open));
        panel.hidden = !open;
    };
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
   [data-alerts] role="alert". A toast without an action leaves after 6 seconds; one with an action stays
   until it is used or dismissed. */
const TOAST_MS = 6000;

export function toast(message, { error = false, action = null } = {}) {
    const region = document.querySelector(error ? "[data-alerts]" : "[data-toasts]");
    if (!region) return null;
    const box = document.createElement("div");
    box.className = error ? "ui-toast ui-toast--error" : "ui-toast";
    const text = document.createElement("span");
    text.textContent = message;
    box.append(text);
    let timer = null;
    const remove = () => { clearTimeout(timer); box.remove(); };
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
    if (!action) timer = setTimeout(remove, TOAST_MS);
    region.append(box);
    return box;
}

for (const root of document.querySelectorAll("[data-usermenu]")) userMenu(root);
dialogs();
