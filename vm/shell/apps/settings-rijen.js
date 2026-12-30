/**
 * De rijen van Settings: bij elk id uit vm/settings/rijen.js de bediening. Een bouwer geeft { el, teken?, stop?, blok? }; `blok` zet de
 * bediening onder de tekst in plaats van ernaast. Alles wat een speler of de server levert gaat als tekst in de pagina, nooit als HTML.
 */
import { gatewayClient } from "../../core/gatewayClient.js";
import { fromUsername } from "../../core/mail/mailAddress.js";
import { segment, keuzelijst, schakel, schuif, stalen, kleurvlak } from "../../settings/bediening.js";
import { achtergrond } from "../../settings/toepassen.js";
import { TOETSEN } from "../../settings/rijen.js";
import { h, nieuwId, zetMaten } from "../dom.js";
import { icoon } from "../icons.js";
import { ONDER_16, maakKeuze } from "../keuze.js";
import { leesSessies } from "../session.js";
import { grootte, wanneer } from "../status.js";

const knop = (naam, ic, doe, meer = {}) => h("button", { type: "button", class: "os-knop", onclick: (e) => doe(e.currentTarget), ...meer }, ic && icoon(ic), h("span", { text: naam }));
const feiten = (paren) => h("dl", { class: "os-status" }, paren.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })]));
const stil = (tekst) => h("p", { class: "os-stiltekst", text: tekst });

