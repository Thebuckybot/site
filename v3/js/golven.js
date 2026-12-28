/* buckybot.app v3: de vormen van de golven (hoofdpagina).
   Pure berekening, geen DOM: v3.js tekent er elke frame mee, en een testscript
   (tests/test_v3_golven.py) draait dezelfde functie op t = 0 om de vaste paden in
   index.html te controleren. Zonder JavaScript staan die vaste paden gewoon op de pagina.

   Een golf is een bovenrand door ankerpunten [x, y]: tussen twee punten loopt de rand als
   een Béziercurve, elk punt deint zelf met een eigen maat en snelheid. Dat geeft
   onregelmatige golven zonder dat twee heuvels hetzelfde zijn. De maten (viewBox)
   komen uit het ontwerp: de held 1024 x 180, het cijferblok 1024 x 160, de voet 1024 x 64. */

const W = 1024;

/* [x, y, deining, snelheid] per punt; fase volgt uit de plek in de rij.
   De held staat in ontwerp-px van de mockup (x 0-1024, y = pagina-y min 380), hetzelfde stelsel als het beeld
   (v3-home.css, deel E): de sokkel staat op x 462-778 en zijn voet op y 100-108. Van achter naar voor:
     pale    de bleke heuvel links
     back    het witte lint rechts achter, tot onder de B
     ribbon  het crème lint dat voor de voet van de sokkel langs loopt (een band: bovenrand en onderrand). Rechts
             van de sokkel sluit het aan op "back" en lost het daarin op: samen één doorlopend lint, zoals in het ontwerp
     veila-d hetzelfde lint, telkens 1,6 px hoger en dun van kleur: samen de zachte bovenrand (een verloop van 6 px
             in vier dunne lagen; een echt verloop kan de gebogen rand niet volgen)
     lines   de dunne draden die links uitwaaieren en in het lint samenkomen (lijn = het midden, waaier = hoe breed)
     far     de rode golf achter (kam rond x 950); ligt vóór het lint
     front   de rode golf vooraan, die rechts van de sokkel omhoog komt
   Op een tablet en op een scherm breder dan de inhoud zie je ook wat naast 0-1024 ligt. Daar golven de randen gewoon
   door, tot 720 aan elke kant (genoeg voor een scherm van 3840 breed). */
