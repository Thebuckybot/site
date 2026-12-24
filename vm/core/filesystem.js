/**
 * FileSystemService — the Bucky VM virtual filesystem (VFS).
 *
 * The shared data layer between the terminal, the Files app and BuckyCode.
 * See docs/architecture/filesystem.md.
 *
 * Model:
 *   - A directory node:  { type:"dir",  name, createdAt, modifiedAt, owner,
 *                          source, tags, flags, children }
 *   - A file node:       { type:"file", name, createdAt, modifiedAt, owner,
 *                          source, tags, flags, content, mime, size }
 *
 * Every mutation is routed through the service so it can stamp metadata and
 * emit fs:* events on the runtime event bus. Consumers never touch the raw
 * tree; they go through the query/mutation API below.
 *
 * Storage is session-based and in-memory: state feels persistent during a
 * session and resets on refresh (no backend sync in this phase).
 *
 * Rejected operations return { ok:false, error } and are surfaced (debug
 * mode only) through the diagnostics helper — they never throw.
 */
import { debugLog, debugWarn } from "./diagnostics.js";
import { EXAMPLE_SCRIPTS } from "./runtime/examples.js";
import { EXAMPLE_DEMOS } from "./runtime/examples_demos.js";

const MIME_BY_EXTENSION = {
    txt: "text/plain",
    log: "text/log",
    json: "application/json",
    md: "text/markdown",
    markdown: "text/markdown",
    py: "text/x-python",
    sys: "text/plain",
    link: "application/bucky-link",
    pkg: "application/bucky-package",
    msg: "text/plain",
    bsh: "text/x-bucky-script"
};

/** Longer than any real path. mkdir makes its missing parents one by one, and each step reads the whole path again. */
const MAX_PATH = 1024;

/** Files and folders together: many more than a player can save, and few enough to show. A script makes ninety thousand in a few seconds, and a list with those freezes the page for minutes. */
const MAX_NODES = 1000;

function countNodes(node) {
    return 1 + (node.type === "dir" ? Object.values(node.children).reduce((sum, child) => sum + countNodes(child), 0) : 0);
}

/** How many characters the longest path below this node adds to its own path. */
function reach(node) {
    return node.type === "dir" ? Object.values(node.children).reduce((most, child) => Math.max(most, 1 + child.name.length + reach(child)), 0) : 0;
}

function inferMime(name) {
    const extension = String(name).split(".").pop().toLowerCase();
    return Object.hasOwn(MIME_BY_EXTENSION, extension) ? MIME_BY_EXTENSION[extension] : "text/plain"; // a player can name a file `a.constructor`
}

function safeUserName(username) {
    return String(username || "operator").replace(/[^\w.-]/g, "_");
}

/** Current session-clock timestamp (see filesystem.md section 7.1). */
function now() {
    return Date.now();
}

/** Build a rejected-operation result and log it (debug mode only). */
function fail(operation, error) {
    debugWarn(`fs.${operation} rejected: ${error}`);
    return { ok: false, error };
}

function makeDir(name, owner, source) {
    return {
        type: "dir",
        name,
        createdAt: now(),
        modifiedAt: now(),
        owner: owner || "system",
        source: source || "runtime",
        tags: [],
        flags: {},
        // No prototype: names come from scripts, and "__proto__" or
        // "constructor" must be ordinary entries, never a host object.
        children: Object.create(null)
    };
}

function makeFile(name, content, owner, source) {
    const text = content == null ? "" : String(content);
    return {
        type: "file",
        name,
        createdAt: now(),
        modifiedAt: now(),
        owner: owner || "system",
        source: source || "runtime",
        tags: [],
        flags: {},
        content: text,
        mime: inferMime(name),
        size: text.length
    };
}

/** A node that is in no tree yet, made from saved data. `content` null makes a folder. Put it somewhere with `graft`. */
export function looseNode(name, content, { owner, modifiedAt = now(), executable = false } = {}) {
    const node = content === null ? makeDir(name, owner, "saved") : makeFile(name, content, owner, "saved");
    node.modifiedAt = modifiedAt;
    if (executable) node.flags.executable = true;
    return node;
}

