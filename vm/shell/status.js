/** Wat er echt te melden is over verbinding en opslag. Geen verzonnen meters: de "NET" en "89%" van de arcade-VM zijn weg. */
import { h } from "./dom.js";

const VERBINDING = { in: "Connected", uit: "Signed out", stil: "No answer from Bucky" };
const UUR = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const DAG = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" });
const JAAR = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });
const VOLUIT = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short" });

export const zelfdeDag = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
/** Een moment met alles erbij: "1 December 2026 at 14:05". */
export const voluit = (ms) => VOLUIT.format(ms);

/** Een moment, kort: vandaag de tijd, dit jaar de dag, en daarvoor de maand. */
export function wanneer(ms) {
    const [d, nu] = [new Date(ms), new Date()];
    return (zelfdeDag(d, nu) ? UUR : d.getFullYear() === nu.getFullYear() ? DAG : JAAR).format(d);
}

export function grootte(n) {
    return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Alle bestanden in een map en alles daaronder. */
export function tel(fs, map = "/") {
    let aantal = 0;
    let tekens = 0;
    for (const k of fs.list(map)) {
        if (k.type === "dir") {
            const sub = tel(fs, k.path);
            aantal += sub.aantal;
            tekens += sub.tekens;
        } else {
            aantal += 1;
            tekens += k.node.size;
        }
    }
    return { aantal, tekens };
}

/** Een stukje tekst dat meeloopt met de opslag, zolang het op het scherm staat. */
export function opslagRegel(tag, opslag, tekst) {
    const el = h(tag, { text: tekst() });
    let gezien = false;
    const los = opslag.bij(() => {
        gezien ||= el.isConnected;
        if (gezien && !el.isConnected) los();
        else el.textContent = tekst();
    });
    return el;
}

/** `kijk` vraagt het echt aan de server en geeft "in", "uit" of "stil". */
export function statusBlok({ fs, kijk, opslag }) {
    const net = h("dd", { text: "Checking…" });
    kijk().then((stand) => { net.textContent = VERBINDING[stand]; });
    const { aantal, tekens } = tel(fs);
    return h("dl", { class: "os-status" }, h("dt", { text: "Connection" }), net,
        h("dt", { text: "In this VM" }), h("dd", { text: `${aantal} files, ${grootte(tekens)}` }),
        h("dt", { text: "Saving" }), opslagRegel("dd", opslag, opslag.regel));
}
