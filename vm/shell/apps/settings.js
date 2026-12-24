/** Settings: wat hier echt instelbaar is, en eerlijk wat er bewaard blijft en wat niet. */
import { fromUsername } from "../../core/mail/mailAddress.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { ONDER_16, maakKeuze } from "../keuze.js";
import { grootte } from "../status.js";

const TOETSEN = [
    ["Windows + arrows", "Snap, maximise or minimise the window"], ["Alt + ]", "Next window"], ["Alt + [", "Previous window"], ["Esc", "Close a menu or panel"],
    ["F2", "Rename in Files"], ["Delete", "Move to the Trash in Files"], ["Ctrl + X, C, V", "Cut, copy and paste in Files"], ["Ctrl + A", "Select all in Files"], ["Ctrl + Z", "Undo in Files"],
    ["Ctrl + S", "Save in BuckyCode"], ["Ctrl + Enter", "Run the script in BuckyCode"], ["Tab", "Complete a command or path in Terminal"]
];

/** Een bestand uit de browser zelf, zonder dat het langs een server gaat. */
function download(naam, tekst) {
    const adres = URL.createObjectURL(new Blob([tekst], { type: "application/json" }));
    const link = h("a", { href: adres, download: naam, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(adres), 10000);
}

/** Bewaren: voor een gast de keuze, en anders wat er bij Bucky staat, met downloaden en wissen. Geeft { el, stop }. */
function maakBewaren({ opslag, kluis, uiterlijk, meld }) {
    const el = h("div", { class: "os-bewaren", tabindex: "-1" });
    const knop = (naam, ic, doe) => h("button", { type: "button", class: "os-knop", onclick: (e) => doe(e.currentTarget) }, icoon(ic), h("span", { text: naam }));
    const naar = (...inhoud) => { el.replaceChildren(...inhoud); };
    /** Een knop die op de server wacht. De muis kan er dan niet nog eens op, en met deze regel het toetsenbord ook niet. */
    async function wacht(b, doe) {
        if (b.hasAttribute("aria-busy")) return null;
        b.setAttribute("aria-busy", "true");
        try {
            return await doe();
        } finally {
            b.removeAttribute("aria-busy");
        }
    }
    let getekend = null;

    async function gast() {
        naar(h("p", { class: "os-stiltekst", text: "Checking…" }));
        const nu = await kluis.keuze();
        if (opslag.stand() !== "gast") return;
        if (!nu) naar(h("p", { text: "You are a guest, so your files are gone when you close this tab. Bucky did not say whether you can save them." }), knop("Try again", "reload", gast));
        else if (nu.age_answered && !nu.can_save) naar(h("p", { text: ONDER_16 }));
        else {
            naar(h("p", { text: "You are a guest, so your files are gone when you close this tab. You can still save them." }),
                maakKeuze({ gevraagd: !nu.age_answered, bewaar: (b, age16) => wacht(b, async () => {
                    const mis = await opslag.zetAan(age16);
                    if (mis) return mis;
                    uiterlijk.bewaarThema();
                    meld("Saving is on. What you made in this tab is saved too.");
                    el.focus({ preventScroll: true });
                    return null;
                }) }));
        }
    }

    const cijfers = h("dl", { class: "os-status" });
    function tekenCijfers() {
        const { nu, van } = opslag.gebruik();
        cijfers.replaceChildren(h("dt", { text: "Files" }), h("dd", { text: `${nu.files} of ${van.files}` }), h("dt", { text: "Folders" }), h("dd", { text: `${nu.folders} of ${van.folders}` }),
            h("dt", { text: "Size" }), h("dd", { text: `${grootte(nu.bytes)} of ${van.bytes / 1024} KB` }));
    }
    function bewaart() {
        const acties = h("div", { class: "os-acties" });
        const gewoon = (focus) => {
            const weg = knop("Delete my VM data", "trash", zeker);
            acties.replaceChildren(knop("Download my VM data", "download", (b) => wacht(b, async () => {
                const alles = await opslag.exporteer();
                if (typeof alles === "string") meld(alles);
                else download("bucky-vm-data.json", JSON.stringify(alles, null, 2));
            })), weg);
            if (focus) weg.focus({ preventScroll: true });
        };
        function zeker() {
            const vraag = h("p", { tabindex: "-1", text: "Delete every file, folder and setting that Bucky keeps for your VM, and what is in the Trash? There is no way back. What is open in this tab stays until you close it." });
            acties.replaceChildren(vraag, knop("Delete it all", "trash", (b) => wacht(b, async () => {
                const mis = await opslag.wis();
                if (mis) return void meld(mis);
                meld("Your VM data is deleted. You are a guest now.");
                el.focus({ preventScroll: true });
            })), knop("Keep it", "back", () => gewoon(true)));
            vraag.focus({ preventScroll: true });
        }
        gewoon(false);
        naar(h("p", { text: opslag.stand() === "aan" ? "The files and folders you make or change are saved with your Bucky account, and so are your settings. What is in the Trash counts too, and is deleted after 30 days."
            : "Saving is for players aged 16 or older, so nothing new is saved. What you saved before stays for 30 days." }), cijfers, acties);
    }
    function teken() {
        const stand = opslag.stand();
        if (stand !== "gast") tekenCijfers();
        if (stand === getekend) return;
        getekend = stand;
        if (stand === "gast") gast();
        else bewaart();
    }
    teken();
    return { el, stop: opslag.bij(teken) };
}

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
        const bewaren = maakBewaren(ctx);
        const el = h("div", { class: "os-settings", tabindex: "0", role: "group", "aria-label": "Settings" },
            blok("Appearance", uiterlijk.keuzes()),
            blok("Account",
                h("div", { class: "os-wieis" }, avatar(user), h("div", {}, h("strong", { text: user.username }), h("p", { class: "os-stiltekst", text: fromUsername(user.username) }), h("p", { class: "os-stiltekst", text: "Signed in with Discord" }))),
                h("p", { class: "os-stiltekst", text: "The lock screen hides your desktop. It does not sign you out. On a shared computer, sign out." }),
                h("div", { class: "os-acties" },
                    h("button", { type: "button", class: "os-knop", onclick: ctx.vergrendel }, icoon("lock"), h("span", { text: "Lock" })),
                    h("button", { type: "button", class: "os-knop", onclick: (e) => ctx.uitloggen(e.currentTarget) }, icoon("signout"), h("span", { text: "Sign out" })))),
            blok("Your workstation", bewaren.el),
            blok("What stays and what does not", ctx.status(),
                h("p", { text: "Open windows, and text you did not save in BuckyCode, are gone when you close this tab. Mail always stays." }),
                h("p", { class: "os-stiltekst", text: "Scripts run in their own sandbox. They cannot reach this page, your session or the internet." })),
            blok("Keyboard", h("dl", { class: "os-toetsen" }, TOETSEN.flatMap(([toets, wat]) => [h("dt", {}, h("kbd", { text: toets })), h("dd", { text: wat })]))),
            blok("About",
                h("p", { text: "This is the Bucky VM on a page of its own. The one in the arcade is still there, with the same mail and the same organization." }),
                h("p", {}, h("a", { href: "arcade.html#the-vm", text: "Open the arcade" })),
                // In een nieuw tabblad: een gast raakt anders alles kwijt wat hij in deze tab maakte.
                h("p", {}, h("a", { href: "privacy.html", target: "_blank", rel: "noopener", text: "Privacy policy" }))));
        return { el, stop: bewaren.stop };
    }
};
