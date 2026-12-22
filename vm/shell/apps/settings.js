/** Settings: wat er in fase 1a echt instelbaar is, en eerlijk wat er nog niet is. */
import { h } from "../dom.js";
import { icoon } from "../icons.js";

const TOETSEN = [["Alt + ]", "Next window"], ["Alt + [", "Previous window"], ["Esc", "Close a menu or panel"], ["F2", "Rename in Files"], ["Tab", "Complete a name in Terminal"]];

export const settingsApp = {
    id: "settings",
    naam: "Settings",
    icoon: "settings",
    maat: [620, 560],
    maak(ctx) {
        const { user, avatar, uiterlijk } = ctx;
        const blok = (kop, ...inhoud) => h("section", { class: "os-blok" }, h("h3", { text: kop }), ...inhoud);
        const el = h("div", { class: "os-settings", tabindex: "0", role: "group", "aria-label": "Settings" },
            blok("Appearance", uiterlijk.keuzes()),
            blok("Account",
                h("div", { class: "os-wieis" }, avatar(user), h("div", {}, h("strong", { text: user.username }), h("p", { class: "os-stiltekst", text: "Signed in with Discord" }))),
                h("p", { class: "os-stiltekst", text: "The lock screen hides your desktop. It does not sign you out. On a shared computer, sign out." }),
                h("div", { class: "os-acties" },
                    h("button", { type: "button", class: "os-knop", onclick: ctx.vergrendel }, icoon("lock"), h("span", { text: "Lock" })),
                    h("button", { type: "button", class: "os-knop", onclick: (e) => ctx.uitloggen(e.currentTarget) }, icoon("signout"), h("span", { text: "Sign out" })))),
            blok("Keyboard", h("dl", { class: "os-toetsen" }, TOETSEN.flatMap(([toets, wat]) => [h("dt", {}, h("kbd", { text: toets })), h("dd", { text: wat })]))),
            blok("About this version",
                h("p", { text: "Files, Terminal, Text Editor and Settings work here. Mail, the browser and your organisation still run in the arcade." }),
                h("p", { text: "Nothing is saved, not even on your device. Scripts are off." }),
                h("p", {}, h("a", { href: "arcade.html#the-vm", text: "Open the arcade" }))));
        return { el };
    }
};
