/**
 * Sandbox escape suite (headless).
 *
 * The script interpreter runs code that another player can supply (a mail
 * attachment), inside the signed-in page. These cases pin the boundary:
 *
 *   ESCAPES   must end in a displayed error and leave every host prototype alone
 *   HARMLESS  may succeed, but must not change or expose anything
 *   LIMITS    oversized values must end in a clear error, quickly
 *   LEGIT     ordinary scripts keep working
 *   GATEWAY   the fetch wrapper ignores inherited options
 *
 * Every script runs through the real runtime (interpreter + stdlib). LIMITS run
 * in a worker with a deadline, so a hang or a memory blow-up is a FAIL instead
 * of a stuck suite.
 *
 * Run:  bash site/vm/tests/run.sh
 */
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createRuntime } from "../core/runtime/index.js";
import { gatewayClient } from "../core/gatewayClient.js";
import { createVirtualFilesystem } from "../core/filesystem.js";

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

function runScript(source, argv = []) {
    return createRuntime({ filesystem: FS(), snapshot: { online: false } }).run(source, { argv });
}

if (!isMainThread) {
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
    for (const src of LIMITS) {
        const r = await inWorker(src, 20000);
        check(r && !r.ok && /limit|too large|budget/i.test(r.error || ""), "LIMIT " + JSON.stringify(src.slice(-60)),
            !r ? "hung or crashed" : r.ok ? "ran to the end" : r.error);
    }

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
