/* buckybot.app v3: the dashboard, "Choose a server."
   Data is what the API already gives: /api/me (user and the servers you administer with Bucky in them), and for the
   badge /api/premium/me or else /api/org/me. Nothing is invented; a missing answer means no badge.
   Same storage keys and BroadcastChannel as js/dashboard.js, so the Server Center and other tabs behave the same.
   That module is deliberately not imported: it starts itself on pages that look like the old dashboard.
   Names come from Discord: they go in with textContent only. */
import { API_URL } from "../../js/config.js";
import { clearUserData, fetchMetDeadline, loginUrl, uitloggen } from "../../js/sessie.js";
import "../../js/kaart-ingang.js";          // shows [data-kaart-ingang] when the flag is on
import { zetVmNav } from "../../js/vm-nav.js";  // "VM" in the menu when signed in and the flag is on
import { toast } from "./v3-componenten.js"; // also starts the user menu

const SEARCH_FROM = 7;          // the search field appears with more than 6 servers
const COOLDOWN_MS = 5000;       // between two forced refreshes: the backend asks Discord on each one
const ICON = /^(a_)?[a-f0-9]{8,64}$/;
const SVG_NS = "http://www.w3.org/2000/svg";

const $ = (sel) => document.querySelector(sel);
const list = $("[data-list]");
const skeleton = $("[data-skeleton]");
const empty = $("[data-empty]");
const errorBox = $("[data-error]");
const count = $("[data-count]");
const searchBox = $("[data-search]");
const filter = $("[data-filter]");
const refreshButton = $("[data-refresh]");
const retryButton = $("[data-retry]");

let shown = null;              // signature of what is on screen, so an unchanged answer redraws nothing
let guildTotal = 0;
let badgeFor = null;
let busy = false;
let lastForced = 0;

/* ---- storage: every access may throw (private window, in-app browser) ----- */
function read(store, key) {
    try { return JSON.parse(window[store].getItem(key) || "null"); } catch (err) { return null; }
}
function write(store, key, value) {
    try { window[store].setItem(key, JSON.stringify(value)); } catch (err) { /* no storage */ }
}

/* An old ?token= link and an old token in storage: the session is an httpOnly cookie now. */
function dropOldToken() {
    try { window.localStorage.removeItem("api_token"); } catch (err) { /* no storage */ }
    const params = new URLSearchParams(window.location.search);
    if (!params.has("token")) return;
    params.delete("token");
    const rest = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (rest ? "?" + rest : "") + window.location.hash);
}

/* ---- the user: profile card and the pill in the header -------------------- */
function avatarUrl(user, size) {
    return user.avatar && ICON.test(String(user.avatar))
        ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${user.avatar}.png?size=${size}`
        : "https://cdn.discordapp.com/embed/avatars/0.png";
}

function paintUser(user) {
    const name = user.username || "You";
    for (const [sel, size] of [["[data-profile-avatar]", 128], ["[data-user-avatar]", 64]]) {
        const img = $(sel);
        const url = avatarUrl(user, size);
        if (img.getAttribute("src") !== url) img.src = url;
    }
    $("[data-profile-name]").textContent = name;
    $("[data-user-name]").textContent = name;
    // The footer link to the arcade shows for a signed-in visitor (the same markup as on the homepage).
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = false;
    zetVmNav(true);
}

async function getJson(path) {
    const res = await fetchMetDeadline(`${API_URL}${path}`, { credentials: "include" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
}

const title = (word) => String(word).charAt(0).toUpperCase() + String(word).slice(1);

/* The badge: the premium tier you hold, else your rank in your organisation (with its name under it), else nothing. */
async function loadBadge(userId) {
    if (badgeFor === userId) return;
    badgeFor = userId;
    let text = "";
    let organisation = "";
    try {
        const me = await getJson("/api/premium/me");
        if (me && me.tier && me.tier.name) text = String(me.tier.name);
    } catch (err) { /* no premium answer: try the organisation */ }
    if (!text) {
        try {
            const me = await getJson("/api/org/me");
            if (me && me.viewer && me.viewer.rank && me.org && me.org.name) {
                text = title(me.viewer.rank);
                organisation = String(me.org.name);
            }
        } catch (err) { /* no badge */ }
    }
    const badge = $("[data-profile-badge]");
    badge.textContent = text;
    badge.hidden = !text;
    const org = $("[data-profile-org]");
    org.textContent = organisation;
    org.hidden = !organisation;
}

/* ---- the servers ---------------------------------------------------------- */
/* Hide a block. When it holds the focus, the focus goes to Refresh, which is always there; otherwise it would fall
   back to the top of the page. */
function hide(block) {
    const held = block.contains(document.activeElement);
    block.hidden = true;
    if (held) refreshButton.focus();
}

function initials(name) {
    const words = String(name || "").trim().split(/\s+/).filter(Boolean);
    return (words.slice(0, 2).map((w) => Array.from(w)[0] || "").join("") || "?").toUpperCase();
}

function initialsIcon(name) {
    const span = document.createElement("span");
    span.className = "ui-avatar";
    span.setAttribute("aria-hidden", "true");
    span.textContent = initials(name);
    return span;
}

function guildIcon(guild, name) {
    if (!guild.icon || !ICON.test(String(guild.icon))) return initialsIcon(name);
    const img = document.createElement("img");
    img.className = "ui-avatar";
    img.alt = "";
    img.width = 56;
    img.height = 56;
    img.loading = "lazy";
    img.addEventListener("error", () => img.replaceWith(initialsIcon(name)), { once: true });
    img.src = `https://cdn.discordapp.com/icons/${encodeURIComponent(guild.id)}/${guild.icon}.png?size=128`;
    return img;
}