/** Een bestand uit de browser zelf, zonder dat het langs een server gaat. */
function download(naam, tekst) {
    const adres = URL.createObjectURL(new Blob([tekst], { type: "application/json" }));
    const link = h("a", { href: adres, download: naam, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(adres), 10000);
}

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

function cijfers(opslag) {
    const el = h("dl", { class: "os-status" });
    const teken = () => {
        const g = opslag.gebruik();
        if (!g) return el.replaceChildren();
        const { nu, van } = g;
        return el.replaceChildren(h("dt", { text: "Files" }), h("dd", { text: `${nu.files} of ${van.files}` }), h("dt", { text: "Folders" }), h("dd", { text: `${nu.folders} of ${van.folders}` }),
            h("dt", { text: "Size" }), h("dd", { text: `${grootte(nu.bytes)} of ${van.bytes / 1024} KB` }));
    };
    return { el, teken };
}

/* ---------- Account ---------- */

/** Bewaren: voor een gast de keuze, en anders wat dat betekent. */
function bewaren({ opslag, kluis, uiterlijk, meld }, { ga }) {
    const el = h("div", { class: "os-bewaren", tabindex: "-1" });
    const naar = (...inhoud) => { el.replaceChildren(...inhoud.filter(Boolean)); };
    let getekend = null;

    async function gast() {
        naar(stil("Checking…"));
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
    function bewaart() {
        naar(h("p", { text: opslag.stand() === "aan" ? "The files and folders you make or change are saved with your Bucky account, and so are your settings. What is in the Trash counts too, and is deleted after 30 days."
            : "Saving is for players aged 16 or older, so nothing new is saved. What you saved before stays for 30 days." }),
        opslag.stand() === "aan" && stil("You are saving as a player aged 16 or older."),
        stil("Download or delete it under Network and privacy."), h("div", { class: "os-acties" }, knop("Your data", "browser", () => ga("network", "yourdata"))));
    }
    function teken() {
        const stand = opslag.stand();
        if (stand === getekend) return;
        getekend = stand;
        if (stand === "gast") gast();
        else bewaart();
    }
    return { el, teken, blok: true };
}

function profiel({ user, avatar, open }, { org }) {
    const lid = h("div", { class: "os-set-org" });
    const teken = () => {
        const o = org();
        if (o === undefined) return lid.replaceChildren(stil("Checking your organisation…"));
        if (o === null) return lid.replaceChildren(stil("Your organisation did not load."));
        if (!o.naam) return lid.replaceChildren(stil("Not in an organisation."));
        return lid.replaceChildren(stil(`Member of ${o.naam}. Your rank is in the Organization app.`), knop("Open Organization", "org", () => open("org")));
    };
    return {
        el: h("div", { class: "os-set-profiel" }, h("div", { class: "os-wieis" }, avatar(user, true), h("div", {}, h("strong", { text: user.username }), stil(fromUsername(user.username)), stil("Signed in with Discord"))), lid),
        teken,
        blok: true
    };
}

function computernaam(_ctx, { inst }) {
    const lijsten = inst.lijsten();
    const woorden = (naam) => lijsten[naam].map((x) => [x.id ?? x, x.name ?? x]);
    const delen = () => inst.waarde("account.device_name").split("-");
    const zet = (i, w) => {
        const nu = delen();
        nu[i] = w;
        inst.zet("account.device_name", nu.join("-"));
    };
    const eerste = keuzelijst({ naam: "Computer name, first word", opties: woorden("adjective"), lees: () => delen()[0], kies: (w) => zet(0, w) });
    const tweede = keuzelijst({ naam: "Computer name, second word", opties: woorden("noun"), lees: () => delen()[1], kies: (w) => zet(1, w) });
    const volledig = h("strong", { class: "os-set-naam" });
    return {
        el: h("div", { class: "os-set-woorden" }, eerste.el, tweede.el, volledig),
        teken: () => {
            eerste.teken();
            tweede.teken();
            volledig.textContent = inst.waarde("account.device_name");
        }
    };
}

const kaart = () => ({ ...schakel({ naam: "Show my workstation on my Discord profile card", lees: () => false, kies: () => {}, uit: true }) });
const vergrendelen = ({ vergrendel }) => ({ el: knop("Lock", "lock", vergrendel) });
const uitloggen = (ctx) => ({ el: knop("Sign out", "signout", (b) => ctx.uitloggen(b)) });

/* ---------- Personalisation ---------- */

function mini(wp) {
    return h("span", { class: "os-wp-mini", "data-wp": wp, "aria-hidden": "true" });
}

function wallpaper(_ctx, { inst }) {
    const bib = inst.lijsten().wallpaper;
    const hoeken = inst.lijsten().angle.map((x) => x.id ?? x);
    const ids = bib.map((x) => x.id);
    const nu = () => inst.waarde("personalisation.wallpaper");
    const zet = (w) => inst.zet("personalisation.wallpaper", w);

    const voorbeeld = h("div", { class: "os-wp-voorbeeld", "aria-hidden": "true" }, h("span", { class: "os-wp-venster" }), h("span", { class: "os-wp-balk" }));
    const tegels = stalen({ naam: "Background", items: bib, lees: () => achtergrond(nu(), ids).wp, kies: zet, beeld: (i) => mini(i.id), klasse: "is-wp", metNaam: true });

    const enkel = h("input", { type: "color", class: "os-kleur", "aria-label": "Own colour", onchange: () => zet(`c:${enkel.value}`) });
    const a = h("input", { type: "color", class: "os-kleur", "aria-label": "Gradient, first colour" });
    const b = h("input", { type: "color", class: "os-kleur", "aria-label": "Gradient, second colour" });
    const hoek = h("select", { class: "os-keus", "aria-label": "Gradient angle" }, hoeken.map((g) => h("option", { value: g, text: `${g}°` })));
    const verloop = () => zet(`g:${a.value},${b.value},${hoek.value}`);
    for (const el of [a, b, hoek]) el.addEventListener("change", verloop);

    function teken() {
        const staat = achtergrond(nu(), ids);
        tegels.teken();
        const eigen = staat.wp === "eigen";
        voorbeeld.dataset.wp = staat.wp;
        for (const [naam, waarde] of Object.entries({ "--wp-a": staat.a, "--wp-b": staat.b, "--wp-hoek": staat.hoek })) voorbeeld.style.setProperty(naam, waarde || "");
        enkel.value = (eigen && staat.a === staat.b ? staat.a : "#1F6FEB").toLowerCase();
        a.value = (eigen ? staat.a : "#DA0A1F").toLowerCase();
        b.value = (eigen ? staat.b : "#1A090C").toLowerCase();
        hoek.value = eigen ? String(parseInt(staat.hoek, 10)) : "135";
    }
    return {
        el: h("div", { class: "os-set-achtergrond" }, voorbeeld, tegels.el,
            h("div", { class: "os-set-eigen" }, h("label", {}, h("span", { text: "Own colour" }), enkel),
                h("fieldset", {}, h("legend", { text: "Two colours" }), h("span", { class: "os-set-kleuren" }, a, b, hoek)))),
        teken,
        blok: true
    };
}

function thema({ uiterlijk }) {
    const groep = uiterlijk.themaKeuze();
    groep.classList.add("is-zonder-kop");
    groep.dataset.n = "3";
    return { el: groep };
}

function accentkleur(_ctx, { inst }) {
    const s = stalen({ naam: "Accent colour", items: inst.lijsten().accent, lees: () => inst.waarde("personalisation.accent"), kies: (w) => inst.zet("personalisation.accent", w), beeld: (i) => kleurvlak(i.hex), klasse: "is-accent" });
    return { ...s, blok: true };
}

const orgkleur = () => schakel({ naam: "Use my organisation colour", lees: () => false, kies: () => {}, uit: true });

const keuze = (sleutel, naam, opties) => (_ctx, { inst }) => segment({ naam, opties, lees: () => inst.waarde(sleutel), kies: (w) => inst.zet(sleutel, w) });
const aanUit = (sleutel, naam) => (_ctx, { inst }) => schakel({ naam, lees: () => inst.waarde(sleutel), kies: (w) => inst.zet(sleutel, w) });
const schuiver = (sleutel, naam, stap) => (_ctx, { inst }) => {
    const { min, max } = inst.regel(sleutel).range;
    return { ...schuif({ naam, min, max, stap, toon: (v) => `${v}%`, lees: () => inst.waarde(sleutel), kies: (w) => inst.zet(sleutel, w) }) };
};
const lijstkeuze = (sleutel, naam, opties) => (_ctx, { inst }) => keuzelijst({ naam, opties, lees: () => inst.waarde(sleutel), kies: (w) => inst.zet(sleutel, w) });

/* ---------- Display ---------- */

function effecten({ uiterlijk }) {
    const id = nieuwId("os-set-effect");
    const apparaat = h("p", { id, class: "os-stiltekst" });
    const s = uiterlijk.effectenSchakel(id, true);
    const teken = () => {
        apparaat.textContent = uiterlijk.vanApparaat() ? "Your device already asks for less motion. Choose Full under Motion to override it." : "";
        apparaat.hidden = !apparaat.textContent;
    };
    return { el: h("div", { class: "os-set-effect" }, s, apparaat), teken };
}

/* ---------- System ---------- */

function overDeze({ user, schil }, { inst }) {
    const el = h("div", {});
    const namen = { pocket: "Phone", tablet: "Tablet", desktop: "Desktop" };
    const teken = () => el.replaceChildren(feiten([["Name", inst.klaar() ? inst.waarde("account.device_name") : "bucky-vm"], ["System", "Bucky VM"], ["Signed in as", user.username], ["Screen", namen[schil()]]]));
    return { el, teken, blok: true };
}

function opslagrij(ctx) {
    const gebruik = cijfers(ctx.opslag);
    const teken = () => {
        gebruik.el.hidden = ctx.opslag.stand() === "gast";
        if (!gebruik.el.hidden) gebruik.teken();
    };
    // Het statusblok een keer: het houdt zichzelf bij, en vraagt de server alleen bij het openen van de pagina.
    return { el: h("div", { class: "os-set-stapel" }, ctx.status(), gebruik.el, stil("Open windows, and text you did not save in BuckyCode, are gone when you close this tab. Mail always stays.")), teken, blok: true };
}

const tijdzone = (_ctx, { inst }) => {
    const opties = inst.lijsten().timezone.map((x) => [x.id ?? x, (x.id ?? x) === "auto" ? "Same as this computer" : (x.name ?? x.id ?? x)]);
    return keuzelijst({ naam: "Time zone", opties, lees: () => inst.waarde("system.timezone"), kies: (w) => inst.zet("system.timezone", w) });
};
const taal = () => ({ el: h("p", { class: "os-set-vast", text: "English" }) });
const sneltoetsen = () => ({ el: h("dl", { class: "os-toetsen" }, TOETSEN.flatMap(([toets, wat]) => [h("dt", {}, h("kbd", { text: toets })), h("dd", { text: wat })])), blok: true });

/* ---------- Apps and software ---------- */

function geinstalleerd({ apps }) {
    const staat = (a) => (a.staat === "offline" ? "Offline" : a.staat === "soon" ? "Soon" : "Installed");
    return {
        el: h("ul", { class: "os-set-apps" }, apps().map((a) => h("li", {}, icoon(a.icoon), h("div", {}, h("strong", { text: a.naam }), stil(a.uitleg || "")), h("span", { class: "os-merkje", text: staat(a) })))),
        blok: true
    };
}

/* ---------- Network and privacy ---------- */

const netwerk = () => ({
    el: h("div", { class: "os-set-stapel" }, feiten([["This computer", "192.0.2.23"], ["Router", "192.0.2.1"], ["Name server", "198.51.100.53"], ["Outside address", "203.0.113.7"], ["Network", "bucky.example"]])),
    blok: true
});

const bewaard = (_ctx, { ga }) => ({
    el: h("div", { class: "os-set-stapel" },
        h("ul", { class: "os-set-zinnen" },
            h("li", { text: "As a guest: nothing. Your files and settings are gone when you close this tab." }),
            h("li", { text: "With Save my workstation: your files, folders, Trash and settings, with your Bucky account." }),
            h("li", { text: "Choices for this device, such as brightness, text size, where your windows are and which apps show banners, stay in this browser." }),
            h("li", { text: "Mail and your organisation are part of Bucky, not of this VM." })),
        stil("Scripts run in their own sandbox. They cannot reach this page, your session or the internet."),
        h("p", {}, h("a", { href: "privacy.html", target: "_blank", rel: "noopener", text: "Read the privacy policy" })),
        h("div", { class: "os-acties" }, knop("Open Account", "person", () => ga("account", "saving")))),
    blok: true
});

function gegevens({ opslag, kluis, meld, zeg, herstelExtra }, { inst, herstelbaar }) {
    const el = h("div", { class: "os-bewaren", tabindex: "-1" });
    const acties = h("div", { class: "os-acties" });
    const tabel = cijfers(opslag);
    // Zonder register valt er niets terug te zetten.
    const reset = () => inst.klaar() && knop("Reset desktop settings", "undo", () => {
        inst.herstel(herstelbaar());
        if (herstelExtra) herstelExtra();
        meld("Your desktop settings are back to the defaults.");
    });
    let getekend = null;

    function gewoon(focus) {
        const weg = knop("Delete my VM data", "trash", zeker);
        acties.replaceChildren(knop("Download my VM data", "download", (b) => wacht(b, async () => {
            const alles = await opslag.exporteer();
            if (typeof alles === "string") meld(alles, null, true);
            else download("bucky-vm-data.json", JSON.stringify(alles, null, 2));
        })), ...[reset()].filter(Boolean), weg);
        if (focus) weg.focus({ preventScroll: true });
    }
    function zeker() {
        const vraag = h("p", { tabindex: "-1", text: "Delete every file, folder and setting that Bucky keeps for your VM, and what is in the Trash? There is no way back. What is open in this tab stays until you close it." });
        acties.replaceChildren(vraag, knop("Delete it all", "trash", (b) => wacht(b, async () => {
            const mis = await opslag.wis();
            if (mis) return void meld(mis, null, true);
            meld("Your VM data is deleted. You are a guest now.");
            el.focus({ preventScroll: true });
        })), knop("Keep it", "back", () => gewoon(true)));
        vraag.focus({ preventScroll: true });
    }
    /** Wie bij een storing als gast naar binnen ging, kan wel iets bewaard hebben. Dus eerst vragen, en zonder antwoord niets beweren. */
    async function gast(opnieuw) {
        const bezig = stil("Checking…");
        acties.replaceChildren(...[reset()].filter(Boolean));
        el.replaceChildren(bezig, acties);
        if (opnieuw) el.focus({ preventScroll: true });
        const nu = await kluis.keuze();
        if (opslag.stand() !== "gast" || bezig.parentNode !== el) return;
        if (!nu) acties.prepend(knop("Try again", "reload", () => gast(true)));
        bezig.replaceWith(h("p", { text: !nu ? "Could not check what Bucky keeps for your VM."
            : nu.saving ? "Bucky keeps a saved workstation for you, but this tab does not use it. Reload the page to open, download or delete it. What you made in this tab is gone when you reload."
                : "You are a guest, so Bucky keeps nothing of your VM." }));
    }
    function teken() {
        const stand = opslag.stand();
        tabel.el.hidden = stand === "gast";
        if (stand !== "gast") tabel.teken();
        if (stand === getekend) return;
        getekend = stand;
        if (stand === "gast") {
            gast();
        } else {
            el.replaceChildren(tabel.el, acties);
            gewoon(false);
        }
    }
    return { el, teken, blok: true };
}

/* ---------- Security ---------- */

const APPNAAM = { web: "Website", app: "Bucky app", vm: "Bucky VM" };

function sessies(ctx) {
    const el = h("div", { class: "os-set-stapel", tabindex: "-1" });
    const acties = h("div", { class: "os-acties" });
    const uit = () => {
        acties.replaceChildren(knop("Sign out everywhere", "signout", zeker));
    };
    function zeker() {
        const vraag = h("p", { tabindex: "-1", text: "Sign out on every browser and device, including this one?" });
        acties.replaceChildren(vraag, knop("Sign out everywhere", "signout", (b) => ctx.uitloggenOveral(b)), knop("Cancel", "back", () => {
            uit();
            acties.querySelector("button").focus({ preventScroll: true });
        }));
        vraag.focus({ preventScroll: true });
    }
    async function laad() {
        el.replaceChildren(stil("Checking…"));
        const lijst = await leesSessies();
        if (!el.isConnected) return;
        if (!lijst) return void el.replaceChildren(h("p", { text: "The list did not load." }), h("div", { class: "os-acties" }, knop("Try again", "reload", laad)));
        uit();
        el.replaceChildren(h("ul", { class: "os-set-sessies" }, lijst.map((s) => h("li", {}, icoon("system"), h("div", {},
            h("strong", { text: s.device || APPNAAM[s.client] || "Unknown device" }),
            stil(`${APPNAAM[s.client] || "Bucky"}${s.last_seen_at ? `, last seen ${wanneer(s.last_seen_at)}` : ""}`)),
        s.current ? h("span", { class: "os-merkje", text: "This session" }) : null))), acties);
    }
    queueMicrotask(laad);
    return { el, blok: true };
}

/* ---------- Tasks ---------- */

const taken = () => ({ el: h("p", { class: "os-leeg", text: "There are no scheduled tasks yet. They arrive in a later update." }), blok: true });

/* ---------- About and help ---------- */

const nieuws = () => ({
    el: h("ul", { class: "os-set-zinnen" },
        h("li", { text: "Settings: background, colours, brightness, size, motion and more." }),
        h("li", { text: "Trash in Files: deleted files stay 30 days, and Undo works." }),
        h("li", { text: "Mail: answer, forward, search and attach files." }),
        h("li", { text: "Save my workstation keeps your files and settings, if you choose to." })),
    blok: true
});

const HULP = [
    ["Where are my files?", "As a guest they are gone when you close the tab. Turn on Save my workstation under Account to keep them."],
    ["Can others see my VM?", "No. Your files are only shown to you. Do not put real passwords in them."],
    ["How do I get a deleted file back?", "Open Files, choose Trash, and pick Restore. Files stay there for 30 days."],
    ["The screen is too small or too large", "Use Display: scale, or Personalisation: text size."],
    ["How do I sign out?", "Settings, Account, Sign out. On a shared computer, always sign out."]
];

const hulp = () => ({ el: h("div", { class: "os-set-hulp" }, HULP.map(([vraag, antwoord]) => h("details", {}, h("summary", { text: vraag }), h("p", { text: antwoord })))), blok: true });

const toetsenbord = (_ctx, { ga }) => ({
    el: h("div", { class: "os-set-stapel" },
        h("p", { text: "Tab moves between controls, arrow keys move within lists and choices, Esc closes what is open. The search field takes / and Ctrl + K." }),
        h("div", { class: "os-acties" }, knop("All keyboard shortcuts", "list", () => ga("system", "shortcuts")))),
    blok: true
});

const meer = () => ({
    el: h("div", { class: "os-set-stapel" },
        h("p", { text: "This is the Bucky VM on a page of its own. The one in the arcade is still there, with the same mail and the same organization." }),
        h("p", {}, h("a", { href: "arcade.html#the-vm", text: "Open the arcade" })),
        // In een nieuw tabblad: een gast raakt anders alles kwijt wat hij in deze tab maakte.
        h("p", {}, h("a", { href: "privacy.html", target: "_blank", rel: "noopener", text: "Privacy policy" }))),
    blok: true
});

export const BOUWERS = {
    profile: profiel,
    computer: computernaam,
    card: kaart,
    saving: bewaren,
    lock: vergrendelen,
    signout: uitloggen,
    wallpaper,
    mode: thema,
    accent: accentkleur,
    orgaccent: orgkleur,
    textsize: keuze("personalisation.text_size", "Text size", [["s", "Small"], ["m", "Medium"], ["l", "Large"]]),
    windowstyle: keuze("personalisation.window_style", "Window style", [["glass", "Glass"], ["solid", "Solid"]]),
    barpos: keuze("personalisation.taskbar_pos", "Taskbar position", [["bottom", "Bottom"], ["top", "Top"]]),
    baralign: keuze("personalisation.taskbar_align", "Taskbar alignment", [["left", "Left"], ["center", "Centre"]]),
    brightness: schuiver("display.brightness", "Brightness", 1),
    night: aanUit("display.night", "Night mode"),
    nightstrength: schuiver("display.night_strength", "Night mode strength", 5),
    scale: lijstkeuze("display.scale", "Scale", [["90", "90%"], ["100", "100%"], ["110", "110%"], ["125", "125%"]]),
    contrast: keuze("display.contrast", "Contrast", [["standard", "Standard"], ["high", "High"]]),
    effects: effecten,
    motion: keuze("display.motion", "Motion", [["system", "Auto"], ["reduce", "Reduced"], ["full", "Full"]]),
    aboutvm: overDeze,
    storage: opslagrij,
    banners: aanUit("system.notif_banners", "Banners"),
    bannertime: keuze("system.banner_time", "Banner time", [["5", "5 seconds"], ["10", "10 seconds"], ["0", "Until closed"]]),
    language: taal,
    timezone: tijdzone,
    shortcuts: sneltoetsen,
    installed: geinstalleerd,
    assoctxt: keuze("apps.assoc_txt", "Text files open with", [["buckycode", "BuckyCode"], ["files", "Files"]]),
    assocpy: keuze("apps.assoc_py", "Scripts open with", [["buckycode", "BuckyCode"], ["files", "Files"]]),
    assocmd: keuze("apps.assoc_md", "Markdown opens with", [["buckycode", "BuckyCode"], ["files", "Files"]]),
    simnet: netwerk,
    keeps: bewaard,
    yourdata: gegevens,
    sessions: sessies,
    idle: keuze("security.idle_lock", "Lock automatically", [["off", "Never"], ["5", "5 minutes"], ["15", "15 minutes"]]),
    tasks: taken,
    new: nieuws,
    help: hulp,
    keys: toetsenbord,
    links: meer
};

/** Rijen die zonder het register niets te tonen hebben. */
export const ZONDER_REGISTER = new Set(["profile", "saving", "lock", "signout", "mode", "effects", "aboutvm", "storage", "language", "shortcuts", "installed", "simnet", "keeps", "yourdata", "sessions", "tasks", "new", "help", "keys", "links"]);

/** Voor het profiel en de organisatiekleur: null als het niet lukte, { naam: null } als je nergens bij zit. */
export async function haalOrg() {
    const r = await gatewayClient.fetchMyOrganization().catch(() => null);
    if (!r || !r.ok || !r.data) return null;
    if (r.data.unaffiliated) return { naam: null };
    // Dit is de openbare kaart van de organisatie: je rang staat er niet in.
    return r.data.item && typeof r.data.item.name === "string" ? { naam: r.data.item.name } : null;
}
