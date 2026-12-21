/* buckybot.app v3 (Bold Editorial), fase 1: de voorpagina. De pagina werkt zonder dit bestand;
   dit voegt toe: het menu, de login-staat, de cijfers, de renders en alle beweging.
   Geen bibliotheek. Beweging staat volledig stil bij prefers-reduced-motion.
   js/features.js wordt hier bewust NIET geladen: v3/index.html heeft geen data-feature-elementen, dus dat bestand
   deed alleen een tweede /api/site/features-verzoek naast dat van js/site-version.js. */
import { API_URL } from "../../js/config.js";
import { haalLogin, leesSessieCache, loginUrl } from "../../js/sessie.js";
import { GOLF_NAMEN, golfPaden } from "./golven.js";

const minderBeweging = window.matchMedia("(prefers-reduced-motion: reduce)");
const wijzeMuis = window.matchMedia("(hover: hover) and (pointer: fine)");

/* ---- A1. Het menu ---------------------------------------------------------- */
function nav() {
    const kop = document.querySelector("[data-nav]");
    const knop = kop && kop.querySelector(".nav-toggle");
    const menu = kop && kop.querySelector("#nav-menu");
    const merk = kop && kop.querySelector(".brand");
    const rechts = kop && kop.querySelector(".nav-right");
    if (!kop || !knop || !menu || !merk || !rechts) return;
    const zet = (open) => {
        kop.classList.toggle("is-open", open);
        knop.setAttribute("aria-expanded", String(open));
    };
    knop.addEventListener("click", () => zet(!kop.classList.contains("is-open")));
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) zet(false); });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && kop.classList.contains("is-open")) { zet(false); knop.focus(); }
    });
    // Gelijk aan de grens in v3-basis.css (981 px): breed is het menu er altijd, in het midden van de balk (in de HTML
    // staat het daarom na het merk). Smal klapt het onder de balk uit en hoort het in de tabvolgorde ná de
    // Menu-knop te komen (WCAG 2.4.3): dan zet dit het in de DOM achter de knoppen. Tab vanaf de knop gaat
    // zo het open menu in en Shift+Tab terug, zonder dat de focus ergens wordt vastgezet.
    const breed = window.matchMedia("(min-width: 981px)");
    const plaats = () => {
        // Breed worden met de focus in het open menu: de verplaatsing in de DOM laat de focus los (activeElement wordt
        // body). Dan de focus op de Menu-knop zetten (die is breed verborgen, dus op het merk), anders begint Tab bovenaan.
        const focusInMenu = menu.contains(document.activeElement);
        if (breed.matches) { zet(false); merk.after(menu); if (focusInMenu) merk.focus(); }
        else { rechts.after(menu); if (focusInMenu) knop.focus(); }
    };
    breed.addEventListener("change", plaats);
    plaats();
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
   Elke plek (data-slot) heeft een SVG als terugval. B, het kasteel, Bucky en het eiland staan
   al als <picture> (AVIF, WebP, PNG) in de HTML; laadt zo'n beeld niet, dan komt de SVG terug
   (klasse no-img). Voor de overige plekken (cloud, gem, isle, slab) noemt
   img/renders/renders.json de naam van een render, zonder extensie ("cloud": "cloud"), en dan
   zet dit bestand de <picture> neer. Zo zijn de Blender-renders later in te zetten
   zonder dat de pagina verandert. Een oude naam met extensie ("b.webp") blijft werken. */
const RENDER_MAP = new URL("../img/renders/", import.meta.url);

/* Het beeld staat goed als het geladen is en een breedte heeft. Dat wordt bij elke load en error opnieuw
   bepaald (niet "eens en dan nooit meer"): een mislukte AVIF in een <picture> geeft een error, een gelukte
   een load, en de volgorde van die twee maakt zo niet uit. Per plek hoort er een bewaker te zijn: wordt het
   beeld vervangen, dan gaat de oude eraf. */
