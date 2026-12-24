/**
 * De prullenbak: wat er is weggegooid, waar het stond en wanneer. Hij ligt met opzet naast het bestandssysteem en niet in een map ervan. Zo
 * komt geen script, pad of zoekopdracht erbij, en telt hij niet mee voor hoeveel er in de VM past.
 *
 * Een ding is een bestand, of een map met alles erin. Het verandert niet meer: je zet het terug of je wist het. Hij is er zolang deze tab
 * open is, en voor wie bewaart ook daarna: vergelijk.js stuurt hem mee.
 */

/** Zoveel mag er al in liggen voor er weer iets bij kan. Een script dat in een lus weggooit, vult anders het geheugen van de tab. */
const MAX_KNOPEN = 1000;
const MAX_TEKENS = 32e6;

const tel = (knoop) => (knoop.type === "dir" ? Object.values(knoop.children).map(tel).reduce(([n, t], [m, u]) => [n + m, t + u], [1, 0]) : [1, knoop.content.length]);
const nummer = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => (b % 36).toString(36)).join("");

/** `bus` krijgt `os:trash` bij elke verandering. */
export function maakPrullenbak(bus) {
    /** nummer -> { id, van, op, knoop }: het oudste eerst. `van` is het hele pad waar het stond. */
    const dingen = new Map();
    let [knopen, tekens] = [0, 0];
    function telt({ knoop }, keer) {
        const [n, t] = tel(knoop);
        knopen += keer * n;
        tekens += keer * t;
        bus.emit("os:trash");
    }
    return {
        lijst: () => [...dingen.values()],
        geef: (id) => dingen.get(id) || null,
        vol: () => knopen >= MAX_KNOPEN || tekens >= MAX_TEKENS,
        /** `knoop` hoort nergens anders meer te hangen. Wat van de server komt, heeft al een nummer en een tijd. */
        leg(van, knoop, { id = nummer(), op = Date.now() } = {}) {
            const ding = { id, van, op, knoop };
            dingen.set(id, ding);
            telt(ding, 1);
            return ding;
        },
        /** Haal het eruit, om terug te zetten of om te wissen. */
        pak(id) {
            const ding = dingen.get(id);
            if (!ding) return null;
            dingen.delete(id);
            telt(ding, -1);
            return ding;
        }
    };
}
