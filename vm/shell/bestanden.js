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

/** Mappen waar de schil zelf op leunt: die kun je niet hernoemen of weggooien. */
export function vast(fs, pad) {
    const p = fs.normalize(pad);
    return p === "/" || p === "/system" || p.startsWith("/system/") || fs.homePath === p || fs.homePath.startsWith(`${p}/`) || fs.desktopPath === p;
}

/** Zet een knoop (map of bestand) met alles erin op `pad`. */
export function zetNeer(fs, pad, knoop) {
    if (knoop.type !== "dir") return fs.write(pad, knoop.content, { create: true, owner: knoop.owner });
    const r = fs.mkdir(pad, { owner: knoop.owner });
    if (r.ok) for (const kind of Object.values(knoop.children)) zetNeer(fs, plak(pad, kind.name), kind);
    return r;
}

export function verplaats(fs, van, naar) {
    const knoop = fs.get(van);
    if (!knoop) return { ok: false, error: "No such file or folder" };
    if (vast(fs, van)) return { ok: false, error: "That belongs to the system" };
    if (naar === van || naar.startsWith(`${van}/`)) return { ok: false, error: "A folder cannot move into itself" };
    const r = zetNeer(fs, naar, knoop);
    return r.ok ? fs.remove(van, { recursive: true }) : r;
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
