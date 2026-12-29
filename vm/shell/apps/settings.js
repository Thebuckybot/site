/**
 * Settings (stap S-2 en S-3, ontwerp-vm.md 32): links de categorieën met het zoekveld, rechts de pagina. Smal (een telefoon, of een
 * smal venster) zijn het twee schermen: eerst de lijst, na een tik de pagina met een terugknop. Wat er staat komt uit
 * vm/settings/rijen.js, de bediening uit settings-rijen.js.
 */
import { CATEGORIEEN, RIJEN, categorie, rijenVoor, zoekRijen } from "../../settings/rijen.js";
import { zoekInstellingen } from "../../settings/zoeken.js";
import { h, nieuwId } from "../dom.js";
import { icoon } from "../icons.js";
import { BOUWERS, ZONDER_REGISTER, haalOrg } from "./settings-rijen.js";

const SMAL = 560;
const GEVONDEN_MS = 2600;
const FOCUSBAAR = "button:not([aria-disabled=true]):not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href]";
const typt = (doel) => Boolean(doel && doel.closest && doel.closest("input, textarea, select, [contenteditable]"));
/** De rijen waarvan "Reset desktop settings" de sleutels terugzet. */
const HERSTELBAAR = () => RIJEN.filter((r) => !r.later).flatMap((r) => r.sleutels);
/** Kun je hier iets aan veranderen? Niet bij wat er nog niet is, en niet bij wat op dit scherm niet bestaat. */
const teZetten = (r) => !r.later && !r.vast;

