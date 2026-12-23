/**
 * Wat Files en Terminal allebei nodig hebben bovenop vm/core/filesystem.js: namen keuren, hernoemen, verwijderen met een weg terug.
 */
const MAX_NAAM = 64;

export function basis(pad) {
    return pad.split("/").filter(Boolean).pop() || "/";
}

export function mapVan(pad) {
    return `/${pad.split("/").filter(Boolean).slice(0, -1).join("/")}`;
}

export function plak(map, naam) {
    return map === "/" ? `/${naam}` : `${map}/${naam}`;
}

/** Waarom deze naam niet kan, of null als hij goed is. */
export function naamFout(fs, map, naam, eigen = null) {
    if (!naam.trim()) return "Type a name.";
    if (naam === "." || naam === ".." || naam.includes("/")) return "A name cannot contain a slash or be just dots.";
    if (naam.length > MAX_NAAM) return `Keep it under ${MAX_NAAM + 1} characters.`;
    if (naam !== eigen && fs.exists(plak(map, naam))) return "That name is already taken here.";
    return null;
}

/** Alles onder /system is alleen om te lezen. De rest is van de speler. */
export function dicht(fs, pad) {
    const p = fs.normalize(pad);
    return p === "/system" || p.startsWith("/system/");
}

/** Wat je niet kunt hernoemen of weggooien: /system, de mappen waar de VM mee begint, je eigen map en het bureaublad. */
export function vast(fs, pad) {
    const p = fs.normalize(pad);
    const k = fs.get(p);
    return dicht(fs, p) || p === "/" || (mapVan(p) === "/" && k && k.owner === "system") || fs.homePath === p || fs.homePath.startsWith(`${p}/`) || fs.desktopPath === p;
}

/** Naar welke app een snelkoppeling wijst (`mail.link` bevat "mail"), of null als dit er geen is. */
export function snelkoppeling(fs, pad) {
    const k = pad.toLowerCase().endsWith(".link") && fs.get(pad);
    return k && k.type === "file" ? k.content.trim() : null;
}

/** Zet een knoop (map of bestand) met alles erin op `pad`. */
export function zetNeer(fs, pad, knoop) {
    if (knoop.type !== "dir") {
        const f = fs.write(pad, knoop.content, { create: true, owner: knoop.owner });
        for (const [vlag, waarde] of Object.entries(knoop.flags || {})) fs.setFlag(pad, vlag, waarde);
        return f;
    }
    const r = fs.mkdir(pad, { owner: knoop.owner });
    if (r.ok) for (const kind of Object.values(knoop.children)) zetNeer(fs, plak(pad, kind.name), kind);
    return r;
}

/** Verplaats of hernoem. `bus` krijgt `os:moved`, zodat een open editor met het bestand meeloopt. */
export function verplaats(fs, van, naar, bus) {
    const knoop = fs.get(van);
    if (!knoop) return { ok: false, error: "No such file or folder" };
    if (vast(fs, van)) return { ok: false, error: "That belongs to the system" };
    if (naar === van || naar.startsWith(`${van}/`)) return { ok: false, error: "A folder cannot move into itself" };
    const r = zetNeer(fs, naar, knoop);
    if (!r.ok) return r;
    if (bus) bus.emit("os:moved", { van, naar });
    return fs.remove(van, { recursive: true });
}

/** Verwijder; geeft een functie terug die het ongedaan maakt, of null als het niet kon. */
export function verwijder(fs, pad) {
    const knoop = fs.get(pad);
    if (!knoop || vast(fs, pad) || !fs.remove(pad, { recursive: true }).ok) return null;
    return () => {
        const map = mapVan(pad);
        if (!fs.isDir(map)) return false;
        let naam = basis(pad);
        for (let i = 2; fs.exists(plak(map, naam)); i += 1) naam = `${basis(pad)} (${i})`;
        return zetNeer(fs, plak(map, naam), knoop).ok;
    };
}
