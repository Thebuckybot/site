// The Flow view of the Rule Builder (1.8.0, D2), drawn like the NEW Power Automate cloud flows designer:
//   * small cards in the middle of a quiet dotted canvas, each an icon in a coloured square, a title and a short line;
//   * a thin line between two cards with a small plus in a circle; the plus opens "Add a condition" / "Add an action";
//   * selecting a card marks it and opens its settings in a panel next to the canvas (a sheet from below on a phone);
//   * the Condition card splits into "If true" (the actions) and "If false", and the lines join again under it. Since
//     1.9.0 the If false column has its own plus and real action cards (S.elseActions), like the If true column, with a
//     warning that those actions run on events that do NOT match. A backend without migration 0156 (or of 1.8.1) does
//     not offer the branch (registry.else_branch.available): the column then says "Nothing happens" and has no plus, so
//     the page never sends something that backend would silently drop.
//     (Power Automate: "Add an action" inside each branch; n8n: a false output with its own plus, empty = it stops.)
//   * a bar on top with the rule name and Test mode / Active; zoom in, out, fit and full screen in the corner of the canvas;
//   * a canvas of a FIXED size with a border: a bigger flow never shrinks by itself, you move it. Grab the dotted background
//     and drag (mouse), two fingers (touch; one finger scrolls the page, except in Full screen), scroll with the wheel or a
//     trackpad, zoom with Ctrl or Cmd plus the wheel, a pinch (touch, or a trackpad), + and -, or the zoom buttons; "Fit to screen" brings the whole flow into view. The scroll bars
//     are styled so they stay visible and show where you are; the canvas never scrolls far past the cards.
//     (Like n8n, Node-RED and Figma: the wheel moves the canvas, Ctrl or Cmd plus the wheel zooms, dragging the background pans.)
//   * Full screen: the button asks the browser for real full screen and always also lays the flow over the page (iPhone has
//     no Fullscreen API for this). Escape or the same button goes back; the settings panel then floats over the canvas.
//
// ONE RULE: nothing here keeps its own copy. The cards are drawn from S.root, S.actions, S.eventType, S.name and
// S.runState through ../soc_flow.js; every change goes through the same callbacks as the other views, so Steps,
// Rows and Expression show it at once. The Condition panel hosts the real rows (ui.meter + ui.tree, moved, never
// copied), with the same limits and counter.
//
// "Try a message" (1.9.0): a panel where you type a sample message; the canvas marks the Condition card true, false or
// unknown and the branch that would run, and the panel lists every row with its outcome. It runs ../soc_proef.js,
// the browser copy of the bot's engine (shared test vectors keep the two equal). Nothing is sent and nothing is
// stored: the sample lives in this page's memory (S.flow.trySample) and is gone when you leave.
// (Zapier and Make test a step on a sample record; Make's test really runs the scenario. Here nothing runs.)
//
// Own HTML, CSS (css/soc-bouwer.css, section "Flow canvas") and inline SVG icons drawn here; no library, no images,
// no inline style (zoom is a class per step).
import { el, clear } from "../ui.js";
import * as FL from "../soc_flow.js";
import * as B from "../soc_boom.js";
import * as P from "../soc_proef.js";

const ariaBool = (b) => (b ? "true" : "false");
const SVG = "http://www.w3.org/2000/svg";
const ZOOMS = [25, 50, 75, 90, 100, 110, 125, 150, 200];

// Simple 20x20 line icons (own drawings: stroke paths only).
const ICONS = {
  message: "M3 4h14v9H8l-4 3v-3H3z",
  member: "M10 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 17c0-3 3-5 6-5s6 2 6 5",
  role: "M10 2l2.2 4.6 5 .7-3.6 3.5.9 5L10 13.4 5.5 15.8l.9-5L2.8 7.3l5-.7z",
  channel: "M7 3L5 17M15 3l-2 14M3 7h14M2 13h14",
  webhook: "M7 13a3 3 0 1 1 1.5-5.6L11 3M13 7a3 3 0 1 1-1 5.8H6M10 16a3 3 0 1 1 3.7-2.8L11 8",
  reaction: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM7 8h.01M13 8h.01M6.5 11.5c1.8 2 5.2 2 7 0",
  other: "M10 3v14M3 10h14",
  condition: "M3 4h14l-5 6v5l-4 2v-7z",
  trash: "M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11",
  chat: "M3 4h14v9h-6l-4 3v-3H3z",
  clock: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 6v4l3 2",
  door: "M5 3h8v14H5zM13 10h4M15 8l2 2-2 2",
  ban: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM5 15L15 5",
  shield: "M10 2l6 3v5c0 4-3 6-6 8-3-2-6-4-6-8V5z",
  eyeoff: "M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5zM10 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM3 3l14 14",
  lock: "M5 9h10v8H5zM7 9V6a3 3 0 0 1 6 0v3",
  gauge: "M3 14a7 7 0 1 1 14 0M10 14l3-4",
  bell: "M5 14V9a5 5 0 0 1 10 0v5l1 2H4zM8 17a2 2 0 0 0 4 0",
  bolt: "M11 2L4 11h5l-1 7 7-9h-5z",
  plus: "M10 4v12M4 10h12",
  minus: "M4 10h12",
  fit: "M3 3h14v14H3zM7.5 7.5h5v5h-5z",
  expand: "M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4",
  collapse: "M7 3v4H3M13 3v4h4M17 13h-4v4M3 13h4v4",
  close: "M5 5l10 10M15 5L5 15",
  search: "M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM13.5 13.5L17 17",
  nothing: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM6 10h8",
  play: "M6 4l10 6-10 6z",
};

function icon(name, cls = "rb2-fl-ic") {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[name] || ICONS.bolt);
  svg.appendChild(path);
  return svg;
}

/**
 * @param {object} ctx  S, registry, limits, readOnly, ui (meter, tree), allowedActions(), allowedTypes(), mode(),
 *                      logOnlyWhy(), setEvent(v), setName(v), setRunState(v), actionsChanged(), drawTree(), structural(fk)
 */
