/* buckybot.app v3: de vormen van de golven (hoofdpagina).
   Pure berekening, geen DOM: v3.js tekent er elke frame mee, en een testscript
   (tests/test_v3_golven.py) draait dezelfde functie op t = 0 om de vaste paden in
   index.html te controleren. Zonder JavaScript staan die vaste paden gewoon op de pagina.

   Een golf is een bovenrand door ankerpunten [x, y]: tussen twee punten loopt de rand
   zacht (cosinus), elk punt deint zelf met een eigen maat en snelheid. Dat geeft
   onregelmatige golven zonder dat twee heuvels hetzelfde zijn. De maten (viewBox)
   komen uit het ontwerp: de held 1024 x 180, het cijferblok 1024 x 160, de voet 1024 x 64. */

const W = 1024;

/* [x, y, deining, snelheid] per punt; fase volgt uit de plek in de rij */
const HERO = {
    w: W, h: 180,
    pale:  [[0, 74, 3, .5], [140, 56, 4, .7], [300, 68, 4, .6], [470, 98, 5, .8], [620, 86, 4, .55], [780, 58, 4, .7], [920, 42, 3, .6], [1024, 64, 3, .5]],
    pale2: [[0, 112, 4, .6], [180, 100, 4, .5], [360, 124, 5, .7], [560, 112, 4, .6], [740, 90, 4, .8], [900, 70, 3, .6], [1024, 92, 3, .5]],
    front: [[0, 140, 3, .5], [200, 126, 4, .6], [380, 116, 4, .7], [560, 98, 5, .6], [720, 62, 5, .8], [820, 36, 4, .7], [905, 22, 3, .6], [960, 34, 3, .8], [1024, 48, 3, .6]],
    dark:  [[640, 188, 3, .5], [720, 150, 5, .7], [800, 112, 5, .8], [880, 82, 4, .6], [950, 66, 4, .9], [1000, 74, 3, .7], [1024, 82, 3, .6]],
    lijn:  [[0, 94, 4, .5], [150, 70, 5, .6], [290, 74, 5, .7], [430, 106, 5, .5], [600, 98, 5, .7], [760, 70, 4, .8], [905, 38, 3, .6], [1024, 54, 3, .5]],
    lijnen: 17,
};
const STATS = {
    w: W, h: 160,
    back:  [[0, 52, 4, .5], [200, 36, 5, .6], [420, 62, 5, .7], [640, 40, 4, .5], [860, 58, 4, .8], [1024, 40, 3, .6]],
    front: [[0, 92, 4, .6], [220, 74, 5, .5], [460, 100, 5, .7], [700, 76, 4, .6], [900, 96, 4, .8], [1024, 82, 3, .5]],
};
const FOOT = {
    w: W, h: 64,
    back:  [[0, 30, 3, .6], [150, 12, 3, .5], [330, 34, 4, .7], [520, 6, 3, .6], [700, 26, 3, .8], [880, 4, 3, .5], [1024, 20, 3, .6]],
    mid:   [[0, 40, 3, .5], [170, 26, 3, .7], [360, 46, 4, .5], [560, 20, 3, .6], [740, 40, 3, .7], [900, 16, 3, .6], [1024, 30, 3, .5]],
    front: [[0, 52, 2, .7], [220, 42, 3, .5], [430, 58, 3, .6], [640, 38, 3, .7], [830, 56, 2, .5], [1024, 40, 2, .6]],
};
export const GOLVEN = { hero: HERO, stats: STATS, foot: FOOT };

const f1 = (n) => (Math.round(n * 10) / 10).toString();

/* de bovenrand op plek x, met de punten op tijdstip t */
function rand(punten, x, t) {
    const ys = punten.map(([, y, a, s], i) => y + a * Math.sin(t * s + i * 1.9 + 0.6));
    if (x <= punten[0][0]) return ys[0];
    for (let i = 1; i < punten.length; i++) {
        const x1 = punten[i][0];
        if (x <= x1) {
            const x0 = punten[i - 1][0];
            const u = (x - x0) / (x1 - x0);
            const s = (1 - Math.cos(u * Math.PI)) / 2;
            return ys[i - 1] + (ys[i] - ys[i - 1]) * s;
        }
    }
    return ys[ys.length - 1];
}

/* een gevuld vlak onder een rand; stap = afstand tussen de punten */
function vlak(punten, x0, x1, h, t, stap) {
    let d = "";
    for (let x = x0; x < x1; x += stap) d += (x === x0 ? "M" : "L") + x + " " + f1(rand(punten, x, t));
    d += "L" + x1 + " " + f1(rand(punten, x1, t));
    return d + "L" + x1 + " " + (h + 2) + "L" + x0 + " " + (h + 2) + "Z";
}

/* de dunne lijnen: zijden draden die links uitwaaieren en rechts bij de golf samenkomen */
function lijnen(spec, t) {
    const n = spec.lijnen;
    let d = "";
    for (let i = 0; i < n; i++) {
        const f = i / (n - 1) - 0.5;
        for (let x = 0; x <= W; x += 16) {
            const u = x / W;
            const breedte = 64 * Math.pow(1 - u, 1.5) + 5;
            const plooi = 0.72 + 0.28 * Math.sin(x / 115 + t * 0.8 + (i / (n - 1)) * 1.6 + 0.4);
            const y = rand(spec.lijn, x, t) + f * breedte * plooi;
            d += (x === 0 ? "M" : "L") + x + " " + f1(y);
        }
    }
    return d;
}

/* alle paden van een golf, per klassenaam (w-<naam>) */
export function golfPaden(naam, t) {
    const s = GOLVEN[naam];
    if (!s) return {};
    if (naam === "hero") {
        return {
            back: vlak(s.pale, 0, W, s.h, t, 12),
            pale: vlak(s.pale2, 0, W, s.h, t, 12),
            lines: lijnen(s, t),
            front: vlak(s.front, 0, W, s.h, t, 12),
            dark: vlak(s.dark, 640, W, s.h, t, 12),
        };
    }
    if (naam === "stats") return { back: vlak(s.back, 0, W, s.h, t, 12), front: vlak(s.front, 0, W, s.h, t, 12) };
    return { back: vlak(s.back, 0, W, s.h, t, 12), mid: vlak(s.mid, 0, W, s.h, t, 12), front: vlak(s.front, 0, W, s.h, t, 12) };
}

export const GOLF_NAMEN = Object.keys(GOLVEN);