const HERO = {
    w: W, h: 180,
    pale:   [[-720, 74, 3, .6], [-580, 58, 3, .7], [-430, 78, 3, .5], [-280, 60, 3, .8], [-130, 72, 3, .6], [0, 60, 3, .5], [70, 74, 3, .7], [150, 86, 4, .6], [240, 104, 4, .8], [340, 124, 4, .55], [460, 150, 3, .7], [560, 184, 0, .6]],
    back:   [[640, 184, 0, .5], [720, 96, 3, .6], [790, 50, 4, .7], [850, 30, 4, .6], [930, 14, 3, .8], [1024, 6, 3, .6], [1110, 16, 3, .7], [1210, 34, 4, .5], [1320, 14, 4, .6], [1430, 30, 4, .7], [1540, 10, 3, .6], [1650, 26, 3, .5], [1744, 12, 3, .7]],
    far:    [[690, 112, 0, .5], [735, 98, 2, .5], [772, 88, 3, .6], [800, 72, 4, .7], [825, 53, 4, .8], [850, 38, 4, .7], [880, 27, 4, .6], [912, 23, 3, .9], [945, 27, 3, .7], [985, 41, 3, .6], [1024, 53, 3, .6], [1070, 58, 4, .7], [1130, 44, 4, .6], [1200, 26, 4, .8], [1280, 42, 4, .6], [1360, 60, 4, .7], [1450, 36, 4, .5], [1540, 24, 4, .7], [1640, 50, 4, .6], [1744, 34, 3, .8]],
    ribbon: [[360, 112, 3, .5], [440, 103, 3, .6], [500, 100, 3, .7], [560, 95, 3, .5], [620, 81, 3, .7], [665, 68, 3, .8], [705, 60, 3, .6], [745, 57, 3, .7], [785, 53, 3, .6], [816, 45, 3, .5]],
    onder:  [[360, 150, 3, .6], [460, 142, 3, .5], [560, 136, 3, .7], [700, 112, 3, .6], [816, 112, 2, .5]],
    front:  [[400, 184, 0, .5], [460, 158, 3, .6], [520, 136, 4, .7], [575, 121, 4, .6], [625, 99, 5, .8], [675, 84, 4, .7], [722, 80, 4, .6], [765, 87, 4, .8], [800, 97, 3, .6], [832, 100, 3, .7], [870, 93, 4, .6], [910, 79, 4, .8], [945, 73, 3, .6], [980, 76, 3, .7], [1024, 91, 3, .6], [1075, 108, 4, .7], [1140, 104, 4, .6], [1210, 84, 4, .8], [1290, 76, 4, .6], [1370, 98, 4, .7], [1450, 108, 4, .5], [1540, 86, 4, .8], [1640, 78, 4, .6], [1744, 100, 3, .7]],
    lijn:   [[0, 150, 4, .5], [100, 142, 5, .6], [200, 122, 5, .7], [250, 106, 5, .5], [300, 96, 5, .7], [350, 95, 4, .8], [391, 107, 4, .6], [464, 126, 3, .5], [520, 130, 3, .6], [560, 119, 3, .7], [620, 94, 3, .6], [680, 76, 3, .7], [745, 67, 3, .6], [790, 61, 3, .5], [832, 52, 3, .5]],
    waaier: [[0, 30, 0, 0], [100, 32, 0, 0], [250, 37, 0, 0], [300, 28, 0, 0], [350, 24, 0, 0], [391, 12, 0, 0], [464, 9, 0, 0], [520, 13, 0, 0], [560, 20, 0, 0], [640, 14, 0, 0], [745, 10, 0, 0], [832, 6, 0, 0]],
    lijnen: 15,
    sluier: 1.6,   // zoveel hoger ligt elke volgende laag van de zachte bovenrand
};
const STATS = {
    w: W, h: 160,
    back:  [[0, 52, 4, .5], [200, 36, 5, .6], [420, 62, 5, .7], [640, 40, 4, .5], [860, 58, 4, .8], [1024, 40, 3, .6]],
    front: [[0, 92, 4, .6], [220, 74, 5, .5], [460, 100, 5, .7], [700, 76, 4, .6], [900, 96, 4, .8], [1024, 82, 3, .5]],
};
/* de voet, ook uit het ontwerp: back = de roze heuvels die er bleek doorheen schijnen, mid = rood, front = de voet zelf */
const FOOT = {
    w: W, h: 64,
    back:  [[0, 34, 3, .6], [225, 14, 3, .5], [440, 40, 3, .7], [700, 34, 3, .6], [949, 8, 3, .5], [1024, 13, 3, .6]],
    mid:   [[0, 4, 3, .5], [245, 42, 3, .7], [396, 8, 3, .5], [600, 34, 3, .6], [820, 46, 3, .7], [1024, 32, 3, .5]],
    front: [[0, 44, 2, .7], [137, 28, 2, .5], [232, 40, 2, .6], [321, 33, 2, .7], [444, 45, 2, .5], [635, 10, 3, .6], [819, 48, 2, .5], [1024, 20, 2, .6]],
};
export const GOLVEN = { hero: HERO, stats: STATS, foot: FOOT };

const f1 = (n) => (Math.round(n * 10) / 10).toString();

/* de hoogte van elk punt op tijdstip t. Eén keer per rand en per beeld uitrekenen en dan doorgeven: per meetpunt
   opnieuw kost op een trage telefoon zoveel dat de golven stilvallen (v3.js bewaakt de tijd per beeld). */
const hoogtes = (punten, t) => punten.map(([, y, a, s], i) => y + a * Math.sin(t * s + i * 1.9 + 0.6));

/* de helling in punt k: die van de buren (held), of nul (cijferblok en voet: elk punt is daar een top of een dal) */
function helling(punten, ys, k, glad) {
    return !glad || k <= 0 || k >= punten.length - 1 ? 0 : (ys[k + 1] - ys[k - 1]) / (punten[k + 1][0] - punten[k - 1][0]);
}

/* de hoogte op plek x van de vloeiende kromme door alle punten (Hermite): voor de dunne draden, die zelf nog plooien */
function hoogte(punten, ys, x) {
    const n = punten.length;
    if (x <= punten[0][0]) return ys[0];
    if (x >= punten[n - 1][0]) return ys[n - 1];
    let i = 1;
    while (punten[i][0] < x) i++;
    const x0 = punten[i - 1][0], h = punten[i][0] - x0, u = (x - x0) / h, u2 = u * u, u3 = u2 * u;
    const m0 = helling(punten, ys, i - 1, true) * h, m1 = helling(punten, ys, i, true) * h;
    return (2 * u3 - 3 * u2 + 1) * ys[i - 1] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * ys[i] + (u3 - u2) * m1;
}

