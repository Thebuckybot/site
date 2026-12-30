/**
 * Kleurrekenwerk voor het accent (stap 1d). Een accent komt uit de vaste lijst van het register, maar het moet op elk vlak van beide thema's
 * leesbaar blijven: daarom schuift hier alleen de lichtheid, tot het contrast 4,5:1 haalt, en blijven tint en verzadiging staan (zoals
 * vm/apps/orgTheme.js). Geen DOM, dus node test het rechtstreeks.
 */

/** De donkerste vlakken van het lichte thema en de lichtste van het donkere (vm/styles/os.css), met de drukstand erbovenop. */
export const VLAKKEN = {
    licht: ["#FFFFFF", "#F9F5F5", "#F4EEEF", "#EDE5E6", "#E4DADC"],
    donker: ["#0C090A", "#120E10", "#171214", "#241D20", "#2D2529"]
};
const WIT = "#FFFFFF";
const INKT = "#111110";
const HEX = /^#[0-9A-Fa-f]{6}$/;
const MIN = 4.5;

const delen = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** Relatieve helderheid volgens WCAG. */
function helderheid(kleur) {
    const [r, g, b] = delen(kleur).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
    const [la, lb] = [helderheid(a), helderheid(b)];
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function naarHsl(kleur) {
    const [r, g, b] = delen(kleur).map((v) => v / 255);
    const hoog = Math.max(r, g, b);
    const laag = Math.min(r, g, b);
    const l = (hoog + laag) / 2;
    let h = 0;
    let s = 0;
    if (hoog !== laag) {
        const d = hoog - laag;
        s = l > 0.5 ? d / (2 - hoog - laag) : d / (hoog + laag);
        if (hoog === r) h = (g - b) / d + (g < b ? 6 : 0);
        else if (hoog === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
    }
    return { h, s: s * 100, l: l * 100 };
}

function vanHsl(h, s, l) {
    const [sat, lic] = [s / 100, l / 100];
    const k = (n) => (n + h / 30) % 12;
    const a = sat * Math.min(lic, 1 - lic);
    const kanaal = (n) => lic - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return hex([kanaal(0) * 255, kanaal(8) * 255, kanaal(4) * 255]);
}

/** Schuif de lichtheid (`richting` +1 lichter, -1 donkerder) tot `goed` waar is. Lukt het niet, dan zwart of wit. */
function schuif(kleur, richting, goed) {
    if (goed(kleur)) return kleur;
    const { h, s, l } = naarHsl(kleur);
    for (let nu = l + richting; nu >= 0 && nu <= 100; nu += richting) {
        const c = vanHsl(h, s, nu);
        if (goed(c)) return c;
    }
    return richting > 0 ? WIT : "#000000";
}

/**
 * Alle accentkleuren voor een vaste lijstkleur, of null als het geen #RRGGBB is.
 * `vlak` en `hover` dragen `opVlak` (knoppen), `tekstLicht` en `tekstDonker` zijn het accent als tekst of lijn op het lichte en donkere thema.
 */
export function accent(basis) {
    if (typeof basis !== "string" || !HEX.test(basis)) return null;
    const opVlak = contrast(basis, WIT) >= contrast(basis, INKT) ? WIT : INKT;
    const richting = opVlak === WIT ? -1 : 1;
    const vlak = schuif(basis, richting, (c) => contrast(c, opVlak) >= MIN);
    const { h, s, l } = naarHsl(vlak);
    const hover = schuif(vanHsl(h, s, Math.max(0, Math.min(100, l + richting * 6))), richting, (c) => contrast(c, opVlak) >= MIN);
    const opAlle = (vlakken) => (c) => vlakken.every((v) => contrast(c, v) >= MIN);
    return {
        vlak,
        opVlak,
        hover,
        tekstLicht: schuif(basis, -1, opAlle(VLAKKEN.licht)),
        tekstDonker: schuif(basis, 1, opAlle(VLAKKEN.donker))
    };
}
