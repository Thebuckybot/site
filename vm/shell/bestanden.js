/**
 * Wat Files en Terminal allebei nodig hebben bovenop vm/core/filesystem.js: namen keuren, hernoemen, verwijderen met een weg terug.
 */
const MAX_NAAM = 64;
/** Gewone letters, cijfers, spaties en . _ - ( ), niet alleen punten en zonder spatie aan een van de kanten. */
const NAAM = /^(?!\.+$)[A-Za-z0-9._()-](?:[A-Za-z0-9._ ()-]{0,62}[A-Za-z0-9._()-])?$/;
/** Zo heten straks de modules van BuckyScript. Een eigen bestand met die naam zou ze verbergen. */
const BEZET = new Set(["bucky", "sys", "os", "socket", "__init__"]);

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
    const k = fs.get(p);
    return dicht(fs, p) || p === "/" || (mapVan(p) === "/" && k && k.owner === "system") || fs.homePath === p || fs.homePath.startsWith(`${p}/`) || fs.desktopPath === p;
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

/** Verplaats of hernoem, met alles erin en met de oude datums. Er wordt nooit iets vervangen, en het lukt helemaal of helemaal niet. */
export function verplaats(fs, van, naar) {
    if (fs.exists(van) && vast(fs, van)) return { ok: false, error: "that belongs to the system" };
    return fs.move(van, naar);
}

/** Verwijder; geeft een functie terug die het ongedaan maakt (helemaal, of met de reden waarom niet), of null als verwijderen niet kon. */
export function verwijder(fs, pad) {
    const knoop = fs.get(pad);
    if (!knoop || vast(fs, pad) || !fs.remove(pad, { recursive: true }).ok) return null;
    return () => fs.graft(plak(mapVan(pad), vrijeNaam(fs, mapVan(pad), basis(pad), knoop.type === "dir")), knoop);
}

/** De knop Undo bij een melding. Lukt het niet, dan staat er waarom, en kun je het daarna nog eens proberen. */
export function undo(meld, naam, herstel) {
    return { naam: "Undo", doe: () => {
        const r = herstel();
        if (!r.ok) meld(`Could not put ${naam} back: ${r.error}.`, undo(meld, naam, herstel));
    } };
}
