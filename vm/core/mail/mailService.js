/**
 * MailService — the Bucky Mail orchestration layer (Phase 5.0).
 *
 * Registered as `runtime.services.mail`; the Mail app is a thin client over it.
 * This is the MailManager: it composes addressing (mailAddress), the encrypted
 * store (mailStorage), attachments + filesystem materialisation
 * (mailAttachmentService), and the authored seed (mailSeed) into the platform's
 * verbs, and it emits `mail:*` events on the runtime bus so the desktop app and
 * notifications react without being called directly.
 *
 * EVENTS (on the shared bus):
 *   mail:received  { messageId, from, subject }   - new mail delivered to me
 *   mail:read      { messageId }                  - a message was opened/read
 *   mail:sent      { messageId }                  - I sent a message
 *   mail:updated   { }                            - counts/flags changed
 *
 * A module-level singleton (get/setMailService) lets the script execution layer
 * and the bucky.mail stdlib reach the same instance the desktop app uses — the
 * same pattern the snapshot store / process table use (one VM per page).
 *
 * GitHub Pages safe: entirely client-side and in-memory. The seam to the
 * backend (api/vm/mail/*) is documented in docs/phase5; swapping the store does
 * not change this service's surface.
 */
import { createMailStorage } from "./mailStorage.js";
import { createMailAttachmentService, safeFilename } from "./mailAttachmentService.js";
import { buildSeed } from "./mailSeed.js";
import * as MailAddress from "./mailAddress.js";

let _instance = null;

/** The shared MailService for this VM session (or null before boot). */
export function getMailService() {
    return _instance;
}

/** Register the shared MailService instance (called once at VM boot). */
export function setMailService(service) {
    _instance = service || null;
    return _instance;
}