/* The Server Center reads this to show the name before its own data arrives. */
function remember(guild) {
    write("localStorage", "bucky_active_guild", { id: guild.id, name: guild.name, icon: guild.icon || null });
}

function card(guild) {
    const name = guild.name || "Unnamed server";
    const item = document.createElement("li");
    item.dataset.name = name.toLowerCase();

    const link = document.createElement("a");
    link.className = "ui-card";
    link.href = `../server.html?guild_id=${encodeURIComponent(guild.id)}`;
    link.dataset.guild = String(guild.id);
    for (const type of ["click", "auxclick"]) link.addEventListener(type, () => remember(guild));

    const main = document.createElement("span");
    main.className = "ui-card-main";
    const heading = document.createElement("span");
    heading.className = "ui-card-title";
    heading.textContent = name;
    const sub = document.createElement("span");
    sub.className = "ui-card-sub";
    const dot = document.createElement("i");
    dot.className = "ui-dot";
    dot.setAttribute("aria-hidden", "true");
    sub.append(dot, "Bucky is here");
    main.append(heading, sub);

    const arrow = document.createElementNS(SVG_NS, "svg");
    arrow.setAttribute("class", "ui-arrow");
    arrow.setAttribute("viewBox", "0 0 24 24");
    arrow.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "m9 6 6 6-6 6");
    arrow.append(path);

    link.append(guildIcon(guild, name), main, arrow);
    item.append(link);
    return item;
}

const plural = (n) => `${n} server${n === 1 ? "" : "s"}`;

function applyFilter() {
    const query = searchBox.hidden ? "" : filter.value.trim().toLowerCase();
    let visible = 0;
    for (const item of list.children) {
        item.hidden = Boolean(query) && !item.dataset.name.includes(query);
        if (!item.hidden) visible += 1;
    }
    let text = "";
    if (query) text = visible ? plural(visible) : "No matches";
    else if (!searchBox.hidden) text = plural(guildTotal);
    // Only when it changes: a live region speaks on every write.
    if (count.textContent !== text) count.textContent = text;
}

function paintGuilds(guilds) {
    skeleton.hidden = true;
    const sorted = guilds.slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    const signature = JSON.stringify(sorted.map((g) => [g.id, g.name, g.icon]));
    guildTotal = sorted.length;
    list.hidden = !sorted.length;
    searchBox.hidden = sorted.length < SEARCH_FROM;
    if (signature !== shown) {
        const focused = document.activeElement && list.contains(document.activeElement)
            ? document.activeElement.dataset.guild : null;
        list.replaceChildren(...sorted.map(card));
        shown = signature;
        if (focused) {
            const again = list.querySelector(`[data-guild="${CSS.escape(focused)}"]`);
            if (again) again.focus({ preventScroll: true });
            else refreshButton.focus();     // that server is gone
        }
    }
    if (sorted.length) hide(empty);
    else empty.hidden = false;
    applyFilter();
}

function paint(data) {
    if (!data || !data.user) return;
    paintUser(data.user);
    paintGuilds(Array.isArray(data.guilds) ? data.guilds : []);
    loadBadge(data.user.id);
}

