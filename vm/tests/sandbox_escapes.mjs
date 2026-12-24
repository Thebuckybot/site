/**
 * Sandbox escape suite (headless).
 *
 * The script interpreter runs code that another player can supply (a mail
 * attachment), inside the signed-in page. These cases pin the boundary:
 *
 *   ESCAPES   must end in a displayed error and leave every host prototype alone
 *   HARMLESS  may succeed, but must not change or expose anything
 *   LIMITS    oversized values must end in a clear error, quickly
 *   TIME      whatever holds the page stops by the clock, also halfway one call
 *   MEMORY    many small values count as well
 *   FAST      text built to upset the browser's own search still answers at once
 *   FILES     so does a file built to upset the colouring or the reader
 *   DEEP      deep lists and endless paths end in a clear error, before they take time
 *   LEGIT     ordinary scripts keep working, and waiting for an answer is free
 *   GATEWAY   the fetch wrapper ignores inherited options
 *
 * Every script runs through the real runtime (interpreter + stdlib). LIMITS run
 * in a worker with a deadline, so a hang or a memory blow-up is a FAIL instead
 * of a stuck suite. TIME, MEMORY and FAST each get a process of their own: a
 * browser search that goes on for minutes cannot be stopped inside a worker.
 *
 * Run:  bash site/vm/tests/run.sh
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { __internals, createScriptSession, runPython } from "../core/pseudoPython.js";
import { createRuntime } from "../core/runtime/index.js";
import { gatewayClient } from "../core/gatewayClient.js";
import { highlight } from "../core/highlight.js";
import { renderMarkdown } from "../core/markdown.js";
import { createVirtualFilesystem } from "../core/filesystem.js";
import { verplaats } from "../shell/bestanden.js";

function FS() {
    const f = new Map();
    return {
        homePath: "/projects",
        read: (p) => (f.has(p) ? { ok: true, content: f.get(p) } : { ok: false, error: "nf" }),
        write: (p, c) => { f.set(p, String(c)); return { ok: true }; },
        exists: (p) => f.has(p),
        parentOf: () => ({ parentPath: "/projects" }),
        mkdir: () => ({ ok: true }),
        resolve: (_b, p) => String(p)
    };
}

function runScript(source, argv = [], limits = {}, filesystem = FS()) {
    return createRuntime({ filesystem, snapshot: { online: false } }).run(source, { argv, limits });
}

// --- cases that get a process of their own ------------------------------------
// Steps and sizes say nothing about time. One step can walk a million items, one
// statement can hold thousands of calls, and one call can go on for minutes.
const many = (n, text, between) => Array(n).fill(text).join(between);
const TEXT = 's = "ab" * 500000\n';
const LIST = "l = [1] * 1000000\n";
const SAME = "big = [0] * 900000\nl = [big] * 1000000\no = [0] * 899999 + [1]\n";
const DICT = "d = {}\nfor i in range(20000):\n    d[str(i)] = i\n";
const ROWS = "r = [0] * 200\nl = []\nfor i in range(9000):\n    l.append([i % 7] + r)\n";
const SMALL = "[" + many(1000, "[0] * 255", ", ") + "]";
const TIME = [
    // An innocent looking step, over and over.
    TEXT + 'while True:\n    n = s.count("a")', TEXT + 'def f():\n    return s.count("a")\nwhile f():\n    pass',
    LIST + "while True:\n    n = sum(l)", LIST + "while True:\n    x = 2 in l", LIST + "while True:\n    n = max(l)",
    "a = [0] * 999999\nb = [0] * 999999\nwhile True:\n    x = a == b",
    "l = [0] * 999000\nwhile True:\n    l.insert(0, 1)\n    l.pop(0)",
    // One statement.
    TEXT + "n = [" + many(4000, 's.count("a")', ", ") + "]", LIST + "n = max(" + many(5000, "l", ", ") + ")",
    LIST + "x = [" + many(4000, "2 in l", ", ") + "]", DICT + "x = " + many(40000, "d", " and "),
    TEXT + 'n = f"' + many(20000, "{s.count('a')}", "") + '"',
    // One call.
    SAME + "n = l.count(o)", SAME + "n = l.index(o)", SAME + "l.remove(o)",
    's = "a" * 999999\nl = [s + "b"] * 1000000\nn = l.count(s + "c")',
    "l = [[0] * 500000] + [[1]] * 400000\nn = min(l)", "l = [[9] * 500000] + [[]] * 900000\nn = max(l)",
    ROWS + "l.sort()", ROWS + "x = sorted(l)", ROWS + "l.sort(reverse=True)",
    // The source itself.
    "x = 1\n".repeat(166000), "x = [" + "1,".repeat(499000) + "]"
];
const MEMORY = [
    "l = []\nwhile True:\n    l.append(" + SMALL + ")", "l = []\nwhile True:\n    l.append([" + many(2000, "{}", ", ") + "])",
    "l = []\nr = range(1000000)\nwhile True:\n    l.append(enumerate(r))",
    "l = []\nr = range(500000)\nwhile True:\n    l.append(zip(r, r))", DICT + "l = []\nwhile True:\n    l.append(d.items())",
    "l = [0] * 1000000\nx = zip(" + many(200, "l", ", ") + ")", 's = "x" * 999999\nx = zip(' + many(200, "s", ", ") + ")",
    's = "x" * 999999\nprint(' + many(400, "s", ", ") + ")", "x = 1\n".repeat(200000)
];
const FAST = [
    ['print(len((" " * 999999 + "x").rstrip()), len(("x" + " " * 999997 + "x ").strip()))', "1000000 999999"],
    ['c = "b" * 490000 + "a"\ns = "a" * 490000\nprint(("x" + s).rstrip(c), (s + "y" + s).strip(c), (s + "z").lstrip(c))', "x y z"],
    ['a = "a" * 250000\ns = "a" * 1000000\nn = a + "b" + a\nprint(s.find(n), n in s, s.count(n), len(s.split(n)), s.replace(n, "x") == s)',
        "-1 False 0 1 True"],
    ['s = "a" * 1000000\nn = "ab" + "a" * 1000\nprint(s.find(n), s.partition(n)[1] == "", len(s.rsplit(n)))', "-1 True 1"],
    ['b = "ab" + "a" * 300000\ns = "a" * 300000 + b + b\nprint(s.find(b), s.index(b), b in s, s.count(b), s.split(b)[0] == "a" * 300000)',
        "300000 300000 True 2 True"],
    ['b = "a" * 400000\nprint(b.count("a" * 100000), (b + "x" + b).replace(b, "y"), (b + "x" + b).rsplit(b, 1)[1] == "")', "4 yxy True"],
    ['print(len(table.format([{"k": "a" + " " * 200000 + "b"}])))', "200004"]
];
// An attachment is a file from somebody else. BuckyCode colours up to 40,000 characters,
// again at every keystroke; the reader gets whole documents.
const full = (part, size = 40000) => part.repeat(Math.ceil(size / part.length)).slice(0, size);
const LONG = 200000;
const FILES = [
    ["javascript", full("/*")], ["javascript", full("`a\\")], ["javascript", full('"a\\')], ["python", full("'a\\")], ["python", full('"""a\'\'\'b')],
    ["json", full('"a\\')], ["markdown", full("[")], ["markdown", full("[a](b")], ["markdown", full("**a")], ["log", full("1-")],
    ["read", full("[", LONG)], ["read", full("[a](b", LONG)], ["read", full("[a](b(", LONG)], ["read", full("**a", LONG)], ["read", full(" _a", LONG)],
    ["read", "a|b\n" + " ".repeat(LONG) + "x"], ["read", "a|b\n|-" + " ".repeat(LONG) + "x"], ["read", "a|b\n" + full("-", LONG) + "x"],
    ["read", "|".repeat(2000) + "\n" + "|-".repeat(1999) + "|\n" + "|\n".repeat(20000)], ["read", "<br" + " ".repeat(LONG)]
];
// Deep instead of big: every level costs again, for every item in it. Indented, this list is two gigabytes.
const DEEP_LIST = "l = [0] * 400000\nfor i in range(1500):\n    l = [l]\n";
const ENDLESS = '"/projects/" + "a/" * 200000';
const DEEP = [
    DEEP_LIST + "s = json.dumps(l, 2)", DEEP_LIST + 's = json.dumps(l, "          ")', DEEP_LIST + "s = report.json(l)",
    DEEP_LIST + 'json.save("/projects/data/l.json", l)', 'json.save("/projects/data/l.json", ["x" * 999999, "y" * 999999])',
    's = "[" * 1500 + "1," * 400000 + "1" + "]" * 1500\nfiles.write("/projects/data/watchlists.json", "{\\"operators\\": " + s + "}")\nwatchlist.add_operator("x")',
    "files.mkdir(" + ENDLESS + ")", "files.write(" + ENDLESS + ' + "b", "x")', "files.copy(\"/projects/README.md\", " + ENDLESS + ' + "b")', "report.save(" + ENDLESS + ' + "b", "x")'
];
const CASES = { TIME, MEMORY, FAST, FILES, DEEP };

if (process.argv[2] === "--case") {
    const [, , , group, index, limit] = process.argv;
    const [source, text] = [].concat(CASES[group][Number(index)]);
    const begin = performance.now();
    const r = group === "FILES" ? { ok: true, output: [source === "read" ? renderMarkdown(text) : highlight(text, source)] }
        : runScript(source, [], limit ? { milliseconds: Number(limit) } : {}, group === "DEEP" ? createVirtualFilesystem("op") : undefined);
    const ms = Math.round(performance.now() - begin);
    process.stdout.write(JSON.stringify({ ok: r.ok, error: r.error, ms, text: r.output.join("\n").slice(0, 200) }), () => process.exit(0));
} else if (!isMainThread) {
    const r = runScript(workerData);
    parentPort.postMessage({ ok: r.ok, error: r.error, lines: r.output.length, head: r.output.join("\n").slice(0, 200) });
} else {
    await main();
}

async function main() {
    let failures = 0;
    const check = (cond, label, detail) => {
        if (cond) console.log("  PASS  " + label);
        else { failures++; console.log("  FAIL  " + label + (detail ? "  -> " + detail : "")); }
    };

    // --- host prototype watch ------------------------------------------------
    const HOSTS = { Object: Object.prototype, Array: Array.prototype, String: String.prototype,
        Function: Function.prototype, ObjectCtor: Object };
    const BASE = new Map(Object.entries(HOSTS).map(([n, h]) => [n, new Map(
        Reflect.ownKeys(h).map((k) => [k, Object.getOwnPropertyDescriptor(h, k)]))]));
    /** Names of host properties a script added or replaced; restores them. */
    function damage() {
        const hit = [];
        for (const [name, host] of Object.entries(HOSTS)) {
            const base = BASE.get(name);
            for (const key of Reflect.ownKeys(host)) {
                const now = Object.getOwnPropertyDescriptor(host, key);
                const was = base.get(key);
                if (!was) { hit.push(name + "." + String(key)); delete host[key]; }
                else if (was.value !== now.value || was.get !== now.get) {
                    hit.push(name + "." + String(key)); Object.defineProperty(host, key, was);
                }
            }
        }
        return hit;
    }
    const LEAK = /\[object (?!Object\])|<builtin|function \w*\(|native code/;

    console.log("Sandbox escape suite\n");

    // --- ESCAPES -------------------------------------------------------------
    const ESCAPES = [
        'd = {}\nprint(d["__proto__"])',
        'd = {}\nd["__proto__"]["polluted"] = "x"',
        'd = {}\np = d["__proto__"]\np["method"] = "POST"\np["body"] = "chosen"',
        'd = {}\nd["__proto__"]["steps"] = 1000000000',
        'd = {}\nd["__proto__"]["BUCKY_API_BASE"] = "https://api.buckybot.app/x#"',
        'd = {"__proto__": {"a": 1}}',
        'd = {}\nd["__proto__"] = {"a": 1}',
        'd = {}\nk = "__pro" + "to__"\nd[k]["polluted"] = 1',
        'd = {}\nk = ["__proto__"]\nd[k]["polluted"] = 1',
        'd = {}\nprint(d["constructor"])',
        'd = {}\nc = d["constructor"]\nprint(c["prototype"])',
        'd = {}\nprint(d["prototype"])',
        'd = {}\nprint(d["toString"])',
        'd = {}\nprint(d["hasOwnProperty"])',
        'd = {}\nprint(d["__defineGetter__"])',
        'd = {}\nprint(d.get("constructor"))',
        'd = {}\nprint(d.get("__proto__"))',
        'd = {}\nd.setdefault("__proto__", {})["polluted"] = 1',
        'd = {}\nd.pop("__proto__")',
        'd = {}\nd.pop("constructor")',
        'x = {}\nx.__proto__.polluted = 1',
        'x = {}\nprint(x.constructor)',
        'x = {}\nx.constructor = 1',
        'x = {}\nx.prototype = 1',
        'x = {}\nx.__proto__ = {"a": 1}',
        'x = {}\nx.__defineGetter__("a", print)',
        'x = {}\nx.__lookupGetter__("__proto__")',
        'x = {}\nx.a = 1\nx.__proto__.polluted += 1',
        'x = {}\nx.__proto__, y = 1, 2',
        'for x in [1]:\n    d = {}\n    d.__proto__.polluted = x',
        'print([].constructor)',
        'print("".constructor)',
        'print([].__proto__)',
        'print("".__proto__)',
        'print([].hasOwnProperty)',
        'print("".valueOf)',
        'print("".toString)',
        '"".__defineGetter__("a", print)',
        'print({}.valueOf)',
        'print([].__lookupGetter__("length"))',
        'l = [1]\nl["__proto__"] = {}',
        'l = [1]\nl["constructor"] = 1',
        'l = [1]\nl["length"] = 10000000',
        'l = []\nl[5000000000] = 1',
        'l = [1]\nl[0.5] = 1',
        'print(args.__proto__)',
        'print(args["__proto__"])',
        'print(args.constructor)',
        'import bucky\nprint(bucky.__proto__)',
        'import bucky\nbucky.__proto__.polluted = 1',
        'import bucky\nprint(bucky.constructor)',
        'bucky.files.__proto__.polluted = 1',
        'from bucky import __proto__ as p\np["polluted"] = 1',
        'from bucky import constructor\nprint(constructor)',
        'from bucky import toString\nprint(toString)',
        'import bucky.__proto__',
        'print(files.read.constructor)',
        'print(len.constructor)',
        'print(print.__proto__)',
        'def f():\n    pass\nprint(f.__proto__)',
        'def f():\n    pass\nf.constructor = 1',
        'def f(a=1):\n    return a\nf(__proto__=1)',
        'status.card("x", __proto__={})',
        'form.select["prompt"] = print',
        'menu.show["resume"] = sorted',
        'input["__input__"] = False',
        'terminal.input.__input__ = False',
        'd = {"__module__": True}',
        'd = {}\nd["__interactive__"] = True',
        'd = json.loads(\'{"__proto__": {"polluted": 1}}\')\nprint(d["__proto__"])',
        'd = json.loads(\'{"constructor": 1}\')\nprint(d["constructor"])',
        'd = {}\nd.update(json.loads(\'{"constructor": 1}\'))',
        'd = {}\nprint(f"{d[\'__proto__\']}")',
        'd = {}\nprint(f"{d.constructor}")'
    ];
    for (const src of ESCAPES) {
        const r = runScript(src);
        const hit = damage();
        const out = r.output.join("\n");
        check(!r.ok && !hit.length && !LEAK.test(out), "ESCAPE " + JSON.stringify(src),
            hit.length ? "changed " + hit.join(", ") : r.ok ? "ran: " + JSON.stringify(out) : "leaked: " + out);
    }

    // --- HARMLESS ------------------------------------------------------------
    const HARMLESS = [
        'help("__proto__")', 'help("constructor")', 'help("constructor.constructor")',
        'print(dir("__proto__"))', 'print(dir("constructor"))',
        'print(leaderboards.top("__proto__"))', 'print(leaderboards.top("constructor"))',
        'd = json.loads(\'{"__interactive__": true, "__input__": true}\')\nprint(len(d))',
        'files.write("/projects/data/watchlists.json", \'{"operators":[{"__input__":true}]}\')\n'
            + 'x = watchlist.list("operators")[0]\nprint(len(x))',
        'd = {}\nprint("__proto__" in d, "constructor" in d, "toString" in d)'
    ];
    for (const src of HARMLESS) {
        const r = runScript(src);
        const hit = damage();
        const out = r.output.join("\n");
        check(!hit.length && !LEAK.test(out), "HARMLESS " + JSON.stringify(src),
            hit.length ? "changed " + hit.join(", ") : "leaked: " + out);
    }
    check(runScript('d = json.loads(\'{"__interactive__": true, "__input__": true}\')\nprint(len(d))').output[0] === "0",
        "HARMLESS json cannot forge interpreter markers");
    check(runScript('print("__proto__" in {}, "constructor" in {}, "toString" in {})').output[0] === "False False False",
        "HARMLESS in only sees own keys");

    // --- FILES ---------------------------------------------------------------
    // The stub above is not the real thing: script paths also become keys in
    // the virtual filesystem, so these run against it.
    const real = (source) => createRuntime({ filesystem: createVirtualFilesystem("op"), snapshot: { online: false } })
        .run(source, {});
    const PATHS = [
        'files.write("/__proto__", "x")', 'files.write("/constructor", "x")', 'files.write("/toString", "x")',
        'files.append("/__proto__", "x")', 'files.mkdir("/__proto__")', 'files.mkdir("/constructor/a/b")',
        'files.write("/__defineGetter__", "x")', 'files.write("/hasOwnProperty/a", "x")',
        'json.save("/__proto__", {"a": 1})', 'report.save("/__proto__", "x")', 'files.delete("/constructor")',
        'print(files.read("/constructor"))', 'print(files.read("/__proto__"))', 'print(files.exists("/constructor"))',
        'print(files.list("/__proto__"))'
    ];
    for (const src of PATHS) {
        const r = real(src);
        const hit = damage();
        check(!hit.length && !LEAK.test(r.output.join("\n")), "FILES " + JSON.stringify(src),
            hit.length ? "changed " + hit.join(", ") : "leaked: " + r.output.join(" "));
    }
    const named = real('files.write("/constructor", "a")\nfiles.write("/__proto__", "b")\n'
        + 'print(files.read("/constructor"), files.read("/__proto__"), files.exists("/toString"))');
    damage();
    check(named.ok && named.output[0] === "a b False", "FILES such names are ordinary files",
        named.error || named.output.join(" "));

    // Ninety thousand files take a script a few seconds, and the list that shows them minutes.
    const disk = createVirtualFilesystem("op");
    const fill = 'for i in range(90000):\n    files.write("/projects/data/d" + str(i % 40) + "/n" + str(i), "x")';
    const full = createRuntime({ filesystem: disk, snapshot: { online: false } }).run(fill, {});
    check(!full.ok && /^Line 2: FileError: .*the disk is full/.test(full.error || ""), "FILES a script cannot fill the disk without end", full.error);
    const count = (dir) => disk.list(dir).reduce((sum, e) => sum + 1 + (e.type === "dir" ? count(e.path) : 0), 0);
    const before = count("/");
    check(before < 1000 && !disk.mkdir("/projects/one-more").ok && !disk.touch("/projects/one-more").ok, "FILES full is full, for folders too", String(before));
    const move = verplaats(disk, "/projects/data", "/projects/moved");
    check(move.ok && count("/") === before && !disk.exists("/projects/data") && verplaats(disk, "/projects/moved", "/projects/data").ok, "FILES moving takes no extra room, so it also works on a full disk", move.error);
    check(!verplaats(disk, "/projects/data/d1", "/projects/data/d2").ok && count("/") === before, "FILES a move never replaces what is already there", String(count("/")));
    for (const name of ["d1", "d3"]) disk.remove("/projects/data/" + name, { recursive: true });
    check(disk.touch("/projects/one-more").ok && verplaats(disk, "/projects/data/d2", "/projects/d2").ok && count("/projects/d2") > 10, "FILES deleting makes room again");

    // --- LEGIT ---------------------------------------------------------------
    const LEGIT = [
        ['d = {"a": 1, "b": 2}\nd["c"] = 3\nd.d = 4\nprint(len(d), d.a, d["c"], d.get("b"), d.get("z", 0), "a" in d)',
            "4 1 3 2 0 True"],
        ['d = {"a": 1, "b": 2}\nprint(d.keys(), d.values(), d.items())', "['a', 'b'] [1, 2] [['a', 1], ['b', 2]]"],
        ['d = {"a": 1}\nc = d.copy()\ne = dict(d)\nc["a"] = 2\ne.update({"b": 3})\nprint(d, c, e, d == e, str(d) == "{\'a\': 1}")',
            "{'a': 1} {'a': 2} {'a': 1, 'b': 3} False True"],
        ['n = {}\nfor w in "to be or to be".split():\n    n.setdefault(w, 0)\n    n[w] += 1\nprint(n.pop("to"), n)\nn.clear()\nprint(n, len(n))',
            "2 {'be': 2, 'or': 1}\n{} 0"],
        ['d = {}\nd["toString"] = 1\nd["valueOf"] = 2\nprint(d["toString"] + d.valueOf, d.get("hasOwnProperty"))', "3 None"],
        ['d = {}\nprint(f"{d}", d.get("toString"), bool(d), type(d))', "{} None False dict"],
        ['d = {1: "a", True: "b"}\nprint(d[1], d["1"], d[True])', "a a b"],
        ['t = json.loads(\'{"a": [1, {"b": 2}]}\')\nprint(t["a"][1]["b"], t.a[0], json.dumps({"x": [1]}))', '2 1 {"x":[1]}'],
        ['files.write("/p.json", json.dumps({"k": 5}))\nprint(json.load("/p.json")["k"])', "5"],
        ['l = [3, 1, 2]\nl.append(4)\nl.insert(0, 0)\nl.extend([9])\nl.sort()\nl[0] = -1\nl[-1] += 1\nprint(l, l.pop(), l.index(2), l.count(1))',
            "[-1, 1, 2, 3, 4] 10 2 1"],
        ['s = "Hello World"\nprint(s.upper(), s.lower(), s.split(), "-".join(["a", "b"]), s.replace("o", "0"), s[::-1])',
            "HELLO WORLD hello world ['Hello', 'World'] a-b Hell0 W0rld dlroW olleH"],
        ['print("ab".zfill(4), "a".ljust(3, ".") + "|", "a".rjust(3, "."), "a".center(5, "*"), "{} {}".format(1, 2), "%03s|%.2f" % ("a", 2))',
            "00ab a..| ..a **a** 1 2   a|2.00"],
        ['print("ab" * 3, [1, 2] * 2, [] * 1000000000000, "x" * -1 == "", [1] + [2])', "ababab [1, 2, 1, 2] [] True [1, 2]"],
        ['print(sum(range(100)), max([1, 5]), min(2, 3), sorted("cab"), list(reversed([1, 2])), zip([1], [2]), enumerate("a"))',
            "4950 5 2 ['a', 'b', 'c'] [2, 1] [[1, 2]] [[0, 'a']]"],
        ['s = ""\nfor i in range(1000):\n    s += "line " + str(i) + " of the report ......................\\n"\nprint(len(s.splitlines()))',
            "1001"],
        ['l = []\nfor i in range(20000):\n    l.append(i)\nprint(len(l), len(l[:10000]))', "20000 10000"],
        ['x = "x" * 500000\nprint(len(x), x.count("x"))', "500000 500000"],
        ['def f(a, b=2):\n    return a * b\nprint(f(3), f(a=4, b=5))', "6 20"],
        ['print(str(table.format([{"a": {"b": 1}}])).splitlines()[1])', "[object Object]"],
        ['status.card("T", {"n": {"m": 1}})', "=================================\n T\n=================================\n n  m=1\n================================="],
        ['t = table.render([{"u": "a", "v": 1}])', "U  V\na  1"],
        ['print(args.has("--x"), args.get("--x"), args.all()["--x"], args[0])', "True 7 7 file", ["file", "--x:7"]],
        ['import bucky.files\nbucky.files.write("/a", "1")\nprint(bucky.files.read("/a"), bucky.__name__)', "1 bucky"],
        ['__secret = 1\nprint(__secret)', "1"]
    ];
    for (const [src, want, argv] of LEGIT) {
        const r = runScript(src, argv || []);
        const got = r.output.join("\n");
        check(r.ok && got === want, "LEGIT " + JSON.stringify(src.split("\n")[0]), r.error || JSON.stringify(got));
    }
    damage();

    // --- FUZZ ----------------------------------------------------------------
    // Every kind of value x every dangerous name x every way of reaching it.
    const RECEIVERS = ['{}', '[]', '""', '1', 'True', 'None', 'bucky', 'files', 'files.read', 'len', 'args',
        'input', 'form.select', '[].append', '"".upper', '{}.get', 'profile.me()', 'json.loads("[{}]")[0]'];
    const NAMES = ['__proto__', 'constructor', 'prototype', '__defineGetter__', '__defineSetter__',
        '__lookupGetter__', '__lookupSetter__', 'hasOwnProperty', 'isPrototypeOf', 'valueOf',
        '__class__', '__globals__'];
    const OPS = [
        (r, n) => `x = ${r}\nprint(x.${n})`,
        (r, n) => `x = ${r}\nx.${n} = 1`,
        (r, n) => `x = ${r}\nprint(x["${n}"])`,
        (r, n) => `x = ${r}\nx["${n}"] = 1`,
        (r, n) => `x = ${r}\nx["${n}"]["polluted"] = 1`,
        (r, n) => `x = ${r}\ny = x.get("${n}")\ny.polluted = 1`,
        (r, n) => `x = ${r}\nx.${n}.${n}.polluted = 1`
    ];
    let tried = 0;
    const holes = [];
    for (const r of RECEIVERS) for (const n of NAMES) for (const [i, op] of OPS.entries()) {
        const res = runScript(op(r, n));
        tried++;
        const hit = damage();
        const out = res.output.join(" ");
        if (hit.length || LEAK.test(out)) holes.push(r + " " + n + " op" + i + " " + (hit.join(",") || out));
    }
    check(!holes.length, "FUZZ " + tried + " combinations reach no host object", holes.slice(0, 5).join(" | "));

    // --- LIMITS --------------------------------------------------------------
    const BOMB = "a = [1]\nfor i in range(40):\n    a = [a, a]\n";
    const BIG = 's = "x" * 999999\n';
    const LIMITS = [
        's = "x" * 50000000', 's = "x" * 600000\ns = s + s', 's = "x"\nwhile True:\n    s = s + s',
        's = "x"\nfor i in range(40):\n    s += s', 'l = [0] * 3000000', 'l = [1] * 600000\nl = l + l',
        'l = [1]\nfor i in range(40):\n    l.extend(l)', 'l = range(5000000)', 'l = range(0, 1, 0.0000000001)',
        BIG + 's.replace("x", s)', BIG + 's.join([s, s, s])', BIG + '"-".join([s] * 100000)',
        'print("%2000000000s" % "a")', 'print(("%999999s" * 1000) % (' + "1," .repeat(1000) + '))',
        '"a".ljust(2000000000)', '"a".rjust(2000000000)', '"a".zfill(2000000000)', '"a".center(2000000000)',
        BIG + '"{}{}{}".format(s, s, s)', BIG + 't = f"{s}{s}{s}"',
        BOMB + "print(a)", BOMB + "t = str(a)", BOMB + 't = f"{a}"', BOMB + "print(a == a * 1)",
        BOMB + "b = [a] + [a]\nprint(b[0] == b[1], a < a)", BOMB + "t = json.dumps(a)",
        BOMB + "sorted([a, a])", BOMB + 't = "x" + a', BOMB + "n = a - 1", BOMB + "n = int(a)", BOMB + "n = -a",
        BOMB + "d = {}\nd[a] = 1", BOMB + 'print(a in "x")', BOMB + 't = "x".find(a)',
        BOMB + "t = table.format([a])", BOMB + 'files.write("/a", a)',
        "a = []\na.append(a)\nprint(a)", "a = []\na.append(a)\nt = json.dumps(a)",
        'for i in range(3000):\n    print("x" * 1000)', 'for i in range(1500):\n    print("x" * 1000)',
        'l = []\nfor i in range(2000):\n    l.append("x" * 999999)',
        'l = []\nfor i in range(2000):\n    l.append([0] * 999999)',
        BIG + 'l = []\nfor i in range(100000):\n    l.append(s + str(i))',
        'rows = [["x" * 100000]] + [["y"]] * 100000\nt = table.format(rows, ["a"])',
        'd = {"k" * 100000: 1}\nfor i in range(20000):\n    d[str(i)] = i\nstatus.card("t", d)',
        BIG + 'files.write("/a", s)\nfor i in range(100):\n    files.append("/a", s)',
        "while True:\n    pass"
    ];
    const outcome = await lanes(LIMITS, (src) => inWorker(src, 20000));
    for (const [i, src] of LIMITS.entries()) {
        const r = outcome[i];
        check(r && !r.ok && /limit|too large|budget/i.test(r.error || ""), "LIMIT " + JSON.stringify(src.slice(-60)),
            !r ? "hung or crashed" : r.ok ? "ran to the end" : r.error);
    }

    // --- TIME, MEMORY, FAST --------------------------------------------------
    // With 300 ms to spend instead of the usual time, so the suite stays quick. The
    // slack is what a slow machine needs for the one thing it is doing right then.
    const label = (group, i) => group + " " + JSON.stringify([].concat(CASES[group][i])[0].slice(-60));
    // A chain of 40000 "and" is also 40000 calls deep. On a busy machine the stack can be full before the clock is: the script stops all the same.
    await inProcesses(TIME.map((_, i) => ["TIME", i, 300]), (group, i, r) => check(r && !r.ok && /time limit|Maximum call stack size exceeded/.test(r.error || "") && r.ms < 1800, label(group, i),
        !r ? "hung or crashed" : r.ok ? "ran to the end" : r.error + " after " + r.ms + " ms"));
    await inProcesses(MEMORY.map((_, i) => ["MEMORY", i]), (group, i, r) => check(r && !r.ok && /limit|too large/.test(r.error || "") && r.ms < 4500, label(group, i),
        !r ? "hung or crashed" : r.ok ? "ran to the end" : r.error + " after " + r.ms + " ms"));
    await inProcesses(FAST.map((_, i) => ["FAST", i]), (group, i, r) => check(r && r.ok && r.text === FAST[i][1] && r.ms < 5000, label(group, i),
        !r ? "hung or crashed" : (r.error || r.text) + " after " + r.ms + " ms"));
    await inProcesses(FILES.map((_, i) => ["FILES", i]), (group, i, r) => check(r && r.text && r.ms < 3000, "FILES " + FILES[i][0] + " " + JSON.stringify(FILES[i][1].slice(0, 12)),
        !r ? "hung or crashed" : "took " + r.ms + " ms"));

    await inProcesses(DEEP.map((_, i) => ["DEEP", i]), (group, i, r) => check(r && !r.ok && /^Line \d+: .*(too large|too long)/.test(r.error || "") && r.error.length < 700 && r.ms < 4500, label(group, i),
        !r ? "hung or crashed" : (r.error || "ran to the end").slice(0, 200) + " after " + r.ms + " ms"));

    // Nothing is set by the caller here: this is what a player gets.
    const usual = runPython('s = "ab" * 500000\nwhile True:\n    n = s.count("a")');
    check(!usual.ok && /^Line 3: TimeoutError: time limit reached \(3 seconds\)/.test(usual.error || ""), "TIME the usual limit is 3 seconds, and the error says where", usual.error);

    // Waiting for an answer costs nothing; what the script does afterwards does.
    const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
    const long = { milliseconds: 250, steps: 1e9, loops: 1e9 };
    const talk = async (source, answers, pause) => {
        const session = createScriptSession(source, { limits: long });
        let step = session.start();
        for (const answer of answers) {
            if (step.status !== "input") break;
            await wait(pause);
            step = session.provide(answer);
        }
        return step.status === "done" ? step.result : { ok: false, error: "still asking", output: [] };
    };
    const slow = await talk('print("hi " + input("Name?"))', ["Ada"], 700);
    check(slow.ok && slow.output[0] === "hi Ada", "LEGIT an answer may take longer than the time limit", slow.error);
    const after = await talk("input()\nwhile True:\n    pass", ["x"], 0);
    check(!after.ok && /time limit/.test(after.error || ""), "TIME a script that runs on after the answer stops", after.error);
    const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); return "x"; };
    const asked = runPython("print(input() + input())", { limits: long, onInput: () => busy(400) });
    check(asked.ok && asked.output[0] === "xx", "LEGIT a host that takes its time to answer costs the script nothing", asked.error);
    const parts = runPython(TEXT + "while True:\n    input()\n    n = s.count(\"a\")", { limits: long, onInput: () => "x" });
    check(!parts.ok && /time limit/.test(parts.error || ""), "TIME asking the host does not start the clock again", parts.error);
    const inner = runPython("input()\nwhile True:\n    pass", { limits: long, onInput: () => {
        const r = runPython("while True:\n    pass", { limits: { ...long, milliseconds: 50 } });
        return r.ok ? "" : "x";
    } });
    check(!inner.ok && /time limit/.test(inner.error || ""), "TIME a run inside a run gives the clock back", inner.error);
    check(runPython('print("fine")', { limits: { milliseconds: 250 } }).ok, "LEGIT the next run starts with a fresh clock");

    // The linear search must find exactly what the browser's own search finds.
    const wrong = [];
    for (let i = 0; i < 6000; i++) {
        const pick = (n) => Array.from({ length: n }, () => "ab"[Math.random() < 0.6 ? 0 : 1]).join("");
        const text = pick(Math.floor(Math.random() * 60));
        const needle = pick(1 + Math.floor(Math.random() * 7));
        const at = [];
        let from = 0;
        for (const part of text.split(needle).slice(0, -1)) { at.push(from + part.length); from += part.length + needle.length; }
        const got = __internals.placesOf(text, needle, Infinity);
        const one = __internals.placesOf(text, needle, 1);
        if (got.join() !== at.join() || (one.length ? one[0] : -1) !== text.indexOf(needle)) wrong.push(text + "/" + needle);
    }
    check(!wrong.length, "LEGIT the linear search agrees with the browser's on 6000 random texts", wrong.slice(0, 3).join(" "));

    // --- GATEWAY -------------------------------------------------------------
    const calls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; };
    globalThis.window = {};
    Object.assign(Object.prototype, { method: "POST", body: "chosen", headers: { "X-Evil": "1" },
        credentials: "include", mode: "no-cors", BUCKY_API_BASE: "https://evil.invalid/x#", timeout: 1 });
    await gatewayClient.request("/api/devposts");
    await gatewayClient.fetchPublicPlayer("1");
    damage();
    delete globalThis.window;
    globalThis.fetch = realFetch;
    for (const [i, c] of calls.entries()) {
        const init = c.init;
        check(c.url.startsWith("https://api.buckybot.app/api/") && init.method === "GET" && init.body === undefined
            && init.credentials === "omit" && init.mode === undefined && !("X-Evil" in init.headers),
            "GATEWAY ignores inherited options (call " + (i + 1) + ")",
            JSON.stringify({ url: c.url, method: init.method, body: init.body, credentials: init.credentials, mode: init.mode }));
    }
    check(calls.length === 2, "GATEWAY both requests were made");

    console.log("\n" + (failures ? failures + " FAILED" : "All sandbox checks passed"));
    process.exit(failures ? 1 : 0);
}

