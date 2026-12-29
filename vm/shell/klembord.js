/**
 * Het klembord van de VM (ontwerp-vm.md, 50.4): wat je met een knop van de VM kopieert, en de bestanden die je knipt of kopieert, met een
 * geschiedenis van tien. Alleen in het geheugen: bij uitloggen is het weg.
 *
 * De VM leest nooit het klembord van je computer. Plakken van buiten is het gewone plakken van de browser in een invoerveld; schrijven
 * naar buiten gebeurt alleen op een klik. Geen DOM, dus node test het rechtstreeks.
 */
export const MAX_KLEMBORD = 10;
/** Langer dan dit is geen tekst om nog eens te plakken, maar een bestand. */
const MAX_TEKST = 200000;

export function maakKlembord() {
    let rij = [];
    let nr = 0;
    const volgers = new Set();
    const zeg = () => { for (const v of [...volgers]) v(); };
    const voorop = (nieuw, dezelfde) => {
        rij = [nieuw, ...rij.filter((x) => !dezelfde(x))].slice(0, MAX_KLEMBORD);
        zeg();
        return nieuw;
    };
    const sleutel = (dingen, knip) => `${knip ? "cut" : "copy"}\n${dingen.map((d) => d.pad).join("\n")}`;

    return {
        lijst: () => rij,
        /** Tekst die een VM-knop kopieerde. Leeg of veel te lang komt er niet in. */
        tekst(tekst, bron) {
            if (typeof tekst !== "string" || !tekst || tekst.length > MAX_TEKST) return null;
            return voorop({ id: nr += 1, soort: "tekst", tekst, bron, op: new Date() }, (x) => x.soort === "tekst" && x.tekst === tekst);
        },
        /** Wat Files knipte of kopieerde: `klem` is wat de handelingen onthouden, `null` doet niets. */
        bestanden(klem) {
            if (!klem || !klem.dingen.length) return null;
            const s = sleutel(klem.dingen, klem.knip);
            return voorop({ id: nr += 1, soort: "bestanden", klem, op: new Date() }, (x) => x.soort === "bestanden" && sleutel(x.klem.dingen, x.klem.knip) === s);
        },
        /** Een knipsel dat geplakt is, hoort niet meer in de geschiedenis: die bestanden staan nu ergens anders. */
        geplakt(klem) {
            const over = rij.filter((x) => !(x.soort === "bestanden" && x.klem === klem));
            if (over.length === rij.length) return;
            rij = over;
            zeg();
        },
        weg(id) {
            rij = rij.filter((x) => x.id !== id);
            zeg();
        },
        wis() {
            rij = [];
            zeg();
        },
        bij(fn) {
            volgers.add(fn);
            return () => volgers.delete(fn);
        }
    };
}
