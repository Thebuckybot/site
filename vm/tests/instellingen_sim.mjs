/**
 * De rekenkant van de Instellingen-app (stap 1d): kleur en contrast, zoeken, de winkel die elke waarde door het register haalt, en
 * de toepaslaag die alleen gekeurde waarden aan de pagina geeft. Geen DOM: die kant wordt in de browser bewezen
 * (tests/test_vm_instellingen.py).
 *
 * DRAAIEN:  node vm/tests/instellingen_sim.mjs   (of via vm/tests/run.sh)
 */
import { accent, contrast, naarHsl, VLAKKEN } from "../settings/kleur.js";
import { achtergrond } from "../settings/toepassen.js";
import { maakInstellingen } from "../settings/instellingen.js";
import { zoekInstellingen } from "../settings/zoeken.js";

let fouten = 0;
const dat = (waar, wat) => {
    if (waar) console.log("  PASS  " + wat);
    else { console.log("  FAIL  " + wat); fouten++; }
};

console.log("\n=== Instellingen: kleur, zoeken, winkel ===\n");

// ---------------------------------------------------------------------------
console.log("-- contrast en accent --");
dat(Math.abs(contrast("#000000", "#FFFFFF") - 21) < 0.01, "zwart op wit is 21:1");
dat(Math.abs(contrast("#FFFFFF", "#FFFFFF") - 1) < 0.01, "wit op wit is 1:1");

const ACCENTEN = ["#DA0A1F", "#E8590C", "#D9A400", "#2F9E5B", "#0E9AA7", "#2F6FEB", "#8B5CF6", "#E0457B"];
for (const hex of ACCENTEN) {
    const a = accent(hex);
    const tint = naarHsl(hex).h;
    const bij = (x) => Math.min(Math.abs(naarHsl(x).h - tint), 360 - Math.abs(naarHsl(x).h - tint));
    dat(contrast(a.vlak, a.opVlak) >= 4.5, `${hex}: tekst op het accentvlak haalt 4,5 (${contrast(a.vlak, a.opVlak).toFixed(2)})`);
    dat(contrast(a.hover, a.opVlak) >= 4.5, `${hex}: ook bij aanwijzen 4,5`);
    dat(VLAKKEN.licht.every((v) => contrast(a.tekstLicht, v) >= 4.5), `${hex}: accent als tekst haalt 4,5 op elk licht vlak`);
    dat(VLAKKEN.donker.every((v) => contrast(a.tekstDonker, v) >= 4.5), `${hex}: en op elk donker vlak`);
    dat(bij(a.vlak) < 4 && bij(a.tekstLicht) < 4 && bij(a.tekstDonker) < 4, `${hex}: de tint blijft`);
}
// Wat niet in de lijst hoort, mag niet tot een ongeldige kleur leiden.
for (const rommel of ["", "red", "#FFF", "#12345G", "#000000;}body{", null, undefined, 5]) {
    dat(accent(rommel) === null, `geen kleur uit ${JSON.stringify(rommel)}`);
}

// ---------------------------------------------------------------------------
console.log("-- achtergrond: alleen een id of gekeurde kleuren --");
const BIB = ["crystal", "ember", "midnight", "graphite", "dawn", "solid-black", "solid-cream", "prism", "nebula"];
dat(JSON.stringify(achtergrond("ember", BIB)) === JSON.stringify({ wp: "ember" }), "een id uit de bibliotheek blijft een id");
dat(JSON.stringify(achtergrond("c:#1F6FEB", BIB)) === JSON.stringify({ wp: "eigen", a: "#1F6FEB", b: "#1F6FEB", hoek: "0deg" }), "een eigen kleur wordt twee variabelen met dezelfde kleur");
dat(JSON.stringify(achtergrond("g:#1F6FEB,#0C0909,90", BIB)) === JSON.stringify({ wp: "eigen", a: "#1F6FEB", b: "#0C0909", hoek: "90deg" }), "een verloop met een hoek");
for (const rommel of ["crystal;}x{", "c:red", "c:#1F6FEB}", "g:#1F6FEB,#0C0909,91", "g:#1F6FEB,#0C0909,90);x", "url(javascript:1)", "onbekend", "", null, undefined, 7, {}]) {
    dat(achtergrond(rommel, BIB).wp === "crystal", `rommel ${JSON.stringify(rommel)} valt terug op de kristallen`);
}

