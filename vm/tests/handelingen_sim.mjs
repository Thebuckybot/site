/**
 * Wat er met bestanden gebeurt, zonder scherm: de dienst die Files, Terminal en scripts delen, de prullenbak, de zinnen, de keuze en de regel
 * die je in Terminal typt.
 *
 * Draaien: node vm/tests/handelingen_sim.mjs [reeksen] [eerste zaad]. De belofte die hier telt: niets verdwijnt zonder weg terug, en wat niet
 * lukt verandert niets.
 */
import assert from "node:assert/strict";
import { createEventBus } from "../core/eventBus.js";
import { createRuntime } from "../core/runtime/index.js";
import { basis, dicht, mapVan, plak, vast } from "../shell/bestanden.js";
import { maakSelectie } from "../shell/files/selectie.js";
import { buitenste, maakHandelingen } from "../shell/handelingen.js";
import { maakPrullenbak } from "../shell/prullenbak.js";
import { maakSchijf } from "../shell/schijf.js";
import { maakBestanden } from "../shell/seed.js";
import { citeer, deel, vlaggen, vulAan } from "../shell/terminal/woorden.js";
import { MAX_PINS, maakVastgezet } from "../shell/vastgezet.js";
import { maakVerslag } from "../shell/verslag.js";
import { dobbel, inApparaat } from "./opslag_hulp.mjs";

const REEKSEN = Number(process.argv[2]) || 60;
const EERSTE = Number(process.argv[3]) || 1;
const goed = [];
const test = async (naam, doe) => {
    await doe();
    goed.push(naam);
};
const VAN_JS = ["constructor", "toString", "hasOwnProperty", "__proto__"];

function wereld() {
    const bus = createEventBus();
    const fs = maakBestanden("nova", bus);
    const bak = maakPrullenbak(bus);
    const doen = maakHandelingen(fs, bak);
    const gemeld = [];
    const verslag = maakVerslag(fs, (tekst, knop) => { gemeld.push({ tekst, knop }); });
    const H = (p = "") => plak(fs.homePath, p).replace(/\/$/, "");
    const zet = (p, tekst = basis(p)) => fs.write(p.startsWith("/") ? p : H(p), tekst, { create: true, owner: "nova" });
    return { bus, fs, bak, doen, verslag, gemeld, H, zet, map: (p) => fs.mkdir(p.startsWith("/") ? p : H(p), { recursive: true, owner: "nova" }), bakNamen: () => bak.lijst().map((x) => x.van.replace(fs.homePath, "~")) };
}
const namen = (fs, map) => fs.list(map).map((k) => k.name);
/** Alles wat er is, met datum en vlaggen, om te zien of er echt niets veranderde. */
function foto({ fs, bak }) {
    const loop = (pad, k) => (k.type === "dir" ? [`${pad}/`, ...Object.values(k.children).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((x) => loop(`${pad}/${x.name}`, x))]
        : [`${pad} ${k.modifiedAt} ${Boolean(k.flags.executable)} ${k.mime} ${JSON.stringify(k.content)}`]);
    return [...loop("", fs.get("/")), ...bak.lijst().flatMap((x) => loop(`${x.id} ${x.van}`, x.knoop))];
}
const alles = (fs, map = "/") => fs.list(map).flatMap((k) => [k.path, ...(k.type === "dir" ? alles(fs, k.path) : [])]);

