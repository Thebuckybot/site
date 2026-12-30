/* buckybot.app: profile.html, "My Profile" (VM-stap 1c with S-4).
   Only your own things, from routes that already existed. Behind the flag `my_profile`: off means "not open yet" and nothing
   else is asked. Names come from Discord: textContent only. */
import { clearUserData, loginUrl, uitloggen } from "../../js/sessie.js";
import { getal, vraag } from "./profile-api.js";
import { maakKaarten } from "./profile-cards.js";
import { maakVm } from "./profile-vm.js";
import "./v3-componenten.js";                // starts the user menu

const ICON = /^(a_)?[a-f0-9]{8,64}$/;
const TABS = ["overview", "cards", "vm", "privacy"];
const $ = (sel) => document.querySelector(sel);

let features = {};
let user = null;
let onderdelen = null;              // { cards, vm }: made once, after the login is known

const toon = (staat) => { for (const el of document.querySelectorAll("[data-staat]")) el.hidden = el.dataset.staat !== staat; };

function uitgelogd() {
    clearUserData();
    $("[data-login]").href = loginUrl("profile.html");
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = true;
    toon("uitgelogd");
}

function avatarUrl(u, size) {
    return u.avatar && ICON.test(String(u.avatar))
        ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(u.id)}/${u.avatar}.png?size=${size}`
        : "https://cdn.discordapp.com/embed/avatars/0.png";
}

function schilderGebruiker(u) {
    const naam = u.username || "You";
    for (const [sel, size] of [["[data-avatar]", 128], ["[data-user-avatar]", 64]]) $(sel).src = avatarUrl(u, size);
    $("[data-naam]").textContent = naam;
    $("[data-user-name]").textContent = naam;
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = false;
}

/* ---- Overview ------------------------------------------------------------- */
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
    org.textContent = lid && lid.name ? `${lid.name}, ${lid.rank || "member"}` : "Join an organisation in Discord to earn REP.";
    cijfer("shards", getal(item.coins));
    cijfer("bank", item.bank_limit ? `${getal(item.bank)} of ${getal(item.bank_limit)}` : getal(item.bank));
    cijfer("rep", getal(lid ? lid.reputation : 0));
    cijfer("level", getal(item.level));
    // Cipher only when the server sends it (premium on).
    $("[data-rij='cipher']").hidden = !("cipher" in item);
    if ("cipher" in item) cijfer("cipher", getal(item.cipher));
}

/* ---- the confirm window ---------------------------------------------------- */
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

/* ---- tabs ------------------------------------------------------------------ */
function kies(naam, { focus = false } = {}) {
    for (const t of TABS) {
        const knop = $(`#tab-${t}`);
        const aan = t === naam;
        knop.setAttribute("aria-selected", String(aan));
        knop.tabIndex = aan ? 0 : -1;
        $(`#panel-${t}`).hidden = !aan;
    }
    if (focus) $(`#tab-${naam}`).focus();
    if (naam === "cards") onderdelen.cards.zorg();
    if (naam === "vm" || naam === "privacy") onderdelen.vm.zorg();
    history.replaceState(history.state, "", `${location.pathname}${location.search}#${naam}`);
}

const uitHash = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "overview");

function tabs() {
    for (const t of TABS) {
        const knop = $(`#tab-${t}`);
        knop.addEventListener("click", () => kies(t));
        knop.addEventListener("keydown", (e) => {
            const i = TABS.indexOf(t);
            const naar = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
            if (naar === undefined) return;
            e.preventDefault();
            kies(TABS[naar], { focus: true });
        });
    }
    // "#main" (skip link) and "#top" are not tabs: stay where you are.
    window.addEventListener("hashchange", () => { if (TABS.includes(location.hash.slice(1))) kies(uitHash()); });
}

/* ---- start ----------------------------------------------------------------- */
/* 401 has two meanings (backend/api/auth.py): no session, or a session whose request to Discord just failed. The second one
   carries logged_in: false and an error: that is a failure to retry, not a logout. */
const geenSessie = (r) => (r.status === 401 && !(r.body.logged_in === false && r.body.error)) || (r.ok && r.body.logged_in === false);

async function start() {
    toon("laden");
    const f = await vraag("/api/site/features");
    if (!f.ok || !f.body.features) return void toon("fout");
    features = f.body.features;
    if (features.my_profile !== true) return void toon("dicht");
    for (const el of document.querySelectorAll("[data-profiel-ingang]")) el.hidden = false;

    const me = await vraag("/api/me");
    if (geenSessie(me)) return void uitgelogd();
    if (!me.ok || !me.body.user) return void toon("fout");
    user = me.body.user;
    try { window.sessionStorage.setItem("user_info", JSON.stringify(user)); } catch (_e) { /* no storage: fine */ }
    schilderGebruiker(user);
    if (!onderdelen) {
        onderdelen = {
            cards: maakKaarten({ paneel: $("#panel-cards"), features, uitgelogd }),
            vm: maakVm({ features, user, uitgelogd, bevestig }),
        };
        tabs();
    }
    toon("open");
    kies(uitHash());
    overzicht();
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

$("[data-opnieuw]").addEventListener("click", start);
$("[data-cijfers-opnieuw]").addEventListener("click", overzicht);
$("[data-logout]").addEventListener("click", logout);
$("[data-avatar]").addEventListener("error", (e) => { e.target.src = "v3/img/bucky-mark-96.webp"; }, { once: true });
start();