function showError(text) {
    $("[data-error-text]").textContent = text;
    errorBox.hidden = false;
    skeleton.hidden = true;
    if (shown === null) {
        count.textContent = "";
        $("[data-profile-name]").textContent = "Not loaded";
    }
}

/* ---- loading -------------------------------------------------------------- */
function toLogin() {
    clearUserData();
    // The backend only returns to a top-level page or v2/ (safe_return_path), so back to the entry page, which
    // brings a v3 visitor here again.
    window.location.replace(loginUrl("dashboard.html"));
}

const channel = "BroadcastChannel" in window ? new BroadcastChannel("bucky-guilds") : null;
if (channel) {
    channel.onmessage = (ev) => {
        const data = ev && ev.data && ev.data.type === "me" ? ev.data.payload : null;
        if (!data || !data.user) return;
        write("sessionStorage", "user_info", data.user);
        write("sessionStorage", "user_guilds", data.guilds || []);
        paint(data);
        hide(errorBox);
    };
}

/* 401 has two meanings (backend/api/auth.py): no session, or a session whose request to Discord just failed. The second
   one carries logged_in: false and an error. That is a failure to retry, not a logout. */
async function isLoggedOut(res) {
    if (res.status !== 401) return false;
    const body = await res.json().catch(() => null);
    return !(body && body.logged_in === false && body.error);
}

/* What went wrong depends on what is on screen: nothing yet, an empty list, or servers from before. */
function failure() {
    if (shown === null) return "Could not load your servers.";
    if (!guildTotal) return "Could not check for new servers.";
    return "Could not update the list. The servers below are from before.";
}

/* true = a fresh list is on screen, false = it failed (and the page says so), null = off to the login. */
async function load(force) {
    let data;
    try {
        const res = await fetchMetDeadline(`${API_URL}/api/me${force ? "?refresh=1" : ""}`, { credentials: "include" });
        if (await isLoggedOut(res)) { toLogin(); return null; }
        if (!res.ok) throw new Error("HTTP " + res.status);
        data = await res.json();
    } catch (err) {
        console.error("Could not load the server list:", err && err.message ? err.message : err);
        showError(failure());
        return false;
    }
    if (!data.logged_in || !data.user) { toLogin(); return null; }
    write("sessionStorage", "user_info", data.user);
    write("sessionStorage", "user_guilds", data.guilds || []);
    if (channel) channel.postMessage({ type: "me", payload: data });
    paint(data);
    hide(errorBox);
    return true;
}

/* aria-disabled and not disabled: a disabled button would drop the focus. */
function setBusy(on) {
    refreshButton.setAttribute("aria-disabled", String(on));
    refreshButton.classList.toggle("is-busy", on);
}

async function refresh() {
    if (busy) return;
    const wait = COOLDOWN_MS - (Date.now() - lastForced);
    if (wait > 0) {
        toast("Just refreshed. Try again in a few seconds.");
        return;
    }
    busy = true;
    lastForced = Date.now();
    setBusy(true);
    const ok = await load(true);
    busy = false;
    setBusy(false);
    if (ok) toast("Servers updated");
    else if (ok === false) toast("Couldn't update", { error: true });
}

/* The box stays while it tries, with the button in it: so the focus stays too, and a second failure is spoken again. */
async function retry() {
    if (busy) return;
    busy = true;
    retryButton.setAttribute("aria-disabled", "true");
    $("[data-error-text]").textContent = "Trying again...";
    if (shown === null) skeleton.hidden = false;
    await load(false);
    busy = false;
    retryButton.removeAttribute("aria-disabled");
}

async function logout() {
    try {
        await uitloggen();
    } catch (err) {
        console.error("Logout error:", err);
        clearUserData();
    }
    window.location.href = "../";
}

/* ---- start ---------------------------------------------------------------- */
dropOldToken();
filter.addEventListener("input", applyFilter);
refreshButton.addEventListener("click", refresh);
$("[data-empty-refresh]").addEventListener("click", refresh);
retryButton.addEventListener("click", retry);
$("[data-logout]").addEventListener("click", logout);
$("[data-profile-avatar]").addEventListener("error", (e) => { e.target.src = "img/bucky-mark-96.webp"; }, { once: true });

// Paint first from this tab's last answer, then always ask again.
const cachedUser = read("sessionStorage", "user_info");
const cachedGuilds = read("sessionStorage", "user_guilds");
if (cachedUser && Array.isArray(cachedGuilds)) paint({ user: cachedUser, guilds: cachedGuilds });
else count.textContent = "Loading servers...";      // the skeleton is already in the page
load(false);
