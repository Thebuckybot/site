/**
 * Terminal: gewone bestandsopdrachten op het bestandssysteem in het geheugen.
 *
 * SCRIPTS STAAN UIT (besluit A6-2, ontwerp-vm.md 23.9). Deze module importeert de interpreter niet, dus er is niets om te omzeilen:
 * `run`, `python` en een direct aangeroepen pad geven allemaal dezelfde melding. Zoeken is letterlijk, zonder reguliere expressie,
 * zodat een vreemd patroon de tab niet kan laten hangen.
 */
import { basis, mapVan, naamFout, plak, vast, verplaats, verwijder } from "../bestanden.js";
import { h } from "../dom.js";
import { icoon } from "../icons.js";

const SCRIPT = new Set(["run", "python", "python3", "py", "node", "sh", "bash", "zsh", "pwsh", "powershell", "ruby", "perl", "exec", "source", "."]);
const MAX_REGELS = 1500;
const MAX_TEKST = 200000;

const HULP = [
    ["ls [folder]", "list a folder"], ["cd [folder]", "go to a folder"], ["pwd", "show where you are"], ["tree [folder]", "show a folder as a tree"],
    ["cat <file>", "print a file"], ["head, tail <file>", "first or last ten lines"], ["grep <text> <file>", "lines that contain a text"], ["find <text>", "names that contain a text"],
    ["mkdir <folder>", "make a folder"], ["touch <file>", "make an empty file"], ["echo <text> > <file>", "write a text to a file"],
    ["mv <from> <to>", "move or rename"], ["rm <name>", "delete, with Undo"], ["open <name>", "open in Files or Text Editor"],
    ["history, clear, date, whoami, exit", "the usual"]
];

/** Woorden met aanhalingstekens bij elkaar; `>` en `>>` zijn losse tekens. */
export function ontleed(regel) {
    const uit = [];
    let woord = null;
    let teken = null;
    for (let i = 0; i < regel.length; i += 1) {
        const c = regel[i];
        if (teken) {
            if (c === teken) teken = null;
            else woord += c;
        } else if (c === '"' || c === "'") {
            teken = c;
            woord = woord ?? "";
        } else if (/\s/.test(c)) {
            if (woord !== null) uit.push({ t: woord });
            woord = null;
        } else if (c === ">") {
            if (woord !== null) uit.push({ t: woord });
            woord = null;
            const dubbel = regel[i + 1] === ">";
            uit.push({ pijl: dubbel ? ">>" : ">" });
            if (dubbel) i += 1;
        } else woord = (woord ?? "") + c;
    }
    if (teken) return null;
    if (woord !== null) uit.push({ t: woord });
    return uit;
}

