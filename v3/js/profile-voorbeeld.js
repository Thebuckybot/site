/* profile.html: the preview, "as Discord shows it". The layout comes from the bot (js/kaart-opbouw.js); this file draws the
   Discord message around it and asks for a new preview when your unsaved choices change. One request at a time, a short wait
   while you are still clicking, and a pause when the server says it is too many. */
import { el, plaatImg, tekenOpbouw } from "../../js/kaart-opbouw.js";
import { TRAAG, v1 } from "./profile-api.js";
import { S, WEERGAVEN, gewijzigdIn, isClassic, voorbeeldVerzoek } from "./profile-stand.js";

const DEBOUNCE = 350;
const MASCOTTE = "v3/img/bucky-mark-96.webp";
const REDEN = {
    bot_unavailable: "The preview is paused while Bucky restarts.",
    bot_timeout: "Bucky did not answer in time.",
    busy: "Your profile is busy for a moment.",
};

export function maakVoorbeeld({ speler, opSessie, opBot }) {
    const kaders = [];
    const laatste = { profiel: null, saldo: null };        // {sleutel, data}
    let pod = "donker";
    let bezig = false;
    let opnieuw = false;
    let pauzeTot = 0;
    let klok = 0;
    let aftel = 0;

    function zetStatus(tekst) {
        for (const k of kaders) k.status.textContent = tekst || "";
    }

    function kader(doel, { kiesWeergave }) {
        const knop = (w) => el("button", { type: "button", class: "mp-seg-knop", "data-weergave": w }, WEERGAVEN[w].label);
        const seg = el("div", { class: "mp-seg", role: "group", "aria-label": "Which card" }, knop("profiel"), knop("saldo"));
        const podKnop = el("button", { type: "button", class: "ui-chip", "data-pod-knop": true });
        const badge = el("p", { class: "ui-badge ui-badge--warn", "data-vb-badge": true, hidden: true });
        const tijd = el("span", { class: "kc-bericht-tijd" });
        const vak = el("div", { class: "kc-bericht-kaart", "data-vb-kaart": true });
        const bericht = el("div", { class: "kc-bericht", "data-pod": pod },
            el("img", { class: "kc-bericht-avatar", src: MASCOTTE, alt: "", width: "40", height: "40" }),
            el("div", { class: "kc-bericht-inhoud" },
                el("p", { class: "kc-bericht-kop" }, el("strong", {}, "Bucky"), el("span", { class: "kc-bericht-app" }, "APP"), tijd),
                vak));
        const status = el("p", { class: "mp-klein", role: "status", "data-vb-status": true });
        const commando = el("strong", {});
        const herkomst = el("span", {});
        const noot = el("p", { class: "mp-klein" }, herkomst, "built from the bot's own layout. Your numbers are live. In Discord: ", commando);
        const classic = el("p", { class: "mp-noot", "data-vb-classic": true, hidden: true },
            "You use the Classic style, so Discord shows text only. Change it with ", el("code", {}, "+cardstyle"), ".");
        doel.replaceChildren(el("div", { class: "mp-vb-kop" }, seg, podKnop), badge, classic, bericht, status, noot);
        const k = { seg, podKnop, badge, tijd, vak, bericht, status, commando, classic, herkomst };
        seg.addEventListener("click", (e) => {
            const b = e.target.closest("[data-weergave]");
            if (b) kiesWeergave(b.dataset.weergave);
        });
        podKnop.addEventListener("click", () => { pod = pod === "donker" ? "licht" : "donker"; teken(); });
        kaders.push(k);
        return k;
    }

    function tekenKaart(vak, data) {
        const { naam, avatarUrl } = speler();
        if (!data) {
            vak.replaceChildren(el("p", { class: "kc-bericht-laden" }, "Loading your preview..."));
        } else if (data.opbouw) {
            tekenOpbouw(vak, data.opbouw, { platen: data.platen || {}, avatarUrl, naam });
        } else {
            // The bot could not describe the message: show the pictures of the card one below the other.
            const platen = Object.entries(data.platen || {}).map(([sleutel, p]) => plaatImg(p, sleutel, "kc-dc-media")).filter(Boolean);
            vak.replaceChildren(el("div", { class: "kc-dc" }, el("p", { class: "kc-dc-klein" }, "Simple preview: the layout is not available right now."), ...platen));
        }
    }

    function teken() {
        const w = S.weergave;
        const data = laatste[w] && laatste[w].data;
        const nu = new Date();
        const tijd = `Today at ${String(nu.getHours()).padStart(2, "0")}:${String(nu.getMinutes()).padStart(2, "0")}`;
        const paskamer = S.paskamer && (S.paskamer.kaart === w || (w === "saldo" && S.paskamer.kaart === "bank"));
        for (const k of kaders) {
            for (const b of k.seg.querySelectorAll("[data-weergave]")) b.setAttribute("aria-pressed", String(b.dataset.weergave === w));
            k.podKnop.textContent = pod === "donker" ? "Discord: dark" : "Discord: light";
            k.bericht.dataset.pod = pod;
            k.tijd.textContent = tijd;
            k.commando.textContent = WEERGAVEN[w].commando;
            k.classic.hidden = !isClassic(w);
            k.herkomst.textContent = isClassic(w) ? "The Styled look, " : "As Discord shows it, ";
            k.badge.hidden = !paskamer && !gewijzigdIn(w);
            k.badge.textContent = paskamer ? "Trying it on · not yours yet" : "Preview · not saved yet";
            tekenKaart(k.vak, data);
        }
    }

    async function haal() {
        if (!S.staat) return;
        if (bezig) { opnieuw = true; return; }
        const verzoek = voorbeeldVerzoek();
        const sleutel = JSON.stringify(verzoek);
        if (laatste[verzoek.kaart] && laatste[verzoek.kaart].sleutel === sleutel) return void teken();
        if (Date.now() < pauzeTot) return;                  // the countdown asks again
        bezig = true;
        zetStatus("Updating the preview...");
        const r = await v1("/api/v1/me/kaart/preview", { methode: "POST", lichaam: verzoek, deadline: TRAAG });
        bezig = false;
        if (r.ok && r.data) {
            laatste[verzoek.kaart] = { sleutel, data: r.data };
            zetStatus("");
            opBot(true);
        } else if (r.status === 401) {
            zetStatus("");
            opSessie();
        } else if (r.status === 429 || r.code === "rate_limited") {
            wacht(r.retry || 10);
        } else {
            const botWeg = r.netwerk || r.code === "bot_unavailable" || r.code === "bot_timeout";
            zetStatus(REDEN[r.code] || "The preview is unavailable right now.");
            if (botWeg) opBot(false);
        }
        teken();
        if (opnieuw) { opnieuw = false; plan(); }
    }

    function wacht(seconden) {
        pauzeTot = Date.now() + seconden * 1000;
        clearInterval(aftel);
        const stap = () => {
            const rest = Math.ceil((pauzeTot - Date.now()) / 1000);
            if (rest > 0) return void zetStatus(`The preview updates again in ${rest} seconds.`);
            clearInterval(aftel);
            zetStatus("");
            haal();
        };
        aftel = setInterval(stap, 1000);
        stap();
    }

    function plan(direct = false) {
        clearTimeout(klok);
        teken();
        klok = setTimeout(haal, direct ? 0 : DEBOUNCE);
    }

    /** After a save: the same request now gives another picture. Keep the old one on screen until the new one is there. */
    function vergeet() {
        for (const l of Object.values(laatste)) if (l) l.sleutel = "";
    }

    return { kader, teken, plan, vergeet };
}