/* Dezelfde kromme als pad: een Hermite-stuk is precies één Béziercurve. Zo is de rand op elk scherm glad (eerst waren
   het rechte stukjes van 12 ontwerp-px met zichtbare hoekjes) en is er per punt maar één stuk te tekenen.
   heen = van links naar rechts; anders terug (de onderrand van een band). hoger = zoveel omhoog geschoven. */
function rand(punten, ys, { glad = true, heen = true, hoger = 0 } = {}) {
    const n = punten.length;
    const y = (v) => f1(v - hoger);
    let d = "";
    for (let k = 1; k < n; k++) {
        const a = heen ? k - 1 : n - k, b = heen ? k : n - 1 - k;
        const h = (punten[b][0] - punten[a][0]) / 3;
        d += "C" + f1(punten[a][0] + h) + " " + y(ys[a] + helling(punten, ys, a, glad) * h)
            + " " + f1(punten[b][0] - h) + " " + y(ys[b] - helling(punten, ys, b, glad) * h)
            + " " + punten[b][0] + " " + y(ys[b]);
    }
    return d;
}

/* een gevuld vlak onder een rand; diep = zoveel onder de maat loopt het door */
function vlak(punten, h, t, glad = true, diep = 2) {
    const ys = hoogtes(punten, t), x0 = punten[0][0], x1 = punten[punten.length - 1][0];
    return "M" + x0 + " " + f1(ys[0]) + rand(punten, ys, { glad }) + "L" + x1 + " " + (h + diep) + "L" + x0 + " " + (h + diep) + "Z";
}

/* een band tussen twee randen (het lint): de bovenrand heen, de onderrand terug. Beide lopen van dezelfde x tot dezelfde x
   en de onderrand ligt overal ruim onder de bovenrand. */
function band(boven, onder, t, hoger = 0) {
    const yb = hoogtes(boven, t), yo = hoogtes(onder, t), n = onder.length - 1;
    return "M" + boven[0][0] + " " + f1(yb[0] - hoger) + rand(boven, yb, { hoger })
        + "L" + onder[n][0] + " " + f1(yo[n]) + rand(onder, yo, { heen: false }) + "Z";
}

/* de dunne lijnen: zijden draden die links uitwaaieren en in het lint samenkomen. Het midden en de breedte van de
   waaier zijn voor alle draden gelijk: één keer per x, niet per draad. */
function lijnen(spec, t) {
    const n = spec.lijnen;
    const ym = hoogtes(spec.lijn, t), yw = hoogtes(spec.waaier, 0);
    const midden = [], breed = [];
    for (let x = 0; x <= 832; x += 16) { midden.push(hoogte(spec.lijn, ym, x)); breed.push(hoogte(spec.waaier, yw, x)); }
    let d = "";
    for (let i = 0; i < n; i++) {
        const f = i / (n - 1) - 0.5;
        for (let x = 0, k = 0; x <= 832; x += 16, k++) {
            const plooi = 0.86 + 0.14 * Math.sin(x / 115 + t * 0.8 + (i / (n - 1)) * 1.6 + 0.4);
            const y = midden[k] + f * breed[k] * plooi;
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
            pale: vlak(s.pale, s.h, t),
            back: vlak(s.back, s.h, t),
            far: vlak(s.far, s.h, t),
            ribbon: band(s.ribbon, s.onder, t),
            veila: band(s.ribbon, s.onder, t, s.sluier),
            veilb: band(s.ribbon, s.onder, t, s.sluier * 2),
            veilc: band(s.ribbon, s.onder, t, s.sluier * 3),
            veild: band(s.ribbon, s.onder, t, s.sluier * 4),
            lines: lijnen(s, t),
            front: vlak(s.front, s.h, t),
        };
    }
    if (naam === "stats") return { back: vlak(s.back, s.h, t, false), front: vlak(s.front, s.h, t, false) };
    // De voorste loopt dieper door dan de twee erachter: eindigen ze op dezelfde hoogte, midden in een pixel, dan
    // schemert de bleke achterste daar door als een rechte lijn over de hele voet.
    return { back: vlak(s.back, s.h, t, false), mid: vlak(s.mid, s.h, t, false), front: vlak(s.front, s.h, t, false, 6) };
}

export const GOLF_NAMEN = Object.keys(GOLVEN);