export const settingsApp = {
    id: "settings",
    naam: "Settings",
    icoon: "settings",
    maat: [920, 620],
    vast: true,
    uitleg: "Appearance, your account, privacy and security.",
    maak(ctx) {
        const { inst, user, avatar } = ctx;
        let pagina = "account";
        let stap = "lijst";
        let smal = ctx.schil() === "pocket";
        let org;
        let verversers = [];
        let stoppers = [];
        let metRegister = false;
        let gevonden = [];
        let keus = -1;

        /* ---------- zijbalk en zoeken ---------- */
        const lijstId = nieuwId("os-set-treffers");
        const veld = h("input", { type: "search", class: "os-set-veld", role: "combobox", "aria-label": "Search settings", "aria-autocomplete": "list", "aria-controls": lijstId, "aria-expanded": "false", placeholder: "Search settings", autocomplete: "off", spellcheck: "false" });
        const treffers = h("ul", { id: lijstId, class: "os-set-treffers", role: "listbox", "aria-label": "Results", hidden: true });
        const zoekvak = h("div", { class: "os-set-zoek" }, veld, treffers);
        const catKnoppen = CATEGORIEEN.map((c) => h("button", { type: "button", "data-cat": c.id, onclick: () => kies(c.id) },
            icoon(c.icoon), h("span", { class: "os-set-catnaam", text: c.naam }), h("span", { class: "os-set-samen", text: c.samenvatting })));
        const cats = h("ul", { class: "os-set-cats" }, catKnoppen.map((k) => h("li", {}, k)));
        const zij = h("nav", { class: "os-set-zij", "aria-label": "Settings" }, h("div", { class: "os-set-wie" }, avatar(user), h("strong", { text: user.username })), zoekvak, cats);

        /* ---------- de pagina ---------- */
        const terug = h("button", { type: "button", class: "os-icoonknop os-set-terug", "aria-label": "All settings", title: "All settings", onclick: naarLijst }, icoon("back"));
        const titel = h("h2", { tabindex: "-1" });
        const inhoud = h("div", { class: "os-set-inhoud" });
        const voet = h("div", { class: "os-set-voet" });
        const detail = h("section", { class: "os-set-detail", tabindex: "0", "aria-label": "Settings page" }, h("header", { class: "os-set-kop" }, terug, titel), inhoud, voet);
        const el = h("div", { class: "os-settings", role: "group", "aria-label": "Settings" }, zij, detail);

        const pocket = () => ctx.schil() === "pocket";
        const zichtbaar = () => rijenVoor({ pocket: pocket(), org: Boolean(org && org.naam) }).filter((r) => inst.klaar() || ZONDER_REGISTER.has(r.id));
        const helpers = { inst, ga: (cat, id) => openRij({ cat, id }), org: () => org, herstelbaar: HERSTELBAAR };

        function weergave() {
            el.dataset.weergave = smal ? "smal" : "breed";
            el.dataset.stap = stap;
            for (const k of catKnoppen) {
                if (k.dataset.cat === pagina && !(smal && stap === "lijst")) k.setAttribute("aria-current", "page");
                else k.removeAttribute("aria-current");
            }
        }

        function teken() {
            for (const s of stoppers.splice(0)) s();
            verversers = [];
            metRegister = inst.klaar();
            titel.textContent = categorie(pagina).naam;
            const rijen = zichtbaar().filter((r) => r.cat === pagina);
            const groepen = [...new Set(rijen.map((r) => r.groep))];
            inhoud.replaceChildren(...groepen.map((groep) => h("section", { class: "os-set-groep" },
                h("h3", { text: groep }), rijen.filter((r) => r.groep === groep).map(bouwRij))));
            const gast = h("p", { class: "os-set-gast", text: "Guest mode: your settings live in this tab only." });
            inhoud.prepend(gast);
            verversers.push(() => { gast.hidden = ctx.opslag.stand() !== "gast"; });
            if (!inst.klaar()) inhoud.append(h("div", { class: "os-set-geladen" }, h("p", { text: "Some settings did not load." }), h("button", { type: "button", class: "os-knop", onclick: () => inst.laad() }, h("span", { text: "Try again" }))));

            const sleutels = rijen.filter(teZetten).flatMap((r) => r.sleutels);
            const alles = sleutels.length > 0 && h("button", { type: "button", class: "os-knop", onclick: () => {
                inst.herstel(sleutels);
                ctx.zeg(`${categorie(pagina).naam} is back to the defaults.`);
            } }, icoon("undo"), h("span", { text: "Reset this page to defaults" }));
            voet.replaceChildren(...(alles ? [alles] : []));
            if (alles) verversers.push(() => { alles.hidden = !inst.klaar() || sleutels.every((s) => inst.standaard(s)); });
            ververs();
        }

        function bouwRij(r) {
            const id = nieuwId("os-set-rij");
            const b = BOUWERS[r.id](ctx, helpers);
            let reset = null;
            if (r.sleutels.length && teZetten(r)) {
                reset = h("button", { type: "button", class: "os-set-reset", "aria-label": `Reset ${r.label}`, onclick: () => {
                    const doel = b.el.matches(FOCUSBAAR) ? b.el : b.el.querySelector(FOCUSBAAR);
                    if (doel) doel.focus({ preventScroll: true });
                    inst.herstel(r.sleutels);
                    ctx.zeg(`${r.label} is back to the default.`);
                } }, h("span", { text: "Reset" }));
                verversers.push(() => { reset.hidden = r.sleutels.every((s) => inst.standaard(s)); });
            }
            if (r.vast) for (const el of b.el.querySelectorAll("button, input, select")) el.disabled = true;
            if (b.teken) verversers.push(b.teken);
            if (b.stop) stoppers.push(b.stop);
            return h("div", { class: `os-set-rij${b.blok ? " is-blok" : ""}${teZetten(r) ? "" : " is-later"}`, "data-rij": r.id, role: "group", "aria-labelledby": id },
                h("div", { class: "os-set-tekst" }, h("p", { id, class: "os-set-label", text: r.label }), r.uitleg && h("p", { class: "os-stiltekst", text: r.uitleg })),
                h("div", { class: "os-set-doen" }, b.el, reset));
        }

        function ververs() {
            if (inst.klaar() !== metRegister) return teken();
            for (const v of verversers) v();
            return null;
        }

        function kies(id, focus = true) {
            const zelfde = id === pagina && stap === "detail";
            pagina = id;
            stap = "detail";
            sluitZoek();
            if (!zelfde) {
                teken();
                detail.scrollTop = 0;
            }
            weergave();
            if (smal && focus) titel.focus({ preventScroll: true });
        }

        function naarLijst() {
            stap = "lijst";
            weergave();
            catKnoppen.find((k) => k.dataset.cat === pagina).focus({ preventScroll: true });
        }

        cats.addEventListener("keydown", (e) => {
            const i = catKnoppen.indexOf(document.activeElement);
            const naar = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: catKnoppen.length - 1 }[e.key];
            if (i < 0 || naar === undefined) return;
            e.preventDefault();
            catKnoppen[(naar + catKnoppen.length) % catKnoppen.length].focus();
        });

        /* ---------- zoeken ---------- */
        function sluitZoek() {
            treffers.hidden = true;
            treffers.replaceChildren();
            gevonden = [];
            keus = -1;
            veld.setAttribute("aria-expanded", "false");
            veld.removeAttribute("aria-activedescendant");
        }
        function markeer() {
            [...treffers.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === keus)));
            const li = treffers.children[keus];
            if (li) veld.setAttribute("aria-activedescendant", li.id);
            else veld.removeAttribute("aria-activedescendant");
        }
        function zoek() {
            const q = veld.value.trim();
            if (!q) return sluitZoek();
            gevonden = zoekInstellingen(zoekRijen(zichtbaar(), inst), q);
            keus = gevonden.length ? 0 : -1;
            treffers.replaceChildren(...(gevonden.length ? gevonden.map(({ rij, stuk }) => h("li", { id: nieuwId("os-set-treffer"), role: "option", onclick: () => openRij(rij), onpointerdown: (e) => e.preventDefault() },
                h("span", { class: "os-set-treffer" }, stuk ? [rij.label.slice(0, stuk[0]), h("mark", { text: rij.label.slice(...stuk) }), rij.label.slice(stuk[1])] : rij.label),
                h("span", { class: "os-stiltekst", text: `${rij.catNaam}, ${rij.groep}` })))
                : [h("li", { id: nieuwId("os-set-treffer"), role: "option", "aria-disabled": "true", class: "os-set-geen", text: `No settings match "${q}".` })]));
            treffers.hidden = false;
            veld.setAttribute("aria-expanded", "true");
            markeer();
            ctx.zeg(gevonden.length === 1 ? "1 result" : `${gevonden.length} results`);
            return null;
        }
        function openRij(rij) {
            veld.value = "";
            kies(rij.cat, false);
            const doel = inhoud.querySelector(`[data-rij="${rij.id}"]`);
            if (!doel) return;
            // Niet scrollIntoView: die schuift ook de schil zelf. Vergroting (Scale) telt mee in de maten.
            const vak = detail.getBoundingClientRect();
            const factor = detail.offsetHeight ? vak.height / detail.offsetHeight : 1;
            detail.scrollTop += (doel.getBoundingClientRect().top - vak.top) / factor - Math.max(0, (detail.clientHeight - doel.offsetHeight) / 3);
            doel.classList.add("is-gevonden");
            setTimeout(() => doel.classList.remove("is-gevonden"), GEVONDEN_MS);
            const veldje = doel.querySelector(FOCUSBAAR);
            if (veldje) veldje.focus({ preventScroll: true });
            else {
                doel.tabIndex = -1;
                doel.focus({ preventScroll: true });
            }
        }
        veld.addEventListener("input", zoek);
        veld.addEventListener("focus", zoek);
        veld.addEventListener("keydown", (e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!gevonden.length) return;
                keus = (keus + (e.key === "ArrowDown" ? 1 : -1) + gevonden.length) % gevonden.length;
                markeer();
            } else if (e.key === "Enter") {
                e.preventDefault();
                if (gevonden[keus]) openRij(gevonden[keus].rij);
            } else if (e.key === "Escape" && (!treffers.hidden || veld.value)) {
                e.preventDefault();
                e.stopPropagation();
                if (!treffers.hidden) sluitZoek();
                else veld.value = "";
            }
        });
        zoekvak.addEventListener("focusout", (e) => { if (!zoekvak.contains(e.relatedTarget)) sluitZoek(); });

        /** "/" en Ctrl+K, zolang dit het voorste venster is. */
        const sneltoets = (e) => {
            if (!el.isConnected || !ctx.voor() || e.defaultPrevented) return;
            const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !typt(e.target);
            if (!slash && !(e.ctrlKey && !e.altKey && e.key.toLowerCase() === "k")) return;
            e.preventDefault();
            if (smal && stap === "detail") naarLijst();
            veld.focus({ preventScroll: true });
        };
        document.addEventListener("keydown", sneltoets);

        const meter = new ResizeObserver(() => {
            if (!el.clientWidth) return;
            const nu = pocket() || el.clientWidth < SMAL;
            if (nu === smal) return;
            smal = nu;
            teken();
            weergave();
        });
        meter.observe(el);

        const losInst = inst.bij(ververs);
        inst.laad();
        haalOrg().then((o) => {
            org = o;
            if (!el.isConnected) return;
            if (pagina === "personalisation" && o && o.naam) teken();
            else ververs();
        });

        /** Vanaf buiten: een pagina, en eventueel een rij daarop. */
        function vraag(v) {
            if (!v || !categorie(v.pagina)) return false;
            if (v.rij) openRij({ cat: v.pagina, id: v.rij });
            else kies(v.pagina);
            return true;
        }
        teken();
        weergave();
        vraag(ctx.vraag);

        return {
            el,
            vraag,
            /** De terugknop van de telefoon: eerst de zoekresultaten dicht, dan van een pagina terug naar de lijst. */
            terug() {
                if (!treffers.hidden) sluitZoek();
                else if (smal && stap === "detail") naarLijst();
                else return false;
                return true;
            },
            stop() {
                losInst();
                meter.disconnect();
                document.removeEventListener("keydown", sneltoets);
                for (const s of stoppers.splice(0)) s();
            }
        };
    }
};
