/* profile.html, the group "Card look": the bank choice of +balance, the chips per part and the tiles. Drawn again after every
   change; the keyboard stays on the control you used (data-focus). Names are textContent; a picture comes only from the API
   host (veiligeUrl). Choosing changes the preview, never Discord: that is Save changes. */
import { el, veiligeUrl, zetKleur } from "../../js/kaart-opbouw.js";
import { getal } from "./profile-api.js";
import * as st from "./profile-stand.js";

const REDEN_SLOT = {
    for_sale: "Buy it in Discord with +cardstyle.",
    locked_level: "You unlock it at that level.",
    locked_tier: "It needs a premium tier you do not have right now.",
};

let slotOpen = null;                  // whether "Still to unlock" is open; null = not chosen yet (open on a wide screen)

/** Draw again and put the keyboard back where it was. */
export function houdFocus(doel, teken) {
    const actief = document.activeElement;
    const sleutel = actief && doel.contains(actief) ? actief.getAttribute("data-focus") : null;
    teken();
    if (sleutel) {
        const nieuw = doel.querySelector(`[data-focus="${CSS.escape(sleutel)}"]`);
        if (nieuw) nieuw.focus({ preventScroll: true });
    }
}

/** A row of radios: one in the tab order, the arrows move and choose. */
export function radios(groep) {
    const alle = [...groep.querySelectorAll("[role='radio']")];
    if (alle.length && !alle.some((r) => r.getAttribute("aria-checked") === "true")) alle[0].tabIndex = 0;
    groep.addEventListener("keydown", (e) => {
        const stap = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        const i = alle.indexOf(e.target);
        if (!stap || i < 0) return;
        e.preventDefault();
        const doel = alle[(i + stap + alle.length) % alle.length];
        doel.focus();
        doel.click();
    });
    return groep;
}

function prijs(x, status) {
    const p = x.prijs || {};
    if (status === "claimable") return p.soort === "level" ? "Free at your level" : "Free to claim";
    if (status === "locked_tier") return `Needs ${x.tier || "a premium tier"}`;
    if (p.soort === "level") return `Level ${getal(p.bedrag)}`;
    if (status === "owned") return "Owned";
    if (status === "free") return "Free";
    if (p.soort === "shards") return `${getal(p.bedrag)} shards`;
    if (p.soort === "cipher") return `${getal(p.bedrag)} Cipher`;
    return "Free";
}

