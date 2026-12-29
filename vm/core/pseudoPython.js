/**
 * PseudoPythonRuntime — a safe, simulated Python execution layer.
 *
 * This is NOT real Python. It does not use eval, Function, exec, subprocess,
 * the real filesystem, or the network. It is a hand-written tokenizer +
 * indentation parser + tree-walking evaluator that interprets a deliberately
 * bounded subset of Python so Bucky VM operator scripts can "run" entirely
 * inside the sandbox.
 *
 * Phase 4.4 (BuckyCode Operating Environment) grew this module — in place —
 * from a line-based print/assignment toy into a real programmable runtime:
 *
 *   - literals          str / f-string / int / float / bool / None,
 *                       list [...] and dict {...} displays
 *   - variables         name = value, augmented (+= -= *= /= //= %=),
 *                       tuple unpack (a, b = ...)
 *   - operators         + - * / // % **, comparisons (== != < <= > >=,
 *                       in / not in / is / is not), and / or / not, unary -
 *   - control flow      if / elif / else, for ... in ..., while,
 *                       break / continue / pass
 *   - functions         def with params + defaults, return, lexical closures
 *   - data access       attribute (a.b), subscript (a[b]), method calls
 *   - imports           import x[.y] [as z], from x import a, b  /  *
 *   - builtins          print, len, range, str, int, float, bool, sorted,
 *                       sum, min, max, abs, round, enumerate, list, dict,
 *                       sum, type, repr, reversed (injected; host-extensible)
 *
 * DEFERRED (clear, friendly errors — never host execution):
 *   - class definitions          (a later Phase 4.4 pass)
 *   - interactive input()        (a later Phase 4.4 pass — pausable runtime)
 *
 * SAFETY MODEL
 *   The interpreter never reaches host code: no eval, no Function, no IO, no
 *   network. Scripts can come from another player and run inside the signed-in
 *   page, so a script value must never lead to a host object either: names that
 *   reach a prototype are refused, only own properties are visible, script dicts
 *   have no prototype, and large values are bounded (see SANDBOX BOUNDARY).
 *   The original interpreter guaranteed termination by having no
 *   loops; now that loops and recursion exist, termination is guaranteed by
 *   hard budgets instead — a step budget, a per-loop iteration cap, a call
 *   recursion-depth cap and an output-line cap. A step can still be huge (one
 *   count() over a million items), so a clock runs along as well: see THE CLOCK.
 *   Exceeding any budget yields a
 *   safe, displayed RuntimeError, never a frozen VM. Every other error is a
 *   normalized, displayable value (with line + offending name where known) —
 *   never a thrown exception that escapes the runtime.
 *
 * This module is the single interpreter every VM script runs through — see
 * core/execution.js (the dispatcher) and core/runtime/* (the bucky.* standard
 * library and capability model layered on top).
 */

// ----- Budgets (defence in depth; guarantee termination) ---------------------

const DEFAULT_LIMITS = {
    steps: 200000,   // total statement/iteration executions
    loops: 100000,   // iterations of any single loop
    depth: 200,      // call recursion depth
    output: 2000,    // printed lines
    range: 1000000,  // max range() length
    text: 1000000,   // characters in one string
    items: 1000000,  // entries in one list
    outputChars: 1000000, // characters printed per run
    allocation: 40000000, // characters + entries in large values created per run
    milliseconds: 3000    // time one run may hold the page; waiting for an answer is free
};

/**
 * Values smaller than this are counted together, by what they take in memory
 * (a unit is about 8 bytes), against a budget of the same size: a loop full of
 * growing strings must not run out because of the little ones around it.
 */
const ALLOCATION_FLOOR = 256;

// ----- THE CLOCK -------------------------------------------------------------
// Steps and sizes say nothing about time. One step can walk a million items, one
// statement can hold thousands of calls, and one call can compare a million lists
// of a million entries. The page is frozen all that while, and nothing outside
// can stop it. So the run looks at the clock itself: at every step, every call and
// every operator on more than numbers, and inside every loop that walks a value.

/**
 * The run that holds the page right now. The helpers that walk a value have no
 * interpreter at hand. Runs nest at most (a host that answers input() may start
 * another one) and never interleave, so each driver puts back what it found.
 */
let running = null;

/** How much walking (items, or text by the 64 characters) between two looks. */
const LOOK_EVERY = 16384;

/** Report walking; now and then that looks at the clock. */
function work(amount) {
    if (running) running.work(amount);
}

/** Report comparing two values with < or >: a list becomes text first, every time. */
function workToCompare(a, b) {
    work((a && typeof a === "object") || (b && typeof b === "object") ? LOOK_EVERY : 1);
}

/**
 * The input() marker. input() is NOT a callable — it is a sentinel the
 * evaluator recognises in evalCall and turns into a runtime SUSPEND (`yield`).
 * Shared so stdlib modules (e.g. bucky.terminal.input) can map to the same
 * pausing behaviour via the `__input__` flag.
 */
export const INPUT = { __input__: true, pyName: "input" };

/**
 * The exit() marker. A clean script-stop signal (NOT an error). exit() and
 * describe()/--help raise this; the drivers treat it as a successful finish.
 */
export const SCRIPT_EXIT = { __exit__: true };

// ============================================================================
// 1. LEXER  — source -> tokens (with NEWLINE / INDENT / DEDENT)
// ============================================================================

const KEYWORDS = new Set([
    "def", "return", "if", "elif", "else", "for", "while", "in", "break",
    "continue", "pass", "import", "from", "as", "and", "or", "not", "is",
    "True", "False", "None", "class", "global", "nonlocal"
]);

// Multi-char operators, longest first so the scanner is greedy.
const OPERATORS = [
    "**=", "//=", "==", "!=", "<=", ">=", "**", "//", "+=", "-=", "*=", "/=",
    "%=", "->", "+", "-", "*", "/", "%", "<", ">", "=", "(", ")", "[", "]",
    "{", "}", ",", ":", ".", ";"
];

class SyntaxErr extends Error {
    constructor(message, line) {
        super(message);
        this.buckyType = "SyntaxError";
        this.line = line;
    }
}

function isIdentStart(ch) {
    return /[A-Za-z_]/.test(ch);
}
function isIdentPart(ch) {
    return /[A-Za-z0-9_]/.test(ch);
}
function isDigit(ch) {
    return ch >= "0" && ch <= "9";
}

/** Read a quoted string body starting at index `i` (which points at the quote). */
function readString(src, i, line, isF) {
    const quote = src[i];
    const triple = src[i + 1] === quote && src[i + 2] === quote;
    const start = i;
    i += triple ? 3 : 1;
    let body = "";
    let curLine = line;
    while (i < src.length) {
        const ch = src[i];
        if (ch === "\\") {
            const next = src[i + 1];
            if (next === undefined) throw new SyntaxErr("unterminated string literal", line);
            // Keep escapes raw for f-strings (decoded after interpolation);
            // decode now for plain strings.
            if (isF) {
                body += ch + next;
            } else {
                body += decodeEscape(next, quote);
            }
            i += 2;
            continue;
        }
        if (ch === "\n") {
            if (!triple) throw new SyntaxErr("unterminated string literal", line);
            curLine++;
            body += ch;
            i++;
            continue;
        }
        if (ch === quote) {
            if (triple) {
                if (src[i + 1] === quote && src[i + 2] === quote) {
                    return { value: body, next: i + 3, line: curLine };
                }
                body += ch;
                i++;
                continue;
            }
            return { value: body, next: i + 1, line: curLine };
        }
        body += ch;
        i++;
    }
    throw new SyntaxErr("unterminated string literal", line);
}

function decodeEscape(ch, quote) {
    if (ch === "n") return "\n";
    if (ch === "t") return "\t";
    if (ch === "r") return "\r";
    if (ch === "0") return "\0";
    if (ch === "\\") return "\\";
    if (ch === quote) return quote;
    return ch;
}

function tokenize(src) {
    src = String(src == null ? "" : src).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const tokens = [];
    const indentStack = [0];
    let i = 0;
    let line = 1;
    let bracketDepth = 0;
    let atLineStart = true;

    const push = (type, value) => tokens.push({ type, value, line });
    let seen = 0;

    while (i < src.length) {
        work(1 + i - seen);
        seen = i;
        if (atLineStart && bracketDepth === 0) {
            // Measure indentation. Skip blank / comment-only lines entirely.
            let j = i;
            let indent = 0;
            while (j < src.length && (src[j] === " " || src[j] === "\t")) {
                indent += src[j] === "\t" ? 8 - (indent % 8) : 1;
                j++;
            }
            if (j >= src.length || src[j] === "\n" || src[j] === "#") {
                // Blank or comment-only line — consume to and including newline.
                while (j < src.length && src[j] !== "\n") j++;
                if (src[j] === "\n") {
                    line++;
                    j++;
                }
                i = j;
                continue;
            }
            const top = indentStack[indentStack.length - 1];
            if (indent > top) {
                indentStack.push(indent);
                push("INDENT");
            } else if (indent < top) {
                while (indentStack.length && indentStack[indentStack.length - 1] > indent) {
                    indentStack.pop();
                    push("DEDENT");
                }
                if (indentStack[indentStack.length - 1] !== indent) {
                    throw new SyntaxErr("inconsistent indentation", line);
                }
            }
            i = j;
            atLineStart = false;
        }

        const ch = src[i];
        if (ch === undefined) break;

        if (ch === " " || ch === "\t") {
            i++;
            continue;
        }
        if (ch === "#") {
            while (i < src.length && src[i] !== "\n") i++;
            continue;
        }
        if (ch === "\n") {
            line++;
            i++;
            if (bracketDepth === 0) {
                if (tokens.length && tokens[tokens.length - 1].type !== "NEWLINE") push("NEWLINE");
                atLineStart = true;
            }
            continue;
        }

        // f-string prefix
        if ((ch === "f" || ch === "F") && (src[i + 1] === '"' || src[i + 1] === "'")) {
            const r = readString(src, i + 1, line, true);
            tokens.push({ type: "FSTRING", value: r.value, line });
            line = r.line;
            i = r.next;
            continue;
        }
        if (ch === '"' || ch === "'") {
            const r = readString(src, i, line, false);
            tokens.push({ type: "STRING", value: r.value, line });
            line = r.line;
            i = r.next;
            continue;
        }
        if (isDigit(ch) || (ch === "." && isDigit(src[i + 1]))) {
            let num = "";
            while (i < src.length && (isDigit(src[i]) || src[i] === "." || src[i] === "_")) {
                if (src[i] !== "_") num += src[i];
                i++;
            }
            push("NUMBER", Number(num));
            continue;
        }
        if (isIdentStart(ch)) {
            let name = "";
            while (i < src.length && isIdentPart(src[i])) {
                name += src[i];
                i++;
            }
            push(KEYWORDS.has(name) ? "KEYWORD" : "NAME", name);
            continue;
        }

        let matched = null;
        for (const op of OPERATORS) {
            if (src.startsWith(op, i)) {
                matched = op;
                break;
            }
        }
        if (!matched) throw new SyntaxErr(`unexpected character '${ch}'`, line);
        if (matched === "(" || matched === "[" || matched === "{") bracketDepth++;
        else if (matched === ")" || matched === "]" || matched === "}") bracketDepth = Math.max(0, bracketDepth - 1);
        push("OP", matched);
        i += matched.length;
    }

    if (tokens.length && tokens[tokens.length - 1].type !== "NEWLINE") push("NEWLINE");
    while (indentStack.length > 1) {
        indentStack.pop();
        push("DEDENT");
    }
    push("EOF");
    return tokens;
}

