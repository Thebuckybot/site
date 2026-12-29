/**
 * The mailbox of the new Mail app against a simulated server (27 December 2026).
 *
 * The app shows a list that it fetched in pages, while mail comes in, while the player deletes and restores, and while another
 * device does the same. This checks after every step that the list is what the server would show: nothing twice, nothing missing
 * between two rows, in the same order, and with the right number of unread mails.
 *
 * Usage: node mail_sim.mjs [rounds]     A failure prints the number of the round: the same number gives the same run.
 */
import { createMailService } from "../core/mail/mailService.js";
import { fromUsername, isReserved } from "../core/mail/mailAddress.js";

let checks = 0;
const failures = [];
function check(ok, what) {
    checks += 1;
    if (!ok && failures.length < 20) failures.push(what);
}
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what}\n    is    ${JSON.stringify(a)}\n    wants ${JSON.stringify(b)}`);

function random(seed) {
    let s = seed * 2654435761 % 4294967296;
    return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
    };
}

/** What backend/api/mail.py answers, for one player. `at` counts seconds; many mails can share one. */
function server(me = "me@bucky.net") {
    const mails = [];
    let clock = 0;
    const down = new Set();
    const pad = (n) => String(n).padStart(14, "0");
    const row = (m, box, deleted) => ({ box, message_id: m.id, from_email: m.from, subject: `nr ${m.id}`, is_read: box === "sent" || m[box].read, created_at: new Date(m.at * 1000).toISOString(),
        cursor: `${pad(deleted ? m[box].deleted : m.at)}.${box === "sent" ? 1 : 0}.${m.id + (box === "inbox" ? 1000 : 0)}`, ...(deleted && { deleted_at: new Date(m[box].deleted * 1000).toISOString() }) });
    const under = (a, b) => { const [x, y] = [a, b].map((c) => c.split(".")); return x[0] !== y[0] ? x[0] < y[0] : x[1] !== y[1] ? x[1] > y[1] : Number(x[2]) < Number(y[2]); };
    function box(name) {
        const kinds = name === "deleted" ? ["inbox", "sent"] : [name];
        const rows = kinds.flatMap((k) => mails.filter((m) => m[k] && (name === "deleted" ? m[k].deleted !== null : m[k].deleted === null)).map((m) => row(m, k, name === "deleted")));
        return rows.sort((a, b) => (under(a.cursor, b.cursor) ? 1 : -1));
    }
    const unread = () => mails.filter((m) => m.inbox && m.inbox.deleted === null && !m.inbox.read).length;
    const list = (name) => async (_address, { limit = 10, before } = {}) => {
        if (down.has("all")) return { ok: false, status: 0, data: null };
        const all = box(name).filter((r) => !before || under(r.cursor, before));
        return { ok: true, status: 200, data: { available: !down.has("database"), address: me, messages: down.has("database") ? [] : all.slice(0, limit), next: !down.has("database") && all.length > limit ? all[limit - 1].cursor : null, unread: unread(), can_delete: true, keep_days: 30 } };
    };
    const copy = (id, name) => { const m = mails.find((x) => x.id === id); return m && m[name]; };
    const answer = (status, data) => ({ ok: status === 200, status, error: status === 200 ? null : "x", data });
    return {
        mails, box, unread, down,
        tick(n) { clock += n; },
        /** kind: "in", "out" or "self" (a mail to yourself has two copies). */
        mail(kind = "in") {
            const m = { id: mails.length + 1, at: clock, from: kind === "in" ? "x@bucky.net" : me, inbox: kind === "out" ? null : { read: false, deleted: null }, sent: kind === "in" ? null : { deleted: null } };
            mails.push(m);
            return m;
        },
        move(how, id, name) {
            const c = copy(id, name);
            if (!c || (how === "erase" && c.deleted === null)) return false;
            if (how === "erase") mails.find((m) => m.id === id)[name] = null;
            else c.deleted = how === "restore" ? null : c.deleted ?? clock;
            return true;
        },
        gateway() {
            return {
                hasAuthToken: () => true, fetchMailInbox: list("inbox"), fetchMailSent: list("sent"), fetchMailDeleted: list("deleted"),
                moveMail: async (id, how, name) => (down.has("all") ? { ok: false, status: 0, data: null } : this.move(how, id, name) ? answer(200, { ok: true }) : answer(404, null)),
                emptyDeletedMail: async () => { for (const m of mails) for (const k of ["inbox", "sent"]) if (m[k] && m[k].deleted !== null) m[k] = null; return answer(200, { ok: true }); },
                fetchMailMessage: async (id) => { const c = copy(id, "inbox"); if (c) c.read = true; const m = mails.find((x) => x.id === id); return m && (m.inbox || m.sent) ? answer(200, { message: { id, sender_email: m.from, subject: `nr ${id}`, body: "x", to: [me], cc: [] } }) : answer(404, null); },
                markMailRead: async (id, read) => { const c = copy(id, "inbox"); if (c) c.read = read; return answer(200, { ok: Boolean(c) }); },
                sendMail: async (payload) => { this.sent = payload; const m = this.mail("out"); return answer(200, { ok: true, message_id: m.id, recipients: 1 }); },
                searchMail: async (name, query, before) => {
                    const all = box(name).filter((r) => !before || under(r.cursor, before)), page = all.slice(0, 7);
                    return answer(200, { ok: true, messages: page.filter((r) => r.subject.includes(query)), next: all.length > 7 ? page[6].cursor : null });
                }
            };
        }
    };
}
const make = (s) => createMailService({ user: { id: "1", username: "me" }, gateway: s.gateway() });
const ids = (rows) => rows.map((m) => m.messageId);
const wants = (rows) => rows.map((r) => r.message_id);
const boxOf = (p, name) => (name === "inbox" ? p.getInbox(0) : name === "sent" ? p.getSent(0) : p.getDeleted());

/** Random steps by the player, by other people and by another device. */
async function round(seed) {
    const r = random(seed), s = server(), pick = (list) => list[Math.floor(r() * list.length)];
    for (let i = 0; i < r() * 60; i += 1) { s.tick(pick([0, 0, 1, 50])); s.mail(pick(["in", "in", "out", "self"])); }
    const p = make(s);
    const limit = pick([undefined, 3, 7, 25]);
    let open = "inbox";
    let otherDevice = false;
    const steps = [];
    await p.hydrate({ limit, deleted: true });
    for (let i = 0; i < 40; i += 1) {
        s.tick(pick([0, 0, 1, 9]));
        const step = pick(["new", "new", "many", "refresh", "refresh", "more", "more", "more", "delete", "delete", "restore", "undo", "erase", "open", "unread", "box", "empty", "other", "down"]);
        const rows = boxOf(p, open);
        const row = pick(rows);
        steps.push(`${step}${row ? ` ${open}:${row.messageId}` : ""}`);
        if (step === "new") s.mail(pick(["in", "out", "self"]));
        else if (step === "many") for (let n = 0; n < 30; n += 1) s.mail("in");
        else if (step === "refresh") { await p.hydrate({ deleted: true }); otherDevice = false; }
        else if (step === "more") await p.loadMore(open);
        else if (step === "box") open = pick(["inbox", "sent", "deleted"]);
        else if (step === "delete" && row && open !== "deleted") await p.moveCopy("delete", row.messageId, row.box);
        else if (step === "undo" && row && open !== "deleted") { await p.moveCopy("delete", row.messageId, row.box); await p.moveCopy("restore", row.messageId, row.box); }
        else if (step === "restore" && row && open === "deleted") await p.moveCopy("restore", row.messageId, row.box);
        else if (step === "erase" && row && open === "deleted") await p.moveCopy("erase", row.messageId, row.box);
        else if (step === "empty" && r() < 0.2) await p.emptyDeleted();
        else if (step === "open" && row) await p.openRemote(row.messageId);
        else if (step === "unread" && row) await p.markUnreadRemote(row.messageId);
        else if (step === "other" && s.mails.length) { const m = pick(s.mails); s.move(pick(["delete", "restore", "erase"]), m.id, pick(["inbox", "sent"])); otherDevice = true; }
        else if (step === "down") {
            s.down.add(pick(["all", "database"]));
            const before = ["inbox", "sent", "deleted"].map((b) => ids(boxOf(p, b)));
            const h = await p.hydrate({ deleted: true });
            check(!(h.ok && h.available), `round ${seed}: no server and still "ok"`);
            await p.loadMore(open);
            same(["inbox", "sent", "deleted"].map((b) => ids(boxOf(p, b))), before, `round ${seed}, step ${i}: without a server the lists stay (${steps.slice(-6)})`);
            s.down.clear();
        }
        // Between two refreshes the list may miss what is new or what another device did, but it never shows something twice.
        for (const b of ["inbox", "sent", "deleted"]) {
            const now = ids(boxOf(p, b)).map((id, n) => `${id}${boxOf(p, b)[n].box}`);
            check(new Set(now).size === now.length, `round ${seed}, step ${i}: twice in ${b} (${steps.slice(-6)})`);
        }
        if (step === "refresh" || (i === 39 && await p.hydrate({ deleted: true }))) {
            // Right after a refresh every list is exactly the top of what the server has. Only further down than the first page
            // another device can have changed something.
            for (const b of ["inbox", "sent", "deleted"]) {
                const mine = ids(boxOf(p, b)), all = wants(s.box(b));
                if (otherDevice) continue;
                const first = Math.min(limit || 10, all.length);
                same(mine.slice(0, first), all.slice(0, first), `round ${seed}, step ${i}: first page of ${b} (${steps.slice(-6)})`);
                if (!steps.some((x) => x.startsWith("other"))) same(mine, all.slice(0, mine.length), `round ${seed}, step ${i}: ${b} (${steps.slice(-8)})`);
                check(p.hasMore(b) || mine.length === all.length || steps.some((x) => x.startsWith("other")), `round ${seed}, step ${i}: ${b} says that this is all of it`);
            }
            same(p.counts().inboxUnread, s.unread(), `round ${seed}, step ${i}: unread`);
        }
    }
    // Page to the end: everything is there once.
    await p.hydrate({ deleted: true });
    for (const b of ["inbox", "sent", "deleted"]) {
        for (let n = 0; p.hasMore(b) && n < 200; n += 1) await p.loadMore(b);
        if (!steps.some((x) => x.startsWith("other"))) same(ids(boxOf(p, b)), wants(s.box(b)), `round ${seed}: all of ${b} (${steps.slice(-8)})`);
    }
}

async function fixed() {
    // The unread count follows what the player does, without asking the server again.
    let s = server();
    for (let i = 0; i < 30; i += 1) { s.tick(1); s.mail("in"); }
    let p = make(s);
    await p.hydrate({ limit: 25 });
    same([p.getInbox(0).length, p.counts().inboxUnread, p.hasMore("inbox")], [25, 30, true], "the server counts all of it");
    await p.openRemote(30);
    await p.openRemote(30);
    same(p.counts().inboxUnread, 29, "reading twice counts once");
    await p.moveCopy("delete", 29, "inbox");
    same(p.counts().inboxUnread, 28, "an unread mail that is deleted");
    await p.moveCopy("restore", 29, "inbox");
    same([p.counts().inboxUnread, ids(p.getInbox(3))], [29, [30, 29, 28]], "Undo puts it back where it stood");
    await p.markUnreadRemote(30);
    same(p.counts().inboxUnread, 30, "unread again");

    // Restored without knowing where it stood: the box starts again and is right.
    await p.loadMore("inbox");
    s.move("delete", 3, "inbox");
    await p.hydrate({ deleted: true });
    await p.moveCopy("restore", 3, "inbox");
    same(ids(p.getInbox(0)), wants(s.box("inbox")).slice(0, 25), "restored from another tab");
    await p.loadMore("inbox");
    same(ids(p.getInbox(0)), wants(s.box("inbox")), "and further down it is there");

    // Gone on another device: the row goes, and the player hears that it was gone.
    s.move("delete", 30, "inbox");
    s.move("erase", 30, "inbox");
    const r = await p.moveCopy("delete", 30, "inbox");
    same([r.ok, r.status, p.getInbox(1)[0].messageId], [false, 404, 29], "already gone");
    s.down.add("all");
    const nobody = await p.moveCopy("delete", 29, "inbox");
    same([nobody.ok, nobody.status, p.getInbox(1)[0].messageId], [false, 0, 29], "no answer: the mail stays");
    s.down.clear();

    // Searching goes on where it stopped, and reading a mail there also counts.
    s = server();
    for (let i = 0; i < 20; i += 1) { s.tick(1); s.mail("in"); }
    p = make(s);
    await p.hydrate();
    let f = await p.search("inbox", "nr 1");
    const pages = [ids(f.messages)];
    while (f.next) { f = await p.search("inbox", "nr 1", f.next); pages.push(ids(f.messages)); }
    same(pages, [[19, 18, 17, 16, 15, 14], [19, 18, 17, 16, 15, 14, 13, 12, 11, 10], [19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 1]], "search in pages");
    await p.openRemote(1);
    check(f.messages.find((m) => m.messageId === 1).isRead && p.counts().inboxUnread === 19, "a mail opened from the search is read");

    // What goes out: the message it answers, and never a priority.
    await p.submit({ to: "a@bucky.net", subject: "Re: x", body: "y", replyTo: 7, priority: "alert" });
    same([s.sent.reply_to, "priority" in s.sent, s.sent.to], [7, false, ["a@bucky.net"]], "what is sent");

    // A server from before this change: no pages, no Deleted, and the lists as they were.
    const old = server();
    for (let i = 0; i < 4; i += 1) { old.tick(1); old.mail("in"); }
    const g = old.gateway();
    const bare = (f2) => async (...a) => { const x = await f2(...a); return { ...x, data: { available: true, address: "me@bucky.net", messages: x.data.messages.map(({ cursor, box, ...m }) => m) } }; };
    p = createMailService({ user: { id: "1", username: "me" }, gateway: { ...g, fetchMailInbox: bare(g.fetchMailInbox), fetchMailSent: bare(g.fetchMailSent) } });
    await p.hydrate();
    await p.hydrate();
    same([ids(p.getInbox(0)), p.hasMore("inbox"), p.canDelete(), p.counts().inboxUnread], [[4, 3, 2, 1], false, false, 4], "an older server");

    // The names of Bucky itself.
    same(["security", "Bucky", "nova", "", "a b@c"].map((n) => fromUsername(n)), ["security-player@bucky.net", "Bucky-player@bucky.net", "nova@bucky.net", "operator@bucky.net", "abc@bucky.net"], "addresses");
    same(["security@bucky.net", "SECURITY@bucky.net", "security-player@bucky.net", "security@other.net", "x"].map(isReserved), [true, true, false, false, false], "reserved");
}

/** The sample mail: the same functions, without a server. */
async function sample() {
    const p = createMailService({ user: { id: "1", username: "me" } });
    const all = ids(p.getInbox(0));
    const first = p.getInbox(1)[0];
    check(first.system && !p.getInbox(2)[1].system && p.canDelete() && !p.hasMore("inbox"), "sample mail says what is from Bucky itself");
    check(!JSON.stringify(p.getInbox(0).map((m) => p.openMessage(m.messageId, { markRead: false }).body)).includes("195.22"), "no address of a real network");
    const unread = p.counts().inboxUnread;
    same((await p.moveCopy("delete", first.messageId, "inbox")).ok, true, "delete");
    same([ids(p.getInbox(0)), ids(p.getDeleted()), p.counts().inboxUnread], [all.slice(1), [first.messageId], unread - 1], "in Deleted");
    same([(await p.search("inbox", "intrusion blocked")).messages.length, ids((await p.search("deleted", "FIREWALL 203.0.113.76")).messages)], [0, [first.messageId]], "search");
    same((await p.moveCopy("restore", first.messageId, "inbox")).ok && ids(p.getInbox(0)), all, "restore");
    same((await p.moveCopy("erase", first.messageId, "inbox")).status, 404, "erase only from Deleted");
    const self = await p.submit({ to: "me@bucky.net", cc: "ghost@bucky.net", bcc: "b@bucky.net", subject: "Self", body: "x" });
    same([p.getSent(1)[0].to, p.getSent(1)[0].cc, p.getSent(1)[0].bcc], [["me@bucky.net"], ["ghost@bucky.net"], ["b@bucky.net"]], "who it went to");
    await p.moveCopy("delete", self.messageId, "sent");
    check(p.getSent(1)[0].messageId !== self.messageId && p.getInbox(1)[0].messageId === self.messageId, "two copies of a mail to yourself");
    await p.emptyDeleted();
    same([p.getDeleted().length, (await p.moveCopy("restore", self.messageId, "sent")).ok, (await p.moveCopy("delete", self.messageId, "inbox")).ok], [0, false, true], "empty");
}

const rounds = Number(process.argv[2]) || 200;
await fixed();
await sample();
for (let i = 1; i <= rounds; i += 1) await round(i);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(`mail_sim: ${checks} checks in ${rounds} rounds, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