function beeld(x) {
    const letter = () => el("span", { class: "mp-tegel-leeg", "aria-hidden": "true" }, String(x.naam).slice(0, 1).toUpperCase());
    const url = x.staal && typeof x.staal === "object" ? veiligeUrl(x.staal.stil) : null;
    if (url) {
        const img = el("img", { class: "mp-tegel-beeld", alt: "", width: "240", height: "108", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
        img.src = url;
        img.addEventListener("error", () => img.replaceWith(letter()), { once: true });
        return img;
    }
    if (!x.kleur) return letter();
    const k = x.kleur;
    const vlak = el("span", { class: "mp-tegel-kleur", "aria-hidden": "true" });
    zetKleur(vlak, "--sw-a", k.accent);
    zetKleur(vlak, "--sw-r", k.rand);
    if (Number.isInteger(k.dikte)) vlak.style.setProperty("--sw-d", `${k.dikte}px`);
    if (k.stijl) vlak.dataset.stijl = ["effen", "dubbel", "gloed"].includes(k.stijl) ? k.stijl : "effen";
    return vlak;
}

function tegel(x, kaart, cat, verander) {
    const status = st.statusVan(x.id);
    const nu = x.id === st.getoond(kaart, cat);
    const aan = x.id === st.gekozen(kaart, cat);
    const tekst = nu ? "On your card now" : prijs(x, status);
    const knop = el("button", {
        type: "button", class: "mp-tegel", role: "radio", "aria-checked": String(aan), tabindex: aan ? "0" : "-1",
        "data-item": x.id, "data-status": status, "data-focus": `tegel-${x.id}`,
    }, beeld(x), el("span", { class: "mp-tegel-naam" }, String(x.naam)),
       el("span", { class: nu ? "mp-tegel-status is-nu" : "mp-tegel-status" }, tekst));
    knop.addEventListener("click", () => { st.zetKaart(kaart, cat, x.id); verander(); });
    return knop;
}

function slotTegel(x, kaart, cat, verander) {
    const status = st.statusVan(x.id);
    const aan = Boolean(st.S.paskamer && st.S.paskamer.id === x.id && st.S.paskamer.cat === cat);
    const knop = el("button", {
        type: "button", class: "mp-tegel is-slot", "aria-pressed": String(aan), "data-item": x.id, "data-status": status,
        "data-focus": `slot-${x.id}`, title: REDEN_SLOT[status],
    }, beeld(x), el("span", { class: "mp-tegel-naam" }, String(x.naam)), el("span", { class: "mp-tegel-status" }, prijs(x, status)));
    knop.addEventListener("click", () => {
        st.S.paskamer = aan ? null : { kaart, cat, id: x.id };
        verander();
    });
    return knop;
}

function bankKeuze(verander) {
    const nu = st.huidig("bank_modus");
    const groep = el("div", { class: "mp-modi", role: "radiogroup", "aria-label": "How your bank shows on +balance" },
        ...st.BANK_MODI.map(([modus, naam, uitleg]) => {
            const knop = el("button", {
                type: "button", class: "mp-modus", role: "radio", "aria-checked": String(modus === nu), tabindex: modus === nu ? "0" : "-1",
                "data-modus": modus, "data-focus": `modus-${modus}`,
            }, el("strong", {}, naam), el("span", {}, uitleg));
            knop.addEventListener("click", () => { st.zetDeel("bank_modus", modus); verander(); });
            return knop;
        }));
    return [el("p", { class: "ui-label" }, "How your bank shows on +balance"), radios(groep)];
}

/** Draw the group into `doel`. `verander()` draws the page again and asks for a new preview. */
export function tekenLook(doel, { verander }) {
    const w = st.S.weergave;
    const cats = st.catsVan(w);
    if (!cats.some(([, c]) => c === st.S.cat[w])) st.S.cat[w] = cats.length ? cats[0][1] : st.S.cat[w];
    const cat = st.S.cat[w];
    const kaart = (cats.find(([, c]) => c === cat) || st.WEERGAVEN[w].cats[0])[0];
    const onderdelen = w === "saldo" && st.S.inst ? bankKeuze(verander) : [];

    onderdelen.push(el("div", { class: "mp-cats", role: "group", "aria-label": "What to change" }, ...cats.map(([k, c]) => {
        const anders = c in st.S.wijzig[k];
        const knop = el("button", { type: "button", class: "ui-chip", "aria-pressed": String(c === cat), "data-cat": c, "data-focus": `cat-${c}` },
            st.CAT_NAAM[c] || c, anders ? el("i", { class: "mp-anders", "aria-hidden": "true" }) : null,
            anders ? el("span", { class: "sr-only" }, " (changed, not saved)") : null);
        knop.addEventListener("click", () => { st.S.cat[w] = c; verander(); });
        return knop;
    })));

    const { kies, slot } = st.itemsVoor(kaart, cat);
    const naam = st.CAT_NAAM[cat] || cat;
    const groep = el("div", { class: "mp-tegels", role: "radiogroup", "aria-label": `${naam} for your ${st.KAART_NAAM[kaart]} card` },
        ...kies.map((x) => tegel(x, kaart, cat, verander)));
    onderdelen.push(radios(groep));
    if (!kies.length) onderdelen.push(el("p", { class: "mp-klein" }, "There is nothing to pick here yet."));
    // The bank card is not on +balance while the bank shows as plain text (the default).
    if (cat === "bankkaart" && st.huidig("bank_modus") === "tekst") {
        onderdelen.push(el("p", { class: "mp-noot", "data-bank-tekst": true }, "Your bank shows as plain text, so this card is not visible yet. "
            + (st.S.inst ? "Pick Bank card above." : "Change it with +cardstyle.")));
    }

    const keuze = st.alleItems().get(st.S.wijzig[kaart][cat] || "");
    if (keuze && st.statusVan(keuze.id) === "claimable") {
        onderdelen.push(el("p", { class: "mp-klein", "data-claim": true }, `${keuze.naam} is free for you. Saving adds it to your collection.`));
    }
    const bewaard = st.opgeslagen(kaart, cat);
    if (bewaard && bewaard !== st.getoond(kaart, cat)) {
        const item = st.alleItems().get(bewaard);
        onderdelen.push(el("p", { class: "mp-klein", "data-niet-getoond": true },
            `Saved, but not shown right now.${item && item.tier ? ` Shown again when your ${item.tier} tier is active.` : ""}`));
    }

    if (slot.length) {
        const open = slotOpen === null ? window.matchMedia("(min-width: 981px)").matches : slotOpen;
        const vak = el("details", { class: "mp-slot", open: open || (st.S.paskamer && st.S.paskamer.cat === cat) || null },
            el("summary", { "data-focus": "slot-kop" }, `Still to unlock (${slot.length}) · buy in Discord with +cardstyle`),
            el("div", { class: "mp-tegels" }, ...slot.map((x) => slotTegel(x, kaart, cat, verander))));
        vak.addEventListener("toggle", () => { slotOpen = vak.open; });
        onderdelen.push(vak);
    }

    const terug = el("button", { type: "button", class: "mp-linkknop", "data-focus": "gratis" }, "Back to the free look");
    terug.addEventListener("click", () => {
        for (const [k, c] of st.catsVan(w)) st.zetKaart(k, c, `${c}_standaard`);
        verander();
    });
    onderdelen.push(el("div", { class: "mp-look-voet" }, el("p", { class: "mp-klein" }, "Looks only. Nothing here changes your game."), terug));
    doel.replaceChildren(...onderdelen);
}

/** The line shown while the group is closed: "Silver Waves banner, Gold plaque". */
export function lookKort() {
    const items = st.alleItems();
    const delen = [["banner", "banner"], ["titelachtergrond", "plaque"]].map(([cat, woord]) => {
        const id = st.getoond("profiel", cat);
        const x = items.get(id);
        if (!x || id.endsWith("_standaard")) return null;
        return String(x.naam).toLowerCase().includes(woord) ? String(x.naam) : `${x.naam} ${woord}`;
    }).filter(Boolean);
    return delen.join(", ") || "Free look";
}