/** A copy that shares nothing with the original. It is new, has the content and the dates of the original, and is never protected. */
export function cloneNode(node, owner) {
    const copy = looseNode(node.name, node.type === "dir" ? null : node.content, { owner, modifiedAt: node.modifiedAt, executable: Boolean(node.flags && node.flags.executable) });
    if (node.type === "dir") Object.values(node.children).forEach((child) => { copy.children[child.name] = cloneNode(child, owner); });
    return copy;
}

/** Recursively convert a plain seed literal into node objects. */
function literalToNode(name, value, owner) {
    if (typeof value === "string") {
        const file = makeFile(name, value, owner, "seed");
        file.source = "seed";
        return file;
    }
    const dir = makeDir(name, owner, "seed");
    Object.entries(value).forEach(([childName, childValue]) => {
        dir.children[childName] = literalToNode(childName, childValue, owner);
    });
    return dir;
}

/**
 * The authored base filesystem seeded into every session. A caller may bring its
 * own seed literal instead (vm.html does); without one nothing changes.
 */
function buildSeedTree(username, seed) {
    const user = safeUserName(username);
    const literal = seed || {
        users: {
            [user]: {
                home: {
                    "readme.txt":
                        `Welcome ${username || "operator"}.\n` +
                        "This is the Bucky VM virtual filesystem.\n" +
                        "Files and directories you create live for this session only.\n" +
                        "Try: mkdir ~/Desktop/intel and touch ~/Desktop/notes.txt. They appear on the desktop.",
                    "mission.txt":
                        "Objective: keep the arcade node warm.\n" +
                        "Inspect /logs, organise /downloads, and document findings.",
                    Desktop: {
                        // De launcher staat VOORAAN, want hij is de manier om de
                        // rest te vinden. Zonder hem ontdek je een app door een
                        // icoon te herkennen, en Mail (Phase 5.0) en
                        // bucky://docs (blok 4) staan daar niet tussen.
                        "apps.link": "apps",
                        "terminal.link": "terminal",
                        "files.link": "files",
                        "buckycode.link": "buckycode",
                        "browser.link": "browser",
                        "mail.link": "mail",
                        "missionhub.link": "missionhub",
                        "org.link": "org",
                        "welcome.md":
                            "# Bucky VM\n\n" +
                            "Welcome to the **Bucky VM**, a fictional cybersecurity workstation.\n\n" +
                            "## Getting started\n\n" +
                            "- Open the *Terminal* and type `help`\n" +
                            "- Create files with `touch ~/Desktop/notes.txt`\n" +
                            "- Edit any file in *BuckyCode*\n\n" +
                            "## Markdown\n\n" +
                            "BuckyCode renders `.md` files. Use the **Preview** toggle in the\n" +
                            "toolbar to switch between editing and reading.\n\n" +
                            "```\nstatus: online\nnode: arcade-01\n```\n\n" +
                            "More intel lives in [BuckyWiki](bucky://wiki).\n",
                        projects: {
                            "scratch.txt": "Scratch notes for the arcade node.\n"
                        }
                    }
                }
            }
        },
        logs: {
            "boot.log": "INITIALIZING VM\nLOADING MEMORY\nCONNECTING SECURE NODE\nBOOTING BUCKY OS",
            "network.log": "127.0.0.1 arcade-node stable\nsecure relay simulated link active"
        },
        downloads: {
            "cipher.pkg": "48 45 4c 4c 4f 20 42 55 43 4b 59"
        },
        targets: {
            "arcade-node.json": '{ "target": "arcade-node", "status": "online", "risk": "low" }'
        },
        mail: {
            "welcome.msg": "Subject: Bucky VM\nThe workstation is online. More apps are coming."
        },
        system: {
            "version.sys": "Bucky OS 0.2 filesystem runtime",
            "apps.sys": "apps terminal files buckycode browser mail missionhub org"
        },
        // Phase 4.4 — the BuckyCode operating environment workspace. `scripts`
        // is seeded with the bundled example tools; `data` and `reports` are
        // where operator scripts persist watchlists/trackers and write reports.
        projects: {
            data: {},
            reports: {},
            exports: {},
            archives: {},
            scripts: EXAMPLE_SCRIPTS,
            examples: EXAMPLE_DEMOS,
            "README.md":
                "# /projects\n\n" +
                "Your BuckyCode workspace.\n\n" +
                "- **examples/**: commented demos. Try: `run examples/profile_demo.py`\n" +
                "- **scripts/**: runnable tools. Try: `run scripts/leak_reporter.py`\n" +
                "- **data/**: JSON state (watchlists, trackers) your scripts keep\n" +
                "- **reports/**: generated reports (report.to_reports / report.save)\n" +
                "- **exports/**: exported artifacts (report.to_exports)\n" +
                "- **archives/**: archived snapshots (report.to_archives)\n\n" +
                "Phase 4.4 examples: leak_reporter, incident_scanner, profile_audit,\n" +
                "org_lookup, watchlist_monitor, exposure_tracker, menu (interactive).\n" +
                "Phase 4.5 examples: process_demo, watchlist_demo, inventory_demo,\n" +
                "economy_demo, security_demo, report_demo, bruteforce_demo.\n"
        }
    };

    const root = makeDir("", "system", "seed");
    Object.entries(literal).forEach(([name, value]) => {
        root.children[name] = literalToNode(name, value, "system");
    });
    return root;
}

