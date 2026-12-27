/**
 * Het leesvlak van Mail: een bericht met zijn knoppen en zijn bijlagen.
 *
 * Wat een ander schreef (naam, onderwerp, tekst, bestandsnaam, script) komt alleen als tekst op het scherm. Het bericht wordt een keer
 * opgebouwd en blijft staan zolang je leest, ook als de lijst ernaast ververst.
 */
import { isReserved } from "../../core/mail/mailAddress.js";
import { safeFilename } from "../../core/mail/mailAttachmentService.js";
import { basis, plak } from "../bestanden.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";
import { grootte } from "../status.js";
import { antwoordAan, initialen, lijktOpBucky, voluit } from "./tekst.js";

const BIJLAGEN = "/mail/attachments";

/** Het vakje voor een naam. Post van Bucky zelf heeft het kristal, en dat krijgt een speler nooit, hoe die ook heet. */
export const vakje = (m) => h("span", { class: `os-mail-vakje${m.system ? " is-bucky" : ""}`, "aria-hidden": "true" }, m.system ? icoon("start") : initialen(m.box === "sent" ? m.to[0] || m.cc[0] || m.bcc[0] || "?" : m.fromDisplay || m.from));

/**
 * `doen` zijn de knoppen: { antwoord(m, allen), doorsturen(m), ongelezen(m), verwijder(m), herstel(m), voorgoed(m), terug() }. Elk krijgt het bericht, en mag een
 * belofte teruggeven: zolang die loopt is de knop bezig.
 */
