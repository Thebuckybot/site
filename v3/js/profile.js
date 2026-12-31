/* buckybot.app: profile.html, "My Profile" (VM-stap 1c with S-4; version 1 of the merged page, 30-12-2026).
   Only your own things: your card (the former editor v2/cards.html), what it shows, your reminders, your VM settings and your
   VM data. Behind the flags `my_profile` and `kaart_editor`: both off means "not open yet" and nothing else is asked. With
   only `kaart_editor` on the page is open too, so the redirect of v2/cards.html never ends on a closed page. Names come from
   Discord: textContent only. */
import { clearUserData, leesSessieCache, loginUrl, uitloggen } from "../../js/sessie.js";
import { zetVmNav } from "../../js/vm-nav.js";
import { discordAvatar } from "../../js/kaart-opbouw.js";
import { getal, kort, vraag } from "./profile-api.js";
import { maakKaarten } from "./profile-cards.js";
import { maakVm } from "./profile-vm.js";
import "./v3-componenten.js";                // starts the user menu

const ICON = /^(a_)?[a-f0-9]{8,64}$/;
/** Old links (the tabs of VM-stap 1c, and #cards): they open that group. */
const HASH = { "#cards": "cards", "#vm": "vm", "#privacy": "privacy" };
const $ = (sel) => document.querySelector(sel);

let features = {};
let user = null;
let onderdelen = null;              // { kaart, vm }: made once, after the login is known

const toon = (staat) => { for (const el of document.querySelectorAll("[data-staat]")) el.hidden = el.dataset.staat !== staat; };

function uitgelogd() {
    if (onderdelen && onderdelen.kaart.aantal()) onderdelen.kaart.bewaarConcept();
    clearUserData();
    $("[data-login]").href = loginUrl("profile.html");
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = true;
    zetVmNav(false);
    toon("uitgelogd");
}

