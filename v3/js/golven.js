/* buckybot.app v3: de vormen van de golven (hoofdpagina).
   Pure berekening, geen DOM: v3.js tekent er elke frame mee, en een testscript
   (tests/test_v3_golven.py) draait dezelfde functie op t = 0 om de vaste paden in
   index.html te controleren. Zonder JavaScript staan die vaste paden gewoon op de pagina.

   Een golf is een bovenrand door ankerpunten [x, y]: tussen twee punten loopt de rand
   zacht (cosinus), elk punt deint zelf met een eigen maat en snelheid. Dat geeft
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
   Buiten 0-1024 loopt elke rand vlak door (BUITEN), zodat de golf ook naast de inhoud van een breed scherm staat. */
const HERO = {
    w: W, h: 180,
    pale:   [[0, 60, 3, .5], [70, 74, 3, .7], [150, 86, 4, .6], [240, 104, 4, .8], [340, 124, 4, .55], [460, 150, 3, .7], [560, 184, 0, .6]],
    back:   [[640, 184, 0, .5], [720, 96, 3, .6], [790, 50, 4, .7], [850, 30, 4, .6], [930, 14, 3, .8], [1024, 6, 3, .6]],
    far:    [[730, 184, 0, .5], [780, 108, 3, .6], [820, 72, 4, .7], [870, 44, 4, .8], [920, 30, 4, .6], [965, 28, 3, .9], [1005, 38, 3, .7], [1024, 46, 3, .6]],
    ribbon: [[360, 112, 3, .5], [440, 103, 3, .6], [500, 100, 3, .7], [560, 95, 3, .5], [620, 81, 3, .7], [665, 68, 3, .8], [705, 60, 3, .6], [745, 57, 3, .7], [785, 53, 3, .6], [816, 45, 3, .5]],
    onder:  [[360, 150, 3, .6], [460, 142, 3, .5], [560, 136, 3, .7], [700, 112, 3, .6], [816, 112, 2, .5]],
    front:  [[400, 184, 0, .5], [460, 158, 3, .6], [520, 136, 4, .7], [575, 121, 4, .6], [625, 99, 5, .8], [675, 84, 4, .7], [722, 81, 4, .6], [765, 89, 4, .8], [805, 99, 3, .6], [845, 99, 3, .7], [885, 88, 4, .6], [925, 76, 4, .8], [962, 72, 3, .6], [1000, 78, 3, .7], [1024, 86, 3, .6]],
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
const FOOT = {
    w: W, h: 64,
    back:  [[0, 30, 3, .6], [150, 12, 3, .5], [330, 34, 4, .7], [520, 6, 3, .6], [700, 26, 3, .8], [880, 4, 3, .5], [1024, 20, 3, .6]],
    mid:   [[0, 40, 3, .5], [170, 26, 3, .7], [360, 46, 4, .5], [560, 20, 3, .6], [740, 40, 3, .7], [900, 16, 3, .6], [1024, 30, 3, .5]],
    front: [[0, 52, 2, .7], [220, 42, 3, .5], [430, 58, 3, .6], [640, 38, 3, .7], [830, 56, 2, .5], [1024, 40, 2, .6]],
};
export const GOLVEN = { hero: HERO, stats: STATS, foot: FOOT };

const f1 = (n) => (Math.round(n * 10) / 10).toString();

/* de hoogte van elk punt op tijdstip t. Eén keer per rand en per beeld uitrekenen en dan doorgeven: per meetpunt
   opnieuw kost op een trage telefoon zoveel dat de golven stilvallen (v3.js bewaakt de tijd per beeld). */
const hoogtes = (punten, t) => punten.map(([, y, a, s], i) => y + a * Math.sin(t * s + i * 1.9 + 0.6));

/* de bovenrand op plek x; ys = hoogtes(punten, t) */
function rand(punten, ys, x) {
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

/* de held: dezelfde rand, maar als vloeiende kromme door alle punten (Hermite met de helling van de buren). De
   cosinus hierboven staat op elk punt even vlak; met punten die een helling volgen geeft dat treden. */
function glad(punten, ys, x) {
    const n = punten.length;
    if (x <= punten[0][0]) return ys[0];
    if (x >= punten[n - 1][0]) return ys[n - 1];
    let i = 1;
    while (punten[i][0] < x) i++;
    const x0 = punten[i - 1][0], x1 = punten[i][0], h = x1 - x0, u = (x - x0) / h;
    const helling = (k) => (k <= 0 || k >= n - 1 ? 0 : (ys[k + 1] - ys[k - 1]) / (punten[k + 1][0] - punten[k - 1][0]));
    const m0 = helling(i - 1) * h, m1 = helling(i) * h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * ys[i - 1] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * ys[i] + (u3 - u2) * m1;
}

const BUITEN = 720;   // zo ver loopt een heldengolf vlak door, links of rechts van 0-1024

/* de punten van een rand van x0 tot x1, met links en rechts een vlak stuk erbij (0 = geen) */
function randPad(punten, x0, x1, t, stap, links, rechts, kromme = rand) {
    const ys = hoogtes(punten, t);
    let d = "";
    if (links) d += "M" + (x0 - links) + " " + f1(kromme(punten, ys, x0));
    for (let x = x0; x < x1; x += stap) d += (d ? "L" : "M") + x + " " + f1(kromme(punten, ys, x));
    d += "L" + x1 + " " + f1(kromme(punten, ys, x1));
    if (rechts) d += "L" + (x1 + rechts) + " " + f1(kromme(punten, ys, x1));
    return d;
}

/* een gevuld vlak onder een rand; stap = afstand tussen de punten */
function vlak(punten, x0, x1, h, t, stap, links = 0, rechts = 0, kromme = rand) {
    return randPad(punten, x0, x1, t, stap, links, rechts, kromme) + "L" + (x1 + rechts) + " " + (h + 2) + "L" + (x0 - links) + " " + (h + 2) + "Z";
}

/* een band tussen twee randen (het lint): de bovenrand heen, de onderrand terug */
function band(boven, onder, x0, x1, t, stap, hoger = 0) {
    const yb = hoogtes(boven, t), yo = hoogtes(onder, t);
    let d = "";
    for (let x = x0; x <= x1; x += stap) d += (d ? "L" : "M") + x + " " + f1(glad(boven, yb, x) - hoger);
    for (let x = x1; x >= x0; x -= stap) d += "L" + x + " " + f1(Math.max(glad(onder, yo, x), glad(boven, yb, x)));
    return d + "Z";
}

/* de dunne lijnen: zijden draden die links uitwaaieren en in het lint samenkomen. Het midden en de breedte van de
   waaier zijn voor alle draden gelijk: één keer per x, niet per draad. */
function lijnen(spec, t) {
    const n = spec.lijnen;
    const ym = hoogtes(spec.lijn, t), yw = hoogtes(spec.waaier, 0);
    const midden = [], breed = [];
    for (let x = 0; x <= 832; x += 16) { midden.push(glad(spec.lijn, ym, x)); breed.push(glad(spec.waaier, yw, x)); }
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
            pale: vlak(s.pale, 0, 564, s.h, t, 12, BUITEN, 0, glad),
            back: vlak(s.back, 636, W, s.h, t, 12, 0, BUITEN, glad),
            far: vlak(s.far, 732, W, s.h, t, 12, 0, BUITEN, glad),
            ribbon: band(s.ribbon, s.onder, 360, 816, t, 12),
            veila: band(s.ribbon, s.onder, 360, 816, t, 12, s.sluier),
            veilb: band(s.ribbon, s.onder, 360, 816, t, 12, s.sluier * 2),
            veilc: band(s.ribbon, s.onder, 360, 816, t, 12, s.sluier * 3),
            veild: band(s.ribbon, s.onder, 360, 816, t, 12, s.sluier * 4),
            lines: lijnen(s, t),
            front: vlak(s.front, 396, W, s.h, t, 12, 0, BUITEN, glad),
        };
    }
    if (naam === "stats") return { back: vlak(s.back, 0, W, s.h, t, 12), front: vlak(s.front, 0, W, s.h, t, 12) };
    return { back: vlak(s.back, 0, W, s.h, t, 12), mid: vlak(s.mid, 0, W, s.h, t, 12), front: vlak(s.front, 0, W, s.h, t, 12) };
}

export const GOLF_NAMEN = Object.keys(GOLVEN);
