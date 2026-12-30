/**
 * Terminal: gewone bestandsopdrachten, en scripts draaien.
 *
 * Weggooien, verplaatsen en kopieren gaan langs handelingen.js, dezelfde dienst als Files: er wordt niets vervangen, weggooien is naar de
 * prullenbak, en van een paar namen tegelijk gaat alles door of niets.
 *
 * Een script op de voorgrond houdt de terminal bezet, ook als het op `input()` wacht. ps, jobs, top, status, kill en killall werken
 * dan gewoon door, een opdracht voor bestanden krijgt "Terminal busy", en elke andere regel is het antwoord voor het script. Met `&`
 * erachter draait het op de achtergrond. De interpreter komt pas binnen bij het eerste script (diensten.js).
 *
 * Zoeken is letterlijk, met alleen `*` als joker en zonder reguliere expressie op wat iemand typt: zo kan een vreemd patroon de tab
 * niet laten hangen.
 */
import { basis, dicht, kort as kortPad, mapVan, naamFout, plak, vast } from "../bestanden.js";
import { h, zetMaten } from "../dom.js";
import { icoon } from "../icons.js";
import { grootte } from "../status.js";
import { citeer, deel, past, vlaggen, vulAan } from "../terminal/woorden.js";

const MAX_REGELS = 1500;
const MAX_TEKST = 200000;
/** Zoveel namen laat Tab er zien. */
const MAX_KEUZES = 60;
/** Werkt ook terwijl een script wacht: hiermee beheer je het. */
const BEHEER = new Set(["ps", "jobs", "top", "status", "kill", "killall"]);
/** Deze woorden zijn nooit een antwoord aan een script. Je denkt dan dat je in de terminal zit, en dat zeggen we. */
const NIET_NU = new Set(["ls", "cd", "pwd", "cat", "mkdir", "touch", "edit", "open", "files", "browser", "chmod", "python", "python3", "run", "find", "tree", "du", "head", "tail", "grep", "rm", "rmdir", "mv", "cp"]);
const EIND = new Set(["terminated", "completed", "failed"]);
/** Screen reader mode, per apparaat. Zoveel regels leest hij van een uitkomst hardop; de rest lees je zelf in de uitvoer. */
const LEZER = "terminal.reader";
const LEES_REGELS = 30;
/** De regels van een stuk uitvoer, zoals je ze voorleest. */
const regelsVan = (knoop) => {
    if (knoop.matches(".os-term-paren")) return [...knoop.children].map((p) => p.textContent);
    if (knoop.matches("table")) return [...knoop.rows].map((r) => [...r.cells].map((c) => c.textContent).join(", "));
    return knoop.textContent.split("\n");
};

const HULP = [
    ["Files and folders", [
        ["ls [-alR] [folder]", "list a folder: -a hidden, -l details, -R everything below"], ["cd [folder]", "go to a folder, cd alone goes home"], ["pwd", "show where you are"],
        ["tree [folder]", "show a folder as a tree"], ["du [folder]", "show what takes up space"], ["find [folder] -name <text>", "names that match, * stands for anything"],
        ["cat <file>", "print a file"], ["head, tail [-n N] <file>", "first or last lines, ten unless you say so"], ["grep [-i] <text> <file>", "lines with a text, -i ignores capitals"],
        ["mkdir <folder>", "make a folder, and the ones above it"], ["touch <file>", "make an empty file"], ["echo <text> > <file>", "write a text to a file, >> adds to it"],
        ["mv <from> <to>", "move or rename, more names go into a folder"], ["cp [-r] <from> <to>", "copy, -r for a folder"],
        ["rm [-rf] <name>", "move to the Trash, -r for a folder"], ["rmdir <folder>", "the same, only if it is empty"], ["chmod +x <file>", "mark a script so ./ can run it"]]],
    ["Apps", [["open <name>", "open in Files or BuckyCode"], ["edit <file>", "open in BuckyCode, made if it is new"], ["files", "open Files"], ["browser [address]", "open the Browser, at an address if you like"]]],
    ["Scripts", [["run <file.py> [words]", "run a script, python does the same"], ["./<file.py>", "run it by its path, after chmod +x"], ["run <file.py> &", "run it in the background"],
        ["ps, jobs, top", "everything, or only what is running"], ["status [pid]", "one process in detail"], ["kill <pid>, killall <name>", "stop a process"], ["fg", "show what holds this terminal"]]],
    ["Also", [["history, clear, date, whoami, exit", "the usual"], ["Tab", "complete a command or a name, Shift + Tab leaves this field"], ["Up and Down", "earlier commands"], ["Ctrl + C", "stop the running script"]]]
];

const isPad = (woord) => /^(\.{1,2}|~)?\//.test(woord);