// ============================================================================
// 2. PARSER — tokens -> AST
// ============================================================================

class Parser {
    constructor(tokens) {
        this.toks = tokens;
        this.pos = 0;
    }
    peek(offset = 0) {
        return this.toks[this.pos + offset] || { type: "EOF", line: 0 };
    }
    next() {
        work(8);
        return this.toks[this.pos++] || { type: "EOF", line: 0 };
    }
    at(type, value) {
        const t = this.peek();
        return t.type === type && (value === undefined || t.value === value);
    }
    eat(type, value) {
        if (!this.at(type, value)) {
            const t = this.peek();
            throw new SyntaxErr(
                `expected ${value || type} but found '${t.value != null ? t.value : t.type}'`,
                t.line
            );
        }
        return this.next();
    }
    skipNewlines() {
        while (this.at("NEWLINE")) this.next();
    }

    parseProgram() {
        const body = [];
        this.skipNewlines();
        while (!this.at("EOF")) {
            body.push(this.parseStatement());
            this.skipNewlines();
        }
        return { type: "Program", body };
    }

    parseStatement() {
        const t = this.peek();
        if (t.type === "KEYWORD") {
            switch (t.value) {
                case "if": return this.parseIf();
                case "for": return this.parseFor();
                case "while": return this.parseWhile();
                case "def": return this.parseDef();
                case "class":
                    throw new SyntaxErr(
                        "class definitions are not available yet (arriving in a later Phase 4.4 pass)",
                        t.line
                    );
            }
        }
        return this.parseSimpleStatement();
    }

    parseBlock() {
        // Inline block: "if x: stmt" on one line.
        if (!this.at("NEWLINE")) {
            return [this.parseSimpleStatement()];
        }
        this.eat("NEWLINE");
        this.eat("INDENT");
        const body = [];
        this.skipNewlines();
        while (!this.at("DEDENT") && !this.at("EOF")) {
            body.push(this.parseStatement());
            this.skipNewlines();
        }
        this.eat("DEDENT");
        if (!body.length) throw new SyntaxErr("expected an indented block", this.peek().line);
        return body;
    }

    parseIf() {
        const line = this.eat("KEYWORD", "if").line;
        const test = this.parseExpr();
        this.eat("OP", ":");
        const body = this.parseBlock();
        const clauses = [{ test, body }];
        let orelse = [];
        this.skipNewlines();
        while (this.at("KEYWORD", "elif")) {
            this.next();
            const t = this.parseExpr();
            this.eat("OP", ":");
            clauses.push({ test: t, body: this.parseBlock() });
            this.skipNewlines();
        }
        if (this.at("KEYWORD", "else")) {
            this.next();
            this.eat("OP", ":");
            orelse = this.parseBlock();
        }
        return { type: "If", clauses, orelse, line };
    }

    parseFor() {
        const line = this.eat("KEYWORD", "for").line;
        const targets = [this.eat("NAME").value];
        while (this.at("OP", ",")) {
            this.next();
            targets.push(this.eat("NAME").value);
        }
        this.eat("KEYWORD", "in");
        const iter = this.parseExpr();
        this.eat("OP", ":");
        const body = this.parseBlock();
        return { type: "For", targets, iter, body, line };
    }

    parseWhile() {
        const line = this.eat("KEYWORD", "while").line;
        const test = this.parseExpr();
        this.eat("OP", ":");
        const body = this.parseBlock();
        return { type: "While", test, body, line };
    }

    parseDef() {
        const line = this.eat("KEYWORD", "def").line;
        const name = this.eat("NAME").value;
        this.eat("OP", "(");
        const params = [];
        while (!this.at("OP", ")")) {
            const pname = this.eat("NAME").value;
            let dflt = null;
            if (this.at("OP", "=")) {
                this.next();
                dflt = this.parseExpr();
            }
            params.push({ name: pname, default: dflt });
            if (this.at("OP", ",")) this.next();
            else break;
        }
        this.eat("OP", ")");
        // Optional "-> type" annotation, ignored.
        if (this.at("OP", "->")) {
            this.next();
            this.parseExpr();
        }
        this.eat("OP", ":");
        const body = this.parseBlock();
        return { type: "FunctionDef", name, params, body, line };
    }

    parseSimpleStatement() {
        const t = this.peek();
        if (t.type === "KEYWORD") {
            if (t.value === "pass") { this.next(); this.endSimple(); return { type: "Pass", line: t.line }; }
            if (t.value === "break") { this.next(); this.endSimple(); return { type: "Break", line: t.line }; }
            if (t.value === "continue") { this.next(); this.endSimple(); return { type: "Continue", line: t.line }; }
            if (t.value === "return") {
                this.next();
                let value = null;
                if (!this.at("NEWLINE") && !this.at("EOF") && !this.at("DEDENT")) value = this.parseExpr();
                this.endSimple();
                return { type: "Return", value, line: t.line };
            }
            if (t.value === "import" || t.value === "from") return this.parseImport();
            if (t.value === "global" || t.value === "nonlocal") {
                // Accept + ignore scope declarations (single global scope model).
                this.next();
                while (this.at("NAME")) { this.next(); if (this.at("OP", ",")) this.next(); else break; }
                this.endSimple();
                return { type: "Pass", line: t.line };
            }
        }
        return this.parseExprOrAssign();
    }

    /**
     * The RIGHT-hand side of an assignment, which may be a bare tuple.
     *
     * `a, b = b, a` used to be a SyntaxError on the swap - the most common
     * two-variable idiom there is. `parseExpr` stops at the comma, so the RHS
     * was only ever one value while the LEFT side already understood tuples.
     * `x = 1, 2` now also builds a tuple, exactly as Python does.
     */
    parseRhs(line) {
        const first = this.parseExpr();
        if (!this.at("OP", ",")) return first;
        const elts = [first];
        while (this.at("OP", ",")) {
            this.next();
            // Een afsluitende komma (`x = 1,`) is geldig en levert een tuple
            // van één op.
            if (this.at("NEWLINE") || this.at("EOF") || this.at("DEDENT")) break;
            elts.push(this.parseExpr());
        }
        return { type: "Tuple", elts, line };
    }

    endSimple() {
        if (this.at("NEWLINE")) this.next();
        else if (!this.at("EOF") && !this.at("DEDENT")) {
            const t = this.peek();
            throw new SyntaxErr(`unexpected token '${t.value != null ? t.value : t.type}'`, t.line);
        }
    }

    parseImport() {
        const line = this.peek().line;
        if (this.at("KEYWORD", "from")) {
            this.next();
            const mod = this.parseDottedName();
            this.eat("KEYWORD", "import");
            const names = [];
            let star = false;
            if (this.at("OP", "*")) {
                this.next();
                star = true;
            } else {
                do {
                    const n = this.eat("NAME").value;
                    let alias = n;
                    if (this.at("KEYWORD", "as")) { this.next(); alias = this.eat("NAME").value; }
                    names.push({ name: n, alias });
                } while (this.at("OP", ",") && this.next());
            }
            this.endSimple();
            return { type: "ImportFrom", module: mod, names, star, line };
        }
        this.eat("KEYWORD", "import");
        const imports = [];
        do {
            const mod = this.parseDottedName();
            let alias = null;
            if (this.at("KEYWORD", "as")) { this.next(); alias = this.eat("NAME").value; }
            imports.push({ module: mod, alias });
        } while (this.at("OP", ",") && this.next());
        this.endSimple();
        return { type: "Import", imports, line };
    }

    parseDottedName() {
        let name = this.eat("NAME").value;
        while (this.at("OP", ".")) {
            this.next();
            name += "." + this.eat("NAME").value;
        }
        return name;
    }

    parseExprOrAssign() {
        const line = this.peek().line;
        const first = this.parseExpr();
        // Augmented assignment.
        const aug = ["+=", "-=", "*=", "/=", "//=", "%=", "**="];
        if (this.peek().type === "OP" && aug.includes(this.peek().value)) {
            const op = this.next().value;
            const value = this.parseExpr();
            this.endSimple();
            return { type: "AugAssign", target: first, op: op.slice(0, -1), value, line };
        }
        if (this.at("OP", "=")) {
            const targets = [first];
            while (this.at("OP", "=")) {
                this.next();
                targets.push(this.parseRhs(line));
            }
            const value = targets.pop();
            this.endSimple();
            return { type: "Assign", targets, value, line };
        }
        // Tuple-unpack target: "a, b = expr"
        if (this.at("OP", ",")) {
            const elts = [first];
            while (this.at("OP", ",")) {
                this.next();
                if (this.at("OP", "=")) break;
                elts.push(this.parseExpr());
            }
            if (this.at("OP", "=")) {
                this.next();
                const value = this.parseRhs(line);
                this.endSimple();
                return { type: "Assign", targets: [{ type: "Tuple", elts, line }], value, line };
            }
            this.endSimple();
            return { type: "ExprStmt", value: { type: "Tuple", elts, line }, line };
        }
        this.endSimple();
        return { type: "ExprStmt", value: first, line };
    }

    // --- Expression precedence climbing ---

    parseExpr() {
        return this.parseTernary();
    }

    parseTernary() {
        const expr = this.parseOr();
        if (this.at("KEYWORD", "if")) {
            this.next();
            const cond = this.parseOr();
            this.eat("KEYWORD", "else");
            const orelse = this.parseExpr();
            return { type: "Ternary", body: expr, test: cond, orelse, line: expr.line };
        }
        return expr;
    }

