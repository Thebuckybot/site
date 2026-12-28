/**
 * Wat Mail met tekst doet (vm/shell/mail/tekst.js): wie een antwoord krijgt, en wat er in een antwoord en in een doorgestuurd
 * bericht staat. 27 december 2026.
 *
 * Usage: node mail_tekst_sim.mjs
 */
import { MAX_TEKST, afzender, antwoord, antwoordAan, bytes, doorsturen, initialen, kopje, kort, lijktOpBucky } from "../shell/mail/tekst.js";
import { createMailState, renderMailApp } from "../apps/MailApp.js";

let checks = 0;
const failures = [];
function same(a, b, what) {
    checks += 1;
    if (JSON.stringify(a) !== JSON.stringify(b)) failures.push(`${what}\n    is    ${JSON.stringify(a)}\n    wants ${JSON.stringify(b)}`);
}
const ik = "me@bucky.net";
const mail = (meer = {}) => ({ id: 7, box: "inbox", from: "nova@bucky.net", fromDisplay: "nova", to: [ik], cc: [], bcc: [], subject: "Hi", body: "One\nTwo", createdAt: new Date(2026, 11, 26, 14, 5).getTime(), system: false, ...meer });
const wie = (m, eigen = ik) => { const { een, allen } = antwoordAan(m, eigen); return [een && [...een.to, "|", ...een.cc].join(" "), allen && [...allen.to, "|", ...allen.cc].join(" ")]; };

// Wie krijgt het.
same(wie(mail()), ["nova@bucky.net |", null], "one sender, one reader");
same(wie(mail({ to: [ik, "b@bucky.net"], cc: ["c@bucky.net", "ME@bucky.net"] })), ["nova@bucky.net |", "nova@bucky.net b@bucky.net | c@bucky.net"], "everybody, without yourself");
same(wie(mail({ to: ["Nova@bucky.net", ik], cc: ["nova@bucky.net"] })), ["nova@bucky.net |", null], "somebody who is on it twice gets it once");
same(wie(mail({ to: ["b@bucky.net"], cc: ["c@bucky.net"] })), ["nova@bucky.net |", null], "a Bcc does not get Reply all: it would tell the others");
same(wie(mail({ to: [ik, "security@bucky.net", "deleted-user@bucky.net", "kapot"], cc: [] })), ["nova@bucky.net |", null], "nobody reads those");
same(wie(mail({ from: "security@bucky.net", system: true })), [null, null], "Bucky itself");
same(wie(mail({ from: "alerts@bucky.net", system: true, to: [ik, "b@bucky.net"] })), [null, null], "Bucky under another address");
same(wie(mail({ from: "deleted-user@bucky.net" })), [null, null], "an account that is gone");
same([mail({ to: undefined, cc: undefined }), mail({ to: undefined, cc: undefined, from: "deleted-user@bucky.net" })].map((m) => wie(m)), [["nova@bucky.net |", null], [null, null]], "a row in the list, which does not say who else got it");
same(wie(mail({ box: "sent", from: ik, to: ["a@bucky.net"], cc: ["c@bucky.net"], bcc: ["geheim@bucky.net"] })), ["a@bucky.net |", "a@bucky.net | c@bucky.net"], "your own mail goes to who got it, and never to a Bcc");
same(wie(mail({ box: "sent", from: ik, to: [], bcc: ["geheim@bucky.net"] })), [null, null], "only a Bcc: nobody to answer");
same(wie(mail({ from: ik, fromDisplay: "me" })), ["me@bucky.net |", null], "a mail to yourself");
same(wie(mail({ from: "intel@shadownet.mail" })), ["intel@shadownet.mail |", null], "practice mail has other hosts");