export function createMailService(options = {}) {
    const user = options.user || {};
    const bus = options.bus || null;
    const filesystem = options.filesystem || null;

    const operator = {
        userId: user.id != null ? String(user.id) : null,
        address: MailAddress.fromUsername(user.username),
        display: user.username || "operator"
    };
    const who = { userId: operator.userId, email: operator.address };

    const storage = createMailStorage();
    const attachmentsSvc = createMailAttachmentService(storage, filesystem);

    // Phase 5.0A — backend gateway (optional). When present AND the operator is
    // authenticated, the service runs in ONLINE mode: mailboxes are mirrored
    // from the real backend (api/vm/mail/*) and sends are POSTed there, which is
    // what makes cross-user (multiplayer) delivery work. With no gateway / no
    // token (GitHub Pages, offline), it stays in OFFLINE mode over the local
    // encrypted store seeded with authored demo mail — the existing behaviour.
    const gateway = options.gateway || null;
    // `next`: where the page after the last row of a box begins, or nothing when all of it is here. `unread` is what the server
    // counted; `found` is the last search; `taken` are the rows that went to Deleted, for Undo; `limit` is the size of a page.
    const _remote = { inbox: [], sent: [], deleted: [], found: [], next: {}, limit: undefined, unread: null, canDelete: false, keepDays: 30, taken: new Map(), counts: null, bodies: new Map(), hydrated: false };

    function online() {
        return Boolean(gateway && typeof gateway.hasAuthToken === "function" && gateway.hasAuthToken());
    }

    function emit(name, payload) {
        if (bus && typeof bus.emit === "function") bus.emit(name, payload || {});
    }

    // ----- Backend view mappers (backend JSON -> the app's view shapes) ------
    function toMs(value) {
        if (value == null) return Date.now();
        const t = Date.parse(value);
        return Number.isNaN(t) ? Date.now() : t;
    }
    function mapInboxItem(m) {
        return {
            messageId: m.message_id,
            from: m.from_email,
            fromDisplay: m.from_display || MailAddress.localPart(m.from_email) || m.from_email,
            subject: m.subject || "",
            preview: m.preview || "",
            isRead: Boolean(m.is_read),
            hasAttachments: Boolean(m.has_attachments),
            attachmentCount: Number(m.attachment_count || 0),
            priority: m.priority || "normal",
            recipientType: m.recipient_type || "TO",
            createdAt: toMs(m.created_at),
            ...place(m, "inbox")
        };
    }
    /** What every row has since there is a Deleted box: which copy it is, where it stands in the list, and when it was deleted. */
    function place(m, box) {
        return { box, cursor: m.cursor || null, system: Boolean(m.system), deletedAt: m.deleted_at ? toMs(m.deleted_at) : null };
    }
    const list = (value) => (Array.isArray(value) ? value : []);
    function mapSentItem(m) {
        return {
            messageId: m.message_id,
            from: m.from_email,
            fromDisplay: operator.display,
            to: list(m.to),
            cc: list(m.cc),
            bcc: list(m.bcc),
            subject: m.subject || "",
            preview: m.preview || "",
            isRead: true,
            hasAttachments: Boolean(m.has_attachments),
            attachmentCount: Number(m.attachment_count || 0),
            priority: m.priority || "normal",
            createdAt: toMs(m.created_at),
            ...place(m, "sent")
        };
    }
    /** A row of Deleted or of a search says itself which copy it is. */
    const mapItem = (m) => (m.box === "sent" ? mapSentItem(m) : mapInboxItem(m));
    function mapFullMessage(m) {
        return {
            id: m.id,
            mailbox: MailAddress.normalize(m.sender_email) === MailAddress.normalize(operator.address) ? "sent" : "inbox",
            from: m.sender_email,
            fromDisplay: m.sender_display || MailAddress.localPart(m.sender_email) || m.sender_email,
            to: list(m.to),
            cc: list(m.cc),
            // Only the sender gets this from the server.
            bcc: list(m.bcc),
            system: Boolean(m.system),
            subject: m.subject || "",
            body: m.body || "",
            attachments: (m.attachments || []).map((a) => ({
                id: a.id, filename: a.filename, mime: a.mime_type || a.mime || "text/plain",
                originalSize: a.original_size != null ? a.original_size : a.originalSize
            })),
            priority: m.priority || "normal",
            source: m.source,
            isRead: true,
            createdAt: toMs(m.created_at)
        };
    }
    function recomputeRemoteCounts() {
        _remote.counts = {
            inboxTotal: _remote.inbox.length,
            // The server counts all of it. The list here is only what was fetched.
            inboxUnread: _remote.unread ?? _remote.inbox.filter((m) => !m.isRead).length,
            sentTotal: _remote.sent.length,
            total: _remote.inbox.length + _remote.sent.length
        };
    }

    /** Does `a` stand under `b` in the list? The newest first, and in Deleted what was received before what was sent. */
    function isUnder(a, b) {
        const [ta, ra, ia] = a.cursor.split(".");
        const [tb, rb, ib] = b.cursor.split(".");
        return ta !== tb ? ta < tb : ra !== rb ? ra > rb : Number(ia) < Number(ib);
    }

    /**
     * The newest page of a box, over what was there. The older rows that the player already paged to stay under it, as long as
     * the new page touches them: with more new mail than one page there would be a hole, and then the list starts again.
     */
    function takePage(box, data) {
        if (data.available === false) return;           // the server is there, its database is not: keep what is on the screen
        const rows = list(data.messages).map(box === "sent" ? mapSentItem : box === "inbox" ? mapInboxItem : mapItem);
        const old = _remote[box];
        const last = rows[rows.length - 1];
        const touches = data.next && rows.some((m) => old.some((o) => o.cursor === m.cursor));
        const under = touches ? old.filter((o) => o.cursor && isUnder(o, last)) : [];
        _remote[box] = rows.concat(under);
        if (!under.length) _remote.next[box] = data.next || null;
        if (data.address) operator.address = who.email = data.address;
        if (Number.isInteger(data.unread)) _remote.unread = data.unread;
        _remote.canDelete = Boolean(data.can_delete);
        _remote.keepDays = data.keep_days || _remote.keepDays;
    }

    /** Every row about the player's own received copy of a message: in the inbox, in Deleted and in what was found. */
    function setRead(messageId, read) {
        const rows = [..._remote.inbox, ..._remote.deleted, ..._remote.found].filter((m) => m.box === "inbox" && Number(m.messageId) === Number(messageId) && m.isRead !== read);
        rows.forEach((m) => { m.isRead = read; });
        if (rows.some((m) => m.deletedAt === null)) countUnread(read ? -1 : 1);
        recomputeRemoteCounts();
    }
    function countUnread(more) {
        if (_remote.unread !== null) _remote.unread = Math.max(0, _remote.unread + more);
    }

    // ----- Seed --------------------------------------------------------------
    function seedIfEmpty() {
        if (!storage.isEmpty()) return;
        const { inbox, sent } = buildSeed(operator.address);
        const now = Date.now();

        // Seed oldest-first so auto-increment ids track chronology.
        [...inbox].sort((a, b) => b.ago - a.ago).forEach((spec) => {
            const createdAt = now - spec.ago;
            const atts = spec.attachments || [];
            const messageId = storage.insertMessage({
                senderUserId: null,
                senderEmail: spec.from,
                senderDisplay: spec.display || null,
                subject: spec.subject,
                body: spec.body,
                source: spec.source || "authored",
                priority: spec.priority || "normal",
                hasAttachments: atts.length > 0,
                attachmentCount: atts.length,
                createdAt
            });
            atts.forEach((a) => attachmentsSvc.store({
                messageId, filename: a.filename, mime: a.mime, content: a.content
            }));
            storage.insertRecipient({
                messageId,
                recipientUserId: operator.userId,
                recipientEmail: operator.address,
                recipientType: "TO",
                isRead: Boolean(spec.read),
                createdAt
            });
        });

        [...sent].sort((a, b) => b.ago - a.ago).forEach((spec) => {
            const createdAt = now - spec.ago;
            const messageId = storage.insertMessage({
                senderUserId: operator.userId,
                senderEmail: operator.address,
                senderDisplay: operator.display,
                subject: spec.subject,
                body: spec.body,
                source: spec.source || "composed",
                priority: "normal",
                hasAttachments: false,
                attachmentCount: 0,
                createdAt
            });
            (spec.to || []).forEach((addr) => storage.insertRecipient({
                messageId,
                recipientUserId: null,
                recipientEmail: addr,
                recipientType: "TO",
                isRead: true,
                createdAt
            }));
        });
    }

    // ----- Helpers -----------------------------------------------------------
    function preview(messageId) {
        const body = storage.readBody(messageId);
        const line = [...String(body || "").slice(0, 4096).replace(/\s+/g, " ").trim()];
        return line.length > 90 ? `${line.slice(0, 89).join("")}…` : line.join("");
    }

    function isFromOperator(meta) {
        return (operator.userId != null && String(meta.senderUserId) === operator.userId) ||
            MailAddress.normalize(meta.senderEmail) === MailAddress.normalize(operator.address);
    }

    function inboxView(row) {
        return {
            messageId: row.messageId,
            from: row.senderEmail,
            fromDisplay: row.senderDisplay || MailAddress.localPart(row.senderEmail) || row.senderEmail,
            subject: row.subject,
            preview: preview(row.messageId),
            isRead: row.isRead,
            hasAttachments: row.hasAttachments,
            attachmentCount: row.attachmentCount,
            priority: row.priority,
            recipientType: row.recipientType,
            createdAt: row.createdAt,
            ...localPlace(row, "inbox")
        };
    }
    const localPlace = (row, box) => ({ box, cursor: null, system: row.source === "system", deletedAt: row.deletedAt });

    function sentView(row) {
        const recips = storage.listRecipients(row.messageId);
        const of = (type) => recips.filter((r) => r.recipientType === type).map((r) => r.recipientEmail);
        return {
            messageId: row.messageId,
            from: row.senderEmail,
            fromDisplay: operator.display,
            to: of("TO"),
            cc: of("CC"),
            bcc: of("BCC"),
            subject: row.subject,
            preview: preview(row.messageId),
            isRead: true,
            hasAttachments: row.hasAttachments,
            attachmentCount: row.attachmentCount,
            priority: row.priority,
            createdAt: row.createdAt,
            ...localPlace(row, "sent")
        };
    }

    // ----- Public API --------------------------------------------------------
    function identity() {
        return operator.address;
    }

    function counts() {
        if (online() && _remote.counts) return { ..._remote.counts };
        return {
            inboxTotal: storage.countInbox(who, false),
            inboxUnread: storage.countInbox(who, true),
            sentTotal: storage.listSent(who, 0).length,
            total: storage.totals().messages
        };
    }

    function getInbox(limit = 10) {
        if (online()) {
            const rows = _remote.inbox;
            return typeof limit === "number" && limit > 0 ? rows.slice(0, limit) : rows.slice();
        }
        return storage.listInbox(who, limit).map(inboxView);
    }

    function getSent(limit = 10) {
        if (online()) {
            const rows = _remote.sent;
            return typeof limit === "number" && limit > 0 ? rows.slice(0, limit) : rows.slice();
        }
        return storage.listSent(who, limit).map(sentView);
    }

    /** What the player deleted from either box, the last one first. */
    function getDeleted() {
        if (online()) return _remote.deleted.slice();
        return [...storage.listInbox(who, 0, true).map(inboxView), ...storage.listSent(who, 0, true).map(sentView)].sort((a, b) => b.deletedAt - a.deletedAt);
    }

    /** Is there older mail in this box that was not fetched yet? */
    const hasMore = (box) => online() && Boolean(_remote.next[box]);
    /** The sample mail can always be deleted. The server needs migration 0171 for it. */
    const canDelete = () => !online() || _remote.canDelete;
    const keepDays = () => _remote.keepDays;

    /** Full message for the reader. Marks the operator's copy read by default. */
    function openMessage(messageId, opts = {}) {
        // ONLINE: render from the backend body cache (populated by openRemote()).
        // Return a lightweight placeholder until the async load resolves so the
        // reader never blocks.
        if (online()) {
            const cached = _remote.bodies.get(Number(messageId));
            if (cached) return cached;
            const item = _remote.inbox.concat(_remote.sent).find((m) => Number(m.messageId) === Number(messageId));
            return item ? {
                id: Number(messageId), mailbox: "inbox", from: item.from, fromDisplay: item.fromDisplay,
                to: [], cc: [], bcc: [], subject: item.subject, body: "Loading…",
                attachments: [], priority: item.priority, source: "", isRead: true, createdAt: item.createdAt,
                pending: true
            } : null;
        }
        const meta = storage.getMessageMeta(messageId);
        if (!meta) return null;
        const markRead = opts.markRead !== false;
        const sent = isFromOperator(meta);

        let becameRead = false;
        if (markRead && !sent) becameRead = storage.markRead(who, messageId, true);

        const recips = storage.listRecipients(messageId);
        const myRow = recips.find((r) =>
            (operator.userId != null && String(r.recipientUserId) === operator.userId) ||
            MailAddress.normalize(r.recipientEmail) === MailAddress.normalize(operator.address));

        const view = {
            id: meta.id,
            mailbox: sent ? "sent" : "inbox",
            from: meta.senderEmail,
            fromDisplay: meta.senderDisplay || MailAddress.localPart(meta.senderEmail) || meta.senderEmail,
            to: recips.filter((r) => r.recipientType === "TO").map((r) => r.recipientEmail),
            cc: recips.filter((r) => r.recipientType === "CC").map((r) => r.recipientEmail),
            bcc: sent ? recips.filter((r) => r.recipientType === "BCC").map((r) => r.recipientEmail) : [],
            system: meta.source === "system",
            subject: meta.subject,
            body: storage.readBody(messageId),
            attachments: storage.listAttachmentsMeta(messageId),
            priority: meta.priority,
            source: meta.source,
            isRead: sent ? true : (myRow ? myRow.isRead : true),
            createdAt: meta.createdAt
        };

        if (becameRead) {
            emit("mail:read", { messageId });
            emit("mail:updated", {});
        }
        return view;
    }

    function markRead(messageId) {
        const changed = storage.markRead(who, messageId, true);
        if (changed) { emit("mail:read", { messageId }); emit("mail:updated", {}); }
        return changed;
    }

    function markUnread(messageId) {
        const changed = storage.markRead(who, messageId, false);
        if (changed) emit("mail:updated", {});
        return changed;
    }

    /**
     * Compose + send. `payload` = { to, cc, bcc, subject, body, attachments }.
     * to/cc/bcc accept a comma list string or an array of addresses.
     * attachments: [{ filename, mime, content }]. Returns { ok, messageId, error }.
     */
    function send(payload = {}) {
        const to = MailAddress.splitList(payload.to);
        const cc = MailAddress.splitList(payload.cc);
        const bcc = MailAddress.splitList(payload.bcc);
        if (!to.length && !cc.length && !bcc.length) {
            return { ok: false, messageId: null, error: "at least one recipient is required" };
        }
        const atts = Array.isArray(payload.attachments) ? payload.attachments : [];
        const messageId = storage.insertMessage({
            senderUserId: operator.userId,
            senderEmail: operator.address,
            senderDisplay: operator.display,
            subject: payload.subject || "(no subject)",
            body: payload.body || "",
            source: "composed",
            priority: payload.priority || "normal",
            hasAttachments: atts.length > 0,
            attachmentCount: atts.length,
            createdAt: Date.now()
        });
        atts.forEach((a) => attachmentsSvc.store({
            messageId, filename: a.filename, mime: a.mime, content: a.content
        }));
        const add = (list, type) => list.forEach((addr) => storage.insertRecipient({
            messageId, recipientUserId: null, recipientEmail: addr, recipientType: type, isRead: true
        }));
        add(to, "TO"); add(cc, "CC"); add(bcc, "BCC");

        emit("mail:sent", { messageId });
        // Self-addressed mail also lands in the inbox.
        if ([...to, ...cc, ...bcc].some((a) => MailAddress.normalize(a) === MailAddress.normalize(operator.address))) {
            emit("mail:received", { messageId, from: operator.address, subject: payload.subject || "" });
        }
        emit("mail:updated", {});
        return { ok: true, messageId, error: null };
    }

    /**
     * Deliver a system/NPC/generated message TO the operator (the in-VM analogue
     * of the backend generators and owner.py mail commands). Returns messageId.
     */
    function deliver(payload = {}) {
        const atts = Array.isArray(payload.attachments) ? payload.attachments : [];
        const createdAt = payload.createdAt != null ? payload.createdAt : Date.now();
        const messageId = storage.insertMessage({
            senderUserId: payload.senderUserId != null ? payload.senderUserId : null,
            senderEmail: payload.from || "system@bucky.net",
            senderDisplay: payload.display || null,
            subject: payload.subject || "(no subject)",
            body: payload.body || "",
            source: payload.source || "system",
            priority: payload.priority || "normal",
            hasAttachments: atts.length > 0,
            attachmentCount: atts.length,
            createdAt
        });
        atts.forEach((a) => attachmentsSvc.store({
            messageId, filename: a.filename, mime: a.mime, content: a.content
        }));
        storage.insertRecipient({
            messageId,
            recipientUserId: operator.userId,
            recipientEmail: operator.address,
            recipientType: "TO",
            isRead: false,
            createdAt
        });
        emit("mail:received", { messageId, from: payload.from || "system@bucky.net", subject: payload.subject || "" });
        emit("mail:updated", {});
        return messageId;
    }

    function getAttachment(attachmentId) {
        return attachmentsSvc.open(attachmentId);
    }

    function listAttachments(messageId) {
        // Online the ids are the server's. The local store numbers its sample mail from 1 as well, so asking it
        // would hand back the attachments of a different message.
        if (online()) return (_remote.bodies.get(Number(messageId)) || { attachments: [] }).attachments;
        return attachmentsSvc.listFor(messageId);
    }

    /** Materialise an attachment into the VFS (/mail/attachments/<name>). */
    function saveAttachment(attachmentId, opts) {
        return attachmentsSvc.materialize(attachmentId, opts || {});
    }

    // ----- ONLINE (backend-backed) operations --------------------------------
    // These async methods are what the app uses when the operator is
    // authenticated; they mirror the real backend (multiplayer). Each falls back
    // to the synchronous local path when offline, so a single app code path
    // works in both modes.

    /**
     * Pull inbox + sent from the backend into the remote cache. `limit` is the size of a page from now on (the server gives 10
     * without it, as the VM in the arcade expects); `deleted` fetches that box too.
     */
    async function hydrate({ limit, deleted } = {}) {
        if (!online()) return { ok: false, offline: true };
        if (limit) _remote.limit = limit;
        try {
            const boxes = ["inbox", "sent", ...(deleted ? ["deleted"] : [])];
            const answers = await Promise.all(boxes.map((box) => fetchPage(box)));
            answers.forEach((res, i) => { if (res && res.ok && res.data) takePage(boxes[i], res.data); });
            _remote.hydrated = true;
            recomputeRemoteCounts();
            emit("mail:updated", {});
            const failed = answers.find((res) => !res || !res.ok);
            return {
                ok: !answers.some((res) => !res || !res.ok),
                status: (failed || answers[answers.length - 1] || {}).status || 0,
                available: Boolean(answers[0] && answers[0].data && answers[0].data.available)
            };
        } catch (_e) {
            return { ok: false, error: "hydrate failed" };
        }
    }
    function fetchPage(box, before) {
        return ({ inbox: gateway.fetchMailInbox, sent: gateway.fetchMailSent, deleted: gateway.fetchMailDeleted })[box](operator.address, { limit: _remote.limit, before });
    }

    /** The page after the last row that is here. */
    async function loadMore(box) {
        const before = online() && _remote.next[box];
        if (!before) return { ok: true };
        const res = await fetchPage(box, before).catch(() => null);
        if (!res || !res.ok || !res.data || !res.data.available) return { ok: false };
        // Meanwhile the list can have started again. Then this page belongs to nothing.
        if (_remote.next[box] === before) {
            _remote[box] = _remote[box].concat(list(res.data.messages).map(box === "sent" ? mapSentItem : box === "inbox" ? mapInboxItem : mapItem));
            _remote.next[box] = res.data.next || null;
            recomputeRemoteCounts();
            emit("mail:updated", {});
        }
        return { ok: true };
    }

    // ----- Delete, restore, erase, search ------------------------------------
    /**
     * `how`: "delete" (to Deleted), "restore" or "erase" (for good). `box` is where the copy came from: "inbox" or "sent". Only
     * ever the player's own copy. Resolves to { ok, status, error }; status 0 means that nobody answered.
     */
    async function moveCopy(how, messageId, box) {
        if (!online()) {
            const ok = storage.move(who, messageId, box, how);
            if (ok) emit("mail:updated", {});
            return { ok, status: ok ? 200 : 404, error: ok ? null : "not found" };
        }
        const res = await gateway.moveMail(messageId, how, box, operator.address).catch(() => null);
        // Gone already (another tab, or 30 days have passed): for the lists here that is the same as done.
        const gone = Boolean(res) && res.status === 404;
        if (res && (res.ok || gone)) {
            const same = (m) => m.box === box && Number(m.messageId) === Number(messageId);
            const key = `${box}:${messageId}`;
            const row = _remote[box].find(same);
            if (how === "delete" && row) {
                if (!gone) _remote.taken.set(key, row);
                if (!row.isRead) countUnread(-1);
            }
            for (const name of ["deleted", "found", ...(how === "delete" ? [box] : [])]) _remote[name] = _remote[name].filter((m) => !same(m));
            const back = _remote.taken.get(key);
            if (how !== "delete") _remote.taken.delete(key);
            if (how === "restore" && !gone) {
                if (back && back.cursor) putBack(box, back);
                else {
                    // Deleted in another tab or before a reload: nobody here knows where it stood. The box starts again.
                    _remote[box] = [];
                    await hydrate({ deleted: true });
                }
            }
            if (how === "erase" || gone) _remote.bodies.delete(Number(messageId));
            recomputeRemoteCounts();
            emit("mail:updated", {});
        }
        return { ok: Boolean(res && res.ok), status: res ? res.status : 0, error: res && !res.ok ? res.error : null };
    }
    /** Undo puts the row back where it was. Is that further down than the player paged, then it comes with that page. */
    function putBack(box, row) {
        if (!row.isRead) countUnread(1);
        const next = _remote.next[box];
        if (next && isUnder(row, { cursor: next })) return;
        const rows = _remote[box];
        const at = rows.findIndex((m) => isUnder(m, row));
        _remote[box] = at < 0 ? rows.concat(row) : [...rows.slice(0, at), row, ...rows.slice(at)];
    }

    /** Erase everything in Deleted. */
    async function emptyDeleted() {
        if (!online()) {
            getDeleted().forEach((m) => storage.move(who, m.messageId, m.box, "erase"));
            emit("mail:updated", {});
            return { ok: true, status: 200, error: null };
        }
        const res = await gateway.emptyDeletedMail(operator.address).catch(() => null);
        if (res && res.ok) {
            _remote.deleted = [];
            _remote.next.deleted = null;
            _remote.taken.clear();
            emit("mail:updated", {});
        }
        return { ok: Boolean(res && res.ok), status: res ? res.status : 0, error: res && !res.ok ? res.error : null };
    }

    /**
     * Search one box ("inbox", "sent" or "deleted"): every word has to be somewhere in the mail. `before` is the `next` of the
     * search before it. Resolves to { ok, messages, next, status, error }, with everything that was found so far.
     */
    async function search(box, query, before) {
        if (!online()) {
            const words = fold(query).split(/\s+/).filter(Boolean);
            const rows = box === "deleted" ? getDeleted() : box === "sent" ? getSent(0) : getInbox(0);
            return { ok: true, next: null, messages: rows.filter((m) => {
                const text = fold([m.subject, m.fromDisplay, m.from, ...(m.to || []), ...storage.listAttachmentsMeta(m.messageId).map((a) => a.filename), storage.readBody(m.messageId)].join("\n"));
                return words.every((w) => text.includes(w));
            }) };
        }
        const res = await gateway.searchMail(box, query, before, operator.address).catch(() => null);
        if (!res || !res.ok || !res.data) return { ok: false, status: res ? res.status : 0, error: (res && res.error) || null };
        const rows = list(res.data.messages).map(mapItem);
        _remote.found = before ? _remote.found.concat(rows) : rows;
        return { ok: true, messages: _remote.found.slice(), next: res.data.next || null };
    }
    /** Without capitals and accents, like the server does it. */
    const fold = (text) => String(text).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

    /** Fetch one message's full body+attachments from the backend; mark read. */
    async function openRemote(messageId) {
        if (!online()) return openMessage(messageId);
        try {
            const res = await gateway.fetchMailMessage(messageId, operator.address);
            if (!res || !res.ok || !res.data || !res.data.message) return null;
            const view = mapFullMessage(res.data.message);
            _remote.bodies.set(Number(messageId), view);
            setRead(messageId, true);
            emit("mail:read", { messageId });
            emit("mail:updated", {});
            return view;
        } catch (_e) {
            return null;
        }
    }

    /**
     * Compose + send. ONLINE -> POST to backend (cross-user) + re-hydrate. `payload.replyTo` is the message this answers: then the
     * server sends it to the people who wrote and got that mail, also when somebody else has one of their names by now.
     */
    async function submit(payload = {}) {
        if (!online()) return send(payload);
        const to = MailAddress.splitList(payload.to);
        const cc = MailAddress.splitList(payload.cc);
        const bcc = MailAddress.splitList(payload.bcc);
        if (!to.length && !cc.length && !bcc.length) {
            return { ok: false, messageId: null, error: "at least one recipient is required" };
        }
        const body = {
            sender_email: operator.address,
            sender_display: operator.display,
            address: operator.address,
            subject: payload.subject || "(no subject)",
            body: payload.body || "",
            to, cc, bcc,
            attachments: (Array.isArray(payload.attachments) ? payload.attachments : []).map((a) => ({
                filename: a.filename, mime_type: a.mime || a.mime_type || "text/plain", content: a.content || ""
            })),
            reply_to: payload.replyTo || undefined
        };
        try {
            const res = await gateway.sendMail(body);
            if (res && res.ok && res.data && res.data.ok) {
                emit("mail:sent", { messageId: res.data.message_id });
                await hydrate();
                // `recipients`: how many addresses the server really wrote. "ok" alone only says the message was stored.
                return { ok: true, messageId: res.data.message_id, recipients: res.data.recipients, error: null };
            }
            // `status` 0 means no answer at all: then nobody knows whether it went out.
            return { ok: false, status: res ? res.status : 0, messageId: null, error: (res && res.error) || (res && res.data && res.data.error) || "send failed" };
        } catch (_e) {
            return { ok: false, status: 0, messageId: null, error: "send failed" };
        }
    }

    /** Mark a backend message unread (online) or local (offline). */
    async function markUnreadRemote(messageId) {
        if (!online()) return markUnread(messageId);
        try {
            const res = await gateway.markMailRead(messageId, false, operator.address);
            if (!res || !res.ok) return false;
            setRead(messageId, false);
            const cached = _remote.bodies.get(Number(messageId));
            if (cached) cached.isRead = false;
            emit("mail:updated", {});
            return true;
        } catch (_e) { return false; }
    }

    /** Fetch a decrypted attachment from the backend (online) or local (offline). */
    async function getAttachmentRemote(attachmentId) {
        if (!online()) return getAttachment(attachmentId);
        try {
            const res = await gateway.fetchMailAttachment(attachmentId);
            if (res && res.ok && res.data && res.data.attachment) {
                const a = res.data.attachment;
                return { id: a.id, filename: a.filename, mime: a.mime_type || "text/plain", content: a.content || "" };
            }
            return null;
        } catch (_e) { return null; }
    }

    /** Save an attachment to the VFS. ONLINE fetches then writes; OFFLINE materialises locally. */
    async function saveAttachmentToVfs(attachmentId, opts = {}) {
        if (!online()) return saveAttachment(attachmentId, opts);
        const att = await getAttachmentRemote(attachmentId);
        if (!att) return { ok: false, error: "attachment not found" };
        if (!filesystem) return { ok: false, error: "no filesystem available" };
        const dir = opts.dir || "/mail/attachments";
        if (!filesystem.isDir(dir)) {
            const made = filesystem.mkdir(dir, { recursive: true, owner: "mail", source: "mail" });
            if (made && made.ok === false) return { ok: false, error: made.error };
        }
        // The same cleaning as the offline path: the name comes from whoever sent it.
        const path = `${dir}/${safeFilename(att.filename, attachmentId)}`;
        const result = filesystem.write(path, att.content, { create: true, owner: "mail", source: "mail:attachment" });
        if (result && result.ok === false) return { ok: false, error: result.error };
        return { ok: true, path };
    }

    // Offline mode seeds the authored demo mailbox; online mode mirrors the
    // backend (no seed) and hydrates on first app open.
    if (!online()) seedIfEmpty();

    return {
        // identity / metrics
        identity,
        operator: () => ({ ...operator }),
        counts,
        // mailbox reads
        getInbox,
        getSent,
        getDeleted,
        hasMore,
        canDelete,
        keepDays,
        openMessage,
        // mutations
        markRead,
        markUnread,
        send,
        deliver,
        // attachments
        getAttachment,
        listAttachments,
        saveAttachment,
        // Phase 5.0A — online (backend / multiplayer) operations
        online,
        hydrate,
        loadMore,
        moveCopy,
        emptyDeleted,
        search,
        openRemote,
        submit,
        markUnreadRemote,
        getAttachmentRemote,
        saveAttachmentToVfs,
        // diagnostics / tests
        _storage: storage,
        _remote
    };
}