    parseOr() {
        let left = this.parseAnd();
        while (this.at("KEYWORD", "or")) {
            const line = this.next().line;
            left = { type: "BoolOp", op: "or", left, right: this.parseAnd(), line };
        }
        return left;
    }
    parseAnd() {
        let left = this.parseNot();
        while (this.at("KEYWORD", "and")) {
            const line = this.next().line;
            left = { type: "BoolOp", op: "and", left, right: this.parseNot(), line };
        }
        return left;
    }
    parseNot() {
        if (this.at("KEYWORD", "not")) {
            const line = this.next().line;
            return { type: "Unary", op: "not", operand: this.parseNot(), line };
        }
        return this.parseComparison();
    }
    parseComparison() {
        let left = this.parseArith();
        const compOps = ["==", "!=", "<", "<=", ">", ">="];
        while (true) {
            const t = this.peek();
            if (t.type === "OP" && compOps.includes(t.value)) {
                this.next();
                left = { type: "Compare", op: t.value, left, right: this.parseArith(), line: t.line };
            } else if (t.type === "KEYWORD" && (t.value === "in" || t.value === "is")) {
                this.next();
                let op = t.value;
                if (op === "is" && this.at("KEYWORD", "not")) { this.next(); op = "is not"; }
                left = { type: "Compare", op, left, right: this.parseArith(), line: t.line };
            } else if (t.type === "KEYWORD" && t.value === "not" && this.peek(1).type === "KEYWORD" && this.peek(1).value === "in") {
                this.next(); this.next();
                left = { type: "Compare", op: "not in", left, right: this.parseArith(), line: t.line };
            } else break;
        }
        return left;
    }
    parseArith() {
        let left = this.parseTerm();
        while (this.peek().type === "OP" && (this.peek().value === "+" || this.peek().value === "-")) {
            const op = this.next();
            left = { type: "BinOp", op: op.value, left, right: this.parseTerm(), line: op.line };
        }
        return left;
    }
    parseTerm() {
        let left = this.parseFactor();
        while (this.peek().type === "OP" && ["*", "/", "//", "%"].includes(this.peek().value)) {
            const op = this.next();
            left = { type: "BinOp", op: op.value, left, right: this.parseFactor(), line: op.line };
        }
        return left;
    }
    parseFactor() {
        const t = this.peek();
        if (t.type === "OP" && (t.value === "-" || t.value === "+")) {
            this.next();
            return { type: "Unary", op: t.value, operand: this.parseFactor(), line: t.line };
        }
        return this.parsePower();
    }
    parsePower() {
        const base = this.parseTrailer();
        if (this.at("OP", "**")) {
            const line = this.next().line;
            return { type: "BinOp", op: "**", left: base, right: this.parseFactor(), line };
        }
        return base;
    }
    parseTrailer() {
        let node = this.parseAtom();
        while (true) {
            if (this.at("OP", ".")) {
                const line = this.next().line;
                const attr = this.eat("NAME").value;
                node = { type: "Attribute", object: node, attr, line };
            } else if (this.at("OP", "(")) {
                const line = this.next().line;
                const args = [];
                while (!this.at("OP", ")")) {
                    // keyword arg name=value -> captured as positional value (kw ignored, bound by order is wrong;
                    // we keep the value and a kw tag for native funcs that accept kwargs object)
                    if (this.at("NAME") && this.peek(1).type === "OP" && this.peek(1).value === "=") {
                        const kw = this.next().value;
                        this.next(); // '='
                        args.push({ kw, value: this.parseExpr() });
                    } else {
                        args.push({ kw: null, value: this.parseExpr() });
                    }
                    if (this.at("OP", ",")) this.next();
                    else break;
                }
                this.eat("OP", ")");
                node = { type: "Call", callee: node, args, line };
            } else if (this.at("OP", "[")) {
                const line = this.next().line;
                // subscript or slice a[i] / a[i:j] / a[i:j:k]
                const parts = [null, null, null];
                let idx = 0;
                let isSlice = false;
                if (!this.at("OP", ":")) parts[0] = this.parseExpr();
                while (this.at("OP", ":") && idx < 2) {
                    isSlice = true;
                    this.next();
                    idx++;
                    if (!this.at("OP", ":") && !this.at("OP", "]")) parts[idx] = this.parseExpr();
                }
                this.eat("OP", "]");
                node = isSlice
                    ? { type: "Slice", object: node, start: parts[0], stop: parts[1], step: parts[2], line }
                    : { type: "Subscript", object: node, index: parts[0], line };
            } else break;
        }
        return node;
    }
    parseAtom() {
        const t = this.peek();
        if (t.type === "NUMBER") { this.next(); return { type: "Num", value: t.value, line: t.line }; }
        if (t.type === "STRING") { this.next(); return { type: "Str", value: t.value, line: t.line }; }
        if (t.type === "FSTRING") { this.next(); return { type: "FStr", value: t.value, line: t.line }; }
        if (t.type === "NAME") { this.next(); return { type: "Name", id: t.value, line: t.line }; }
        if (t.type === "KEYWORD") {
            if (t.value === "True") { this.next(); return { type: "Const", value: true, line: t.line }; }
            if (t.value === "False") { this.next(); return { type: "Const", value: false, line: t.line }; }
            if (t.value === "None") { this.next(); return { type: "Const", value: null, line: t.line }; }
        }
        if (this.at("OP", "(")) {
            this.next();
            if (this.at("OP", ")")) { this.next(); return { type: "Tuple", elts: [], line: t.line }; }
            const first = this.parseExpr();
            if (this.at("OP", ",")) {
                const elts = [first];
                while (this.at("OP", ",")) {
                    this.next();
                    if (this.at("OP", ")")) break;
                    elts.push(this.parseExpr());
                }
                this.eat("OP", ")");
                return { type: "Tuple", elts, line: t.line };
            }
            this.eat("OP", ")");
            return first;
        }
        if (this.at("OP", "[")) {
            this.next();
            const elts = [];
            while (!this.at("OP", "]")) {
                elts.push(this.parseExpr());
                if (this.at("OP", ",")) this.next();
                else break;
            }
            this.eat("OP", "]");
            return { type: "List", elts, line: t.line };
        }
        if (this.at("OP", "{")) {
            this.next();
            const keys = [];
            const values = [];
            while (!this.at("OP", "}")) {
                const k = this.parseExpr();
                this.eat("OP", ":");
                const v = this.parseExpr();
                keys.push(k);
                values.push(v);
                if (this.at("OP", ",")) this.next();
                else break;
            }
            this.eat("OP", "}");
            return { type: "Dict", keys, values, line: t.line };
        }
        throw new SyntaxErr(`unexpected token '${t.value != null ? t.value : t.type}'`, t.line);
    }
}

function parseExpressionString(text) {
    const toks = tokenize(text).filter((t) => !["NEWLINE", "INDENT", "DEDENT"].includes(t.type));
    const p = new Parser(toks);
    const expr = p.parseExpr();
    if (!p.at("EOF")) throw new SyntaxErr("invalid expression", p.peek().line);
    return expr;
}

// ============================================================================
// 3. RUNTIME VALUES + helpers
// ============================================================================

class BuckyError extends Error {
    constructor(type, message, line, name) {
        super(message);
        this.buckyType = type;
        this.line = line;
        this.varName = name || null;
    }
}

// Control-flow signals (not user-visible errors).
const BREAK = { signal: "break" };
const CONTINUE = { signal: "continue" };
class ReturnSignal {
    constructor(value) { this.value = value; }
}

class PyFunction {
    constructor(def, env) {
        this.def = def;
        this.env = env;
        this.__pyfunc__ = true;
    }
}

// ----- SANDBOX BOUNDARY ------------------------------------------------------

const FORBIDDEN_NAMES = new Set(["constructor", "prototype"]);
// Every dunder: __proto__, __defineGetter__ and friends, and the markers the
// interpreter itself uses (__module__, __input__, ...), so none can be forged.
const DUNDER = /^__[\s\S]*__$/;

function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Refuse a script-chosen name that could reach a prototype. */
function checkName(name, line) {
    if (FORBIDDEN_NAMES.has(name) || DUNDER.test(name)) {
        throw new BuckyError("SecurityError", `the name '${name}' is not allowed`, line, name);
    }
    return name;
}

/** A subscript / dict-method key, as the property name it becomes. */
function keyOf(key, line) {
    return checkName(String(checkSize(key)), line);
}

/** A script dict: no prototype, optionally filled from another object's own keys. */
export function makeDict(source) {
    const dict = Object.create(null);
    // Host code coerces script values with String(); keep that working. A symbol,
    // so no script key can reach or replace it.
    Object.defineProperty(dict, Symbol.toPrimitive, { value: () => "[object Object]" });
    if (source) for (const k of Object.keys(source)) dict[k] = source[k];
    return dict;
}

/** JSON.parse for data a script can write: dicts without prototype, no dunder keys. */
export function parseData(text) {
    return JSON.parse(text, (key, value) => {
        if (DUNDER.test(key)) return undefined;
        return value && typeof value === "object" && !Array.isArray(value) ? makeDict(value) : value;
    });
}

export function checkText(length, line) {
    if (length > DEFAULT_LIMITS.text) {
        throw new BuckyError("MemoryError", `text too large (limit ${DEFAULT_LIMITS.text} characters)`, line || 0);
    }
}

export function checkItems(length, line) {
    if (length > DEFAULT_LIMITS.items) {
        throw new BuckyError("MemoryError", `list too large (limit ${DEFAULT_LIMITS.items} items)`, line || 0);
    }
}

/**
 * Refuse a value that is too big once fully unfolded, before anything walks or
 * prints it. A list holding itself twice, forty levels deep, is tiny in memory
 * and endless to print; a self-referencing list ends here too. Returns `value`.
 */
function checkSize(value) {
    if (typeof value !== "string" && (value === null || typeof value !== "object")) return value;
    const limit = 2 * DEFAULT_LIMITS.text;
    let total = 0;
    const stack = [value];
    while (stack.length) {
        const v = stack.pop();
        if (typeof v === "string") total += v.length;
        else if (Array.isArray(v)) {
            total += v.length;
            if (total <= limit) for (let i = 0; i < v.length; i++) stack.push(v[i]);
        } else if (isDict(v) || isNamespace(v)) {
            for (const k of Object.keys(v)) { total += k.length + 1; stack.push(v[k]); }
        }
        if (total > limit) {
            throw new BuckyError("MemoryError", "value too large or self-referencing (size limit)", 0);
        }
    }
    work(total);
    return value;
}

/** Below this many comparisons at worst, the browser's own search is fast enough. */
const LONG_SEARCH = 10000000;

/**
 * Where `needle` starts in `text`: left to right, not overlapping, at most `max`.
 *
 * Reads every character once (Knuth-Morris-Pratt). The browser's own search is
 * faster on ordinary text, but on text built to upset it one find() went on for
 * minutes, and nothing can interrupt it.
 */
function placesOf(text, needle, max) {
    const back = new Int32Array(needle.length);
    for (let i = 1, k = 0; i < needle.length; i++) {
        while (k && needle.charCodeAt(i) !== needle.charCodeAt(k)) k = back[k - 1];
        if (needle.charCodeAt(i) === needle.charCodeAt(k)) k++;
        back[i] = k;
    }
    const places = [];
    for (let i = 0, k = 0; i < text.length && places.length < max; i++) {
        while (k && text.charCodeAt(i) !== needle.charCodeAt(k)) k = back[k - 1];
        if (text.charCodeAt(i) === needle.charCodeAt(k)) k++;
        if (k === needle.length) {
            places.push(i - k + 1);
            k = 0;
        }
    }
    return places;
}

/** text.indexOf(needle) that never takes longer than reading both once or so. */
function indexIn(text, needle) {
    const find = String(needle);
    if (text.length * find.length <= LONG_SEARCH) return text.indexOf(find);
    const places = placesOf(text, find, 1);
    return places.length ? places[0] : -1;
}

/** text.split(separator), likewise. */
function splitOn(text, separator) {
    if (separator === undefined) return [text];
    const by = String(separator);
    if (text.length * by.length <= LONG_SEARCH) return text.split(by);
    const parts = [];
    let from = 0;
    for (const at of placesOf(text, by, Infinity)) {
        parts.push(text.slice(from, at));
        from = at + by.length;
    }
    parts.push(text.slice(from));
    return parts;
}

