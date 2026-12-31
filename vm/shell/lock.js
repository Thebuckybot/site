/**
 * Het lockscherm. Vier standen: uitgelogd, welkom (ingelogd, nog niet binnen), op slot, en geen antwoord van de server.
 *
 * Het is geen beveiliging en dat staat er ook: wie de tab heeft, heeft de sessie. Er is geen invoerveld en dus ook niets dat op
 * een wachtwoord lijkt; inloggen gebeurt bij Discord, via de login die de site al had.
 */
import { h, naarSiteLink } from "./dom.js";
import { icoon } from "./icons.js";
import { ONDER_16, maakKeuze } from "./keuze.js";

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

/**
 * `keuze` is wat de server over bewaren zei (`null`: geen antwoord). `bewaarde` gaat over de sessie die net afliep: "alles" staat bij
 * Bucky, "bijna" als de laatste wijziging niet meer weg kon, en leeg voor een gast.
 * `onBinnen(knop, hoe, age16)` gaat voor het eerst naar binnen: "gast", "bewaar" of "open" (main.js, naarBinnen).
 * `naarSite` en `onTerug(link)`: linksboven staat in elke stand de weg terug naar de site (dom.js, naarSiteLink). Bovenaan, zodat
 * hij ook op een telefoon meteen te zien is en niet onder een lange keuzekaart.
 */
export function maakLock({ stand, user, klok, keuze, bewaarde, login: adres, onOpen, onBinnen, onUit, naarSite, onTerug }) {
    const hoofd = [];
    let doel;
    const knop = (tekst, bij, ic) => {
        const b = h("button", { type: "button", class: "os-primary", onclick: () => bij(b) }, ic && icoon(ic), h("span", { text: tekst }));
        doel = b;
        return b;
    };
    const stil = (tekst, bij) => h("button", { type: "button", class: "os-stil", onclick: (e) => bij(e.currentTarget) }, h("span", { text: tekst }));
    const uit = () => stil("Sign out", (b) => onUit(b));
    const login = () => {
        doel = h("a", { class: "os-primary", href: adres }, h("span", { text: "Sign in with Discord" }), icoon("forward"));
        return doel;
    };
    const cosmetisch = () => h("p", { class: "os-klein", text: "Lock screen hides your desktop. It does not sign you out." });

    if (stand === "uit" || stand === "verlopen") {
        const om = stand === "verlopen";
        hoofd.push(merk(), h("h1", { text: om ? "Your session ended" : "Your workstation is ready" }),
            h("p", { text: !om ? "It just needs to know it is you." : bewaarde ? `Sign in again to continue. Your saved files are still there${bewaarde === "bijna" ? ", but your last change is not" : ""}.` : "Sign in again to continue. Unsaved work from before is gone." }),
            login(), h("p", { class: "os-klein", text: "Bucky never sees your Discord password." }));
    } else if (stand === "stil") {
        hoofd.push(merk(), h("h1", { text: "Bucky is not answering" }),
            h("p", { text: "You may still be signed in. We could not check, so nothing was closed. Give it a minute." }), knop("Try again", onOpen));
    } else if (stand === "slot") {
        hoofd.push(avatar(user, true), h("h1", { text: user.username }), h("p", { text: "Locked. Your windows are where you left them." }),
            knop("Unlock", onOpen, "lock"), uit(), cosmetisch());
    } else {
        const kop = h("h1", { tabindex: "-1", text: "Welcome back" });
        const klein = (tekst) => h("p", { class: "os-klein", text: tekst });
        hoofd.push(avatar(user, true), kop, h("p", { class: "os-wie", text: user.username }));
        if (!keuze) {
            hoofd.push(h("p", { text: "Bucky is not answering about your saved files. Try again, or go in as a guest: everything works, but nothing you make is saved." }),
                knop("Try again", (b) => onBinnen(b, "open")), stil("Use as guest", (b) => onBinnen(b, "gast")));
        } else if (keuze.saving) {
            hoofd.push(knop("Enter workstation", (b) => onBinnen(b, "open")), klein(keuze.can_save ? "Your files are saved with your Bucky account."
                : "Saving is for players aged 16 or older, so nothing new is saved. What you saved before stays for 30 days. You can download it in Settings."));
        } else if (keuze.age_answered && !keuze.can_save) {
            hoofd.push(knop("Enter workstation", (b) => onBinnen(b, "gast")), klein(ONDER_16));
        } else {
            // Geen van de twee knoppen krijgt de focus: dan zou een druk op Enter al een keuze zijn.
            hoofd.push(maakKeuze({ gevraagd: !keuze.age_answered, bewaar: (b, age16) => onBinnen(b, "bewaar", age16), gast: (b) => onBinnen(b, "gast") }));
            doel = kop;
        }
        hoofd.push(doel === kop ? h("div", { class: "os-lock-voet" }, h("a", { class: "os-stil", href: "privacy.html", text: "Privacy policy" }), uit()) : uit());
    }
    const el = h("main", { class: "os-lock", "data-slot": stand },
        naarSiteLink(naarSite, onTerug, "os-stil os-op-beeld os-lock-terug", icoon),
        h("div", { class: "os-lock-klok os-op-beeld" }, klok.tijd(), klok.datum()),
        h("div", { class: "os-lock-kaart" }, ...hoofd));
    return {
        el,
        focus: () => doel.focus({ preventScroll: true }),
        /** Er loopt een vraag aan de server: alleen de knop die hem stelde blijft over. `null` zet alles weer aan. */
        wacht(knop) { for (const b of el.querySelectorAll("button")) b.disabled = Boolean(knop) && b !== knop; }
    };
}
