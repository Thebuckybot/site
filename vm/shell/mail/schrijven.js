/**
 * Het schrijfvlak van Mail: een nieuw bericht, een antwoord of een doorgestuurd bericht, met bestanden uit de VM erbij.
 *
 * Er is een formulier, en er zijn zoveel kladjes als je begint. Elk kladje hoort bij de postbus waar je het in schreef: een antwoord op
 * oefenpost kan zo nooit als echte mail de deur uit. Kladjes staan alleen in deze tab.
 */
import { bare } from "../../core/mail/mailAddress.js";
import { basis } from "../bestanden.js";
import { h, nieuwId } from "../dom.js";
import { kiesBestanden } from "../files/kiezer.js";
import { icoon } from "../icons.js";
import { grootte } from "../status.js";
import { MAX_BIJLAGEN, MAX_BIJLAGEN_BYTES, MAX_TEKST, bytes } from "./tekst.js";

const VELDEN = ["to", "cc", "bcc", "subject", "body"];
const KOP = { nieuw: "New message", antwoord: "Reply", allen: "Reply all", door: "Forward" };
const totaal = (lijst) => lijst.reduce((n, b) => n + bytes(b.content), 0);

/** Kladjes per ingelogde speler: `diensten` is bij elke sessie een nieuw ding. Zo blijven ze staan als je Mail sluit en weer opent. */
const perSessie = new WeakMap();

/**
 * `post()` geeft de postbus in beeld. `terug()` gaat naar de lijst, `klaar(kladje)` naar waar je was, `verstuurd(id, postbus)` naar wat er weg is, en
 * `veranderd()` zegt dat de kladjes anders zijn.
 */