/**
 * A plain data object. Host prototypes, class instances and the interpreter's
 * own marker objects (input, the form/menu widgets) are not dicts.
 */
function isDict(v) {
    if (!v || typeof v !== "object" || v === Object.prototype) return false;
    const proto = Object.getPrototypeOf(v);
    if (proto !== null && proto !== Object.prototype) return false;
    return !isNamespace(v) && !hasOwn(v, "__pyfunc__") && !hasOwn(v, "__input__")
        && !hasOwn(v, "__interactive__");
}

/** Render a value the way Python's str()/print would. */
function pyStr(value) {
    const text = render(checkSize(value));
    checkText(text.length);
    return text;
}
function pyRepr(value) {
    const text = renderRepr(checkSize(value));
    checkText(text.length);
    return text;
}
function render(value) {
    if (value === true) return "True";
    if (value === false) return "False";
    if (value === null || value === undefined) return "None";
    // Display token (UI toolkit return value, Phase 4.5B BUG 3): render as its
    // text so str()/f-strings/file writes capture the content normally. The
    // no-re-print behaviour lives in print(), not here.
    if (value && value.__display__ === true) return String(value.text == null ? "" : value.text);
    if (typeof value === "string") return value;
    if (typeof value === "number") return numStr(value);
    if (Array.isArray(value)) return rendered("[" + value.map(renderRepr).join(", ") + "]");
    if (value instanceof PyFunction) return `<function ${value.def.name}>`;
    if (value && value.__module__) return `<module ${value.__name__ || ""}>`;
    if (typeof value === "function") return `<builtin ${value.pyName || "fn"}>`;
    if (isDict(value)) {
        return rendered("{" + Object.keys(value).map((k) => `${renderRepr(k)}: ${renderRepr(value[k])}`).join(", ") + "}");
    }
    return String(value);
}
/** Every level of a nested value writes the text of all levels inside it once more. */
function rendered(text) {
    work(text.length >> 6);
    return text;
}
function renderRepr(value) {
    if (typeof value === "string") return "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
    return render(value);
}
function numStr(n) {
    if (Number.isInteger(n)) return String(n);
    return String(n);
}
function truthy(v) {
    if (v === null || v === undefined || v === false) return false;
    if (v === 0 || v === "") return false;
    if (Array.isArray(v)) return v.length > 0;
    if (isDict(v)) {
        const size = Object.keys(v).length;
        work(size);
        return size > 0;
    }
    return Boolean(v);
}

// ============================================================================
// 4. EVALUATOR
// ============================================================================

class Scope {
    constructor(parent) {
        this.vars = Object.create(null);
        this.parent = parent || null;
    }
    has(name) {
        return name in this.vars || (this.parent ? this.parent.has(name) : false);
    }
    get(name) {
        if (name in this.vars) return this.vars[name];
        if (this.parent) return this.parent.get(name);
        return undefined;
    }
    hasLocalChain(name) {
        let s = this;
        while (s) { if (name in s.vars) return s; s = s.parent; }
        return null;
    }
    set(name, value) {
        this.vars[name] = value;
    }
}

class Interpreter {
    constructor(options = {}) {
        this.limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
        this.output = [];
        this.stdout = typeof options.stdout === "function" ? options.stdout : null;
        this.modules = options.modules || {};
        this.steps = 0;
        this.depth = 0;
        this.line = 0;
        this.allocated = 0;
        this.small = 0;
        this.unseen = 0;
        this.deadline = Infinity;
        this.outputChars = 0;
        this.global = new Scope(null);
        this.callStack = [];
        // Program arguments -> global `args` (user args, program name excluded).
        // Set BEFORE builtins so a runtime-provided richer `args`/`argv` (the
        // flag parser) overrides these defaults when present.
        this.global.set("args", Array.isArray(options.argv) ? options.argv.slice() : []);
        this.global.set("argv", Array.isArray(options.argv) ? ["script", ...options.argv] : ["script"]);
        this.installBuiltins(options.builtins || {});
    }

    tick() {
        if (++this.steps > this.limits.steps) {
            throw new BuckyError("RuntimeError", "step budget exceeded (possible infinite loop)", 0);
        }
        this.look();
    }

    /** From here this run holds the page: a new stretch of time. */
    hold() {
        running = this;
        this.unseen = 0;
        this.deadline = performance.now() + this.limits.milliseconds;
    }

    /** Stop a run that has held the page for too long. */
    look() {
        this.unseen = 0;
        if (performance.now() > this.deadline) {
            throw new BuckyError("TimeoutError", `time limit reached (${this.limits.milliseconds / 1000} seconds): `
                + "the script was stopped to keep the page usable", this.line);
        }
    }

    work(amount) {
        this.unseen += amount;
        if (this.unseen >= LOOK_EVERY) this.look();
    }

    /** Count a newly produced value against the run's budget. */
    charge(value) {
        let size = 0;
        let taken = 0;
        if (typeof value === "string") { size = value.length; taken = 3 + (size >> 3); }
        else if (Array.isArray(value)) { size = value.length; taken = 6 + size; }
        else if (isDict(value)) { size = Object.keys(value).length; taken = 40 + 4 * size; }
        if (size > ALLOCATION_FLOOR) this.spend(size);
        else if ((this.small += taken) > this.limits.allocation) this.tooMuch();
        return value;
    }

    /** The same for a native that makes many small values at once: call it before making them. */
    spend(units) {
        this.allocated += units;
        if (this.allocated > this.limits.allocation) this.tooMuch();
    }

    tooMuch() {
        throw new BuckyError("MemoryError", "memory limit exceeded: this run created too much data", 0);
    }

    print(...vals) {
        // Phase 4.5B BUG 3: a lone, already-streamed display token (the return of
        // table.render()/status.card()/progress.*/notify) must NOT be re-emitted,
        // so `print(table.render(rows))` shows the table exactly once. A display
        // used among other args / inside an f-string still renders as its text.
        if (vals.length === 1 && vals[0] && vals[0].__display__ === true && vals[0]._shown) {
            vals[0]._shown = false; // one-shot: a later explicit re-print is honoured
            return null;
        }
        // Counted before the parts become one line: a thousand times the same text
        // is a thousand references, until something joins them.
        const full = () => new BuckyError("RuntimeError", "output limit reached", 0);
        if (this.output.length >= this.limits.output) throw full();
        this.outputChars += Math.max(0, vals.length - 1);
        const line = vals.map((v) => {
            const text = pyStr(v);
            if ((this.outputChars += text.length) > this.limits.outputChars) throw full();
            return text;
        }).join(" ");
        this.output.push(line);
        if (this.stdout) this.stdout(line);
        return null;
    }

    installBuiltins(extra) {
        const b = makeBuiltins(this);
        Object.keys(b).forEach((k) => this.global.set(k, b[k]));
        Object.keys(extra).forEach((k) => this.global.set(k, extra[k]));
    }

    // The evaluator is generator-based so a script can SUSPEND at input() and
    // RESUME when the host supplies a line — without rewriting the recursive
    // tree-walk. Pure helpers (binop, compare, subscript, getAttr, toIterable,
    // bindForTargets) stay synchronous; anything that can transitively reach a
    // call (and therefore input) is a generator delegated to with `yield*`.
    * run(source) {
        const text = String(source == null ? "" : source);
        if (text.length > this.limits.text) {
            throw new BuckyError("MemoryError", `script too large (limit ${this.limits.text} characters)`, 0);
        }
        const ast = new Parser(tokenize(text)).parseProgram();
        yield* this.execBlock(ast.body, this.global);
    }

    * execBlock(stmts, scope) {
        for (const stmt of stmts) yield* this.execStmt(stmt, scope);
    }

    * execStmt(stmt, scope) {
        this.tick(); // first: time that ran out went to the statement before this one
        this.line = stmt.line || this.line;
        switch (stmt.type) {
            case "ExprStmt":
                yield* this.eval(stmt.value, scope);
                return;
            case "Assign": {
                const value = yield* this.eval(stmt.value, scope);
                for (const target of stmt.targets) yield* this.assign(target, value, scope);
                return;
            }
            case "AugAssign": {
                const current = yield* this.eval(stmt.target, scope);
                const rhs = yield* this.eval(stmt.value, scope);
                yield* this.assign(stmt.target, this.charge(this.binop(stmt.op, current, rhs, stmt.line)), scope);
                return;
            }
            case "If": {
                for (const clause of stmt.clauses) {
                    if (truthy(yield* this.eval(clause.test, scope))) {
                        yield* this.execBlock(clause.body, scope);
                        return;
                    }
                }
                yield* this.execBlock(stmt.orelse, scope);
                return;
            }
            case "While": {
                let iters = 0;
                const test = () => { this.look(); this.line = stmt.line; return this.eval(stmt.test, scope); };
                while (truthy(yield* test())) {
                    if (++iters > this.limits.loops) {
                        throw new BuckyError("RuntimeError", "loop iteration limit exceeded", stmt.line);
                    }
                    this.tick();
                    const sig = yield* this.runLoopBody(stmt.body, scope);
                    if (sig === BREAK) break;
                }
                return;
            }
            case "For": {
                const iterable = this.toIterable(yield* this.eval(stmt.iter, scope), stmt.line);
                let iters = 0;
                for (const item of iterable) {
                    if (++iters > this.limits.loops) {
                        throw new BuckyError("RuntimeError", "loop iteration limit exceeded", stmt.line);
                    }
                    this.tick();
                    this.line = stmt.line;
                    this.bindForTargets(stmt.targets, item, scope, stmt.line);
                    const sig = yield* this.runLoopBody(stmt.body, scope);
                    if (sig === BREAK) break;
                }
                return;
            }
            case "FunctionDef":
                scope.set(stmt.name, new PyFunction(stmt, scope));
                return;
            case "Return": {
                const v = stmt.value ? (yield* this.eval(stmt.value, scope)) : null;
                throw new ReturnSignal(v);
            }
            case "Break":
                throw BREAK;
            case "Continue":
                throw CONTINUE;
            case "Pass":
                return;
            case "Import":
                stmt.imports.forEach((imp) => this.doImport(imp.module, imp.alias, scope, stmt.line));
                return;
            case "ImportFrom":
                this.doImportFrom(stmt, scope);
                return;
            default:
                throw new BuckyError("RuntimeError", `unsupported statement '${stmt.type}'`, stmt.line);
        }
    }

    * runLoopBody(body, scope) {
        try {
            yield* this.execBlock(body, scope);
        } catch (e) {
            if (e === BREAK) return BREAK;
            if (e === CONTINUE) return CONTINUE;
            throw e;
        }
        return null;
    }

    // --- imports ---

    resolveModule(name, line) {
        if (Object.prototype.hasOwnProperty.call(this.modules, name)) return this.modules[name];
        const available = Object.keys(this.modules).filter((k) => !/^bucky$/.test(k)).sort();
        const hint = available.length ? ` (available: ${available.join(", ")})` : "";
        throw new BuckyError("ImportError", `no module named '${name}'${hint}`, line, name);
    }