const bewaking = new WeakMap();

function bewaakBeeld(plek, img) {
    if (bewaking.has(plek)) bewaking.get(plek).abort();
    const stop = new AbortController();
    bewaking.set(plek, stop);
    const nakijken = () => plek.classList.toggle("no-img", !(img.complete && img.naturalWidth > 0));
    img.addEventListener("error", nakijken, { signal: stop.signal });
    img.addEventListener("load", nakijken, { signal: stop.signal });
    if (img.complete && img.currentSrc) nakijken();
}

/* De schaduw op Bucky (.sh, v3-basis.css) wordt uitgesneden met precies het beeld dat de browser koos: zelfde bestand
   (dus geen extra verzoek) en ook goed na een andere render uit renders.json. */
function maskeer(img, vlak) {
    // pas na het decoderen: anders staat de schaduw er even zonder Bucky eronder
    const zet = () => {
        if (!img.complete || !img.currentSrc || !img.naturalWidth) return;
        img.decode().then(() => {
            vlak.style.setProperty("--mask", `url("${img.currentSrc}")`);
            vlak.classList.add("is-masked");
        }, () => {});
    };
    img.addEventListener("load", zet);
    zet();
}

function zetBeeld(plek, naam) {
    // Alleen een gewone bestandsnaam in die map: geen pad, geen adres.
    const m = /^([\w-]+)(?:\.(png|webp|avif))?$/i.exec(naam);
    if (!m) return;
    const basis = m[1];
    let beelden = [...plek.querySelectorAll("picture")];
    if (!beelden.length) {
        const nieuw = document.createElement("picture");
        plek.insertBefore(nieuw, plek.firstChild);
        beelden = [nieuw];
    }
    beelden.forEach((beeld, i) => {
        // De oude <img> eerst leeg: haal je hem uit de <picture>, dan laadt hij als losse afbeelding zijn
        // eigen src (de PNG, tot 1,2 MB) alsnog binnen, ook als de AVIF er is, en meldt hij een load die
        // een mislukte nieuwe render weer als gelukt laat lijken.
        for (const oud of beeld.querySelectorAll("img")) { oud.removeAttribute("src"); oud.removeAttribute("srcset"); }
        beeld.replaceChildren();
        for (const [ext, type] of [["avif", "image/avif"], ["webp", "image/webp"]]) {
            const bron = document.createElement("source");
            bron.type = type;
            bron.srcset = new URL(`${basis}.${ext}`, RENDER_MAP).href;
            beeld.append(bron);
        }
        const img = document.createElement("img");
        img.alt = "";
        img.decoding = "async";
        if (i === 0) bewaakBeeld(plek, img);   // de eerste is het echte beeld; de rest zijn schaduwkopieen
        // Eerst in de <picture>, dan pas de PNG-terugval (alleen voor een browser zonder AVIF en WebP).
        beeld.append(img);
        img.src = new URL(`${basis}.png`, RENDER_MAP).href;
        if (i === 0) for (const vlak of plek.querySelectorAll("[data-mask]")) { vlak.classList.remove("is-masked"); maskeer(img, vlak); }
    });
    plek.classList.add("has-img");
}

async function renders() {
    for (const vlak of document.querySelectorAll("[data-mask]")) {
        const img = vlak.parentElement.querySelector("img");
        if (img) maskeer(img, vlak);
    }
    const plekken = [...document.querySelectorAll("[data-slot]")];
    if (!plekken.length) return;
    for (const plek of plekken) {
        const img = plek.querySelector("img");
        if (img) bewaakBeeld(plek, img);
    }
    let lijst = null;
    try {
        const res = await fetch(new URL("../img/renders/renders.json", import.meta.url), { cache: "no-cache" });
        if (res.ok) lijst = await res.json();
    } catch { /* geen lijst: wat er staat, blijft staan */ }
    if (!lijst) return;
    for (const plek of plekken) {
        const naam = lijst[plek.dataset.slot];
        if (typeof naam === "string" && naam) zetBeeld(plek, naam);
    }
}

