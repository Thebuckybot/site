/* buckybot.app v3 (Bold Editorial), fase 1: de voorpagina. De pagina werkt zonder dit bestand;
   dit voegt toe: het menu, de login-staat, de cijfers, de renders en alle beweging.
   Geen bibliotheek. Beweging staat volledig stil bij prefers-reduced-motion. */
import "../../js/features.js";
import { API_URL } from "../../js/config.js";
import { haalLogin, leesSessieCache, loginUrl } from "../../js/sessie.js";

const minderBeweging = window.matchMedia("(prefers-reduced-motion: reduce)");
const wijzeMuis = window.matchMedia("(hover: hover) and (pointer: fine)");

/* ---- A1. Het menu ---------------------------------------------------------- */
function nav() {
    const kop = document.querySelector("[data-nav]");
    const knop = kop && kop.querySelector(".nav-toggle");
    const menu = kop && kop.querySelector("#nav-menu");
    if (!kop || !knop || !menu) return;
    const zet = (open) => {
        kop.classList.toggle("is-open", open);
        knop.setAttribute("aria-expanded", String(open));
    };
    knop.addEventListener("click", () => zet(!kop.classList.contains("is-open")));
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) zet(false); });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && kop.classList.contains("is-open")) { zet(false); knop.focus(); }
    });
    // Gelijk aan de grens in v3.css (981 px): breed is het menu er altijd.
    window.matchMedia("(min-width: 981px)").addEventListener("change", (e) => { if (e.matches) zet(false); });
}

/* ---- A2. Inloggen: dezelfde sessie als v1 en v2 (js/sessie.js) ---------------- */
function terugPad() {
    const basis = new URL("../../", import.meta.url).pathname;
    let pad = window.location.pathname;
    if (!pad.startsWith(basis)) return "";
    pad = pad.slice(basis.length);
    if (pad === "" || pad.endsWith("/")) pad += "index.html";
    return pad;
}

function tekenAuth(user) {
    const binnen = Boolean(user && user.id);
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = !binnen;
    for (const el of document.querySelectorAll("[data-auth-uit]")) el.hidden = binnen;
}

function auth() {
    for (const a of document.querySelectorAll("[data-auth-login]")) a.href = loginUrl(terugPad());
    tekenAuth(leesSessieCache());
    haalLogin().then((stand) => tekenAuth(stand.loggedIn ? stand.user : null));
    window.addEventListener("storage", (e) => { if (e.key === "user_info" && !e.newValue) tekenAuth(null); });
}

/* ---- A3. De cijfers ----------------------------------------------------------
   Uit /api/site/stats, zoals v2: alleen positieve gehele getallen komen op de pagina.
   Is er niets, of faalt het ophalen, dan blijft het hele blok verborgen. Nooit een nul,
   nooit een gok (en dus ook geen "uptime": daar is geen bron voor). */
const STATS = [
    ["servers", "Discord servers"],
    ["members", "Members reached"],
    ["commands", "Commands"],
];

async function haalStats() {
    const stop = new AbortController();
    const klok = setTimeout(() => stop.abort(), 5000);
    try {
        const res = await fetch(`${API_URL}/api/site/stats`, { credentials: "omit", signal: stop.signal });
        if (!res.ok) return null;
        const body = await res.json();
        return body && typeof body.stats === "object" && body.stats !== null ? body.stats : null;
    } catch {
        return null;
    } finally {
        clearTimeout(klok);
    }
}

function telOp(doos, vakken) {
    for (const [zicht] of vakken) {
        zicht.style.display = "inline-block";
        zicht.style.minWidth = `${Math.ceil(zicht.getBoundingClientRect().width)}px`;
    }
    const fmt = new Intl.NumberFormat("en");
    const start = () => {
        const begin = performance.now();
        const stap = (nu) => {
            const t = Math.min(1, (nu - begin) / 1100);
            const zacht = 1 - Math.pow(1 - t, 3);
            for (const [zicht, n] of vakken) zicht.textContent = fmt.format(Math.round(n * zacht));
            if (t < 1) requestAnimationFrame(stap);
        };
        for (const [zicht] of vakken) zicht.textContent = fmt.format(0);
        requestAnimationFrame(stap);
    };
    if (!("IntersectionObserver" in window)) return;
    const kijker = new IntersectionObserver((items) => {
        if (items.some((i) => i.isIntersecting)) { kijker.disconnect(); start(); }
    }, { threshold: 0.6 });
    kijker.observe(doos);
}