    doImport(moduleName, alias, scope, line) {
        const mod = this.resolveModule(moduleName, line);
        if (alias) {
            scope.set(alias, mod);
            return;
        }
        // import a.b.c -> bind top name "a" with nested namespace objects.
        const parts = moduleName.split(".");
        if (parts.length === 1) {
            scope.set(parts[0], mod);
            return;
        }
        let root = scope.hasLocalChain(parts[0]) ? scope.get(parts[0]) : null;
        if (!isNamespace(root)) {
            root = { __module__: true, __name__: parts[0] };
            scope.set(parts[0], root);
        }
        let cur = root;
        for (let k = 1; k < parts.length; k++) {
            const full = parts.slice(0, k + 1).join(".");
            const sub = (k === parts.length - 1) ? mod : (this.modules[full] || { __module__: true, __name__: full });
            if (!isNamespace(cur[parts[k]])) cur[parts[k]] = sub;
            cur = cur[parts[k]];
        }
    }

    doImportFrom(stmt, scope) {
        const mod = this.resolveModule(stmt.module, stmt.line);
        if (stmt.star) {
            Object.keys(mod).forEach((k) => {
                if (k.startsWith("__")) return;
                scope.set(k, mod[k]);
            });
            return;
        }
        stmt.names.forEach(({ name, alias }) => {
            checkName(name, stmt.line);
            if (!hasOwn(mod, name)) {
                throw new BuckyError("ImportError", `cannot import name '${name}' from '${stmt.module}'`, stmt.line, name);
            }
            scope.set(alias || name, mod[name]);
        });
    }

    // --- assignment targets ---

    * assign(target, value, scope) {
        if (target.type === "Name") {
            scope.set(target.id, value);
            return;
        }
        if (target.type === "Subscript") {
            const obj = yield* this.eval(target.object, scope);
            const key = yield* this.eval(target.index, scope);
            if (Array.isArray(obj)) {
                if (!Number.isInteger(key)) throw new BuckyError("TypeError", "indices must be integers", target.line);
                const idx = key < 0 ? obj.length + key : key;
                if (idx < 0 || idx >= obj.length) {
                    throw new BuckyError("IndexError", "assignment index out of range", target.line);
                }
                obj[idx] = value;
            } else if (isDict(obj)) {
                obj[keyOf(key, target.line)] = value;
            } else {
                throw new BuckyError("TypeError", "object does not support item assignment", target.line);
            }
            return;
        }
        if (target.type === "Attribute") {
            const obj = yield* this.eval(target.object, scope);
            if (isDict(obj) || isNamespace(obj)) obj[checkName(target.attr, target.line)] = value;
            else throw new BuckyError("TypeError", "cannot set attribute on this value", target.line);
            return;
        }
        if (target.type === "Tuple" || target.type === "List") {
            const arr = Array.from(this.toIterable(value, target.line));
            if (arr.length !== target.elts.length) {
                throw new BuckyError("ValueError", `cannot unpack ${arr.length} values into ${target.elts.length} targets`, target.line);
            }
            for (let idx = 0; idx < target.elts.length; idx++) yield* this.assign(target.elts[idx], arr[idx], scope);
            return;
        }
        throw new BuckyError("SyntaxError", "invalid assignment target", target.line);
    }

    bindForTargets(targets, item, scope, line) {
        if (targets.length === 1) {
            scope.set(targets[0], item);
            return;
        }
        const arr = Array.from(this.toIterable(item, line));
        if (arr.length !== targets.length) {
            throw new BuckyError("ValueError", `cannot unpack ${arr.length} values into ${targets.length} targets`, line);
        }
        targets.forEach((t, idx) => scope.set(t, arr[idx]));
    }

    toIterable(value, line) {
        if (Array.isArray(value)) return value;
        if (typeof value === "string") return value.split("");
        if (isDict(value)) return Object.keys(value);
        throw new BuckyError("TypeError", `'${typeName(value)}' object is not iterable`, line);
    }

    // --- expression evaluation ---

    * eval(node, scope) {
        switch (node.type) {
            case "Num": return node.value;
            case "Str": return node.value;
            case "Const": return node.value;
            case "FStr": return this.charge(yield* this.evalFString(node.value, scope, node.line));
            case "Name": {
                const s = scope.hasLocalChain(node.id);
                if (!s) throw new BuckyError("NameError", `name '${node.id}' is not defined`, node.line, node.id);
                return s.vars[node.id];
            }
            case "List":
            case "Tuple": {
                const out = [];
                for (const e of node.elts) out.push(yield* this.eval(e, scope));
                return this.charge(out);
            }
            case "Dict": {
                const obj = makeDict();
                for (let i = 0; i < node.keys.length; i++) {
                    const k = keyOf(yield* this.eval(node.keys[i], scope), node.line);
                    obj[k] = yield* this.eval(node.values[i], scope);
                }
                return this.charge(obj);
            }
            case "BoolOp": {
                const left = yield* this.eval(node.left, scope);
                if (node.op === "and") return truthy(left) ? (yield* this.eval(node.right, scope)) : left;
                return truthy(left) ? left : (yield* this.eval(node.right, scope));
            }
            case "Unary": {
                if (node.op === "not") return !truthy(yield* this.eval(node.operand, scope));
                const v = checkSize(yield* this.eval(node.operand, scope));
                if (node.op === "-") return -v;
                return +v;
            }
            case "BinOp": {
                const l = yield* this.eval(node.left, scope);
                const r = yield* this.eval(node.right, scope);
                return this.charge(this.binop(node.op, l, r, node.line));
            }
            case "Compare": {
                const l = yield* this.eval(node.left, scope);
                const r = yield* this.eval(node.right, scope);
                return this.compare(node.op, l, r, node.line);
            }
            case "Ternary":
                return truthy(yield* this.eval(node.test, scope))
                    ? (yield* this.eval(node.body, scope))
                    : (yield* this.eval(node.orelse, scope));
            case "Attribute":
                return this.getAttr(yield* this.eval(node.object, scope), node.attr, node.line);
            case "Subscript": {
                const obj = yield* this.eval(node.object, scope);
                const idx = yield* this.eval(node.index, scope);
                return this.subscript(obj, idx, node.line);
            }
            case "Slice":
                return this.charge(yield* this.slice(node, scope));
            case "Call":
                return yield* this.evalCall(node, scope);
            default:
                throw new BuckyError("RuntimeError", `cannot evaluate '${node.type}'`, node.line);
        }
    }

    * evalFString(raw, scope, line) {
        let out = "";
        let i = 0;
        while (i < raw.length) {
            const ch = raw[i];
            if (ch === "{") {
                if (raw[i + 1] === "{") { out += "{"; i += 2; continue; }
                let depth = 1;
                let expr = "";
                i++;
                while (i < raw.length && depth > 0) {
                    if (raw[i] === "{") depth++;
                    else if (raw[i] === "}") { depth--; if (depth === 0) break; }
                    expr += raw[i];
                    i++;
                }
                i++; // closing }
                // Strip a trailing :format spec (best-effort; spec ignored).
                let exprText = expr;
                const colon = topLevelColon(expr);
                if (colon >= 0) exprText = expr.slice(0, colon);
                this.look();
                let astNode;
                try {
                    astNode = parseExpressionString(decodeFStringEscapes(exprText));
                } catch (e) {
                    throw new BuckyError("SyntaxError", `invalid f-string expression: ${exprText.trim()}`, line);
                }
                out += pyStr(yield* this.eval(astNode, scope));
                checkText(out.length, line);
                continue;
            }
            if (ch === "}") {
                if (raw[i + 1] === "}") { out += "}"; i += 2; continue; }
                out += "}";
                i++;
                continue;
            }
            if (ch === "\\") {
                out += decodeEscape(raw[i + 1], '"');
                i += 2;
                continue;
            }
            out += ch;
            i++;
        }
        return out;
    }

    binop(op, a, b, line) {
        if (typeof a !== "number" || typeof b !== "number") this.look();
        // Any operator may coerce a list to text.
        if (typeof a === "object" || typeof b === "object") { checkSize(a); checkSize(b); }
        switch (op) {
            case "+":
                if (typeof a === "number" && typeof b === "number") return a + b;
                if (Array.isArray(a) && Array.isArray(b)) { checkItems(a.length + b.length, line); return a.concat(b); }
                if (typeof a === "string" || typeof b === "string") {
                    const left = pyStr(a);
                    const right = pyStr(b);
                    checkText(left.length + right.length, line);
                    return left + right;
                }
                return a + b;
            case "-": return a - b;
            case "*":
                if (typeof a === "string" && typeof b === "number") {
                    const times = Math.max(0, Math.floor(b)) || 0;
                    checkText(a.length * times, line);
                    return a.repeat(times);
                }
                if (Array.isArray(a) && typeof b === "number") {
                    const r = [];
                    const times = a.length ? Math.max(0, Math.ceil(b)) : 0;
                    checkItems(a.length * times, line);
                    for (let k = 0; k < times; k++) for (let j = 0; j < a.length; j++) r.push(a[j]);
                    return r;
                }
                return a * b;
            case "/":
                if (b === 0) throw new BuckyError("ZeroDivisionError", "division by zero", line);
                return a / b;
            case "//":
                if (b === 0) throw new BuckyError("ZeroDivisionError", "integer division by zero", line);
                return Math.floor(a / b);
            case "%":
                // `'hi %s' % name` — string formatting, not arithmetic.
                //
                // This used to `return a` for anything non-numeric, so
                // `print('hi %s' % 'bob')` printed `hi %s`: no error, no
                // warning, just the wrong answer. A silently wrong result is
                // worse than a refusal, because nothing points at the cause.
                if (typeof a === "string") return pyFormat(a, b, line);
                if (b === 0) throw new BuckyError("ZeroDivisionError", "modulo by zero", line);
                if (typeof a === "number") return ((a % b) + b) % b;
                throw new BuckyError("TypeError",
                    `unsupported operand type(s) for %: '${typeName(a)}'`, line);
            case "**": return Math.pow(a, b);
            default:
                throw new BuckyError("RuntimeError", `unsupported operator '${op}'`, line);
        }
    }

    compare(op, a, b, line) {
        if (typeof a !== "number" || typeof b !== "number") this.look();
        if (typeof a === "object" || typeof b === "object") { checkSize(a); checkSize(b); }
        switch (op) {
            case "==": return pyEquals(a, b);
            case "!=": return !pyEquals(a, b);
            case "<": return a < b;
            case "<=": return a <= b;
            case ">": return a > b;
            case ">=": return a >= b;
            case "is": return a === b || pyEquals(a, b);
            case "is not": return !(a === b || pyEquals(a, b));
            case "in": return this.contains(b, a, line);
            case "not in": return !this.contains(b, a, line);
            default:
                throw new BuckyError("RuntimeError", `unsupported comparison '${op}'`, line);
        }
    }

    contains(container, item, line) {
        if (Array.isArray(container)) return container.some((x) => pyEquals(x, item));
        if (typeof container === "string") return indexIn(container, checkSize(item)) >= 0;
        if (isDict(container)) return hasOwn(container, String(checkSize(item)));
        throw new BuckyError("TypeError", "argument is not iterable", line);
    }

