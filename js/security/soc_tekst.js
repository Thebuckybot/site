// SOC rules v2, B5 - the pure part of the coloured expression view (no DOM).
//
// The textarea stays the real control. This file only answers "which piece of the text is what"
// so a layer BEHIND it can colour it, and "where in the text does this error belong". The real
// grammar lives in the backend (soc_expressie.py); this is a reading aid, so it never refuses text:
// anything it does not understand becomes an "other" piece and is shown as it is.

const KEYWORDS = new Set(["and", "or", "not"]);
const LITERALS = new Set(["true", "false", "null"]);

/** Cut the text into pieces `{kind, start, end}` that together cover the whole text. kind: ws kw fn key str num op br other. */
export function tokenize(text) {
  const s = String(text);
  const out = [];
  let i = 0;
  const push = (kind, start, end) => out.push({ kind, start, end });
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { let j = i + 1; while (j < s.length && /\s/.test(s[j])) j++; push("ws", i, j); i = j; continue; }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"' && s[j] !== "\n") { if (s[j] === "\\" && j + 1 < s.length && s[j + 1] !== "\n") j++; j++; }
      if (s[j] === '"') j++;
      push("str", i, j); i = j; continue;
    }
    if (/[0-9]/.test(c) || (c === "-" && /[0-9]/.test(s[i + 1] || ""))) {
      let j = i + 1; while (j < s.length && /[0-9.]/.test(s[j])) j++;
      push("num", i, j); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1; while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      const word = s.slice(i, j);
      let k = j; while (k < s.length && (s[k] === " " || s[k] === "\t")) k++;
      const isKey = s[k] === "=";
      let kind;
      if (isKey) kind = "key";
      else if (KEYWORDS.has(word.toLowerCase())) kind = "kw";
      else if (LITERALS.has(word.toLowerCase())) kind = "num";
      else kind = "fn";
      push(kind, i, j); i = j; continue;
    }
    if (c === "(" || c === ")" || c === "[" || c === "]") { push("br", i, i + 1); i++; continue; }
    if (c === "=" || c === ",") { push("op", i, i + 1); i++; continue; }
    push("other", i, i + 1); i++;
  }
  return out;
}

/** The conditions written in the text, in order: `{start, nameEnd, end}` (end = after the closing bracket, or after the name). */
export function conditionCalls(text) {
  const toks = tokenize(text);
  const calls = [];
  for (let n = 0; n < toks.length; n++) {
    const t = toks[n];
    if (t.kind !== "fn") continue;
    let m = n + 1;
    while (m < toks.length && toks[m].kind === "ws") m++;
    let end = t.end;
    if (toks[m] && toks[m].kind === "br" && text[toks[m].start] === "(") {
      let depth = 0;
      for (let q = m; q < toks.length; q++) {
        if (toks[q].kind === "br" && text[toks[q].start] === "(") depth++;
        if (toks[q].kind === "br" && text[toks[q].start] === ")") { depth--; if (depth === 0) { end = toks[q].end; break; } }
        if (toks[q].kind === "str" ) continue;
        end = toks[q].end;
      }
    }
    calls.push({ start: t.start, nameEnd: t.end, end });
  }
  return calls;
}

