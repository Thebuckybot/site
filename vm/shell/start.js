/** Het startmenu: alle apps, wat je het laatst veranderde, en een zoekveld dat apps en bestanden vindt. */
import { basis, mapVan } from "./bestanden.js";
import { h } from "./dom.js";
import { icoon } from "./icons.js";

const MAX_TREFFERS = 9;

export function maakStart({ fs, apps, recent, open, openPad, voet }) {
    const kort = (pad) => (pad === fs.homePath ? "Home" : pad.startsWith(`${fs.homePath}/`) ? pad.slice(fs.homePath.length + 1) : pad);

    /** Eerst apps, dan je eigen map, dan de rest van het systeem. */
    function vind(vraag) {
        const v = vraag.trim().toLowerCase();
        const treffers = apps.filter((a) => a.naam.toLowerCase().includes(v)).map((a) => ({ naam: a.naam, sub: "App", icoon: a.icoon, doe: () => open(a.id) }));
        const loop = (map) => {
            for (const k of fs.list(map)) {
                if (treffers.length >= MAX_TREFFERS) return;
                if (k.path !== fs.homePath && !k.name.endsWith(".link") && k.name.toLowerCase().includes(v)) {
                    treffers.push({ naam: k.name, sub: kort(mapVan(k.path)), icoon: k.type === "dir" ? "folder" : "file", doe: () => openPad(k.path) });
                }
                if (k.type === "dir" && k.path !== fs.homePath) loop(k.path);
            }
        };
        loop(fs.homePath);
        for (const k of fs.list("/")) if (k.type === "dir" && k.name !== "users") loop(k.path);
        return treffers;
    }

    const veld = h("input", { type: "search", "aria-label": "Search apps and files", placeholder: "Search apps and files", autocomplete: "off", spellcheck: "false", enterkeyhint: "go" });
    const vak = h("div", { class: "os-start-vak" });
    const rij = (t) => h("button", { type: "button", class: "os-rij", onclick: t.doe }, icoon(t.icoon), h("span", { class: "os-rij-naam", text: t.naam }), h("span", { class: "os-stiltekst", text: t.sub }));
    const teken = () => {
        if (veld.value.trim()) {
            const treffers = vind(veld.value);
            vak.replaceChildren(treffers.length ? h("div", { class: "os-lijst" }, treffers.map(rij)) : h("p", { class: "os-leeg", text: "Nothing by that name." }));
            return;
        }
        const paden = recent.filter((p) => fs.exists(p)).slice(0, 4);
        vak.replaceChildren(
            h("h3", { text: "Apps" }),
            h("div", { class: "os-start-apps" }, apps.map((a) => h("button", { type: "button", class: "os-start-app", onclick: () => open(a.id) }, h("span", { class: "os-tegel" }, icoon(a.icoon)), h("span", { text: a.naam })))),
            h("h3", { text: "Recent files" }),
            paden.length ? h("div", { class: "os-lijst" }, paden.map((p) => rij({ naam: basis(p), sub: kort(mapVan(p)), icoon: "file", doe: () => openPad(p) })))
                : h("p", { class: "os-leeg", text: "Files you change show up here." }));
    };
    veld.addEventListener("input", teken);
    const el = h("section", { class: "os-paneel os-start", role: "dialog", "aria-label": "Start" }, h("div", { class: "os-zoek" }, icoon("search"), veld), vak, h("footer", {}, voet));
    el.addEventListener("keydown", (e) => {
        const knoppen = [...vak.querySelectorAll("button")];
        const i = knoppen.indexOf(document.activeElement);
        if (e.key === "Enter" && e.target === veld && veld.value.trim() && knoppen[0]) {
            e.preventDefault();
            knoppen[0].click();
        } else if (e.key === "ArrowDown" && knoppen.length) {
            e.preventDefault();
            knoppen[Math.min(i + 1, knoppen.length - 1)].focus();
        } else if (e.key === "ArrowUp" && i >= 0) {
            e.preventDefault();
            (knoppen[i - 1] || veld).focus();
        }
    });
    teken();
    return { el, focus: () => veld.focus({ preventScroll: true }) };
}
