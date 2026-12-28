/**
 * Wat er in Settings staat (ontwerp-vm.md 32.3): negen categorieën, elk met groepen en rijen. Dit is alleen de inhoud: de app bouwt er de
 * pagina's en het zoeken van, en later (1c) de VM-tab in My Profile. Geen DOM, dus node test het.
 *
 *   sleutels  de sleutels uit het register die bij de rij horen (voor "Reset" en "Reset this page")
 *   breed     op een telefoon staat de rij uit, met de reden: daar is geen onderbalk
 *   org       alleen voor wie in een organisatie zit
 *   later     er nog niet: zichtbaar, uit, met de reden in `uitleg`
 *
 * Schermtekst is Engels. De trefwoorden zijn wat iemand zou typen, ook in het Nederlands; die van het register komen erbij.
 */
export const CATEGORIEEN = [
    { id: "account", naam: "Account", icoon: "person", samenvatting: "Profile, computer name and saving" },
    { id: "personalisation", naam: "Personalisation", icoon: "desktop", samenvatting: "Background, colours and taskbar" },
    { id: "display", naam: "Display", icoon: "preview", samenvatting: "Brightness, size and motion" },
    { id: "system", naam: "System", icoon: "system", samenvatting: "Notifications, time and shortcuts" },
    { id: "apps", naam: "Apps and software", icoon: "apps", samenvatting: "Installed apps and file types" },
    { id: "network", naam: "Network and privacy", icoon: "browser", samenvatting: "What this VM keeps and your data" },
    { id: "security", naam: "Security", icoon: "lock", samenvatting: "Sessions and the lock screen" },
    { id: "tasks", naam: "Tasks and automation", icoon: "list", samenvatting: "Scheduled tasks" },
    { id: "about", naam: "About and help", icoon: "info", samenvatting: "What is new, help and the keyboard" }
];

const rij = (id, cat, groep, label, uitleg, meer = {}) => ({ id, cat, groep, label, uitleg, sleutels: [], woorden: "", ...meer });