// ---------------------------------------------------------------------------
console.log("-- winkel: elke waarde door het register --");
const REGISTER = {
    version: 1,
    lists: { accent: [{ id: "crimson", name: "Crimson", hex: "#DA0A1F" }, { id: "azure", name: "Azure", hex: "#2F6FEB" }] },
    settings: [
        { key: "personalisation.accent", type: "lib", range: { list: "accent" }, default: "crimson", scope: "account", search: "accent colour" },
        { key: "display.brightness", type: "int", range: { min: 60, max: 100 }, default: 100, scope: "device", search: "dimmer" },
        { key: "display.night", type: "bool", default: false, scope: "device", search: "night" }
    ]
};
function nepOpslag(begin = {}) {
    const account = { ...begin }, apparaat = {}, gehoord = [];
    const zeg = () => gehoord.push("zeg");
    return {
        account, apparaat, gehoord,
        waarde: (k) => apparaat[k] ?? account[k],
        instelling(k, w) { account[k] = w; zeg(); },
        opApparaat(k, w) { if (w === undefined) delete apparaat[k]; else apparaat[k] = w; zeg(); },
        herstel(lijst) { for (const { sleutel, scope } of lijst) delete (scope === "device" ? apparaat : account)[sleutel]; zeg(); },
        bij: () => () => {}
    };
}
{
    const o = nepOpslag({ "personalisation.accent": "bogus", "display.brightness": 12 });
    const inst = maakInstellingen({ opslag: o, haal: async () => REGISTER });
    dat(inst.waarde("personalisation.accent") === undefined && !inst.klaar(), "zonder register is er niets om te keuren");
    await inst.laad();
    dat(inst.klaar() && inst.waarde("personalisation.accent") === "crimson", "een ongeldige opgeslagen waarde valt terug op de standaard");
    dat(inst.waarde("display.brightness") === 100, "ook buiten het bereik");
    dat(inst.zet("personalisation.accent", "azure") === true && o.account["personalisation.accent"] === "azure", "een accountkeuze gaat naar het account");
    dat(inst.zet("display.brightness", 70) === true && o.apparaat["display.brightness"] === 70 && o.account["display.brightness"] === 12, "een apparaatkeuze blijft op het apparaat");
    dat(inst.zet("display.brightness", 100) === true && !("display.brightness" in o.apparaat), "de standaard staat niet apart op het apparaat");
    for (const [k, w] of [["display.brightness", 59], ["display.brightness", 101], ["display.brightness", "70"], ["display.night", 1], ["personalisation.accent", "#FFF"], ["no.such", true], ["__proto__", true]]) {
        dat(inst.zet(k, w) === false, `geweigerd: ${k} = ${JSON.stringify(w)}`);
    }
    dat(o.account["display.night"] === undefined && o.apparaat["display.night"] === undefined, "een geweigerde waarde komt nergens terecht");
    dat(inst.standaard("display.brightness") === true && inst.standaard("personalisation.accent") === false, "weet of een sleutel van zijn standaard afwijkt");
    inst.zet("display.night", true);
    inst.herstel(["personalisation.accent", "display.night"]);
    dat(o.account["personalisation.accent"] === undefined && o.apparaat["display.night"] === undefined, "herstellen haalt de sleutel weg op de goede plek");
    dat(inst.standaard("personalisation.accent") && inst.waarde("display.night") === false, "en dan geldt de standaard");
}
{
    let pogingen = 0;
    const inst = maakInstellingen({ opslag: nepOpslag(), haal: async () => (pogingen++ ? REGISTER : null) });
    await inst.laad();
    dat(!inst.klaar() && inst.zet("display.night", true) === false, "geen antwoord: niets te zetten");
    await inst.laad();
    dat(inst.klaar(), "en een volgende poging mag opnieuw");
}

// ---------------------------------------------------------------------------
console.log("-- zoeken --");
const RIJEN = [
    { id: "a", cat: "display", catNaam: "Display", groep: "Brightness", label: "Brightness", woorden: "brightness dim dimmer darker screen" },
    { id: "b", cat: "display", catNaam: "Display", groep: "Brightness", label: "Night mode", woorden: "night warm evening" },
    { id: "c", cat: "system", catNaam: "System", groep: "Language and time", label: "Time zone", woorden: "timezone clock tijdzone" },
    { id: "d", cat: "account", catNaam: "Account", groep: "Your computer", label: "Computer name", woorden: "device hostname rename" },
    { id: "e", cat: "personalisation", catNaam: "Personalisation", groep: "Background", label: "Background", woorden: "wallpaper picture" }
];
const ids = (q, max) => zoekInstellingen(RIJEN, q, max).map((t) => t.rij.id);
dat(ids("dimmer")[0] === "a", "een trefwoord vindt de rij");
dat(ids("tijdzone")[0] === "c", "ook een Nederlands woord");
dat(ids("hostname")[0] === "d", "en een synoniem");
dat(ids("night")[0] === "b", "het label gaat voor");
dat(ids("bright")[0] === "a", "het begin van een label");
dat(ids("display").includes("a") && ids("display").includes("b"), "de categorienaam telt mee");
dat(ids("  ").length === 0 && ids("zzz").length === 0, "leeg of niets gevonden is een lege lijst");
dat(ids("e", 2).length === 2, "niet meer dan het maximum");
dat(ids("night zzz").length === 0 && ids("mode night")[0] === "b", "alle woorden moeten erin zitten");
const [treffer] = zoekInstellingen(RIJEN, "NIGHT");
dat(treffer.stuk && treffer.rij.label.slice(...treffer.stuk).toLowerCase() === "night", "het getypte deel van het label wordt aangewezen");

console.log(`\n${fouten ? fouten + " FAIL" : "alles PASS"}`);
process.exit(fouten ? 1 : 0);
