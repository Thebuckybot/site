/* buckybot.app: the group "Your Bucky VM" and the data buttons of profile.html (design S-4, 33.4).
   The same routes as the VM itself, the same register check (vm/settings/register.js) and the same question before the first
   save (vm/shell/keuze.js): this page validates nothing of its own. Device settings stay in the VM; they are only added to the
   download. */
import { h } from "../../vm/shell/dom.js";
import { ONDER_16, maakKeuze } from "../../vm/shell/keuze.js";
import { maakRegister } from "../../vm/settings/register.js";
import { vraag, zin } from "./profile-api.js";
import { toast } from "./v3-componenten.js";

/** The text of the question in vm/shell/keuze.js. tests/test_mijn_profiel.py keeps it equal to the VM's. */
export const TEKSTVERSIE = "2026-12-29";
const APPARAAT = "bucky.vm.device.v1";
const KLEUR = /^#[0-9A-Fa-f]{6}$/;
const MODUS = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];

function apparaat() {
    try {
        const { s } = JSON.parse(window.localStorage.getItem(APPARAAT));
        return s && typeof s === "object" ? s : {};
    } catch (_e) {
        return {};
    }
}

function bewaarBestand(naam, data) {
    const adres = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = h("a", { href: adres, download: naam, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(adres), 10000);
}

export function maakVm({ features, user, uitgelogd, bevestig, opKort = () => {} }) {
    const inhoud = document.querySelector("[data-vm-inhoud]");
    const blokken = [...document.querySelectorAll("[data-gegevens]")];
    let gevraagd = false;
    /** The answer of GET storage. */
    let opslag = null;

    async function api(pad, opties) {
        const r = await vraag(`/api/vm/${pad}?user_id=${encodeURIComponent(user.id)}`, opties);
        if (r.status === 401) uitgelogd();
        // Another tab signed in as someone else: the server's sentence names a field nobody sees.
        if (r.status === 400 && /can only point to you/.test(r.body.error)) r.body.error = "You are signed in as someone else. Reload the page.";
        return r;
    }

    const wacht = () => h("p", { class: "mp-klein", role: "status", text: "Loading…" });

    function mislukt(tekst, opnieuw) {
        inhoud.replaceChildren(h("div", { role: "alert" }, h("div", { class: "ui-error" }, h("p", { text: tekst }),
            h("button", { type: "button", class: "btn btn--page btn-line", onclick: opnieuw }, "Retry"))));
    }

    /** A button that waits for the server: no second press while it runs. */
    async function bezig(knop, doe) {
        if (knop.getAttribute("aria-busy") === "true") return;
        knop.setAttribute("aria-busy", "true");
        try {
            await doe();
        } finally {
            knop.removeAttribute("aria-busy");
        }
    }

    /** The button that was pressed is gone after a redraw: put the keyboard on the heading of its block. */
    function opKop(kop) {
        kop.tabIndex = -1;
        kop.focus();
    }

    /* ---- the buttons for your data ------------------------------------------------------------------------------ */
    async function download() {
        const r = await api("storage/export");
        if (r.status === 401) return;
        if (!r.ok) return void toast(zin(r), { error: true });
        bewaarBestand("bucky-vm-data.json", { ...r.body, this_device: apparaat() });
    }

    async function wis(blok) {
        const ja = await bevestig({
            titel: "Delete your VM data?",
            tekst: "Delete every file, folder and setting that Bucky keeps for your VM, and what is in the Trash? There is no way back.",
            ja: "Delete it all",
            nee: "Keep it",
        });
        if (!ja) return;
        const r = await api("storage", { methode: "DELETE" });
        if (r.status === 401) return;
        if (!r.ok) return void toast(zin(r), { error: true });
        // K3: the settings of this device go too, as the VM itself does. First a word for an open VM tab, which hears from the
        // browser what changes here (vm/shell/opslag.js): without it that tab would put its own settings back.
        try {
            window.localStorage.setItem(APPARAAT, JSON.stringify({ v: 1, s: {}, gewist: String(Date.now()) }));
            window.localStorage.removeItem(APPARAAT);
        } catch (_e) { /* no storage: nothing to clear */ }
        toast("Your VM data is deleted.");
        await laad();
        opKop(blok.querySelector("h3"));
    }

    function tekenGegevens() {
        for (const blok of blokken) {
            const kop = h("h3", { class: "ui-h3", text: "Your VM data" });
            if (features.vm_pagina !== true) {
                blok.replaceChildren(kop, h("p", { class: "mp-klein", text: "The VM is not open yet, so there is nothing to download or delete." }));
            } else if (!opslag) {
                blok.replaceChildren(kop, h("p", { class: "mp-klein", text: "Could not check what Bucky keeps for your VM." }),
                    h("button", { type: "button", class: "btn btn--page btn-line", onclick: (e) => bezig(e.currentTarget, laad) }, "Retry"));
            } else if (!opslag.saving) {
                blok.replaceChildren(kop, h("p", { class: "mp-klein", text: "Bucky keeps nothing for your VM right now." }));
            } else {
                blok.replaceChildren(kop, h("div", { class: "ui-row" },
                    h("button", { type: "button", class: "btn btn--page btn-line", onclick: (e) => bezig(e.currentTarget, download) }, "Download my VM data"),
                    h("button", { type: "button", class: "btn btn--page btn-line", onclick: (e) => bezig(e.currentTarget, () => wis(blok)) }, "Delete my VM data")));
            }
        }
    }

    /* ---- the settings form -------------------------------------------------------------------------------------- */
    function keuzelijst(id, label, opties, nu) {
        const select = h("select", { class: "ui-select", id }, opties.map(([waarde, tekst]) => h("option", { value: waarde, text: tekst })));
        select.value = nu;
        return { select, veld: h("div", { class: "ui-field" }, h("label", { class: "ui-label", for: id, text: label }), select) };
    }

    function rondjes(naam, legende, opties, nu) {
        const groep = h("fieldset", { class: "mp-groep" }, h("legend", { class: "ui-label", text: legende }),
            h("div", { class: "mp-keuzes" }, opties.map(([waarde, tekst, kleur]) => {
                const stip = kleur && KLEUR.test(kleur) ? h("i", { class: "mp-stip", "aria-hidden": "true" }) : null;
                if (stip) stip.style.setProperty("--sw", kleur);
                return h("label", { class: "mp-radio" }, h("input", { type: "radio", name: naam, value: waarde, checked: waarde === nu }), stip, h("span", { text: tekst }));
            })));
        return { groep, waarde: () => (groep.querySelector("input:checked") || {}).value };
    }

    function vorm(data, s) {
        const register = maakRegister(data);
        const nu = (sleutel) => s[sleutel] ?? register.van(sleutel).default;
        const lijst = (naam) => data.lists[naam] || [];
        /** The line shown while the group is closed: "Night sky, Red, quiet-otter". */
        const kort = () => {
            const van = (naam, id) => (lijst(naam).find((x) => x.id === id) || {}).name;
            opKort([van("wallpaper", nu("personalisation.wallpaper")) || "Own background",
                    van("accent", nu("personalisation.accent")), nu("account.device_name")].filter(Boolean).join(", "));
        };
        kort();

        const achtergronden = lijst("wallpaper").map((w) => [w.id, w.name]);
        const huidig = nu("personalisation.wallpaper");
        if (!achtergronden.some(([id]) => id === huidig)) achtergronden.push([huidig, "Your own colour (set in the VM)"]);
        const achtergrond = keuzelijst("mp-achtergrond", "Background", achtergronden, huidig);
        const modus = rondjes("modus", "Appearance", MODUS, nu("personalisation.mode"));
        const accent = rondjes("accent", "Accent colour", lijst("accent").map((a) => [a.id, a.name, a.hex]), nu("personalisation.accent"));

        const [eerste, tweede] = String(nu("account.device_name")).split("-");
        const woorden = (naam) => lijst(naam).map((w) => [w, w]);
        const een = keuzelijst("mp-woord-1", "First word", woorden("adjective"), eerste);
        const twee = keuzelijst("mp-woord-2", "Second word", woorden("noun"), tweede);
        const naam = () => `${een.select.value}-${twee.select.value}`;
        const voorbeeld = h("strong", { text: naam() });
        for (const k of [een, twee]) k.select.addEventListener("change", () => { voorbeeld.textContent = naam(); });
        const computer = h("fieldset", { class: "mp-groep" }, h("legend", { class: "ui-label", text: "Computer name" }),
            h("div", { class: "mp-twee" }, een.veld, twee.veld), h("p", { class: "mp-klein" }, "Your computer is called ", voorbeeld, "."));

        const fout = h("p", { class: "ui-field-error", role: "alert" });
        const opslaan = h("button", { type: "submit", class: "btn btn--page btn-red" }, "Save VM settings");

        async function bewaar() {
            const gekozen = {
                "personalisation.wallpaper": achtergrond.select.value,
                "personalisation.mode": modus.waarde(),
                "personalisation.accent": accent.waarde(),
                "account.device_name": naam(),
            };
            const set = {};
            for (const [sleutel, waarde] of Object.entries(gekozen)) {
                if (waarde === undefined || waarde === nu(sleutel)) continue;
                const goed = register.controleer(sleutel, waarde);
                if (goed === undefined) return void (fout.textContent = "That value is not possible for this setting.");
                set[sleutel] = goed;
            }
            fout.textContent = "";
            if (!Object.keys(set).length) return void toast("Nothing to save.");
            const r = await api("settings", { methode: "PATCH", lichaam: { set } });
            if (r.status === 401) return;
            if (!r.ok) return void (fout.textContent = zin(r));
            s = r.body.s || s;
            kort();
            toast("Saved.");
        }

        async function herstel() {
            if (!Object.keys(s).length) return void toast("Everything is already standard.");
            const ja = await bevestig({
                titel: "Reset your VM settings?",
                tekst: "All your VM settings go back to standard, also the ones you set in the VM itself. Your files stay, and so do the settings that belong to one device.",
                ja: "Reset settings",
                nee: "Cancel",
            });
            if (!ja) return;
            const r = await api("settings", { methode: "PATCH", lichaam: { unset: Object.keys(s) } });
            if (r.status === 401) return;
            if (!r.ok) return void (fout.textContent = zin(r));
            toast("Your settings are standard again.");
            vorm(data, r.body.s || {});
            opKop(document.getElementById("h-vm"));
        }

        const formulier = h("form", { class: "mp-vorm", novalidate: true }, achtergrond.veld, modus.groep, accent.groep, computer, fout,
            h("div", { class: "ui-row" }, opslaan,
                h("button", { type: "button", class: "btn btn--page btn-line", onclick: (e) => bezig(e.currentTarget, herstel) }, "Reset settings")),
            h("p", { class: "mp-klein", text: "Settings that belong to one device, like text size and brightness, are set in the VM itself." }));
        formulier.addEventListener("submit", (e) => { e.preventDefault(); bezig(opslaan, bewaar); });
        inhoud.replaceChildren(formulier);
    }

    async function instellingen() {
        inhoud.replaceChildren(wacht());
        const [s, register] = await Promise.all([api("settings"), api("settings/register")]);
        if (s.status === 401 || register.status === 401) return;
        if (!s.ok || !register.ok) return void mislukt("Could not load your settings.", instellingen);
        vorm(register.body, s.body.s || {});
    }

    /* ---- saving or not ------------------------------------------------------------------------------------------ */
    function toestemming() {
        inhoud.replaceChildren(h("p", { text: "Nothing is saved yet: what you make in the VM is gone when you close the tab." }),
            maakKeuze({
                gevraagd: !opslag.age_answered,
                bewaar: async (knop, age16) => {
                    if (knop.getAttribute("aria-busy") === "true") return null;
                    knop.setAttribute("aria-busy", "true");
                    const r = await api("storage", { methode: "PUT", lichaam: { save: true, text_version: TEKSTVERSIE, age_16: age16 } });
                    knop.removeAttribute("aria-busy");
                    if (r.status === 401) return null;
                    if (!r.ok) return zin(r);
                    toast("Saving is on.");
                    await laad();
                    opKop(document.getElementById("h-vm"));
                    return null;
                },
            }));
    }

    async function laad() {
        if (features.vm_pagina !== true) {
            inhoud.replaceChildren(h("p", { text: "The VM is not open yet." }));
            opKort("Not open yet");
            tekenGegevens();
            return;
        }
        inhoud.replaceChildren(wacht());
        const r = await api("storage");
        if (r.status === 401) return;
        if (!r.ok || typeof r.body.saving !== "boolean") {
            opslag = null;
            opKort("");
            tekenGegevens();
            return void mislukt("Could not check what is saved for you.", laad);
        }
        opslag = r.body;
        opKort(opslag.saving && opslag.can_save ? "" : "Nothing new is saved");
        tekenGegevens();
        if (opslag.saving && !opslag.can_save) {
            inhoud.replaceChildren(h("p", { text: "Saving is for players aged 16 or older, so nothing new is saved. What you saved before stays for 30 days. You can still download or delete it." }));
        } else if (opslag.saving) {
            await instellingen();
        } else if (opslag.age_answered && !opslag.can_save) {
            inhoud.replaceChildren(h("p", { text: ONDER_16 }));
        } else {
            toestemming();
        }
    }

    return { zorg() { if (!gevraagd) { gevraagd = true; laad(); } } };
}
