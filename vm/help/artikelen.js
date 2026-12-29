/**
 * De hulpteksten van de VM, als pakket met een versienummer (ontwerp-vm.md, 49). Engels, want schermtekst.
 *
 *   app      het artikel van die app: de "?" in zijn venstertitel opent het, en elke app heeft er een (tests/test_vm_help.py)
 *   voor     voor wie het bij "For your role" hoort: "guest", "saver", "org" of "noorg"; zonder `voor` is het voor iedereen
 *   tekst    alinea's; een lijst is een opsomming
 *   zie      andere artikelen
 *
 * In de tekst wordt {app:files} de naam van de app en blijft {folder:~/Documents} het pad. De test keurt een verwijzing naar een app of
 * map die niet bestaat, dus noem een app of map alleen zo.
 *
 * Een app met een eigen vlag (Exchange, Market) heeft zijn artikel alleen als die vlag aan is, net als de app zelf in apps/trade/apps.js.
 * Bedragen en grenzen staan er niet in: die kan de eigenaar wijzigen, en de app toont ze zoals ze nu zijn.
 */
import { deelAan } from "../../js/vm-vlag.js";

export const HELP_VERSIE = "2026-12-29";

const HANDEL = [
    deelAan("stocks_vm") && {
        id: "exchange", app: "exchange", titel: "Exchange",
        tekst: [
            "{app:exchange} is where you buy and sell shares in invented companies, with the shards of the game. The prices and your shares are the same as in Discord.",
            ["Pick a company, type how many shares you want and press Buy or Sell. The next screen shows every line of the sum, and nothing moves until you confirm it.",
                "Every company gets a new price each quarter of an hour. The window shows it by itself.",
                "Your shares shows what they are worth and what you paid. Your orders shows what you bought and sold.",
                "How it works has the rules, the fee and the limits."],
            "No answer yet means that nobody knows how your order ended. Check again sends the same order once more, and it can never count twice."
        ]
    },
    deelAan("market_vm") && {
        id: "market", app: "market", titel: "Market",
        tekst: [
            "{app:market} is where players buy and sell items for shards. The offers are the same as in Discord.",
            ["Sell offers are items for sale, and Bids are items that somebody wants to have.",
                "Post an offer shows you the price check before anything is posted. What you offer waits in escrow until it sells, ends or you cancel it. Cancelling is free.",
                "A tax comes off what a seller gets. A buyer pays the amount on the button.",
                "Your offers shows what is still open. History shows what you bought and sold."],
            "No answer yet means that nobody knows how your request ended. Check again sends the same request once more, and it can never count twice."
        ]
    }
].filter(Boolean);

