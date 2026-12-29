/** Apps: alle apps van de VM in een lijst, met een zoekveld. Enter opent de eerste. */
import { h } from "../dom.js";
import { icoon } from "../icons.js";

const STAAT = { offline: "Offline", soon: "Soon" };
const RANG = { offline: 1, soon: 2 };

/** Zoekt in naam, id en uitleg. Wat werkt staat voor wat nog dicht is. */
export function filterApps(apps, vraag) {
    const v = vraag.trim().toLowerCase();
    return apps.filter((a) => !v || [a.naam, a.id, a.uitleg].some((t) => (t || "").toLowerCase().includes(v)))
        .sort((a, b) => (RANG[a.staat] || 0) - (RANG[b.staat] || 0));
}

export const appsApp = {
    id: "apps",
    naam: "Apps",
    icoon: "apps",
    maat: [560, 520],
    uitleg: "Every app in the VM, with a search field.",
    maak(ctx) {
        const alle = ctx.apps();
        const veld = h("input", { type: "search", "aria-label": "Search apps", placeholder: "Search apps", autocomplete: "off", spellcheck: "false", enterkeyhint: "go" });
        const lijst = h("ul", { class: "os-applijst", "aria-label": "Apps" });
        const voet = h("p", { class: "os-files-voet", "aria-live": "polite" });
        const teken = () => {
            const nu = filterApps(alle, veld.value);
            lijst.replaceChildren(...nu.map((a) => h("li", {}, h("button", { type: "button", class: "os-rij", "data-id": a.id, onclick: () => ctx.open(a.id) },
                h("span", { class: "os-tegel" }, icoon(a.icoon)),
                h("span", { class: "os-rij-naam" }, h("strong", { text: a.naam }), h("span", { class: "os-stiltekst", text: a.uitleg })),
                a.staat && h("span", { class: "os-merkje", text: STAAT[a.staat] })))));
            voet.textContent = nu.length ? `${nu.length} of ${alle.length} shown. Press Enter to open the first one.` : "Nothing by that name.";
        };
        veld.addEventListener("input", teken);
        veld.addEventListener("keydown", (e) => {
            const eerste = lijst.querySelector("button");
            if (!eerste || (e.key !== "Enter" && e.key !== "ArrowDown")) return;
            e.preventDefault();
            if (e.key === "Enter") eerste.click();
            else eerste.focus();
        });
        lijst.addEventListener("keydown", (e) => {
            const knoppen = [...lijst.querySelectorAll("button")];
            const i = knoppen.indexOf(document.activeElement);
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            (e.key === "ArrowUp" && i === 0 ? veld : knoppen[Math.min(i + (e.key === "ArrowDown" ? 1 : -1), knoppen.length - 1)]).focus();
        });
        teken();
        return { el: h("div", { class: "os-appsvak" }, h("div", { class: "os-zoek" }, icoon("search"), veld), lijst, voet), focus: () => veld.focus({ preventScroll: true }) };
    }
};