export const RIJEN = [
    rij("profile", "account", "Your profile", "Profile", "Your name and picture come from Discord.", { woorden: "avatar name discord organisation organization rank role profiel" }),
    rij("computer", "account", "Your computer", "Computer name", "The name of your virtual computer: two words from a list.", { sleutels: ["account.device_name"] }),
    rij("card", "account", "Your computer", "Show my workstation on my Discord profile card", "Not available yet.", { sleutels: ["account.show_workstation"], later: true }),
    rij("saving", "account", "Saving", "Save my workstation", "Keep your files and settings for next time.", { woorden: "save opslaan bewaren age 16 guest" }),
    rij("lock", "account", "Session", "Lock screen now", "The lock screen hides your desktop. It does not sign you out.", { woorden: "lock vergrendelen" }),
    rij("signout", "account", "Session", "Sign out", "On a shared computer, sign out.", { woorden: "sign out logout log off uitloggen" }),

    rij("wallpaper", "personalisation", "Background", "Background", "The picture behind your desktop.", { sleutels: ["personalisation.wallpaper"] }),
    rij("mode", "personalisation", "Colours", "Theme", "Light, dark, or follow your device.", { sleutels: ["personalisation.mode"] }),
    rij("accent", "personalisation", "Colours", "Accent colour", "Buttons, links and the marker for where you are.", { sleutels: ["personalisation.accent"] }),
    rij("orgaccent", "personalisation", "Colours", "Use my organisation colour", "Not available yet.", { sleutels: ["personalisation.org_accent"], later: true, org: true }),
    rij("textsize", "personalisation", "Text and windows", "Text size", "How large the text in the VM is.", { sleutels: ["personalisation.text_size"] }),
    rij("windowstyle", "personalisation", "Text and windows", "Window style", "Glass lets a little of what is behind bars and menus show through.", { sleutels: ["personalisation.window_style"] }),
    rij("barpos", "personalisation", "Taskbar", "Taskbar position", "Where the taskbar is.", { sleutels: ["personalisation.taskbar_pos"], breed: true }),
    rij("baralign", "personalisation", "Taskbar", "Taskbar alignment", "Where the apps in the taskbar start.", { sleutels: ["personalisation.taskbar_align"], breed: true }),

    rij("brightness", "display", "Brightness", "Brightness", "Dim the whole VM. It never goes below 60%.", { sleutels: ["display.brightness"] }),
    rij("night", "display", "Brightness", "Night mode", "A warm layer over the screen for the evening.", { sleutels: ["display.night"] }),
    rij("nightstrength", "display", "Brightness", "Night mode strength", "How warm night mode is.", { sleutels: ["display.night_strength"] }),
    rij("scale", "display", "Size", "Scale", "Make everything in the VM larger or smaller.", { sleutels: ["display.scale"] }),
    rij("contrast", "display", "Accessibility", "Contrast", "High contrast gives stronger text and borders.", { sleutels: ["display.contrast"] }),
    rij("effects", "display", "Accessibility", "Reduce effects", "No animations, blur or glass.", { sleutels: ["display.reduce_effects"] }),
    rij("motion", "display", "Accessibility", "Motion", "Auto follows your device.", { sleutels: ["display.motion"] }),

    rij("aboutvm", "system", "About this VM", "This computer", "What this virtual computer is.", { woorden: "about version build computer info versie" }),
    rij("storage", "system", "Storage", "Storage", "How much room your files take.", { woorden: "storage space quota size opslag ruimte" }),
    rij("banners", "system", "Notifications", "Banners", "Show a message on screen when something happens.", { sleutels: ["system.notif_banners"] }),
    rij("bannertime", "system", "Notifications", "Banner time", "How long a message stays.", { sleutels: ["system.banner_time"] }),
    rij("language", "system", "Language and time", "Language", "The VM is in English only.", { woorden: "language english taal nederlands" }),
    rij("timezone", "system", "Language and time", "Time zone", "The clock in the VM follows it.", { sleutels: ["system.timezone"] }),
    rij("shortcuts", "system", "Shortcuts", "Keyboard shortcuts", "Every shortcut in the VM.", { woorden: "keyboard shortcuts keys toetsen sneltoetsen" }),

    rij("installed", "apps", "Installed", "Installed apps", "Every app on this computer.", { woorden: "apps programs software programma installed" }),
    rij("assoctxt", "apps", "Open files with", "Text files (.txt)", "What opens a .txt file.", { sleutels: ["apps.assoc_txt"] }),
    rij("assocpy", "apps", "Open files with", "Scripts (.py)", "What opens a .py file.", { sleutels: ["apps.assoc_py"] }),
    rij("assocmd", "apps", "Open files with", "Markdown (.md)", "What opens a .md file.", { sleutels: ["apps.assoc_md"] }),

    rij("simnet", "network", "Network (simulated)", "Network", "Made-up addresses from the ranges set aside for documentation. This is not your real network.", { woorden: "network ip dns gateway internet netwerk adres" }),
    rij("keeps", "network", "What this VM keeps", "What this VM keeps", "What is stored about you, and where.", { woorden: "privacy data keep stored gegevens bewaren" }),
    rij("yourdata", "network", "Your data", "Your data", "Download it, reset your settings, or delete it.", { woorden: "download export delete reset wissen gegevens backup" }),

    rij("sessions", "security", "Sessions", "Where you are signed in", "Every browser and app that holds your Bucky login.", { woorden: "sessions devices sign out everywhere apparaten inloggen" }),
    rij("idle", "security", "Lock screen", "Lock automatically", "Lock the desktop after a while without you. The lock screen is not a security boundary.", { sleutels: ["security.idle_lock"] }),

    rij("tasks", "tasks", "Scheduled tasks", "Scheduled tasks", "Run a script on a schedule.", { woorden: "tasks schedule automation cron taken planner" }),

    rij("new", "about", "What is new", "What is new", "The latest changes in the VM.", { woorden: "changes release nieuw" }),
    rij("help", "about", "Help", "Help", "Answers to common questions.", { woorden: "help questions faq vragen" }),
    rij("keys", "about", "Keyboard", "Using the keyboard", "Move around the VM without a mouse.", { woorden: "keyboard accessibility tab toetsenbord" }),
    rij("links", "about", "Links", "More", "The arcade and the privacy policy.", { woorden: "arcade privacy policy link" })
];

/** De toetsen, voor de tabel in System en het hulpblok in About. */
export const TOETSEN = [
    ["Windows + arrows", "Snap, maximise or minimise the window"], ["Alt + ]", "Next window"], ["Alt + [", "Previous window"], ["Esc", "Close a menu or panel"],
    ["/ or Ctrl + K", "Search in Settings"], ["F2", "Rename in Files"], ["Delete", "Move to the Trash in Files"], ["Ctrl + X, C, V", "Cut, copy and paste in Files"],
    ["Ctrl + A", "Select all in Files"], ["Ctrl + Z", "Undo in Files"], ["Ctrl + S", "Save in BuckyCode"], ["Ctrl + Enter", "Run the script in BuckyCode"],
    ["Tab", "Complete a command or path in Terminal"]
];

export const categorie = (id) => CATEGORIEEN.find((c) => c.id === id) || null;

/** De rijen die hier gelden: de organisatiekleur alleen voor een lid; wat op een telefoon niet kan staat er uit (`vast`), met de reden. */
export const rijenVoor = ({ pocket = false, org = false } = {}) => RIJEN.filter((r) => !(r.org && !org))
    .map((r) => (r.breed && pocket ? { ...r, uitleg: "Desktop and tablet only.", vast: true } : r));

/** Wat er te doorzoeken valt: de categorienaam erbij, en de trefwoorden van het register. */
export function zoekRijen(rijen, register) {
    return rijen.map((r) => ({
        ...r,
        catNaam: categorie(r.cat).naam,
        woorden: [r.woorden, ...r.sleutels.flatMap((s) => (register && register.regel(s) && register.regel(s).search) || [])].join(" ")
    }));
}