/* ---------- de dienst, met willekeurige handelingen ---------- */
await test(`${REEKSEN} willekeurige reeksen: niets kwijt, niets vervangen, alles of niets, en Undo zet het precies terug`, () => {
    for (let zaad = EERSTE; zaad < EERSTE + REEKSEN; zaad += 1) {
        const w = wereld();
        const { fs, bak, doen } = w;
        const d = dobbel(zaad);
        const vastIn = alles(fs).filter((p) => vast(fs, p));
        const systeem = JSON.stringify(alles(fs, "/system").map((p) => fs.get(p).content));
        let n = 0;
        const mappen = () => ["/", ...alles(fs).filter((p) => fs.isDir(p))];
        const paar = () => Array.from({ length: 1 + Math.floor(d.kans() * 3) }, () => d.uit(alles(fs)));
        const naam = () => d.uit(["a.txt", "b.txt", "a", "m", "Documents", "readme.txt", ...VAN_JS, "..", "a/b", "", "nieuw?", "x".repeat(65), "sys.py"]);
        const bakIds = () => bak.lijst().map((x) => x.id).filter(() => d.kans() < 0.5);
        const doe = {
            hernoem: () => doen.hernoem(d.uit(alles(fs)), plak(d.kans() < 0.5 ? d.uit(mappen()) : mapVan(d.uit(alles(fs))), naam())),
            verplaats: () => doen.verplaats(paar(), d.uit(mappen())),
            kopieerNaar: () => doen.kopieerNaar(d.uit(alles(fs)), plak(d.uit(mappen()), naam())),
            kopieer: () => doen.kopieer(paar(), d.uit(mappen())),
            weg: () => doen.weg(paar()),
            terug: () => doen.terug(bakIds()),
            plak: () => { doen.onthoudVoorPlakken(paar(), d.kans() < 0.6); if (d.kans() < 0.4) doen[d.uit(["weg", "verplaats"])](paar(), d.uit(mappen())); return null; },
            ongedaan: () => (doen.laatste() ? doen.laatste()() : null),
            nieuw: () => { w.zet(plak(d.uit(mappen().filter((m) => !dicht(fs, m))), `n${n += 1}.txt`), `tekst ${zaad} ${n}`); return null; },
            plakken: () => doen.plak(d.uit(mappen()))
        };
        for (let stap = 0; stap < 40; stap += 1) {
            const wat = d.uit(Object.keys(doe));
            const [voor, er, boven] = [foto(w), inApparaat(fs, bak), doen.laatste()];
            const r = doe[wat]();
            const plek = `zaad ${zaad}, stap ${stap}, ${wat}: ${r && r.error}`;
            const nu = inApparaat(fs, bak);
            for (const tekst of er) assert.ok(nu.has(tekst), `${plek}: kwijt: ${tekst.slice(0, 60)}`);
            for (const p of vastIn) assert.ok(fs.exists(p), `${plek}: ${p} hoort te blijven`);
            assert.equal(JSON.stringify(alles(fs, "/system").map((p) => fs.get(p).content)), systeem, plek);
            if (!r) continue;
            if (!r.ok) {
                assert.deepEqual(foto(w), voor, `${plek}: niet gelukt, en toch veranderd`);
                assert.ok(r.error && !/undefined|\[object/.test(r.error), plek);
                continue;
            }
            for (const k of r.klaar) if (k.pad) assert.equal(fs.get(k.pad), k.knoop, `${plek}: ${k.pad}`);
            if (!r.ongedaan) continue;
            assert.equal(doen.laatste(), r.ongedaan, plek);
            if (d.kans() < 0.5) continue;
            // Meteen terugdraaien: alles staat er weer precies zo, ook de datums.
            const om = r.ongedaan();
            assert.ok(om.ok, `${plek}: Undo: ${om.error}`);
            assert.deepEqual(foto(w).sort(), voor.sort(), `${plek}: Undo zette iets anders terug`);
            assert.equal(doen.laatste(), boven, plek);
            assert.equal(r.ongedaan().ok, false, `${plek}: een tweede keer Undo`);
            assert.deepEqual(foto(w).sort(), voor.sort(), plek);
        }
    }
});

await test("wat vastzit zijn precies de mappen waar de VM mee begint, en wat je er zelf naast zet niet", () => {
    const { fs, doen, H } = wereld();
    assert.deepEqual(fs.list("/").filter((k) => vast(fs, k.path)).map((k) => k.name), fs.list("/").map((k) => k.name));
    assert.deepEqual(alles(fs).filter((p) => vast(fs, p) && mapVan(p) !== "/" && !dicht(fs, p)), ["/users/nova", H(), H("Desktop")]);
    assert.ok(doen.verplaats([H("Documents"), "/projects/scripts"], "/").ok);
    assert.ok(doen.verplaats(["/Documents"], H()).ok, "en weer terug");
    assert.ok(doen.weg(["/scripts"]).ok);
});

await test("er wordt nooit iets vervangen: een nummer in een map, en een weigering bij een naam die je zelf typt", () => {
    const { fs, doen, H, zet, map } = wereld();
    map("m"); zet("a.txt", "buiten"); zet("m/a.txt", "binnen");
    assert.match(doen.hernoem(H("a.txt"), H("m/a.txt")).error, /taken/);
    assert.match(doen.kopieerNaar(H("a.txt"), H("m/a.txt")).error, /taken/);
    assert.equal(doen.kopieer([H("a.txt")], H("m")).klaar[0].pad, H("m/a (2).txt"));
    assert.equal(doen.verplaats([H("a.txt")], H("m")).klaar[0].pad, H("m/a (3).txt"));
    assert.deepEqual(fs.list(H("m")).map((k) => k.node.content), ["buiten", "buiten", "binnen"]);
    // Twee dingen met dezelfde naam uit verschillende mappen.
    map("n"); map("p"); zet("n/x", "een"); zet("p/x", "twee");
    assert.deepEqual(doen.verplaats([H("n/x"), H("p/x")], H("m")).klaar.map((k) => basis(k.pad)), ["x", "x (2)"]);
    // Een kopie naast het origineel, en een map die een nummer krijgt zonder dat er een punt in de weg zit.
    zet("v1.2/erin.txt".replace("/", "_"), "los"); map("v1.2"); zet("v1.2/erin.txt", "mee");
    const kopie = doen.kopieer([H("v1.2")], H());
    assert.equal(kopie.klaar[0].pad, H("v1.2 (2)"));
    fs.write(H("v1.2 (2)/erin.txt"), "anders");
    assert.equal(fs.read(H("v1.2/erin.txt")).content, "mee", "een kopie deelt niets met het origineel");
});

await test("lukt een van de dingen niet, dan is er niets veranderd", () => {
    const w = wereld();
    const { fs, bak, doen, H, zet, map } = w;
    map("m"); ["a", "b", "c"].forEach((n) => zet(n));
    const voor = foto(w);
    const mis = (r, reden, pad) => { assert.equal(r.ok, false); assert.match(r.error, reden); if (pad) assert.equal(r.pad, pad); assert.deepEqual(foto(w), voor); assert.equal(doen.laatste(), null); };
    mis(doen.weg([H("a"), H("Desktop"), H("b")]), /system/, H("Desktop"));
    mis(doen.verplaats([H("a"), "/projects", H("b")], H("m")), /system/, "/projects");
    mis(doen.verplaats([H("a"), H("nergens")], H("m")), /No such/, H("nergens"));
    mis(doen.weg([H("a"), H("nergens")]), /not exist/, H("nergens"));
    mis(doen.verplaats([H("a")], "/system"), /read only/);
    mis(doen.kopieer([H("a")], "/system"), /read only/);
    mis(doen.verplaats(["/system/version.sys"], H("m")), /system|read only/);
    mis(doen.weg(["/system"]), /system/);
    mis(doen.verplaats([H("m")], H("m")), /itself/);
    mis(doen.kopieer([H("m")], H("m")), /itself/);
    mis(doen.verplaats([H("a")], H("nergens")), /not exist/);
    mis(doen.verplaats([H("a"), H("b")], H()), /already there/);
    // Een kopie van drie dingen op een schijf waar er nog twee bij passen.
    let vol = 0;
    while (zet(`/downloads/${vol}`).ok) vol += 1;
    for (const i of [0, 1]) fs.remove(`/downloads/${i}`);
    const bijna = foto(w);
    const r = doen.kopieer([H("a"), H("b"), H("c")], H("m"));
    assert.deepEqual([r.ok, r.pad, /full/.test(r.error)], [false, H("c"), true]);
    assert.deepEqual(foto(w), bijna);
    assert.equal(doen.verplaats([H("a"), H("b"), H("c")], H("m")).ok, true, "verplaatsen kost geen plek");
    // De prullenbak zelf is vol: dan gaat er niets meer weg, en er verdwijnt ook niets om plek te maken.
    while (bak.lijst().length < 1000 && !bak.vol()) bak.leg(H("x"), fs.get(H("m/a")));
    const stil = foto(w);
    assert.match(doen.weg([H("m/a"), H("m/b")]).error, /Trash is full/);
    assert.deepEqual(foto(w), stil);
});

await test("terugzetten: op zijn plek, met een nummer, of in Documents", () => {
    const w = wereld();
    const { fs, bak, doen, H, zet, map } = w;
    map("m"); zet("m/a.txt", "een"); zet("m/b.txt");
    const id = (naam) => bak.lijst().find((x) => basis(x.van) === naam).id;
    // Eerst een bestand, dan de map eromheen: samen terug staat het bestand weer in de map.
    doen.weg([H("m/a.txt")]); doen.weg([H("m")]);
    assert.deepEqual(doen.terug([id("a.txt"), id("m")]).klaar.map((k) => k.pad), [H("m"), H("m/a.txt")]);
    assert.deepEqual([namen(fs, H("m")), bak.lijst().length], [["a.txt", "b.txt"], 0]);
    doen.weg([H("m/a.txt")]); zet("m/a.txt", "twee");
    assert.equal(doen.terug([id("a.txt")]).klaar[0].pad, H("m/a (2).txt"));
    assert.equal(fs.read(H("m/a (2).txt")).content, "een");
    doen.weg([H("m/b.txt")]); doen.weg([H("m")]);
    assert.equal(doen.terug([id("b.txt")]).klaar[0].pad, H("Documents/b.txt"), "de map is weg");
    // Een bestand op de plek van de oude map telt niet als map.
    zet("m", "nu een bestand"); zet("los.txt");
    map("d"); zet("d/c.txt"); doen.weg([H("d/c.txt")]); doen.weg([H("d")]); zet("d", "bestand");
    assert.equal(doen.terug([id("c.txt")]).klaar[0].pad, H("Documents/c.txt"));
    fs.remove(H("Documents"), { recursive: true });
    zet("e"); doen.weg([H("e")]); map("q"); zet("q/f"); doen.weg([H("q/f")]); fs.remove(H("q"), { recursive: true });
    assert.deepEqual(doen.terug([id("e"), id("f")]).klaar.map((k) => k.pad), [H("e"), H("f")], "zonder Documents in je eigen map");
    // Wat er niet meer in zit komt niet terug, en de rest dan ook niet.
    doen.weg([H("e"), H("f")]);
    const [e, f] = [id("e"), id("f")];
    doen.wis([e]);
    const r = doen.terug([e, f]);
    assert.deepEqual([r.ok, r.voorgoed, fs.exists(H("f")), Boolean(bak.geef(f))], [false, true, false, true]);
});

await test("wat samen weggaat ging op hetzelfde moment weg, en staat in de prullenbak dus op naam", () => {
    const { bak, doen, zet, H } = wereld();
    const echt = Date.now;
    let klok = 1e12;
    Date.now = () => (klok += 5);
    try {
        for (const n of ["a", "b", "c", "later"]) zet(n);
        doen.weg([H("b"), H("a"), H("c")]);
        doen.weg([H("later")]);
    } finally {
        Date.now = echt;
    }
    const op = Object.fromEntries(bak.lijst().map((x) => [basis(x.van), x.op]));
    assert.ok(op.a === op.b && op.b === op.c && op.c < op.later, JSON.stringify(op));
});

await test("Undo: tot twintig keer, van wat nu waar staat, en maar een keer", () => {
    const { fs, doen, H, zet, map, bak } = wereld();
    zet("a.txt", "x"); map("m"); map("n");
    assert.equal(doen.laatste(), null);
    const namenRij = Array.from({ length: 25 }, (_x, i) => `a${i}.txt`);
    let nu = "a.txt";
    for (const n of namenRij) { assert.ok(doen.hernoem(H(nu), H(n)).ok); nu = n; }
    let keer = 0;
    while (doen.laatste() && doen.laatste()().ok) keer += 1;
    assert.deepEqual([keer, fs.exists(H("a4.txt"))], [20, true]);
    // Verhuisd nadat het een andere naam kreeg: Undo haalt het daar weg.
    const om = doen.hernoem(H("a4.txt"), H("b.txt")).ongedaan;
    doen.verplaats([H("b.txt")], H("m"));
    assert.deepEqual([om().ok, namen(fs, H("m")), fs.exists(H("a4.txt"))], [true, [], true]);
    // De oude naam is intussen bezet, en de oude map is weg.
    const om2 = doen.verplaats([H("a4.txt")], H("m")).ongedaan;
    zet("a4.txt", "nieuw");
    assert.equal(om2().klaar[0].pad, H("a4 (2).txt"));
    zet("n/c.txt"); const om3 = doen.verplaats([H("n/c.txt")], H("m")).ongedaan;
    fs.remove(H("n"), { recursive: true });
    const mis = om3();
    assert.deepEqual([mis.ok, mis.voorgoed, /folder/.test(mis.error), fs.exists(H("m/c.txt"))], [false, undefined, true, true]);
    map("n");
    assert.equal(om3().ok, true, "met de map terug lukt het alsnog");
    // Intussen in de prullenbak: dan is er niets terug te draaien, en dat blijft zo.
    const om4 = doen.hernoem(H("n/c.txt"), H("n/d.txt")).ongedaan;
    doen.weg([H("n/d.txt")], { stapel: false });
    assert.deepEqual([om4().voorgoed, doen.laatste() === om4, bak.lijst().length], [true, false, 1]);
});

await test("knippen en plakken volgt het bestand, en plakt een keer", () => {
    const { fs, doen, H, zet, map } = wereld();
    map("m"); map("n"); zet("a.txt", "x"); zet("b.txt");
    assert.match(doen.plak(H("m")).error, /clipboard is empty/);
    doen.onthoudVoorPlakken([H("a.txt"), H("b.txt")], true);
    doen.hernoem(H("a.txt"), H("c.txt"));
    assert.deepEqual(doen.plak(H("m")).klaar.map((k) => basis(k.pad)), ["c.txt", "b.txt"]);
    assert.equal(doen.klembord(), null);
    // Kopieren mag vaker, ook op dezelfde plek.
    doen.onthoudVoorPlakken([H("m/b.txt")], false);
    assert.deepEqual([1, 2].map(() => basis(doen.plak(H("m")).klaar[0].pad)), ["b (2).txt", "b (3).txt"]);
    // Een andere app zette iets nieuws op de plek van wat je knipte: dat blijft liggen als het geknipte nog ergens is.
    doen.onthoudVoorPlakken([H("m/c.txt")], true);
    doen.hernoem(H("m/c.txt"), H("m/oud.txt")); zet("m/c.txt", "van een ander");
    assert.equal(basis(doen.plak(H("n")).klaar[0].pad), "oud.txt");
    assert.equal(fs.read(H("m/c.txt")).content, "van een ander");
    // Ook als het geknipte in de prullenbak ligt. Zet je het terug, dan gaat het alsnog mee. Wat je kopieerde is wat er nu onder die naam staat.
    zet("d.txt", "geknipt"); doen.onthoudVoorPlakken([H("b.txt"), H("d.txt")].filter(fs.exists), true);
    doen.weg([H("d.txt")]); zet("d.txt", "van een ander");
    assert.deepEqual(doen.plak(H("n")), { ok: false, error: "it is not there any more", pad: H("d.txt") });
    assert.equal(fs.read(H("d.txt")).content, "van een ander");
    fs.remove(H("d.txt")); doen.laatste()();
    assert.equal(fs.read(doen.plak(H("n")).klaar[0].pad).content, "geknipt");
    zet("e.txt", "oud"); doen.onthoudVoorPlakken([H("e.txt")], false); fs.remove(H("e.txt")); zet("e.txt", "nieuw");
    assert.equal(fs.read(doen.plak(H("n")).klaar[0].pad).content, "nieuw");
    // Een map in zichzelf plakken kan niet, en het klembord blijft dan staan.
    doen.onthoudVoorPlakken([H("m")], true); map("m/diep");
    assert.match(doen.plak(H("m/diep")).error, /itself/);
    assert.ok(doen.klembord());
    assert.deepEqual(buitenste(["/a", "/a/b", "/ab", "/a", "/c/d"]), ["/a", "/ab", "/c/d"]);
});

await test("namen die uitbreken of raar zijn: ze blijven binnen, en gaan heel naar de prullenbak en terug", () => {
    const w = wereld();
    const { fs, bak, doen, H, zet, map } = w;
    zet("a.txt");
    for (const p of ["..", ".", "...", "", " a", "a ", "a/b", "<b>", "a\nb", "sys.py", "os", "x".repeat(65)]) assert.equal(doen.hernoem(H("a.txt"), `${fs.homePath}/${p}`).ok, false, JSON.stringify(p));
    // Een pad met .. komt uit waar het uitkomt, met de gewone regels voor die plek.
    assert.match(doen.hernoem(H("a.txt"), fs.resolve(H("Documents"), "../../../../system/x")).error, /read only/);
    // Een script mag meer in een naam. Weggooien, terugzetten en verplaatsen werken daar ook mee.
    map("m");
    for (const naam of [...VAN_JS, "a\nb", '"', "<img src=x>", "é", " ", "~", "-rf", "x".repeat(300), "a.constructor"]) {
        const pad = `${H("m")}/${naam}`;
        assert.ok(fs.write(pad, naam, { create: true }).ok, naam);
        assert.ok(doen.weg([pad]).ok, naam);
        assert.equal(fs.exists(pad), false);
        const r = doen.terug([bak.lijst()[0].id]);
        assert.deepEqual([r.klaar[0].pad, fs.get(pad).content], [pad, naam]);
        assert.equal(basis(doen.verplaats([pad], H()).klaar[0].pad), naam);
    }
    // Een pad dat te lang wordt gaat niet door, en er blijft niets half achter.
    let diep = "/projects/data";
    while (diep.length < 900) { diep = `${diep}/${"d".repeat(60)}`; fs.mkdir(diep, { recursive: true }); }
    const voor = foto(w);
    assert.match(doen.verplaats([H("m"), H("x".repeat(300))], diep).error, /too long/);
    assert.deepEqual(foto(w), voor);
});

/* ---------- scripts ---------- */
await test("wat een script weggooit staat in de prullenbak, behalve wat het zelf maakte", () => {
    const w = wereld();
    const { fs, bus, bak, doen, H, zet, map, bakNamen } = w;
    const draai = (bron) => createRuntime({ filesystem: maakSchijf(fs, bus, doen), cwd: H(), owner: "script", snapshot: { online: false } }).run(bron, { argv: [] });
    zet("van-mij.txt", "werk"); map("map"); zet("map/erin.txt", "ook werk");
    let r = draai('files.write("tijdelijk/diep/x.txt", "1")\nfiles.append("tijdelijk/diep/x.txt", "2")\nfiles.delete("tijdelijk")\nfiles.delete("van-mij.txt")\nfiles.delete("map")\nprint(files.exists("tijdelijk"), files.exists("map"))');
    assert.deepEqual([r.ok, r.output], [true, ["False False"]], r.error);
    assert.deepEqual(bakNamen(), ["~/van-mij.txt", "~/map"]);
    assert.equal(doen.laatste(), null, "Undo gaat over wat je zelf deed");
    assert.equal(doen.terug(bak.lijst().map((x) => x.id)).ok, true);
    assert.equal(fs.read(H("map/erin.txt")).content, "ook werk");
    // Er zit iets van de speler in een map van het script: dan gaat de hele map naar de prullenbak.
    const schijf = maakSchijf(fs, bus, doen);
    schijf.mkdir(H("nieuw"), {}); schijf.write(H("nieuw/s.txt"), "script", { create: true }); zet("nieuw/p.txt", "speler");
    assert.ok(schijf.remove(H("nieuw"), { recursive: true }).ok);
    assert.deepEqual(bakNamen(), ["~/nieuw"]);
    doen.wis([bak.lijst()[0].id]);
    // Het script maakte het, en daarna schreef de speler erin.
    schijf.write(H("rapport.txt"), "script", { create: true });
    fs.write(H("rapport.txt"), "bijgewerkt door de speler");
    fs.get(H("rapport.txt")).modifiedAt += 5;
    schijf.remove(H("rapport.txt"), { recursive: true });
    assert.equal(bak.lijst()[0].knoop.content, "bijgewerkt door de speler");
    doen.wis([bak.lijst()[0].id]);
    // Verplaatsen is geen weggooien, en naar dezelfde plek is niets doen.
    r = draai('files.move("van-mij.txt", "elders.txt")\nfiles.move("elders.txt", "./elders.txt")\nprint(files.read("elders.txt"), files.exists("van-mij.txt"))');
    assert.deepEqual([r.ok, r.output, bakNamen()], [true, ["werk False"], []], r.error);
    // Wat van het systeem is blijft, met een fout die het zegt.
    for (const p of ["~", "/projects", "~/Desktop", "/system", "/system/version.sys", "/"]) {
        r = draai(`files.delete("${p}")`);
        assert.ok(!r.ok && /system|No such/.test(r.error), `${p}: ${r.error}`);
    }
    // In /system komt niets bij en gaat niets weg: wat daar staat wordt nooit bewaard.
    const systeem = alles(fs, "/system").map((p) => fs.get(p).content);
    for (const doe of ['files.move("elders.txt", "/system/elders.txt")', 'files.move("elders.txt", "/system/version.sys")', 'files.move("/system/version.sys", "v.txt")', 'files.move("/system/version.sys", "elders.txt")', 'files.write("/system/x.txt", "x")', 'files.write("/system/version.sys", "x")', 'files.mkdir("/system/m")', 'files.copy("elders.txt", "/system/m/elders.txt")']) {
        r = draai(doe);
        assert.ok(!r.ok && /read only|belongs to the system/.test(r.error), `${doe}: ${r.error}`);
    }
    assert.deepEqual([alles(fs, "/system").map((p) => fs.get(p).content), fs.read(H("elders.txt")).content, fs.exists(H("v.txt"))], [systeem, "werk", false]);
    assert.ok(fs.isDir(H("Desktop")) && fs.isDir("/projects") && bakNamen().length === 0);
    // Een volle prullenbak: het script krijgt een fout, en het bestand blijft staan.
    while (!bak.vol()) bak.leg(H("x"), fs.get(H("elders.txt")));
    r = draai('files.delete("elders.txt")');
    assert.ok(!r.ok && /Trash is full/.test(r.error) && fs.exists(H("elders.txt")), r.error);
});

await test("een script dat verplaatst maakt van jouw bestand geen eigen bestand, en wat er al stond gaat naar de prullenbak", () => {
    const w = wereld();
    const { fs, bus, bak, doen, H, zet, bakNamen } = w;
    const draai = (bron) => createRuntime({ filesystem: maakSchijf(fs, bus, doen), cwd: H(), owner: "script", snapshot: { online: false } }).run(bron, { argv: [] });
    // Verplaatsen en daarna weggooien, in een run: het is nog steeds jouw werk.
    zet("a.py", "mijn werk"); fs.setFlag(H("a.py"), "executable", true); fs.get(H("a.py")).modifiedAt = Date.UTC(2026, 11, 20);
    const knoop = fs.get(H("a.py"));
    let r = draai('files.move("a.py", "diep/er/b.py")');
    assert.deepEqual([r.ok, fs.get(H("diep/er/b.py")) === knoop, knoop.modifiedAt, knoop.flags.executable, knoop.name], [true, true, Date.UTC(2026, 11, 20), true, "b.py"], r.error);
    r = draai('files.move("diep/er/b.py", "c.py")\nfiles.delete("c.py")');
    assert.deepEqual([r.ok, bakNamen(), bak.lijst()[0].knoop.content], [true, ["~/c.py"], "mijn werk"], r.error);
    // Er staat al iets van jou op de nieuwe plek: dat is niet weg.
    zet("een.txt", "een"); zet("twee.txt", "twee");
    r = draai('files.move("een.txt", "twee.txt")\nprint(files.read("twee.txt"), files.exists("een.txt"))');
    assert.deepEqual([r.ok, r.output, bakNamen().sort(), bak.lijst().map((x) => x.knoop.content).sort()], [true, ["een False"], ["~/c.py", "~/twee.txt"], ["mijn werk", "twee"]], r.error);
    // Iets tijdelijks dat het script zelf maakte, schuift gewoon over het vorige heen.
    r = draai('for i in range(3):\n    files.write("tmp.txt", str(i))\n    files.move("tmp.txt", "laatste.txt")\nfiles.delete("laatste.txt")\nprint(files.exists("laatste.txt"))');
    assert.deepEqual([r.ok, r.output, bak.lijst().length], [true, ["False"], 2], r.error);
    // Een bestand komt niet in de plaats van een map, en iets dat er niet is verplaats je niet.
    const voor = foto(w);
    for (const doe of ['files.move("twee.txt", "Documents")', 'files.move("bestaat-niet.txt", "x.txt")', 'files.move("Documents", "Papieren")', 'files.move("twee.txt", "twee.txt/x.txt")']) assert.equal(draai(doe).ok, false, doe);
    assert.deepEqual(foto(w), voor);
});

await test("wat de speler in een bestand van het script schrijft, is ook van de speler", () => {
    const { fs, bus, bak, doen, H } = wereld();
    const schijf = maakSchijf(fs, bus, doen);
    const log = H("log.txt");
    // Het script maakt iets, wacht op een antwoord, en de speler zet er ondertussen iets bij. Daarna schrijft het script er weer in.
    schijf.write(log, "script", { create: true });
    fs.write(log, "script + speler");
    fs.get(log).modifiedAt += 5;
    schijf.write(log, `${fs.read(log).content} + script`, { create: true });
    assert.ok(schijf.remove(log, { recursive: true }).ok);
    assert.deepEqual(bak.lijst().map((x) => x.knoop.content), ["script + speler + script"]);
});

await test("files.move naar dezelfde plek gooide het bestand weg, ook in de VM van de arcade", () => {
    const { fs, H, zet } = wereld();
    zet("a.txt", "werk");
    for (const naar of ["a.txt", "./a.txt", "~/a.txt", "Documents/../a.txt"]) {
        const r = createRuntime({ filesystem: fs, cwd: H(), snapshot: { online: false } }).run(`files.move("a.txt", "${naar}")\nprint(files.read("a.txt"))`, { argv: [] });
        assert.deepEqual([r.ok, r.output], [true, ["werk"]], `${naar}: ${r.error}`);
    }
});

/* ---------- wat erover gezegd wordt ---------- */
await test("vastgezette mappen lopen mee met verhuizen, en komen terug als de map terugkomt", () => {
    const { fs, bus, bak, doen, H, map, zet } = wereld();
    const bewaard = {};
    const pins = maakVastgezet({ fs, bus, opslag: { waarde: (s) => bewaard[s], instelling: (s, w) => { bewaard[s] = w; } } });
    assert.deepEqual(pins.lijst(), []);
    map("a/b/c");
    map("d");
    map("/los");
    zet("bestand.txt");
    for (const p of [H("a/b"), H("d"), "/los"]) assert.equal(pins.zet(p, true), true);
    pins.zet(H("d"), true);                                             // nog eens geeft hem niet dubbel
    assert.deepEqual(bewaard["files.pins"], ["~/a/b", "/los", "~/d"], "het korte pad, zonder naam van de speler");
    // Hernoemen van de map zelf, van een map erboven, en naar buiten de eigen map.
    doen.hernoem(H("d"), H("e"));
    doen.verplaats([H("a")], H("e"));
    assert.deepEqual(pins.lijst(), [H("e/a/b"), "/los", H("e")]);
    doen.verplaats([H("e")], "/los");
    assert.deepEqual(bewaard["files.pins"], ["/los/e/a/b", "/los", "/los/e"]);
    // Een map die zo begint maar het niet is, loopt niet mee.
    map("/losse");
    pins.zet("/losse", true);
    doen.hernoem("/los", "/vast");
    assert.deepEqual(pins.lijst(), ["/vast/e/a/b", "/vast", "/vast/e", "/losse"]);
    // Weggegooid: even niet te zien, en na Undo weer.
    doen.weg(["/vast"]);
    assert.deepEqual(pins.lijst(), ["/losse"]);
    doen.laatste()();
    assert.equal(pins.lijst().length, 4);
    assert.equal(bak.lijst().length, 0);
    // Vol is vol, maar wat er niet meer is maakt plaats.
    for (let i = 4; i < MAX_PINS; i += 1) map(`p${i}`) && assert.equal(pins.zet(H(`p${i}`), true), true);
    map("te-veel");
    assert.equal(pins.zet(H("te-veel"), true), false);
    assert.equal(bewaard["files.pins"].length, MAX_PINS);
    doen.weg([H("p5")]);
    assert.equal(pins.zet(H("te-veel"), true), true);
    assert.ok(pins.lijst().includes(H("te-veel")) && !bewaard["files.pins"].includes("~/p5"));
    pins.zet(H("te-veel"), false);
    assert.ok(!pins.lijst().includes(H("te-veel")));
    // Rommel in de instellingen, een bestand, of een map die iemand anders zo noemt, breekt niets.
    for (const rommel of [null, "x", {}, ["~/bestaat-niet", "~/bestand.txt", "~/d"], [1, null]]) {
        bewaard["files.pins"] = rommel;
        assert.doesNotThrow(() => pins.lijst());
        assert.deepEqual(pins.lijst(), []);
    }
});
await test("de zinnen zeggen waar het nu staat, en waarom iets niet ging", () => {
    const w = wereld();
    const { fs, bak, doen, verslag, gemeld, H, zet, map } = w;
    const laatst = () => gemeld[gemeld.length - 1];
    const zegt = (wat, r, tekst, knop) => { assert.equal(verslag.zeg(wat, r), r.ok); assert.deepEqual([laatst().tekst, Boolean(laatst().knop)], [tekst, knop]); };
    map("m"); ["a.txt", "b.txt", "c.txt"].forEach((n) => zet(n));
    zegt("renamed", doen.hernoem(H("a.txt"), H("d.txt")), "Renamed a.txt to d.txt.", true);
    zegt("renamed", doen.hernoem(H("d.txt"), H("m/a.txt")), "Moved d.txt to m as a.txt.", true);
    zegt("renamed", doen.hernoem(H("b.txt"), H("m/b.txt")), "Moved b.txt to m.", true);
    zegt("renamed", doen.hernoem(H("c.txt"), H("m")), "Nothing was renamed: That name is already taken here.", false);
    zegt("trashed", doen.weg([H("m/b.txt")]), "Moved b.txt to the Trash.", true);
    laatst().knop.doe();
    assert.deepEqual([laatst().tekst, laatst().knop], ["b.txt is back in m.", null]);
    zegt("copied", doen.kopieer([H("m/a.txt")], H("m")), "Copied a.txt to m as a (2).txt, because that name was taken.", false);
    zegt("copied", doen.kopieer([H("m/a.txt"), H("c.txt")], H("m")), "Copied 2 items to m. One name was taken, so there is a number behind it.", false);
    zegt("moved", doen.verplaats([H("m/a.txt"), H("m/b.txt")], H()), "Moved 2 items to Home.", true);
    zegt("moved", doen.verplaats([H("Desktop")], "/projects"), "Desktop was not moved: that belongs to the system.", false);
    zegt("moved", doen.verplaats([H("a.txt")], H()), "Nothing was moved: it is already there.", false);
    zegt("trashed", doen.weg([H("a.txt"), H("b.txt")]), "Moved 2 items to the Trash.", true);
    zegt("back", doen.terug(bak.lijst().map((x) => x.id)), "2 items are back in Home.", false);
    doen.weg([H("a.txt")]); zet("a.txt", "nieuw");
    zegt("back", doen.terug([bak.lijst()[0].id]), "a.txt is back in Home as a (2).txt, because that name was taken.", false);
    zet("m/z.txt"); doen.weg([H("m/z.txt")]); doen.weg([H("m")]);
    zegt("back", doen.terug([bak.lijst()[0].id]), "z.txt is back in Documents. Its old folder is gone.", false);
    zegt("back", doen.terug(["bestaatniet"]), "Could not undo that: that is no longer in the Trash.", false);
    // Lukt Undo nu niet, dan staat de knop er weer. Kan het nooit meer, dan niet.
    const stap = doen.hernoem(H("a.txt"), H("e.txt")).ongedaan;
    const map2 = fs.get(H("e.txt"));
    doen.weg([H("e.txt")], { stapel: false });
    verslag.terug(stap);
    assert.deepEqual([laatst().tekst, laatst().knop], ["Could not put a.txt back: it is not there any more.", null]);
    assert.equal(map2.name, "e.txt");
    zegt("trashed", doen.weg([H("b.txt")]), "Moved b.txt to the Trash.", true);
    let vol = 0;
    while (fs.write(`/downloads/${vol}`, "x", { create: true }).ok) vol += 1;
    verslag.terug(doen.laatste());
    assert.deepEqual([laatst().tekst, Boolean(laatst().knop)], ["Could not put b.txt back: the disk is full.", true]);
    fs.remove("/downloads/0");
    laatst().knop.doe();
    assert.equal(laatst().tekst, "b.txt is back in Home.");
});

/* ---------- wat er gekozen is ---------- */
await test("kiezen met klik, Ctrl en Shift doet wat een verkenner doet", () => {
    const volg = ["a", "b", "c", "d", "e"];
    const s = maakSelectie();
    const nu = () => volg.filter(s.heeft).join("");
    s.kies("b"); assert.deepEqual([nu(), s.enige(), s.laatst()], ["b", "b", "b"]);
    s.reeks(volg, "d"); assert.deepEqual([nu(), s.enige()], ["bcd", null]);
    s.reeks(volg, "a"); assert.equal(nu(), "ab", "de reeks draait om zijn begin");
    s.wissel("e"); assert.equal(nu(), "abe");
    s.reeks(volg, "d", true); assert.equal(nu(), "abde", "met Ctrl erbij blijft de rest");
    s.wissel("a"); assert.equal(nu(), "bde");
    s.zeef((p) => p !== "d" && p !== "a"); assert.deepEqual([nu(), s.aantal()], ["be", 2]);
    s.reeks(volg, "c"); assert.equal(nu().includes("c"), true, "is het begin weg, dan begint de reeks bij wat er nog is");
    s.alles(volg); assert.equal(nu(), "abcde");
    s.verhuis((p) => (p === "a" ? "z" : p)); assert.ok(s.heeft("z") && !s.heeft("a"));
    s.kies(null); assert.deepEqual([s.aantal(), s.laatst(), s.enige()], [0, null, null]);
    s.reeks(volg, "c"); assert.equal(nu(), "c");
    s.alles([]); assert.deepEqual([s.aantal(), s.laatst()], [0, null]);
});

/* ---------- de regel in Terminal ---------- */
await test("wat citeer opschrijft leest Terminal terug als precies dat pad", () => {
    const d = dobbel(5);
    const tekens = ["a", "B", " ", '"', "'", ">", "&", "/", "~", "-", ".", "*", "é", "(", "\\", "$"];
    for (let i = 0; i < 3000; i += 1) {
        const pad = Array.from({ length: 1 + Math.floor(d.kans() * 8) }, () => d.uit(tekens)).join("");
        const { delen, open } = deel(`rm ${citeer(pad)} x`);
        assert.deepEqual([open, delen.map((x) => x.t)], [false, ["rm", pad, "x"]], pad);
    }
    assert.deepEqual(deel('echo "a > b">>c').delen.map((x) => x.t ?? x.pijl), ["echo", "a > b", ">>", "c"]);
    assert.equal(deel("cat 'niet dicht").open, true);
    assert.deepEqual(vlaggen(["-rf", "a", "--", "-r", "-n"]).rest, ["a", "-r", "-n"]);
});

await test("Tab vult aan wat zeker is, en laat anders zien wat er kan", () => {
    const { fs, H, zet, map } = wereld();
    const OPD = ["cat", "cd", "clear", "chmod", "cp", "rm", "rmdir", "run", "python", "ls"];
    const tab = (voor, hier = H()) => { const r = vulAan(fs, hier, OPD, voor); return r && [r.tekst, r.keuzes]; };
    map("My folder"); zet("My folder/notes one.txt"); zet("My folder/tool.py"); zet("report-1.txt"); zet("report-2.txt"); zet(".geheim"); zet("Data.txt"); zet("data2.txt"); zet("-rf"); zet('q"uote.txt'); map("sub");
    assert.deepEqual(tab("cat miss"), ["cat mission.txt ", []]);
    assert.deepEqual(tab("cat rep"), ["cat report-", ["report-1.txt", "report-2.txt"]]);
    assert.deepEqual(tab("cat report-1"), ["cat report-1.txt ", []]);
    assert.deepEqual(tab("cat my"), ['cat "My folder/"', []], "hoofdletters hoeven niet");
    assert.deepEqual(tab('cat "My folder/"'), ['cat "My folder/"', ["notes one.txt", "tool.py"]]);
    assert.deepEqual(tab('cat "My folder/"n'), ['cat "My folder/notes one.txt" ', []]);
    assert.deepEqual(tab('cat "My folder/no'), ['cat "My folder/notes one.txt" ', []], "ook met een open aanhalingsteken");
    assert.deepEqual(tab("cat data"), ["cat data2.txt ", []], "precies zoals getypt gaat voor");
    assert.deepEqual(tab("cat D")[1], ["Desktop/", "Documents/", "Data.txt"]);
    assert.deepEqual(tab("cd D"), ["cd D", ["Desktop/", "Documents/"]], "na cd alleen mappen");
    assert.deepEqual(tab("rmdir su"), ["rmdir sub/", []]);
    assert.deepEqual(tab("run ~/My"), ['run "~/My folder/"', []]);
    assert.deepEqual(tab('run "~/My folder/'), ['run "~/My folder/tool.py" ', []], "na run alleen scripts en mappen");
    assert.deepEqual(tab("rm -"), ["rm ./-rf ", []], "een naam met een streepje is geen vlag");
    assert.deepEqual(tab("cat q"), [`cat "q"'"'"uote.txt" `, []]);
    assert.deepEqual(tab("cat ."), ["cat .geheim ", []]);
    assert.ok(!tab("cat ")[1].includes(".geheim"));
    assert.deepEqual([tab("cd .."), tab("cd ~"), tab("ls ../ho")], [["cd ../", []], ["cd ~/", []], ["ls ../home/", []]]);
    assert.deepEqual(tab("cat /sys"), ["cat /system/", []]);
    assert.deepEqual([tab("ch"), tab("r"), tab("R")], [["chmod ", []], ["r", ["rm", "rmdir", "run"]], ["r", ["rm", "rmdir", "run"]]]);
    assert.deepEqual([tab("zzz"), tab("cat zzz"), tab("cat nergens/x"), tab("cat report-1.txt/x")], [null, null, null, null]);
    assert.deepEqual(tab("echo hallo > da"), ["echo hallo > data2.txt ", []]);
    assert.deepEqual(tab("cp report-1.txt su"), ["cp report-1.txt sub/", []]);
    assert.deepEqual(tab('./"My folder"/t'), ['"./My folder/tool.py" ', []], "een pad als opdracht");
    // Willekeurig: wat Tab ervan maakt begint altijd met wat er stond, en komt uit in dezelfde map.
    const d = dobbel(11);
    const paden = alles(fs).filter((p) => !basis(p).startsWith("."));
    for (let i = 0; i < 2000; i += 1) {
        const p = d.uit(paden);
        const typ = p.slice(0, mapVan(p).length + 1 + Math.floor(d.kans() * basis(p).length));
        const r = vulAan(fs, H(), OPD, `cat ${citeer(typ)}`);
        const uit = deel(r.tekst).delen[1].t;
        assert.ok(uit.toLowerCase().startsWith(typ.toLowerCase()), `${typ} werd ${uit}`);
        assert.ok(fs.exists(uit) || r.keuzes.length > 1, `${typ} werd ${uit}`);
    }
});

await test("Undo in een oude melding doet niets met wat al terug op zijn plek staat (review V-2, K1)", () => {
    const { fs, doen, H, zet } = wereld();
    zet("a.txt", "x"); zet("b.txt", "y");
    const heen = doen.verplaats([H("a.txt"), H("b.txt")], H("Documents"));
    doen.verplaats([H("Documents/a.txt")], H());
    const om = heen.ongedaan();
    assert.deepEqual([om.ok, om.klaar.map((r) => r.pad).sort()], [true, [H("a.txt"), H("b.txt")]]);
    assert.deepEqual([fs.read(H("a.txt")).content, fs.exists(H("a (2).txt")), fs.read(H("b.txt")).content], ["x", false, "y"]);
    assert.equal(heen.ongedaan().ok, false, "daarna is het gedaan");
});

await test("de hele computer kopieer je niet (review V-2, K2)", () => {
    const w = wereld();
    const { fs, doen, H } = w;
    const voor = foto(w);
    for (const mis of [fs.copy("/", H("kopie")), fs.copy("//", "/projects/kopie"), doen.kopieer(["/"], H()), doen.kopieerNaar("/", "/projects/kopie")]) {
        assert.equal(mis.ok, false);
        assert.match(mis.error, /into itself/);
    }
    assert.deepEqual(foto(w), voor);
});

await test("wat halverwege niet lukt laat ook de datum van elke map staan (review V-2, K6)", () => {
    const { fs, doen, H, zet, map } = wereld();
    zet("a.txt", "x"); map("leeg"); map("vol/diep");
    const mappen = [H(), H("leeg"), H("vol"), H("vol/diep")];
    mappen.forEach((p, i) => { fs.get(p).modifiedAt = 1000 + i; });
    const datums = () => mappen.map((p) => fs.get(p).modifiedAt);
    const voor = datums();
    for (const mis of [doen.verplaats([H("a.txt"), "/system"], H("leeg")), doen.kopieer([H("a.txt"), H("bestaat-niet")], H("leeg")), doen.weg([H("vol/diep"), "/system"])]) {
        assert.equal(mis.ok, false);
        assert.deepEqual(datums(), voor, mis.error);
    }
});

console.log(goed.map((n) => `ok  ${n}`).join("\n"));
console.log(`\n${goed.length} goed`);
