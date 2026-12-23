/** Settings: wat hier echt instelbaar is, en eerlijk wat er bewaard blijft en wat niet. */
import { fromUsername } from "../../core/mail/mailAddress.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";

const TOETSEN = [
    ["Windows + arrows", "Snap, maximise or minimise the window"], ["Alt + ]", "Next window"], ["Alt + [", "Previous window"], ["Esc", "Close a menu or panel"],
    ["F2", "Rename in Files"], ["Ctrl + S", "Save in BuckyCode"], ["Ctrl + Enter", "Run the script in BuckyCode"], ["Tab", "Complete a name in Terminal"]
];

export const settingsApp = {
    id: "settings",
    naam: "Settings",
    icoon: "settings",
    maat: [620, 560],
    vast: true,
    uitleg: "Theme, effects, your account and the shortcuts.",
    maak(ctx) {
        const { user, avatar, uiterlijk } = ctx;
        const blok = (kop, ...inhoud) => h("section", { class: "os-blok" }, h("h3", { text: kop }), ...inhoud);
        const el = h("div", { class: "os-settings", tabindex: "0", role: "group", "aria-label": "Settings" },
            blok("Appearance", uiterlijk.keuzes()),
            blok("Account",
                h("div", { class: "os-wieis" }, avatar(user), h("div", {}, h("strong", { text: user.username }), h("p", { class: "os-stiltekst", text: fromUsername(user.username) }), h("p", { class: "os-stiltekst", text: "Signed in with Discord" }))),
                h("p", { class: "os-stiltekst", text: "The lock screen hides your desktop. It does not sign you out. On a shared computer, sign out." }),
                h("div", { class: "os-acties" },
                    h("button", { type: "button", class: "os-knop", onclick: ctx.vergrendel }, icoon("lock"), h("span", { text: "Lock" })),
                    h("button", { type: "button", class: "os-knop", onclick: (e) => ctx.uitloggen(e.currentTarget) }, icoon("signout"), h("span", { text: "Sign out" })))),
            blok("What stays and what does not", ctx.status(),
                h("p", { text: "Files, windows and the choices above last until you close this tab. Mail stays: it lives on Bucky, not in this tab." }),
                h("p", { class: "os-stiltekst", text: "Scripts run in their own sandbox. They cannot reach this page, your session or the internet." })),
            blok("Keyboard", h("dl", { class: "os-toetsen" }, TOETSEN.flatMap(([toets, wat]) => [h("dt", {}, h("kbd", { text: toets })), h("dd", { text: wat })]))),
            blok("About",
                h("p", { text: "This is the Bucky VM on a page of its own. The one in the arcade is still there, with the same mail and the same organization." }),
                h("p", {}, h("a", { href: "arcade.html#the-vm", text: "Open the arcade" }))));
        return { el };
    }
};