/* ---- C. De golven --------------------------------------------------------------
   De vormen komen uit golven.js (ankerpunten met een eigen deining). In de HTML staan dezelfde
   vormen op t = 0 al als vaste paden: zonder JavaScript, of met "minder beweging", blijft
   dat beeld staan. Hier beweegt alleen wat in beeld is, en zacht (±24 beeld/s). */
function golven() {
    if (minderBeweging.matches) return;
    const lijst = [];
    for (const svg of document.querySelectorAll("svg.wave[data-wave]")) {
        const naam = svg.dataset.wave;
        if (!GOLF_NAMEN.includes(naam)) continue;
        const paden = {};
        for (const sleutel of Object.keys(golfPaden(naam, 0))) paden[sleutel] = svg.querySelector(`.w-${sleutel}`);
        lijst.push({ svg, naam, paden, zichtbaar: false });
    }
    if (!lijst.length || !("IntersectionObserver" in window)) return;
    const kijker = new IntersectionObserver((items) => {
        for (const i of items) { const w = lijst.find((x) => x.svg === i.target); if (w) w.zichtbaar = i.isIntersecting; }
    });
    for (const w of lijst) kijker.observe(w.svg);
    let t = 0, laatst = 0, vorige = 0, stop = false, getekend = false, traag = 0, proef = 3, eersteTekening = 0;
    const tijden = [];
    const STAP = 50;          // ±20 beeld/s (was 42 ms)
    const lus = (ts) => {
        if (stop) return;
        // Een trage telefoon of een gedrosselde labmeting: het tekenen van de golven (SVG-vlakken met verloop) is dan
        // een lange taak per beeld (TBT).
        // Beeld voor beeld de tijd tussen twee animatieframes bijhouden (een rustige pagina haalt ±17 ms). Is het
        // gemiddelde van de laatste zes boven de 45 ms, dan haalt dit apparaat geen 20 beeld/s en blijven de golven staan
        // (de vaste vorm van dat moment). Een verborgen tabblad of een lange pauze telt niet mee.
        if (vorige && !document.hidden && ts - vorige < 1000) {
            tijden.push(ts - vorige);
            if (tijden.length > 6) tijden.shift();
            if (tijden.length === 6 && tijden.reduce((a, b) => a + b, 0) / 6 > 45) stop = true;
            // Eerder ingrijpen: kwam het beeld vlak na een hertekening twee keer te laat (meer dan 40 ms), dan is het
            // tekenen zelf te zwaar en hoeven we niet op zes beelden te wachten. Alleen in de eerste drie seconden: later
            // zijn twee losse haperingen (iets anders op de computer) geen reden om voorgoed stil te staan; aanhoudende
            // traagheid vangt het gemiddelde hierboven.
            if (getekend) {
                if (!eersteTekening) eersteTekening = ts;
                if (ts - eersteTekening < 3000 && ts - vorige > 40 && ++traag >= 2) stop = true;
            }
        } else tijden.length = 0;
        getekend = false;
        vorige = ts;
        if (stop || minderBeweging.matches) { stop = true; return; }
        if (!laatst) laatst = ts;
        const dt = ts - laatst;
        if (dt >= STAP) {
            t += dt / 1000 * 0.9; laatst = ts;
            if (!document.hidden) {
                for (const w of lijst) {
                    if (!w.zichtbaar) continue;
                    const nieuw = golfPaden(w.naam, t);
                    for (const [sleutel, d] of Object.entries(nieuw)) if (w.paden[sleutel]) w.paden[sleutel].setAttribute("d", d);
                    getekend = true;
                }
                // De eerste drie keer meten wat het herberekenen zelf kost. Meer dan 22 ms per beeld: meteen stil, in plaats
                // van nog een paar zware beelden te tekenen (op een gewone computer is dit een paar ms).
                if (getekend && proef > 0) {
                    proef--;
                    const t0 = performance.now();
                    for (const w of lijst) if (w.zichtbaar) w.svg.getBBox();
                    if (performance.now() - t0 > 22) stop = true;
                }
            }
        }
        requestAnimationFrame(lus);
    };
    // Pas na het laden en een rustig moment beginnen: de eerste seconde is voor het beeld zelf (FCP/LCP en TBT).
    const begin = () => (window.requestIdleCallback ? window.requestIdleCallback(() => requestAnimationFrame(lus), { timeout: 1500 }) : setTimeout(() => requestAnimationFrame(lus), 600));
    if (document.readyState === "complete") begin(); else window.addEventListener("load", begin, { once: true });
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
        // Op hele schermpixels verschuiven: een halve pixel maakt een render wazig. Staat een laag op zijn plek, dan krijgt
        // hij geen transform (en dus geen eigen, apart gerasterde laag).
        const dpr = window.devicePixelRatio || 1;
        const heel = (v) => Math.round(v * dpr) / dpr;
        for (const { el, d } of lagen) {
            const x = heel(mx * d * 60), y = heel(my * d * 40 - sy * d * 0.35);
            const nieuw = x || y ? `translate(${x}px, ${y}px)` : "";
            if (el.style.transform !== nieuw) el.style.transform = nieuw;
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

/* ---- E. De kaartenstapel: de kaart onder de muis of met focus komt naar voren ----------
   De stapel (.deck) is een 3D-waaier (v3-home.css, K). Wie met de muis over de stapel gaat, opent hem (data-open) en
   de kaart in die zone wordt de actieve (--a = zijn rij). De zones staan vast (in delen van de breedte van de stapel),
   niet op wat er nu onder de muis zit: de kaarten bewegen, en dat zou anders heen en weer klapperen.
   Het vlak van de stapel zelf vangt geen muis (v3-home.css: het lag in de diepte vóór de kaarten en hield de klik tegen).
   Daarom luistert het vak om de stapel heen, en telt of de muis binnen het vak van de stapel of op een kaart staat.
   Met toetsenbord: focus op een kaart doet hetzelfde. Bij "minder beweging" wisselt alleen de kleur (zie de CSS). */
function kaarten() {
    const stapel = document.querySelector("[data-deck]");
    if (!stapel) return;
    const lijst = [...stapel.querySelectorAll(".card")];
    const zet = (n) => {
        lijst.forEach((k, i) => k.classList.toggle("is-active", i === n));
        stapel.style.setProperty("--a", String(n));
    };
    const open = (aan) => {
        stapel.toggleAttribute("data-open", aan);
        if (!aan) zet(0);
    };
    const GRENZEN = [0.453, 0.648, 0.826];   // rechter rand van kaart 1, 2 en 3, als deel van de stapelbreedte
    if (wijzeMuis.matches) {
        const vak = stapel.closest("section") || stapel.parentElement;   // de sectie: die omvat het hele vak van de stapel
        let binnen = false;      // sluiten alleen op het moment dat de muis de stapel verlaat, net als voorheen
        vak.addEventListener("pointermove", (e) => {
            const r = stapel.getBoundingClientRect();
            const nu = stapel.contains(e.target) || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
            if (!nu) { if (binnen) open(false); binnen = false; return; }
            binnen = true;
            const f = (e.clientX - r.left) / r.width;
            open(true);
            zet(GRENZEN.filter((g) => f > g).length);
        });
        vak.addEventListener("pointerleave", () => { if (binnen) open(false); binnen = false; });
    }
    lijst.forEach((k, i) => k.addEventListener("focusin", () => { open(true); zet(i); }));
    stapel.addEventListener("focusout", (e) => { if (!stapel.contains(e.relatedTarget)) open(false); });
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