export function maakSchrijver(ctx, lezer, { post, oefenen, terug, klaar, verstuurd, veranderd }) {
    const { fs, diensten, meld } = ctx;
    if (!perSessie.has(diensten)) perSessie.set(diensten, []);
    const kladjes = perSessie.get(diensten);
    /** Het kladje in het formulier. */
    let nu = null;
    let dicht = false;

    const inhoud = (c) => JSON.stringify([...VELDEN.map((v) => c[v]), c.bijlagen.map((b) => b.filename)]);
    /** Een antwoord waar je nog niets aan deed, is geen kladje. */
    const telt = (c) => inhoud(c) !== c.eerst;
    // Een kladje staat buiten het venster: ook met Mail dicht moet de pagina ervan weten voor je uitlogt of de tab sluit.
    diensten.openKladje = () => kladjes.some((c) => !c.oefen && telt(c));

    const invoer = (veld, naam, extra) => {
        const id = nieuwId("os-mail");
        const input = h("input", { id, type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", ...extra });
        return { veld, input, rij: h("div", { class: "os-mail-veld" }, h("label", { for: id, text: naam }), input) };
    };
    const adres = { inputmode: "email", maxlength: "2000" };
    const uitlegId = nieuwId("os-uitleg");
    const vAan = invoer("to", "To", { ...adres, placeholder: "name@bucky.net", "aria-describedby": uitlegId });
    const vCc = invoer("cc", "Cc", adres);
    const vBcc = invoer("bcc", "Bcc", adres);
    const vOver = invoer("subject", "Subject", { maxlength: "200", autocapitalize: "sentences", spellcheck: "true" });
    const vTekst = { veld: "body", input: h("textarea", { "aria-label": "Message", placeholder: "Write your message", maxlength: String(MAX_TEKST) }) };
    const alle = [vAan, vCc, vBcc, vOver, vTekst];
    const bMeer = h("button", { type: "button", class: "os-stil", text: "Cc and Bcc", onclick: () => {
        toonKopie(true);
        vCc.input.focus();
    } });
    vAan.rij.append(bMeer);
    const uitleg = h("p", { id: uitlegId, class: "os-mail-uitleg os-stiltekst" });
    const foutId = nieuwId("os-fout");
    const fout = h("p", { id: foutId, class: "os-fout", role: "alert" });
    const bijlijst = h("ul", { class: "os-mail-bij", "aria-label": "Attached files" });
    const bStuur = h("button", { type: "submit", class: "os-primary" }, icoon("send"), h("span", { text: "Send" }));
    const bBij = h("button", { type: "button", class: "os-knop", onclick: voegBij }, icoon("attach"), h("span", { text: "Attach files" }));
    const kop = h("h3", { tabindex: "-1" });
    const formulier = h("form", { class: "os-mail-schrijf", novalidate: true, "aria-describedby": foutId },
        h("div", { class: "os-mail-kop" }, h("button", { type: "button", class: "os-mail-terug", "aria-label": "Back, keep the draft", title: "Back, keep the draft", onclick: terug }, icoon("back")), kop),
        vAan.rij, uitleg, vCc.rij, vBcc.rij, vOver.rij, vTekst.input, bijlijst, fout,
        h("div", { class: "os-acties" }, bStuur, bBij, h("button", { type: "button", class: "os-knop os-mail-gooi", title: "Discard", onclick: gooiWeg }, icoon("trash"), h("span", { text: "Discard" }))));
    formulier.addEventListener("submit", (e) => { e.preventDefault(); verstuur(); });
    formulier.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        verstuur();
    });
    formulier.addEventListener("input", () => {
        for (const v of alle) nu[v.veld] = v.input.value;
        nu.op = Date.now();
        veranderd();
    });

    const inBeeld = (c) => !dicht && nu === c && lezer.el.contains(formulier);
    /** Via de schil, want intussen kan Mail dicht zijn, of de andere postbus in beeld staan. */
    const heropen = (c) => ctx.open("mail", { kladje: c });
    function toonKopie(ja) {
        vCc.rij.hidden = !ja;
        vBcc.rij.hidden = !ja;
        bMeer.hidden = ja;
    }

    /** Zeg wat er mis is, bij het veld waar het over gaat. Kijk je intussen naar iets anders, dan is het een melding. */
    function zeg(c, tekst, bij) {
        c.fout = tekst;
        if (!inBeeld(c)) {
            if (tekst) meld(tekst, { naam: "Open draft", doe: () => heropen(c) });
            return;
        }
        fout.textContent = tekst;
        for (const v of [vAan, vCc, vBcc]) v.input.setAttribute("aria-invalid", String(v === bij));
        if (bij) {
            if (bij.rij.hidden) toonKopie(true);
            bij.input.focus();
        }
    }

    function tekenBijlagen() {
        bijlijst.hidden = !nu.bijlagen.length;
        bijlijst.replaceChildren(...nu.bijlagen.map((b) => h("li", {}, icoon("file"), h("span", { text: b.filename }), h("span", { class: "os-stiltekst", text: grootte(bytes(b.content)) }),
            h("button", { type: "button", class: "os-icoonknop", "aria-label": `Remove ${b.filename}`, title: `Remove ${b.filename}`, onclick: () => {
                nu.bijlagen = nu.bijlagen.filter((x) => x !== b);
                tekenBijlagen();
                veranderd();
                bBij.focus();
            } }, icoon("close")))));
    }
    /** Bestanden uit de VM erbij. Een kopie van nu: wat je daarna nog verandert gaat niet mee. */
    function voegBij() {
        const c = nu;
        const lees = (paden) => paden.map((p) => ({ filename: basis(p), mime: fs.get(p).mime || "text/plain", content: fs.read(p).content }));
        kiesBestanden(ctx, {
            kop: "Attach files",
            opener: bBij,
            keur(paden) {
                const straks = [...c.bijlagen, ...lees(paden)];
                const groot = totaal(straks);
                const mis = straks.length > MAX_BIJLAGEN ? `That makes ${straks.length} files. One mail can carry ${MAX_BIJLAGEN}.` : groot > MAX_BIJLAGEN_BYTES ? `Together that is ${grootte(groot)}. One mail can carry ${MAX_BIJLAGEN_BYTES / 1024} KB.` : "";
                return { mis: Boolean(mis), regel: mis || (straks.length ? `${straks.length} of ${MAX_BIJLAGEN} files, ${grootte(groot)} of ${MAX_BIJLAGEN_BYTES / 1024} KB` : `Up to ${MAX_BIJLAGEN} files, ${MAX_BIJLAGEN_BYTES / 1024} KB together.`) };
            },
            doe(paden) {
                c.bijlagen = [...c.bijlagen, ...lees(paden)];
                if (inBeeld(c)) tekenBijlagen();
                veranderd();
            }
        });
    }

    /** Zet een kladje in het formulier. */
    function open(c) {
        if (!kladjes.includes(c)) kladjes.push(c);
        ruimOp(c);
        nu = c;
        if (c.oefen) c.van = post();
        kop.textContent = KOP[c.soort];
        for (const v of alle) v.input.value = c[v.veld];
        toonKopie(Boolean(c.cc || c.bcc));
        uitleg.hidden = Boolean(c.to) && !oefenen();
        uitleg.textContent = oefenen() ? "Practice mail. Nothing you send here leaves this tab." : "An address is someone's Discord name with @bucky.net behind it. If they never signed in to Bucky, your mail waits for them.";
        if (c.bezig) bStuur.setAttribute("aria-busy", "true");
        else bStuur.removeAttribute("aria-busy");
        tekenBijlagen();
        lezer.zet(formulier);
        zeg(c, c.fout || "");
        // Boven het citaat: daar schrijf je je antwoord.
        vTekst.input.setSelectionRange(0, 0);
        vTekst.input.scrollTop = 0;
        formulier.scrollTop = 0;
        focus();
        veranderd();
    }
    /** Op een telefoon naar de titel: anders schiet het toetsenbord omhoog voor je gelezen hebt wat er staat. */
    function focus() {
        (ctx.schil() === "pocket" ? kop : nu.to ? vTekst.input : vAan.input).focus({ preventScroll: true });
    }
    /** Een begin zonder iets erin hoeft niet te blijven. */
    function ruimOp(behalve) {
        for (const c of kladjes.filter((x) => x !== behalve && !x.bezig && !telt(x))) kladjes.splice(kladjes.indexOf(c), 1);
    }

    /** Een nieuw kladje. `bron` is het bericht waar je op antwoordt of dat je doorstuurt. */
    function nieuw(soort = "nieuw", begin = {}, bron = null) {
        const lijst = (v) => (Array.isArray(v) ? v.join(", ") : v || "");
        const c = { soort, to: lijst(begin.to), cc: lijst(begin.cc), bcc: lijst(begin.bcc), subject: begin.subject || "", body: begin.body || "", bijlagen: begin.bijlagen || [], replyTo: begin.replyTo, bron, van: post(), oefen: oefenen(), op: Date.now(), fout: begin.fout || "" };
        c.eerst = inhoud(c);
        open(c);
    }

    function gooiWeg() {
        const c = nu;
        kladjes.splice(kladjes.indexOf(c), 1);
        if (telt(c)) meld("Draft thrown away.", { naam: "Undo", doe: () => heropen(c) });
        klaar(c);
    }

    async function verstuur() {
        const c = nu;
        if (c.bezig) return;
        c.van ||= oefenen() ? null : post();
        const via = c.van;
        if (!via) {
            zeg(c, "Mail is not connected yet. Try again in a moment.");
            return;
        }
        const naar = {};
        const velden = new Map();
        for (const v of [vAan, vCc, vBcc]) {
            // De postbus laat een kapot adres stil weg. Dan krijgt iemand niets en weet jij van niets, dus dat zeggen we eerst.
            const delen = c[v.veld].split(/[,;]/).map((d) => d.trim()).filter(Boolean);
            const mis = delen.find((d) => !bare(d));
            if (mis) return void zeg(c, `"${mis.slice(0, 80)}" is not a mail address. It should look like name@bucky.net.`, v);
            const lang = delen.find((d) => bare(d).length > 190);
            if (lang) return void zeg(c, `"${lang.slice(0, 40)}…" is too long for a mail address.`, v);
            naar[v.veld] = delen.map(bare);
            naar[v.veld].forEach((a) => velden.has(a.toLowerCase()) || velden.set(a.toLowerCase(), v));
        }
        if (!velden.size) return void zeg(c, "Who is it for? Fill in at least one address.", vAan);
        const lengte = bytes(c.body);
        if (lengte > MAX_TEKST) return void zeg(c, `This text is ${grootte(lengte)}. One mail can be ${MAX_TEKST / 1024} KB. Shorten it, or attach it as a file.`);
        zeg(c, "");
        c.bezig = true;
        bStuur.setAttribute("aria-busy", "true");
        const r = await via.submit({ ...naar, subject: c.subject.trim() || "(no subject)", body: c.body, attachments: c.bijlagen, replyTo: c.replyTo });
        c.bezig = false;
        if (inBeeld(c)) bStuur.removeAttribute("aria-busy");
        if (!r.ok) {
            // Zonder antwoord is het niet te zeggen: het kan net wel verstuurd zijn. Twee keer sturen is erger dan even kijken.
            // Bij een 5xx staat er in het antwoord iets voor een programmeur; alleen de 503 van een uitgezet onderdeel is een zin voor mensen.
            const reden = String(r.error || "");
            const over = [...velden].find(([a]) => reden.toLowerCase().includes(a));
            return void zeg(c, r.status === 0 ? "Bucky did not answer. It may have gone out after all, so check Sent before you send it again."
                : r.status === 429 ? "Not sent. That is a lot of mail in a short time. Wait a minute, then send it again."
                    : r.status >= 500 && r.status !== 503 ? "Not sent. Bucky could not store your message. Try again in a moment."
                        : `Not sent. ${/^\S+@/.test(reden) ? reden : reden.charAt(0).toUpperCase() + reden.slice(1)}`.replace(/\.?$/, "."), over && over[1]);
        }
        const zag = inBeeld(c);
        kladjes.splice(kladjes.indexOf(c), 1);
        meld(`Sent to ${velden.size > 3 ? `${velden.size} people` : Object.values(naar).flat().join(", ")}.`);
        veranderd();
        if (zag) verstuurd(r.messageId, via);
    }

    return {
        nieuw,
        open,
        focus,
        /** Staat het formulier er, met dit kladje of met welk dan ook? */
        inBeeld: (c = nu) => inBeeld(c),
        /** De kladjes van de postbus in beeld waar echt iets in staat, het laatste bovenaan. */
        lijst: () => kladjes.filter((c) => c.oefen === oefenen() && telt(c)).sort((a, b) => b.op - a.op),
        /** Mail gaat dicht. Wat er nog aan echte post ligt komt terug; oefenpost gaat weg met zijn postbus. */
        sluit() {
            dicht = true;
            for (const c of kladjes.filter((x) => x.oefen)) kladjes.splice(kladjes.indexOf(c), 1);
            ruimOp();
            return kladjes.slice();
        }
    };
}
