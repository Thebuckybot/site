/* profile.html, "Your card" and "Reminders" (My Profile version 1, 30-12-2026; it replaces the card editor of v2/cards.html).
   THE BOT STAYS THE ONLY WRITER (ADR 0016): this page asks. It reads the catalogue and your own state, asks for a preview of
   what you chose, and saves per part when you press Save changes. It never sends a user id: the server takes you from the
   session. Behind the flag `kaart_editor`.

   SAVING. One request per changed card part and per changed group, one after the other. A part that fails stays unsaved, with
   the reason in the bar; "Saved" is only said when everything went through. A 504 may have worked: read again before saying
   anything. A 401 saves nothing more; your preview is kept in this tab until you log in again. */
import { el } from "../../js/kaart-opbouw.js";
import { loginUrl } from "../../js/sessie.js";
import { TRAAG, v1 } from "./profile-api.js";
import { herinneringenKort, inhoudKort, tekenHerinneringen, tekenInhoud } from "./profile-inhoud.js";
import { houdFocus, lookKort, tekenLook } from "./profile-look.js";
import * as st from "./profile-stand.js";
import { maakVoorbeeld } from "./profile-voorbeeld.js";
import { toast } from "./v3-componenten.js";

/** What you read for a refusal or a fault, per error code of the API. */
const REDEN = {
    tier_required: "That needs a premium tier you do not have right now.",
    level_required: "Your level is too low for that.",
    buy_in_discord: "Buy that one in Discord with +cardstyle.",
    economy_banned: "You are banned from the Bucky economy. Ask in the support server.",
    unknown_item: "That item does not exist any more.",
    not_owned: "You do not own that yet.",
    not_on_card: "That does not fit on this card.",
    not_earned: "You have not earned that yet. Reload the page for the current list.",
    not_available: "Titles and achievements are switched off right now.",
    busy: "Your profile is busy for a moment. Try again.",
    bad_request: "That did not look right. Reload the page and try again.",
    no_profile: "Play once in Discord first, then come back.",
    no_discord: "This account has no Discord account, so there are no cards to change.",
    bot_unavailable: "Saving is paused while Bucky restarts. Try again in a minute.",
    bot_timeout: "Bucky did not answer in time.",
    bad_origin: "This request did not come from Bucky's website. Reload the page and try again.",
};
const DICHT = "Changing your card on the website is not open yet. In Discord, +profile, +balance and +cardstyle do it.";
const OPNIEUW_NA = 15000;

