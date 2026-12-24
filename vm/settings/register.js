/**
 * De instellingen van de VM: één register, één controle (stap S-0).
 *
 * Het register zelf staat aan de serverkant (backend/data/vm_settings_register.json) en krijgt in S-1 een route; hier staat met opzet geen
 * kopie. Deze module keurt een waarde precies zoals backend/services/vm_settings.py dat doet. tests/test_vm_settings_register.py laat beide
 * kanten duizenden waarden beoordelen en eist dezelfde uitkomst, dus wijzig ze samen.
 *
 * Nog nergens in gebruik: Settings in de VM krijgt hem in S-2.
 */
const KLEUR = "#[0-9A-Fa-f]{6}";
const VERLOOP = new RegExp(`^(${KLEUR}),(${KLEUR}),(0|[1-9][0-9]{0,2})$`);
const EEN_KLEUR = new RegExp(`^${KLEUR}$`);
/** Een map zoals hij bewaard wordt: geen stuurtekens, geen halve tekens, geen `.` of `..`. De lengte telt in tekens, net als in Python. */
const MAP = /^~?(?:\/(?!\.{1,2}(?:\/|$))[^/\\\x00-\x1f\x7f-\x9f\ud800-\udfff]{1,64}){1,8}$/u;
const MAX_PAD = 255;
const tekst = (v) => typeof v === "string";

/** Elk type geeft de waarde terug zoals hij bewaard wordt, of undefined als hij niet mag. */
const TYPES = {
    bool: (v) => (typeof v === "boolean" ? v : undefined),
    int: (v, r) => (Number.isInteger(v) && v >= r.min && v <= r.max ? v : undefined),
    enum: (v, r) => (tekst(v) && r.includes(v) ? v : undefined),
    lib: (v, r) => (tekst(v) && r.list.includes(v) ? v : undefined),
    colour: (v) => (tekst(v) && EEN_KLEUR.test(v) ? v.toUpperCase() : undefined),
    gradient(v, r) {
        const m = tekst(v) && VERLOOP.exec(v);
        return m && r.angles.includes(Number(m[3])) ? `${m[1].toUpperCase()},${m[2].toUpperCase()},${m[3]}` : undefined;
    },
    wordpair(v, r) {
        const delen = tekst(v) ? v.split("-") : [];
        return delen.length === 2 && r.first.includes(delen[0]) && r.second.includes(delen[1]) ? v : undefined;
    },
    paths: (v, r) => (Array.isArray(v) && v.length <= r.max && new Set(v).size === v.length && v.every((p) => tekst(p) && [...p].length <= MAX_PAD && MAP.test(p)) ? v : undefined)
};
const VOORVOEGSEL = { colour: "c:", gradient: "g:" };

/** Van de JSON van de server naar { sleutels, van(sleutel), controleer(sleutel, waarde) }. */
export function maakRegister(data) {
    const lijst = (naam) => data.lists[naam].map((x) => x.id ?? x);
    // Een Map en geen object: "constructor" en "__proto__" zijn dan gewoon onbekende sleutels.
    const alles = new Map(data.settings.map((s) => {
        let bereik = s.range;
        if (tekst(bereik)) bereik = lijst(bereik);
        else if (bereik && !Array.isArray(bereik)) bereik = Object.fromEntries(Object.entries(bereik).map(([k, v]) => [k, tekst(v) ? lijst(v) : v]));
        return [s.key, { ...s, range: bereik, type: [s.type].flat() }];
    }));

    /** De waarde zoals hij bewaard wordt, of undefined als de sleutel onbekend is of de waarde niet mag. */
    function controleer(sleutel, waarde) {
        const s = alles.get(sleutel);
        for (const soort of s ? s.type : []) {
            const voor = s.type.length > 1 ? VOORVOEGSEL[soort] || "" : "";
            if (voor && !(tekst(waarde) && waarde.startsWith(voor))) continue;
            const goed = TYPES[soort](voor ? waarde.slice(voor.length) : waarde, s.range);
            if (goed !== undefined) return voor ? voor + goed : goed;
        }
        return undefined;
    }
    return { sleutels: [...alles.keys()], van: (sleutel) => alles.get(sleutel), controleer };
}
