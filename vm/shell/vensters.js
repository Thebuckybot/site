/**
 * De vensters: een lijst met staat, en drie manieren om die te tekenen.
 *
 *   pocket    een app per scherm, of een van de schermen Home, Apps en Profile
 *   tablet    hoogstens twee naast elkaar, niets zweeft
 *   desktop   vrije vensters: slepen, schalen, vastklikken aan de helft, een kwart of het hele scherm
 *
 * Op desktop onthoudt `onthoud` per app waar een venster stond en hoe groot het was (ontwerp-vm.md, 50.1); het eerste venster van een
 * app opent weer zo.
 * Wisselen van schil verandert de staat niet, alleen de tekening. Daarom staat een venster na een draai van de tablet weer precies
 * waar het stond. Een venster is een `section` met zijn titel als naam: geen verzonnen rol en niet modaal.
 */
import { foutVlak } from "./apps/laat.js";
import { h, klem, nieuwId, zetMaten } from "./dom.js";
import { icoon } from "./icons.js";

const MIN_B = 320;
const MIN_H = 220;
const STAP = 16;
/** Zoveel blijft er links vrij voor de iconen op het bureaublad: hoogstens twee rijen, met wat lucht ernaast. */
const MAX_ICONEN = 220;
const LUCHT = 24;
const PLEKKEN = [[0.24, 0.2], [0.92, 0.78], [0.55, 0.42], [0.3, 0.9], [0.8, 0.12], [0.42, 0.6]];
const RANDEN = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
/** Waar een venster vastgeklikt kan staan, met de naam in het venstermenu. */
export const SNAPS = { links: "Snap left", rechts: "Snap right", linksboven: "Snap top left", rechtsboven: "Snap top right", linksonder: "Snap bottom left", rechtsonder: "Snap bottom right" };
/** Zo dicht bij een hoek klikt slepen vast in dat kwart. */
const HOEK = 64;

/** Het vak van een vastgeklikt venster in een werkvlak van b bij h. */
export function vak(snap, { b, h: hoog }) {
    const links = snap.startsWith("links");
    const uit = { x: links ? 0 : Math.floor(b / 2), y: 0, b: links ? Math.floor(b / 2) : Math.ceil(b / 2), h: hoog };
    if (snap.endsWith("boven")) uit.h = Math.floor(hoog / 2);
    else if (snap.endsWith("onder")) Object.assign(uit, { y: Math.floor(hoog / 2), h: Math.ceil(hoog / 2) });
    return uit;
}

/** Wat er onthouden is, of null als het niet klopt: in de browser kan alles staan. */
export function geldigePlek(p) {
    const tussen = (v, laag, hoog) => Number.isInteger(v) && v >= laag && v <= hoog;
    if (!p || typeof p !== "object" || !tussen(p.x, -20000, 20000) || !tussen(p.y, 0, 20000) || !tussen(p.b, MIN_B, 20000) || !tussen(p.h, MIN_H, 20000)) return null;
    return { x: p.x, y: p.y, b: p.b, h: p.h, vol: p.vol === true, snap: Object.hasOwn(SNAPS, p.snap) ? p.snap : null };
}