async function stats() {
    const doos = document.querySelector("[data-stats]");
    const lijst = document.querySelector("[data-stats-list]");
    if (!doos || !lijst) return;
    const cijfers = await haalStats();
    if (!cijfers) return;
    const fmt = new Intl.NumberFormat("en");
    const vakken = [];
    for (const [sleutel, label] of STATS) {
        const n = cijfers[sleutel];
        if (!Number.isInteger(n) || n <= 0) continue;
        const groep = document.createElement("div");
        groep.className = "stat";
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        // Een schermlezer leest het eindgetal; het tellen is alleen voor het oog.
        const echt = document.createElement("span");
        echt.className = "sr-only";
        echt.textContent = fmt.format(n);
        const zicht = document.createElement("span");
        zicht.setAttribute("aria-hidden", "true");
        zicht.textContent = fmt.format(n);
        dd.append(echt, zicht);
        groep.append(dt, dd);
        lijst.append(groep);
        vakken.push([zicht, n]);
    }
    if (!vakken.length) return;
    doos.hidden = false;
    if (!minderBeweging.matches) telOp(doos, vakken);
}

/* ---- B. De wisselbare plekken van het beeld -----------------------------------
   Elke plek heeft een SVG als terugval en een <img> die verborgen blijft tot
   img/renders/renders.json een bestand noemt EN dat bestand echt laadt. Zo zijn de
   Blender-renders later in te zetten zonder dat de pagina verandert. */
async function renders() {
    const plekken = document.querySelectorAll("[data-slot]");
    if (!plekken.length) return;
    let lijst = null;
    try {
        const res = await fetch(new URL("../img/renders/renders.json", import.meta.url), { cache: "no-cache" });
        if (res.ok) lijst = await res.json();
    } catch { /* geen lijst: de SVG's blijven staan */ }
    if (!lijst) return;
    for (const plek of plekken) {
        const naam = lijst[plek.dataset.slot];
        const img = plek.querySelector("img");
        // Alleen een gewone bestandsnaam in die map: geen pad, geen adres.
        if (!img || typeof naam !== "string" || !/^[\w.-]+\.(png|webp|avif)$/i.test(naam)) continue;
        img.addEventListener("load", () => { img.hidden = false; plek.classList.add("has-img"); }, { once: true });
        // Niet lazy: een verborgen <img> met loading=lazy laadt nooit, en dit beeld staat boven de vouw.
        img.src = new URL(`../img/renders/${naam}`, import.meta.url).href;
    }
}

/* ---- C. De golven --------------------------------------------------------------
   Drie lagen en dunne lijnen die naar links uitwaaieren, elke frame opnieuw uit sinussen
   (het ontwerp uit de blauwdruk). Pauzeert buiten beeld en tekent zacht (±30 beeld/s). */
const NS = "http://www.w3.org/2000/svg";

function maakGolf(svg) {
    const vb = svg.viewBox.baseVal;
    const W = vb.width, H = vb.height;
    const n = Number(svg.dataset.lines || 0), basis = Number(svg.dataset.base), dik = Number(svg.dataset.thick || 0);
    const rise = Number(svg.dataset.rise || 0), amp = Number(svg.dataset.amp || 1);
    const voor = svg.querySelector(".front"), mid = svg.querySelector(".mid"), achter = svg.querySelector(".back"), g = svg.querySelector(".ln");
    voor.style.fill = svg.dataset.front;
    achter.style.fill = svg.dataset.back;
    mid.style.fill = svg.dataset.mid || "none";
    const lijnen = [];
    for (let i = 0; i < n; i++) {
        const p = document.createElementNS(NS, "path");
        p.setAttribute("stroke-opacity", (0.16 + 0.5 * i / n).toFixed(2));
        g.appendChild(p);
        lijnen.push(p);
    }
    const top = (x, t, ph, k) => { const u = x / W; return basis - u * rise + amp * (24 * Math.sin(x / 105 + t + ph * (1 - u)) + 12 * Math.sin(x / 52 - t * 1.4 + k)); };
    const dikte = (x) => dik * Math.pow(1 - x / W, 1.3) + (dik ? 6 : 0);
    const vlak = (fn) => { let d = ""; for (let x = 0; x <= W; x += 10) d += (x ? "L" : "M") + x + " " + fn(x).toFixed(1); return d + "L" + W + " " + H + "L0 " + H + "Z"; };
    return (t) => {
        for (let i = 0; i < n; i++) {
            let d = ""; const f = i / (n - 1);
            for (let x = 0; x <= W; x += 10) d += (x ? "L" : "M") + x + " " + (top(x, t, i * 0.05, 0) - dikte(x) * f).toFixed(1);
            lijnen[i].setAttribute("d", d);
        }
        voor.setAttribute("d", vlak((x) => top(x, t, 0, 0)));
        mid.setAttribute("d", vlak((x) => top(x, t * 0.9 + 0.8, 0.4, 1.2) - 22 * (x / W)));
        achter.setAttribute("d", vlak((x) => top(x, t * 0.8 + 1.5, 0.6, 2) - 16 - 26 * (x / W)));
    };
}

