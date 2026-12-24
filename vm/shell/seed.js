/**
 * Waarmee het bestandssysteem begint: dezelfde mappen, voorbeeldscripts en snelkoppelingen als de VM in de arcade (die staan in
 * core/filesystem.js), plus een paar dingen die alleen hier horen.
 */
import { createVirtualFilesystem } from "../core/filesystem.js";
import { dicht, plak } from "./bestanden.js";

const SHORTCUTS = `Alt + ]              next window
Alt + [              previous window
Windows key + arrow  snap, maximise or minimise a window
Esc                  close a menu or panel
Ctrl + S             save in BuckyCode
Ctrl + Enter         run the script in BuckyCode
Up and Down          earlier commands in Terminal
Tab                  complete a command or path in Terminal,
                     indent in BuckyCode

In Files
Enter                open
Space                look inside without opening
Backspace            one folder up
/                    search this folder
F2                   rename
Delete               move to the Trash
Ctrl + X, C and V    cut, copy and paste
Ctrl + A             select all
Shift + arrow        select more
Ctrl + Space         add or remove one
Ctrl + Z             undo
Alt + Enter          properties

On a Mac, Cmd works like Ctrl.
Every window also has a menu, left of its title, to move, size and
snap it without a mouse.
`;

/** De tekst van de oude VM zegt dat alles na deze sessie weg is. Hier geldt dat alleen voor wie niet bewaart. */
const leesmij = (naam) => `Welcome ${naam || "operator"}.
This is the Bucky VM virtual filesystem.
What you make stays while this tab is open. If you save your workstation, it is here next time too.
Try: mkdir ~/Desktop/intel and touch ~/Desktop/notes.txt. They appear on the desktop.`;

/** Dan was dit pakket af. Zonder vaste dag lijkt alles bij elk bezoek net veranderd, en is "Modified today" in Files niets waard. */
const KLAAR = Date.UTC(2026, 11, 1, 12);

export function maakBestanden(username, bus) {
    const fs = createVirtualFilesystem(username, bus);
    const zet = (pad, tekst) => fs.write(pad, tekst, { create: true, owner: "system" });
    const documents = plak(fs.homePath, "Documents");
    zet(plak(fs.homePath, "readme.txt"), leesmij(username));
    zet(plak(fs.desktopPath, "settings.link"), "settings");
    fs.mkdir(documents, { owner: "system" });
    zet(plak(documents, "shortcuts.txt"), SHORTCUTS);
    const dateer = (k) => {
        k.createdAt = k.modifiedAt = KLAAR;
        if (k.type === "dir") Object.values(k.children).forEach(dateer);
    };
    dateer(fs.get("/"));
    // /system is alleen om te lezen, ook voor een script. Files en Terminal zeggen dat al voordat je het probeert.
    const alleenLezen = (paden) => paden.some((p) => dicht(fs, p)) && { ok: false, error: "/system is read only" };
    for (const doe of ["write", "mkdir", "touch", "remove", "graft", "setFlag"]) {
        const echt = fs[doe];
        fs[doe] = (pad, ...rest) => alleenLezen([pad]) || echt(pad, ...rest);
    }
    const { copy, move } = fs;
    fs.copy = (van, naar) => alleenLezen([naar]) || copy(van, naar);
    fs.move = (van, naar) => alleenLezen([van, naar]) || move(van, naar);
    return fs;
}
