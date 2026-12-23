/**
 * Het lockscherm. Vier standen: uitgelogd, welkom (ingelogd, nog niet binnen), op slot, en geen antwoord van de server.
 *
 * Het is geen beveiliging en dat staat er ook: wie de tab heeft, heeft de sessie. Er is geen invoerveld en dus ook niets dat op
 * een wachtwoord lijkt; inloggen gebeurt bij Discord, via de login die de site al had.
 */
import { h } from "./dom.js";
import { icoon } from "./icons.js";

/** Een rond vakje met de avatar, of de eerste letter als er geen (bruikbare) avatar is. */
export function avatar(user, groot) {
    const letter = (Array.from(user.username.trim())[0] || "?").toUpperCase();
    const vak = h("span", { class: groot ? "os-avatar is-groot" : "os-avatar", "aria-hidden": "true" });
    if (!user.avatar) {
        vak.textContent = letter;
        return vak;
    }
    const beeld = h("img", { src: user.avatar, alt: "", width: "128", height: "128", referrerpolicy: "no-referrer", decoding: "async" });
    beeld.addEventListener("error", () => { vak.textContent = letter; });
    vak.append(beeld);
    return vak;
}

const merk = () => h("img", { class: "os-merk", src: new URL("../../v2/img/bucky-mark-96.webp", import.meta.url).href, alt: "", width: "56", height: "56" });

export function maakLock({ stand, user, klok, login: adres, onOpen, onUit }) {
    const hoofd = [];
    let doel;
    const knop = (tekst, bij, ic) => {
        const b = h("button", { type: "button", class: "os-primary", onclick: () => bij(b) }, ic && icoon(ic), h("span", { text: tekst }));
        doel = b;
        return b;
    };
    const uit = () => h("button", { type: "button", class: "os-stil", onclick: (e) => onUit(e.currentTarget) }, h("span", { text: "Sign out" }));
    const login = () => {
        doel = h("a", { class: "os-primary", href: adres }, h("span", { text: "Sign in with Discord" }), icoon("forward"));
        return doel;
    };
    const cosmetisch = () => h("p", { class: "os-klein", text: "Lock screen hides your desktop. It does not sign you out." });

    if (stand === "uit" || stand === "verlopen") {
        const om = stand === "verlopen";
        hoofd.push(merk(), h("h1", { text: om ? "Your session ended" : "Your workstation is ready" }),
            h("p", { text: om ? "Sign in again to continue. Unsaved work from before is gone." : "It just needs to know it is you." }),
            login(), h("p", { class: "os-klein", text: "Bucky never sees your Discord password." }));
    } else if (stand === "stil") {
        hoofd.push(merk(), h("h1", { text: "Bucky is not answering" }),
            h("p", { text: "You may still be signed in. We could not check, so nothing was closed. Give it a minute." }), knop("Try again", onOpen));
    } else if (stand === "slot") {
        hoofd.push(avatar(user, true), h("h1", { text: user.username }), h("p", { text: "Locked. Your windows are where you left them." }),
            knop("Unlock", onOpen, "lock"), uit(), cosmetisch());
    } else {
        hoofd.push(avatar(user, true), h("h1", { text: "Welcome back" }), h("p", { class: "os-wie", text: user.username }),
            knop("Enter workstation", onOpen), uit(),
            h("p", { class: "os-klein", text: "Files you make here are not saved yet. Close the tab and they are gone. Mail stays." }));
    }
    const el = h("main", { class: "os-lock", "data-slot": stand },
        h("div", { class: "os-lock-klok os-op-beeld" }, klok.tijd(), klok.datum()),
        h("div", { class: "os-lock-kaart" }, ...hoofd));
    return {
        el,
        focus: () => doel.focus({ preventScroll: true }),
        /** Er loopt een vraag aan de server: alleen de knop die hem stelde blijft over. `null` zet alles weer aan. */
        wacht(knop) { for (const b of el.querySelectorAll("button")) b.disabled = Boolean(knop) && b !== knop; }
    };
}