export function maakLezer(ctx, doen) {
    const { fs, diensten, meld } = ctx;
    const el = h("section", { class: "os-mail-lees", "aria-label": "Message" });
    let nu = null;

    /** Alleen op een smal venster, waar de lijst en het bericht niet naast elkaar passen. */
    const terugknop = (naam) => h("button", { type: "button", class: "os-mail-terug", onclick: doen.terug }, icoon("back"), h("span", { text: naam }));

    function knop(naam, ic, doe, { klein = naam, klasse = "" } = {}) {
        const b = h("button", { type: "button", class: `os-mail-doe ${klasse}`, "aria-label": naam, title: naam, onclick: async () => {
            b.setAttribute("aria-busy", "true");
            try {
                await doe();
            } finally {
                b.removeAttribute("aria-busy");
            }
        } }, icoon(ic), h("span", { text: klein }));
        return b;
    }

    /** De knoppen boven het bericht. Op een telefoon staan ze eronder, bij je duim. */
    function knoppen(m, map, post) {
        if (map === "deleted") {
            return [knop("Restore", "undo", () => doen.herstel(m)), h("span", { class: "os-mail-gat" }), knop("Delete forever", "trash", () => doen.voorgoed(m), { klasse: "is-weg" })];
        }
        const { een, allen } = antwoordAan(m, post.identity());
        return [een && knop("Reply", "reply", () => doen.antwoord(m, false)), allen && knop("Reply all", "replyall", () => doen.antwoord(m, true)), knop("Forward", "doorsturen", () => doen.doorsturen(m)),
            h("span", { class: "os-mail-gat" }),
            m.box === "inbox" && knop("Mark as unread", "mail", () => doen.ongelezen(m), { klein: "Unread", klasse: "is-klein" }),
            post.canDelete() && knop("Delete", "trash", () => doen.verwijder(m), { klasse: "is-klein" })];
    }

    function leeg(tekst = "Pick a message to read it here.") {
        nu = null;
        el.replaceChildren(h("div", { class: "os-midden" }, icoon("mail"), h("p", { class: "os-stiltekst", text: tekst })));
    }

    /** Het bericht wordt opgehaald. De titel staat er al, zodat je weet waar je bent. */
    function laadt(naam) {
        nu = null;
        const titel = h("h3", { tabindex: "-1", text: "Opening…" });
        el.replaceChildren(h("div", { class: "os-mail-wacht" }, h("div", { class: "os-mail-kop" }, terugknop(naam), titel)));
        titel.focus({ preventScroll: true });
    }

    function mislukt(naam, opnieuw) {
        el.replaceChildren(h("div", { class: "os-mail-wacht" }, h("div", { class: "os-mail-kop" }, terugknop(naam), h("h3", { tabindex: "-1", text: "This message did not open" })),
            h("div", { class: "os-midden", role: "alert" }, h("p", { text: "Bucky did not answer, or the message is gone." }), h("button", { type: "button", class: "os-knop", text: "Try again", onclick: opnieuw }))));
    }

    /** `m` is het bericht, `map` de map waar je het uit opende. */
    function toon(m, map, naam, post) {
        nu = m;
        const had = el.contains(document.activeElement) || document.activeElement === document.body;
        const titel = h("h3", { tabindex: "-1", text: m.subject || "(no subject)" });
        const regel = (wat, lijst) => lijst.length > 0 && [h("dt", { text: wat }), h("dd", { text: lijst.join(", ") })];
        const zelfde = !m.fromDisplay || m.fromDisplay === m.from;
        el.replaceChildren(h("div", { class: "os-mail-bericht" }, terugknop(naam),
            h("div", { class: "os-mail-doen", role: "group", "aria-label": "Message actions" }, knoppen(m, map, post)),
            h("article", { class: "os-mail-blad", tabindex: "0", "aria-label": m.subject || "(no subject)" },
                h("header", { class: "os-mail-hoofd" }, titel,
                    (m.priority === "alert" || m.priority === "high") && h("span", { class: `os-merkje is-${m.priority}`, text: m.priority === "alert" ? "Alert" : "High priority" }),
                    h("div", { class: "os-mail-van" }, vakje({ ...m, box: "inbox" }), h("p", {}, h("strong", { text: zelfde ? m.from : m.fromDisplay }), !zelfde && h("span", { text: m.from })),
                        m.system && h("span", { class: "os-merkje", text: "From Bucky" })),
                    h("dl", { class: "os-status" }, regel("To", m.to), regel("Cc", m.cc), regel("Bcc", m.bcc), regel("Date", [voluit(m.createdAt)])),
                    m.box !== "sent" && lijktOpBucky(m) && h("p", { class: "os-mail-wie-echt" }, icoon("info"), h("span", { text: "A player sent this, not Bucky." }))),
                h("p", { class: "os-mail-tekst", text: m.body || "(no text)" }),
                m.attachments.length > 0 && h("section", { class: "os-mail-bijlagen", "aria-label": "Attachments" }, h("h4", { text: m.attachments.length === 1 ? "1 attachment" : `${m.attachments.length} attachments` }), m.attachments.map((a) => bijlage(a, post))),
                map !== "deleted" && m.box === "inbox" && !antwoordAan(m, post.identity()).een && h("p", { class: "os-stiltekst", text: isReserved(m.from) ? "Nobody reads mail to this address, so there is no Reply." : "There is no address to reply to." }))));
        if (had) titel.focus({ preventScroll: true });
    }

    /** Een bijlage: dicht, en na een klik de inhoud, bewaren, en voor een script ook draaien. */
    function bijlage(a, post) {
        const vak = h("div", { class: "os-mail-bijlage-in", hidden: true });
        const b = h("button", { type: "button", class: "os-rij", "aria-expanded": "false", onclick: async () => {
            vak.hidden = !vak.hidden;
            b.setAttribute("aria-expanded", String(!vak.hidden));
            if (vak.hidden || vak.childElementCount) return;
            vak.append(h("p", { class: "os-stiltekst", text: "Opening…" }));
            const inhoud = await post.getAttachmentRemote(a.id);
            if (inhoud) tekenInhoud(inhoud);
            else {
                vak.replaceChildren();
                vak.hidden = true;
                b.setAttribute("aria-expanded", "false");
                meld(`${a.filename} did not open. Try again in a moment.`);
            }
        } }, icoon("attach"), h("span", { class: "os-rij-naam", text: a.filename }), h("span", { class: "os-stiltekst", text: grootte(Number(a.originalSize) || 0) }), icoon("omlaag"));
        const doe = (naam, ic, werk) => h("button", { type: "button", class: "os-knop", onclick: werk }, icoon(ic), h("span", { text: naam }));

        function tekenInhoud(inhoud) {
            const script = /\.py$/i.test(inhoud.filename);
            const uit = h("div", { "aria-live": "polite" });
            const bRun = script && doe("Run", "play", async () => {
                bRun.setAttribute("aria-busy", "true");
                let r;
                try {
                    r = await diensten.losScript(String(inhoud.content || ""));
                } catch (e) {
                    console.error("attachment run", e);
                    r = { ok: false, output: [], error: "The script engine did not load. Check your connection and try again." };
                }
                bRun.removeAttribute("aria-busy");
                const regels = [...(r.output || []), ...(r.ok ? [] : [r.error || "failed"])];
                uit.replaceChildren(h("h5", { class: r.ok ? null : "is-fout", text: r.ok ? "Output" : "Run failed" }), h("pre", { class: "os-uitvoer", tabindex: "0", role: "group", "aria-label": "Script output", text: regels.join("\n") || "(the script printed nothing)" }));
                uit.lastElementChild.scrollIntoView({ block: "nearest" });
            });
            vak.replaceChildren(h("div", { class: "os-acties" }, doe("Save to Files", "download", () => bewaar(inhoud)), bRun),
                script && h("p", { class: "os-stiltekst", text: "Somebody else wrote this. It runs on its own: not your files, not your profile, not your mail, not the internet." }),
                h("pre", { class: "os-uitvoer", tabindex: "0", role: "group", "aria-label": inhoud.filename, text: inhoud.content || "(empty file)" }), uit);
        }
        return h("div", { class: "os-mail-bijlage" }, b, vak);
    }

    /** In /mail/attachments, zoals altijd. Wat daar al staat en anders is, blijft staan: dan komt er een nummer achter de naam. */
    function bewaar(a) {
        if (!fs.isDir(BIJLAGEN)) fs.mkdir(BIJLAGEN, { recursive: true, owner: "mail", source: "mail" });
        const naam = safeFilename(a.filename, a.id);
        const punt = naam.lastIndexOf(".") > 0 ? naam.lastIndexOf(".") : naam.length;
        let doel = plak(BIJLAGEN, naam);
        for (let i = 2; fs.exists(doel) && fs.read(doel).content !== a.content; i += 1) doel = plak(BIJLAGEN, `${naam.slice(0, punt)} (${i})${naam.slice(punt)}`);
        const r = fs.write(doel, a.content || "", { create: true, owner: "mail", source: "mail:attachment" });
        if (r.ok) meld(`Saved as ${basis(doel)}.`, { naam: "Show", doe: () => ctx.open("files", { pad: doel }) });
        else meld(`${naam} could not be saved: ${r.error}.`);
    }

    return {
        el,
        leeg,
        laadt,
        mislukt,
        toon,
        terugknop,
        /** Het bericht dat er staat, of null. */
        bericht: () => nu,
        /** Zet iets anders in het vlak: het schrijfvak. */
        zet(kind) {
            nu = null;
            el.replaceChildren(kind);
        },
        focus: () => el.querySelector("h3")?.focus({ preventScroll: true })
    };
}
