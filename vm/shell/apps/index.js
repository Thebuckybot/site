/**
 * Alle apps van de VM, in de volgorde waarin ze overal staan. De ids zijn die van de VM in de arcade: een snelkoppeling zoals
 * `mail.link` en een link als `?app=org` wijzen er ook hier mee naar de goede app.
 *
 *   vast       staat altijd in de onderbalk
 *   perBestand een venster per bestand; hetzelfde bestand opent niet twee keer
 *   meer       elke keer een nieuw venster
 *   staat      "offline" of "soon": zichtbaar, maar er zit nog niets achter
 */
import { laadBlad } from "../diensten.js";
import { haalModule } from "../haal.js";
import { appsApp } from "./apps.js";
import { filesApp } from "./files.js";
import { dichtApp } from "./gesloten.js";
import { laat } from "./laat.js";
import { settingsApp } from "./settings.js";
import { terminalApp } from "./terminal.js";
import { tradeApps } from "./trade/apps.js";

/** De module, en als hij een eigen stylesheet heeft ook die: pas als beide er zijn staat de app er. */
const haal = (pad, module, blad) => async () => (await Promise.all([haalModule(new URL(pad, import.meta.url), module), blad && laadBlad(blad)]))[0].maak;

export const APPS = [
    filesApp,
    terminalApp,
    laat({ id: "buckycode", naam: "BuckyCode", icoon: "buckycode", maat: [760, 540], vast: true, perBestand: true, uitleg: "Edit text and code, and run your scripts." }, haal("./buckycode.js", () => import("./buckycode.js"))),
    laat({ id: "browser", naam: "Browser", icoon: "browser", maat: [980, 640], vast: true, meer: true, uitleg: "BuckyNet: search, wiki, news, leaks and profiles." }, haal("./browser.js", () => import("./browser.js"), "os-web")),
    laat({ id: "mail", naam: "Mail", icoon: "mail", maat: [980, 620], vast: true, uitleg: "Send and read mail on the Bucky network." }, haal("./mail.js", () => import("./mail.js"))),
    laat({ id: "org", naam: "Organization", icoon: "org", maat: [900, 640], vast: true, uitleg: "Your organization: feed, challenges, war and treasury." }, haal("./org.js", () => import("./org.js"), "os-org")),
    ...tradeApps,
    settingsApp,
    appsApp,
    laat({ id: "help", naam: "Help", icoon: "help", maat: [860, 600], uitleg: "How everything in the VM works, one article for each app." }, haal("./help.js", () => import("./help.js"))),
    dichtApp({
        id: "missionhub", naam: "Mission Hub", icoon: "missionhub", staat: "offline",
        uitleg: "Mission Hub is offline while the arc missions and the 3D world are being built.",
        let_op: "Your organization, economy and progression are unaffected."
    }),
    dichtApp({ id: "database", naam: "Database", icoon: "database", staat: "soon", uitleg: "Database viewer under construction." }),
    dichtApp({ id: "osint", naam: "OSINT", icoon: "osint", staat: "soon", uitleg: "Investigation toolkit under construction." })
];

export const appMet = (id) => APPS.find((a) => a.id === id) || null;