export const ARTIKELEN = [
    {
        id: "files", app: "files", titel: "Files",
        tekst: [
            "{app:files} shows the folders and files of your workstation. Your own files live under your home folder, and {folder:~/Documents} is a good place to start.",
            ["A tap or Enter opens a folder or a file. With a mouse the first click selects it and the second opens it.",
                "The More button on a row, a right click or a long press shows what you can do with it.",
                "Search this folder looks in the names inside the folder you are in.",
                "Deleting moves to the Trash, so you can get it back."]
        ],
        zie: ["trash", "keyboard"]
    },
    {
        id: "terminal", app: "terminal", titel: "Terminal",
        tekst: [
            "{app:terminal} works on the same files as {app:files}. Type help to see every command.",
            ["ls shows a folder, cd goes to one, cat prints a file.",
                "run script.py runs a script. Add & to run it in the background, and use ps and kill to see and stop it.",
                "Tab completes a name, Up brings back an earlier command, Ctrl + C stops a script.",
                "On a phone the row under the terminal has the keys a screen keyboard does not have."],
            "Screen reader mode, the button at the top of the terminal, reads new output aloud line by line."
        ],
        zie: ["buckycode", "accessibility"]
    },
    {
        id: "buckycode", app: "buckycode", titel: "BuckyCode",
        tekst: [
            "{app:buckycode} edits text and code. Scripts are Python files that run inside your VM, not on your computer.",
            ["Ctrl + S saves, and Ctrl + Enter runs the script.",
                "Unsaved changes are named at the bottom. Closing does not ask: a message with a Reopen button appears, and once that message is gone, so is the text.",
                "The coding reference is at bucky://docs in the {app:browser}."]
        ],
        zie: ["terminal"]
    },
    {
        id: "browser", app: "browser", titel: "Browser",
        tekst: [
            "{app:browser} shows BuckyNet, the made up internet of the game: search, wiki, news, leaks and profiles. Nothing there is a real website.",
            ["The address bar takes a search or an address.", "Back and Forward move through this tab, and the star bookmarks the page.",
                "Bookmarks and history are gone when you close this tab."]
        ]
    },
    {
        id: "mail", app: "mail", titel: "Mail",
        tekst: [
            "{app:mail} sends and reads mail on the Bucky network, between players. You can attach files from your workstation.",
            ["New message opens a draft. It stays in Drafts while this tab is open.",
                "Open a message to reply, forward or delete it.",
                "Do not send real passwords or personal details."]
        ],
        zie: ["privacy"]
    },
    {
        id: "org", app: "org", titel: "Organization", voor: ["org"],
        tekst: [
            "{app:org} shows your organization: its feed, challenges, war and treasury.",
            ["You can post and reply in the feed. Other actions are done with commands in Discord.",
                "Your rank decides what you can do there."]
        ],
        zie: ["joining"]
    },
    ...HANDEL,
    {
        id: "settings", app: "settings", titel: "Settings",
        tekst: [
            "{app:settings} is where you change how your VM looks and works: background, colours, text size, scale, motion, notifications and your account.",
            "The search field finds a setting by name. Every setting that you change can be reset on its own, and each page can be reset too."
        ],
        zie: ["accessibility", "saving"]
    },
    {
        id: "apps", app: "apps", titel: "Apps",
        tekst: ["{app:apps} lists every app in the VM with a short description and a search field. Apps that are not ready yet say so."]
    },
    {
        id: "help", app: "help", titel: "Help",
        tekst: [
            "Every app has an article here, and the ? in the title of a window opens the article for that app.",
            "For your role shows only the articles that fit you: guest or saved workstation, in an organization or not.",
            "The tour walks you through the workstation again."
        ],
        zie: ["getting-started"]
    },
    {
        id: "missionhub", app: "missionhub", titel: "Mission Hub",
        tekst: ["{app:missionhub} is offline while the arc missions and the 3D world are being built. Your organization, economy and progression are not affected."]
    },
    {
        id: "database", app: "database", titel: "Database",
        tekst: ["{app:database} is not built yet. It will be a viewer for data in the game."]
    },
    {
        id: "osint", app: "osint", titel: "OSINT",
        tekst: ["{app:osint} is not built yet. It will be an investigation toolkit for the game."]
    },
    {
        id: "getting-started", titel: "Getting started",
        tekst: [
            "This is a virtual computer in your browser. Nothing here runs on your own computer.",
            ["The taskbar holds your apps, and Start lists them all.", "Files keeps your folders, and the Terminal works on the same files.",
                "Help is here, and every window has a ? for its own app.", "Settings changes how it looks. Your account is behind your name."],
            "On a phone, Home shows the apps, Open shows what is running and Profile holds your account."
        ],
        zie: ["windows", "phone"]
    },
    {
        id: "windows", titel: "Windows and the desktop",
        tekst: [
            "On a large screen you can drag windows, resize them at the edges and snap them to a half or a quarter. A tablet shows at most two side by side, and a phone shows one.",
            ["The menu left of a window title moves, resizes and snaps it without a mouse.", "Alt + ] and Alt + [ switch windows.",
                "The files in {folder:~/Desktop} show up on the desktop."]
        ],
        zie: ["keyboard"]
    },
    {
        id: "phone", titel: "On a phone",
        tekst: [
            "A phone shows one app at a time. The back button of your phone goes one step back inside the VM: it closes a menu, then goes back in the app, then goes to Home.",
            ["Long press a file or a message for its menu. Every row in Files also has a More button, and an open message has its buttons.",
                "Notifications, search and the clipboard are on Home.", "Rotating the phone keeps what is open."]
        ]
    },
    {
        id: "keyboard", titel: "Keyboard",
        tekst: [
            "Everything can be done without a mouse.",
            ["Tab and Shift + Tab move between controls, arrows move inside lists and choices, Esc closes what is open.",
                "/ or Ctrl + K searches in Settings.", "In Files: F2 renames, Delete moves to the Trash, Ctrl + Z undoes.",
                "The full list is in Settings, System, and in {folder:~/Documents}."]
        ],
        zie: ["accessibility"]
    },
    {
        id: "accessibility", titel: "Accessibility",
        tekst: [
            "The VM follows your device's settings for motion, and you can set more yourself in Settings, under Display and Personalisation.",
            ["Text size and scale make things bigger.", "Contrast has a high setting.", "Reduce effects and Motion stop animations and blur.",
                "Screen reader mode in the Terminal reads new output aloud.", "Buttons with only an icon have a name, and a hint when you point at them or move to them with the keyboard. Esc hides the hint."]
        ],
        zie: ["keyboard"]
    },
    {
        id: "trash", titel: "The Trash",
        tekst: ["What you delete goes to the Trash and stays for 30 days. Open {app:files}, choose Trash, and pick Restore. Emptying the Trash is for good."],
        zie: ["files"]
    },
    {
        id: "guest", titel: "Playing as a guest", voor: ["guest"],
        tekst: ["As a guest your files and settings live in this tab only. Closing the tab loses them.",
            "You can still save them: Settings, Account. Saving is for players aged 16 or older."],
        zie: ["saving"]
    },
    {
        id: "saving", titel: "Saving your workstation",
        tekst: ["Save my workstation keeps your files and settings with your Bucky account, so they are there next time. It is your choice and it is for players aged 16 or older.",
            "You can download or delete everything in Settings, under Network and privacy. A workstation that you have not opened for 12 months is deleted."],
        zie: ["privacy"]
    },
    {
        id: "privacy", titel: "Privacy",
        tekst: ["Other players cannot see your files. Files are stored as readable text, so do not put real passwords in them.",
            "What the VM stores, for how long and how to delete it is in the privacy policy. Settings, About, has the link."],
        zie: ["saving"]
    },
    {
        id: "joining", titel: "Joining an organization", voor: ["noorg"],
        tekst: ["You are not in an organization yet. Organizations are chosen in Discord with +chooseorg. After that, the {app:org} app shows yours."]
    }
];

export const artikelMet = (id) => ARTIKELEN.find((a) => a.id === id) || null;
export const artikelVan = (appId) => ARTIKELEN.find((a) => a.app === appId) || null;
/** De tekst zoals hij getoond en doorzocht wordt. `appNaam` geeft bij een id de naam van de app. */
export const leesbaar = (zin, appNaam) => zin.replace(/\{app:([a-z]+)\}/g, (_m, id) => appNaam(id)).replace(/\{folder:([^}]+)\}/g, "$1");
export const alleZinnen = (a) => a.tekst.flatMap((t) => (Array.isArray(t) ? t : [t]));