// Wat erin staat.
const a = antwoord(mail(), ik, false);
same([a.to, a.cc, a.subject, a.replyTo, a.body], [["nova@bucky.net"], [], "Re: Hi", 7, "\n\nOn 26 December 2026 at 14:05, nova <nova@bucky.net> wrote:\n> One\n> Two\n"], "a reply");
same(antwoord(mail({ subject: "RE: Hi", body: "> One\nTwo\n\n" }), ik, false).body.split("wrote:\n")[1], ">> One\n> Two\n", "quoting a quote");
same([antwoord(mail({ subject: "re: Hi" }), ik).subject, antwoord(mail({ subject: "" }), ik).subject, doorsturen(mail({ subject: "Re: Hi" })).subject], ["re: Hi", "Re: (no subject)", "Fwd: Re: Hi"], "subjects");
same([...antwoord(mail({ subject: "😀".repeat(255) }), ik).subject].length, 255, "the longest subject");
const d = doorsturen(mail({ to: [ik, "b@bucky.net"], cc: ["c@bucky.net"], bcc: ["geheim@bucky.net"] }));
same([d.to, d.replyTo, d.body], [[], undefined, "\n\nForwarded message\nFrom: nova <nova@bucky.net>\nDate: 26 December 2026 at 14:05\nSubject: Hi\nTo: me@bucky.net, b@bucky.net\nCc: c@bucky.net\n\nOne\nTwo"], "a forwarded message, without who got a Bcc");
// Een lange mail past er met ruimte over in, en geen letter wordt doormidden gesneden.
for (const teken of ["a", "é", "€", "😀", "\n", "> a\n"]) {
    const lang = mail({ body: teken.repeat(Math.floor(MAX_TEKST / bytes(teken))) });
    const [r, f] = [antwoord(lang, ik).body, doorsturen(lang).body];
    same([bytes(f) < MAX_TEKST - 8000, bytes(r) < MAX_TEKST * 1.6, /\uFFFD/.test(r + f), f.endsWith("[The rest did not fit.]")], [true, true, false, true], `long text of ${JSON.stringify(teken)}`);
}
same(bytes(antwoord(mail({ body: "a".repeat(MAX_TEKST) }), ik).body) < 70 * 1024, true, "room for an answer to a long mail");

// Namen en dagen.
same(["nova", "Bucky Security", "_.robin___@bucky.net", "42", "", "...", "żółw", "李小龙"].map(initialen), ["NO", "BS", "RO", "42", "?", "?", "ŻÓ", "李小"], "initials");
same([afzender(mail()), afzender(mail({ fromDisplay: "nova@bucky.net" }))], ["nova <nova@bucky.net>", "nova@bucky.net"], "sender");
same([["bucky_support", "x@bucky.net", false], ["security-player", "security-player@bucky.net", false], ["nova", "nova@bucky.net", false], ["Bucky", "bucky@bucky.net", true]].map(([fromDisplay, from, system]) => lijktOpBucky({ fromDisplay, from, system })), [true, true, false, false], "who looks like Bucky");
const nu = new Date(2026, 11, 27, 0, 30).getTime();
const dag = (...d2) => new Date(...d2).getTime();
same([dag(2026, 11, 27, 0, 5), dag(2026, 11, 26, 23, 59), dag(2026, 11, 25, 23, 59), dag(2026, 0, 3), dag(2025, 11, 31), dag(2026, 11, 28)].map((ms) => [kopje(ms, nu), kort(ms, nu)]),
    [["Today", "00:05"], ["Yesterday", "23:59"], ["December", "25 Dec"], ["January", "3 Jan"], ["December 2025", "31 Dec 2025"], ["Today", "00:00"]], "days");

// De VM in de arcade: het voorbeeld in het veld To mag geen adres noemen dat de server weigert (alleen @bucky.net, review K4).
const nep = { counts: () => ({ inboxUnread: 0, inboxTotal: 0, sentTotal: 0 }), _storage: { totals: () => ({ messages: 0 }), getMessageMeta: () => null }, identity: () => ik, getInbox: () => [], getSent: () => [], online: () => false };
const opstellen = renderMailApp({ services: { mail: nep } }, { appState: { ...createMailState(), composing: true } });
const voorbeeld = opstellen.match(/data-mail-input="to"[^>]*placeholder="([^"]*)"/);
same(Boolean(voorbeeld), true, "the arcade compose field has an example");
same((voorbeeld ? voorbeeld[1].match(/[^\s,]+@[^\s,]+/g) || [] : []).filter((a) => !a.endsWith("@bucky.net")), [], "no example that the server refuses");

for (const f of failures) console.log(`FAIL ${f}`);
console.log(`mail_tekst_sim: ${checks} checks, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
