/**
 * Waarmee het bestandssysteem begint: dezelfde mappen, voorbeeldscripts en snelkoppelingen als de VM in de arcade (die staan in
 * core/filesystem.js), plus een paar dingen die alleen hier horen.
 */
import { createVirtualFilesystem } from "../core/filesystem.js";
import { dicht } from "./bestanden.js";
import { plak } from "./bestanden.js";

const SHORTCUTS = `Alt + ]              next window
Alt + [              previous window
Windows key + arrow  snap, maximise or minimise a window
Esc                  close a menu or panel
Ctrl + S             save in BuckyCode
Ctrl + Enter         run the script in BuckyCode
Up and Down          earlier commands in Terminal
Tab                  complete a name in Terminal, indent in BuckyCode

Every window also has a menu, left of its title, to move, size and
snap it without a mouse.
`;

export function maakBestanden(username, bus) {
    const fs = createVirtualFilesystem(username, bus);
    const zet = (pad, tekst) => fs.write(pad, tekst, { create: true, owner: "system" });
    const documents = plak(fs.homePath, "Documents");
    zet(plak(fs.desktopPath, "settings.link"), "settings");
    fs.mkdir(documents, { owner: "system" });
    zet(plak(documents, "shortcuts.txt"), SHORTCUTS);
    // /system is alleen om te lezen, ook voor een script. Files en Terminal zeggen dat al voordat je het probeert.
    for (const doe of ["write", "mkdir", "touch", "remove", "setFlag"]) {
        const echt = fs[doe];
        fs[doe] = (pad, ...rest) => (dicht(fs, pad) ? { ok: false, error: "/system is read only" } : echt(pad, ...rest));
    }
    return fs;
}