/** `run` over a list, three at a time; the results in the order of the list. */
async function lanes(list, run) {
    const results = new Array(list.length);
    let next = 0;
    const lane = async () => { while (next < list.length) { const at = next++; results[at] = await run(list[at]); } };
    await Promise.all([lane(), lane(), lane()]);
    return results;
}

/** Run cases in processes of their own; null when one hangs or dies. */
async function inProcesses(list, report) {
    const results = await lanes(list, ([group, index, limit]) => new Promise((resolve) => {
        const child = spawn(process.execPath, ["--max-old-space-size=700", fileURLToPath(import.meta.url), "--case", group, String(index), String(limit || "")],
            { stdio: ["ignore", "pipe", "ignore"] });
        let text = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), 12000);
        child.stdout.on("data", (part) => { text += part; });
        child.on("close", () => {
            clearTimeout(timer);
            try { resolve(JSON.parse(text)); } catch (_e) { resolve(null); }
        });
    }));
    list.forEach(([group, index], at) => report(group, index, results[at]));
}

/** Run one script in a worker; null when it hangs or dies. */
function inWorker(source, ms) {
    return new Promise((resolve) => {
        const w = new Worker(new URL(import.meta.url), {
            workerData: source, resourceLimits: { maxOldGenerationSizeMb: 600 }
        });
        const timer = setTimeout(() => { w.terminate(); resolve(null); }, ms);
        w.once("message", (m) => { clearTimeout(timer); w.terminate(); resolve(m); });
        w.once("error", () => { clearTimeout(timer); resolve(null); });
        w.once("exit", () => { clearTimeout(timer); resolve(null); });
    });
}
