/**
 * De regel die je in Terminal typt: in woorden delen, een pad opschrijven zoals je het typt, en aanvullen met Tab. Hier zit niets van het
 * scherm in.
 */

/**
 * Deel een regel in woorden. Aanhalingstekens houden woorden bij elkaar, `>` en `>>` zijn losse tekens. Bij elk deel staat waar het begint en
 * eindigt; `open` zegt of er nog een aanhalingsteken openstaat.
 */
export function deel(regel) {
    const delen = [];
    let nu = null;
    let teken = null;
    const klaar = (tot) => {
        if (nu) delen.push({ ...nu, tot });
        nu = null;
    };
    for (let i = 0; i < regel.length; i += 1) {
        const c = regel[i];
        if (teken) {
            if (c === teken) teken = null;
            else nu.t += c;
        } else if (/\s/.test(c)) klaar(i);
        else if (c === ">") {
            klaar(i);
            const dubbel = regel[i + 1] === ">";
            delen.push({ pijl: dubbel ? ">>" : ">", van: i, tot: i + 1 + dubbel });
            if (dubbel) i += 1;
        } else {
            nu ??= { t: "", van: i };
            if (c === '"' || c === "'") teken = c;
            else nu.t += c;
        }
    }
    klaar(regel.length);
    return { delen, open: Boolean(teken) };
}

/** Een pad zoals je het zou typen: met aanhalingstekens als dat nodig is. Een dubbel aanhalingsteken in de naam komt tussen enkele. */
export const citeer = (pad) => (/[\s"'>&]/.test(pad) ? `"${pad.replaceAll('"', `"'"'"`)}"` : pad);

/** Past een naam bij een patroon? `*` staat voor willekeurig wat; zonder `*` is het "komt erin voor". Hoofdletters tellen niet. */
export function past(naam, patroon) {
    const n = naam.toLowerCase();
    const delen = patroon.toLowerCase().split("*");
    if (delen.length === 1) return n.includes(delen[0]);
    const eind = delen.pop();
    const begin = delen.shift();
    if (!n.startsWith(begin)) return false;
    let bij = begin.length;
    for (const d of delen) {
        const i = n.indexOf(d, bij);
        if (i < 0) return false;
        bij = i + d.length;
    }
    return n.length - eind.length >= bij && n.endsWith(eind);
}

/** Vlaggen (`-al`) los van de rest. `met` zijn vlaggen die het volgende woord opeten, zoals `-n 5`. Na `--` komen alleen nog namen. */
export function vlaggen(args, ...met) {
    const uit = { vlag: new Set(), waarde: {}, rest: [] };
    for (let i = 0; i < args.length; i += 1) {
        const a = args[i];
        if (a === "--") {
            uit.rest.push(...args.slice(i + 1));
            break;
        }
        if (met.includes(a)) {
            i += 1;
            uit.waarde[a] = args[i];
        } else if (a.length > 1 && a.startsWith("-")) for (const c of a.slice(1)) uit.vlag.add(c);
        else uit.rest.push(a);
    }
    return uit;
}

/** Na deze opdrachten komt een map, en na deze een script. */
const MAPPEN = new Set(["cd", "rmdir", "mkdir", "tree"]);
const SCRIPTS = new Set(["run", "python", "python3"]);

/** Hoe ver alle namen hetzelfde beginnen. */
const samen = (namen) => namen.reduce((a, b) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i += 1;
    return a.slice(0, i);
});

/**
 * Vul aan wat er voor de cursor staat: een opdracht, of een naam in een map. Geeft `{ tekst, keuzes }`: wat er dan staat, en de namen die nog
 * kunnen als er meer zijn. Of null als er niets past.
 */
export function vulAan(fs, map, opdrachten, voor) {
    const { delen } = deel(voor);
    const laatste = delen[delen.length - 1];
    const bezig = laatste && laatste.t !== undefined && laatste.tot === voor.length ? laatste : { t: "", van: voor.length };
    const eerder = delen.filter((d) => d !== bezig);
    const woord = bezig.t;
    const zet = (nieuw, staart, keuzes = []) => ({ tekst: voor.slice(0, bezig.van) + citeer(nieuw) + staart, keuzes });

    if (!eerder.length && !/^~|\//.test(woord)) {
        const kan = opdrachten.filter((c) => c.startsWith(woord.toLowerCase()));
        if (!kan.length) return null;
        return kan.length === 1 ? zet(kan[0], " ") : zet(samen(kan), "", kan);
    }
    const streep = woord.lastIndexOf("/") + 1;
    const plek = woord.slice(0, streep);
    const begin = woord.slice(streep);
    // Deze zijn zelf al een map: dan komt er alleen een streep achter.
    if (begin === ".." || (begin === "~" && !plek)) return zet(`${woord}/`, "");

    const cmd = eerder.length ? String(eerder[0].t).toLowerCase() : "run";
    const mag = (k) => k.type === "dir" || (!MAPPEN.has(cmd) && (!SCRIPTS.has(cmd) || eerder.length > 1 || /\.py$/i.test(k.name)));
    const alle = fs.list(fs.resolve(map, plek || ".")).filter((k) => mag(k) && (begin.startsWith(".") || !k.name.startsWith(".")));
    const precies = alle.filter((k) => k.name.startsWith(begin));
    const raak = precies.length ? precies : alle.filter((k) => k.name.toLowerCase().startsWith(begin.toLowerCase()));
    if (!raak.length) return null;
    // Een naam die met een streepje of een slangetje begint is anders een vlag, of je eigen map.
    const pad = (naam) => (!plek && /^[-~]/.test(naam) ? "./" : plek) + naam;
    if (raak.length === 1) return raak[0].type === "dir" ? zet(pad(`${raak[0].name}/`), "") : zet(pad(raak[0].name), " ");
    const gelijk = samen(raak.map((k) => k.name));
    return zet(pad(gelijk.length > begin.length ? gelijk : begin), "", raak.map((k) => `${k.name}${k.type === "dir" ? "/" : ""}`));
}