function golven() {
    const lijst = [...document.querySelectorAll("svg.wave")].map((svg) => ({ svg, teken: maakGolf(svg), zichtbaar: true }));
    for (const w of lijst) w.teken(0);
    if (minderBeweging.matches || !("IntersectionObserver" in window)) return;
    const kijker = new IntersectionObserver((items) => {
        for (const i of items) { const w = lijst.find((x) => x.svg === i.target); if (w) w.zichtbaar = i.isIntersecting; }
    });
    for (const w of lijst) kijker.observe(w.svg);
    let t = 0, laatst = 0;
    const lus = (ts) => {
        if (!laatst) laatst = ts;
        const dt = ts - laatst;
        if (dt >= 33) {
            t += dt / 1000 * 0.7; laatst = ts;
            if (!document.hidden) for (const w of lijst) if (w.zichtbaar) w.teken(t);
        }
        requestAnimationFrame(lus);
    };
    requestAnimationFrame(lus);
}

/* ---- D. Parallax: de lagen van het beeld schuiven licht mee met de muis en de scroll ---- */
function parallax() {
    const kunst = document.querySelector("[data-art]");
    if (!kunst || minderBeweging.matches) return;
    const lagen = [...kunst.querySelectorAll("[data-depth]")].map((el) => ({ el, d: Number(el.dataset.depth) / 100 }));
    let mx = 0, my = 0, doelX = 0, doelY = 0, zichtbaar = true, bezig = false;
    const teken = () => {
        bezig = false;
        mx += (doelX - mx) * 0.12; my += (doelY - my) * 0.12;
        const sy = Math.min(window.scrollY, 700);
        for (const { el, d } of lagen) {
            el.style.transform = `translate3d(${(mx * d * 60).toFixed(1)}px, ${(my * d * 40 - sy * d * 0.35).toFixed(1)}px, 0)`;
        }
        if (Math.abs(doelX - mx) > 0.002 || Math.abs(doelY - my) > 0.002) vraag();
    };
    const vraag = () => { if (!bezig && zichtbaar) { bezig = true; requestAnimationFrame(teken); } };
    if (wijzeMuis.matches) {
        window.addEventListener("pointermove", (e) => {
            doelX = (e.clientX / window.innerWidth - 0.5) * 2;
            doelY = (e.clientY / window.innerHeight - 0.5) * 2;
            vraag();
        }, { passive: true });
    }
    window.addEventListener("scroll", vraag, { passive: true });
    if ("IntersectionObserver" in window) {
        new IntersectionObserver((items) => { zichtbaar = items.some((i) => i.isIntersecting); if (zichtbaar) vraag(); }).observe(kunst);
    }
    vraag();
}

/* ---- E. De kaartenstapel: de kaart onder de muis of met focus wordt de rode ---------- */
function kaarten() {
    const stapel = document.querySelector("[data-deck]");
    if (!stapel) return;
    const lijst = [...stapel.querySelectorAll(".card")];
    const zet = (kaart) => { for (const k of lijst) k.classList.toggle("is-active", k === kaart); };
    for (const k of lijst) {
        k.addEventListener("pointerenter", () => zet(k));
        k.addEventListener("focusin", () => zet(k));
    }
}

/* ---- F. Lichte onthulling van wat onder de vouw staat -------------------------------- */
function onthul() {
    if (minderBeweging.matches || !("IntersectionObserver" in window)) return;
    const kijker = new IntersectionObserver((items) => {
        for (const i of items) if (i.isIntersecting) { i.target.classList.add("is-in"); kijker.unobserve(i.target); }
    }, { threshold: 0.12 });
    for (const el of document.querySelectorAll("[data-reveal]")) {
        if (el.getBoundingClientRect().top < window.innerHeight * 0.9) continue;   // al in beeld: niet verbergen
        el.classList.add("reveal-pre");
        kijker.observe(el);
    }
}

nav();
auth();
stats();
renders();
golven();
parallax();
kaarten();
onthul();
