/**
 * Panelen en menu's boven het bureaublad. Er is er altijd hoogstens een open.
 *
 * Sluiten kan met Escape, met een klik ernaast en door iets te kiezen. Niet op focusout: Safari geeft een aangeklikte knop geen
 * focus, en dan zou het paneel dichtklappen op de klik die iets moest doen.
 */
import { h, klem, zetMaten } from "./dom.js";
import { icoon } from "./icons.js";

export function maakFly(laag) {
    let open = null;
    /** Een menuknop sluit zijn menu zelf, met zijn eigen klik. Een rij met een contextmenu is geen knop voor een menu. */
    const isKnop = (opener) => opener && opener.hasAttribute("aria-expanded");

    function sluit(terug = true) {
        if (!open) return;
        const { el, opener } = open;
        open = null;
        el.remove();
        if (isKnop(opener)) opener.setAttribute("aria-expanded", "false");
        if (terug && opener && opener.isConnected) opener.focus({ preventScroll: true });
    }

    function toon(el, { opener, focus }) {
        const zelfde = open && open.opener && open.opener === opener;
        sluit(false);
        if (zelfde) {
            opener.focus({ preventScroll: true });
            return false;
        }
        open = { el, opener };
        laag.append(el);
        if (isKnop(opener)) opener.setAttribute("aria-expanded", "true");
        if (focus) focus();
        return true;
    }

    const buiten = (e) => {
        if (open && !open.el.contains(e.target) && !(isKnop(open.opener) && open.opener.contains(e.target))) sluit(false);
    };
    const toets = (e) => {
        if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            sluit();
        }
    };
    document.addEventListener("pointerdown", buiten, true);
    document.addEventListener("keydown", toets, true);

    /**
     * Een menu. `items`: { naam, icoon, doe, uit } of null voor een scheiding. Met `aan` (waar of niet waar) is het een keuze, en staat
     * er een vinkje bij wat gekozen is. `bij`: een element (het menu komt eronder of erboven) of { x, y }.
     */
    function menu(items, { bij, opener, label }) {
        const knoppen = [];
        const el = h("div", { class: "os-menu", role: "menu", "aria-label": label });
        for (const item of items) {
            if (!item) {
                el.append(h("div", { class: "os-menu-lijn", role: "separator" }));
                continue;
            }
            const keuze = item.aan !== undefined;
            const knop = h("button", { type: "button", role: keuze ? "menuitemradio" : "menuitem", tabindex: "-1", "aria-checked": keuze ? String(item.aan) : null, "aria-disabled": item.uit ? "true" : null, onclick: () => {
                if (item.uit) return;
                sluit();
                item.doe();
            } }, icoon(keuze ? "check" : item.icoon), h("span", { text: item.naam }));
            if (!item.uit) knoppen.push(knop);
            el.append(knop);
        }
        el.addEventListener("keydown", (e) => {
            const i = knoppen.indexOf(document.activeElement);
            const naar = { ArrowDown: (i + 1) % knoppen.length, ArrowUp: (i - 1 + knoppen.length) % knoppen.length, Home: 0, End: knoppen.length - 1 }[e.key];
            if (e.key === "Tab") {
                e.preventDefault();
                sluit();
            } else if (naar !== undefined) {
                e.preventDefault();
                knoppen[naar].focus();
            }
        });
        if (!toon(el, { opener })) return;
        const l = laag.getBoundingClientRect();
        const m = el.getBoundingClientRect();
        let { x, y } = bij;
        if (bij instanceof Element) {
            const r = bij.getBoundingClientRect();
            x = r.left;
            y = r.bottom + 4 + m.height > l.bottom ? r.top - m.height - 4 : r.bottom + 4;
        }
        zetMaten(el, { "--x": `${Math.round(klem(x - l.left, 8, l.width - m.width - 8))}px`, "--y": `${Math.round(klem(y - l.top, 8, l.height - m.height - 8))}px` });
        if (knoppen.length) knoppen[0].focus({ preventScroll: true });
    }

    return {
        toon,
        menu,
        sluit,
        isOpen: () => Boolean(open),
        stop() {
            sluit(false);
            document.removeEventListener("pointerdown", buiten, true);
            document.removeEventListener("keydown", toets, true);
        }
    };
}
