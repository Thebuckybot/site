/* profile.html, the groups "What your profile shows" and "Reminders". The same choices as +profile in Discord (Customise and
   Settings); the server decides what you have earned. Names are textContent. */
import { el } from "../../js/kaart-opbouw.js";
import * as st from "./profile-stand.js";

function hint(tekst) {
    return el("p", { class: "mp-klein" }, tekst);
}

function titelVeld(titels, verander) {
    const select = el("select", { class: "ui-select", id: "mp-titel", "data-focus": "titel" },
        el("option", { value: "" }, "No title"), ...titels.verdiend.map((t) => el("option", { value: t.key }, t.naam)));
    select.value = st.huidig("titel");
    select.addEventListener("change", () => { st.zetDeel("titel", select.value); verander(); });
    return el("div", { class: "ui-field" }, el("label", { class: "ui-label", for: "mp-titel" }, "Title"), select,
        hint(`${titels.verdiend.length} of ${titels.totaal} earned. Titles are earned in Discord.`));
}

/** Chips with a remove button and a "+ Add" list, for achievements (max 3) and statistics (max 4). */
function chipVeld({ deel, label, keuze, max, verander, uitleg, leeg }) {
    const nu = st.huidig(deel);
    const naam = new Map(keuze.map((k) => [k.key, k.naam]));
    const chips = nu.map((key) => {
        const weg = el("button", { type: "button", class: "mp-chip-weg", "aria-label": `Remove ${naam.get(key) || key}`, "data-focus": `${deel}-${key}` }, "×");
        weg.addEventListener("click", () => { st.zetDeel(deel, nu.filter((k) => k !== key)); verander(deel); });
        return el("li", { class: "mp-chip" }, el("span", {}, naam.get(key) || key), weg);
    });
    const rest = keuze.filter((k) => !nu.includes(k.key));
    if (nu.length < max && rest.length) {
        const select = el("select", { class: "mp-toevoegen", "aria-label": `Add to ${label.toLowerCase()}`, "data-focus": `${deel}-add` },
            el("option", { value: "" }, "+ Add"), ...rest.map((k) => el("option", { value: k.key }, k.waarde === undefined ? k.naam : `${k.naam} (${k.waarde})`)));
        select.addEventListener("change", () => {
            if (!select.value) return;
            st.zetDeel(deel, [...st.huidig(deel), select.value]);
            verander(deel);
        });
        chips.push(el("li", {}, select));
    }
    const hoeveel = !keuze.length ? leeg : nu.length >= max ? `${nu.length} of ${max}. Remove one to pick another.` : `${nu.length} of ${max}. ${uitleg}`;
    return el("div", { class: "mp-veld", "data-deel": deel }, el("p", { class: "ui-label", id: `mp-${deel}` }, label),
        el("ul", { class: "mp-chips", "aria-labelledby": `mp-${deel}` }, ...chips), hint(hoeveel));
}

function schakelaar({ label, uitleg, aan, focus, wissel }) {
    const vink = el("input", { type: "checkbox", role: "switch", "data-focus": focus, checked: aan || null });
    vink.checked = aan;
    vink.addEventListener("change", () => wissel(vink.checked));
    return el("label", { class: "ui-switch mp-schakel" },
        el("span", { class: "mp-schakel-tekst" }, el("span", {}, label), uitleg ? el("span", { class: "mp-klein" }, uitleg) : null), vink);
}

export function tekenInhoud(doel, { verander }) {
    const i = st.S.inst;
    if (!i) return;
    const onderdelen = [];
    if (i.titels && i.achievements && i.statistieken) {
        onderdelen.push(el("div", { class: "mp-twee-vakken" }, titelVeld(i.titels, verander),
            chipVeld({ deel: "achievements", label: "Achievements on your card", keuze: i.achievements.verdiend, max: i.achievements.max,
                       verander, uitleg: "Earned in Discord.", leeg: "You have not earned an achievement yet." })));
        onderdelen.push(chipVeld({ deel: "statistieken", label: "Statistics", keuze: i.statistieken.keuze, max: i.statistieken.max,
                                   verander, uitleg: "Others see these numbers.", leeg: "There are no statistics to show yet." }));
    } else {
        onderdelen.push(hint("Titles and achievements are switched off right now."));
    }
    const zichtbaar = st.huidig("zichtbaar");
    onderdelen.push(el("fieldset", { class: "mp-groep" }, el("legend", { class: "ui-label" }, "What others see on your card"),
        el("div", { class: "mp-schakelaars" }, ...i.blokken.map((b) => schakelaar({
            label: st.BLOK_NAAM[b.id] || b.naam,
            uitleg: b.id === "networth" ? "Still shown on +balance and the leaderboard" : "",
            aan: zichtbaar.includes(b.id),
            focus: `blok-${b.id}`,
            wissel: (aan) => {
                const nu = st.huidig("zichtbaar").filter((k) => k !== b.id);
                st.zetDeel("zichtbaar", aan ? [...nu, b.id] : nu);
                verander();
            },
        }))), hint("Level, shards and bank always stay on your profile.")));
    doel.replaceChildren(...onderdelen);
}

export function tekenHerinneringen(doel, { verander }) {
    const i = st.S.inst;
    if (!i) return;
    const nu = st.huidig("herinneringen");
    const onderdelen = [el("div", { class: "mp-schakelaars" }, ...st.HERINNERINGEN.map(([key, label, uitleg]) => schakelaar({
        label, uitleg, aan: Boolean(nu[key]), focus: `herinnering-${key}`,
        wissel: (aan) => { st.zetDeel("herinneringen", { [key]: aan }); verander(); },
    })))];
    if (i.bounty) {
        onderdelen.push(el("p", { class: "mp-noot" }, `Weekly bounty: you are ${i.bounty.meedoen ? "" : "not "}on the list. Change it in Discord: `,
            el("code", {}, "+profile"), ", then Settings."));
    }
    doel.replaceChildren(...onderdelen);
}

export function inhoudKort() {
    const i = st.S.inst;
    if (!i) return "";
    if (!i.titels) return "What others see";
    const titel = i.titels.verdiend.find((t) => t.key === st.huidig("titel"));
    const n = st.huidig("achievements").length;
    const m = st.huidig("statistieken").length;
    return `${titel ? titel.naam : "No title"} · ${n} achievement${n === 1 ? "" : "s"} · ${m} statistic${m === 1 ? "" : "s"}`;
}

export function herinneringenKort() {
    if (!st.S.inst) return "";
    const nu = st.huidig("herinneringen");
    const naam = { vote: "vote", daily: "daily", work: "work" };
    const aan = st.HERINNERINGEN.filter(([k]) => nu[k]).map(([k]) => naam[k]);
    const uit = st.HERINNERINGEN.filter(([k]) => !nu[k]).map(([k]) => naam[k]);
    if (!uit.length) return "All on";
    if (!aan.length) return "All off";
    const tekst = `${aan.join(" and ")} on, ${uit.join(" and ")} off`;
    return tekst[0].toUpperCase() + tekst.slice(1);
}