export function maakKaarten({ features, speler, uitgelogd }) {
    const $ = (sel) => document.querySelector(sel);
    const vakken = { look: $("[data-look]"), inhoud: $("[data-inhoud]"), herinneringen: $("[data-herinneringen]") };
    const balk = $("[data-balk]");
    const blad = $("[data-blad]");
    /* Keyboard: while the bar is up, a focused control is scrolled to above it and the page gets that room at the end
       (v3-profile.css). The height is measured, because the bar grows with its reasons and wraps on a phone. */
    if ("ResizeObserver" in window) {
        new ResizeObserver(() => document.documentElement.style.setProperty("--mp-balk", `${balk.offsetHeight}px`)).observe(balk);
    }
    let bezig = false;
    let fouten = [];
    let notitie = "";
    let sessieVoorbij = false;
    let botWeg = false;
    let botKlok = 0;
    let geladen = false;
    /* Phone: the "Preview" button is there once the preview at the top is out of sight, so it never lies over it. */
    let voorbeeldInBeeld = "IntersectionObserver" in window;
    if (voorbeeldInBeeld) {
        new IntersectionObserver((metingen) => {
            voorbeeldInBeeld = metingen[metingen.length - 1].intersectionRatio >= 0.35;
            tekenBalk();
        }, { threshold: [0, 0.35] }).observe($("[data-voorbeeld]"));
    }

    const voorbeeld = maakVoorbeeld({ speler, opSessie: sessie, opBot: zetBot });
    voorbeeld.kader($("[data-voorbeeld]"), { kiesWeergave });
    voorbeeld.kader($("[data-blad-voorbeeld]"), { kiesWeergave });

    function kiesWeergave(weergave) {
        if (st.S.weergave === weergave) return;
        st.S.weergave = weergave;
        st.S.paskamer = null;
        teken();
        voorbeeld.plan();
    }

    function verander() {
        fouten = [];
        notitie = "";
        teken();
        voorbeeld.plan();
    }

    /** A choice in "What your profile shows" is seen on the profile card. */
    function veranderInhoud() {
        st.S.weergave = "profiel";
        verander();
    }

    /* ---- drawing ------------------------------------------------------------ */
    function teken() {
        if (st.S.staat && st.S.catalogus) {
            houdFocus(vakken.look, () => tekenLook(vakken.look, { verander }));
            if (st.S.inst) {
                houdFocus(vakken.inhoud, () => tekenInhoud(vakken.inhoud, { verander: veranderInhoud }));
                houdFocus(vakken.herinneringen, () => tekenHerinneringen(vakken.herinneringen, { verander }));
            }
            $("[data-kort='look']").textContent = lookKort();
            $("[data-kort='inhoud']").textContent = inhoudKort();
            $("[data-kort='herinneringen']").textContent = herinneringenKort();
            voorbeeld.teken();
        }
        tekenBalk();
    }

    function tekenBalk() {
        const n = st.aantal();
        const tonen = geladen && (n > 0 || fouten.length > 0 || sessieVoorbij || Boolean(notitie));
        balk.hidden = !tonen;
        document.body.classList.toggle("mp-met-balk", tonen);
        const zin = n ? `${n} change${n === 1 ? "" : "s"} not saved` : sessieVoorbij ? "Not saved" : "";
        const live = $("[data-aantal-live]");
        if (live.textContent !== zin) live.textContent = zin;
        $("[data-balk-aantal]").textContent = zin;

        const uitleg = $("[data-balk-uitleg]");
        if (sessieVoorbij) {
            uitleg.replaceChildren("Your session has ended, so nothing more was saved. ",
                el("a", { href: loginUrl("profile.html") }, "Log in again"), " to keep editing.");
        } else if (botWeg) {
            uitleg.textContent = "Saving is paused while Bucky restarts. You can keep choosing.";
        } else if (notitie) {
            uitleg.textContent = notitie;
        } else if (!n) {
            uitleg.textContent = "";
        } else {
            uitleg.textContent = st.raaktKaart() ? "Your card in Discord stays as it is until you save." : "Nothing changes in Discord until you save.";
        }
        $("[data-balk-fouten]").replaceChildren(...fouten.map((f) => el("li", {}, f)));
        for (const knop of document.querySelectorAll("[data-bewaar]")) {
            knop.disabled = bezig || botWeg || sessieVoorbij || !n;
            if (bezig) knop.setAttribute("aria-busy", "true");
            else knop.removeAttribute("aria-busy");
        }
        for (const knop of document.querySelectorAll("[data-ongedaan]")) knop.disabled = bezig || !n;
        $("[data-blad-status]").textContent = [bezig ? "Saving..." : uitleg.textContent, ...fouten].filter(Boolean).join(" ");
        $("[data-voorbeeld-open]").hidden = tonen || !geladen || voorbeeldInBeeld;
    }

    /* ---- the bot and the session -------------------------------------------- */
    function zetBot(bereikbaar) {
        if (bereikbaar === !botWeg) return;
        botWeg = !bereikbaar;
        clearInterval(botKlok);
        if (botWeg) botKlok = setInterval(() => { voorbeeld.vergeet(); voorbeeld.plan(true); }, OPNIEUW_NA);
        tekenBalk();
    }

    function sessie() {
        sessieVoorbij = true;
        st.bewaarConcept();
        tekenBalk();
    }

    /* ---- saving ------------------------------------------------------------- */
    /** Returns true when saving has to stop here. */
    function weigering(r, wat) {
        if (r.status === 401) { sessie(); return true; }
        if (r.status === 429 || r.code === "rate_limited") {
            fouten.push(`Too many changes. Try again in ${r.retry || 10} seconds.`);
            return true;
        }
        if (r.feature) { fouten.push("Changing your card on the website was just switched off. Nothing more was saved."); return true; }
        if (r.netwerk) { fouten.push("We could not reach Bucky. Nothing more was saved. Try again."); return true; }
        // During an economy ban the sentence of Bucky says until when and why.
        const eigen = r.code === "economy_banned" ? r.bericht : null;
        fouten.push(`${wat}: ${eigen || REDEN[r.code] || "That did not work. Nothing was saved."}`);
        if (r.code === "bot_unavailable") { zetBot(false); return true; }
        return false;
    }

    async function herlees() {
        const [staat, inst] = await Promise.all([v1("/api/v1/me/kaart"), v1("/api/v1/me/kaart/instellingen")]);
        if (staat.ok && staat.data && staat.data.per_kaart) st.S.staat = staat.data;
        if (inst.ok && inst.data) st.S.inst = inst.data;
        return staat.ok && inst.ok;
    }

    /** One save. `gelukt()` says, after reading again, whether a request that timed out did arrive. */
    async function stuur(pad, lichaam, wat, gelukt) {
        const r = await v1(pad, { methode: "POST", lichaam, deadline: TRAAG });
        if (r.ok && r.data) return { ok: true, data: r.data };
        if (r.status === 504 || r.code === "bot_timeout") {
            if (!(await herlees())) {
                fouten.push(`${wat}: we could not confirm whether that was saved. Reload the page to check.`);
                return { stop: true };
            }
            if (gelukt()) return { ok: true, data: null };
            fouten.push(`${wat}: Bucky did not answer in time, so it was not saved. Try again.`);
            return {};
        }
        return { stop: weigering(r, wat) };
    }

    async function bewaar() {
        if (bezig || botWeg || !st.aantal()) return;
        bezig = true;
        fouten = [];
        notitie = "";
        const metKaart = st.raaktKaart();
        const looks = new Set();                        // the cards of which a look or the bank display was saved
        let gelukt = 0;
        let gestopt = false;
        tekenBalk();
        try {
            for (const kaart of st.KAARTEN) {
                for (const [cat, id] of Object.entries({ ...st.S.wijzig[kaart] })) {
                    if (gestopt) continue;
                    const wat = `${st.CAT_NAAM[cat]} (${st.KAART_NAAM[kaart]} card)`;
                    const u = await stuur("/api/v1/me/kaart/keuze", { kaart, item_id: id }, wat,
                        () => st.opgeslagen(kaart, cat) === id || st.getoond(kaart, cat) === id);
                    gestopt = Boolean(u.stop);
                    if (!u.ok) continue;
                    gelukt += 1;
                    looks.add(kaart);
                    delete st.S.wijzig[kaart][cat];
                    if (u.data) {
                        if (u.data.per_kaart) st.S.staat.per_kaart[kaart] = u.data.per_kaart;
                        if (u.data.item) st.S.staat.items[u.data.item.id] = u.data.item.status;
                    }
                }
            }
            for (const deel of Object.keys(st.S.delen)) {
                if (gestopt) break;
                const waarde = st.S.delen[deel];
                const u = await stuur("/api/v1/me/kaart/instellingen", { deel, waarde }, st.DEEL_NAAM[deel],
                    () => (deel === "herinneringen" ? Object.entries(waarde).every(([k, v]) => st.bewaard(deel)[k] === v)
                        : JSON.stringify(st.bewaard(deel)) === JSON.stringify(waarde)));
                gestopt = Boolean(u.stop);
                if (!u.ok) continue;
                gelukt += 1;
                if (deel === "bank_modus") looks.add("bank");
                delete st.S.delen[deel];
                if (u.data) st.S.inst = u.data;
            }
            if (gelukt && !sessieVoorbij) {
                await herlees();
                st.opschonen();
                voorbeeld.vergeet();
            }
        } finally {
            bezig = false;
            teken();
        }
        voorbeeld.plan(true);
        if (!fouten.length && !sessieVoorbij && !gestopt) {
            // Classic shows titles and achievements as text, but no looks: do not promise a changed card then.
            if ([...looks].some(st.isClassic)) toast("Saved. You use the Classic style, so Discord shows text only.");
            else toast(metKaart ? "Saved. Your card in Discord is updated." : "Saved.");
            if (blad.open) blad.close();
        }
    }

    function ongedaan() {
        st.ongedaan();
        verander();
    }

    /* ---- loading ------------------------------------------------------------ */
    function toonMelding(inhoud) {
        const vak = $("[data-kaart-melding]");
        vak.hidden = !inhoud;
        vak.replaceChildren(...(inhoud || []));
        for (const deel of document.querySelectorAll("[data-kaart-deel]")) deel.hidden = Boolean(inhoud);
    }

    function dicht() {
        toonMelding([el("p", {}, DICHT)]);
        $("[data-kolom]").hidden = true;
        vakken.herinneringen.replaceChildren(el("p", { class: "mp-klein" }, "Reminders on the website are not open yet. In Discord: +profile, then Settings."));
        $("[data-kort='herinneringen']").textContent = "Not open yet";
        $("[data-voorbeeld-open]").hidden = true;
        $("[data-privacy-kaart]").textContent = "Your Discord card shows your level, shards and bank to anyone who opens your profile. "
            + "Net worth, stack, range, achievements and statistics are your choice in Discord: +profile, then Settings.";
    }

    function mislukt(tekst) {
        const opnieuw = el("button", { type: "button", class: "btn btn--page btn-line" }, "Retry");
        opnieuw.addEventListener("click", laad);
        toonMelding([el("div", { role: "alert" }, el("div", { class: "ui-error" }, el("p", {}, tekst), opnieuw))]);
        $("[data-kolom]").hidden = true;
        vakken.herinneringen.replaceChildren(el("p", { class: "mp-klein" }, tekst));
        $("[data-kort='herinneringen']").textContent = "";
    }

    function inhoudMislukt(r) {
        const tekst = (r.code && REDEN[r.code]) || "Could not load these settings.";
        for (const doel of [vakken.inhoud, vakken.herinneringen]) {
            const opnieuw = el("button", { type: "button", class: "btn btn--page btn-line" }, "Retry");
            opnieuw.addEventListener("click", laad);
            doel.replaceChildren(el("div", { role: "alert" }, el("div", { class: "ui-error" }, el("p", {}, tekst), opnieuw)));
        }
    }

    async function laad() {
        geladen = false;
        if (features.kaart_editor !== true) return dicht();
        toonMelding([el("p", { class: "mp-klein", role: "status" }, "Loading your card...")]);
        const [staat, catalogus, inst] = await Promise.all([
            v1("/api/v1/me/kaart"), v1("/api/v1/kaart/catalogus"), v1("/api/v1/me/kaart/instellingen")]);
        if ([staat, catalogus, inst].some((r) => r.status === 401)) return uitgelogd();
        if (staat.feature || catalogus.feature) return dicht();
        const fout = [staat, catalogus].find((r) => !r.ok);
        if (fout) return mislukt(fout.netwerk ? "We could not reach Bucky. Check your connection and try again." : REDEN[fout.code] || "Could not load your card.");
        if (!staat.data || !staat.data.per_kaart || !catalogus.data || !Array.isArray(catalogus.data.items)) {
            return mislukt("Bucky answered in a way we did not expect. Try again in a minute.");
        }
        st.S.staat = staat.data;
        st.S.catalogus = catalogus.data;
        st.S.inst = inst.ok ? inst.data : null;
        st.S.premium = features.premium === true;
        geladen = true;
        toonMelding(null);
        $("[data-kolom]").hidden = false;
        if (st.herstelConcept()) notitie = "We kept your unsaved preview. Nothing is saved until you press Save changes.";
        teken();
        if (!st.S.inst) inhoudMislukt(inst);
        voorbeeld.plan(true);
    }

    /* ---- the buttons and the sheet on a phone -------------------------------- */
    for (const knop of document.querySelectorAll("[data-bewaar]")) knop.addEventListener("click", bewaar);
    for (const knop of document.querySelectorAll("[data-ongedaan]")) knop.addEventListener("click", ongedaan);
    for (const knop of document.querySelectorAll("[data-voorbeeld-open], [data-balk-voorbeeld]")) {
        knop.addEventListener("click", () => { voorbeeld.teken(); blad.showModal(); });
    }
    $("[data-blad-sluit]").addEventListener("click", () => blad.close());
    blad.addEventListener("click", (e) => { if (e.target === blad) blad.close(); });

    return { laad, aantal: () => st.aantal(), bewaarConcept: () => st.bewaarConcept() };
}
