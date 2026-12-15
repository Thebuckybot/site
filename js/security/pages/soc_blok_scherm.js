// Export block / Import block on the rule builder page (B6). The pure part is ../soc_blok.js; this is the screen.
//
//   * Export block: tick rules in the list, press the button, a signed .json file downloads. The backend signs it and swaps every
//     role id for a placeholder; nothing here sees a key.
//   * Import block: paste or upload, "Check block" (nothing is saved), a preview ("This is what will happen") with the
//     "Reads as" sentence per rule, destructive actions marked in words, the placeholders to fill in, then a SEPARATE confirm
//     step, then the message. Everything the backend says goes in as text (nothing is ever parsed as HTML).
//   * Feature detection: GET /rules/transfer. An old backend (404) hides the buttons; one without a key says why they are off.
//
// Hooks for other code and tests: data-soc-export (Export block), data-soc-import (Import block). Nothing else was renamed.
import { el, clear, toast, alertBox } from "../ui.js";
import * as K from "../soc_blok.js";
import { SUPPORT_SERVER_URL } from "../../config.js";

const ariaBool = (b) => (b ? "true" : "false");

// "Stuck? Share and find rule blocks in our support server." The link is the support invite from js/config.js.
function supportLine() {
  return el("p", { class: "rb2-hint rb2-blk-support", "data-soc-support": "" }, [
    "Stuck? Share and find rule blocks in our ",
    el("a", { href: SUPPORT_SERVER_URL, target: "_blank", rel: "noopener noreferrer", text: "support server" }),
    ".",
  ]);
}

function loadCss() {
  if (document.getElementById("rb2-blk-css")) return Promise.resolve();
  return new Promise((resolve) => {
    const link = el("link", { rel: "stylesheet", id: "rb2-blk-css", href: new URL("../../../css/soc-blok.css", import.meta.url).href });
    link.addEventListener("load", resolve);
    link.addEventListener("error", resolve);
    document.head.appendChild(link);
  });
}

/**
 * @param {{ soc: object, registry: object, canEdit: boolean, onImported: () => Promise<void>|void }} cfg
 * @returns {{ toolbar: HTMLElement, panel: HTMLElement, pick: (rule: object) => (HTMLElement|null), ready: Promise<void>, redraw: () => void }}
 */