/**
 * Create a FileSystemService bound to an event bus.
 * @param {string} username
 * @param {{emit:Function}} [bus]
 * @param {{seed?:(user:string)=>object}} [options] seed: builds the literal tree
 */
export function createVirtualFilesystem(username, bus, options = {}) {
    const user = safeUserName(username);
    const homePath = `/users/${user}/home`;
    const desktopPath = `${homePath}/Desktop`;
    const tree = buildSeedTree(username, options.seed ? options.seed(user) : null);
    let nodes = countNodes(tree);

    function emit(eventName, payload) {
        if (bus && typeof bus.emit === "function") bus.emit(eventName, payload);
    }

    /**
     * Resolve an input path against a working directory to an absolute path.
     * A leading "~" expands to the user's home directory (so "~/Desktop"
     * resolves to the desktop directory).
     */
    function resolve(cwd, input = "") {
        if (!input || input === ".") return cwd || "/";
        let raw = String(input);
        if (raw === "~" || raw.startsWith("~/")) {
            raw = homePath + raw.slice(1);
        }
        const parts = raw.startsWith("/")
            ? []
            : String(cwd || "/").split("/").filter(Boolean);

        raw.split("/").filter(Boolean).forEach((part) => {
            if (part === ".") return;
            if (part === "..") {
                parts.pop();
                return;
            }
            parts.push(part);
        });

        return "/" + parts.join("/");
    }

    /** Return the node at an absolute path, or null. The root is "/". */
    function nodeAt(path) {
        const parts = String(path).split("/").filter(Boolean);
        let node = tree;
        for (const part of parts) {
            if (!node || node.type !== "dir" || !node.children[part]) return null;
            node = node.children[part];
        }
        return node;
    }

    /** Resolve the parent directory + leaf name for an absolute path. */
    function parentOf(path) {
        const parts = String(path).split("/").filter(Boolean);
        const name = parts.pop();
        const parentPath = "/" + parts.join("/");
        return { parent: nodeAt(parentPath), name, parentPath };
    }

    function normalize(path) {
        return resolve("/", path);
    }

    // ----- Query API ---------------------------------------------------------

    function get(path) {
        return nodeAt(normalize(path));
    }

    function exists(path) {
        return Boolean(get(path));
    }

    function isDir(path) {
        const node = get(path);
        return Boolean(node && node.type === "dir");
    }

    function stat(path) {
        const node = get(path);
        if (!node) return null;
        const { type, name, createdAt, modifiedAt, owner, source, tags, flags } = node;
        return { type, name, path: normalize(path), createdAt, modifiedAt, owner, source, tags, flags };
    }

    /** List a directory. Returns [{ name, type, path, node }], dirs first. */
    function list(path) {
        const node = get(path);
        if (!node || node.type !== "dir") return [];
        const base = normalize(path);
        const prefix = base === "/" ? "" : base;
        return Object.values(node.children)
            .map((child) => ({
                name: child.name,
                type: child.type,
                path: `${prefix}/${child.name}`,
                node: child
            }))
            .sort((a, b) => {
                if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
                return a.name.localeCompare(b.name);
            });
    }

    /** Read a file's content. Returns { ok, content } or { ok:false, error }. */
    function read(path) {
        const target = normalize(path);
        const node = nodeAt(target);
        if (!node) return fail("read", `No such file '${path}'`);
        if (node.type === "dir") return fail("read", `'${path}' is a directory`);
        return { ok: true, content: node.content, node };
    }

    // ----- Mutation API ------------------------------------------------------

    function mkdir(path, options = {}) {
        const target = normalize(path);
        const { parent, name, parentPath } = parentOf(target);

        if (!name || name === "." || name === "..") {
            return fail("mkdir", `invalid path '${path}'`);
        }
        if (target.length > MAX_PATH) return fail("mkdir", "path is too long");

        if (!parent) {
            if (options.recursive) {
                const parentResult = mkdir(parentPath, options);
                if (!parentResult.ok) return parentResult;
                return mkdir(target, options);
            }
            return fail("mkdir", `cannot create '${path}': parent directory does not exist`);
        }

        if (parent.type !== "dir") {
            return fail("mkdir", `'${parentPath}' is not a directory`);
        }

        const existing = parent.children[name];
        if (existing) {
            if (existing.type === "dir") return { ok: true, path: target, node: existing };
            return fail("mkdir", `cannot create directory '${path}': File exists`);
        }
        if (nodes >= MAX_NODES) return fail("mkdir", "the disk is full");

        const node = makeDir(name, options.owner, options.source || "mkdir");
        parent.children[name] = node;
        nodes += 1;
        parent.modifiedAt = now();
        debugLog("fs mkdir", target);
        emit("fs:node-created", { path: target, parentPath, node });
        return { ok: true, path: target, node };
    }

    function touch(path, options = {}) {
        const target = normalize(path);
        const { parent, name, parentPath } = parentOf(target);

        if (!name || name === "." || name === "..") {
            return fail("touch", `invalid path '${path}'`);
        }
        if (target.length > MAX_PATH) return fail("touch", "path is too long");
        if (!parent || parent.type !== "dir") {
            return fail("touch", `cannot create '${path}': parent directory does not exist`);
        }

        const existing = parent.children[name];
        if (existing) {
            if (existing.type === "file") return { ok: true, path: target, node: existing };
            return fail("touch", `cannot create '${path}': Is a directory`);
        }
        if (nodes >= MAX_NODES) return fail("touch", "the disk is full");

        const node = makeFile(name, "", options.owner, options.source || "touch");
        parent.children[name] = node;
        nodes += 1;
        parent.modifiedAt = now();
        debugLog("fs touch", target);
        emit("fs:node-created", { path: target, parentPath, node });
        return { ok: true, path: target, node };
    }

    /** Write file content. Creates the file when options.create is set. */
    function write(path, content, options = {}) {
        const target = normalize(path);
        let node = nodeAt(target);

        if (!node) {
            if (!options.create) return fail("write", `No such file '${path}'`);
            const created = touch(target, options);
            if (!created.ok) return created;
            node = created.node;
        }

        if (node.type === "dir") {
            return fail("write", `'${path}' is a directory`);
        }

        const text = content == null ? "" : String(content);
        node.content = text;
        node.size = text.length;
        node.mime = inferMime(node.name);
        node.modifiedAt = now();
        if (options.owner) node.owner = options.owner;
        if (options.source) node.source = options.source;

        const { parentPath } = parentOf(target);
        debugLog("fs write", target, `(${text.length} chars)`);
        emit("fs:node-updated", { path: target, parentPath, node });
        return { ok: true, path: target, node };
    }

    function remove(path, options = {}) {
        const target = normalize(path);
        const { parent, name, parentPath } = parentOf(target);
        const node = parent && parent.children ? parent.children[name] : null;

        if (!node) return fail("remove", `No such file or directory '${path}'`);
        if (node.flags && (node.flags.readonly || node.flags.system || node.flags.locked)) {
            return fail("remove", `'${path}' is protected`);
        }
        if (node.type === "dir" && Object.keys(node.children).length && !options.recursive) {
            return fail("remove", `directory '${path}' is not empty`);
        }

        delete parent.children[name];
        nodes -= countNodes(node);
        parent.modifiedAt = now();
        debugLog("fs remove", target);
        emit("fs:node-deleted", { path: target, parentPath, node });
        return { ok: true, path: target };
    }

    /** Hang a node at `path`, or say why not. What is already there is never replaced. */
    function attach(operation, path, node) {
        const target = normalize(path);
        const { parent, name, parentPath } = parentOf(target);
        if (!name) return fail(operation, `invalid path '${path}'`);
        if (!parent || parent.type !== "dir") return fail(operation, "that folder does not exist");
        if (parent.children[name]) return fail(operation, "that name is already taken");
        if (target.length + reach(node) > MAX_PATH) return fail(operation, "path is too long");

        node.name = name;
        if (node.type === "file") node.mime = inferMime(name);
        parent.children[name] = node;
        parent.modifiedAt = now();
        debugLog(`fs ${operation}`, target);
        return { ok: true, path: target, parentPath, node };
    }

    /** Tell everybody about a node that came in with everything in it, parents first. */
    function announce(path, parentPath, node) {
        emit("fs:node-created", { path, parentPath, node });
        if (node.type === "dir") Object.values(node.children).forEach((child) => announce(`${path}/${child.name}`, path, child));
    }

    /**
     * Move or rename a file or a folder. Everything in it comes along with its
     * own dates and flags: it is the same node in another place. All or nothing.
     * With `replace` a file takes the place of the file that is at `to`; what was
     * in that one is gone, and it counts as an update of `to`.
     * Emits fs:node-moved { from, to } before the created and deleted events.
     */
    function move(from, to, { replace = false } = {}) {
        const source = normalize(from);
        const { parent, name, parentPath } = parentOf(source);
        const node = parent && parent.children ? parent.children[name] : null;
        if (!node) return fail("move", `No such file or directory '${from}'`);
        if (node.flags && (node.flags.readonly || node.flags.system || node.flags.locked)) return fail("move", `'${from}' is protected`);
        if (`${normalize(to)}/`.startsWith(`${source}/`)) return fail("move", "a folder cannot move into itself");

        const old = replace && node.type === "file" ? nodeAt(normalize(to)) : null;
        const over = Boolean(old) && old.type === "file";
        if (over) {
            // There was a file here, so there is room for this one: attach() does not fail.
            const spot = parentOf(normalize(to));
            delete spot.parent.children[spot.name];
            nodes -= 1;
        }
        const result = attach("move", to, node);
        if (!result.ok) return result;
        delete parent.children[name];
        parent.modifiedAt = now();
        emit("fs:node-moved", { from: source, to: result.path, node });
        if (over) emit("fs:node-updated", { path: result.path, parentPath: result.parentPath, node });
        else announce(result.path, result.parentPath, node);
        emit("fs:node-deleted", { path: source, parentPath, node });
        return { ok: true, path: result.path, node };
    }

    /** Put a node that is in no tree at `path`, with everything in it, as it is. All or nothing, also when the disk is full. */
    function graft(path, node) {
        const extra = countNodes(node);
        if (nodes + extra > MAX_NODES) return fail("graft", "the disk is full");
        const result = attach("graft", path, node);
        if (!result.ok) return result;
        nodes += extra;
        announce(result.path, result.parentPath, node);
        return { ok: true, path: result.path, node };
    }

    /** Copy a file or a folder with everything in it. All or nothing; what is already there is never replaced. */
    function copy(from, to) {
        const node = get(from);
        if (!node) return fail("copy", `No such file or directory '${from}'`);
        const source = normalize(from);
        // Everything is inside the root, which has no name to give to the copy.
        if (source === "/" || `${normalize(to)}/`.startsWith(`${source}/`)) return fail("copy", "a folder cannot be copied into itself");
        return graft(to, cloneNode(node, user));
    }

    /**
     * Set a behaviour flag on a node (e.g. `executable`). This is the data
     * layer behind the terminal's `chmod` — it mutates VM metadata only and
     * never touches the host OS. Emits fs:node-updated so views can react.
     */
    function setFlag(path, flag, value) {
        const target = normalize(path);
        const node = nodeAt(target);
        if (!node) return fail("setFlag", `No such file or directory '${path}'`);
        node.flags = node.flags || {};
        node.flags[flag] = value;
        node.modifiedAt = now();
        const { parentPath } = parentOf(target);
        debugLog("fs setFlag", target, flag, value);
        emit("fs:node-updated", { path: target, parentPath, node });
        return { ok: true, path: target, node };
    }

    return {
        // metadata
        username: user,
        homePath,
        desktopPath,
        // path engine
        resolve,
        normalize,
        parentOf,
        // query
        get,
        exists,
        isDir,
        stat,
        list,
        read,
        // mutation
        mkdir,
        touch,
        write,
        remove,
        move,
        copy,
        graft,
        setFlag
    };
}
