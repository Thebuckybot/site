/* buckybot.app: the Cards tab of profile.html. A read-only overview: what you wear on each card and what you can still
   unlock, with a button to the card editor (v2/cards.html). Buying stays in Discord. Names are textContent (h()). */
import { h } from "../../vm/shell/dom.js";
import { getal, vraag } from "./profile-api.js";

const EDITOR = new URL("../../v2/cards.html", import.meta.url).href;

const KAARTEN = [["profiel", "Profile card"], ["saldo", "Balance card"], ["bank", "Bank card"]];
/** The names as `+cardstyle` shows them. */
const CAT_NAAM = {
    banner: "Banner", bankbanner: "Banner", divider: "Divider", titelachtergrond: "Title plaque", titelkader: "Avatar frame",
    avatar: "Avatar", kaartthema: "Card theme", rand: "Border", bankkaart: "Bank card skin",
};
const FOUT = {
    bot_unavailable: "Card details are paused while Bucky restarts. Try again in a minute.",
    bot_timeout: "Bucky did not answer in time.",
    busy: "Your profile is busy for a moment. Try again.",
    no_profile: "Play once in Discord first, then come back.",
    no_discord: "This account has no Discord account, so it has no cards.",
};
const WACHT = ["for_sale", "locked_level", "claimable", "locked_tier"];

function prijs(item, status) {
    const p = item.prijs || {};
    if (status === "claimable") return p.soort === "level" ? "Free at your level" : "Free to claim";
    if (status === "locked_tier") return `Needs ${item.tier || "a premium tier"}`;
    if (p.soort === "level") return `Level ${getal(p.bedrag)}`;
    if (p.soort === "shards") return `${getal(p.bedrag)} shards`;
    if (p.soort === "cipher") return `${getal(p.bedrag)} Cipher`;
    return "Free";
}

/** With premium off nothing premium is offered, also not what a tier would unlock. */
const premiumItem = (item, status) => status === "locked_tier" || (item.prijs || {}).soort === "cipher";

function kaart(sleutel, titel, items, staat, premium) {
    const naam = new Map([...items, ...(staat.verborgen_bezit || [])].map((x) => [x.id, x.naam]));
    const getoond = ((staat.per_kaart || {})[sleutel] || {}).getoond || {};
    const draagt = Object.entries(getoond).filter(([cat]) => CAT_NAAM[cat] && !(sleutel === "saldo" && cat === "banner"));
    const nog = items.filter((x) => Array.isArray(x.kaarten) && x.kaarten.includes(sleutel) && !x.id.endsWith("_standaard")
        && getoond[x.categorie] !== x.id && WACHT.includes((staat.items || {})[x.id])
        && (premium || !premiumItem(x, staat.items[x.id])));
    return h("article", { class: "ui-card", "data-kaart": sleutel },
        h("h3", { class: "ui-h3", text: titel }),
        draagt.length
            ? h("dl", { class: "mp-draagt", "data-draagt": true }, draagt.flatMap(([cat, id]) => [h("dt", { text: CAT_NAAM[cat] }), h("dd", { text: naam.get(id) || "Standard" })]))
            : h("p", { class: "mp-klein", "data-draagt": true, text: "The standard look." }),
        nog.length
            ? h("details", {}, h("summary", { text: `Still to unlock (${nog.length})` }),
                h("ul", { class: "mp-nog", "data-nog": true }, nog.map((x) => h("li", {}, h("strong", { text: x.naam }),
                    h("span", { text: CAT_NAAM[x.categorie] || x.categorie }), h("span", { class: "ui-badge", text: prijs(x, staat.items[x.id]) })))))
            : h("p", { class: "mp-klein", text: "Nothing left to unlock here." }));
}

export function maakKaarten({ paneel, features, uitgelogd }) {
    let gevraagd = false;

    function toon(...inhoud) {
        paneel.replaceChildren(h("section", { class: "ui-card", "aria-labelledby": "h-kaarten" }, h("h2", { class: "ui-h2", id: "h-kaarten", text: "Your cards" }), ...inhoud));
    }

    function mislukt(tekst) {
        toon(h("div", { role: "alert" }, h("div", { class: "ui-error" }, h("p", { text: tekst }),
            h("button", { type: "button", class: "btn btn--page btn-line", onclick: () => laad() }, "Retry"))));
    }

    async function laad() {
        if (features.kaart_editor !== true) {
            toon(h("p", { text: "The card editor on the website is not open yet. In Discord, +cardstyle changes your cards." }));
            return;
        }
        toon(h("p", { class: "mp-klein", role: "status", text: "Loading your cards…" }));
        const [catalogus, staat] = await Promise.all([vraag("/api/v1/kaart/catalogus"), vraag("/api/v1/me/kaart")]);
        if (catalogus.status === 401 || staat.status === 401) return void uitgelogd();
        const fout = [catalogus, staat].find((r) => r.body.ok !== true);
        if (fout) return void mislukt(FOUT[fout.body.error && fout.body.error.code] || "Could not load your cards.");
        const items = (catalogus.body.data && catalogus.body.data.items) || [];
        const premium = features.premium === true;
        toon(h("p", { class: "mp-klein", text: "This is what you wear now, and what you can still unlock. Buying is in Discord with +cardstyle." }),
            h("p", {}, h("a", { class: "btn btn--page btn-red", href: EDITOR, text: "Open the card editor" })));
        paneel.append(...KAARTEN.map(([sleutel, titel]) => kaart(sleutel, titel, items, staat.body.data, premium)));
    }

    return { zorg() { if (!gevraagd) { gevraagd = true; laad(); } } };
}
