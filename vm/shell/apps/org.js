/**
 * Organization: de bestaande app (vm/apps/OrgApp.js) in een venster van deze schil.
 *
 * Er verandert niets aan wat hij toont of ophaalt. De app verwacht de runtime van de arcade-VM; hiervan gebruikt hij alleen wie je
 * bent en welk venster voor staat, zodat hij stopt met verversen zodra er iets anders voor ligt.
 *
 * Hij tekent zichzelf elke 15 tot 30 seconden helemaal opnieuw. Wat daarbij verloren ging (waar je was gebleven en waar je
 * toetsenbord stond) zet dit bestand terug, en het geeft de tabs en het bericht hun naam voor een schermlezer.
 */
import { createOrgState, mountOrgApp, renderOrgApp, unmountOrgApp } from "../../apps/OrgApp.js";
import { zetHtml } from "../brug.js";
import { h } from "../dom.js";

const KNOPPEN = ["tab", "cat", "reply", "report", "delete", "cancel-reply", "join"].map((k) => `data-org-${k}`);

export function maak(ctx) {
    const venster = { id: "org", appState: createOrgState(ctx.user), view: {} };
    const stand = venster.appState;
    const runtime = { user: ctx.user, get activeWindowId() { return ctx.voor() ? "org" : "none"; } };
    const el = h("div", { class: "os-org" });
    const zoek = (s) => el.querySelector(s);
    let getekend = "";

    /** Waar het toetsenbord staat, als iets dat na het tekenen terug te vinden is. */
    function plek() {
        const nu = document.activeElement;
        if (!el.contains(nu)) return null;
        const naam = KNOPPEN.find((n) => nu.hasAttribute(n));
        return naam ? `[${naam}="${CSS.escape(nu.getAttribute(naam))}"]` : ".og-body";
    }

    function schik(tabsBij) {
        const tabs = zoek(".og-tabs");
        const lijf = zoek(".og-body");
        if (!lijf) return;
        lijf.tabIndex = 0;
        lijf.setAttribute("role", "region");
        lijf.setAttribute("aria-label", tabs ? tabs.querySelector(".is-active .og-tab-label").textContent.trim() : "Organization");
        const veld = zoek("[data-org-draft]");
        if (veld) veld.setAttribute("aria-label", "Message to your organization");
        const org = stand.data.overview;
        ctx.titel("Organization", stand.viewer && org ? org.name : "");
        if (!tabs) return;
        lijf.before(tabs);
        tabs.setAttribute("aria-label", "Organization");
        const hier = tabs.querySelector(".is-active");
        hier.setAttribute("aria-current", "page");
        for (const glyph of tabs.querySelectorAll(".og-tab-glyph")) glyph.setAttribute("aria-hidden", "true");
        // Op een smal scherm schuift de rij: haal de gekozen tab er helemaal in, zonder iets anders te laten schuiven.
        tabs.scrollLeft = tabsBij;
        const links = hier.offsetLeft - 24;
        const rechts = hier.offsetLeft + hier.offsetWidth + 24 - tabs.clientWidth;
        if (tabs.scrollLeft < rechts) tabs.scrollLeft = rechts;
        else if (tabs.scrollLeft > links) tabs.scrollLeft = links;
    }

    zetHtml(el, renderOrgApp(runtime, venster));
    mountOrgApp(runtime, venster, el);
    const teken = venster.view.refresh;
    venster.view.refresh = () => {
        const terug = plek();
        const boven = getekend === stand.tab && zoek(".og-body") ? zoek(".og-body").scrollTop : 0;
        const tabsBij = zoek(".og-tabs") ? zoek(".og-tabs").scrollLeft : 0;
        teken();
        schik(tabsBij);
        getekend = stand.tab;
        zoek(".og-body").scrollTop = boven;
        if (terug && !el.contains(document.activeElement)) (zoek(terug) || zoek(".og-body")).focus({ preventScroll: true });
    };
    schik(0);

    el.addEventListener("click", (e) => {
        // Antwoorden begint met typen, dus het toetsenbord gaat naar het veld.
        if (e.target.closest("[data-org-reply]") && zoek("[data-org-draft]")) zoek("[data-org-draft]").focus();
        if (!e.target.closest("[data-org-join]")) return;
        // Kiezen gebeurt in Discord. De knop deed in de arcade niets; hier zet hij het commando klaar om te plakken.
        const commando = "+chooseorg";
        const typ = () => ctx.meld(`Type ${commando} in Discord.`);
        if (!navigator.clipboard) typ();
        else navigator.clipboard.writeText(commando).then(() => ctx.meld(`Copied. Paste ${commando} in Discord.`), typ);
    });
    return { el, stop: () => unmountOrgApp(runtime, venster) };
}
