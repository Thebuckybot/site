/**
 * De bedieningen van Settings (ontwerp-vm.md 39): echte knoppen en velden, elk met een naam. Iedere bouwer geeft { el, teken }: `lees()` zegt
 * wat er nu geldt, en na elke verandering zet `teken` het scherm daarop, zonder iets te vervangen waar de focus op staat.
 */
import { h, nieuwId, zetMaten } from "../shell/dom.js";

/** Een rij keuzerondjes. `naam` is wat een schermlezer hoort, `opties` zijn [waarde, tekst]. */
export function segment({ naam, opties, lees, kies }) {
    const groep = nieuwId("os-set-seg");
    const rondjes = opties.map(([waarde]) => h("input", { type: "radio", name: groep, value: waarde, onchange: () => kies(waarde) }));
    const el = h("fieldset", { class: "os-segment is-zonder-kop", "data-n": opties.length }, h("legend", { text: naam }),
        opties.map(([, tekst], i) => h("label", {}, rondjes[i], h("span", { text: tekst }))));
    return { el, teken: () => { const nu = String(lees()); for (const r of rondjes) r.checked = r.value === nu; } };
}

export function keuzelijst({ naam, opties, lees, kies }) {
    const el = h("select", { class: "os-keus", "aria-label": naam, onchange: (e) => kies(e.target.value) }, opties.map(([waarde, tekst]) => h("option", { value: waarde, text: tekst })));
    return { el, teken: () => { const nu = String(lees()); if (el.value !== nu) el.value = nu; } };
}

/**
 * Een schakelaar met het woord On of Off ernaast (kleur alleen zegt niet genoeg). Het woord staat buiten de knop: de naam van de knop is de
 * instelling, en die moet bevatten wat er zichtbaar in staat (WCAG 2.5.3). Een klik op het woord telt als een klik op de knop.
 */
export function wissel(knop) {
    const woord = h("span", { class: "os-wissel-woord", "aria-hidden": "true" });
    return { el: h("label", { class: "os-wissel" }, woord, knop), teken: (aan) => { knop.setAttribute("aria-checked", String(aan)); woord.textContent = aan ? "On" : "Off"; } };
}

export function schakel({ naam, lees, kies, uit }) {
    const knop = h("button", { type: "button", role: "switch", class: "os-schakel is-los", "aria-label": naam, "aria-disabled": uit ? "true" : null, onclick: () => { if (!uit) kies(knop.getAttribute("aria-checked") !== "true"); } },
        h("i", { "aria-hidden": "true" }));
    const w = wissel(knop);
    return { el: w.el, teken: () => w.teken(Boolean(lees())) };
}

export function schuif({ naam, min, max, stap = 1, toon, lees, kies }) {
    const uit = h("output", { class: "os-schuif-waarde" });
    const veld = h("input", { type: "range", class: "os-schuif", min, max, step: stap, "aria-label": naam, oninput: () => kies(Number(veld.value)) });
    return {
        el: h("div", { class: "os-schuifvak" }, veld, uit),
        teken: () => {
            const nu = lees();
            if (Number(veld.value) !== nu) veld.value = String(nu);
            uit.textContent = toon(nu);
            veld.setAttribute("aria-valuetext", toon(nu));
        }
    };
}

/**
 * Keuzerondjes die je ziet in plaats van leest: accentkleuren en achtergronden. `beeld(item)` tekent het vakje, `item.naam` is wat er onder
 * staat (of alleen voorgelezen wordt).
 */
export function stalen({ naam, items, lees, kies, beeld, klasse = "", metNaam = false }) {
    const groep = nieuwId("os-set-staal");
    const rondjes = items.map((i) => h("input", { type: "radio", name: groep, value: i.id, onchange: () => kies(i.id) }));
    const el = h("fieldset", { class: `os-stalen ${klasse}` }, h("legend", { class: "os-lezer", text: naam }),
        items.map((i, n) => h("label", { title: i.name }, rondjes[n], beeld(i), h("span", { class: metNaam ? "os-staal-naam" : "os-lezer", text: i.name }))));
    return { el, teken: () => { const nu = lees(); for (const r of rondjes) r.checked = r.value === nu; } };
}

/** Een vlak in een kleur die uit de vaste lijst van het register komt. */
export function kleurvlak(hex) {
    const el = h("span", { class: "os-staal-kleur", "aria-hidden": "true" });
    zetMaten(el, { "--kleur": hex });
    return el;
}