    subscript(obj, key, line) {
        if (Array.isArray(obj) || typeof obj === "string") {
            let idx = key;
            if (!Number.isInteger(idx)) throw new BuckyError("TypeError", "indices must be integers", line);
            if (idx < 0) idx += obj.length;
            if (idx < 0 || idx >= obj.length) throw new BuckyError("IndexError", "index out of range", line);
            return obj[idx];
        }
        if (isDict(obj)) {
            const k = keyOf(key, line);
            if (!hasOwn(obj, k)) throw new BuckyError("KeyError", `'${k}'`, line, k);
            return obj[k];
        }
        throw new BuckyError("TypeError", `'${typeName(obj)}' object is not subscriptable`, line);
    }

    /**
     * a[i:j:k] — including a NEGATIVE step.
     *
     * `a[::-1]` used to hang the VM. The old loop was
     * `for (k = start; k < stop; k += step)`, which with step -1 starts at 0,
     * decrements, and never reaches its stop — an infinite loop with no
     * `tick()` inside it, so no budget could ever stop it. Reversing a list or
     * a string is an everyday idiom, and the cost of getting it wrong was a
     * frozen browser tab rather than an error message.
     *
     * Negative steps also need their OWN clamping: Python's defaults flip
     * (start defaults to len-1, stop to "before the beginning"), and the
     * ordinary `max(0, ...)` / `min(len, ...)` would collapse the range to
     * nothing. `tick()` runs per element so a slice of a huge list still
     * answers to the step budget instead of blocking.
     */
    * slice(node, scope) {
        const obj = yield* this.eval(node.object, scope);
        if (!Array.isArray(obj) && typeof obj !== "string") {
            throw new BuckyError("TypeError", "object is not sliceable", node.line);
        }
        const len = obj.length;
        const step = node.step != null ? checkSize(yield* this.eval(node.step, scope)) : 1;
        if (step === 0) {
            throw new BuckyError("ValueError", "slice step cannot be zero", node.line);
        }
        const omlaag = step < 0;

        let startRaw = omlaag ? len - 1 : 0;
        if (node.start != null) {
            startRaw = checkSize(yield* this.eval(node.start, scope));
            if (startRaw < 0) startRaw += len;
        }
        let stopRaw = omlaag ? -1 : len;
        if (node.stop != null) {
            stopRaw = checkSize(yield* this.eval(node.stop, scope));
            if (stopRaw < 0) stopRaw += len;
        }

        if (!omlaag) {
            const start = Math.max(0, startRaw);
            const stop = Math.min(len, stopRaw);
            if (step === 1) return obj.slice(start, stop);
            const out = [];
            for (let k = start; k < stop; k += step) { this.tick(node.line); out.push(obj[k]); }
            return typeof obj === "string" ? out.join("") : out;
        }

        const start = Math.min(len - 1, startRaw);
        const stop = Math.max(-1, stopRaw);
        const out = [];
        for (let k = start; k > stop; k += step) { this.tick(node.line); out.push(obj[k]); }
        return typeof obj === "string" ? out.join("") : out;
    }

    getAttr(obj, name, line) {
        if (isNamespace(obj)) {
            if (name !== "__name__") checkName(name, line);
            if (hasOwn(obj, name)) return obj[name];
            throw new BuckyError("AttributeError", `module has no attribute '${name}'`, line, name);
        }
        checkName(name, line);
        const method = lookupMethod(obj, name, this);
        if (method) return method;
        if (isDict(obj) && hasOwn(obj, name)) return obj[name];
        // Own-property fallback for the `args` list (has()/get()/raw()/flags()).
        // Only OWN function props resolve; prototype methods never leak.
        if (Array.isArray(obj) && hasOwn(obj, name) && typeof obj[name] === "function") {
            return obj[name];
        }
        throw new BuckyError("AttributeError", `'${typeName(obj)}' object has no attribute '${name}'`, line, name);
    }

    * evalCall(node, scope) {
        const callee = yield* this.eval(node.callee, scope);
        // input() is the one builtin that can SUSPEND the runtime: it is a
        // sentinel (not a callable), recognised here. The interpreter yields an
        // input request; the host (interactive terminal) resumes the generator
        // with the typed line. A non-interactive host that supplies no input
        // turns this into a clean, displayed error (see the drivers below).
        if (callee && callee.__input__ === true) {
            let prompt = "";
            if (node.args.length) prompt = pyStr(yield* this.eval(node.args[0].value, scope));
            const value = yield { type: "input", prompt, line: node.line };
            return value == null ? "" : String(value);
        }
        // Rich interactive widgets (Phase 4.5 — form.select / menu.show). Like
        // input() they SUSPEND the run for terminal input, but they first render
        // a prompt (printing options via interp.print through callee.prompt) and
        // then map the typed line back to a structured value (callee.resume). A
        // non-interactive host (BuckyCode "Run") turns the suspension into the
        // same friendly "needs the interactive Terminal" error input() raises.
        if (callee && callee.__interactive__ === true) {
            const iargs = [];
            for (const a of node.args) iargs.push(checkSize(yield* this.eval(a.value, scope)));
            let prompt = "";
            if (typeof callee.prompt === "function") {
                try { prompt = String(callee.prompt(iargs, this) || ""); } catch (_e) { prompt = ""; }
            }
            const value = yield { type: "input", prompt, line: node.line };
            const line = value == null ? "" : String(value);
            return typeof callee.resume === "function" ? callee.resume(line, iargs, this) : line;
        }
        const args = [];
        const kwargs = makeDict();
        for (const a of node.args) {
            const v = yield* this.eval(a.value, scope);
            if (a.kw) kwargs[checkName(a.kw, node.line)] = v;
            else args.push(v);
        }
        return yield* this.callValue(callee, args, kwargs, node.line);
    }

    * callValue(callee, args, kwargs, line) {
        if (callee instanceof PyFunction) {
            return yield* this.callPyFunction(callee, args, kwargs, line);
        }
        if (typeof callee === "function") {
            this.look();
            try {
                // Host functions stringify and walk their arguments.
                if (!callee.trusted) {
                    args.forEach(checkSize);
                    Object.keys(kwargs).forEach((k) => checkSize(kwargs[k]));
                }
                const r = callee(args, kwargs, this);
                if (typeof r === "string") checkText(r.length, line);
                else if (Array.isArray(r)) checkItems(r.length, line);
                // A borrowed value (d.get, l.pop) already exists: not charged.
                if (!callee.borrows) this.charge(r);
                return r === undefined ? null : r;
            } catch (e) {
                if (e instanceof BuckyError && !e.line) e.line = line; // the size checks do not know where they were called
                if (e instanceof BuckyError || e instanceof ReturnSignal || e === BREAK || e === CONTINUE || (e && e.__exit__)) throw e;
                throw new BuckyError(e.buckyType || "RuntimeError", e.message || "call failed", line, e.varName || null);
            }
        }
        throw new BuckyError("TypeError", `'${typeName(callee)}' object is not callable`, line);
    }

    * callPyFunction(fn, args, kwargs, line) {
        if (++this.depth > this.limits.depth) {
            this.depth--;
            throw new BuckyError("RecursionError", "maximum recursion depth exceeded", line);
        }
        const scope = new Scope(fn.env);
        const params = fn.def.params;
        for (let idx = 0; idx < params.length; idx++) {
            const p = params[idx];
            if (idx < args.length) scope.set(p.name, args[idx]);
            else if (hasOwn(kwargs, p.name)) scope.set(p.name, kwargs[p.name]);
            else if (p.default !== null) scope.set(p.name, yield* this.eval(p.default, fn.env));
            else { this.depth--; throw new BuckyError("TypeError", `${fn.def.name}() missing argument '${p.name}'`, line, p.name); }
        }
        // Frame for tracebacks: who was called and from which line.
        this.callStack.push({ name: fn.def.name, calledAt: line });
        try {
            yield* this.execBlock(fn.def.body, scope);
        } catch (e) {
            if (e instanceof ReturnSignal) { this.callStack.pop(); this.depth--; return e.value; }
            // Capture the active frame chain at the deepest point of failure.
            if (e instanceof BuckyError && !e.stackFrames) e.stackFrames = this.callStack.slice();
            this.callStack.pop();
            this.depth--;
            throw e;
        }
        this.callStack.pop();
        this.depth--;
        return null;
    }
}

// ----- value helpers reused by methods/builtins -----------------------------

function isNamespace(v) {
    return !!v && typeof v === "object" && hasOwn(v, "__module__") && v.__module__ === true;
}
function typeName(v) {
    if (v === null || v === undefined) return "NoneType";
    if (typeof v === "boolean") return "bool";
    if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
    if (typeof v === "string") return "str";
    if (Array.isArray(v)) return "list";
    if (v instanceof PyFunction || typeof v === "function") return "function";
    if (isDict(v)) return "dict";
    return "object";
}
function pyEquals(a, b) {
    work(typeof a === "string" && typeof b === "string" && a.length === b.length ? 1 + (a.length >> 6) : 1);
    if (a === b) return true;
    checkSize(a);
    checkSize(b);
    return equalValues(a, b);
}
function equalValues(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((x, i) => equalValues(x, b[i]));
    }
    if (isDict(a) && isDict(b)) {
        const ka = Object.keys(a);
        const kb = Object.keys(b);
        return ka.length === kb.length && ka.every((k) => hasOwn(b, k) && equalValues(a[k], b[k]));
    }
    return false;
}
function topLevelColon(expr) {
    let depth = 0;
    for (let i = 0; i < expr.length; i++) {
        const c = expr[i];
        if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") depth--;
        else if (c === ":" && depth === 0) return i;
    }
    return -1;
}
function decodeFStringEscapes(text) {
    return text;
}

// ----- string / list / dict methods -----------------------------------------

function native(name, fn) {
    fn.pyName = name;
    return fn;
}
/** A native that may receive any value as it is: it never stringifies unchecked. */
function trusted(fn) {
    fn.trusted = true;
    return fn;
}
/** A native that returns an existing value rather than a new one. */
function borrows(fn) {
    fn.borrows = true;
    return fn;
}

function lookupMethod(obj, name, interp) {
    let table = null;
    if (typeof obj === "string") table = STRING_METHODS;
    else if (Array.isArray(obj)) table = LIST_METHODS;
    else if (isDict(obj)) table = DICT_METHODS;
    return table && hasOwn(table, name) ? bindMethod(table[name], obj) : null;
}
function bindMethod(fn, self) {
    const bound = native(fn.pyName || "method", (args, kwargs, interp) => fn(self, args, kwargs, interp));
    bound.trusted = fn.trusted;
    bound.borrows = fn.borrows;
    return bound;
}

