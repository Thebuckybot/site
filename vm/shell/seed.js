/**
 * Waarmee het bestandssysteem begint. Een eigen, sobere inhoud: de begininhoud van de arcade-VM staat vol verwijzingen naar
 * scripts en apps die op deze pagina (nog) niet werken.
 */
const WELCOME = `Welcome to your workstation.

This is an early version. Files, Terminal, Text Editor and Settings work.
Mail, the browser and your organisation still run in the arcade.

Nothing is saved yet. Everything you make here lives in this tab and is
gone when you close or reload it. That includes your masterpiece.
`;

const SHORTCUTS = `Alt + ]          next window
Alt + [          previous window
Esc              close a menu or panel
Up and Down      earlier commands in Terminal
Tab              complete a name in Terminal

Every window also has a menu, left of its title, to move, size and
snap it without a mouse.
`;

export function seed(user) {
    return {
        users: {
            [user]: {
                home: {
                    Desktop: { "welcome.txt": WELCOME },
                    Documents: { "shortcuts.txt": SHORTCUTS },
                    Downloads: {}
                }
            }
        },
        system: { "version.txt": "Bucky VM\nStorage: memory only\nScripts: off\n" }
    };
}