export function createBlockTools({ soc, registry, canEdit, onImported }) {
  const picked = new Set();                 // rule ids ticked for export
  let transfer = { state: "hidden" };
  const toolbar = el("div", { class: "rb2-blk-bar", id: "rb2-blk-bar" });
  const panel = el("section", { class: "sec-card rb2-card rb2-blk", id: "rb2-blk-panel", "aria-labelledby": "rb2-blk-h", hidden: "" });
  const S = { step: "idle", text: "", fileName: "", preview: null, values: {}, busy: false, error: null, done: null };

  // ---------------------------------------------------------------- the toolbar (in the list card)
  function drawToolbar() {
    clear(toolbar);
    if (!canEdit || transfer.state === "hidden") { toolbar.hidden = true; return; }
    toolbar.hidden = false;
    const off = transfer.state === "off";
    const sel = K.selectionState(picked.size);
    const exportOff = off || !transfer.canExport || !sel.ok || S.busy;
    const importOff = off || !transfer.canImport || S.busy;
    // why a button is off: the setup first, then the selection; and a half-set-up server says which half is missing
    const why = (off || !transfer.canExport) ? transfer.why : [sel.why, !transfer.canImport ? transfer.why : ""].filter(Boolean).join(" ");
    const exportBtn = el("button", { type: "button", class: "sec-btn", id: "rb2-blk-export", "data-soc-export": "", "aria-disabled": ariaBool(exportOff),
      "aria-describedby": "rb2-blk-why", text: "Export block" });
    exportBtn.addEventListener("click", () => { if (exportBtn.getAttribute("aria-disabled") !== "true") doExport(); else announce(why || sel.why); });
    const importBtn = el("button", { type: "button", class: "sec-btn", id: "rb2-blk-import", "data-soc-import": "", "aria-disabled": ariaBool(importOff),
      "aria-describedby": "rb2-blk-why", "aria-expanded": ariaBool(S.step !== "idle"), "aria-controls": "rb2-blk-panel", text: "Import block" });
    importBtn.addEventListener("click", () => { if (importBtn.getAttribute("aria-disabled") !== "true") openImport(); else announce(transfer.why); });
    toolbar.appendChild(el("div", { class: "rb2-blk-row" }, [
      el("span", { class: "rb2-label", id: "rb2-blk-label", text: "Share rules" }),
      el("span", { class: "rb2-blk-btns", role: "group", "aria-labelledby": "rb2-blk-label" }, [exportBtn, importBtn]),
    ]));
    toolbar.appendChild(el("p", { class: "rb2-hint", id: "rb2-blk-why", role: "status", text: why || (picked.size ? `${picked.size} rule${picked.size === 1 ? "" : "s"} ticked for export.` : sel.why) }));
    toolbar.appendChild(supportLine());
    if (S.exportError) {
      const e = K.explainError(S.exportError, "export");
      const box = errorBox(e, "danger");
      box.id = "rb2-blk-export-error";
      toolbar.appendChild(el("div", { class: "rb2-blk-alert" }, [box]));
    }
  }

  function announce(text) {
    const p = toolbar.querySelector("#rb2-blk-why");
    if (p) p.textContent = text || "";
  }

  function pick(rule) {
    if (!canEdit || transfer.state !== "on" || !transfer.canExport || rule.is_system) return null;
    const id = `rb2-pick-${rule.id}`;
    const box = el("input", { type: "checkbox", class: "rb2-check", id, "data-soc-pick": String(rule.id) });
    box.checked = picked.has(Number(rule.id));
    box.addEventListener("change", () => {
      if (box.checked) picked.add(Number(rule.id)); else picked.delete(Number(rule.id));
      S.exportError = null;
      drawToolbar();
    });
    return el("span", { class: "rb2-blk-pick" }, [box, el("label", { class: "rb2-sr", for: id, text: `Select ${rule.name} for export` })]);
  }

  async function doExport() {
    S.busy = true; S.exportError = null; drawToolbar();
    const ids = [...picked];
    try {
      const block = await soc.post("/rules/export", { rule_ids: ids });
      const name = K.exportFileName(new Date());
      const url = URL.createObjectURL(new Blob([K.blockToText(block)], { type: "application/json" }));
      const a = el("a", { href: url, download: name, class: "rb2-sr", tabindex: "-1" });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast(`Exported ${ids.length} rule${ids.length === 1 ? "" : "s"} to ${name}`, "ok");
    } catch (err) {
      S.exportError = err;
    }
    S.busy = false; drawToolbar();
    const box = toolbar.querySelector("#rb2-blk-export-error");
    if (box) box.focus();
  }

  // ---------------------------------------------------------------- the import panel
  function head(text) {
    const h = el("h2", { class: "rb2-h", id: "rb2-blk-h", tabindex: "-1", text });
    return h;
  }

  function errorBox(e, kind = "danger") {
    const body = el("div", {}, e.lines.map((l) => el("p", { class: "rb2-blk-line", text: l })));
    const box = alertBox({ kind, icon: el("span", { text: "!" }), title: e.title, message: body });
    box.setAttribute("tabindex", "-1");
    box.setAttribute("role", "alert");
    return box;
  }

  function openImport() {
    S.step = "paste"; S.preview = null; S.values = {}; S.error = null; S.done = null; S.busy = false;
    panel.hidden = false;
    drawPanel(); drawToolbar();
    panel.scrollIntoView({ block: "start", behavior: "auto" });
  }

  function closeImport() {
    S.step = "idle"; S.preview = null; S.values = {}; S.error = null; S.text = ""; S.fileName = "";
    panel.hidden = true; clear(panel);
    drawToolbar();
    const b = toolbar.querySelector("[data-soc-import]");
    if (b) b.focus();
  }

  function focusHead() { const h = panel.querySelector("#rb2-blk-h"); if (h) h.focus(); }

  function drawPanel() {
    clear(panel);
    if (S.step === "idle") return;
    if (S.step === "paste") drawPaste();
    else if (S.step === "preview") drawPreview();
    else if (S.step === "confirm") drawConfirm();
    else if (S.step === "done") drawDone();
  }

  function setStep(step, focus = true) {
    S.step = step; S.error = null; drawPanel();
    if (focus) focusHead();
  }

  // --- step 1: paste or upload
  function drawPaste() {
    panel.appendChild(head("Import block"));
    panel.appendChild(el("p", { class: "rb2-sub", text: "Paste a rule block or choose its file. Bucky checks the signature and every rule first; nothing is saved until you confirm. Only import blocks from people you trust. A block is always added as Log only, and you review it before it runs." }));
    panel.appendChild(supportLine());
    const ta = el("textarea", { class: "sec-input rb2-mono rb2-blk-text", id: "rb2-blk-text", rows: "8", spellcheck: "false", autocomplete: "off", autocapitalize: "off",
      "data-soc-block-text": "", "aria-describedby": "rb2-blk-text-hint" });
    ta.value = S.text;
    ta.addEventListener("input", () => { S.text = ta.value; S.fileName = ""; });
    const file = el("input", { type: "file", class: "sec-input rb2-blk-file", id: "rb2-blk-file", accept: ".json,application/json,text/plain", "data-soc-block-file": "" });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      if (f.size > K.MAX_BYTES) { S.error = { title: "This is too large to be a rule block", lines: [`The file is ${Math.ceil(f.size / 1024)} KiB; a rule block is at most ${K.MAX_BYTES / 1024} KiB.`] }; S.text = ""; drawPanel(); focusError(); return; }
      try { S.text = await f.text(); S.fileName = f.name; S.error = null; } catch (_) { S.error = { title: "That file could not be read", lines: ["Try pasting its text instead."] }; }
      drawPanel();
      if (S.error) focusError(); else { const t = panel.querySelector("#rb2-blk-text"); if (t) t.focus(); }
    });
    panel.appendChild(el("div", { class: "rb2-field" }, [
      el("label", { class: "rb2-label", for: "rb2-blk-text", text: "Rule block" }),
      ta,
      el("p", { class: "rb2-hint", id: "rb2-blk-text-hint", text: S.fileName ? `Loaded from ${S.fileName}.` : "It starts with { and ends with }. At most 64 KiB." }),
    ]));
    panel.appendChild(el("div", { class: "rb2-field" }, [el("label", { class: "rb2-label", for: "rb2-blk-file", text: "Or choose a file" }), file]));
    if (S.error) panel.appendChild(errorBox(S.error));
    const check = el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "rb2-blk-check", "data-soc-check": "", "aria-disabled": ariaBool(S.busy), text: S.busy ? "Checking…" : "Check block" });
    check.addEventListener("click", () => { if (!S.busy) doPreview(); });
    panel.appendChild(el("div", { class: "rb2-savebar" }, [check, el("button", { type: "button", class: "sec-btn", id: "rb2-blk-close", text: "Close", onclick: closeImport })]));
  }

  function focusError() { const e = panel.querySelector("[role='alert']"); if (e) e.focus(); }

  async function doPreview() {
    const problem = K.sizeProblem(S.text);
    if (problem) { S.error = { title: "Nothing to check yet", lines: [problem] }; drawPanel(); focusError(); return; }
    S.busy = true; S.error = null; drawPanel();
    try {
      const p = await soc.post("/rules/import/preview", { block: S.text });
      S.preview = p; S.values = {}; S.busy = false;
      setStep("preview");
    } catch (err) {
      S.busy = false; S.error = K.explainError(err, "import");
      drawPanel(); focusError();
    }
  }

  // --- step 2: the preview
  function drawPreview() {
    const p = S.preview;
    panel.appendChild(head("This is what will happen"));
    panel.appendChild(el("p", { class: "rb2-sub", text: `${p.rules.length} rule${p.rules.length === 1 ? "" : "s"} in this block. ${K.capacityText(p.capacity)}` }));
    panel.appendChild(el("p", { class: "rb2-hint rb2-blk-first", text: "Every rule arrives as Log only: it runs and is recorded as a test, and nothing is blocked, deleted or sent until you switch it to Enforce yourself." }));
    p.rules.forEach((r, i) => panel.appendChild(ruleBlock(r, i)));
    if (S.error) panel.appendChild(errorBox(S.error));
    const next = el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "rb2-blk-review", "data-soc-review": "", text: "Review and import" });
    next.addEventListener("click", () => goConfirm());
    panel.appendChild(el("div", { class: "rb2-savebar" }, [
      next,
      el("button", { type: "button", class: "sec-btn", id: "rb2-blk-back", text: "Back", onclick: () => setStep("paste") }),
      el("button", { type: "button", class: "sec-btn", id: "rb2-blk-close", text: "Close", onclick: closeImport }),
    ]));
  }

  function ruleBlock(r, i) {
    const dest = K.destructiveLabels(r, registry);
    const ev = ((registry.events || []).find((e) => e.value === r.event_type) || {}).label || r.event_type;
    const kids = [
      el("h3", { class: "rb2-h3 rb2-blk-name", text: r.name }),
      el("p", { class: "rb2-note", text: `${ev} · severity ${K.severityLabel(r.severity)} · starts as Log only` }),
      el("p", { class: "rb2-label rb2-blk-lbl", text: "Reads as" }),
      el("p", { class: "rb2-reads", text: K.sentenceOf(r, registry) }),
    ];
    if (dest.length) {
      kids.push(el("p", { class: "rb2-blk-destructive", "data-soc-destructive": "" }, [
        el("span", { class: "rb2-blk-warn", text: "⚠ Destructive when enforced" }),
        el("span", { text: ` — ${dest.join(", ")}. Nothing runs while it is Log only.` }),
      ]));
    }
    // 1.9.0: a rule with an Everything else branch ("If false" until 1.9.1) acts on events that do NOT match. The backend says so (acts_when_false);
    // the page shows the warning in its own words and the actions of the branch.
    if (r.acts_when_false) {
      const names = K.elseLabels(r, registry);
      kids.push(el("p", { class: "rb2-blk-destructive rb2-blk-else", "data-soc-else": "" }, [
        el("span", { class: "rb2-blk-warn", text: "⚠ Also acts on everything else" }),
        el("span", { text: ` (Everything else${names.length ? ": " + names.join(", ") : ""}): events that reach the rule and do NOT match. It arrives in Test mode; check what it would do before you make it active.` }),
      ]));
    }
    // 1.9.1: Only run when travels with the rule; and the same warning as the builder when Everything else has no filter
    // on a trigger that happens all the time.
    if (r.trigger_filter && Array.isArray(r.trigger_filter.conditions)) {
      const label = (t) => (((registry && registry.conditions) || []).find((c) => c.type === t) || {}).label || t;
      kids.push(el("p", { class: "rb2-hint", "data-soc-filter": "" }, [
        el("strong", { text: "Only run when: " }),
        el("span", { text: r.trigger_filter.conditions.map((c) => label(c && c.type)).join(" and ") + "." }),
      ]));
    }
    if (r.broad_warning) {
      kids.push(el("p", { class: "rb2-blk-destructive rb2-blk-else", "data-soc-broad": "" }, [
        el("span", { class: "rb2-blk-warn", text: "⚠ Reaches almost everyone" }),
        el("span", { text: ` ${String(r.broad_warning)}` }),
      ]));
    }
    for (const ph of r.placeholders || []) {
      const id = `rb2-ph-${i}-${ph.name}`;
      const input = el("input", { type: "text", class: "sec-input", id, inputmode: "numeric", autocomplete: "off", spellcheck: "false", placeholder: ph.kind === "channel" ? "Channel ID" : "Role ID",
        "data-soc-placeholder": `${i}:${ph.name}`, "aria-describedby": `${id}-hint` });
      input.value = (S.values[i] && S.values[i][ph.name]) || "";
      input.addEventListener("input", () => { (S.values[i] = S.values[i] || {})[ph.name] = input.value; const e = document.getElementById(`${id}-err`); if (e) e.remove(); input.removeAttribute("aria-invalid"); });
      kids.push(el("div", { class: "rb2-field rb2-blk-ph" }, [
        el("label", { class: "rb2-label", for: id, text: `${ph.label} — which ${ph.kind} on your server?` }),
        input,
        el("p", { class: "rb2-hint", id: `${id}-hint`, text: `Needed before this rule can be saved. The ${ph.kind} must exist on this server; Bucky checks it when you confirm.` }),
      ]));
    }
    return el("section", { class: "rb2-blk-rule", "aria-label": `Rule ${i + 1}: ${r.name}` }, kids);
  }

  function goConfirm() {
    const missing = K.missingChoices(S.preview, S.values);
    panel.querySelectorAll(".rb2-blk-ph .rb2-err").forEach((n) => n.remove());
    if (missing.length) {
      let first = null;
      for (const m of missing) {
        const input = panel.querySelector(`[data-soc-placeholder="${m.index}:${m.name}"]`);
        if (!input) continue;
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", `${input.id}-err ${input.id}-hint`);
        input.parentNode.appendChild(el("p", { class: "rb2-err", id: `${input.id}-err`, role: "alert", text: K.badChoice((S.values[m.index] || {})[m.name], m.kind) }));
        if (!first) first = input;
      }
      if (first) first.focus();
      return;
    }
    setStep("confirm");
  }

  // --- step 3: confirm
  function drawConfirm() {
    const p = S.preview;
    panel.appendChild(head("Confirm the import"));
    const n = p.rules.length;
    panel.appendChild(el("p", { class: "rb2-sub", text: `Bucky will add ${n} rule${n === 1 ? "" : "s"} to this server as Log only.` }));
    const ul = el("ul", { class: "rb2-blk-list" });
    p.rules.forEach((r) => {
      const dest = K.destructiveLabels(r, registry);
      ul.appendChild(el("li", {}, [el("strong", { text: r.name }), dest.length ? el("span", { class: "rb2-blk-warn", text: ` ⚠ destructive when enforced: ${dest.join(", ")}` }) : null,
        r.acts_when_false ? el("span", { class: "rb2-blk-warn", "data-soc-else": "", text: " ⚠ also acts on everything else (events that do NOT match)" }) : null]));
    });
    panel.appendChild(ul);
    panel.appendChild(el("p", { class: "rb2-hint", text: "Once added, a rule can be edited or deleted like any other. Switching it to Enforce is a separate step with its own confirmation." }));
    if (S.error) panel.appendChild(errorBox(S.error));
    const go = el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "rb2-blk-commit", "data-soc-commit": "", "aria-disabled": ariaBool(S.busy), text: S.busy ? "Importing…" : `Import ${n} rule${n === 1 ? "" : "s"}` });
    go.addEventListener("click", () => { if (!S.busy) doCommit(); });
    panel.appendChild(el("div", { class: "rb2-savebar" }, [
      go,
      el("button", { type: "button", class: "sec-btn", id: "rb2-blk-back", text: "Back to the choices", onclick: () => setStep("preview") }),
    ]));
  }

  async function doCommit() {
    S.busy = true; S.error = null; drawPanel();
    try {
      const res = await soc.post("/rules/import/commit", { token: S.preview.token, choices: K.choicesPayload(S.preview, S.values) });
      S.busy = false; S.done = res;
      setStep("done");
      toast(K.doneText(res), "ok");
      picked.clear();
      if (onImported) await onImported();
      drawToolbar();
    } catch (err) {
      S.busy = false;
      const e = K.explainError(err, "import");
      S.error = e;
      // something the person can fix by choosing again goes back to the choices; everything else needs a new preview
      if (e.retry) { S.step = "preview"; drawPanel(); focusError(); }
      else if (e.code === "token_invalid" || e.code === "over_limit") { S.step = "paste"; drawPanel(); focusError(); }
      else { drawPanel(); focusError(); }
    }
  }

  function drawDone() {
    panel.appendChild(head("Import finished"));
    panel.appendChild(alertBox({ kind: "ok", icon: el("span", { text: "✓" }), title: K.doneText(S.done),
      message: el("ul", { class: "rb2-blk-list" }, ((S.done && S.done.created) || []).map((c) => el("li", {}, [el("a", { href: `#rulebuilder2/${c.id}`, text: c.name })]))) }));
    panel.appendChild(el("div", { class: "rb2-savebar" }, [el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "rb2-blk-close", text: "Close", onclick: closeImport })]));
  }

  // ---------------------------------------------------------------- start
  const ready = (async () => {
    if (!canEdit) { transfer = { state: "hidden" }; drawToolbar(); return; }
    await loadCss();
    try { transfer = K.transferState(await soc.get("/rules/transfer"), null); }
    catch (err) { transfer = K.transferState(null, err); }
    drawToolbar();
  })();

  return { toolbar, panel, pick, ready, redraw: drawToolbar };
}
