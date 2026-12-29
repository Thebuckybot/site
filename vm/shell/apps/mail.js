/**
 * Mail: lezen, schrijven, antwoorden, zoeken en weggooien op het netwerk van Bucky.
 *
 * De app bewaart zelf niets. Alles komt uit vm/core/mail/mailService.js, dezelfde postbus waar een script `mail` uit leest, en die
 * praat met de server. Hier staan de mappen, de lijst en het zoeken; het bericht staat in mail/lezen.js en het formulier in
 * mail/schrijven.js. Alleen de lijst loopt elke minuut mee, dus er verdwijnt nooit iets onder je handen terwijl je leest of typt.
 */
import { createEventBus } from "../../core/eventBus.js";
import { fromUsername } from "../../core/mail/mailAddress.js";
import { createMailService } from "../../core/mail/mailService.js";
import { h, menuBij } from "../dom.js";
import { vraagZeker } from "../files/kiezer.js";
import { icoon } from "../icons.js";
import { maakLezer, vakje } from "../mail/lezen.js";
import { maakSchrijver } from "../mail/schrijven.js";
import { antwoord, antwoordAan, doorsturen, kopje, kort, uur } from "../mail/tekst.js";

const VERVERS_MS = 60000;
/** Zoveel berichten haalt de app per keer. Meer geeft de server niet. */
const BLAD = 25;
/** Zo lang na de laatste letter gaat het zoeken van start. */
const TYP_MS = 400;
const NAAM = { inbox: "Inbox", sent: "Sent", drafts: "Drafts", deleted: "Deleted" };
const BEELD = { inbox: "inbox", sent: "send", drafts: "draft", deleted: "trash" };
const stil = { preventScroll: true };