export const terminalApp = {
    id: "terminal",
    naam: "Terminal",
    icoon: "terminal",
    maat: [760, 480],
    vast: true,
    uitleg: "Commands for your files, and a place to run scripts.",
    maak(ctx) {
        const { fs, doen, verslag, diensten } = ctx;
        let map = fs.homePath;
        /** Het script dat de terminal bezet houdt: { naam, pid, vraag, stap }. `vraag` is null zolang het niet op een antwoord wacht. */
        let loopt = null;
        let motor = null;
        let weg = false;
        const oud = [];
        let bij = 0;
        const uitvoer = h("div", { class: "os-term-uit", role: "log", "aria-label": "Terminal output" });
        const waar = h("span", { class: "os-term-waar" });
        const ps = h("span", { class: "os-term-ps", "aria-hidden": "true" });
        const veld = h("input", { type: "text", "aria-label": "Command", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "go" });
        /** Ctrl+C als knop: op een telefoon is er geen Ctrl, en wie het niet kent zit anders vast in een menu. */
        const bStop = h("button", { type: "button", class: "os-term-stop", hidden: true, text: "Stop", onclick: () => { stopNu(); veld.focus({ preventScroll: true }); } });
        const scherm = h("div", { class: "os-term-scherm" }, uitvoer, h("div", { class: "os-term-rij" }, ps, veld, bStop));
        const hulp = h("div", { class: "os-term-hulp", role: "group", "aria-label": "Extra keys" });
        /* Screen reader mode (ontwerp-vm.md, 11): nieuwe uitvoer regel voor regel, met "Error" bij een fout. De log zwijgt dan zelf,
         * anders hoor je alles twee keer. Wat je zelf typte leest hij niet voor. */
        let lezer = ctx.opslag.waarde(LEZER) === true;
        let wachtrij = [];
        const spreek = h("div", { class: "os-lezer os-term-spreek", "aria-live": "polite" });
        const bLezer = h("button", { type: "button", class: "os-term-lezer", text: "Screen reader mode", onclick: () => {
            lezer = !lezer;
            zetLezer();
            ctx.opslag.opApparaat(LEZER, lezer || undefined);
            ctx.zeg(lezer ? "Screen reader mode on. New output is read line by line." : "Screen reader mode off.");
        } });
        const zetLezer = () => {
            bLezer.setAttribute("aria-pressed", String(lezer));
            uitvoer.setAttribute("aria-live", lezer ? "off" : "polite");
            if (!lezer) spreek.replaceChildren();
        };
        zetLezer();
        const el = h("div", { class: "os-term" }, h("div", { class: "os-term-balk" }, bLezer), scherm, hulp, spreek);
        function leesVoor(knoop) {
            if (!lezer || knoop.classList.contains("is-regel")) return;
            const voor = knoop.classList.contains("is-fout") ? "Error: " : "";
            if (!wachtrij.length) queueMicrotask(() => {
                const alles = wachtrij.splice(0);
                const meer = alles.length - LEES_REGELS;
                const deel = alles.slice(0, LEES_REGELS);
                if (meer > 0) deel.push(`${meer} more lines. Read them in the terminal output.`);
                if (!weg && lezer) spreek.replaceChildren(...deel.map((r) => h("div", { text: r })));
            });
            wachtrij.push(...regelsVan(knoop).filter((r) => r.trim()).map((r) => voor + r));
        }

        const kort = (p) => kortPad(fs, p);
        const abs = (p) => fs.resolve(map, p);
        const onder = () => { scherm.scrollTop = scherm.scrollHeight; };
        const voeg = (knoop) => {
            uitvoer.append(knoop);
            leesVoor(knoop);
            while (uitvoer.childElementCount > MAX_REGELS) uitvoer.firstElementChild.remove();
        };
        const zeg = (tekst, klasse) => voeg(h("div", { class: klasse, text: tekst }));
        const fout = (tekst) => zeg(tekst, "is-fout");
        const stil = (tekst) => zeg(tekst, "is-stil");
        const goed = (tekst) => zeg(tekst, "is-goed");
        /** Rijen van twee: naast elkaar als het past, anders onder elkaar. */
        const paren = (rijen) => voeg(h("div", { class: "os-term-paren" }, rijen.map(([a, b]) => h("p", {}, h("span", { text: a }), " ", h("span", { text: b })))));
        /** Namen in kolommen die net zo breed zijn als de langste naam, zoals ls dat doet. */
        const namenlijst = (namen, klasse = "") => {
            const el = h("div", { class: `is-lijst ${klasse}`, text: namen.join("\n") });
            zetMaten(el, { "column-width": `${Math.max(...namen.map((n) => n.length))}ch` });
            voeg(el);
        };
        const naamVan = (k) => `${k.name}${k.type === "dir" ? "/" : k.node && k.node.flags.executable ? "*" : ""}`;
        const zichtbaar = (p, alles) => fs.list(p).filter((k) => alles || !k.name.startsWith("."));

        function lees(cmd, p) {
            if (!p) return fout(`${cmd}: missing file operand`);
            const r = fs.read(abs(p));
            if (r.ok) return r.content;
            return fout(`${cmd}: ${p}: ${fs.isDir(abs(p)) ? "Is a directory" : "No such file or directory"}`);
        }
        const mapVoor = (cmd, p) => {
            const doel = p ? abs(p) : map;
            return fs.isDir(doel) ? doel : fout(`${cmd}: ${p}: ${fs.exists(doel) ? "Not a directory" : "No such file or directory"}`);
        };
        /** Mag hier een bestand of map met deze naam komen? Geeft het hele pad, of niets na een melding. */
        function plekVoor(cmd, p, bestaatMag) {
            if (!p) return fout(`${cmd}: missing name`);
            const doel = abs(p);
            if (dicht(fs, doel)) return fout(`${cmd}: ${p}: this folder is read only`);
            if (!fs.isDir(mapVan(doel))) return fout(`${cmd}: ${p}: no such folder to put it in`);
            const mis = bestaatMag && fs.exists(doel) ? null : naamFout(fs, mapVan(doel), basis(doel));
            return mis ? fout(`${cmd}: ${p}: ${mis}`) : doel;
        }

        const binnen = (p, q) => p === q || p.startsWith(`${q}/`);
        /** De paden bij een paar namen, als het met allemaal kan. Is er een naam mis, dan staat er waarom en gebeurt er niets. */
        function allemaal(cmd, namen, mis) {
            const fouten = namen.map((p) => [p, !p || !fs.exists(abs(p)) ? "No such file or directory" : mis(abs(p))]).filter(([, waarom]) => waarom);
            for (const [p, waarom] of fouten) fout(`${cmd}: ${p}: ${waarom}`);
            if (fouten.length && fouten.length < namen.length) stil("Nothing changed.");
            return fouten.length ? null : namen.map(abs);
        }
        const nietGelukt = (cmd, { error, pad }, p = pad && kort(pad)) => fout(`${cmd}: ${p ? `${p}: ` : ""}${error}`);
        /** rm en rmdir. Het gaat naar de prullenbak, en bij de melding staat Undo. */
        function naarBak(cmd, namen, mis) {
            const paden = allemaal(cmd, namen, (p) => (vast(fs, p) ? "that belongs to the system" : binnen(map, p) ? "you are in this folder" : mis(p)));
            if (!paden || !paden.length) return undefined;
            const r = doen.weg(paden);
            if (!r.ok) return nietGelukt(cmd, r);
            verslag.zeg("trashed", r);
            return goed(r.klaar.map((k) => `moved to the Trash: ${kort(k.van)}`).join("\n"));
        }
        /** mv en cp: naar een map die er is, of naar een nieuwe naam. */
        function naarPlek(cmd, args) {
            const { vlag, rest } = vlaggen(args);
            const kopie = cmd === "cp";
            if (rest.length < 2) return fout(`${cmd}: usage: ${cmd}${kopie ? " [-r]" : ""} <from> <to>`);
            const naar = rest.pop();
            const paden = allemaal(cmd, rest, (p) => kopie && fs.isDir(p) && !["r", "R", "a"].some((v) => vlag.has(v)) && "Is a directory. Use cp -r to copy a folder");
            if (!paden) return undefined;
            const doel = abs(naar);
            const inMap = Boolean(naar) && fs.isDir(doel);
            // Met een streep erachter bedoel je een map. Zonder die map kreeg het bestand anders haar naam.
            if (!inMap && (paden.length > 1 || !naar || naar.endsWith("/"))) return fout(`${cmd}: ${naar}: ${naar && fs.exists(doel) ? "Not a directory" : "No such file or directory"}`);
            const r = inMap ? doen[kopie ? "kopieer" : "verplaats"](paden, doel) : doen[kopie ? "kopieerNaar" : "hernoem"](paden[0], doel);
            if (!r.ok) return nietGelukt(cmd, r, r.pad ? kort(r.pad) : naar);
            if (!kopie) verslag.zeg(inMap ? "moved" : "renamed", r);
            return goed(r.klaar.map((k) => `${kopie ? "copied" : "moved"} ${kort(k.van)} to ${kort(k.pad)}`).join("\n"));
        }

        /* ---------- processen ---------- */
        const lijst = (soort) => (diensten.processen() ? diensten.processen()[soort]() : []);
        function tabel(titel, rijen) {
            stil(titel);
            if (!rijen.length) return stil("(no processes)");
            return voeg(h("table", { class: "os-term-tabel" }, h("thead", {}, h("tr", {}, ["PID", "STATE", "PROG", "OWNER", "NAME"].map((t) => h("th", { scope: "col", text: t })))),
                h("tbody", {}, rijen.map((p) => h("tr", { "data-staat": p.state }, [p.pid, p.state, p.progress != null ? `${p.progress}%` : "-", p.owner || "", `${p.name}${p.background ? " &" : ""}`].map((t) => h("td", { text: String(t) })))))));
        }
        const proces = (pid) => (diensten.processen() ? diensten.processen().get(parseInt(pid, 10)) : null);

        const OPDRACHT = {
            help() {
                for (const [kop, rijen] of HULP) {
                    zeg(kop, "is-kop");
                    paren(rijen);
                }
                stil("What you make here shows up right away in Files and BuckyCode.");
            },
            pwd: () => zeg(map),
            whoami: () => zeg(fs.username),
            date: () => zeg(new Date().toString()),
            clear: () => uitvoer.replaceChildren(),
            history: () => zeg(oud.map((r, i) => `${String(i + 1).padStart(4)}  ${r}`).join("\n")),
            exit: () => ctx.sluit(),
            ls(args) {
                const { vlag, rest: [p] } = vlaggen(args);
                const doel = abs(p || ".");
                const knoop = fs.get(doel);
                if (!knoop) return fout(`ls: cannot access '${p}': No such file or directory`);
                const lang = (k) => `${k.type === "dir" ? "d" : "-"}${k.node.flags.executable ? "x" : "-"}  ${(k.type === "dir" ? "-" : String(k.node.size)).padStart(7)}  ${naamVan(k)}`;
                const toon = (rijen) => {
                    if (!rijen.length) return stil("(empty)");
                    return vlag.has("l") ? zeg(rijen.map(lang).join("\n"), "") : namenlijst(rijen.map(naamVan));
                };
                if (knoop.type !== "dir") return toon([{ name: knoop.name, type: "file", node: knoop }]);
                const loop = (q) => {
                    zeg(`${kort(q)}:`, "is-kop");
                    const rijen = zichtbaar(q, vlag.has("a"));
                    toon(rijen);
                    for (const k of rijen) if (k.type === "dir") loop(k.path);
                };
                return vlag.has("R") ? loop(doel) : toon(zichtbaar(doel, vlag.has("a")));
            },
            cd([p]) {
                const doel = p ? abs(p) : fs.homePath;
                if (!fs.isDir(doel)) return fout(`cd: no such directory: ${p}`);
                map = doel;
                return undefined;
            },
            tree([p]) {
                const doel = mapVoor("tree", p);
                if (!doel) return;
                const regels = [kort(doel)];
                const loop = (m, voor) => fs.list(m).forEach((k, i, alle) => {
                    const eind = i === alle.length - 1;
                    regels.push(`${voor}${eind ? "└ " : "├ "}${naamVan(k)}`);
                    if (k.type === "dir") loop(k.path, `${voor}${eind ? "  " : "│ "}`);
                });
                loop(doel, "");
                zeg(regels.join("\n"));
            },
            du([p]) {
                const doel = abs(p || ".");
                if (!fs.exists(doel)) return fout(`du: '${p}': No such file or directory`);
                const som = (q) => (fs.isDir(q) ? fs.list(q).reduce((s, k) => s + som(k.path), 0) : fs.get(q).size);
                const onderdelen = fs.isDir(doel) ? fs.list(doel).filter((k) => k.type === "dir").map((k) => k.path) : [];
                return zeg([...onderdelen, doel].map((q) => `${grootte(som(q)).padStart(9)}  ${kort(q)}`).join("\n"));
            },
            find(args) {
                const { waarde, rest: [een] } = vlaggen(args, "-name");
                // `find <map>`, `find <map> -name <tekst>`, en korter: `find <tekst>` zoekt vanaf hier.
                const isPlek = een !== undefined && fs.exists(abs(een));
                if (een !== undefined && !isPlek && waarde["-name"] !== undefined) return fout(`find: '${een}': No such file or directory`);
                const patroon = waarde["-name"] ?? (isPlek ? "" : een ?? "");
                const raak = [];
                const loop = (q) => {
                    if (past(basis(q), patroon)) raak.push(kort(q));
                    if (fs.isDir(q)) for (const k of fs.list(q)) loop(k.path);
                };
                loop(isPlek ? abs(een) : map);
                return raak.length ? zeg(raak.join("\n")) : stil("(no matches)");
            },
            cat(args) { for (const p of args.length ? args : [""]) { const t = lees("cat", p); if (t !== undefined) (t ? zeg : stil)(t || "(empty file)"); } },
            head: (args) => stuk("head", args),
            tail: (args) => stuk("tail", args),
            grep(args) {
                const { vlag, rest: [wat, p] } = vlaggen(args);
                if (!wat || !p) return fout("grep: usage: grep [-i] <text> <file>");
                const t = lees("grep", p);
                if (t === undefined) return undefined;
                const klein = (s) => (vlag.has("i") ? s.toLowerCase() : s);
                const raak = t.split("\n").filter((r) => klein(r).includes(klein(wat)));
                return raak.length ? zeg(raak.join("\n")) : stil("(no matches)");
            },
            mkdir(args) {
                // Mappen erboven maakt hij altijd; wie uit gewoonte -p typt krijgt dus geen map die "-p" heet.
                const { rest } = vlaggen(args);
                if (!rest.length) fout("mkdir: missing directory operand");
                for (const p of rest) {
                    let plek = "/";
                    let mis = dicht(fs, abs(p)) ? "this folder is read only" : fs.exists(abs(p)) ? "already exists" : null;
                    for (const deel of abs(p).split("/").filter(Boolean)) {
                        const nieuw = plak(plek, deel);
                        if (!fs.exists(nieuw)) mis ??= naamFout(fs, plek, deel);
                        else if (!fs.isDir(nieuw)) mis ??= `${kort(nieuw)} is a file`;
                        plek = nieuw;
                    }
                    const r = mis ? { error: `${p}: ${mis}` } : fs.mkdir(plek, { recursive: true, owner: fs.username, source: "mkdir" });
                    if (r.ok) goed(`created directory ${kort(plek)}`);
                    else fout(`mkdir: ${r.error}`);
                }
            },
            touch(args) {
                if (!args.length) fout("touch: missing file operand");
                for (const p of args) {
                    const doel = plekVoor("touch", p, true);
                    if (!doel) continue;
                    const r = fs.touch(doel, { owner: fs.username, source: "touch" });
                    if (r.ok) goed(`touched ${kort(doel)}`);
                    else fout(`touch: ${r.error}`);
                }
            },
            echo: (args) => zeg(args.join(" ")),
            mv: (args) => naarPlek("mv", args),
            cp: (args) => naarPlek("cp", args),
            rm(args) {
                const { vlag, rest } = vlaggen(args);
                if (!rest.length) return fout("rm: missing name");
                const diep = vlag.has("r") || vlag.has("R");
                return naarBak("rm", vlag.has("f") ? rest.filter((p) => p && fs.exists(abs(p))) : rest, (p) => fs.isDir(p) && !diep && "Is a directory. Use rm -r to move a folder to the Trash");
            },
            rmdir(args) {
                const { rest } = vlaggen(args);
                if (!rest.length) return fout("rmdir: missing folder");
                return naarBak("rmdir", rest, (p) => (!fs.isDir(p) ? "Not a directory" : fs.list(p).length > 0 && "Directory not empty. Use rm -r to move it with everything in it"));
            },
            chmod([hoe, p]) {
                if (!hoe || !p) return fout("chmod: usage: chmod +x <file>");
                if (hoe !== "+x" && hoe !== "-x") return fout(`chmod: unsupported mode '${hoe}' (use +x or -x)`);
                const doel = abs(p);
                if (!fs.exists(doel)) return fout(`chmod: cannot access '${p}': No such file or directory`);
                if (fs.isDir(doel)) return fout(`chmod: '${p}': Is a directory`);
                fs.setFlag(doel, "executable", hoe === "+x");
                return goed(`${hoe === "+x" ? "marked executable" : "cleared executable bit"}: ${kort(doel)}`);
            },
            open([p]) {
                if (p === "files" && !fs.exists(abs(p))) return OPDRACHT.files();
                const doel = abs(p || ".");
                if (!fs.exists(doel)) return fout(`open: ${p}: No such file or directory`);
                return ctx.openPad(doel);
            },
            files() { ctx.open("files"); },
            edit([p]) {
                if (!p) return fout("edit: missing file operand");
                if (fs.isDir(abs(p))) return fout(`edit: ${p}: Is a directory`);
                const doel = fs.exists(abs(p)) ? abs(p) : plekVoor("edit", p);
                if (!doel) return undefined;
                const r = fs.exists(doel) ? { ok: true } : fs.touch(doel, { owner: fs.username, source: "edit" });
                return r.ok ? ctx.open("buckycode", { pad: doel }) : fout(`edit: ${r.error}`);
            },
            browser(args) { ctx.open("browser", { adres: args.join(" ").trim() }); },

            run: (args, achter) => script("run", args, achter),
            python: (args, achter) => script("python", args, achter),
            python3: (args, achter) => script("python", args, achter),
            ps: () => tabel("PROCESSES", lijst("list")),
            jobs: () => tabel("JOBS (active)", lijst("active")),
            top() {
                const s = diensten.processen() ? diensten.processen().stats() : { total: 0 };
                stil(`tasks ${s.total}, running ${s.running || 0}, waiting ${s.waiting || 0}, sleeping ${s.sleeping || 0}, done ${(s.completed || 0) + (s.failed || 0) + (s.terminated || 0)}`);
                tabel("ACTIVE", lijst("active"));
            },
            status([pid]) {
                const p = pid ? proces(pid) : diensten.processen() && diensten.processen().foreground();
                if (!p) return stil(pid ? `status: no such process: ${pid}` : "status: no active foreground process");
                stil(`PID ${p.pid}`);
                return paren([["NAME", p.name], ["STATE", p.state], ["OWNER", p.owner], p.progress != null && ["PROGRESS", `${p.progress}%`], ["ELAPSED", `${Math.max(0, Math.round(p.elapsedMs || 0))} ms`], p.exitCode != null && ["EXIT", String(p.exitCode)]].filter(Boolean));
            },
            kill([pid]) {
                if (!pid) return fout("kill: usage: kill <pid>");
                const p = proces(pid);
                if (!p) return fout(`kill: no such process: ${pid}`);
                return diensten.processen().kill(p.pid) ? goed(`terminated PID ${p.pid} (${p.name})`) : fout(`kill: PID ${p.pid} is already ${p.state}`);
            },
            killall([naam]) {
                if (!naam) return fout("killall: usage: killall <name>");
                const n = diensten.processen() ? diensten.processen().killall(naam) : 0;
                return n ? goed(`terminated ${n} process(es) named ${naam}`) : stil(`killall: no active process named ${naam}`);
            },
            fg() {
                const p = diensten.processen() && diensten.processen().foreground();
                stil(p ? `foreground: ${p.name} (PID ${p.pid}), ${p.state}` : "fg: no current job");
            },
            bg: () => stil("bg: put & after a command to run it in the background, for example: run scanner.py &")
        };

        function stuk(cmd, args) {
            const kortweg = args.find((a) => /^-\d+$/.test(a));
            const { waarde, rest: [p] } = vlaggen(args.filter((a) => a !== kortweg), "-n");
            const t = lees(cmd, p);
            if (t === undefined) return;
            const n = Math.max(1, parseInt(waarde["-n"] ?? (kortweg || "").slice(1), 10) || 10);
            const regels = t.replace(/\n$/, "").split("\n");
            zeg((cmd === "head" ? regels.slice(0, n) : regels.slice(-n)).join("\n"));
        }

        /* ---------- scripts ---------- */
        function script(cmd, [p, ...argv], achter) {
            if (!p) return fout(`${cmd}: usage: ${cmd} <file.py> [words]`);
            const doel = abs(p);
            if (!fs.exists(doel)) return fout(`${cmd}: can't open file '${p}': No such file or directory`);
            if (fs.isDir(doel)) return fout(`${cmd}: '${p}': Is a directory`);
            if (!/\.py$/i.test(doel)) return fout(`${cmd}: '${p}': not a runnable (.py) file`);
            return draai(doel, argv, achter);
        }
        /** Een pad als opdracht (`./tool.py`), zoals in een echte shell: dan moet het bestand uitvoerbaar gemaakt zijn. */
        function direct(p, argv, achter) {
            const k = fs.get(abs(p));
            if (!k) return fout(`${p}: No such file or directory`);
            if (k.type === "dir") return fout(`${p}: Is a directory`);
            if (!k.flags.executable) return fout(`${p}: Permission denied. Run this first: chmod +x ${p}`);
            if (!/\.py$/i.test(k.name)) return fout(`${p}: nothing in the VM can run this kind of file`);
            return draai(abs(p), argv, achter);
        }

        async function draai(pad, argv, achter) {
            const naam = basis(pad);
            const opties = { argv, user: diensten.speler, owner: "terminal", stdout: (r) => { zeg(r); onder(); }, notify: (kop, tekst) => ctx.meld(tekst ? `${kop}: ${tekst}` : String(kop)) };
            if (!achter) loopt = { naam, pid: null, vraag: null, stap: null };
            tekenPs();
            try {
                motor = await diensten.scripts(pad);
                if (weg) return;
                if (achter) await draaiAchter(pad, naam, opties);
                else {
                    motor.runBanner(naam).forEach(stil);
                    const s = await motor.startSession(pad, { ...opties, exclusive: true });
                    if (!s.ok) throw new Error(s.error);
                    if (weg) return void diensten.processen().kill(s.pid);
                    Object.assign(loopt, { pid: s.pid, stap: s.step });
                    stil(`PID ${s.pid} Started.`);
                    verder(s.step());
                }
            } catch (e) {
                fout(motor ? `run: ${e.message}` : "run: the script engine did not load. Check your connection and try again.");
                if (!achter) loopt = null;
            }
            tekenPs();
            onder();
        }
        async function draaiAchter(pad, naam, opties) {
            stil(`[bg] ${naam} launched`);
            const r = await motor.executeFile(pad, { ...opties, background: true });
            if (r.ok) return goed(`[bg] PID ${r.pid} (${naam}) completed`);
            fout(`[bg] PID ${r.pid} (${naam}) failed`);
            return r.errorInfo ? motor.errorBlock(naam, r.errorInfo).forEach(fout) : fout(r.error || "failed");
        }
        /** Een stap van het script: het wacht op een antwoord, of het is klaar. */
        function verder(stap) {
            if (stap.status === "input") loopt.vraag = stap.prompt ? `${stap.prompt} ` : "> ";
            else {
                const r = stap.result || {};
                if (r.ok) motor.completeBanner(r.durationMs).forEach(stil);
                else if (r.errorInfo) motor.errorBlock(loopt.naam, r.errorInfo).forEach(fout);
                else fout(r.error || "run failed");
                loopt = null;
            }
            tekenPs();
        }
        /** Na kill of killall: hield dit proces de terminal bezet, dan is hij nu vrij. */
        function nogBezig() {
            const p = loopt && loopt.pid !== null && proces(loopt.pid);
            if (!p || !EIND.has(p.state)) return;
            stil(`[killed] ${loopt.naam} (PID ${loopt.pid}) ended.`);
            loopt = null;
        }

        const bezet = () => fout(loopt.pid === null ? `Terminal busy. ${loopt.naam} is starting.` : `Terminal busy. Active process: ${loopt.naam} (PID ${loopt.pid}). Use ps / kill ${loopt.pid}.`);

        function stopNu() {
            if (!loopt || loopt.pid === null) return;
            diensten.processen().kill(loopt.pid);
            nogBezig();
            tekenPs();
            onder();
        }

        /** Een regel terwijl een script de terminal bezet houdt. */
        function antwoord(regel) {
            const [woord = ""] = regel.trim().split(/\s+/);
            const vraag = loopt.vraag || "";
            if (BEHEER.has(woord.toLowerCase())) {
                voerUit(regel);
                nogBezig();
            } else if (loopt.vraag === null || NIET_NU.has(woord.toLowerCase()) || isPad(woord)) {
                zeg(`${vraag}${regel}`, "is-regel");
                bezet();
            } else {
                zeg(`${vraag}${regel}`, "is-regel");
                loopt.vraag = null;
                verder(loopt.stap(regel));
            }
        }

        function voerUit(regel) {
            zeg(`${kort(map)}$ ${regel}`, "is-regel");
            const kaal = regel.trimEnd();
            const achter = kaal.endsWith("&");
            const { delen, open } = deel(achter ? kaal.slice(0, -1) : regel);
            if (open) return fout("A quote is still open.");
            if (!delen.length) return undefined;
            const pijl = delen.findIndex((d) => d.pijl);
            const [cmd = "", ...args] = (pijl < 0 ? delen : delen.slice(0, pijl)).map((d) => d.t);
            const naam = cmd.toLowerCase();
            if (pijl >= 0) return schrijf(naam, args, delen[pijl].pijl, delen.slice(pijl + 1));
            if (Object.hasOwn(OPDRACHT, naam)) return OPDRACHT[naam](args, achter);
            return isPad(cmd) ? direct(cmd, args, achter) : fout(`${cmd}: command not found`);
        }
        function schrijf(naam, args, pijl, doelen) {
            if (naam !== "echo" || doelen.length !== 1 || !doelen[0].t) return fout("Only echo <text> > <file> can write to a file.");
            const doel = plekVoor("echo", doelen[0].t, true);
            if (!doel) return undefined;
            if (fs.isDir(doel)) return fout(`echo: ${doelen[0].t}: Is a directory`);
            const tekst = `${pijl === ">>" && fs.exists(doel) ? fs.read(doel).content : ""}${args.join(" ")}\n`;
            if (tekst.length > MAX_TEKST) return fout("echo: that file is getting too big");
            const r = fs.write(doel, tekst, { create: true, owner: fs.username });
            return r.ok ? undefined : fout(`echo: ${r.error}`);
        }

        function tekenPs() {
            waar.textContent = kort(map);
            const vraag = loopt && loopt.vraag;
            ps.replaceChildren(...(loopt ? [h("span", { text: vraag || "" })] : [h("span", { class: "os-term-wie", text: `${fs.username}@buckyvm` }), ":", waar, "$"]));
            veld.setAttribute("aria-label", vraag && vraag.trim() !== ">" ? vraag.trim() : loopt ? "Answer" : "Command");
            bStop.hidden = !loopt || loopt.pid === null;
            ctx.titel("Terminal", loopt ? loopt.naam : kort(map));
        }
        /** Vul aan wat er voor de cursor staat. Zijn er meer namen, dan staan ze boven de regel. */
        function tab() {
            const bij = veld.selectionStart;
            const r = loopt ? null : vulAan(fs, map, Object.keys(OPDRACHT), veld.value.slice(0, bij));
            if (!r) return false;
            const na = veld.value.slice(veld.selectionEnd);
            veld.value = (na ? r.tekst.trimEnd() : r.tekst) + na;
            const nu = veld.value.length - na.length;
            veld.setSelectionRange(nu, nu);
            if (r.keuzes.length) {
                namenlijst(r.keuzes.slice(0, MAX_KEUZES), "is-stil");
                if (r.keuzes.length > MAX_KEUZES) stil(`and ${r.keuzes.length - MAX_KEUZES} more`);
            }
            onder();
            return true;
        }
        function uitOud(stap) {
            if (loopt) return;
            bij = Math.max(0, Math.min(oud.length, bij + stap));
            veld.value = oud[bij] || "";
            veld.setSelectionRange(veld.value.length, veld.value.length);
        }

        veld.addEventListener("keydown", (e) => {
            if (e.isComposing) return;
            if (e.key === "Enter") {
                e.preventDefault();
                const regel = veld.value;
                veld.value = "";
                if (loopt) antwoord(regel);
                else {
                    if (regel.trim() && oud[oud.length - 1] !== regel) oud.push(regel);
                    bij = oud.length;
                    voerUit(regel);
                }
                tekenPs();
                onder();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                uitOud(e.key === "ArrowUp" ? -1 : 1);
            } else if (e.key === "Tab" && !e.shiftKey && veld.value.trim()) {
                // Alleen als er iets aan te vullen is: met een leeg veld gaat Tab gewoon verder, anders zit je hier vast.
                if (tab()) e.preventDefault();
            } else if (e.key.toLowerCase() === "c" && e.ctrlKey && loopt && loopt.pid !== null && !String(window.getSelection()) && veld.selectionStart === veld.selectionEnd) {
                e.preventDefault();
                stopNu();
            }
        });
        scherm.addEventListener("click", () => {
            if (!String(window.getSelection())) veld.focus({ preventScroll: true });
        });

        /* De rij hulptoetsen op een telefoon: wat een schermtoetsenbord niet of slecht heeft. */
        const typ = (t) => { veld.setRangeText(t, veld.selectionStart, veld.selectionEnd, "end"); };
        for (const [naam, tekst, doe] of [["Tab, complete a name", "Tab", tab], ["Earlier command", null, () => uitOud(-1)], ["Later command", null, () => uitOud(1)],
            ["Tilde", "~", () => typ("~")], ["Slash", "/", () => typ("/")], ["Quote", '"', () => typ('"')], ["Greater than", ">", () => typ(">")]]) {
            const b = h("button", { type: "button", "aria-label": naam, onclick: () => { doe(); veld.focus({ preventScroll: true }); } }, tekst ? h("span", { text: tekst }) : icoon(naam === "Earlier command" ? "up" : "down"));
            // Zo houdt het veld de focus, en blijft het toetsenbord staan. Met `pointerdown` komt er in Safari na een tik geen klik meer.
            b.addEventListener("mousedown", (e) => e.preventDefault());
            hulp.append(b);
        }

        /**
         * Een andere app wil hier iets: een script draaien (Run in Terminal) of naar een map (Open in Terminal). Dat staat er dan alsof je het
         * zelf typte. Draait er al iets, dan blijft dat met rust.
         */
        function vraag({ script, map: naar }) {
            const doel = script || naar;
            if (!doel || !fs.exists(doel)) return;
            const regel = `${script ? "run" : "cd"} ${citeer(kort(doel))}`;
            zeg(`${kort(map)}$ ${regel}`, "is-regel");
            if (loopt) bezet();
            else {
                oud.push(regel);
                bij = oud.length;
                if (script) draai(script, [], false);
                else {
                    map = fs.normalize(naar);
                    tekenPs();
                }
            }
            onder();
        }

        /* De map waar je in staat kan ergens anders een andere naam krijgen, of weggaan. */
        const los = [
            ctx.bus.on("fs:node-moved", ({ from, to }) => {
                if (!binnen(map, from)) return;
                map = to + map.slice(from.length);
                tekenPs();
            }),
            ctx.bus.on("fs:node-deleted", ({ path }) => {
                if (!binnen(map, path) || fs.isDir(map)) return;
                map = fs.homePath;
                stil(`${kort(path)} is gone. You are in ~ now.`);
                tekenPs();
                onder();
            })
        ];

        stil("Bucky VM terminal, on the same files as Files and BuckyCode.\nType help for the commands.");
        tekenPs();
        vraag(ctx.vraag);
        return {
            el,
            vraag,
            focus: () => veld.focus({ preventScroll: true }),
            stop() {
                weg = true;
                los.forEach((f) => f());
                if (loopt && loopt.pid !== null) diensten.processen().kill(loopt.pid);
            }
        };
    }
};