/** 1-based line and column of an offset. */
export function lineColumn(text, offset) {
  const before = String(text).slice(0, Math.max(0, offset));
  const lines = before.split("\n");
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/**
 * The text as coloured pieces. `marks` = `{start, end}` or a list of them: the part of the text they cover gets
 * `bad: true` (a wavy underline in the layer; the error box says the same in words, so colour is never the only
 * signal). Every piece is `{kind, text, bad}`; the pieces joined are exactly the text.
 */
export function pieces(text, marks) {
  const s = String(text);
  const list = Array.isArray(marks) ? marks : (marks ? [marks] : []);
  const bad = new Uint8Array(s.length);
  for (const m of list) for (let i = Math.max(0, m.start); i < Math.min(s.length, m.end); i++) bad[i] = 1;
  const out = [];
  for (const t of tokenize(s)) {
    let from = t.start;
    for (let i = t.start + 1; i <= t.end; i++) {
      if (i === t.end || bad[i] !== bad[from]) { out.push({ kind: t.kind, text: s.slice(from, i), bad: !!bad[from] }); from = i; }
    }
  }
  return out;
}

/**
 * Where does a backend error `path` (conditions.conditions[1].conditions[0].pattern) belong in the text?
 * `tree` is the tree the parser made of that same text, so its conditions come in the same order as the
 * conditions written in the text. Returns `{start, end}` (the condition's name for a `type` error, the
 * whole condition otherwise) or null.
 */
export function placeOfError(text, tree, path) {
  if (!tree || typeof tree !== "object") return null;
  const parts = String(path || "").split(".").slice(1);
  let node = tree;
  let field = null;
  for (const part of parts) {
    const m = part.match(/^conditions\[(\d+)\]$/);
    if (m) { node = node && Array.isArray(node.conditions) ? node.conditions[Number(m[1])] : null; }
    else field = part;
  }
  if (!node || typeof node !== "object" || "operator" in node) return null;
  let index = -1; let found = false;
  const walk = (n) => {
    if (found) return;
    if (n && typeof n === "object" && "operator" in n) { (n.conditions || []).forEach(walk); return; }
    index += 1;
    if (n === node) found = true;
  };
  walk(tree);
  const calls = conditionCalls(text);
  const call = found ? calls[index] : null;
  if (!call) return null;
  return field === "type" ? { start: call.start, end: call.nameEnd } : { start: call.start, end: call.end };
}

/**
 * Lay an expression out over lines (white space and line breaks in the input do not matter, except inside "text"):
 *  - a group that fits on one line stays on one line;
 *  - otherwise every AND/OR operand gets its own line with the operator in front, and a group that does not fit opens
 *    with "(", indents its operands two spaces and closes with ")" on its own line;
 *  - a condition that is still too long is broken per argument, and a long list (words=[...]) is packed a few items
 *    to a line, so nothing needs horizontal scrolling.
 * The result means exactly the same as the input (the pieces are the same, only the white space between them changes),
 * and laying out the result again changes nothing. Text it cannot read as a whole is returned unchanged.
 */
export function layoutExpression(text, width = 72) {
  const s = String(text);
  const all = tokenize(s);
  if (all.some((t) => t.kind === "other" || (t.kind === "str" && (t.end - t.start < 2 || s[t.end - 1] !== '"')))) return s;                    // something we do not understand (or a line break inside a string)
  const toks = all.filter((t) => t.kind !== "ws");
  const hadSpace = new Map();                                            // token index (in toks) -> was there white space before it?
  { let prevWs = false; let n = 0; for (const t of all) { if (t.kind === "ws") { prevWs = true; continue; } hadSpace.set(n++, prevWs); prevWs = false; } }
  let i = 0;
  const ch = (t) => (t ? s[t.start] : "");
  const isBr = (t, c) => !!t && t.kind === "br" && s[t.start] === c;
  const WIDE = width + 8;                                                // a single condition may be a little longer than a group

  // tokens a..b (exclusive) written on one line: one space after a comma, none around = ( ) [ ], one where there was white space
  function flat(a, b) {
    let out = "";
    for (let n = a; n < b; n++) {
      const t = toks[n]; const c = ch(t);
      if (n > a) {
        const p = toks[n - 1]; const pc = ch(p);
        const tight = (t.kind === "op" && c === "=") || (p.kind === "op" && pc === "=") || (t.kind === "op" && c === ",")
          || (p.kind === "br" && (pc === "(" || pc === "[")) || (t.kind === "br" && (c === ")" || c === "]"))
          || (t.kind === "br" && (c === "(" || c === "[") && p.kind === "fn");
        if (p.kind === "op" && pc === ",") out += " ";
        else if (!tight && hadSpace.get(n)) out += " ";
      }
      out += s.slice(t.start, t.end);
    }
    return out;
  }
  // the end (exclusive) of the bracket group that opens at token n
  function closeOf(n) {
    let depth = 0;
    for (let q = n; q < toks.length; q++) {
      if (toks[q].kind === "br") { if (ch(toks[q]) === "(" || ch(toks[q]) === "[") depth++; else { depth--; if (depth === 0) return q + 1; } }
    }
    return toks.length;
  }
  // split tokens a..b at top-level commas -> [[a,b), ...]
  function splitArgs(a, b) {
    const parts = []; let depth = 0; let from = a;
    for (let n = a; n < b; n++) {
      const t = toks[n];
      if (t.kind === "br") depth += (ch(t) === "(" || ch(t) === "[") ? 1 : -1;
      else if (t.kind === "op" && ch(t) === "," && depth === 0) { parts.push([from, n]); from = n + 1; }
    }
    if (from < b || parts.length) parts.push([from, b]);
    return parts;
  }

  function seq() {
    const items = [];
    let op = null; let nots = [];
    while (i < toks.length) {
      const t = toks[i];
      if (isBr(t, ")")) break;
      if (t.kind === "kw") { const w = s.slice(t.start, t.end); if (w.toUpperCase() === "NOT") nots.push(w); else op = w; i++; continue; }
      let body;
      if (isBr(t, "(")) { i++; const inner = seq(); if (isBr(toks[i], ")")) i++; body = { group: inner }; }
      else {
        const a = i; i++;
        if (t.kind === "fn" && isBr(toks[i], "(")) { const e = closeOf(i); body = { call: toks[a], a: i, b: e, text: flat(a, e) }; i = e; }
        else body = { text: flat(a, i) };
      }
      items.push({ op, prefix: nots.join(" "), body });
      op = null; nots = [];
    }
    return items;
  }
  const head = (it) => (it.op ? it.op + " " : "") + (it.prefix ? it.prefix + " " : "");
  const bodyInline = (b) => (b.group ? "(" + inline(b.group) + ")" : b.text);
  const inline = (items) => items.map((it) => head(it) + bodyInline(it.body)).join(" ");

  // pack list items a few to a line
  function packItems(parts, pad) {
    const lines = []; let cur = ""; let n = 0;
    parts.forEach((p, k) => {
      const piece = flat(p[0], p[1]) + (k < parts.length - 1 ? "," : "");
      if (cur && (n >= 4 || (pad + cur + " " + piece).length > width)) { lines.push(pad + cur); cur = ""; n = 0; }
      cur = cur ? cur + " " + piece : piece; n++;
    });
    if (cur) lines.push(pad + cur);
    return lines;
  }
  // one condition that does not fit: name( / one argument per line / )
  function layCall(prefix, body, indent) {
    const pad = " ".repeat(indent); const inner = " ".repeat(indent + 2);
    const out = [pad + prefix + s.slice(body.call.start, body.call.end) + "("];
    const args = splitArgs(body.a + 1, body.b - 1);
    args.forEach(([a, b], k) => {
      const comma = k < args.length - 1 ? "," : "";
      const one = flat(a, b);
      const eq = toks[a + 1] && toks[a + 1].kind === "op" && ch(toks[a + 1]) === "=" && isBr(toks[a + 2], "[") && closeOf(a + 2) === b;
      if (inner.length + one.length + comma.length <= WIDE || !eq) { out.push(inner + one + comma); return; }
      out.push(inner + flat(a, a + 3));                             // key=[
      out.push(...packItems(splitArgs(a + 3, b - 1), " ".repeat(indent + 4)));
      out.push(inner + "]" + comma);
    });
    out.push(pad + ")");
    return out;
  }
  function layItem(it, indent) {
    const pad = " ".repeat(indent); const h = head(it); const b = it.body;
    const inl = pad + h + bodyInline(b);
    if (b.group) {
      if (inl.length <= width) return [inl];
      return [pad + h + "(", ...lay(b.group, indent + 2), pad + ")"];
    }
    if (inl.length <= WIDE || !b.call) return [inl];
    return layCall(h, b, indent);
  }
  function lay(items, indent) {
    const pad = " ".repeat(indent);
    const one = pad + inline(items);
    if (one.length <= width) return [one];
    return items.flatMap((it) => layItem(it, indent));
  }
  const items = seq();
  if (i < toks.length || !items.length) return s;
  return lay(items, 0).join("\n");
}
