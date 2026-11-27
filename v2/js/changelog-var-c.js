/*
 * Variant C, "Minder vakken en knoppen": een tijdlijn. Een dunne verticale lijn met per release een punt; de berichten staan
 * als gewone tekst eronder. Geen kaarten, geen pillen, geen knoppen met rand. Een hele regel is klikbaar en klapt op de
 * plaats open (model "inline"), zonder dat de pagina verspringt. Filters zijn gewone woorden en de tags in de tekst zelf.
 * Toetsenbord: / zoekt, j en k bewegen, Enter opent, Esc sluit; een klein rustig hulpje toont dat.
 * Op een breed scherm staat de tijdlijn in een eigen kader (#cl-kader) dat zelf schuift, met de filters sticky erboven.
 * Alle logica zit in changelog.js; dit bestand bouwt alleen de pagina. Uiterlijk: css/changelog-c.css.
 */
const ZONDER_INVOER = /^(INPUT|TEXTAREA|SELECT)$/;

export default function ({ maak, soortKnoppen, laadBlok, meerVak, statusRegel }) {
    const rijen = () => [...document.querySelectorAll("#cl-releases a.cl-kaart-link")];
    return {
        model: "inline",
        titelNiveau: "h4",
        terugTekst: "Close",
        buurTekst: "pijl",
        tagKlikbaar: true,
        shell(root) {
            root.append(
                maak("div", { id: "cl-lijst" },
                    maak("header", { class: "cl-kop" },
                        maak("h1", { class: "title-l", id: "cl-titel", tabindex: "-1" }, "Changelog"),
                        maak("p", { class: "lead" }, "What changed in Bucky, release by release. In Discord, use ", maak("code", {}, "+changelog"), ".")),
                    // Een eigen kind van #cl-lijst (niet in de kop): anders heeft `sticky` geen ruimte om te blijven staan.
                    maak("form", { class: "cl-filters", id: "cl-filters", role: "search", "aria-label": "Filter updates" },
                        maak("fieldset", { class: "cl-veld" }, maak("legend", {}, "Show"),
                            maak("div", { class: "cl-chips", id: "cl-soorten" }, soortKnoppen())),
                        maak("fieldset", { class: "cl-veld", id: "cl-tagveld", hidden: true }, maak("legend", {}, "Tags"),
                            maak("div", { class: "cl-chips", id: "cl-tags" })),
                        maak("div", { class: "cl-zoekrij" },
                            maak("label", { for: "cl-zoek", class: "sr-only" }, "Search loaded updates"),
                            maak("input", { type: "search", id: "cl-zoek", placeholder: "Search", autocomplete: "off", maxlength: "80" }),
                            maak("button", { type: "button", class: "cl-knop", id: "cl-wis", hidden: true }, "Clear filters"))),
                    maak("p", { class: "cl-sneltoetsen" }, "Keys: ", maak("kbd", {}, "/"), " search · ", maak("kbd", {}, "j"), " ", maak("kbd", {}, "k"),
                        " move · ", maak("kbd", {}, "Enter"), " open · ", maak("kbd", {}, "Esc"), " close"),
                    statusRegel(),
                    maak("div", { id: "cl-kader", class: "cl-kader" },
                        maak("div", { id: "cl-detail", class: "cl-los", hidden: true }),
                        laadBlok(), maak("div", { id: "cl-releases", class: "cl-tijdlijn" })),
                    meerVak()));
            // Toetsenbordfocus in het kader mag niet achter de vastgeplakte filters verdwijnen (de pagina zelf kan
            // nog een stuk schuiven, tot de voet): dan schuift de pagina terug.
            document.getElementById("cl-kader").addEventListener("focusin", (e) => {
                const doel = e.target;
                requestAnimationFrame(() => {
                    const filters = document.getElementById("cl-filters");
                    if (getComputedStyle(filters).position !== "sticky" || !doel.isConnected || !doel.matches(":focus-visible")) return;
                    const vak = (doel.matches(".cl-kaart-link") ? doel.closest(".cl-kaart") : doel).getBoundingClientRect();
                    const onder = filters.getBoundingClientRect().bottom + 8;
                    if (vak.top < onder) window.scrollBy({ top: vak.top - onder, behavior: "instant" });
                });
            });
        },
        /** Het bericht staat in de eigen regel; zonder regel (nog niet geladen, of niet in de lijst) boven de lijst. */
        plek(slug) {
            const rij = document.querySelector(`[data-rij="${CSS.escape(slug)}"]`);
            return rij ? rij.querySelector(".cl-open") : null;
        },
        /** Klapt de regel van `slug` open en alle andere dicht. */
        zet(slug) {
            for (const li of document.querySelectorAll("[data-rij]")) {
                const open = li.querySelector(".cl-open");
                open.hidden = true;
                open.replaceChildren();
                li.classList.remove("is-open");
                li.querySelector(".cl-kaart-link").setAttribute("aria-expanded", "false");
            }
            const los = document.getElementById("cl-detail");
            los.hidden = true;
            los.replaceChildren();
            if (slug === null) return;
            const li = document.querySelector(`[data-rij="${CSS.escape(slug)}"]`);
            if (!li) { los.hidden = false; return; }
            li.classList.add("is-open");
            li.querySelector(".cl-open").hidden = false;
            li.querySelector(".cl-kaart-link").setAttribute("aria-expanded", "true");
        },
        /** Na elke lijst staan de regels weer dicht: de kern klapt het open bericht daarna weer open. */
        na() {
            for (const a of rijen()) if (!a.hasAttribute("aria-expanded")) a.setAttribute("aria-expanded", "false");
        },
        toets(e, { stand, terugNaarLijst, rijLink }) {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const doel = e.target;
            const invoer = doel.nodeType === 1 && (ZONDER_INVOER.test(doel.tagName) || doel.isContentEditable);
            if (e.key === "Escape") {
                if (invoer && doel.id === "cl-zoek" && doel.value) return;      // eerst het zoekwoord, daarna pas het bericht
                if (stand.getoond) { e.preventDefault(); terugNaarLijst(); }
                return;
            }
            if (invoer || e.shiftKey) return;
            if (e.key === "/") { e.preventDefault(); document.getElementById("cl-zoek").focus(); return; }
            if (e.key !== "j" && e.key !== "k") return;
            const lijst = rijen();
            if (!lijst.length) return;
            e.preventDefault();
            const nu = lijst.indexOf(doel.closest ? doel.closest("a.cl-kaart-link") : null);
            const open = stand.getoond ? lijst.indexOf(rijLink(stand.getoond)) : -1;
            const van = nu >= 0 ? nu : open;
            const naar = e.key === "j" ? Math.min(lijst.length - 1, van + 1) : Math.max(0, van < 0 ? 0 : van - 1);
            lijst[naar].focus({ preventScroll: true });
            lijst[naar].scrollIntoView({ block: "nearest", behavior: "instant" });
        },
    };
}
