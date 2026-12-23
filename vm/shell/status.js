/** Wat er echt te melden is over verbinding en opslag. Geen verzonnen meters: de "NET" en "89%" van de arcade-VM zijn weg. */
import { h } from "./dom.js";

const VERBINDING = { in: "Connected", uit: "Signed out", stil: "No answer from Bucky" };

export function grootte(n) {
    return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

function tel(fs, map = "/") {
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

/** `kijk` vraagt het echt aan de server en geeft "in", "uit" of "stil". */
export function statusBlok({ fs, kijk }) {
    const net = h("dd", { text: "Checking…" });
    kijk().then((stand) => { net.textContent = VERBINDING[stand]; });
    const { aantal, tekens } = tel(fs);
    return h("dl", { class: "os-status" }, h("dt", { text: "Connection" }), net,
        h("dt", { text: "Storage" }), h("dd", { text: `${aantal} files, ${grootte(tekens)}, in memory only` }));
}