export function createFlowScreen(ctx) {
  const { S, registry } = ctx;
  const F = S.flow;
  const pane = el("section", { class: "rb2-fl", id: "rb2-flow-pane", "aria-label": "Flow", hidden: "" });
  const bar = el("div", { class: "rb2-fl-bar" });
  const body = el("div", { class: "rb2-fl-body" });
  const canvas = el("div", { class: "rb2-fl-canvas", id: "rb2-fl-canvas", tabindex: "-1" });
  const zoomBox = el("div", { class: "rb2-fl-zoombox" });
  const stage = el("div", { class: "rb2-fl-stage", id: "rb2-fl-stage", role: "group", "aria-label": "The rule as a flow. Use the arrow keys to move between steps." });
  const zoomCtl = el("div", { class: "rb2-fl-zoom", role: "toolbar", "aria-label": "Zoom" });
  const panel = el("aside", { class: "rb2-fl-panel", id: "rb2-fl-panel", "aria-labelledby": "rb2-fl-ph", hidden: "" });
  const live = el("p", { class: "rb2-sr", role: "status", id: "rb2-fl-live" });
  zoomBox.appendChild(stage);
  canvas.append(zoomBox);
  // 1.9.0 (review 1.8.1 punt 4): on a touch screen one finger scrolls the page, two fingers move the flow, a pinch zooms.
  // Shown only on a touch screen (CSS, pointer: coarse); in Full screen one finger moves the flow again.
  const touchHint = el("p", { class: "rb2-hint rb2-fl-touchhint", id: "rb2-fl-touchhint", text: "Use two fingers to move the flow and pinch to zoom, or open Full screen." });
  body.append(canvas, zoomCtl, panel);
  pane.append(bar, touchHint, body, live);
  let menu = null;          // the open plus menu: {el, plus}
  let treeHome = null;      // where ui.meter / ui.tree came from, to put them back
  let filterHome = null;    // 1.9.1: where ui.filterBox came from (the rule card), to put it back

  const say = (msg) => { live.textContent = ""; window.setTimeout(() => { live.textContent = msg; }, 30); };
  const model = () => FL.flowModel({ root: S.root, registry, eventType: S.eventType, actions: S.actions, runState: ctx.mode() });
  // 1.9.0: the If false branch. `elseOn` = this backend can store it.
  const elseOn = () => !!(ctx.elseAvailable && ctx.elseAvailable());
  const listOf = (branch) => (branch === "else" ? S.elseActions : S.actions);
  const changed = (branch) => (branch === "else" ? ctx.elseChanged() : ctx.actionsChanged());
  const branchOfFk = (fk) => (String(fk || "").startsWith("fl:else:") ? "else" : "then");
  const actFk = (branch, a) => `${branch === "else" ? "fl:else:" : "fl:act:"}${a.id}`;
  const focusFk = (fk) => { const n = pane.querySelector(`[data-fk="${CSS.escape(fk)}"]`); if (n) n.focus(); return !!n; };
  // "Try a message": the sample is kept in memory only, for as long as this page is open.
  if (!F.trySample) F.trySample = { content: "", age: "", mentions: "0", attachment: false, isBot: false };
  const trySampleBody = () => {
    const t = F.trySample;
    const age = String(t.age).trim();
    return { content: t.content, attachments: t.attachment ? 1 : 0, mentions: Math.min(100, Math.max(0, parseInt(t.mentions, 10) || 0)),
      author: { is_bot: !!t.isBot, account_age_days: /^\d{1,5}$/.test(age) ? Math.min(10000, parseInt(age, 10)) : null } };
  };
  // The outcome of the sample, or null when the Try panel is closed or the event has no message.
  function tryResult() {
    if (F.panel !== "try" || !P.canTry(S.eventType)) return null;
    const tree = B.toTree(S.root, registry, { skipBlank: true }).tree;
    // 1.9.1: Only run when first. A sample that does not pass it for sure is ignored: no condition, no branch.
    const gate = ctx.filterTree ? ctx.filterTree() : null;
    if (gate && P.evaluate(gate, S.eventType, trySampleBody()).result !== "true") {
      const r = P.evaluate(tree, S.eventType, trySampleBody());
      return { ...r, sentTree: tree, filteredOut: true, would: { branch: null, actions: [] } };
    }
    const r = P.evaluate(tree, S.eventType, trySampleBody());
    return { ...r, sentTree: tree, would: P.wouldDo(r.result, S.actions, S.elseActions) };
  }

  // ---- the bar: name and mode -----------------------------------------------------------------------------------------
  function drawBar() {
    clear(bar);
    const name = el("input", { class: "sec-input rb2-fl-name", id: "rb2-fl-name", type: "text", maxlength: "100", autocomplete: "off",
      placeholder: "Name this rule", "aria-label": "Rule name", "data-fk": "fl:name", disabled: ctx.readOnly ? "" : null });
    name.value = S.name;
    name.addEventListener("input", () => ctx.setName(name.value));
    const why = ctx.logOnlyWhy();
    const value = ctx.mode();
    const opts = [{ value: "log_only", label: "Test mode" }, { value: "enforce", label: "Active" }];
    const seg = el("div", { class: "rb2-seg rb2-fl-mode", role: "radiogroup", "aria-label": "Mode" });
    opts.forEach((o, i) => {
      const off = ctx.readOnly || (o.value === "enforce" && !!why);
      const b = el("button", { type: "button", class: "rb2-seg-btn", role: "radio", "aria-checked": ariaBool(o.value === value),
        tabindex: o.value === value ? "0" : "-1", "data-fk": `fl:mode:${o.value}`, text: o.label,
        "aria-disabled": off ? "true" : null, "aria-describedby": off && why ? "rb2-fl-modewhy" : null });
      const choose = (v) => {
        const target = opts.find((x) => x.value === v);
        if (ctx.readOnly || (v === "enforce" && why)) { focusFk(`fl:mode:${v}`); return; }
        if (v !== value) { ctx.setRunState(v); drawBar(); drawCanvas(); }
        focusFk(`fl:mode:${target.value}`);
      };
      b.addEventListener("click", () => choose(o.value));
      b.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        choose(opts[(i + 1) % 2].value);
      });
      seg.appendChild(b);
    });
    const tryBtn = el("button", { type: "button", class: "sec-btn rb2-fl-trybtn", "data-fk": "fl:try", "aria-controls": "rb2-fl-panel",
      "aria-pressed": ariaBool(F.panel === "try"), onclick: () => (F.panel === "try" ? close(true) : open("try", "fl:try")) }, [icon("play", "rb2-fl-plic"), "Try a message"]);
    // 1.9.0 (point 4): rules that may get in the way of this one, folded away until asked for
    const cl = ctx.conflicts ? ctx.conflicts() : [];
    const clBox = !cl.length ? null : el("details", { class: "rb2-fl-conflicts", id: "rb2-fl-conflicts" }, [
      el("summary", { class: "rb2-elsewarn", text: ((n) => (n === 1 ? "May get in the way of 1 other rule" : `May get in the way of ${n} other rules`))(new Set(cl.map((c) => c.id)).size) }),
      el("ul", { class: "rb2-conflict-list" }, cl.map((c) => el("li", { "data-conflict": c.kind }, [el("span", { text: c.text }), " ",
        el("a", { class: "rb2-linkbtn", href: `#rulebuilder2/${c.id}`, text: `Open “${c.name}”` })]))),
    ]);
    bar.append(
      el("div", { class: "rb2-fl-barname" }, [name]),
      el("div", { class: "rb2-fl-bartry" }, [tryBtn]),
      el("div", { class: "rb2-fl-barmode" }, [seg, why ? el("p", { class: "rb2-hint", id: "rb2-fl-modewhy", text: why }) : null]),
    );
    if (clBox) bar.append(clBox);                    // append(null) would write the text "null"
  }

  // ---- the canvas -----------------------------------------------------------------------------------------------------
  function card({ fk, kind, ic, title, sub, onOpen, dim = false, badge = null }) {
    const selected = F.sel === fk;
    const attrs = { class: `rb2-fl-card rb2-fl-k-${kind}` + (selected ? " rb2-fl-sel" : "") + (dim ? " rb2-fl-dim" : "")
      + (badge ? ` rb2-fl-try-${badge.state}` : ""), "data-fk": fk };
    const kids = [
      el("span", { class: `rb2-fl-icbox rb2-fl-c-${kind}` }, [icon(ic)]),
      el("span", { class: "rb2-fl-txt" }, [el("span", { class: "rb2-fl-title", text: title }), el("span", { class: "rb2-fl-sub", text: sub }),
        badge ? el("span", { class: `rb2-fl-badge rb2-fl-badge-${badge.state}`, "data-try": badge.state, text: badge.text }) : null]),
    ];
    if (dim) return el("div", { ...attrs, role: "note" }, kids);
    return el("button", { type: "button", ...attrs, "aria-pressed": ariaBool(selected), "aria-controls": "rb2-fl-panel", onclick: onOpen }, kids);
  }

  function line(cls = "") { return el("div", { class: "rb2-fl-line" + (cls ? ` ${cls}` : ""), "aria-hidden": "true" }); }

  function plus(at, where, branch = "then") {
    const fk = branch === "else" ? `fl:eplus:${at}` : `fl:plus:${at}`;
    const btn = el("button", { type: "button", class: "rb2-fl-plus", "data-fk": fk, "aria-label": branch === "else" ? `Add an action ${where}` : `Add a step ${where}`,
      "aria-haspopup": "menu", "aria-expanded": "false" }, [icon("plus", "rb2-fl-plic")]);
    btn.addEventListener("click", () => openMenu(btn, at, branch));
    return el("div", { class: "rb2-fl-join" }, [line(), btn, line("rb2-fl-arrow")]);
  }

  function drawCanvas() {
    if (pane.hidden) return;
    const keep = document.activeElement && pane.contains(document.activeElement) && stage.contains(document.activeElement)
      ? document.activeElement.dataset.fk : null;
    closeMenu(false);
    clear(stage);
    const f = model();
    const tr = tryResult();
    const col = el("div", { class: "rb2-fl-col" });
    if (!F.triggerSet) {
      col.appendChild(el("button", { type: "button", class: "rb2-fl-card rb2-fl-add" + (F.sel === "fl:trigger" ? " rb2-fl-sel" : ""), "data-fk": "fl:addtrigger",
        "aria-controls": "rb2-fl-panel", disabled: ctx.readOnly ? "" : null, onclick: () => open("trigger-pick", "fl:trigger") }, [
        el("span", { class: "rb2-fl-icbox rb2-fl-c-add" }, [icon("plus")]),
        el("span", { class: "rb2-fl-txt" }, [el("span", { class: "rb2-fl-title", text: "Add a trigger" }), el("span", { class: "rb2-fl-sub", text: "Choose the event that starts this rule" })]),
      ]));
      stage.appendChild(col);
      restore(keep);
      return;
    }
    const skips = ctx.exceptionsText ? ctx.exceptionsText().length : 0;
    const only = ctx.filterText ? ctx.filterText() : [];
    col.appendChild(card({ fk: "fl:trigger", kind: "trigger", ic: FL.iconOf("trigger", S.eventType), title: f.trigger.label,
      sub: `Trigger · ${FL.eventGroup(S.eventType).label}${only.length ? ` · only when ${only.length}` : ""}${skips ? ` · skips ${skips}` : ""}`, onOpen: () => open("trigger", "fl:trigger") }));
    const runs = (branch) => (tr ? (tr.would.branch === branch ? "run" : "skip") : null);
    const runBadge = (branch) => (runs(branch) === "run"
      ? { state: "run", text: ctx.mode() === "log_only" ? "Would be logged" : "Would run" }
      : (runs(branch) === "skip" ? { state: "skip", text: "Not this time" } : null));
    const actionsCol = (box, branch = "then") => {
      listOf(branch).forEach((a, i) => {
        const c = FL.actionCard(a, registry);
        box.appendChild(card({ fk: actFk(branch, a), kind: "action", ic: FL.iconOf("action", a.action), title: c.title, sub: c.sub,
          badge: runBadge(branch), onOpen: () => open("action", actFk(branch, a)) }));
        box.appendChild(ctx.readOnly ? line("rb2-fl-tail") : plus(i + 1, `after ${c.title}${branch === "else" ? " in Everything else" : ""}`, branch));
      });
    };
    if (f.conditions || F.showCondition || S.elseActions.length) {
      col.appendChild(ctx.readOnly ? line() : plus(-1, "before the condition"));
      const c = FL.conditionCard(f);
      const condBadge = tr ? { state: tr.result, text: { true: "True", false: "False", unknown: "Unknown" }[tr.result] } : null;
      col.appendChild(card({ fk: "fl:cond", kind: "condition", ic: "condition", title: c.title, sub: c.sub, badge: condBadge, onOpen: () => open("condition", "fl:cond") }));
      const split = el("div", { class: "rb2-fl-split" });
      const taken = (b) => (tr ? (tr.would.branch === b ? " rb2-fl-taken" : " rb2-fl-nottaken") : "");
      const yes = el("div", { class: "rb2-fl-branch rb2-fl-yes" + taken("then"), role: "group", "aria-label": "If true" });
      const no = el("div", { class: "rb2-fl-branch rb2-fl-no" + taken("else"), role: "group", "aria-label": "Everything else" });
      yes.appendChild(el("span", { class: "rb2-fl-pill rb2-fl-pill-yes", text: "If true" }));
      no.appendChild(el("span", { class: "rb2-fl-pill rb2-fl-pill-no", text: "Everything else" }));
      yes.appendChild(ctx.readOnly ? line() : plus(0, "at the start of If true"));
      actionsCol(yes);
      if (elseOn() || S.elseActions.length) {
        no.appendChild(el("p", { class: "rb2-fl-elsewarn", id: "rb2-fl-elsewarn", role: "note",
          text: "Everything that reached this step and does not match. A rule with these actions starts in Test mode." }));
        no.appendChild(ctx.readOnly || !elseOn() ? line() : plus(0, "at the start of Everything else", "else"));
        actionsCol(no, "else");
        if (!S.elseActions.length) no.appendChild(card({ fk: "fl:nothing", kind: "nothing", ic: "nothing", title: "Nothing happens", sub: "Add an action with the plus to act when the condition is false", dim: true }));
      } else {
        no.appendChild(line());
        no.appendChild(card({ fk: "fl:nothing", kind: "nothing", ic: "nothing", title: "Nothing happens", sub: "Bucky does nothing when the condition is false", dim: true }));
      }
      // the lines come together again under the two columns
      for (const b of [yes, no]) b.append(el("div", { class: "rb2-fl-fill", "aria-hidden": "true" }), el("div", { class: "rb2-fl-foot", "aria-hidden": "true" }));
      split.append(yes, no);
      col.appendChild(split);
      col.appendChild(el("div", { class: "rb2-fl-end", "aria-hidden": "true" }));
    } else {
      col.appendChild(ctx.readOnly ? line() : plus(0, "after the trigger"));
      actionsCol(col);
    }
    stage.appendChild(col);
    restore(keep);
  }

  function restore(fk) { if (fk) focusFk(fk); }

  // arrows move between the steps of the canvas, Home/End jump; Escape closes a menu or the panel
  stage.addEventListener("keydown", (e) => {
    if (menu && menu.el.contains(e.target)) return;
    const items = [...stage.querySelectorAll(".rb2-fl-card[data-fk]:not(.rb2-fl-dim), .rb2-fl-plus")];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    let j = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") j = Math.min(items.length - 1, i + 1);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") j = Math.max(0, i - 1);
    else if (e.key === "Home") j = 0; else if (e.key === "End") j = items.length - 1;
    if (j === null) return;
    e.preventDefault();
    items[j].focus();
  });
  pane.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (menu) { e.preventDefault(); closeMenu(true); return; }
    if (!panel.hidden) { e.preventDefault(); close(true); }
  });

  // ---- the plus menu --------------------------------------------------------------------------------------------------
  function openMenu(btn, at, branch = "then") {
    if (menu && menu.plus === btn) { closeMenu(true); return; }
    closeMenu(false);
    const items = branch === "else"
      ? [{ text: "Add an action", run: () => open("action-pick", F.sel, { at, branch: "else" }) }]
      : [
        { text: "Add a condition", run: () => addCondition() },
        { text: "Add an action", run: () => open("action-pick", F.sel, { at: at < 0 ? 0 : at, branch: "then" }) },
      ];
    const m = el("div", { class: "rb2-fl-menu", role: "menu", "aria-label": "Add a step" });
    const nodes = items.map((it, i) => el("button", { type: "button", class: "rb2-fl-mi", role: "menuitem", tabindex: i ? "-1" : "0", text: it.text,
      onclick: () => { closeMenu(false); it.run(); } }));
    nodes.forEach((n, i) => n.addEventListener("keydown", (e) => {
      let j = null;
      if (e.key === "ArrowDown") j = (i + 1) % nodes.length; else if (e.key === "ArrowUp") j = (i - 1 + nodes.length) % nodes.length;
      else if (e.key === "Home") j = 0; else if (e.key === "End") j = nodes.length - 1;
      else if (e.key === "Tab") { closeMenu(false); return; }
      if (j === null) return;
      e.preventDefault(); nodes[j].focus();
    }));
    m.append(...nodes);
    btn.setAttribute("aria-expanded", "true");
    btn.parentElement.appendChild(m);
    menu = { el: m, plus: btn };
    nodes[0].focus();
  }
  function closeMenu(focusPlus) {
    if (!menu) return;
    const { el: m, plus: p } = menu;
    menu = null;
    m.remove();
    p.setAttribute("aria-expanded", "false");
    if (focusPlus) p.focus();
  }
  document.addEventListener("click", (e) => { if (menu && !menu.el.contains(e.target) && !menu.plus.contains(e.target)) closeMenu(false); });

  function addCondition() {
    F.showCondition = true;
    if (!S.root.children.length && ctx.allowedTypes().length) S.root.children.push(B.newLeaf());
    open("condition", "fl:cond");
  }

  // ---- the panel ------------------------------------------------------------------------------------------------------
  function panelHead(ic, kind, title, sub) {
    return el("div", { class: "rb2-fl-phead" }, [
      el("span", { class: `rb2-fl-icbox rb2-fl-c-${kind}` }, [icon(ic)]),
      el("div", { class: "rb2-fl-ptitles" }, [el("h2", { class: "rb2-fl-ph", id: "rb2-fl-ph", tabindex: "-1", text: title }), sub ? el("p", { class: "rb2-fl-psub", text: sub }) : null]),
      el("button", { type: "button", class: "rb2-fl-iconbtn", "data-fk": "fl:close", "aria-label": "Close the panel", onclick: () => close(true) }, [icon("close")]),
    ]);
  }
  function searchBox(label, onInput) {
    const inp = el("input", { type: "search", class: "sec-input rb2-fl-search", "aria-label": label, placeholder: label, autocomplete: "off", "data-fk": "fl:search" });
    inp.addEventListener("input", () => onInput(inp.value));
    return el("div", { class: "rb2-fl-searchbox" }, [icon("search", "rb2-fl-sic"), inp]);
  }
  function pickItem({ ic, kind, title, sub, why, onPick, fk }) {
    return el("button", { type: "button", class: "rb2-fl-pick", "data-fk": fk, "aria-disabled": why ? "true" : null,
      "aria-describedby": why ? `${fk}-why` : null, onclick: () => { if (!why) onPick(); } }, [
      el("span", { class: `rb2-fl-icbox rb2-fl-c-${kind}` }, [icon(ic)]),
      el("span", { class: "rb2-fl-txt" }, [el("span", { class: "rb2-fl-title", text: title }), el("span", { class: "rb2-fl-sub", text: sub }),
        why ? el("span", { class: "rb2-fl-why", id: `${fk}-why`, text: why }) : null]),
    ]);
  }

  function drawPanel() {
    putTreeBack();
    const tb = bar.querySelector("[data-fk='fl:try']");
    if (tb) tb.setAttribute("aria-pressed", ariaBool(F.panel === "try"));
    clear(panel);
    const p = F.panel;
    if (!p) { panel.hidden = true; pane.classList.remove("rb2-fl-open"); return; }
    panel.hidden = false;
    pane.classList.add("rb2-fl-open");
    if (p === "trigger-pick") {
      panel.appendChild(panelHead("bolt", "trigger", "Add a trigger", "Choose the event that starts this rule."));
      const list = el("div", { class: "rb2-fl-plist" });
      const fill = (q) => {
        clear(list);
        const groups = FL.groupedEvents(registry, q);
        if (!groups.length) list.appendChild(el("p", { class: "rb2-hint", text: "No event matches that search." }));
        for (const g of groups) {
          list.appendChild(el("h3", { class: "rb2-fl-pgroup", text: g.label }));
          list.appendChild(el("div", { class: "rb2-fl-pgrid" }, g.events.map((e) => pickItem({ ic: g.key, kind: "trigger", title: e.label, sub: g.label,
            fk: `fl:ev:${e.value}`, why: "", onPick: () => { ctx.setEvent(e.value); F.triggerSet = true; open("trigger", "fl:trigger"); say(`Trigger: ${e.label}.`); } }))));
        }
      };
      panel.appendChild(searchBox("Search triggers", fill));
      panel.appendChild(list);
      fill("");
    } else if (p === "trigger") {
      const ev = (registry.events.find((e) => e.value === S.eventType) || {}).label || S.eventType;
      panel.appendChild(panelHead(FL.iconOf("trigger", S.eventType), "trigger", ev, `Trigger · ${FL.eventGroup(S.eventType).label}`));
      panel.appendChild(el("p", { class: "rb2-fl-ptext", text: "Bucky checks this rule every time this happens on your server." }));
      const skipped = ctx.exceptionsText ? ctx.exceptionsText() : [];
      if (skipped.length) {
        panel.appendChild(el("p", { class: "rb2-fl-ptext", text: "Except here (set under Skip in the Rows view):" }));
        panel.appendChild(el("ul", { class: "rb2-exc-list" }, skipped.map((t) => el("li", { text: t }))));
      }
      if (ctx.filterAvailable && ctx.filterAvailable()) {
        filterHome = { parent: ctx.ui.filterBox.parentNode, next: ctx.ui.filterBox.nextSibling };
        panel.appendChild(ctx.ui.filterBox);
        ctx.drawFilter();
      }
      if (!ctx.readOnly) panel.appendChild(el("button", { type: "button", class: "sec-btn", "data-fk": "fl:changetrigger", text: "Change trigger", onclick: () => open("trigger-pick", "fl:trigger") }));
    } else if (p === "condition") {
      const c = FL.conditionCard(model());
      panel.appendChild(panelHead("condition", "condition", "Condition", c.sub));
      panel.appendChild(el("p", { class: "rb2-fl-ptext", text: S.elseActions.length
        ? "When these rows are true, Bucky does the actions under If true. Everything else that reached this step, Bucky does the actions under Everything else. When Bucky cannot tell, nothing happens."
        : "When these rows are true, Bucky does the actions under If true. When they are not, nothing happens." }));
      const host = el("div", { class: "rb2-fl-tree" });
      panel.appendChild(host);
      treeHome = { meterNext: ctx.ui.meter.nextSibling, meterParent: ctx.ui.meter.parentNode, treeNext: ctx.ui.tree.nextSibling, treeParent: ctx.ui.tree.parentNode };
      host.append(ctx.ui.meter, ctx.ui.tree);
      ctx.drawTree();
      if (!ctx.readOnly && S.root.children.length) {
        panel.appendChild(el("button", { type: "button", class: "sec-btn rb2-fl-remove", "data-fk": "fl:removecond", text: "Remove the condition",
          onclick: () => { S.root.children = []; F.showCondition = false; ctx.structural(null); close(false); say("Condition removed. The actions now run on every event."); focusFk("fl:plus:0"); } }));
      }
    } else if (p === "try") {
      drawTryPanel();
    } else if (p === "action-pick") {
      const branch = F.branch === "else" ? "else" : "then";
      const target = listOf(branch);
      panel.appendChild(panelHead("bolt", "action", branch === "else" ? "Add an action to Everything else" : "Add an action",
        branch === "else" ? "Choose what Bucky does when the condition is false." : "Choose what Bucky does."));
      if (branch === "else") panel.appendChild(el("p", { class: "rb2-fl-ptext rb2-fl-elsewarn", role: "note", text: "These actions run on events that do NOT match the condition, which can be almost every message. Bucky runs them at most 5 times a minute per rule." }));
      const list = el("div", { class: "rb2-fl-plist" });
      const fill = (q) => {
        clear(list);
        const items = FL.pickableActions({ registry, allowed: ctx.allowedActions(), used: target.map((a) => a.action), max: ctx.limits.max_actions || 5, query: q,
          count: S.actions.length + S.elseActions.length });
        if (!items.length) list.appendChild(el("p", { class: "rb2-hint", text: ctx.allowedActions().length ? "No action matches that search." : "This trigger has no actions." }));
        list.appendChild(el("div", { class: "rb2-fl-pgrid rb2-fl-pone" }, items.map((a) => pickItem({ ic: FL.iconOf("action", a.action), kind: "action", title: a.label, sub: a.info,
          why: a.why, fk: `fl:pick:${a.action}`, onPick: () => {
            const row = { id: B.newId(), action: a.action, values: {} };
            target.splice(Math.min(F.at || 0, target.length), 0, row);
            changed(branch);
            open("action", actFk(branch, row));
            say(branch === "else" ? `Added ${a.label} to Everything else.` : `Added ${a.label}.`);
          } }))));
      };
      panel.appendChild(searchBox("Search actions", fill));
      panel.appendChild(list);
      fill("");
    } else if (p === "action") {
      const branch = branchOfFk(F.sel);
      const rows = listOf(branch);
      const row = rows.find((a) => actFk(branch, a) === F.sel);
      if (!row) { close(false); return; }
      const c = FL.actionCard(row, registry);
      const def = (registry.actions || []).find((a) => a.action === row.action);
      panel.appendChild(panelHead(FL.iconOf("action", row.action), "action", c.title, branch === "else" ? `Everything else · ${FL.ACTION_INFO[row.action] || "Action"}` : (FL.ACTION_INFO[row.action] || "Action")));
      if (branch === "else") panel.appendChild(el("p", { class: "rb2-fl-ptext rb2-fl-elsewarn", role: "note", text: "This action runs when the condition is false: on events that do NOT match." }));
      for (const f of (def && def.fields) || []) {
        const id = `rb2-fl-f-${row.id}-${f.name}`;
        const inp = el("input", { class: "sec-input", id, type: f.type === "number" ? "number" : "text", placeholder: f.placeholder || "",
          autocomplete: "off", inputmode: f.type === "number" ? "numeric" : null, "data-fk": `fl:f:${f.name}`, disabled: ctx.readOnly ? "" : null });
        inp.value = row.values[f.name] || "";
        inp.addEventListener("input", () => { row.values[f.name] = inp.value; if (branch === "else") ctx.elseChanged(true); else ctx.actionsChanged(true); });
        panel.appendChild(el("div", { class: "rb2-field" }, [el("label", { class: "rb2-label", for: id, text: f.name.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase()) }), inp]));
      }
      if (!(def && def.fields && def.fields.length)) panel.appendChild(el("p", { class: "rb2-fl-ptext", text: "This action has no settings." }));
      if (!ctx.readOnly) panel.appendChild(el("button", { type: "button", class: "sec-btn rb2-fl-remove", "data-fk": "fl:removeact", text: "Remove this action",
        onclick: () => {
          const i = rows.indexOf(row); rows.splice(i, 1); changed(branch); close(false); say(`Removed ${c.title}.`);
          const p0 = branch === "else" ? "fl:eplus:" : "fl:plus:";
          focusFk(`${p0}${i}`) || focusFk(`${p0}0`);
        } }));
    }
  }

  function drawTryPanel() {
    panel.appendChild(panelHead("play", "condition", "Try a message", "See what this rule would do with a message you type."));
    panel.appendChild(el("p", { class: "rb2-fl-ptext", id: "rb2-fl-trynote", text: "Nothing is sent or saved. Bucky checks it here in your browser, the same way the bot would, and runs no action." }));
    if (!P.canTry(S.eventType)) {
      panel.appendChild(el("p", { class: "rb2-hint", role: "note", text: "Try works for message rules. For this trigger, use Test this rule." }));
      return;
    }
    const t = F.trySample;
    const out = el("div", { class: "rb2-fl-tryout", id: "rb2-fl-tryout", "aria-live": "polite" });
    const refresh = () => { drawCanvas(); drawTryOut(out); };
    const fieldRow = (id, label, control, hint) => el("div", { class: "rb2-field" }, [el("label", { class: "rb2-label", for: id, text: label }), control,
      hint ? el("p", { class: "rb2-hint", id: `${id}-hint`, text: hint }) : null]);
    const text = el("textarea", { class: "sec-input rb2-fl-trytext", id: "rb2-fl-try-content", rows: "3", maxlength: "4000", spellcheck: "false", autocomplete: "off", "data-fk": "fl:try:content" });
    text.value = t.content;
    text.addEventListener("input", () => { t.content = text.value; refresh(); });
    const age = el("input", { class: "sec-input", id: "rb2-fl-try-age", type: "number", min: "0", max: "10000", inputmode: "numeric", autocomplete: "off",
      "data-fk": "fl:try:age", "aria-describedby": "rb2-fl-try-age-hint" });
    age.value = t.age;
    age.addEventListener("input", () => { t.age = age.value; refresh(); });
    const men = el("input", { class: "sec-input", id: "rb2-fl-try-mentions", type: "number", min: "0", max: "100", inputmode: "numeric", autocomplete: "off", "data-fk": "fl:try:mentions" });
    men.value = t.mentions;
    men.addEventListener("input", () => { t.mentions = men.value; refresh(); });
    const box = (id, label, key) => {
      const c = el("input", { type: "checkbox", id, "data-fk": `fl:try:${key}` });
      c.checked = !!t[key];
      c.addEventListener("change", () => { t[key] = c.checked; refresh(); });
      return el("div", { class: "rb2-fl-trycheck" }, [c, el("label", { for: id, text: label })]);
    };
    panel.append(
      fieldRow("rb2-fl-try-content", "Message", text),
      el("div", { class: "rb2-fl-trygrid" }, [
        fieldRow("rb2-fl-try-age", "Account age in days", age, "Leave empty for an account Bucky cannot date."),
        fieldRow("rb2-fl-try-mentions", "Mentions", men),
      ]),
      box("rb2-fl-try-att", "Has an attachment", "attachment"),
      box("rb2-fl-try-bot", "Sent by a bot", "isBot"),
      out,
    );
    drawTryOut(out);
  }

  function drawTryOut(out) {
    clear(out);
    const r = tryResult();
    if (!r) return;
    const word = { true: "true", false: "false", unknown: "unknown" }[r.result];
    const label = (a) => ((registry.actions || []).find((x) => x.action === a) || {}).label || a;
    const log = ctx.mode() === "log_only";
    let doing;
    if (r.would.branch === "then") doing = r.would.actions.length ? `${log ? "Bucky would log, in Test mode" : "Bucky would"}: ${r.would.actions.map(label).join(", ")}.` : "No actions under If true.";
    else if (r.would.branch === "else") doing = r.would.actions.length ? `Everything else, ${log ? "Bucky would log, in Test mode" : "Bucky would"}: ${r.would.actions.map(label).join(", ")}.` : "Nothing happens: there are no actions under Everything else.";
    else doing = "Nothing happens: Bucky only acts when it is sure.";
    if (r.filteredOut) doing = "Ignored: this message does not pass Only run when, so Bucky checks nothing and nothing happens.";
    out.append(
      el("p", { class: "rb2-fl-tryhead" }, [el("span", { class: `rb2-pill rb2-pill-${word}`, text: `The condition is ${word}` })]),
      el("p", { class: "rb2-fl-ptext", id: "rb2-fl-trydoes", text: doing }),
    );
    // every row, in the order of the rule, with its outcome and (for unknown) the reason
    const leaves = [];
    const walk = (n) => { if (n && Array.isArray(n.conditions)) n.conditions.forEach(walk); else if (n) leaves.push(n); };
    walk(r.sentTree);
    const traced = [];
    const walkT = (n) => { if (n.kind === "group") n.children.forEach(walkT); else traced.push(n); };
    walkT(r.tree);
    if (!leaves.length) { out.appendChild(el("p", { class: "rb2-hint", text: "This rule has no conditions, so it is true for every message." })); return; }
    const sym = { true: "✓", false: "✗", unknown: "?" };
    out.appendChild(el("ul", { class: "rb2-fl-trylist", "aria-label": "Each condition" }, leaves.map((lf, i) => {
      const tn = traced[i] || { result: "unknown" };
      return el("li", { class: `rb2-fl-tryrow rb2-res-${tn.result}` }, [
        el("span", { class: "rb2-fl-trysym", "aria-hidden": "true", text: sym[tn.result] }),
        el("span", { class: "rb2-fl-trytxt" }, [
          el("span", { text: B.leafSentence(lf, registry) }),
          el("span", { class: "rb2-sr", text: `: ${tn.result}` }),
          tn.reason ? el("span", { class: "rb2-fl-why", text: tn.reason }) : null,
        ]),
      ]);
    })));
  }

  function putTreeBack() {
    if (filterHome) {
      const fh = filterHome;
      filterHome = null;
      if (fh.parent) fh.parent.insertBefore(ctx.ui.filterBox, fh.next && fh.next.parentNode === fh.parent ? fh.next : null);
      else ctx.ui.filterBox.remove();
    }
    if (!treeHome) return;
    const h = treeHome;
    treeHome = null;
    h.meterParent.insertBefore(ctx.ui.meter, h.meterNext && h.meterNext.parentNode === h.meterParent ? h.meterNext : null);
    h.treeParent.insertBefore(ctx.ui.tree, h.treeNext && h.treeNext.parentNode === h.treeParent ? h.treeNext : null);
  }

  function open(kind, sel, extra = {}) {
    F.panel = kind; F.sel = sel || null; F.at = extra.at ?? F.at; F.branch = extra.branch || (kind === "action-pick" ? "then" : F.branch);
    drawCanvas();
    drawPanel();
    const h = panel.querySelector("#rb2-fl-ph");
    const first = panel.querySelector("input[type=search], .rb2-fl-tree select, .rb2-fl-tree button:not([aria-disabled=true]), input");
    (kind.endsWith("-pick") && first ? first : h).focus();
  }
  function close(focusCard) {
    const sel = F.sel;
    F.panel = null; F.sel = null;
    drawPanel(); drawCanvas();
    if (focusCard && sel) focusFk(sel === "fl:trigger" && !F.triggerSet ? "fl:addtrigger" : sel);
    if (S.view === "flow") ctx.drawTree();
  }

  // ---- zoom, move and full screen -------------------------------------------------------------------------------------
  let full = false;         // the flow is laid over the page (and maybe in real full screen)
  let fullReturn = null;    // what had focus before, to give it back
  let inerted = [];         // the rest of the page, made inert while the flow is over it

  function drawZoom() {
    clear(zoomCtl);
    const i = ZOOMS.indexOf(F.zoom);
    zoomCtl.append(
      el("button", { type: "button", class: "rb2-fl-iconbtn", "data-fk": "fl:zoomin", "aria-label": "Zoom in", title: "Zoom in", "aria-disabled": ariaBool(i === ZOOMS.length - 1), onclick: () => zoomStep(1) }, [icon("plus")]),
      el("span", { class: "rb2-fl-zval", "aria-live": "polite", text: `${F.zoom}%` }),
      el("button", { type: "button", class: "rb2-fl-iconbtn", "data-fk": "fl:zoomout", "aria-label": "Zoom out", title: "Zoom out", "aria-disabled": ariaBool(i === 0), onclick: () => zoomStep(-1) }, [icon("minus")]),
      el("button", { type: "button", class: "rb2-fl-iconbtn", "data-fk": "fl:fit", "aria-label": "Fit to screen", title: "Fit to screen", onclick: fit }, [icon("fit")]),
      el("button", { type: "button", class: "rb2-fl-iconbtn", "data-fk": "fl:full", "aria-label": full ? "Exit full screen" : "Full screen",
        title: full ? "Exit full screen (Esc)" : "Full screen", "aria-pressed": ariaBool(full), onclick: () => setFull(!full) }, [icon(full ? "collapse" : "expand")]),
    );
  }
  function zoomStep(dir, at) {
    const i = ZOOMS.indexOf(F.zoom);
    setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))], at);
  }
  /** at = {x, y} in the canvas's own pixels (from its top left): the card under it stays under it. */
  function setZoom(z, at) {
    const before = F.zoom / 100;
    const ax = at ? at.x : canvas.clientWidth / 2, ay = at ? at.y : canvas.clientHeight / 2;
    const cx = (canvas.scrollLeft + ax) / before, cy = (canvas.scrollTop + ay) / before;
    for (const v of ZOOMS) zoomBox.classList.remove(`rb2-fl-z${v}`);
    F.zoom = z;
    zoomBox.classList.add(`rb2-fl-z${z}`);
    if (z !== before * 100) { canvas.scrollLeft = cx * (z / 100) - ax; canvas.scrollTop = cy * (z / 100) - ay; }
    const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
    drawZoom();
    if (fk) focusFk(fk);
  }
  function fit() {
    // measure the flow at 100%: set it, read it, and let the next line pick the zoom (no paint in between)
    for (const v of ZOOMS) zoomBox.classList.remove(`rb2-fl-z${v}`);
    zoomBox.classList.add("rb2-fl-z100");
    const col = stage.firstElementChild;
    const r = col ? col.getBoundingClientRect() : { width: 0, height: 0 };
    const cw = canvas.clientWidth - 48, ch = canvas.clientHeight - 96;
    const best = ZOOMS.filter((z) => (r.width * z) / 100 <= cw && (r.height * z) / 100 <= ch);
    F.zoom = 100;
    setZoom(best.length ? best[best.length - 1] : ZOOMS[0]);
    canvas.scrollLeft = (canvas.scrollWidth - canvas.clientWidth) / 2;
    canvas.scrollTop = 0;
    say(`Zoom ${F.zoom}%. The whole flow is in view.`);
  }

  // Ctrl or Cmd plus the wheel (also a trackpad pinch, which the browser sends as Ctrl plus the wheel) zooms where the pointer
  // is; the plain wheel is left to the browser, so it scrolls the canvas up and down (Shift: sideways).
  let wheelSum = 0;
  canvas.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    wheelSum += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
    if (Math.abs(wheelSum) < 40) return;
    const dir = wheelSum < 0 ? 1 : -1;
    wheelSum = 0;
    const box = canvas.getBoundingClientRect();
    zoomStep(dir, { x: e.clientX - box.left, y: e.clientY - box.top });
  }, { passive: false });

  // Drag the dotted background to move the canvas (mouse and pen). Touch is handled below with touch events, not here.
  // A press on a card, a plus, a menu or the zoom buttons is not a drag, so they keep working.
  let drag = null;
  const noDrag = "button, a, input, select, textarea, [role=menu], [role=menuitem], .rb2-fl-card, .rb2-fl-zoom";
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") return;
    if ((e.button !== 0 && e.button !== 1) || e.target.closest(noDrag)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: canvas.scrollLeft, top: canvas.scrollTop };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* a synthetic pointer: no capture, the moves still arrive */ }
    canvas.classList.add("rb2-fl-grabbing");
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    if (!drag || e.pointerId !== drag.id) return;
    canvas.scrollLeft = drag.left - (e.clientX - drag.x);
    canvas.scrollTop = drag.top - (e.clientY - drag.y);
  });
  const endPointer = (e) => {
    if (e.pointerType === "touch") return;
    if (drag && e.pointerId === drag.id) { drag = null; canvas.classList.remove("rb2-fl-grabbing"); }
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  // Touch (1.9.0). Like a map on a page (Google Maps "use two fingers"): outside Full screen the canvas does not take a
  // one-finger swipe (CSS: overflow hidden and touch-action pan-y on a coarse pointer), so the page scrolls. Two fingers
  // move the flow and a pinch zooms it; those moves are cancelled for the browser, so the page neither scrolls nor zooms.
  // In Full screen one finger moves the flow (the browser's own scrolling) and two fingers do the same as here.
  let two = null;
  const spread = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const middle = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  const startTwo = (t) => { const m = middle(t); two = { d: spread(t), x: m.x, y: m.y, left: canvas.scrollLeft, top: canvas.scrollTop }; };
  canvas.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) { startTwo(e.touches); if (e.cancelable) e.preventDefault(); }
    else if (e.touches.length > 2) two = null;
  }, { passive: false });
  canvas.addEventListener("touchmove", (e) => {
    if (!two || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const t = e.touches, m = middle(t), r = spread(t) / (two.d || 1);
    if (r > 1.15 || r < 0.87) {
      const box = canvas.getBoundingClientRect();
      zoomStep(r > 1 ? 1 : -1, { x: m.x - box.left, y: m.y - box.top });
      startTwo(t);                                   // a new baseline after each step, so the pan does not jump
      return;
    }
    canvas.scrollLeft = two.left - (m.x - two.x);
    canvas.scrollTop = two.top - (m.y - two.y);
  }, { passive: false });
  const endTouch = (e) => { if (e.touches.length < 2) two = null; };
  canvas.addEventListener("touchend", endTouch);
  canvas.addEventListener("touchcancel", endTouch);

  // + and - and 0 zoom when the focus is on the canvas (not in a field)
  pane.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !canvas.contains(e.target) || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomStep(1); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomStep(-1); }
    else if (e.key === "0") { e.preventDefault(); fit(); }
  });

  // Full screen. The flow is always laid over the page (class rb2-fl-full, fixed, the rest of the page inert); the browser's
  // real full screen is asked for on top of that where it exists. On a phone or tablet without it (iPhone) the layer is all.
  function setFull(on) {
    if (on === full) return;
    full = on;
    pane.classList.toggle("rb2-fl-full", on);
    document.documentElement.classList.toggle("rb2-fl-lock", on);
    for (const n of inerted) n.inert = false;
    inerted = [];
    if (on) {
      fullReturn = document.activeElement;
      for (let n = pane; n && n.parentElement; n = n.parentElement) {
        for (const sib of n.parentElement.children) if (sib !== n && !sib.inert) { sib.inert = true; inerted.push(sib); }
      }
      if (pane.requestFullscreen && !document.fullscreenElement) {
        try { Promise.resolve(pane.requestFullscreen()).catch(() => {}); } catch (_) { /* the layer is enough */ }
      }
    } else if (document.fullscreenElement === pane && document.exitFullscreen) {
      try { Promise.resolve(document.exitFullscreen()).catch(() => {}); } catch (_) { /* already out */ }
    }
    drawZoom();
    focusFk("fl:full");
    if (!on && fullReturn && document.contains(fullReturn) && !document.activeElement.dataset.fk) fullReturn.focus();
    say(on ? "Full screen. Press Escape to go back." : "Back to the page.");
  }
  document.addEventListener("fullscreenchange", () => { if (full && !document.fullscreenElement) setFull(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && full && !menu && panel.hidden && !e.defaultPrevented) { e.preventDefault(); setFull(false); }
  });

  // ---- the whole screen -------------------------------------------------------------------------------------------------
  function draw() {
    drawBar();
    drawZoom();
    setZoom(F.zoom);
    drawCanvas();
    drawPanel();
  }
  function hide() {
    setFull(false);
    closeMenu(false);
    putTreeBack();
    F.panel = null; F.sel = null;
    clear(panel); panel.hidden = true; pane.classList.remove("rb2-fl-open");
  }
  return { pane, draw, drawCanvas, drawBar, hide, open, close };
}
