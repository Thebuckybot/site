/**
 * De toepaslaag (stap 1d): van de instellingen naar de pagina. Alleen attributen en CSS-variabelen op de schil, en alleen met waarden die
 * door het register en door een vast patroon zijn gekomen: een achtergrond is een id uit de bibliotheek of een gekeurde #RRGGBB, nooit
 * zomaar tekst in CSS. Geen innerHTML en geen style-attribuut (CSP).
 *
 * Het thema en Reduce effects horen bij vm/shell/uiterlijk.js; dat werkt ook zonder register. Alles wat hier staat werkt pas met het
 * register, en is bij uitloggen weer weg.
 */
import { accent } from "./kleur.js";

const KLEUR = "#[0-9A-Fa-f]{6}";
const EEN_KLEUR = new RegExp(`^c:(${KLEUR})$`);
const VERLOOP = new RegExp(`^g:(${KLEUR}),(${KLEUR}),(0|45|90|135|180|225|270|315)$`);
/** Tekstgrootte als vermenigvuldiger van elke lettermaat in os.css. */
const TEKST = { s: "0.9", m: "1", l: "1.15" };
/** Zoveel dekt de nachtstand op volle sterkte. */
const NACHT_MAX = 0.35;

/** Wat de achtergrond wordt: { wp } uit de bibliotheek, of { wp: "eigen", a, b, hoek }. Rommel is de gewone tekening. */
export function achtergrond(waarde, bibliotheek) {
    const t = typeof waarde === "string" ? waarde : "";
    if (bibliotheek.includes(t)) return { wp: t };
    let m = EEN_KLEUR.exec(t);
    if (m) return { wp: "eigen", a: m[1], b: m[1], hoek: "0deg" };
    m = VERLOOP.exec(t);
    if (m) return { wp: "eigen", a: m[1], b: m[2], hoek: `${m[3]}deg` };
    return { wp: "crystal" };
}

function laag(os, klasse) {
    const el = document.createElement("div");
    el.className = klasse;
    el.setAttribute("aria-hidden", "true");
    el.hidden = true;
    os.append(el);
    return el;
}

const ATTRIBUTEN = ["data-wp", "data-stijl", "data-contrast", "data-balk", "data-uitlijn", "data-gedimd"];
const VARIABELEN = ["--accent", "--on-accent", "--accent-hover", "--accent-tekst-licht", "--accent-tekst-donker", "--wp-a", "--wp-b", "--wp-hoek", "--tx", "--schaal"];

/** Zet bij elke verandering de pagina goed. Geeft `stop()`, dat alles weer weghaalt. */
export function maakToepassen({ os, inst, klok, meldingen }) {
    const dimmer = laag(os, "os-dimmer");
    const nacht = laag(os, "os-nacht");
    const zet = (naam, waarde) => (waarde ? os.style.setProperty(naam, waarde) : os.style.removeProperty(naam));
    const dek = (el, mate) => {
        el.hidden = !(mate > 0);
        el.style.setProperty("opacity", mate.toFixed(2));
    };

    function pas() {
        if (!inst.klaar()) return;
        const w = inst.waarde;
        const lijsten = inst.lijsten();

        const gekozen = w("personalisation.accent");
        // Het standaardaccent staat al in os.css: dan blijft alles precies zoals het was.
        const a = gekozen !== inst.regel("personalisation.accent").default && accent(lijsten.accent.find((x) => x.id === gekozen)?.hex);
        zet("--accent", a && a.vlak);
        zet("--on-accent", a && a.opVlak);
        zet("--accent-hover", a && a.hover);
        zet("--accent-tekst-licht", a && a.tekstLicht);
        zet("--accent-tekst-donker", a && a.tekstDonker);

        const bg = achtergrond(w("personalisation.wallpaper"), lijsten.wallpaper.map((x) => x.id));
        os.dataset.wp = bg.wp;
        zet("--wp-a", bg.a);
        zet("--wp-b", bg.b);
        zet("--wp-hoek", bg.hoek);

        os.dataset.stijl = w("display.reduce_effects") || w("personalisation.window_style") === "solid" ? "solid" : "glass";
        os.dataset.contrast = w("display.contrast");
        os.dataset.balk = w("personalisation.taskbar_pos");
        os.dataset.uitlijn = w("personalisation.taskbar_align");

        const helder = w("display.brightness");
        dek(dimmer, (100 - helder) / 100);
        os.toggleAttribute("data-gedimd", helder < 70);
        dek(nacht, w("display.night") ? (w("display.night_strength") / 100) * NACHT_MAX : 0);

        zet("--tx", TEKST[w("personalisation.text_size")]);
        const schaal = Number(w("display.scale")) / 100;
        zet("--schaal", schaal !== 1 && String(schaal));

        meldingen.stel({ banners: w("system.notif_banners"), ms: Number(w("system.banner_time")) * 1000 });
        const zone = w("system.timezone");
        klok.zone(zone === "auto" ? undefined : zone);
    }

    const los = inst.bij(pas);
    pas();
    return {
        pas,
        stop() {
            los();
            dimmer.remove();
            nacht.remove();
            for (const a of ATTRIBUTEN) os.removeAttribute(a);
            for (const v of VARIABELEN) os.style.removeProperty(v);
            meldingen.stel({});
            klok.zone(undefined);
        }
    };
}