export const terminalApp = {
    id: "terminal",
    naam: "Terminal",
    icoon: "terminal",
    maat: [720, 460],
    maak(ctx) {
        const { fs } = ctx;
        let map = fs.homePath;
        const oud = [];
        let bij = 0;
        const uitvoer = h("div", { class: "os-term-uit", role: "log", "aria-label": "Terminal output" });
        const wie = h("span", { class: "os-term-wie", text: `${fs.username}@buckyvm` });
        const waar = h("span", { class: "os-term-waar" });
        const veld = h("input", { type: "text", "aria-label": "Command", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "go" });
        const scherm = h("div", { class: "os-term-scherm" }, uitvoer, h("div", { class: "os-term-rij" }, h("span", { class: "os-term-ps", "aria-hidden": "true" }, wie, ":", waar, "$"), veld));
        const hulp = h("div", { class: "os-term-hulp", role: "group", "aria-label": "Extra keys" });
        const el = h("div", { class: "os-term" }, scherm, hulp);

        const kort = (p) => (p === fs.homePath ? "~" : p.startsWith(`${fs.homePath}/`) ? `~${p.slice(fs.homePath.length)}` : p);
        const abs = (p) => fs.resolve(map, p);
        const zeg = (tekst, klasse) => {
            uitvoer.append(h("div", { class: klasse, text: tekst }));
            while (uitvoer.childElementCount > MAX_REGELS) uitvoer.firstElementChild.remove();
        };
        const fout = (tekst) => zeg(tekst, "is-fout");
        const naamVan = (k) => (k.type === "dir" ? `${k.name}/` : k.name);

        function lees(cmd, p) {
            if (!p) return fout(`${cmd}: which file?`);
            const doel = abs(p);
            if (!fs.exists(doel)) return fout(`${cmd}: ${p}: no such file`);
            if (fs.isDir(doel)) return fout(`${cmd}: ${p}: is a folder`);
            return fs.read(doel).content;
        }
        /** Mag hier een bestand of map met deze naam komen? */
        function plekVoor(cmd, p) {
            if (!p) return fout(`${cmd}: missing name`);
            const doel = abs(p);
            if (!doel.startsWith(`${fs.homePath}/`)) return fout(`${cmd}: ${p}: you can only write in your home folder`);
            if (!fs.isDir(mapVan(doel))) return fout(`${cmd}: ${p}: no such folder`);
            return doel;
        }
        function nieuw(cmd, p) {
            const doel = plekVoor(cmd, p);
            if (!doel) return undefined;
            const mis = naamFout(fs, mapVan(doel), basis(doel));
            return mis ? fout(`${cmd}: ${p}: ${mis}`) : doel;
        }

        const OPDRACHT = {
            help() {
                const breed = Math.max(...HULP.map(([a]) => a.length));
                zeg(HULP.map(([a, b]) => `${a.padEnd(breed + 2)}${b}`).join("\n"));
                zeg("Scripts are off here for now.", "is-stil");
            },
            pwd: () => zeg(map),
            whoami: () => zeg(fs.username),
            date: () => zeg(new Date().toString()),
            clear: () => uitvoer.replaceChildren(),
            history: () => zeg(oud.map((r, i) => `${String(i + 1).padStart(4)}  ${r}`).join("\n")),
            exit: () => ctx.sluit(),
            ls([p]) {
                const doel = p && !p.startsWith("-") ? abs(p) : map;
                if (!fs.exists(doel)) return fout(`ls: ${p}: no such file or folder`);
                const lijst = fs.isDir(doel) ? fs.list(doel) : [{ name: basis(doel), type: "file" }];
                return zeg(lijst.length ? lijst.map(naamVan).join("\n") : "(empty)", lijst.length ? "is-lijst" : "is-stil");
            },
            cd([p]) {
                const doel = p ? abs(p) : fs.homePath;
                if (!fs.isDir(doel)) return fout(`cd: ${p}: ${fs.exists(doel) ? "not a folder" : "no such folder"}`);
                map = doel;
                return undefined;
            },
            tree([p]) {
                const doel = p ? abs(p) : map;
                if (!fs.isDir(doel)) return fout(`tree: ${p}: no such folder`);
                const regels = [kort(doel)];
                const loop = (m, voor) => fs.list(m).forEach((k, i, alle) => {
                    if (regels.length > 400) return;
                    const eind = i === alle.length - 1;
                    regels.push(`${voor}${eind ? "└ " : "├ "}${naamVan(k)}`);
                    if (k.type === "dir") loop(k.path, `${voor}${eind ? "  " : "│ "}`);
                });
                loop(doel, "");
                return zeg(regels.join("\n"));
            },
            cat(a) { for (const p of a.length ? a : [""]) { const t = lees("cat", p); if (t !== undefined) zeg(t); } },
            head([p]) { const t = lees("head", p); if (t !== undefined) zeg(t.split("\n").slice(0, 10).join("\n")); },
            tail([p]) { const t = lees("tail", p); if (t !== undefined) zeg(t.replace(/\n$/, "").split("\n").slice(-10).join("\n")); },
            grep([wat, p]) {
                if (!wat || !p) return fout("grep: use grep <text> <file>");
                const t = lees("grep", p);
                if (t === undefined) return undefined;
                const raak = t.split("\n").filter((r) => r.toLowerCase().includes(wat.toLowerCase()));
                return raak.length ? zeg(raak.join("\n")) : zeg("grep: no match", "is-stil");
            },
            find([wat]) {
                const v = (wat || "").replaceAll("*", "").toLowerCase();
                const raak = [];
                const loop = (m) => fs.list(m).forEach((k) => {
                    if (raak.length < 200 && k.name.toLowerCase().includes(v)) raak.push(kort(k.path));
                    if (k.type === "dir") loop(k.path);
                });
                loop(map);
                return raak.length ? zeg(raak.join("\n")) : zeg("find: no match", "is-stil");
            },
            mkdir([p]) { const doel = nieuw("mkdir", p); if (doel) fs.mkdir(doel); },
            touch([p]) {
                if (p && fs.exists(abs(p))) return;
                const doel = nieuw("touch", p);
                if (doel) fs.touch(doel);
            },
            echo: (a) => zeg(a.join(" ")),
            mv([van, naar]) {
                if (!van || !naar) return fout("mv: use mv <from> <to>");
                const bron = abs(van);
                if (!fs.exists(bron)) return fout(`mv: ${van}: no such file or folder`);
                const doel = nieuw("mv", fs.isDir(abs(naar)) ? plak(abs(naar), basis(bron)) : naar);
                if (!doel) return undefined;
                const r = verplaats(fs, bron, doel);
                return r.ok ? undefined : fout(`mv: ${r.error}`);
            },
            rm(a) {
                const p = a.filter((x) => !x.startsWith("-"))[0];
                if (!p) return fout("rm: missing name");
                const doel = abs(p);
                if (!fs.exists(doel)) return fout(`rm: ${p}: no such file or folder`);
                if (vast(fs, doel) || map === doel || map.startsWith(`${doel}/`)) return fout(`rm: ${p}: in use by the system`);
                const herstel = verwijder(fs, doel);
                return ctx.meld(`Deleted ${basis(doel)}.`, { naam: "Undo", doe: herstel });
            },
            open([p]) {
                const doel = abs(p || ".");
                return fs.exists(doel) ? ctx.openPad(doel) : fout(`open: ${p}: no such file or folder`);
            }
        };

        function voerUit(regel) {
            zeg(`${kort(map)}$ ${regel}`, "is-regel");
            const delen = ontleed(regel);
            if (!delen) return fout("A quote is still open.");
            if (!delen.length) return undefined;
            const pijl = delen.findIndex((d) => d.pijl);
            const [cmd = "", ...args] = (pijl < 0 ? delen : delen.slice(0, pijl)).map((d) => d.t);
            const naam = cmd.toLowerCase();
            if (SCRIPT.has(naam) || /^(\.{1,2}|~)?\//.test(cmd)) return zeg("Scripts are off here for now. Everything else in this terminal works.", "is-let-op");
            if (pijl >= 0) {
                const doelen = delen.slice(pijl + 1);
                if (naam !== "echo" || doelen.length !== 1 || !doelen[0].t) return fout("Only echo <text> > <file> can write to a file.");
                const doel = plekVoor("echo", doelen[0].t);
                if (!doel) return undefined;
                if (fs.isDir(doel)) return fout(`echo: ${doelen[0].t}: is a folder`);
                const voor = delen[pijl].pijl === ">>" && fs.exists(doel) ? fs.read(doel).content : "";
                const tekst = `${voor}${args.join(" ")}\n`;
                if (tekst.length > MAX_TEKST) return fout("echo: that file is getting too big");
                if (!fs.exists(doel)) {
                    const mis = naamFout(fs, mapVan(doel), basis(doel));
                    if (mis) return fout(`echo: ${mis}`);
                }
                fs.write(doel, tekst, { create: true });
                return undefined;
            }
            if (Object.hasOwn(OPDRACHT, naam)) return OPDRACHT[naam](args);
            return fout(`${cmd}: command not found`);
        }

        function tekenPs() {
            waar.textContent = kort(map);
            ctx.titel("Terminal", kort(map));
        }
        function vulAan() {
            const m = veld.value.match(/(\S*)$/)[1];
            const streep = m.lastIndexOf("/");
            const voor = m.slice(0, streep + 1);
            const deel = m.slice(streep + 1).toLowerCase();
            const plek = abs(voor || ".");
            const bestanden = fs.list(plek).filter((k) => k.name.toLowerCase().startsWith(deel)).map((k) => voor + naamVan(k));
            const keuzes = /^\s*\S*$/.test(veld.value) && !voor ? Object.keys(OPDRACHT).filter((c) => c.startsWith(deel)).map((c) => `${c} `) : bestanden;
            if (keuzes.length === 1) veld.value = veld.value.slice(0, veld.value.length - m.length) + keuzes[0];
            else if (keuzes.length > 1) zeg(keuzes.map((k) => k.trim()).join("  "), "is-stil");
            onder();
            return keuzes.length > 0;
        }
        const onder = () => { scherm.scrollTop = scherm.scrollHeight; };
        function uitOud(stap) {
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
                if (regel.trim() && oud[oud.length - 1] !== regel) oud.push(regel);
                bij = oud.length;
                voerUit(regel);
                tekenPs();
                onder();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                uitOud(e.key === "ArrowUp" ? -1 : 1);
            } else if (e.key === "Tab" && !e.shiftKey && veld.value.trim()) {
                // Alleen als er iets aan te vullen is: met een leeg veld gaat Tab gewoon verder, anders zit je hier vast.
                if (vulAan()) e.preventDefault();
            }
        });
        scherm.addEventListener("click", () => {
            if (!String(window.getSelection())) veld.focus({ preventScroll: true });
        });

        /* De rij hulptoetsen op een telefoon: wat een schermtoetsenbord niet of slecht heeft. */
        const typ = (t) => { veld.setRangeText(t, veld.selectionStart, veld.selectionEnd, "end"); };
        for (const [naam, tekst, doe] of [["Tab, complete a name", "Tab", vulAan], ["Earlier command", null, () => uitOud(-1)], ["Later command", null, () => uitOud(1)],
            ["Tilde", "~", () => typ("~")], ["Slash", "/", () => typ("/")], ["Quote", '"', () => typ('"')], ["Greater than", ">", () => typ(">")]]) {
            const b = h("button", { type: "button", "aria-label": naam, onclick: () => { doe(); veld.focus({ preventScroll: true }); } }, tekst ? h("span", { text: tekst }) : icoon(naam === "Earlier command" ? "up" : "down"));
            b.addEventListener("pointerdown", (e) => e.preventDefault());
            hulp.append(b);
        }

        zeg("Bucky VM terminal. Type help for the commands.", "is-stil");
        tekenPs();
        return { el, focus: () => veld.focus({ preventScroll: true }) };
    }
};