export function maakVensters({ werk, snap, schil, krap, rustig, fly, meld, naVerandering, leeg, iconen, onthoud, hulp }) {
    let wins = [];
    let actief = null;
    let z = 0;
    let volg = 0;

    const vlak = () => ({ b: werk.clientWidth, h: werk.clientHeight });
    const opVolgorde = () => [...wins].sort((a, b) => a.nr - b.nr);
    const opHoogte = () => wins.filter((w) => !w.min).sort((a, b) => b.z - a.z);

    function animeer(el, van, naar, ms) {
        if (rustig() || !el.animate) return Promise.resolve();
        return el.animate([van, naar], { duration: ms, easing: "cubic-bezier(.2,.7,.2,1)" }).finished.catch(() => {});
    }

    /* ---------- waar staat het ---------- */
    function plek(w) {
        const v = vlak();
        const [b, ho] = w.app.maat;
        // Elk nieuw venster op een andere plek in de vrije ruimte, zodat het vorige nooit helemaal bedekt raakt.
        const [fx, fy] = PLEKKEN[(w.nr - 1) % PLEKKEN.length];
        w.b = Math.round(Math.min(b, v.b - 32));
        w.h = Math.round(Math.min(ho, v.h - 32));
        // Rechts van de iconen op het bureaublad, als daar plek voor is.
        const vrij = v.b - w.b;
        const begin = Math.min(iconen() + LUCHT, MAX_ICONEN, vrij);
        w.x = Math.round(begin + (vrij - begin) * fx);
        w.y = Math.round((v.h - w.h) * fy);
    }

    function vorm(w) {
        const v = vlak();
        if (w.vol) return { x: 0, y: 0, b: v.b, h: v.h };
        if (w.snap) return vak(w.snap, v);
        if (w.x === undefined) plek(w);
        const b = Math.min(w.b, v.b);
        const ho = Math.min(w.h, v.h);
        return { x: klem(w.x, 96 - b, Math.max(0, v.b - 96)), y: klem(w.y, 0, Math.max(0, v.h - 40)), b, h: ho };
    }

    /* ---------- tekenen ---------- */
    function zichtbaar() {
        const soort = schil();
        const hoog = opHoogte();
        if (soort === "pocket") return actief ? [actief] : [];
        if (soort === "tablet") return hoog.length && (hoog[0].vol || krap()) ? hoog.slice(0, 1) : hoog.slice(0, 2).sort((a, b) => a.nr - b.nr);
        return hoog;
    }

    function teken() {
        const soort = schil();
        const nu = zichtbaar();
        const v = vlak();
        for (const w of wins) {
            const i = nu.indexOf(w);
            if (!w.bezig) w.el.hidden = i < 0;
            w.el.classList.toggle("is-actief", w === actief);
            w.el.classList.toggle("is-vast", soort !== "desktop" || w.vol || Boolean(w.snap));
            let p = { x: 0, y: 0, b: v.b, h: v.h };
            if (soort === "desktop") p = vorm(w);
            else if (soort === "tablet" && nu.length === 2) p = { x: i === 1 ? Math.floor(v.b / 2) : 0, y: 0, b: i === 1 ? Math.ceil(v.b / 2) : Math.floor(v.b / 2), h: v.h };
            zetMaten(w.el, { "--x": `${p.x}px`, "--y": `${p.y}px`, "--b": `${p.b}px`, "--h": `${p.h}px`, "--z": w.z });
            const groot = soort === "desktop" ? w.vol || Boolean(w.snap) : w.vol;
            if (w.groot !== groot) {
                w.groot = groot;
                w.max.replaceChildren(icoon(groot ? "restore" : "max"));
                w.max.setAttribute("aria-label", groot ? "Restore" : "Maximise");
                w.max.title = groot ? "Restore" : "Maximise";
            }
        }
        naVerandering();
    }

    /* ---------- openen, kiezen, sluiten ---------- */
    function kies(w, metFocus = true) {
        const terug = w.min;
        w.min = false;
        w.el.inert = false; // nog bezig met wegzakken: dan is het nu weer gewoon te gebruiken
        z += 1;
        w.z = z;
        actief = w;
        teken();
        if (terug) animeer(w.el, { opacity: 0, transform: "translateY(24px) scale(.96)" }, { opacity: 1, transform: "none" }, 160);
        if (metFocus && !w.el.contains(document.activeElement)) naarBinnen(w);
    }

    function naarBinnen(w) {
        // Op een telefoon niet meteen in een invoerveld: dan schuift het toetsenbord over de app heen.
        if (schil() !== "pocket" && w.inhoud.focus) w.inhoud.focus();
        else w.kop.focus({ preventScroll: true });
    }

    function open(app, sleutel, ctx) {
        const bestaand = wins.find((w) => w.sleutel === sleutel);
        if (bestaand) {
            kies(bestaand);
            return { w: bestaand, nieuw: false };
        }
        volg += 1;
        const w = { nr: volg, app, sleutel, min: false, vol: false, snap: null, z: 0 };
        // Alleen het eerste venster van een app: een tweede komt anders precies op het eerste.
        const stond = onthoud && !wins.some((x) => x.app === app) && geldigePlek(onthoud.lees(app.id));
        if (stond) Object.assign(w, stond);
        bouw(w);
        wins.push(w);
        werk.append(w.el);
        vul(w, ctx(w));
        kies(w, false);
        animeer(w.el, { opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }, 170);
        naarBinnen(w);
        return { w, nieuw: true };
    }

    /** De app in zijn venster zetten. Gaat dat mis, dan staat er in dat ene venster wat er is, en verder draait alles door. */
    function vul(w, ctx) {
        try {
            w.inhoud = w.app.maak(ctx);
        } catch (e) {
            console.error(`${w.app.naam} did not start`, e);
            w.inhoud = foutVlak(w.app, () => {
                vul(w, ctx);
                naarBinnen(w);
            });
        }
        w.lijf.replaceChildren(w.inhoud.el);
    }

    /** Waar dit venster nu staat, voor de volgende keer. Alleen op desktop heeft een venster een eigen plek. */
    function bewaarPlek(w) {
        if (!onthoud || schil() !== "desktop") return;
        if (w.x === undefined) plek(w);
        onthoud.schrijf(w.app.id, { x: Math.round(w.x), y: Math.round(w.y), b: Math.round(w.b), h: Math.round(w.h), vol: w.vol, snap: w.snap });
    }

    function volgende(w) {
        return opHoogte().find((x) => x !== w) || null;
    }

    function weg(w, sluiten) {
        const binnen = w.el.contains(document.activeElement);
        const ander = schil() === "pocket" ? null : volgende(w);
        if (sluiten) wins = wins.filter((x) => x !== w);
        else w.min = true;
        if (actief === w) actief = ander;
        w.bezig = !rustig();
        w.el.inert = true;
        animeer(w.el, { opacity: 1, transform: "none" }, { opacity: 0, transform: sluiten ? "scale(.97)" : "translateY(24px) scale(.96)" }, 140).then(() => {
            w.bezig = false;
            w.el.inert = false;
            if (sluiten) w.el.remove();
            else if (w.min) w.el.hidden = true;
        });
        if (sluiten && w.inhoud.stop) w.inhoud.stop("dicht");
        teken();
        if (binnen) {
            if (actief) naarBinnen(actief);
            else leeg(w.app);
        }
    }

    /* ---------- vorm veranderen ---------- */
    function verander(w, hoe) {
        const van = w.el.getBoundingClientRect();
        hoe();
        z += 1;
        w.z = z;
        actief = w;
        teken();
        const naar = w.el.getBoundingClientRect();
        if (van.width && naar.width) {
            animeer(w.el, { transformOrigin: "0 0", transform: `translate(${van.left - naar.left}px, ${van.top - naar.top}px) scale(${van.width / naar.width}, ${van.height / naar.height})` }, { transformOrigin: "0 0", transform: "none" }, 160);
        }
    }
    const zet = (w, vol, kant) => {
        verander(w, () => { w.vol = vol; w.snap = kant; });
        bewaarPlek(w);
    };
    function wisselGroot(w) {
        if (schil() === "pocket") return;
        if (w.vol || (schil() === "desktop" && w.snap)) zet(w, false, null);
        else zet(w, true, null);
    }

    /** Windows-toets met een pijl: links en rechts een helft, omhoog groot, omlaag terug en daarna weg. */
    function metWindowsToets(pijl) {
        const w = actief;
        if (!w || schil() !== "desktop") return false;
        if (pijl === "ArrowLeft") zet(w, false, "links");
        else if (pijl === "ArrowRight") zet(w, false, "rechts");
        else if (pijl === "ArrowUp") zet(w, true, null);
        else if (w.vol || w.snap) zet(w, false, null);
        else weg(w, false);
        return true;
    }

    function menu(w, bij, opener) {
        const vrij = schil() === "desktop";
        const los = vrij && !w.vol && !w.snap;
        fly.menu([
            { naam: "Move", icoon: "move", uit: !los, doe: () => metPijlen(w, "move") },
            { naam: "Resize", icoon: "size", uit: !los, doe: () => metPijlen(w, "size") },
            null,
            ...Object.entries(SNAPS).map(([kant, naam]) => ({ naam, icoon: `snap${kant}`, uit: !vrij, doe: () => zet(w, false, kant) })),
            { naam: w.vol ? "Restore" : "Maximise", icoon: w.vol ? "restore" : "max", doe: () => wisselGroot(w) },
            { naam: "Minimise", icoon: "min", doe: () => weg(w, false) },
            null,
            { naam: "Close", icoon: "close", doe: () => weg(w, true) }
        ], { bij, opener, label: `${w.titel} window` });
    }

    /** Slepen zonder muis: pijltjes bewegen, Enter houdt het, Escape zet het terug. Gaat de focus ergens anders heen, dan is het klaar. */
    function metPijlen(w, soort) {
        const oud = { x: w.x, y: w.y, b: w.b, h: w.h };
        meld(`Arrow keys ${soort === "move" ? "move" : "resize"} the window. Enter keeps it, Escape puts it back.`);
        w.kop.focus({ preventScroll: true });
        w.el.classList.add("is-toets");
        const klaar = () => {
            w.el.classList.remove("is-toets");
            document.removeEventListener("keydown", toets, true);
            document.removeEventListener("pointerdown", klaar, true);
            w.kop.removeEventListener("blur", klaar);
            // Alleen als er iets veranderd is: Escape zet het terug.
            if (wins.includes(w) && ["x", "y", "b", "h"].some((k) => w[k] !== oud[k])) bewaarPlek(w);
        };
        function toets(e) {
            if (!wins.includes(w)) return klaar();
            const s = e.shiftKey ? 4 : STAP;
            const dx = { ArrowLeft: -s, ArrowRight: s }[e.key] || 0;
            const dy = { ArrowUp: -s, ArrowDown: s }[e.key] || 0;
            if (e.key === "Escape") Object.assign(w, oud);
            if (e.key !== "Escape" && e.key !== "Enter" && !dx && !dy) return undefined;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape" || e.key === "Enter") klaar();
            const v = vlak();
            if (soort === "move") {
                w.x = klem(w.x + dx, 0, Math.max(0, v.b - 96));
                w.y = klem(w.y + dy, 0, Math.max(0, v.h - 40));
            } else {
                w.b = klem(w.b + dx, MIN_B, Math.max(MIN_B, v.b - w.x));
                w.h = klem(w.h + dy, MIN_H, Math.max(MIN_H, v.h - w.y));
            }
            return teken();
        }
        document.addEventListener("keydown", toets, true);
        document.addEventListener("pointerdown", klaar, true);
        w.kop.addEventListener("blur", klaar);
    }

    /* ---------- muis en vinger ---------- */
    function volgPointer(doel, e, beweeg, einde) {
        const op = (ev) => {
            doel.removeEventListener("pointermove", beweeg);
            doel.removeEventListener("pointerup", op);
            doel.removeEventListener("pointercancel", op);
            einde(ev.type === "pointerup" ? ev : null);
        };
        doel.setPointerCapture(e.pointerId);
        doel.addEventListener("pointermove", beweeg);
        doel.addEventListener("pointerup", op);
        doel.addEventListener("pointercancel", op);
    }

    function snapBij(e, r) {
        const kant = e.clientX <= r.left + 10 ? "links" : e.clientX >= r.right - 10 ? "rechts" : null;
        if (kant) {
            if (e.clientY <= r.top + HOEK) return `${kant}boven`;
            return e.clientY >= r.bottom - HOEK ? `${kant}onder` : kant;
        }
        if (e.clientY > r.top + 6) return null;
        if (e.clientX <= r.left + HOEK) return "linksboven";
        return e.clientX >= r.right - HOEK ? "rechtsboven" : "vol";
    }

    function sleep(w, e) {
        if (schil() !== "desktop" || e.button !== 0 || e.target.closest("button")) return;
        const r = werk.getBoundingClientRect();
        const start = { x: e.clientX, y: e.clientY };
        let af = null;
        volgPointer(w.balk, e, (ev) => {
            if (!af) {
                if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
                const p = vorm(w);
                if (w.vol || w.snap) {
                    // Een vastgeklikt venster komt los onder de aanwijzer, op zijn eigen maat.
                    const deel = (start.x - r.left - p.x) / p.b;
                    w.vol = false;
                    w.snap = null;
                    const los = vorm(w);
                    w.x = Math.round(start.x - r.left - deel * los.b);
                    w.y = p.y;
                } else {
                    w.x = p.x;
                    w.y = p.y;
                }
                af = { x: start.x - w.x, y: start.y - w.y };
                w.el.classList.add("is-sleep");
            }
            const v = vlak();
            w.x = Math.round(klem(ev.clientX - af.x, 96 - w.b, v.b - 96));
            w.y = Math.round(klem(ev.clientY - af.y, 0, v.h - 40));
            const kant = snapBij(ev, r);
            snap.hidden = !kant;
            if (kant) snap.dataset.kant = kant;
            teken();
        }, (ev) => {
            const kant = ev && af ? snapBij(ev, r) : null;
            snap.hidden = true;
            w.el.classList.remove("is-sleep");
            if (kant) zet(w, kant === "vol", kant === "vol" ? null : kant);
            else if (af) bewaarPlek(w);
        });
    }

    function schaal(w, rand, e) {
        if (schil() !== "desktop" || e.button !== 0) return;
        e.preventDefault();
        const o = vorm(w);
        const v = vlak();
        Object.assign(w, { vol: false, snap: null, x: o.x, y: o.y, b: o.b, h: o.h });
        w.el.classList.add("is-sleep");
        volgPointer(e.currentTarget, e, (ev) => {
            const dx = ev.clientX - e.clientX;
            const dy = ev.clientY - e.clientY;
            if (rand.includes("e")) w.b = Math.round(klem(o.b + dx, MIN_B, v.b - o.x));
            if (rand.includes("s")) w.h = Math.round(klem(o.h + dy, MIN_H, v.h - o.y));
            if (rand.includes("w")) {
                w.x = Math.round(klem(o.x + dx, 0, o.x + o.b - MIN_B));
                w.b = o.x + o.b - w.x;
            }
            if (rand.includes("n")) {
                w.y = Math.round(klem(o.y + dy, 0, o.y + o.h - MIN_H));
                w.h = o.y + o.h - w.y;
            }
            teken();
        }, () => {
            w.el.classList.remove("is-sleep");
            bewaarPlek(w);
        });
    }

    /* ---------- het venster zelf ---------- */
    function bouw(w) {
        const id = nieuwId("os-w");
        const knop = (naam, ic, doe, klasse = "") => h("button", { type: "button", class: `os-icoonknop ${klasse}`, "aria-label": naam, title: naam, onclick: doe }, icoon(ic));
        w.titel = w.app.naam;
        w.kop = h("h2", { id, tabindex: "-1", text: w.app.naam });
        w.sub = h("span", { class: "os-title-sub" });
        w.max = knop("Maximise", "max", () => wisselGroot(w), "os-max");
        w.menuKnop = h("button", { type: "button", class: "os-icoonknop os-winmenu", "aria-label": `${w.titel} window menu`, "aria-haspopup": "menu", "aria-expanded": "false",
            onclick: () => menu(w, w.menuKnop, w.menuKnop) }, icoon(w.app.icoon));
        w.balk = h("header", { class: "os-title" },
            knop("Back", "back", () => { actief = null; teken(); leeg(w.app); }, "os-back"),
            w.menuKnop, h("div", { class: "os-title-tekst" }, w.kop, w.sub),
            h("div", { class: "os-title-knoppen" }, hulp && w.app.id !== "help" && knop(`Help for ${w.app.naam}`, "help", () => hulp(w.app.id), "os-hulpknop"),
                knop("Minimise", "min", () => weg(w, false), "os-min"), w.max, knop("Close", "close", () => weg(w, true), "os-sluit")));
        w.lijf = h("div", { class: "os-win-lijf" });
        w.el = h("section", { class: "os-win", "data-app": w.app.id, "aria-labelledby": id }, h("div", { class: "os-win-vlak" }, w.balk, w.lijf),
            RANDEN.map((r) => h("div", { class: "os-rand", "data-rand": r, "aria-hidden": "true", onpointerdown: (e) => schaal(w, r, e) })));
        w.el.addEventListener("pointerdown", () => { if (actief !== w) kies(w, false); }, true);
        w.el.addEventListener("focusin", () => { if (actief !== w && !w.min) kies(w, false); });
        w.balk.addEventListener("pointerdown", (e) => sleep(w, e));
        w.balk.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) wisselGroot(w); });
        w.balk.addEventListener("contextmenu", (e) => { e.preventDefault(); menu(w, { x: e.clientX, y: e.clientY }, null); });
    }

    return {
        open,
        kies,
        teken,
        lijst: opVolgorde,
        actief: () => actief,
        zichtbaar,
        sluit: (w) => weg(w, true),
        minimaliseer: (w) => weg(w, false),
        /** Voor een link van buiten: groot, maar dat is geen keuze van de speler om te onthouden. */
        maximaliseer: (w) => { if (!w.vol) verander(w, () => { w.vol = true; w.snap = null; }); },
        metWindowsToets,
        /** Alleen pocket: terug naar een van de schermen zonder app. */
        naarHuis() { actief = null; teken(); },
        titel(w, titel, sub) {
            w.titel = titel || w.app.naam;
            w.kop.textContent = w.titel;
            w.sub.textContent = sub || "";
            w.menuKnop.setAttribute("aria-label", `${w.titel} window menu`);
            naVerandering();
        },
        draai(stap) {
            const alle = opVolgorde();
            if (!alle.length) return;
            const i = alle.indexOf(actief);
            const w = alle[i < 0 ? 0 : (i + stap + alle.length) % alle.length];
            kies(w, false);
            naarBinnen(w);
        },
        /** Na een schilwissel: wat bovenop lag, is de actieve app. */
        herstel() {
            if (!actief && schil() !== "pocket") actief = opHoogte()[0] || null;
            teken();
        },
        stop() { for (const w of wins) if (w.inhoud.stop) w.inhoud.stop("uit"); wins = []; }
    };
}
