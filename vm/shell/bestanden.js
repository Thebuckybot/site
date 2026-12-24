/**
 * Wat elke app van bestanden moet weten bovenop vm/core/filesystem.js: hoe paden in elkaar zitten, welke namen mogen, en waar je af moet blijven.
 * Wat je met bestanden doet staat in handelingen.js.
 */
const MAX_NAAM = 64;
/** Gewone letters, cijfers, spaties en . _ - ( ), niet alleen punten en zonder spatie aan een van de kanten. */
const NAAM = /^(?!\.+$)[A-Za-z0-9._()-](?:[A-Za-z0-9._ ()-]{0,62}[A-Za-z0-9._()-])?$/;
/** Zo heten straks de modules van BuckyScript. Een eigen bestand met die naam zou ze verbergen. */
const BEZET = new Set(["bucky", "sys", "os", "socket", "__init__"]);
/** De mappen waar de VM mee begint. Op naam, en niet op eigenaar: zette je `Documents` hiernaast, dan kreeg je hem anders nooit meer weg. */
const BEGINMAPPEN = new Set(["downloads", "logs", "mail", "projects", "system", "targets", "users"]);

export function basis(pad) {
    return pad.split("/").filter(Boolean).pop() || "/";
}

export function mapVan(pad) {
    return `/${pad.split("/").filter(Boolean).slice(0, -1).join("/")}`;
}

export function plak(map, naam) {
    return map === "/" ? `/${naam}` : `${map}/${naam}`;
}

/** Een pad zoals je het in Terminal typt: `~` is je eigen map. */
export function kort(fs, pad) {
    return pad === fs.homePath || pad.startsWith(`${fs.homePath}/`) ? `~${pad.slice(fs.homePath.length)}` : pad;
}

/** Een map zoals hij in Files heet. */
export function mapNaam(fs, map) {
    return map === fs.homePath ? "Home" : map === "/" ? "Bucky VM" : basis(map);
}

/** Waarom een bestand of map zo niet kan heten, of null. Dezelfde regel als de server (backend/services/vm_storage.py, keur_pad). */
export function naamRegel(naam) {
    if (naam.length > MAX_NAAM) return `Keep it under ${MAX_NAAM + 1} characters.`;
    if (!NAAM.test(naam)) return "Names can have letters, numbers, spaces and . _ - ( ).";
    return BEZET.has(naam.toLowerCase().replace(/\.py$/, "")) ? "That name is reserved." : null;
}

/** Waarom deze naam hier niet kan, of null als hij goed is. */
export function naamFout(fs, map, naam, eigen = null) {
    if (!naam.trim()) return "Type a name.";
    if (/^\.+$/.test(naam) || naam.includes("/")) return "A name cannot contain a slash or be just dots.";
    if (naam === eigen) return null;
    return naamRegel(naam) || (fs.exists(plak(map, naam)) ? "That name is already taken here." : null);
}

/** Alles onder /system is alleen om te lezen. De rest is van de speler. */
export function dicht(fs, pad) {
    const p = fs.normalize(pad);
    return p === "/system" || p.startsWith("/system/");
}

/** Wat je niet kunt hernoemen of weggooien: /system, de mappen waar de VM mee begint, je eigen map en het bureaublad. */
export function vast(fs, pad) {
    const p = fs.normalize(pad);
    return dicht(fs, p) || p === "/" || (mapVan(p) === "/" && BEGINMAPPEN.has(basis(p))) || fs.homePath === p || fs.homePath.startsWith(`${p}/`) || fs.desktopPath === p;
}

/** Naar welke app een snelkoppeling wijst (`mail.link` bevat "mail"), of null als dit er geen is. */
export function snelkoppeling(fs, pad) {
    const k = pad.toLowerCase().endsWith(".link") && fs.get(pad);
    return k && k.type === "file" ? k.content.trim() : null;
}

/** Een naam die hier nog vrij is: van `notes.txt` maakt hij `notes (2).txt`. Zo wordt er nooit iets vervangen, en blijft het soort bestand gelijk. */
export function vrijeNaam(fs, map, naam, isMap = false) {
    const punt = isMap ? 0 : Math.max(0, naam.lastIndexOf("."));
    const staart = punt ? naam.slice(punt) : "";
    let vrij = naam;
    for (let i = 2; fs.exists(plak(map, vrij)); i += 1) {
        const nummer = ` (${i})${staart}`;
        vrij = naam.slice(0, Math.min(punt || naam.length, Math.max(1, MAX_NAAM - nummer.length))) + nummer;
    }
    return vrij;
}