function avatarUrl(u, size) {
    return u.avatar && ICON.test(String(u.avatar))
        ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(u.id)}/${u.avatar}.png?size=${size}`
        : "https://cdn.discordapp.com/embed/avatars/0.png";
}

/** What the preview needs: your name as Discord shows it and your avatar. */
const speler = () => ({
    naam: String((user && (user.global_name || user.username)) || "").slice(0, 60),
    avatarUrl: user ? discordAvatar(String(user.id || ""), user.avatar) || "https://cdn.discordapp.com/embed/avatars/0.png" : null,
});

function schilderGebruiker(u) {
    const naam = u.global_name || u.username || "You";
    for (const [sel, size] of [["[data-avatar]", 128], ["[data-user-avatar]", 64]]) $(sel).src = avatarUrl(u, size);
    $("[data-naam]").textContent = naam;
    $("[data-user-name]").textContent = u.username || "You";
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = false;
    zetVmNav(true);
}

/* ---- your numbers ----------------------------------------------------------- */
function cijfer(naam, waarde) {
    $(`[data-cijfer="${naam}"]`).textContent = waarde;
}

async function overzicht() {
    const fout = $("[data-cijfers-fout]");
    const r = await vraag("/api/player/me");
    if (r.status === 401) return void uitgelogd();
    const item = r.ok ? r.body.item : null;
    const eerste = r.ok && r.body.first_run === true && r.body.available !== false;
    fout.hidden = Boolean(item) || eerste;
    $("[data-eerste]").hidden = !eerste;
    $("[data-cijfers]").hidden = !item;
    const org = $("[data-org]");
    org.hidden = !item;
    if (!item) return;
    const lid = item.organization;
    const rang = (lid && lid.rank) || "member";
    org.textContent = lid && lid.name ? `${lid.name} · ${rang[0].toUpperCase()}${rang.slice(1)}` : "Join an organisation in Discord to earn REP.";
    cijfer("shards", getal(item.coins));
    cijfer("bank", getal(item.bank));
    $("[data-limiet]").textContent = item.bank_limit ? `of ${kort(item.bank_limit)}` : "";
    cijfer("rep", getal(lid ? lid.reputation : 0));
    cijfer("level", getal(item.level));
    // Cipher only when the server sends it (premium on).
    $("[data-rij='cipher']").hidden = !("cipher" in item);
    if ("cipher" in item) cijfer("cipher", getal(item.cipher));
}

/* ---- the confirm window ----------------------------------------------------- */
function bevestig({ titel, tekst, ja, nee }) {
    const venster = $("[data-venster]");
    const terug = document.activeElement;
    $("[data-venster-titel]").textContent = titel;
    $("[data-venster-tekst]").textContent = tekst;
    $("[data-venster-ja]").textContent = ja;
    $("[data-venster-nee]").textContent = nee;
    return new Promise((klaar) => {
        let uit = false;
        const jaKnop = $("[data-venster-ja]");
        const neeKnop = $("[data-venster-nee]");
        const kies = (waarde) => () => { uit = waarde; venster.close(); };
        const opJa = kies(true);
        const opNee = kies(false);
        jaKnop.addEventListener("click", opJa);
        neeKnop.addEventListener("click", opNee);
        venster.addEventListener("close", () => {
            jaKnop.removeEventListener("click", opJa);
            neeKnop.removeEventListener("click", opNee);
            if (terug && terug.isConnected) terug.focus({ preventScroll: true });
            klaar(uit);
        }, { once: true });
        venster.showModal();
    });
}

/* ---- groups ------------------------------------------------------------------ */
function openVanHash() {
    const vak = HASH[location.hash] && $(`[data-vak="${HASH[location.hash]}"]`);
    if (!vak) return;                        // "#main" (skip link) and "#top" leave the page as it is
    vak.open = true;
    vak.scrollIntoView({ block: "start" });
}

/* ---- start ------------------------------------------------------------------- */
/* 401 has two meanings (backend/api/auth.py): no session, or a session whose request to Discord just failed. The second one
   carries logged_in: false and an error: that is a failure to retry, not a logout. */
const geenSessie = (r) => (r.status === 401 && !(r.body.logged_in === false && r.body.error)) || (r.ok && r.body.logged_in === false);

async function start() {
    toon("laden");
    const f = await vraag("/api/site/features");
    if (!f.ok || !f.body.features) return void toon("fout");
    features = f.body.features;
    if (features.my_profile !== true && features.kaart_editor !== true) {
        zetVmNav(Boolean(leesSessieCache()?.id));               // nothing else is asked here: what this tab already knows
        return void toon("dicht");
    }
    for (const el of document.querySelectorAll("[data-profiel-ingang]")) el.hidden = features.my_profile !== true;

    const me = await vraag("/api/me");
    if (geenSessie(me)) return void uitgelogd();
    if (!me.ok || !me.body.user) return void toon("fout");
    user = me.body.user;
    try { window.sessionStorage.setItem("user_info", JSON.stringify(user)); } catch (_e) { /* no storage: fine */ }
    schilderGebruiker(user);
    if (!onderdelen) {
        onderdelen = {
            kaart: maakKaarten({ features, speler, uitgelogd }),
            vm: maakVm({ features, user, uitgelogd, bevestig, opKort: (tekst) => { $("[data-kort='vm']").textContent = tekst; } }),
        };
    }
    toon("open");
    openVanHash();
    overzicht();
    onderdelen.kaart.laad();
    onderdelen.vm.zorg();
}

async function logout() {
    try {
        await uitloggen();
    } catch (err) {
        console.error("Logout error:", err);
        clearUserData();
    }
    window.location.href = "./";
}

window.addEventListener("hashchange", openVanHash);
$("[data-opnieuw]").addEventListener("click", start);
$("[data-cijfers-opnieuw]").addEventListener("click", overzicht);
$("[data-logout]").addEventListener("click", logout);
$("[data-avatar]").addEventListener("error", (e) => { e.target.src = "v3/img/bucky-mark-96.webp"; }, { once: true });
start();
