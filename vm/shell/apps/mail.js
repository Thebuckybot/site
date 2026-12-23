/**
 * Mail: lezen, schrijven en versturen op het netwerk van Bucky.
 *
 * De app bewaart zelf niets. Alles komt uit vm/core/mail/mailService.js, dezelfde postbus waar een script `mail` uit leest, en die
 * praat met de server. Wat een ander schreef (naam, onderwerp, tekst, bestandsnaam, script) komt alleen als tekst op het scherm.
 *
 * Het bericht en het formulier worden een keer opgebouwd en blijven staan; alleen de mappen en de lijst lopen elke minuut mee. Zo
 * verdwijnt er nooit iets onder je handen terwijl je leest of typt.
 */
import { createEventBus } from "../../core/eventBus.js";
import { bare, fromUsername } from "../../core/mail/mailAddress.js";
import { safeFilename } from "../../core/mail/mailAttachmentService.js";
import { createMailService } from "../../core/mail/mailService.js";
import { basis, plak } from "../bestanden.js";
import { h, nieuwId } from "../dom.js";
import { icoon } from "../icons.js";
import { grootte } from "../status.js";

const VERVERS_MS = 60000;
/** Zo veel geeft de server er hoogstens per map. */
const NIEUWSTE = 10;
const BIJLAGEN = "/mail/attachments";
const NAAM = { inbox: "Inbox", sent: "Sent" };
const DAG = 86400000;

const klok = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dagMaand = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const voluit = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const beginDag = (ms) => new Date(ms).setHours(0, 0, 0, 0);
function dagVan(ms) {
    const dagen = Math.round((beginDag(Date.now()) - beginDag(ms)) / DAG);
    return dagen <= 0 ? "Today" : dagen === 1 ? "Yesterday" : "Earlier";
}