export function maak(ctx) {
    const { fs, fly, bus, diensten, meld } = ctx;
    /** De postbus in beeld: die van de server, of de voorbeeldpost. */
    let post = null;
    let voorbeeld = null;
    let bak = "inbox";
    /** De rij die open staat, als "inbox:12", en de map waar je hem uit opende. Een mail aan jezelf staat in Deleted soms twee keer. */
    let gekozen = null;
    let uitMap = "inbox";
    /** Hoe het met de lijst staat: "laden", "goed" of "fout". `laatst` is de laatste keer dat het lukte. */
    let stand = "laden";
    let laatst = 0;
    /** De laatste poging, ook als die mislukte: anders vraagt de klok onderaan het elke vijf seconden opnieuw. */
    let poging = 0;
    let bezig = false;
    let weg = false;
    /** Is Deleted al eens opgehaald? */
    let bakGehaald = false;
    /** Wat er gezocht is: { q, rijen, next, stand, fout }, of null. */
    let zoek = null;
    let zoekNr = 0;
    let typt = 0;
    let getekend = "";
    let zijkant = "";

    const oefenen = () => Boolean(post) && post === voorbeeld;
    const nummer = (m) => m.id ?? m.messageId;
    const sleutel = (m) => `${m.box}:${nummer(m)}`;
    const bron = (m) => ({ messageId: m.id, box: m.box });
    const icoonknop = (naam, ic, doe) => h("button", { type: "button", class: "os-icoonknop", "aria-label": naam, title: naam, onclick: doe }, icoon(ic));
    const knop = (tekst, doe, klasse = "os-knop") => h("button", { type: "button", class: klasse, text: tekst, onclick: doe });

    /* ---------- vaste delen ---------- */
    const bNieuw = h("button", { type: "button", class: "os-knop os-mail-nieuw", onclick: () => schrijf() }, icoon("plus"), h("span", { text: "New message" }));
    const mappen = h("div", { class: "os-mail-keus" });
    const zij = h("nav", { class: "os-mail-zij", "aria-label": "Mailboxes" }, bNieuw, mappen);
    const ik = h("p", { class: "os-mail-ik" });
    const bVoorbeeld = h("button", { type: "button", class: "os-mail-voorbeeld", onclick: () => wissel(!oefenen()) });
    const kop = h("h3", { class: "os-lezer" });
    const veld = h("input", { type: "search", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: "200", enterkeyhint: "search" });
    const bWis = icoonknop("Clear search", "close", () => { wisZoek(); veld.focus(stil); });
    const bVers = icoonknop("Refresh", "reload", () => ververs());
    const bLeeg = icoonknop("Empty Deleted", "trash", leegBak);
    const balk = h("div", { class: "os-mail-balk" }, h("div", { class: "os-zoek", role: "search" }, icoon("search"), veld, bWis), bLeeg, bVers);
    const let_op = h("div", { class: "os-mail-let-op", hidden: true });
    const lijst = h("div", { class: "os-mail-rijen" });
    const voet = h("p", { class: "os-mail-voet" });

    const lezer = maakLezer(ctx, { terug, antwoord: beantwoord, doorsturen: stuurDoor, ongelezen: maakOngelezen, verwijder, herstel, voorgoed });
    const schrijver = maakSchrijver(ctx, lezer, {
        post: () => post,
        oefenen,
        terug,
        klaar(c) {
            // Terug naar waar je op antwoordde, of naar de lijst.
            if (c.bron && c.oefen === oefenen()) open(c.bron);
            else {
                lezer.leeg();
                terug();
            }
            tekenLijst();
        },
        verstuurd(id, via) {
            if (weg || post !== via) return;
            wisZoek(false);
            bak = "sent";
            open({ messageId: id, box: "sent" });
            tekenLijst();
        },
        veranderd() {
            if (weg) return;
            if (bak === "drafts") tekenLijst();
            else tekenZij();
        }
    });
    const el = h("div", { class: "os-mail" }, zij, h("section", { class: "os-mail-lijst", "aria-label": "Messages" }, kop, balk, let_op, lijst, voet), lezer.el, h("div", { class: "os-mail-onder" }, ik, bVoorbeeld));
    /** Op een smal venster is er een vlak tegelijk: de lijst, of het bericht. */
    const toon = (vlak) => { el.dataset.vlak = vlak; };

    /* ---------- mappen en lijst ---------- */
    function tekenZij() {
        const n = post ? post.counts() : { inboxUnread: 0 };
        const tel = { inbox: n.inboxUnread, drafts: schrijver.lijst().length };
        const er = ["inbox", "sent", (tel.drafts > 0 || bak === "drafts") && "drafts", post && post.canDelete() && "deleted"].filter(Boolean);
        const adres = post ? post.identity() : fromUsername(ctx.user.username);
        const straks = JSON.stringify([er, tel, bak, oefenen(), adres]);
        if (straks === zijkant) return;
        zijkant = straks;
        const had = mappen.contains(document.activeElement) && document.activeElement.dataset.bak;
        mappen.replaceChildren(...er.map((b) => h("button", { type: "button", "data-bak": b, "aria-current": b === bak ? "true" : null, onclick: () => kiesBak(b) },
            icoon(BEELD[b]), h("span", { text: NAAM[b] }), tel[b] > 0 && h("span", { class: `os-mail-tel${b === "drafts" ? " is-stil" : ""}`, text: String(tel[b]) }, b === "inbox" && h("span", { class: "os-lezer", text: " unread" })))));
        if (had) mappen.querySelector(`[data-bak="${had}"]`)?.focus(stil);
        ik.replaceChildren(h("span", { text: "Your address" }), " ", h("strong", { text: adres, title: adres }));
        bVoorbeeld.textContent = oefenen() ? "Back to my mail" : "Sample mail";
        ctx.titel("Mail", oefenen() ? "Sample mail" : n.inboxUnread ? `${n.inboxUnread} unread` : "");
    }

    /** Het moment waar de lijst op staat. */
    const moment = (m) => (bak === "deleted" ? m.deletedAt : m.createdAt);
    function rij(m) {
        const onderwerp = m.subject || "(no subject)";
        const naar = m.box === "sent" ? [...m.to, ...m.cc, ...m.bcc] : [];
        // Een server van voor deze versie zegt bij verzonden mail niet aan wie; dan staat het onderwerp voorop.
        const wie = m.box !== "sent" ? m.fromDisplay || m.from : naar.length ? `To ${naar.join(", ")}` : onderwerp;
        return h("li", {}, h("button", { type: "button", class: `os-mail-rij${m.isRead ? "" : " is-nieuw"}`, "data-id": sleutel(m), "aria-current": sleutel(m) === gekozen ? "true" : null, onclick: () => open(m) },
            vakje(m.box === "sent" && !naar.length ? { box: "inbox", fromDisplay: onderwerp } : m),
            !m.isRead && h("span", { class: "os-lezer", text: "Unread. " }), m.system && h("span", { class: "os-lezer", text: "From Bucky. " }), h("span", { class: "os-mail-wie", text: wie }), " ",
            h("time", { text: kort(moment(m)) }), " ",
            wie !== onderwerp && h("span", { class: "os-mail-over", text: onderwerp }), " ",
            m.hasAttachments && h("span", { class: "os-mail-clip" }, icoon("attach"), h("span", { class: "os-lezer", text: `${m.attachmentCount} attached. ` })),
            h("span", { class: "os-mail-begin", text: m.preview })));
    }
    function kladRij(c, i) {
        const naar = [c.to, c.cc, c.bcc].filter((x) => x.trim()).join(", ");
        return h("li", {}, h("button", { type: "button", class: "os-mail-rij", "data-id": `drafts:${i}`, "aria-current": schrijver.inBeeld(c) ? "true" : null, onclick: () => schrijf(c) },
            vakje({ box: "inbox", fromDisplay: naar || "?" }), h("span", { class: "os-mail-wie", text: naar ? `To ${naar}` : "Nobody yet" }), " ", h("time", { text: kort(c.op) }), " ",
            h("span", { class: "os-mail-over", text: c.subject || "(no subject)" }), " ", h("span", { class: "os-mail-begin", text: c.body.trim().split("\n")[0] })));
    }

    /** Wat er staat als er geen rijen zijn. */
    function leeg() {
        if (zoek) {
            return zoek.stand === "bezig" ? h("p", { class: "os-stiltekst", text: "Searching…" }) : zoek.stand === "fout" ? [h("p", { text: zoek.fout }), knop("Try again", () => zoekNu())]
                : zoek.next ? [h("p", { text: "Nothing in your newest mail." }), knop("Search older mail", () => zoekNu(true))]
                    : [h("p", { text: `Nothing in ${NAAM[bak]} matches that.` }), h("p", { class: "os-stiltekst", text: "Search looks at names, subjects, text and file names, and finds mail that has every word." })];
        }
        if (bak === "drafts") return [h("p", { text: "No drafts." }), h("p", { class: "os-stiltekst", text: "A message you start and do not send waits here." })];
        if (stand === "fout" && !oefenen()) return [icoon("warn"), h("p", { text: "Bucky did not answer, so there is no mail to show." }), knop("Try again", () => ververs()), knop("Open the sample mail", () => wissel(true), "os-stil")];
        if (!oefenen() && (stand === "laden" || (bak === "deleted" && !bakGehaald))) return h("p", { class: "os-stiltekst", text: "Fetching your mail…" });
        const [zin, erbij] = { inbox: ["Your inbox is empty.", "Peace, at last."], sent: ["You have not sent anything yet.", "They might be waiting."], deleted: ["Nothing here.", `What you delete stays here for ${post.keepDays()} days, in case you change your mind.`] }[bak];
        return [h("p", { text: zin }), h("p", { class: "os-stiltekst", text: erbij })];
    }
    const inhoud = () => (zoek ? zoek.rijen : !post ? [] : bak === "inbox" ? post.getInbox(0) : bak === "sent" ? post.getSent(0) : bak === "deleted" ? post.getDeleted() : []);

    function tekenLijst() {
        tekenZij();
        const klad = bak === "drafts";
        const rijen = klad ? schrijver.lijst() : inhoud();
        const oud = !oefenen() && stand === "fout" && !klad && !zoek && rijen.length > 0;
        const meer = zoek ? Boolean(zoek.next) && "Search older mail" : !klad && Boolean(post) && post.hasMore(bak) && "Show older mail";
        kop.textContent = zoek ? `Found in ${NAAM[bak]}` : NAAM[bak];
        veld.setAttribute("aria-label", `Search ${NAAM[bak]}`);
        veld.placeholder = `Search ${NAAM[bak]}`;
        balk.hidden = klad;
        bWis.hidden = !veld.value;
        bVers.hidden = oefenen();
        bLeeg.hidden = bak !== "deleted" || Boolean(zoek) || !rijen.length;
        voet.textContent = klad ? "Drafts stay here until you close this tab." : zoek ? (zoek.stand === "goed" && rijen.length ? `${rijen.length} found.` : "")
            : bak === "deleted" ? (rijen.length ? `Mail stays here for ${post.keepDays()} days.` : "") : !oefenen() && laatst ? `Checked at ${uur(laatst)}.` : "";
        voet.hidden = !voet.textContent;

        // Is er niets anders, dan blijft de lijst staan: een rij die vervangen wordt terwijl je hem aanklikt, doet niets.
        const straks = JSON.stringify([bak, gekozen, oud && laatst, meer, !rijen.length && [stand, bakGehaald, zoek], new Date().toDateString(), oefenen(),
            rijen.map((m) => (klad ? [m.to, m.cc, m.bcc, m.subject, m.body.slice(0, 200), kort(m.op), schrijver.inBeeld(m)] : [sleutel(m), m.isRead, m.deletedAt]))]);
        if (straks === getekend) return;
        getekend = straks;
        const had = lijst.contains(document.activeElement) && document.activeElement.dataset.id;
        if (!rijen.length) lijst.replaceChildren(h("div", { class: "os-midden" }, leeg()));
        else if (klad) lijst.replaceChildren(h("ul", { "aria-label": "Drafts" }, rijen.map(kladRij)));
        else {
            const groepen = new Map();
            for (const m of rijen) groepen.set(kopje(moment(m)), [...(groepen.get(kopje(moment(m))) || []), m]);
            const boven = (dag) => (bak !== "deleted" ? dag : dag === "Today" || dag === "Yesterday" ? `Deleted ${dag.toLowerCase()}` : `Deleted in ${dag}`);
            lijst.replaceChildren(...[...groepen].flatMap(([dag, van]) => [h("h4", { text: boven(dag) }), h("ul", {}, van.map(rij))]), ...(meer ? [knop(meer, () => (zoek ? zoekNu(true) : haalMeer()), "os-knop os-mail-meer")] : []));
        }
        let_op.hidden = !(oud || oefenen());
        let_op.replaceChildren(...(let_op.hidden ? [] : oud ? [h("p", { text: `Could not refresh. This is how it was at ${uur(laatst)}.` }), knop("Try again", () => ververs())]
            : [h("p", { text: "Practice mail. Nothing you do here leaves this tab." })]));
        if (had) lijst.querySelector(`[data-id="${had}"]`)?.focus(stil);
    }

    const alleRijen = () => [...lijst.querySelectorAll(".os-mail-rij")];
    const vanRij = (b) => inhoud().find((m) => sleutel(m) === b.dataset.id);
    lijst.addEventListener("keydown", (e) => {
        const rijen = alleRijen();
        const i = rijen.indexOf(document.activeElement);
        if (i < 0) return;
        const m = vanRij(rijen[i]);
        if (e.key === "Delete" && m) {
            e.preventDefault();
            if (bak === "deleted") voorgoed(m);
            else if (post.canDelete()) verwijder(m);
            return;
        }
        const naar = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rijen.length - 1 }[e.key];
        if (naar === undefined || !rijen[naar]) return;
        e.preventDefault();
        rijen[naar].focus();
    });
    menuBij(lijst, (e) => {
        const opener = e.target.closest(".os-mail-rij");
        const m = opener && vanRij(opener);
        if (!m) return;
        const na = (doe) => async () => {
            const heel = await open(m);
            if (heel) doe(heel);
        };
        const inBak = bak === "deleted";
        fly.menu([{ naam: "Open", icoon: "mail", doe: () => open(m) },
            !inBak && { naam: "Reply", icoon: "reply", uit: !antwoordAan(m, post.identity()).een, doe: na((x) => beantwoord(x, false)) },
            !inBak && { naam: "Forward", icoon: "doorsturen", doe: na(stuurDoor) },
            !inBak && m.box === "inbox" && m.isRead && { naam: "Mark as unread", icoon: "mail", doe: () => maakOngelezen(m) },
            ...(inBak ? [{ naam: "Restore", icoon: "undo", doe: () => herstel(m) }, null, { naam: "Delete forever", icoon: "trash", doe: () => voorgoed(m) }]
                : post.canDelete() ? [null, { naam: "Delete", icoon: "trash", doe: () => verwijder(m) }] : [])
        ].filter((x) => x !== false), { bij: e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : opener, opener, label: m.subject || "Message" });
    });

    /** Naar de lijst, op de rij waar je was. */
    function terug() {
        toon("lijst");
        (lijst.querySelector(`[data-id="${gekozen}"]`) || alleRijen()[0] || bNieuw).focus(stil);
    }
    lezer.el.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.target.closest("form")) return;
        e.stopPropagation();
        terug();
    });

    function kiesBak(b) {
        if (b !== bak) {
            lijst.scrollTop = 0;
            // Een bericht hoort bij zijn map. Wat je schrijft blijft staan, dan kun je intussen iets opzoeken.
            if (!schrijver.inBeeld()) {
                gekozen = null;
                lezer.leeg();
            }
        }
        bak = b;
        wisZoek(false);
        toon("lijst");
        tekenLijst();
        mappen.querySelector(`[data-bak="${b}"]`)?.focus(stil);
        if (b === "deleted") ververs();
    }

    /** Vraag de server wat er is. Lukt het niet, dan blijft staan wat er stond, en dat staat erbij. */
    async function ververs() {
        if (bezig || oefenen()) return;
        bezig = true;
        bVers.setAttribute("aria-busy", "true");
        const metBak = bak === "deleted";
        let goed = false;
        try {
            const dienst = await diensten.mail();
            const r = await dienst.hydrate({ limit: BLAD, deleted: metBak });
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
        if (goed && metBak) bakGehaald = true;
        if (bak === "deleted" && !post?.canDelete()) bak = "inbox";
        tekenLijst();
        // Intussen koos je Deleted, en die zat er deze keer niet bij.
        if (goed && bak === "deleted" && !metBak) ververs();
    }

    async function haalMeer() {
        const via = post;
        const aantal = alleRijen().length;
        const b = lijst.querySelector(".os-mail-meer");
        b.setAttribute("aria-busy", "true");
        const r = await via.loadMore(bak);
        if (weg || post !== via) return;
        b.removeAttribute("aria-busy");
        if (!r.ok) meld("Bucky did not answer. Try that again in a moment.");
        else (alleRijen()[aantal] || alleRijen()[aantal - 1])?.focus(stil);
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
        wisZoek(false);
        lezer.leeg();
        toon("lijst");
        tekenLijst();
        bVoorbeeld.focus(stil);
        if (!naarVoorbeeld) await ververs();
    }

    /* ---------- zoeken ---------- */
    function wisZoek(teken = true) {
        clearTimeout(typt);
        zoekNr += 1;
        zoek = null;
        veld.value = "";
        lijst.removeAttribute("aria-busy");
        if (teken) tekenLijst();
    }
    /** Zoek wat er in het veld staat, of verder waar het bleef. Een antwoord op een oudere vraag telt niet meer. */
    async function zoekNu(verder = false) {
        clearTimeout(typt);
        const was = zoek || { rijen: [] };
        const q = verder ? was.q : veld.value.trim();
        if (!q || !post) return void wisZoek();
        const nr = zoekNr += 1;
        zoek = { q, rijen: was.rijen, next: null, stand: "bezig" };
        tekenLijst();
        lijst.setAttribute("aria-busy", "true");
        const r = await post.search(bak, q, verder ? was.next : undefined);
        if (weg || nr !== zoekNr) return;
        lijst.removeAttribute("aria-busy");
        if (r.ok) {
            zoek = { q, rijen: r.messages, next: r.next, stand: "goed" };
            tekenLijst();
            ctx.zeg(r.messages.length ? `${r.messages.length} found` : "Nothing found");
            if (verder) (alleRijen()[was.rijen.length] || lijst.querySelector(".os-mail-meer, .os-midden button") || veld).focus(stil);
            return;
        }
        const zin = r.status === 429 ? "That is a lot of searching in a short time. Wait a minute, then try again." : r.status === 400 && r.error ? `${r.error.charAt(0).toUpperCase()}${r.error.slice(1).replace(/\.?$/, ".")}` : "Bucky did not answer. Try that again in a moment.";
        zoek = verder && was.rijen.length ? was : { q, rijen: [], next: null, stand: "fout", fout: zin };
        if (zoek === was) meld(zin);
        tekenLijst();
    }
    veld.addEventListener("input", () => {
        bWis.hidden = !veld.value;
        clearTimeout(typt);
        const q = veld.value.trim();
        if (!q) wisZoek();
        else if (q.length > 1) typt = setTimeout(() => zoekNu(), TYP_MS);
    });
    veld.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
            e.preventDefault();
            zoekNu();
        } else if (e.key === "Escape" && veld.value) {
            e.stopPropagation();
            wisZoek();
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            alleRijen()[0]?.focus();
        }
    });
    el.addEventListener("keydown", (e) => {
        if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || bak === "drafts" || e.target.closest("input, textarea")) return;
        e.preventDefault();
        toon("lijst");
        veld.focus();
    });

    /* ---------- een bericht ---------- */
    /** Open een bericht. Geeft het terug, of null als het niet opende of je intussen iets anders deed. */
    async function open({ messageId, box }) {
        const kies = `${box}:${messageId}`;
        const van = post;
        const map = bak;
        gekozen = kies;
        uitMap = map;
        toon("lees");
        lezer.laadt(NAAM[map]);
        tekenLijst();
        const m = await van.openRemote(messageId);
        if (weg || gekozen !== kies || post !== van || schrijver.inBeeld()) return null;
        if (!m) {
            lezer.mislukt(NAAM[map], () => open({ messageId, box }));
            return null;
        }
        const heel = { ...m, box };
        lezer.toon(heel, map, NAAM[map], van);
        return heel;
    }

    function schrijf(c) {
        gekozen = null;
        toon("lees");
        if (c) schrijver.open(c);
        else schrijver.nieuw();
        tekenLijst();
    }
    function beantwoord(m, allen) {
        if (antwoordAan(m, post.identity()).een) schrijver.nieuw(allen ? "allen" : "antwoord", antwoord(m, post.identity(), allen), bron(m));
    }

    /** De bijlagen gaan mee: je mag ze lezen, dus je mag ze doorgeven. Wat er niet kwam staat in het formulier. */
    async function stuurDoor(m) {
        const van = post;
        const kies = gekozen;
        const heel = await Promise.all(m.attachments.map((a) => van.getAttachmentRemote(a.id).catch(() => null)));
        if (weg || post !== van || gekozen !== kies || schrijver.inBeeld()) return;
        const mist = m.attachments.filter((_, i) => !heel[i]).map((a) => a.filename);
        schrijver.nieuw("door", {
            ...doorsturen(m),
            bijlagen: heel.filter(Boolean).map((a) => ({ filename: a.filename, mime: a.mime || "text/plain", content: a.content || "" })),
            fout: mist.length ? `Bucky did not send ${mist.join(", ")} along. Discard this and forward it again, or send it without.` : ""
        }, bron(m));
    }

    async function maakOngelezen(m) {
        if (await post.markUnreadRemote(nummer(m))) terug();
        else meld("Bucky did not answer. The message is still marked as read.");
    }

    /* ---------- weggooien en terughalen ---------- */
    /** Waarom het niet lukte. `anders` is voor als er niemand antwoordde. */
    const waarom = (r, anders) => (r.status === 404 ? "That mail was already gone." : r.status === 503 && r.error ? r.error : r.status === 429 ? "That is a lot in a short time. Wait a minute, then try again." : anders);

    /** Haal een bericht uit de lijst waar het in staat. Daarna sta je op de rij die op zijn plek kwam. */
    async function haalWeg(m, hoe) {
        const id = sleutel(m);
        const plek = alleRijen().findIndex((b) => b.dataset.id === id);
        // Safari geeft een knop waar je op klikt geen focus: die gaat naar het venster eromheen, of naar de pagina.
        const hier = document.activeElement.contains(el) || el.contains(document.activeElement);
        const r = await post.moveCopy(hoe, nummer(m), m.box);
        if (weg || (!r.ok && r.status !== 404)) return r;
        if (zoek) zoek.rijen = zoek.rijen.filter((x) => sleutel(x) !== id);
        if (gekozen === id && !schrijver.inBeeld()) {
            gekozen = null;
            lezer.leeg();
            toon("lijst");
        }
        tekenLijst();
        const rijen = alleRijen();
        if (hier) (rijen[Math.min(Math.max(plek, 0), rijen.length - 1)] || bNieuw).focus(stil);
        return r;
    }
    async function verwijder(m) {
        const via = post;
        const r = await haalWeg(m, "delete");
        if (!r.ok) return void meld(waarom(r, "Bucky did not answer. The mail is still there."));
        meld("Moved to Deleted.", { naam: "Undo", doe: async () => {
            // Je staat waar je stond; alleen de rij komt terug.
            const t = await via.moveCopy("restore", nummer(m), m.box);
            if (!t.ok) meld(waarom(t, "Bucky did not answer. The mail is still in Deleted."));
            else if (!weg && zoek) zoekNu();
        } });
    }
    async function herstel(m) {
        const r = await haalWeg(m, "restore");
        meld(r.ok ? `Moved back to ${NAAM[m.box]}.` : waarom(r, "Bucky did not answer. The mail is still in Deleted."));
    }
    function voorgoed(m) {
        vraagZeker(ctx, { kop: "Delete forever?", tekst: `"${(m.subject || "(no subject)").slice(0, 120)}" goes for good. Anyone else who has this mail keeps it.`, ja: "Delete forever", opener: document.activeElement, doe: async () => {
            const r = await haalWeg(m, "erase");
            meld(r.ok ? "Deleted forever." : waarom(r, "Bucky did not answer. The mail is still in Deleted."));
        } });
    }
    function leegBak() {
        vraagZeker(ctx, { kop: "Empty Deleted?", tekst: "Everything in Deleted goes for good. Anyone else who has those mails keeps them.", ja: "Empty Deleted", opener: bLeeg, doe: async () => {
            const r = await post.emptyDeleted();
            if (!r.ok) return void meld(waarom(r, "Bucky did not answer. Your mail is still in Deleted."));
            meld("Deleted is empty.");
            if (weg) return;
            if (gekozen && uitMap === "deleted" && !schrijver.inBeeld()) {
                gekozen = null;
                lezer.leeg();
                toon("lijst");
            }
            tekenLijst();
            (mappen.querySelector("[aria-current]") || bNieuw).focus(stil);
        } });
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

    /** `concept` is een begin van een ander: { to, subject, body }. `kladje` is een kladje van hier, dat terugkomt uit een melding. */
    async function vraag({ concept, kladje }) {
        if (kladje) {
            if (kladje.oefen !== oefenen()) await wissel(kladje.oefen);
            if (!weg) schrijf(kladje);
        } else if (concept) {
            gekozen = null;
            toon("lees");
            schrijver.nieuw("nieuw", concept);
            tekenLijst();
        }
    }

    toon("lijst");
    lezer.leeg();
    tekenLijst();
    ververs();
    vraag(ctx.vraag);
    return {
        el,
        vraag,
        /** De terugknop van de telefoon: van een bericht of een concept naar de lijst (het concept blijft), en dan de zoekopdracht weg. */
        terug() {
            if (el.dataset.vlak && el.dataset.vlak !== "lijst") terug();
            else if (veld.value) wisZoek();
            else return false;
            return true;
        },
        focus() {
            if (el.dataset.vlak !== "lees") (alleRijen()[0] || bNieuw).focus(stil);
            else if (schrijver.inBeeld()) schrijver.focus();
            else lezer.focus();
        },
        stop(reden) {
            weg = true;
            clearInterval(klokje);
            clearTimeout(typt);
            los.forEach((f) => f());
            const over = schrijver.sluit();
            if (reden !== "dicht" || !over.length) return;
            meld(over.length === 1 ? "Mail closed with a draft in it." : `Mail closed with ${over.length} drafts in it.`, { naam: "Reopen", doe: () => ctx.open("mail", { kladje: over[over.length - 1] }) });
        }
    };
}