const STRING_METHODS = {
    upper: native("upper", (s) => s.toUpperCase()),
    lower: native("lower", (s) => s.toLowerCase()),
    strip: native("strip", (s, a) => a && a[0] ? trimChars(s, a[0], true, true) : s.trim()),
    lstrip: native("lstrip", (s, a) => a && a[0] ? trimChars(s, a[0], true, false) : s.trimStart()),
    rstrip: native("rstrip", (s, a) => a && a[0] ? trimChars(s, a[0], false, true) : s.trimEnd()),
    title: native("title", (s) => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())),
    capitalize: native("capitalize", (s) => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s),
    replace: native("replace", (s, a) => {
        const parts = splitOn(s, a[0]);
        const by = a[1] === undefined ? "," : String(a[1]);
        checkText(parts.reduce((n, p) => n + p.length, (parts.length - 1) * by.length));
        return parts.join(by);
    }),
    split: native("split", (s, a, kw, interp) => pieces(interp, a && a[0] != null ? splitOn(s, a[0]) : s.trim().split(/\s+/).filter(Boolean))),
    join: native("join", (s, a) => {
        let length = 0;
        const parts = (a[0] || []).map((v) => {
            const text = pyStr(v);
            length += text.length + s.length;
            checkText(length - s.length);
            return text;
        });
        return parts.join(s);
    }),
    startswith: native("startswith", (s, a) => s.startsWith(a[0])),
    endswith: native("endswith", (s, a) => s.endsWith(a[0])),
    find: native("find", (s, a) => indexIn(s, a[0])),
    count: native("count", (s, a) => a[0] === "" ? s.length + 1 : splitOn(s, a[0]).length - 1),
    zfill: native("zfill", (s, a) => { checkText(Number(a[0])); return s.padStart(a[0], "0"); }),
    ljust: native("ljust", (s, a) => { checkText(Number(a[0])); return s.padEnd(a[0], a[1] || " "); }),
    rjust: native("rjust", (s, a) => { checkText(Number(a[0])); return s.padStart(a[0], a[1] || " "); }),
    // BLOK 4 - de methoden waar een speler het snelst tegenaan loopt. Ze zijn
    // los stuk voor stuk triviaal, en samen schelen ze meer frustratie dan
    // try/except: dit is wat je typt zodra je tekst uit een leak of een
    // profielnaam moet verwerken.
    isdigit: native("isdigit", (s) => s.length > 0 && /^[0-9]+$/.test(s)),
    isalpha: native("isalpha", (s) => s.length > 0 && /^[A-Za-z]+$/.test(s)),
    isupper: native("isupper", (s) => /[A-Za-z]/.test(s) && s === s.toUpperCase()),
    islower: native("islower", (s) => /[A-Za-z]/.test(s) && s === s.toLowerCase()),
    isspace: native("isspace", (s) => s.length > 0 && s.trim() === ""),
    swapcase: native("swapcase", (s) => s.replace(/[a-zA-Z]/g,
        (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))),
    casefold: native("casefold", (s) => s.toLowerCase()),
    splitlines: native("splitlines", (s, a, kw, interp) => (s === "" ? [] : pieces(interp, s.split(/\r?\n/)))),
    removeprefix: native("removeprefix", (s, a) =>
        (a[0] && s.startsWith(a[0]) ? s.slice(a[0].length) : s)),
    removesuffix: native("removesuffix", (s, a) =>
        (a[0] && s.endsWith(a[0]) ? s.slice(0, -a[0].length) : s)),
    center: native("center", (s, a) => {
        const n = Number(a[0]) || 0;
        checkText(n);
        if (s.length >= n) return s;
        const links = Math.floor((n - s.length) / 2);
        const vul = a.length > 1 ? String(a[1])[0] : " ";
        return vul.repeat(links) + s + vul.repeat(n - s.length - links);
    }),
    // `index` gooit waar `find` -1 geeft. Dat verschil is het hele punt van de
    // twee: `find` gebruik je in een `if`, `index` als je zeker weet dat het
    // erin staat en een stille -1 verderop een IndexError zou worden.
    index: native("index", (s, a, kw, interp, line) => {
        const i = indexIn(s, a[0]);
        if (i < 0) throw new BuckyError("ValueError", "substring not found", line || 0);
        return i;
    }),
    rsplit: native("rsplit", (s, a, kw, interp) => {
        const sep = a[0];
        if (sep == null) return pieces(interp, s.split(/\s+/).filter((x) => x !== ""));
        const delen = pieces(interp, splitOn(s, sep));
        const n = a.length > 1 ? Number(a[1]) : -1;
        if (n < 0 || delen.length <= n + 1) return delen;
        return [delen.slice(0, delen.length - n).join(sep), ...delen.slice(delen.length - n)];
    }),
    partition: native("partition", (s, a) => {
        const i = indexIn(s, a[0]);
        return i < 0 ? [s, "", ""] : [s.slice(0, i), a[0], s.slice(i + a[0].length)];
    }),
    format: native("format", (s, a) => {
        let idx = 0;
        let length = s.length;
        return s.replace(/\{\}/g, () => {
            const text = pyStr(a[idx++]);
            length += text.length;
            checkText(length);
            return text;
        });
    })
};
function trimChars(s, chars, left, right) {
    const set = new Set(typeof chars === "string" ? chars.split("") : chars);
    let start = 0;
    let end = s.length;
    if (left) while (start < end && set.has(s[start])) start++;
    if (right) while (end > start && set.has(s[end - 1])) end--;
    return s.slice(start, end);
}
/** A list of new, short texts: each takes more room than the entry that points at it. */
function pieces(interp, parts) {
    interp.spend(4 * parts.length);
    return parts;
}

const LIST_METHODS = {
    append: trusted(native("append", (l, a) => { checkItems(l.length + 1); l.push(a[0]); return null; })),
    extend: trusted(native("extend", (l, a, kw, interp) => {
        const more = a[0] || [];
        checkItems(l.length + (more.length || 0));
        interp.charge(more);
        more.forEach((x) => l.push(x));
        return null;
    })),
    insert: trusted(native("insert", (l, a) => { checkItems(l.length + 1); l.splice(checkSize(a[0]), 0, a[1]); return null; })),
    pop: trusted(borrows(native("pop", (l, a) => (a.length ? l.splice(checkSize(a[0]), 1)[0] : l.pop())))),
    remove: trusted(native("remove", (l, a) => { const i = l.findIndex((x) => pyEquals(x, a[0])); if (i >= 0) l.splice(i, 1); return null; })),
    index: trusted(native("index", (l, a) => l.findIndex((x) => pyEquals(x, a[0])))),
    count: trusted(native("count", (l, a) => l.filter((x) => pyEquals(x, a[0])).length)),
    sort: trusted(native("sort", (l, a, kw) => { sortInPlace(l, kw); return null; })),
    clear: trusted(native("clear", (l) => { l.length = 0; return null; })),
    reverse: trusted(native("reverse", (l) => { l.reverse(); return null; })),
    copy: trusted(native("copy", (l) => l.slice()))
};
/**
 * `'%s scored %d' % value` — printf-style formatting.
 *
 * Supports the specifiers a player actually types: s d i f g r % plus an
 * optional width and precision (`%-8s`, `%5.2f`). A single non-tuple argument
 * fills one slot, exactly as Python does.
 */
function pyFormat(fmt, arg, line) {
    const args = Array.isArray(arg) ? arg.slice() : [arg];
    let i = 0;
    let length = fmt.length;
    const uit = fmt.replace(/%(-)?(\d+)?(?:\.(\d+))?([sdifgr%])/g,
        (heel, links, breedte, precisie, soort) => {
            if (soort === "%") return "%";
            if (i >= args.length) {
                throw new BuckyError("TypeError",
                    "not enough arguments for format string", line);
            }
            const v = args[i++];
            let s;
            if (soort === "d" || soort === "i") s = String(Math.trunc(Number(v)));
            else if (soort === "f") s = Number(v).toFixed(precisie == null ? 6 : Number(precisie));
            else if (soort === "g") s = String(Number(v));
            else if (soort === "r") s = pyRepr(v);
            else s = pyStr(v);
            if (breedte) {
                const n = Number(breedte);
                checkText(n, line);
                s = links ? s.padEnd(n) : s.padStart(n);
            }
            length += s.length;
            checkText(length, line);
            return s;
        });
    if (i < args.length) {
        throw new BuckyError("TypeError",
            "not all arguments converted during string formatting", line);
    }
    return uit;
}

function sortInPlace(l, kw) {
    // `key=` WERD STILZWIJGEND GENEGEERD, en dat is de gevaarlijkste soort
    // fout in dit bestand: `sorted(rows, key=op_naam)` gaf een lijst terug die
    // er goed uitzag en in de verkeerde volgorde stond. Niets wees op de
    // oorzaak.
    //
    // Hem ECHT ondersteunen vraagt de generatormachinerie van de interpreter -
    // een sleutelfunctie is Python-code en `callValue` is een generator, dus
    // `sorted` zou zelf een generator moeten worden. Dat is een eigen ingreep.
    // Tot die er is, is een weigering die zegt wat je in plaats daarvan doet
    // strikt beter dan een stil verkeerd antwoord.
    if (kw && kw.key != null) {
        throw new BuckyError("NotImplementedError",
            "sorted(key=...) is not available yet. Build the pairs yourself: "
            + "rows = [[k(x), x] for x in rows] is not available either, so use "
            + "a loop that appends [key, item] and sort that.", 0);
    }
    const rev = kw && truthy(kw.reverse);
    checkSize(l);
    l.sort((x, y) => {
        workToCompare(x, y);
        return x < y ? -1 : x > y ? 1 : 0;
    });
    if (rev) l.reverse();
}

const DICT_METHODS = {
    keys: trusted(native("keys", (d) => Object.keys(d))),
    values: trusted(native("values", (d) => Object.values(d))),
    items: trusted(native("items", (d, a, kw, interp) => {
        const keys = Object.keys(d);
        interp.spend(PAIR * keys.length);
        return keys.map((k) => [k, d[k]]);
    })),
    get: trusted(borrows(native("get", (d, a) => {
        const k = keyOf(a[0]);
        return hasOwn(d, k) ? d[k] : (a.length > 1 ? a[1] : null);
    }))),
    copy: trusted(native("copy", (d) => makeDict(d))),
    update: trusted(native("update", (d, a, kw, interp) => {
        const more = a[0] || {};
        interp.charge(more);
        for (const k of Object.keys(more)) d[checkName(k)] = more[k];
        return null;
    })),
    // Blok 4. `setdefault` is wat je typt bij de eerste teller of groepering,
    // en zonder hem schrijf je elke keer drie regels met een `in`-controle.
    setdefault: trusted(borrows(native("setdefault", (d, a) => {
        const k = keyOf(a[0]);
        if (!hasOwn(d, k)) d[k] = a.length > 1 ? a[1] : null;
        return d[k];
    }))),
    clear: trusted(native("clear", (d) => { Object.keys(d).forEach((k) => delete d[k]); return null; })),
    pop: trusted(borrows(native("pop", (d, a) => {
        const k = keyOf(a[0]);
        if (hasOwn(d, k)) { const v = d[k]; delete d[k]; return v; }
        return a.length > 1 ? a[1] : null;
    })))
};

// ----- builtins --------------------------------------------------------------