export function maak(ctx) {
    const { fs, bus, diensten, meld } = ctx;
    /** De postbus in beeld: die van de server, of de voorbeeldpost. */
    let post = null;
    let voorbeeld = null;
    let bak = "inbox";
    let gekozen = null;
    /** Hoe het met de lijst staat: "laden", "goed" of "fout". `laatst` is de laatste keer dat het lukte. */
    let stand = "laden";
    let laatst = 0;
    /** De laatste poging, ook als die mislukte: anders vraagt de klok onderaan het elke vijf seconden opnieuw. */
    let poging = 0;
    let bezig = false;
    let verzendt = false;
    let weg = false;
    let bijlagen = [];

    const knop = (naam, ic, doe, klasse = "os-knop") => h("button", { type: "button", class: klasse, onclick: doe }, icoon(ic), h("span", { text: naam }));
    const icoonknop = (naam, ic, doe, klasse = "") => h("button", { type: "button", class: `os-icoonknop ${klasse}`, "aria-label": naam, title: naam, onclick: doe }, icoon(ic));

    /* ---------- vaste delen ---------- */
    const bNieuw = knop("New message", "plus", () => schrijf(), "os-knop os-mail-nieuw");
    const mappen = h("div", { class: "os-mail-keus" });
    const bVoorbeeld = h("button", { type: "button", class: "os-mail-voorbeeld", onclick: () => wissel(post !== voorbeeld) });
    const ikBen = fromUsername(ctx.user.username);
    const zij = h("nav", { class: "os-mail-zij", "aria-label": "Mailboxes" }, bNieuw, mappen,
        h("p", { class: "os-mail-ik", title: ikBen }, h("span", { class: "os-lezer", text: "Your address: " }), ikBen), bVoorbeeld);
    const kop = h("h3", {});
    const bVers = icoonknop("Refresh", "reload", () => ververs());
    const let_op = h("div", { class: "os-mail-let-op", hidden: true });
    const lijst = h("div", { class: "os-mail-rijen" });
    const voet = h("p", { class: "os-mail-voet" });
    const links = h("section", { class: "os-mail-lijst", "aria-label": "Messages" }, h("div", { class: "os-mail-kop" }, kop, bVers), let_op, lijst, voet);
    const lees = h("section", { class: "os-mail-lees", "aria-label": "Message" });
    const el = h("div", { class: "os-mail" }, zij, links, lees);
    /** Op een smal venster is er een vlak tegelijk: de lijst, of het bericht. */
    const toon = (vlak) => { el.dataset.vlak = vlak; };

    const terug = () => {
        toon("lijst");
        const rij = lijst.querySelector(`[data-id="${gekozen}"]`) || lijst.querySelector("button") || bNieuw;
        rij.focus({ preventScroll: true });
    };
    const bTerug = (naam) => icoonknop(naam, "back", terug, "os-mail-terug");
    lees.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.target.closest("form")) return;
        e.stopPropagation();
        terug();
    });

    /* ---------- mappen en lijst ---------- */
    function tekenZij() {
        const n = post ? post.counts() : { inboxUnread: 0 };
        mappen.replaceChildren(...["inbox", "sent"].map((b) => h("button", { type: "button", "data-bak": b, "aria-current": b === bak ? "true" : null, onclick: () => kiesBak(b) },
            icoon(b === "inbox" ? "inbox" : "send"), h("span", { text: NAAM[b] }), b === "inbox" && n.inboxUnread > 0 && h("span", { class: "os-mail-tel", text: String(n.inboxUnread) }, h("span", { class: "os-lezer", text: " unread" })))));
        bVoorbeeld.textContent = post && post === voorbeeld ? "Back to my mail" : "Sample mail";
        ctx.titel("Mail", post && post === voorbeeld ? "Sample mail" : n.inboxUnread ? `${n.inboxUnread} unread` : "");
    }

    function rij(m) {
        // De lijst van de server zegt bij verzonden mail niet aan wie; dan staat het onderwerp voorop.
        const onderwerp = m.subject || "(no subject)";
        const wie = bak === "inbox" ? m.fromDisplay || m.from : m.to.length ? `To ${m.to.join(", ")}` : onderwerp;
        const dag = dagVan(m.createdAt);
        return h("li", {}, h("button", { type: "button", class: `os-mail-rij${m.isRead ? "" : " is-nieuw"}`, "data-id": m.messageId, "aria-current": m.messageId === gekozen ? "true" : null, onclick: () => open(m.messageId) },
            !m.isRead && h("span", { class: "os-lezer", text: "Unread. " }), h("span", { class: "os-mail-wie", text: wie }), " ",
            h("time", { text: (dag === "Earlier" ? dagMaand : klok).format(m.createdAt) }), " ",
            wie !== onderwerp && h("span", { class: "os-mail-over", text: onderwerp }), " ",
            m.hasAttachments && h("span", { class: "os-mail-clip" }, icoon("attach"), h("span", { class: "os-lezer", text: `${m.attachmentCount} attached. ` })),
            h("span", { class: "os-mail-begin", text: m.preview })));
    }

    function tekenLijst() {
        tekenZij();
        kop.textContent = NAAM[bak];
        const had = lijst.contains(document.activeElement) && document.activeElement.dataset.id;
        const inhoud = post ? (bak === "inbox" ? post.getInbox(NIEUWSTE) : post.getSent(NIEUWSTE)) : [];
        if (!inhoud.length) {
            lijst.replaceChildren(h("div", { class: "os-midden" }, stand === "laden" ? h("p", { class: "os-stiltekst", text: "Fetching your mail…" })
                : stand === "fout" ? [icoon("warn"), h("p", { text: "Bucky did not answer, so there is no mail to show." }), h("button", { type: "button", class: "os-knop", text: "Try again", onclick: () => ververs() }), h("button", { type: "button", class: "os-stil", text: "Open the sample mail", onclick: () => wissel(true) })]
                    : [h("p", { text: bak === "inbox" ? "Your inbox is empty." : "You have not sent anything yet." }), h("p", { class: "os-stiltekst", text: bak === "inbox" ? "Peace, at last." : "They might be waiting." })]));
        } else {
            const groepen = new Map();
            for (const m of inhoud) groepen.set(dagVan(m.createdAt), [...(groepen.get(dagVan(m.createdAt)) || []), m]);
            lijst.replaceChildren(...[...groepen].flatMap(([dag, rijen]) => [h("h4", { text: dag }), h("ul", {}, rijen.map(rij))]));
        }
        const oud = post !== voorbeeld && stand === "fout" && inhoud.length > 0;
        let_op.hidden = !(oud || (post && post === voorbeeld));
        let_op.replaceChildren(...(let_op.hidden ? [] : oud ? [h("p", { text: `Could not refresh. This is how it was at ${klok.format(laatst)}.` }), h("button", { type: "button", class: "os-knop", text: "Try again", onclick: () => ververs() })]
            : [h("p", { text: "Practice mail. Nothing you do here leaves this tab." })]));
        voet.textContent = !post ? "" : `${inhoud.length === NIEUWSTE ? `The newest ${NIEUWSTE} are shown.` : `${inhoud.length} ${inhoud.length === 1 ? "message" : "messages"}.`}${post !== voorbeeld && laatst ? ` Checked at ${klok.format(laatst)}.` : ""}`;
        bVers.hidden = Boolean(post) && post === voorbeeld;
        if (had) {
            const zelfde = lijst.querySelector(`[data-id="${had}"]`);
            if (zelfde) zelfde.focus({ preventScroll: true });
        }
    }
    lijst.addEventListener("keydown", (e) => {
        const rijen = [...lijst.querySelectorAll(".os-mail-rij")];
        const i = rijen.indexOf(document.activeElement);
        const naar = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rijen.length - 1 }[e.key];
        if (i < 0 || naar === undefined || !rijen[naar]) return;
        e.preventDefault();
        rijen[naar].focus();
    });

    function kiesBak(b) {
        bak = b;
        toon("lijst");
        tekenLijst();
        mappen.querySelector(`[data-bak="${b}"]`).focus({ preventScroll: true });
    }

    /** Vraag de server wat er is. Lukt het niet, dan blijft staan wat er stond, en dat staat erbij. */
    async function ververs() {
        if (bezig || (post && post === voorbeeld)) return;
        bezig = true;
        bVers.setAttribute("aria-busy", "true");
        let goed = false;
        try {
            const dienst = await diensten.mail();
            const r = await dienst.hydrate();
            goed = r.ok && r.available;
            if (!post) post = dienst;
        } catch (e) {
            console.error("mail", e);
        }
        bezig = false;
        if (weg) return;
        bVers.removeAttribute("aria-busy");
        stand = goed ? "goed" : "fout";
        poging = Date.now();
        if (goed) laatst = poging;
        tekenLijst();
    }

    /** Naar de voorbeeldpost en terug. Die heeft een eigen postbus zonder verbinding, met de post waar de VM ooit mee begon. */
    async function wissel(naarVoorbeeld) {
        if (naarVoorbeeld) {
            voorbeeld ??= createMailService({ user: diensten.speler, bus: volg(createEventBus()), filesystem: fs });
            post = voorbeeld;
        } else {
            post = null;
            stand = "laden";
        }
        bak = "inbox";
        gekozen = null;
        leegLees();
        toon("lijst");
        tekenLijst();
        bVoorbeeld.focus({ preventScroll: true });
        if (!naarVoorbeeld) await ververs();
    }

    /* ---------- lezen ---------- */
    function leegLees() {
        lees.replaceChildren(h("div", { class: "os-midden" }, icoon("mail"), h("p", { class: "os-stiltekst", text: "Pick a message to read it here." })));
    }

    async function open(id) {
        gekozen = id;
        toon("lees");
        const van = post;
        const map = bak;
        const titel = h("h3", { tabindex: "-1", text: "Opening…" });
        lees.replaceChildren(h("div", { class: "os-mail-kop" }, bTerug(NAAM[map]), titel));
        titel.focus({ preventScroll: true });
        for (const b of lijst.querySelectorAll("[data-id]")) {
            if (Number(b.dataset.id) === id) b.setAttribute("aria-current", "true");
            else b.removeAttribute("aria-current");
        }
        const m = await van.openRemote(id);
        // Intussen kan er een ander bericht open zijn, of de andere postbus.
        if (weg || gekozen !== id || post !== van) return;
        if (!m) {
            titel.textContent = "This message did not open";
            lees.append(h("div", { class: "os-midden", role: "alert" }, h("p", { text: "Bucky did not answer, or the message is gone." }), h("button", { type: "button", class: "os-knop", text: "Try again", onclick: () => open(id) })));
            return;
        }
        tekenBericht(m, map);
        if (document.activeElement === document.body) lees.querySelector("h3").focus({ preventScroll: true });
    }

    function tekenBericht(m, map) {
        const titel = h("h3", { tabindex: "-1", text: m.subject || "(no subject)" });
        const veld = (naam, waarde) => waarde && [h("dt", { text: naam }), h("dd", { text: waarde })];
        const zelfde = m.fromDisplay === m.from;
        const had = lees.contains(document.activeElement);
        lees.replaceChildren(
            h("div", { class: "os-mail-kop" }, bTerug(NAAM[map]), titel,
                (m.priority === "alert" || m.priority === "high") && h("span", { class: `os-merkje is-${m.priority}`, text: m.priority === "alert" ? "Alert" : "High priority" }),
                map === "inbox" && icoonknop("Mark as unread", "mail", async (e) => {
                    e.currentTarget.disabled = true;
                    if (await post.markUnreadRemote(m.id)) terug();
                    else {
                        meld("Bucky did not answer. The message is still marked as read.");
                        lees.querySelector("button[aria-label='Mark as unread']").disabled = false;
                    }
                })),
            h("dl", { class: "os-status os-mail-kopjes" }, veld("From", zelfde ? m.from : `${m.fromDisplay} <${m.from}>`), veld("To", m.to.join(", ")), veld("Cc", m.cc.join(", ")), veld("Bcc", m.bcc.join(", ")), veld("Date", voluit.format(m.createdAt))),
            h("div", { class: "os-mail-tekst", tabindex: "0", role: "group", "aria-label": "Text" }, h("p", { text: m.body || "(no text)" }),
                m.attachments.length > 0 && h("section", { class: "os-mail-bijlagen", "aria-label": "Attachments" }, h("h4", { text: m.attachments.length === 1 ? "1 attachment" : `${m.attachments.length} attachments` }), m.attachments.map(bijlage))));
        if (had) titel.focus({ preventScroll: true });
    }

    /** Een bijlage: dicht, en na een klik de inhoud, bewaren, en voor een script ook draaien. */
    function bijlage(a) {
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
        } }, icoon("attach"), h("span", { class: "os-rij-naam", text: a.filename }), h("span", { class: "os-stiltekst", text: grootte(Number(a.originalSize) || 0) }));

        function tekenInhoud(inhoud) {
            const script = /\.py$/i.test(inhoud.filename);
            const uit = h("div", { "aria-live": "polite" });
            const bRun = script && knop("Run", "play", async () => {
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
            vak.replaceChildren(h("div", { class: "os-acties" }, knop("Save to Files", "download", () => bewaar(inhoud)), bRun),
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

    /* ---------- schrijven ---------- */
    const invoer = (naam, extra) => {
        const id = nieuwId("os-mail");
        return { rij: h("div", { class: "os-mail-veld" }, h("label", { for: id, text: naam }), h("input", { id, type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", ...extra })) };
    };
    const vAan = invoer("To", { inputmode: "email", placeholder: "name@bucky.net", maxlength: "2000" });
    const vCc = invoer("Cc", { inputmode: "email", maxlength: "2000" });
    const vBcc = invoer("Bcc", { inputmode: "email", maxlength: "2000" });
    const vOver = invoer("Subject", { maxlength: "200", autocapitalize: "sentences", spellcheck: "true" });
    const vPad = invoer("Attach", { placeholder: "~/notes.txt", maxlength: "400" });
    for (const v of [vAan, vCc, vBcc, vOver, vPad]) v.el = v.rij.querySelector("input");
    const vTekst = h("textarea", { "aria-label": "Message", placeholder: "Write your message", maxlength: "20000" });
    const foutId = nieuwId("os-fout");
    const fout = h("p", { id: foutId, class: "os-fout", role: "alert" });
    const bijlijst = h("ul", { class: "os-mail-bij", "aria-label": "Attached files" });
    const bStuur = h("button", { type: "submit", class: "os-primary" }, icoon("send"), h("span", { text: "Send" }));
    const schrijfKop = h("h3", { tabindex: "-1", text: "New message" });
    vPad.rij.append(h("button", { type: "button", class: "os-knop", text: "Attach", onclick: voegBij }));
    const formulier = h("form", { class: "os-mail-schrijf", novalidate: true, "aria-describedby": foutId },
        h("div", { class: "os-mail-kop" }, bTerug("Back, keep the draft"), schrijfKop), vAan.rij, vCc.rij, vBcc.rij, vOver.rij, vTekst, bijlijst, vPad.rij, fout,
        h("div", { class: "os-acties" }, bStuur, h("button", { type: "button", class: "os-knop", text: "Discard", onclick: gooiWeg })));
    formulier.addEventListener("submit", (e) => { e.preventDefault(); verstuur(); });
    vPad.el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        voegBij();
    });
    formulier.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        verstuur();
    });

    const concept = () => ({ to: vAan.el.value, cc: vCc.el.value, bcc: vBcc.el.value, subject: vOver.el.value, body: vTekst.value, bijlagen });
    const heeftConcept = () => Boolean(bijlagen.length || [vAan.el, vCc.el, vBcc.el, vOver.el, vTekst].some((v) => v.value.trim()));
    function zetConcept(c = {}) {
        vAan.el.value = c.to || "";
        vCc.el.value = c.cc || "";
        vBcc.el.value = c.bcc || "";
        vOver.el.value = c.subject || "";
        vTekst.value = c.body || "";
        vPad.el.value = "";
        bijlagen = c.bijlagen || [];
        zeg("");
        tekenBijlagen();
    }
    function zeg(tekst, bij) {
        fout.textContent = tekst;
        for (const v of [vAan.el, vCc.el, vBcc.el, vPad.el]) v.setAttribute("aria-invalid", String(v === bij));
        if (bij) bij.focus();
        return false;
    }
    function tekenBijlagen() {
        bijlijst.hidden = !bijlagen.length;
        bijlijst.replaceChildren(...bijlagen.map((a) => h("li", {}, icoon("attach"), h("span", { text: a.filename }), h("span", { class: "os-stiltekst", text: grootte(a.content.length) }),
            icoonknop(`Remove ${a.filename}`, "close", () => {
                bijlagen = bijlagen.filter((b) => b !== a);
                tekenBijlagen();
                vPad.el.focus();
            }))));
    }
    /** Een bestand uit de VM erbij, met zijn pad. Een kopie van nu: wat je daarna nog verandert gaat niet mee. */
    function voegBij() {
        const p = vPad.el.value.trim();
        if (!p) return zeg("Which file? Type its path, for example ~/readme.txt.", vPad.el);
        const pad = fs.resolve(fs.homePath, p);
        const r = fs.read(pad);
        if (!r.ok) return zeg(fs.isDir(pad) ? `${p} is a folder. Attach the files in it one by one.` : `There is no file at ${p}.`, vPad.el);
        bijlagen = [...bijlagen, { filename: basis(pad), mime: fs.get(pad).mime || "text/plain", content: r.content }];
        vPad.el.value = "";
        tekenBijlagen();
        return zeg("");
    }

    /** Nieuw bericht, of verder met wat er al stond. */
    function schrijf(c) {
        if (c) zetConcept(c);
        gekozen = null;
        lees.replaceChildren(formulier);
        toon("lees");
        for (const b of lijst.querySelectorAll("[aria-current]")) b.removeAttribute("aria-current");
        (ctx.schil() === "pocket" ? schrijfKop : vAan.el.value ? vTekst : vAan.el).focus({ preventScroll: true });
    }
    function klaarMetSchrijven() {
        zetConcept();
        leegLees();
        terug();
    }
    function gooiWeg() {
        const c = heeftConcept() && concept();
        klaarMetSchrijven();
        if (c) meld("Draft thrown away.", { naam: "Undo", doe: () => ctx.open("mail", { concept: c }) });
    }

    async function verstuur() {
        if (verzendt) return undefined;
        if (!post) {
            ververs();
            return zeg("Mail is not connected yet. Try again in a moment.");
        }
        const naar = {};
        let aantal = 0;
        for (const [veld, v] of [["to", vAan], ["cc", vCc], ["bcc", vBcc]]) {
            // De postbus laat een kapot adres stil weg. Dan krijgt iemand niets en weet jij van niets, dus dat zeggen we eerst.
            const delen = v.el.value.split(/[,;]/).map((d) => d.trim()).filter(Boolean);
            const mis = delen.find((d) => !bare(d));
            if (mis) return zeg(`"${mis.slice(0, 80)}" is not a mail address. It should look like name@bucky.net.`, v.el);
            const lang = delen.find((d) => bare(d).length > 190);
            if (lang) return zeg(`"${lang.slice(0, 40)}…" is too long for a mail address.`, v.el);
            naar[veld] = delen.map(bare);
            aantal += delen.length;
        }
        if (!aantal) return zeg("Who is it for? Fill in at least one address.", vAan.el);
        zeg("");
        verzendt = true;
        bStuur.setAttribute("aria-busy", "true");
        const via = post;
        const r = await via.submit({ ...naar, subject: vOver.el.value.trim() || "(no subject)", body: vTekst.value, attachments: bijlagen });
        verzendt = false;
        bStuur.removeAttribute("aria-busy");
        if (weg) return undefined;
        if (!r.ok) {
            // Zonder antwoord is het niet te zeggen: het kan net wel verstuurd zijn. Twee keer sturen is erger dan even kijken.
            // Bij een 5xx staat er in het antwoord iets voor een programmeur; alleen de 503 van een uitgezet onderdeel is een zin voor mensen.
            return zeg(r.status === 0 ? "Bucky did not answer. It may have gone out after all, so check Sent before you send it again."
                : r.status === 429 ? "Not sent. That is a lot of mail in a short time. Wait a minute, then send it again."
                    : r.status >= 500 && r.status !== 503 ? "Not sent. Bucky could not store your message. Try again in a moment."
                        : `Not sent. ${r.error.charAt(0).toUpperCase()}${r.error.slice(1).replace(/\.?$/, ".")}`);
        }
        meld(Number.isInteger(r.recipients) && r.recipients < aantal ? `Only ${r.recipients} of ${aantal} addresses got it.` : `Sent to ${Object.values(naar).flat().join(", ")}.`);
        zetConcept();
        if (post !== via) return undefined;
        bak = "sent";
        tekenLijst();
        return open(r.messageId);
    }

    /* ---------- meelopen ---------- */
    const los = [];
    function volg(b) {
        for (const s of ["mail:received", "mail:read", "mail:sent", "mail:updated"]) los.push(b.on(s, () => { if (!weg && post) tekenLijst(); }));
        return b;
    }
    volg(bus);
    const klokje = setInterval(() => {
        if (ctx.voor() && !document.hidden && Date.now() - poging >= VERVERS_MS) ververs();
    }, 5000);

    function vraag({ concept: c }) {
        if (c) schrijf(c);
    }

    toon("lijst");
    leegLees();
    tekenLijst();
    ververs();
    vraag(ctx.vraag);
    return {
        el,
        vraag,
        focus: () => (el.dataset.vlak === "lees" ? lees.querySelector("h3") || bNieuw : lijst.querySelector(".os-mail-rij") || bNieuw).focus({ preventScroll: true }),
        stop(reden) {
            weg = true;
            clearInterval(klokje);
            los.forEach((f) => f());
            if (reden !== "dicht" || !heeftConcept()) return;
            const c = concept();
            meld("Mail closed with a draft in it.", { naam: "Reopen", doe: () => ctx.open("mail", { concept: c }) });
        }
    };
}