/** What one [a, b] takes, in the units of the allocation budget. */
const PAIR = 8;

function makeBuiltins(interp) {
    return {
        print: trusted(native("print", (args) => interp.print(...args))),
        len: trusted(native("len", (a) => {
            const v = a[0];
            if (typeof v === "string" || Array.isArray(v)) return v.length;
            if (isDict(v)) return Object.keys(v).length;
            throw new BuckyError("TypeError", `object of type '${typeName(v)}' has no len()`, 0);
        })),
        range: native("range", (a) => {
            let start = 0, stop = 0, step = 1;
            if (a.length === 1) stop = a[0];
            else if (a.length >= 2) { start = a[0]; stop = a[1]; if (a.length >= 3) step = a[2]; }
            if (step === 0) throw new BuckyError("ValueError", "range() step must not be zero", 0);
            const out = [];
            const push = (k) => {
                if (out.length >= interp.limits.range) {
                    throw new BuckyError("MemoryError", `range() too large (limit ${interp.limits.range} items)`, 0);
                }
                out.push(k);
            };
            if (step > 0) for (let k = start; k < stop; k += step) push(k);
            else for (let k = start; k > stop; k += step) push(k);
            return out;
        }),
        str: native("str", (a) => (a.length ? pyStr(a[0]) : "")),
        repr: native("repr", (a) => pyRepr(a[0])),
        int: native("int", (a) => {
            const v = a[0];
            if (typeof v === "boolean") return v ? 1 : 0;
            const n = parseInt(v, a[1] || 10);
            if (Number.isNaN(n)) throw new BuckyError("ValueError", `invalid literal for int(): '${pyStr(v)}'`, 0);
            return n;
        }),
        float: native("float", (a) => {
            const n = parseFloat(a[0]);
            if (Number.isNaN(n)) throw new BuckyError("ValueError", `could not convert to float: '${pyStr(a[0])}'`, 0);
            return n;
        }),
        bool: native("bool", (a) => truthy(a[0])),
        list: native("list", (a) => (a.length ? Array.from(interp.toIterable(a[0], 0)) : [])),
        dict: native("dict", (a) => makeDict(a.length && isDict(a[0]) ? a[0] : null)),
        abs: native("abs", (a) => Math.abs(a[0])),
        round: native("round", (a) => (a.length > 1 ? Number(a[0].toFixed(a[1])) : Math.round(a[0]))),
        min: borrows(native("min", (a) => reduceNums(a, "min"))),
        max: borrows(native("max", (a) => reduceNums(a, "max"))),
        sum: native("sum", (a) => { const l = a[0] || []; return l.reduce((s, x) => s + x, a.length > 1 ? a[1] : 0); }),
        sorted: native("sorted", (a, kw) => { const l = Array.from(interp.toIterable(a[0], 0)); sortInPlace(l, kw); return l; }),
        reversed: native("reversed", (a) => Array.from(interp.toIterable(a[0], 0)).reverse()),
        enumerate: native("enumerate", (a) => {
            const l = Array.from(interp.toIterable(a[0], 0));
            const start = a.length > 1 ? a[1] : 0;
            interp.spend(PAIR * l.length);
            return l.map((x, i) => [i + start, x]);
        }),
        // `out` was never declared here, so EVERY call raised "out is not
        // defined" - zip() has never worked once. It is bound as a builtin and
        // documented as available, which is the worst combination: the script
        // that reaches for it fails on a name it never typed.
        zip: native("zip", (a) => {
            if (!a.length) return [];
            // The shortest one decides, so measure before unfolding anything.
            const n = Math.min(...a.map((x) => (typeof x === "string" ? x : interp.toIterable(x, 0)).length));
            checkItems(n * a.length);
            interp.spend(n * (a.length + PAIR - 2));
            const lists = a.map((x) => (typeof x === "string" ? x.slice(0, n) : interp.toIterable(x, 0)));
            const out = [];
            for (let i = 0; i < n; i++) out.push(lists.map((l) => l[i]));
            return out;
        }),
        any: native("any", (a) => (Array.isArray(a[0]) ? a[0] : []).some((x) => truthy(x))),
        all: native("all", (a) => (Array.isArray(a[0]) ? a[0] : []).every((x) => truthy(x))),
        exit: native("exit", () => { throw SCRIPT_EXIT; }),
        type: native("type", (a) => typeName(a[0])),
        input: INPUT
    };
}
function reduceNums(args, mode) {
    let list = args;
    if (args.length === 1 && Array.isArray(args[0])) list = args[0];
    if (!list.length) throw new BuckyError("ValueError", `${mode}() arg is an empty sequence`, 0);
    return list.reduce((acc, x) => {
        workToCompare(acc, x);
        return mode === "min" ? (x < acc ? x : acc) : (x > acc ? x : acc);
    });
}

// ============================================================================
// 5. PUBLIC ENTRY
// ============================================================================

/** Build the normalized { ok, output, error, errorInfo } result envelope. */
function buildResult(interp, error) {
    if (!error || error instanceof ReturnSignal || (error && error.__exit__)) {
        return { ok: true, output: interp.output, error: null, errorInfo: null };
    }
    const info = toErrorInfo(error);
    const errorLine = info.line
        ? `Line ${info.line}: ${info.type}: ${info.problem}`
        : `${info.type}: ${info.problem}`;
    return { ok: false, output: interp.output, error: errorLine, errorInfo: info };
}

/**
 * Run a pseudo-Python source string to completion (non-interactive driver).
 *
 * The evaluator is a generator so it can suspend at input(); this driver
 * resolves those suspensions synchronously:
 *   - options.inputs    a string[] queue consumed in order (great for tests)
 *   - options.onInput   (prompt) => string, a synchronous supplier; the time it
 *                       takes is the host's and not the script's
 * With neither, hitting input() yields a clean, displayed error directing the
 * operator to the interactive Terminal — so BuckyCode "Run" never hangs.
 */
export function runPython(source, options = {}) {
    const interp = new Interpreter(options);
    const inputs = Array.isArray(options.inputs) ? options.inputs.slice() : null;
    const gen = interp.run(source);
    const outer = running;
    try {
        interp.hold();
        let res = gen.next();
        while (!res.done) {
            const req = res.value || {};
            let value;
            if (inputs && inputs.length) value = inputs.shift();
            else if (typeof options.onInput === "function") {
                const asked = performance.now();
                value = options.onInput(req.prompt || "");
                interp.deadline += performance.now() - asked;
            } else {
                throw new BuckyError(
                    "NotImplementedError",
                    "input() is only available when a script is run in the interactive Terminal",
                    req.line || 0
                );
            }
            res = gen.next(value);
        }
        return buildResult(interp, null);
    } catch (error) {
        return buildResult(interp, error);
    } finally {
        running = outer;
    }
}

/**
 * Create an interactive script session (pausable driver, Phase 4.4, Part 4).
 *
 * Returns a controller the host (the Terminal) drives step by step:
 *   start()        -> begin execution; runs until the first input() or the end
 *   provide(line)  -> resume a suspended run with the typed line
 * Each step returns:
 *   { status:"input", prompt, line }   suspended at input() — show the prompt
 *   { status:"done",  result }         finished; result is the run envelope
 * Output streams live through options.stdout as it is produced. The clock starts
 * again at every step: however long somebody thinks about an answer, that is free.
 */
export function createScriptSession(source, options = {}) {
    const interp = new Interpreter(options);
    const gen = interp.run(source);
    let finished = false;

    function step(input) {
        if (finished) return { status: "done", result: buildResult(interp, null) };
        const outer = running;
        try {
            interp.hold();
            const res = gen.next(input);
            if (res.done) {
                finished = true;
                return { status: "done", result: buildResult(interp, null) };
            }
            const req = res.value || {};
            return { status: "input", prompt: req.prompt || "", line: req.line || 0 };
        } catch (error) {
            finished = true;
            return { status: "done", result: buildResult(interp, error) };
        } finally {
            running = outer;
        }
    }

    return {
        start: () => step(undefined),
        provide: (line) => step(line),
        get output() { return interp.output; },
        get finished() { return finished; }
    };
}

/** An error repeats what the script passed in, and that can be a path or a name of a million characters. */
function clip(text) {
    const s = String(text);
    return s.length > 500 ? `${s.slice(0, 250)} ... ${s.slice(-200)}` : s; // the reason is at the end
}

function toErrorInfo(error) {
    if (error instanceof BuckyError || error instanceof SyntaxErr) {
        return {
            type: error.buckyType || "Error",
            line: error.line || 0,
            problem: clip(error.message),
            name: error.varName ? clip(error.varName) : null,
            stack: error.stackFrames || null
        };
    }
    return {
        type: "RuntimeError",
        line: 0,
        problem: clip((error && error.message) || "unknown runtime fault"),
        name: null
    };
}

// Exposed for headless testing / future tooling. Not used by the VM UI.
export const __internals = { tokenize, Parser, Interpreter, placesOf };

/**
 * What this interpreter ACTUALLY accepts, as data — the source the docs page
 * reads from (Phase 5 / blok 4).
 *
 * Every field below is derived from the live tables, never re-typed. That is
 * the whole point: a docs page that lists a method the runtime dropped is
 * worse than no docs page, and a hand-written list of builtins is the same
 * shape as `_COG_HELPERS` on the bot side — eleven names for twenty-eight
 * modules, wrong for months, invisible.
 *
 * `deferred` is the one hand-kept list here, and it cannot rot silently:
 * `tests/phase45b_regression.mjs` runs every entry through the real parser and
 * fails if one of them starts working.
 */
export function languageSurface() {
    const namen = (tabel) => Object.keys(tabel).sort();
    // The builtins are built against a throwaway interpreter; only their names
    // are read, so nothing here can execute.
    const builtins = Object.keys(makeBuiltins(new Interpreter({}))).sort();
    return {
        limits: { ...DEFAULT_LIMITS },
        keywords: [...KEYWORDS].sort(),
        operators: OPERATORS.filter((o) => /[-+*/%<>=!]/.test(o)),
        builtins,
        methods: {
            str: namen(STRING_METHODS),
            list: namen(LIST_METHODS),
            dict: namen(DICT_METHODS)
        },
        statements: [
            "if / elif / else", "for ... in ...", "while", "def (with defaults)",
            "return", "break", "continue", "pass", "import a.b [as c]",
            "from a.b import x, y", "from a.b import *",
            "assignment, chained and augmented (+= -= *= /= //= %= **=)",
            "a if cond else b", "f-strings", "slicing a[i:j:k] (negative steps too)",
            "list, dict and tuple displays", "keyword arguments"
        ],
        deferred: [
            ["class", "class definitions"],
            ["try / except / raise", "exception handling"],
            ["lambda", "anonymous functions"],
            ["[x for x in y]", "comprehensions"],
            ["@decorator", "decorators"],
            ["*args / **kwargs", "variadic parameters"],
            ["a, b = b, a", "tuple assignment without brackets"],
            ["with", "context managers"],
            ["&  |  ^  ~  <<  >>", "bitwise operators"],
            ["global / nonlocal", "parsed, but they do NOT rebind an outer name"]
        ]
    };
}
