// SOC Rule Builder v2 (docs/status/ontwerp-soc-regels-v2.md, B4). Next to the old builder, on its own
// route (#rulebuilder2, or #rulebuilder2/<rule id> to edit).
//
// Design A (rows), with the "Reads as" sentence from B and the text view from C as a switch:
//   * per condition a row: NOT, field, operator, value, (i), remove - all from registry v2;
//   * nested groups with an ALL/ANY switch; depth, size and the D1 limits are shown, and the add
//     buttons say why they are off at a limit;
//   * "Reads as": the whole rule in plain words, built with textContent (never HTML from data);
//   * "Edit expression": the tree as text via /rules/format, text back via /rules/parse, with the
//     error at the place it happened;
//   * Log only / Enforce per rule (new rules start as Log only), a confirmation before Enforce with
//     destructive actions (confirm_enforce), a test panel (/rules/test) that stores and runs nothing;
//   * editing with PUT. Old rules (a list, no run_state) are shown normalised and keep their state.
//
// 1.8.0 (D2): a fourth view, Flow, drawn like the new Power Automate designer (./soc_flow_scherm.js): small cards
// on a canvas and a settings panel. It edits the same S.root / S.actions through the same functions as the other views.
// B5: ONE RULE, THREE VIEWS. The rule is always one tree (the model `S.root`; the text view holds the parsed
// tree while you type). Steps, Rows and Expression are views of it: the view you leave writes the tree back,
// the view you open reads it, and there is no second store. A rule Steps cannot show (nested groups, ...) keeps
// the Steps button off with the reason; nothing is rewritten for it. Presets (soc_presets_data.js) add to or replace
// the rule and can be undone once.
//
// The pure parts (model, limits, serialising, errors, sentence; the Steps shape; the colour tokens; the preset
// maths) are in ../soc_boom.js, ../soc_stappen.js, ../soc_tekst.js and ../soc_presets.js and are tested with
// Node. This file is the screen. Everything that comes from the API goes in as TEXT.
import { soc, api, guildId } from "../api.js";
import { el, svg, clear, badge, toast, errorState, alertBox, confirmDialog, debounce } from "../ui.js";
import * as B from "../soc_boom.js";
import * as SP from "../soc_stappen.js";
import * as TX from "../soc_tekst.js";
import * as PR from "../soc_presets.js";
import { createFlowScreen } from "./soc_flow_scherm.js";
import { PRESET_DATA } from "../soc_presets_data.js";
import { CARDS, ANY_OPTIONS, STEPS } from "../soc_stappen_data.js";
import { createBlockTools } from "./soc_blok_scherm.js";
import { createDirectory, pickerControl } from "../soc_kiezer.js";
import { conflicts } from "../soc_botsing.js";
import { premiumOpen } from "../../features.js";

const ariaBool = (b) => (b ? "true" : "false");
const VIEW_KEY = "bucky_soc_view";
const VIEWS = [{ value: "steps", label: "Steps" }, { value: "rows", label: "Rows" }, { value: "text", label: "Expression" }, { value: "flow", label: "Flow" }];
// The chosen view is remembered per browser. Without storage (private mode, blocked) everything works the same.
function readViewPref() { try { const v = window.localStorage.getItem(VIEW_KEY); return VIEWS.some((x) => x.value === v) ? v : null; } catch (_) { return null; } }
function writeViewPref(v) { try { window.localStorage.setItem(VIEW_KEY, v); } catch (_) { /* no storage: fine */ } }
async function loadPresets() { return Array.isArray(PRESET_DATA.presets) ? PRESET_DATA.presets : []; }
const SEVERITIES = [[1, "Low"], [2, "Medium"], [3, "High"], [4, "Critical"]];
const MODES = [{ value: "log_only", label: "Log only" }, { value: "enforce", label: "Enforce" }];
const MODE_LINE = {
  log_only: "Log only: nothing happens, matches show up as tests in Incidents.",
  enforce: "Enforce: the rule takes its actions, within about 30 seconds of saving.",
};
// The backend only runs these as Log only for now (it answers 409 on Enforce), so Enforce is not offered.
const LOG_ONLY_EVENTS = new Set(["member_ban", "member_unban", "member_kick"]);
const LOG_ONLY_ACTION = "quarantine_user";
// Warnings from a save. Saving draws the page again, so they wait here for that next draw.
let savedNotice = null;
const MESSAGE_EVENTS = new Set(["message_create", "message_edit", "message_delete"]);
// The backend cannot run a sample for these yet (POST /rules/test answers 400).
const UNTESTABLE_EVENTS = new Set(["member_ban", "member_unban", "member_kick"]);
const IF_SUB = {
  rows: "The rule matches when these conditions are true. Build them as rows and group them.",
  text: "The same rule, written as text. It is checked as you type; nothing is saved until you press Save.",
  flow: "The same rule as a flow. Select a card to change it in the panel; use a plus to add a step.",
};
const EXAMPLE_MESSAGE = "FREE NITRO!! claim your gift now https://example.test/gift";

// One small line icon per heading (24 by 24, drawn in currentColor, hidden from screen readers).
const RB_ICONS = {
  when: [["path", { d: "M4 6h16v4M4 6v14h7M4 10h16M8 3.5v5M16 3.5v5" }], ["circle", { cx: "17", cy: "17", r: "4" }], ["path", { d: "M17 15.3V17l1.3.9" }]],
  name: [["path", { d: "M3.5 12V4h8l9 9-8 8z" }], ["circle", { cx: "8", cy: "8.5", r: "1.3" }]],
  clock: [["circle", { cx: "12", cy: "12", r: "8.5" }], ["path", { d: "M12 7.5V12l3 2" }]],
  severity: [["path", { d: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" }], ["path", { d: "M8.5 12l2.5 2.5 4.5-5" }]],
  skip: [["circle", { cx: "12", cy: "12", r: "8.5" }], ["path", { d: "M8 12h8" }]],
  filter: [["path", { d: "M4 5h16l-6 7v5.5l-4 2V12z" }]],
  mode: [["path", { d: "M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z" }], ["circle", { cx: "9", cy: "12", r: "2" }]],
  if: [["path", { d: "M6 4v16M6 12h9M14 8l4 4-4 4" }]],
  then: [["path", { d: "M13 3L5 13h6l-1 8 8-10h-6z" }]],
  reads: [["path", { d: "M4 6h16M4 11h16M4 16h10" }]],
  test: [["path", { d: "M9 3h6M10 3v6l-5 9c-.8 1.5.2 3 2 3h10c1.8 0 2.8-1.5 2-3l-5-9V3M7.5 15h9" }]],
  list: [["path", { d: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" }]],
  presets: [["path", { d: "M12 3l2 6.5 6.5 2.5-6.5 2.5-2 6.5-2-6.5L3.5 12 10 9.5z" }]],
  search: [["circle", { cx: "11", cy: "11", r: "6.5" }], ["path", { d: "M16 16l4.5 4.5" }]],
  tune: [["path", { d: "M4 8h10M18 8h2M4 16h2M10 16h10" }], ["circle", { cx: "16", cy: "8", r: "2" }], ["circle", { cx: "8", cy: "16", r: "2" }]],
  review: [["circle", { cx: "12", cy: "12", r: "8.5" }], ["path", { d: "M8 12l3 3 5-6" }]],
};
const rbIcon = (name) => svg({ viewBox: "0 0 24 24", class: "rb2-ic", "aria-hidden": "true", focusable: "false" }, RB_ICONS[name]);

// The longer explanation of a block sits behind an (i): one short line stays visible, the rest comes on request.
// A span with role=button, not a <button>: the rule card lives in a fieldset that is disabled in the look-only
// view, and reading an explanation has to keep working there. `opened` keeps it open across redraws.
function helpToggle(opened, key, about, paragraphs) {
  const id = `rb2-help-${key}`;
  const panel = el("div", { class: "rb2-help", id, hidden: opened.has(key) ? null : "" },
    paragraphs.map((p) => (typeof p === "string" ? el("p", { text: p }) : p)));
  const btn = el("span", { class: "sec-info rb2-more", role: "button", tabindex: "0", "aria-label": `About ${about}`,
    "aria-expanded": ariaBool(opened.has(key)), "aria-controls": id, "data-fk": `help:${key}` }, [el("span", { "aria-hidden": "true", text: "i" })]);
  const set = (open) => {
    if (open) opened.add(key); else opened.delete(key);
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", ariaBool(open));
  };
  const escape = (e) => { if (e.key === "Escape" && !panel.hidden) { e.preventDefault(); e.stopPropagation(); set(false); btn.focus(); } };
  btn.addEventListener("click", () => set(panel.hidden));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) set(panel.hidden); }
    else if (e.key === " ") e.preventDefault();                 // no page scroll; Space toggles on keyup, like a button
    else escape(e);
  });
  btn.addEventListener("keyup", (e) => { if (e.key === " ") { e.preventDefault(); set(panel.hidden); } });
  panel.addEventListener("keydown", escape);
  return { btn, panel };
}

// A card head: icon tile, title, the (i) if the block has more to say, and an action on the right.
function cardHead(icon, h2, help, action) {
  return el("div", { class: "rb2-head" }, [
    el("div", { class: "rb2-title" }, [el("span", { class: "rb2-tile" }, [rbIcon(icon)]), h2, help ? help.btn : null]),
    action || null,
  ]);
}

// The head of a block inside a card (Skip, Only run when, Mode).
function blockHead(icon, id, text, help) {
  return el("div", { class: "rb2-blockhead" }, [rbIcon(icon), el("h3", { class: "rb2-label", id, text }), help ? help.btn : null]);
}

// The stylesheet belongs to this page only; it is loaded when the page opens (same origin, so CSP allows it).
function loadCss() {
  if (document.getElementById("rb2-css")) return Promise.resolve();
  return new Promise((resolve) => {
    const link = el("link", { rel: "stylesheet", id: "rb2-css", href: new URL("../../../css/soc-bouwer.css", import.meta.url).href });
    link.addEventListener("load", resolve);
    link.addEventListener("error", resolve);
    document.head.appendChild(link);
  });
}

// ---------------------------------------------------------------------------------------
// Small controls
// ---------------------------------------------------------------------------------------
/** A radio group as a segmented switch: arrow keys move and choose, Home/End jump. `onChange(value, focusKey)`. */
function radioGroup({ label, options, value, onChange, disabled = false, fk }) {
  const wrap = el("div", { class: "rb2-seg", role: "radiogroup", "aria-label": label });
  const btns = options.map((o) => {
    const on = o.value === value;
    return el("button", {
      type: "button", class: "rb2-seg-btn", role: "radio", "aria-checked": ariaBool(on),
      tabindex: on ? "0" : "-1", "data-fk": `${fk}:${o.value}`, text: o.label, disabled: disabled ? "" : null,
    });
  });
  btns.forEach((b, i) => {
    const o = options[i];
    b.addEventListener("click", () => { if (o.value !== value) onChange(o.value, `${fk}:${o.value}`); });
    b.addEventListener("keydown", (e) => {
      let j = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % options.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + options.length) % options.length;
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = options.length - 1;
      if (j === null) return;
      e.preventDefault();
      onChange(options[j].value, `${fk}:${options[j].value}`);
    });
    wrap.appendChild(b);
  });
  return wrap;
}

function selectEl(options, value, attrs = {}) {
  const s = el("select", { class: "sec-select", ...attrs }, options.map((o) => el("option", {
    value: o.value, text: o.label, disabled: o.disabled ? "" : null,
  })));
  s.value = value;
  return s;
}

function fieldBlock(id, labelText, control, { hint, errors, extra, icon } = {}) {
  return el("div", { class: "rb2-field" + (extra ? ` ${extra}` : "") }, [
    el("label", { class: "rb2-label" + (icon ? " rb2-iconlabel" : ""), for: id }, [icon ? rbIcon(icon) : null, labelText]),
    control,
    hint ? el("p", { class: "rb2-hint", id: `${id}-hint`, text: hint }) : null,
    ...(errors || []).map((m) => el("p", { class: "rb2-err", role: "alert", text: m })),
  ]);
}

function nodeAtPath(tree, path) {
  let node = tree;
  for (const part of String(path).split(".").slice(1)) {
    const m = part.match(/^conditions\[(\d+)\]$/);
    if (!m || !node || !Array.isArray(node.conditions)) return null;
    node = node.conditions[Number(m[1])];
  }
  return node || null;
}

// ---------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------
export default {
  async render(root) {
    // Two quick navigations start two renders; only the newest may draw (both write into `root`).
    const token = (root.__rb2Token = (root.__rb2Token || 0) + 1);
    const stale = () => root.__rb2Token !== token;
    clear(root);
    await loadCss();
    if (stale()) return;
    const opened = new Set();                              // which (i) explanations are open
    const about = helpToggle(opened, "page", "the Rule Builder", ["Build a SOC rule from conditions, test it on a sample, and let it run as Log only before you enforce it."]);
    root.appendChild(el("div", { class: "rb2-page" }, [
      el("div", { class: "rb2-title" }, [el("div", {}, [el("h1", { class: "sec-page-title", text: "Rule Builder" })]), about.btn]),
      about.panel,
    ]));

    // ---- load the contract --------------------------------------------------------
    let registry, usage = null, rules = [], me = { can_edit: false }, verkoop = true;
    try {
      [me, usage, verkoop] = await Promise.all([api.me().catch(() => ({ can_edit: false })), soc.get("/rules/usage").catch(() => null), premiumOpen()]);
      registry = await soc.registryV2();
      if (!registry || registry.version !== 2 || !Array.isArray(registry.conditions)) throw Object.assign(new Error("v1"), { status: 404 });
    } catch (err) {
      if (stale()) return;
      if (err && (err.status === 404 || err.message === "v1" || (err.status === 503 && /0141/.test(err.message || "")))) {
        root.appendChild(unavailableNotice(err.status === 503 ? "column" : "registry"));
        return;
      }
      errorState(root, err, () => this.render(root));
      return;
    }
    try {
      const r = await soc.get("/rules");
      rules = Array.isArray(r) ? r : (r && r.rules) || [];
    } catch (err) { errorState(root, err, () => this.render(root)); return; }

    if (stale()) return;
    const limits = { ...B.FALLBACK_LIMITS, ...(registry.limits || {}) };
    const canEdit = !!(me && me.can_edit);
    const editId = (() => { const m = (window.location.hash || "").match(/^#rulebuilder2\/(\d+)/); return m ? Number(m[1]) : null; })();
    const existing = editId != null ? rules.find((r) => Number(r.id) === editId) : null;
    if (editId != null && !existing) {
      root.appendChild(alertBox({ kind: "warn", title: "That rule was not found", message: "It may have been deleted. Pick a rule from the list, or start a new one." }));
      root.appendChild(el("div", { class: "sec-actions" }, [el("a", { class: "sec-btn", href: "#rulebuilder2", text: "Start a new rule" })]));
      return;
    }
    const builtIn = !!(existing && existing.is_system);
    const readOnly = !canEdit || builtIn;

    // ---- the state ------------------------------------------------------------------
    const S = {
      ruleId: existing ? Number(existing.id) : null,
      name: existing ? existing.name || "" : "",
      eventType: existing ? existing.event_type : (registry.events[0] || {}).value,
      severity: existing ? Number(existing.severity) || 2 : 2,
      runState: existing ? (existing.run_state === "log_only" ? "log_only" : "enforce") : "log_only",
      loadedRunState: existing ? (existing.run_state === "log_only" ? "log_only" : "enforce") : null,
      legacyList: !!(existing && Array.isArray(existing.conditions_json)),
      root: B.newGroup("AND"),
      notes: [],
      actions: existing ? B.actionsFromTree(existing.actions_json) : [],
      // 1.9.0: the If false branch. Only a 1.9.0 backend sends `else_actions_json` (and offers the branch).
      elseActions: existing && Array.isArray(existing.else_actions_json) ? B.actionsFromTree(existing.else_actions_json) : [],
      loadedElse: existing && Array.isArray(existing.else_actions_json) ? existing.else_actions_json.map((a) => a && a.action).filter(Boolean) : [],
      // 1.9.0 (point 4): channels, categories, threads and roles this rule skips ({target_type, ref_id}, the Ignore Rules shape)
      exceptions: existing && Array.isArray(existing.exceptions_json) ? existing.exceptions_json.map((x) => ({ target_type: x.target_type, ref_id: String(x.ref_id) })) : [],
      excKind: "channel",
      excPick: "",
      // 1.9.1: "Only run when", the filter on the trigger. Plain conditions, all must hold. Only a 1.9.1 backend sends
      // `trigger_filter` (and offers it in the registry).
      filter: existing && existing.trigger_filter && typeof existing.trigger_filter === "object"
        ? B.fromTree(existing.trigger_filter, registry).root.children.filter((n) => n.kind === "leaf") : [],
      view: "rows",
      step: 0,                  // the step Steps shows; kept when you switch views and come back
      undo: null,               // one level: what the rule was before the last preset
      presetsOpen: false,
      presetNote: "",
      text: { value: "", status: "empty", tree: null, rawTree: null, marks: [], syntax: null, errors: [], notes: [], seq: 0, message: "" },
      nodeErrors: new Map(),
      fieldErrors: {},          // name | event_type | severity | run_state | actions...
      generalErrors: [],
      summary: [],
      openInfo: new Set(),
      saveTried: false,          // after a Save, rows nothing was chosen in count as incomplete too
      blocked: null,
      sample: { content: "", attachments: "0", mentions: "0", age: "", isBot: false, roles: "", channel: "", before: "", after: "" },
      sampleErrors: {},
      test: { busy: false, result: null, sent: null, error: "", stale: false },
      flow: { panel: null, sel: null, at: 0, zoom: 100, triggerSet: !!existing, showCondition: false },
    };
    if (existing) {
      const parsed = B.fromTree(existing.conditions_json, registry);
      S.root = parsed.root;
      S.notes = parsed.notes;
    }
    const readOnlyNote = builtIn ? "This is one of Bucky's built-in rules. You can look at it, but it cannot be edited."
      : "Read-only: only the Server Owner or a Trusted Administrator can create or edit SOC rules. You can open a rule to look at it; nothing here can be saved.";

    // ---- derived values ---------------------------------------------------------------
    const directory = createDirectory();
    const allowedTypes = () => registry.event_condition_map[S.eventType] || [];
    const allowedActions = () => registry.event_action_map[S.eventType] || [];
    const hasImageConditions = registry.conditions.some((c) => B.isImageType(c.type));
    const currentTree = (opts = {}) => (S.view === "text"
      ? S.text.tree
      : B.toTree(S.root, registry, opts).tree);
    const cleanActions = () => B.actionsToTree(S.actions, registry);
    // 1.9.0: the backend says whether it can store an If false branch (migration 0156). Without it (or on a 1.8.1
    // backend, which has no `else_branch`) the page never sends the field, so nothing is silently dropped.
    const elseAvailable = () => !!(registry.else_branch && registry.else_branch.available);
    const cleanElse = () => B.actionsToTree(S.elseActions, registry);
    const excAvailable = () => !!(registry.rule_exceptions && registry.rule_exceptions.available);
    const excMax = () => (registry.rule_exceptions && registry.rule_exceptions.max) || 25;
    const elseIsNew = () => S.elseActions.some((a) => a.action && !S.loadedElse.includes(a.action));
    // 1.9.1: "Only run when". Shown only when the backend offers it (registry v2 trigger_filter, a 1.9.1 backend).
    const filterAvailable = () => !!(registry.trigger_filter && registry.trigger_filter.available);
    const filterMax = () => (registry.trigger_filter && registry.trigger_filter.max) || 3;
    const filterTypes = () => (((registry.trigger_filter || {}).types_per_event || {})[S.eventType] || []).filter((t) => B.conditionOf(registry, t));
    const cleanFilter = () => {
      const leaves = S.filter.filter((l) => l.type);
      return leaves.length ? { operator: "AND", conditions: leaves.map((l) => B.leafToTree(l, registry)) } : null;
    };
    // Everything else on a trigger that happens all the time, without Only run when: almost everyone on the server.
    const broadNoFilter = () => S.elseActions.length > 0 && filterAvailable()
      && ((registry.trigger_filter || {}).broad_events || []).includes(S.eventType) && !S.filter.some((l) => l.type);

    // Why this rule cannot be enforced yet ("" when it can).
    const logOnlyWhy = () => {
      if (LOG_ONLY_EVENTS.has(S.eventType)) return "Log only for now: Enforce is not available yet for ban, unban and kick rules.";
      if (S.actions.some((a) => a.action === LOG_ONLY_ACTION)) return "Log only for now: Enforce is not available yet for rules with the action Quarantine user.";
      if (S.elseActions.some((a) => a.action === LOG_ONLY_ACTION)) return "Log only for now: Enforce is not available yet for rules with the action Quarantine user.";
      if (elseIsNew()) return "Test mode first: new Everything else actions are saved in Test mode. Check what they would do, then make the rule active.";
      return "";
    };
    // The mode shown and saved. The choice in S.runState is kept, so it comes back when the restriction is gone.
    // A look-only page shows what is stored.
    const mode = () => (!readOnly && logOnlyWhy() ? "log_only" : S.runState);

    // ---- layout containers --------------------------------------------------------------
    const ui = {};
    const mk = (name, tag = "div", attrs = {}) => { ui[name] = el(tag, attrs); return ui[name]; };

    root.appendChild(el("p", { class: "rb2-lead", text: "New rules start as Log only." }));
    if (readOnly) root.appendChild(alertBox({ kind: "warn", icon: el("span", { text: "🔒" }), title: "Look only", message: readOnlyNote }));
    mk("premium"); root.appendChild(ui.premium);
    mk("blocked"); root.appendChild(ui.blocked);
    const notice = savedNotice;
    savedNotice = null;
    if (notice && notice.gid === guildId() && notice.id === editId && notice.reset) root.appendChild(resetNotice());
    if (notice && notice.gid === guildId() && notice.id === editId && notice.items.length) root.appendChild(warningNotice(notice.items));
    mk("saved"); root.appendChild(ui.saved);
    if (S.notes.length) root.appendChild(alertBox({ kind: "info", title: "This rule was opened in a slightly different shape", message: S.notes.join(" ") }));
    if (existing && S.legacyList) root.appendChild(alertBox({ kind: "info", title: "Old rule", message: "This rule was made in the old builder. It is shown as a group and keeps its state (" + (S.runState === "enforce" ? "Enforce" : "Log only") + ") until you change it. Saving stores it in the new form, which the old builder cannot show." }));

    // The view switch sits at the top of the rule and outside the (read-only) fieldset: looking is always allowed.
    const viewFs = el("fieldset", { class: "rb2-viewsw" });
    ui.viewWhy = el("p", { class: "rb2-hint rb2-view-why", id: "rb2-view-why", hidden: "" });
    ui.viewLive = el("p", { class: "rb2-sr", id: "rb2-view-live", role: "status" });
    root.appendChild(viewFs);
    root.appendChild(ui.viewLive);

    const fieldset = el("fieldset", { class: "rb2-fieldset", disabled: readOnly ? "" : null });
    root.appendChild(fieldset);

    // Two columns from 1024 px (the rule on the left; Reads as and the test panel on the right, sticky);
    // below that everything stacks in the order rule, Reads as, actions, test (the rb2-oN classes).
    const cols = el("div", { class: "rb2-cols" });
    const main = el("div", { class: "rb2-main" });
    const side = el("div", { class: "rb2-side", id: "rb2-side" });
    cols.append(main, side);
    fieldset.appendChild(cols);

    // Steps: the five steps use the same cards (moved, never copied, so each id exists once) plus two of their own.
    const stepsPane = el("div", { class: "rb2-steps-pane", hidden: "" });
    const stepper = el("ol", { class: "rb2-stepper", "aria-label": "Steps" });
    const stepSlot = el("div", { class: "rb2-step-slot" });
    const stepBar = el("div", { class: "rb2-stepbar" });
    stepsPane.append(stepper, stepSlot, stepBar);
    fieldset.appendChild(stepsPane);
    const bbCard = el("section", { class: "sec-card rb2-card", id: "rb2-blocks", "aria-labelledby": "rb2-h-bb" });
    const fineCard = el("section", { class: "sec-card rb2-card", id: "rb2-fine", "aria-labelledby": "rb2-h-fine" });
    const reviewCard = el("section", { class: "sec-card rb2-card", id: "rb2-review", "aria-labelledby": "rb2-h-review" });

    // 1. the rule
    const ruleCard = el("section", { class: "sec-card rb2-card rb2-o1", "aria-labelledby": "rb2-h-rule" });
    main.appendChild(ruleCard);
    mk("ruleBody"); mk("modeBox"); mk("usage"); mk("filterBox", "section", { class: "rb2-filter", id: "rb2-filter", "aria-labelledby": "rb2-filter-h" }); mk("presetBox", "div", { class: "rb2-presetbox" });

    // 2. conditions
    const ifCard = el("section", { class: "sec-card rb2-card rb2-o2", id: "rb2-if", "aria-labelledby": "rb2-h-if" });
    main.appendChild(ifCard);
    mk("meter", "p", { class: "rb2-meter" });
    mk("ifErrors");
    mk("chips", "div", { class: "rb2-chips", "data-slot": "shortcuts", hidden: "" });   // B5: a row of shortcut chips goes here
    mk("tree", "div", { class: "rb2-treebox" });
    mk("textPane");

    // Reads as (right column)
    const readsCard = el("section", { class: "sec-card rb2-card rb2-o3", "aria-labelledby": "rb2-h-reads" });
    side.appendChild(readsCard);
    mk("reads");

    // 3. actions
    const thenCard = el("section", { class: "sec-card rb2-card rb2-o4", id: "rb2-then", "aria-labelledby": "rb2-h-then" });
    main.appendChild(thenCard);
    mk("actions");

    // 4. test
    const testCard = el("section", { class: "sec-card rb2-card rb2-o5", id: "rb2-test", "aria-labelledby": "rb2-h-test" });
    side.appendChild(testCard);
    mk("testBody");

    // 5. save
    mk("summary", "div", { class: "rb2-summary", tabindex: "-1" });
    mk("saveBar", "div", { class: "rb2-savebar" });
    root.appendChild(ui.summary);
    root.appendChild(ui.saveBar);

    // 6. the list
    const listCard = el("section", { class: "sec-card rb2-card", "aria-labelledby": "rb2-h-list" });
    root.appendChild(listCard);
    // B6: Export block / Import block. The screen and its panel live in soc_blok_scherm.js; the list only hosts the toolbar and the ticks.
    const blockTools = createBlockTools({ soc, registry, canEdit, onImported: async () => {
      const r = await soc.get("/rules");
      rules = Array.isArray(r) ? r : (r && r.rules) || [];
      drawList();
    } });
    root.appendChild(blockTools.panel);

    // ---- focus helpers ----------------------------------------------------------------------
    // Which step holds the control with this key? (a save error on a condition sits on step 2, the mode on step 5, ...)
    const stepOfKey = (key) => {
      if (/^(rb2-name|rb2-event|rb2-severity|presets|undo)/.test(key)) return 0;
      if (/^mode:/.test(key) || key === "save") return 4;
      if (key === "addaction" || /^t-|^runtest/.test(key)) return key === "addaction" ? 2 : 3;
      if (S.actions.some((a) => key.startsWith(`${a.id}:`))) return 2;
      if (/^(n\d+):/.test(key) || /^(bb|more|any):/.test(key) || key === "more") return 1;
      return null;
    };
    const focusKey = (key) => {
      if (!key) return;
      let k = key;
      if (S.view === "steps") {
        k = k.replace(/^(n\d+):(field|op)$/, "$1:not");
        let target = root.querySelector(`[data-fk="${CSS.escape(k)}"]`);
        if (!target) {
          const st = stepOfKey(k);
          if (st !== null && st !== S.step) { goStep(st, false); target = root.querySelector(`[data-fk="${CSS.escape(k)}"]`); }
        }
        if (target && !target.disabled) target.focus();
        return;
      }
      const target = root.querySelector(`[data-fk="${CSS.escape(k)}"]`);
      if (target && !target.disabled) target.focus();
    };
    const activeKey = () => (document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null);

    // ---- the rule card -------------------------------------------------------------------------
    const clearFieldError = (name) => {
      if (S.fieldErrors[name]) { delete S.fieldErrors[name]; const p = root.querySelector(`[data-err="${name}"]`); if (p) p.remove(); }
    };
    const fe = (name) => (S.fieldErrors[name] || []).map((m) => m);

    function drawRuleCard() {
      clear(ruleCard);
      ruleCard.appendChild(cardHead("when",
        el("h2", { class: "rb2-h", id: "rb2-h-rule", tabindex: "-1", text: S.view === "steps" ? "When" : "Rule" }), null,
        el("span", { class: "rb2-presets" }, [
          el("button", { type: "button", class: "sec-btn", id: "rb2-presets", "data-fk": "presets", "aria-expanded": ariaBool(S.presetsOpen), "aria-controls": "rb2-preset-panel",
            "aria-disabled": readOnly ? "true" : null, onclick: () => togglePresets() }, [rbIcon("presets"), "Presets"]),
        ])));
      ruleCard.appendChild(ui.presetBox);
      drawPresetBox();
      ruleCard.appendChild(ui.usage);
      const name = el("input", { class: "sec-input", id: "rb2-name", type: "text", maxlength: "100", autocomplete: "off", placeholder: "Example: Scam image from a new account", "data-fk": "rb2-name" });
      name.value = S.name;
      name.addEventListener("input", () => { S.name = name.value; clearFieldError("name"); drawSaveBar(); });
      const ev = selectEl(registry.events.map((e) => ({ value: e.value, label: e.label })), S.eventType, { id: "rb2-event", "data-fk": "rb2-event" });
      ev.addEventListener("change", () => {
        S.eventType = ev.value; S.flow.triggerSet = true; S.nodeErrors.clear(); clearFieldError("event_type");
        S.filter = S.filter.filter((l) => !l.type || filterTypes().includes(l.type));
        drawFilter(); drawTree(); drawStepsIf(); drawActions(); drawTest(); refreshDerived();
        if (S.presetsOpen) drawPresetBox();
      });
      const sev = selectEl(SEVERITIES.map(([v, l]) => ({ value: String(v), label: l })), String(S.severity), { id: "rb2-severity", "data-fk": "rb2-severity" });
      sev.addEventListener("change", () => { S.severity = Number(sev.value); clearFieldError("severity"); });
      ruleCard.appendChild(el("div", { class: "rb2-grid3" }, [
        fieldBlock("rb2-name", "Rule name", name, { errors: fe("name"), icon: "name" }),
        fieldBlock("rb2-event", "Event", ev, { errors: fe("event_type"), icon: "clock" }),
        fieldBlock("rb2-severity", "Severity", sev, { errors: fe("severity"), icon: "severity" }),
      ]));
      drawExceptions();
      if (filterAvailable() || S.filter.length) { ruleCard.appendChild(ui.filterBox); drawFilter(); }
      if (S.view !== "steps") ruleCard.appendChild(ui.modeBox);     // in Steps the mode belongs to the Review step
      drawMode();
    }

    // ---- exceptions per rule (1.9.0, point 4) --------------------------------------------------------------------------
    // The Ignore Rules model for ONE rule: a category covers its channels, a channel its threads, a role every member
    // with it. Shown only when the backend can store them (registry v2 rule_exceptions.available, migration 0157).
    const EXC_KINDS = [{ value: "channel", label: "Channel" }, { value: "category", label: "Category" }, { value: "thread", label: "Thread" }, { value: "role", label: "Role" }];
    function excName(x) {
      const kind = x.target_type === "role" ? "role" : "channel";
      const st = directory.peek(kind);
      const item = st && st.items ? st.items.find((i) => i.id === x.ref_id) : null;
      const word = (EXC_KINDS.find((k) => k.value === x.target_type) || {}).label || x.target_type;
      return item ? `${word}: ${kind === "channel" && x.target_type !== "category" ? "#" : ""}${item.name}` : `${word}: ${x.ref_id}`;
    }
    function drawExceptions() {
      if (!excAvailable() && !S.exceptions.length) return;
      const box = el("section", { class: "rb2-exc", id: "rb2-exc", "aria-labelledby": "rb2-exc-h" });
      const more = helpToggle(opened, "skip", "Skip", ["This rule does nothing in these places or for members with these roles. A category covers its channels, a channel its threads.", "Nothing is skipped until you add something."]);
      box.append(blockHead("skip", "rb2-exc-h", "Skip", more), more.panel);
      const list = el("ul", { class: "rb2-exc-list", "aria-label": "Skipped" });
      S.exceptions.forEach((x, i) => list.appendChild(el("li", { class: "rb2-exc-item" }, [
        el("span", { text: excName(x) }),
        readOnly ? null : el("button", { type: "button", class: "sec-btn sec-btn-sm rb2-x", "data-fk": `exc:remove:${i}`, "aria-label": `Stop skipping ${excName(x)}`, text: "✕",
          onclick: () => { S.exceptions.splice(i, 1); drawRuleCard(); refreshDerived(); focusKey(S.exceptions.length ? `exc:remove:${Math.min(i, S.exceptions.length - 1)}` : "exc:kind"); } }),
      ])));
      if (S.exceptions.length) box.appendChild(list);
      if (!readOnly && excAvailable()) {
        const full = S.exceptions.length >= excMax();
        const kind = selectEl(EXC_KINDS, S.excKind, { id: "rb2-exc-kind", "data-fk": "exc:kind", "aria-label": "What to skip" });
        kind.addEventListener("change", () => { S.excKind = kind.value; S.excPick = ""; drawRuleCard(); focusKey("exc:kind"); });
        const pk = S.excKind === "role" ? "role" : "channel";
        // load the list once; redraw when it arrives (only then: a loaded list is not asked for again)
        const st = directory.peek(pk);
        if (!st || st.status === "loading") directory.load(pk).then(() => { if (root.contains(box)) { const c = box.querySelector(".rb2-pick"); if (c && !c.contains(document.activeElement)) drawRuleCard(); } });
        const picker = pickerControl({ directory, kind: pk, id: "rb2-exc-pick", fk: "exc:pick", label: `The ${S.excKind} to skip`, value: S.excPick, onPick: (v) => { S.excPick = v; } });
        const add = el("button", { type: "button", class: "sec-btn rb2-addbtn", "data-fk": "exc:add", text: "+ Skip", "aria-disabled": ariaBool(full),
          "aria-describedby": full ? "rb2-exc-full" : null,
          onclick: () => {
            if (full) return;
            const id = String(S.excPick || "").trim();
            const err = box.querySelector("#rb2-exc-err"); if (err) err.remove();
            if (!/^\d{15,22}$/.test(id)) { box.appendChild(el("p", { class: "rb2-err", id: "rb2-exc-err", role: "alert", text: `Choose a ${S.excKind} first, or paste its id.` })); focusKey("exc:pick"); return; }
            if (!S.exceptions.some((x) => x.target_type === S.excKind && x.ref_id === id)) S.exceptions.push({ target_type: S.excKind, ref_id: id });
            S.excPick = ""; drawRuleCard(); refreshDerived(); focusKey("exc:add");
          } });
        box.appendChild(el("div", { class: "rb2-exc-add" }, [kind, picker, add]));
        if (full) box.appendChild(el("p", { class: "rb2-hint rb2-limit", id: "rb2-exc-full", text: `A rule can skip at most ${excMax()} channels, categories, threads and roles.` }));
      }
      (S.fieldErrors.exceptions || []).forEach((m) => box.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
      ruleCard.appendChild(box);
    }
    // ---- "Only run when" (1.9.1) ---------------------------------------------------------------------------------------------
    // Power Automate's trigger conditions for one rule: an event that does not pass ALL of these does not exist for this
    // rule. Same condition model and the same list per trigger, minus counters, regex and pictures. One box (ui.filterBox):
    // the rule card holds it in Rows, Steps and Expression; Flow moves it into the trigger panel.
    function filterLabel(t) { return (B.conditionOf(registry, t) || {}).label || t; }
    function drawFilter() {
      const box = ui.filterBox;
      clear(box);
      const more = helpToggle(opened, "filter", "Only run when", ["Bucky ignores every event that does not pass all of these: no conditions are checked, nothing runs and nothing is counted.", "Without a filter every event is checked."]);
      box.append(blockHead("filter", "rb2-filter-h", "Only run when", more), more.panel);
      const types = filterTypes();
      const list = el("ul", { class: "rb2-filter-list", "aria-label": "Only run when" });
      S.filter.forEach((leaf, i) => {
        const cond = B.conditionOf(registry, leaf.type);
        const opts = types.map((t) => ({ value: t, label: filterLabel(t) }));
        if (leaf.type && !types.includes(leaf.type)) opts.unshift({ value: leaf.type, label: filterLabel(leaf.type) });
        const sel = selectEl(opts, leaf.type, { id: `rb2-flt-type-${i}`, "data-fk": `flt:type:${i}`, "aria-label": `Only run when, condition ${i + 1}`, disabled: readOnly ? "" : null });
        sel.addEventListener("change", () => { leaf.type = sel.value; leaf.params = {}; leaf.extra = {}; clearFieldError("trigger_filter"); drawFilter(); refreshDerived(); focusKey(`flt:type:${i}`); });
        list.appendChild(el("li", { class: "rb2-filter-item" }, [
          el("span", { class: "rb2-filter-and", "aria-hidden": "true", text: i ? "and" : "only when" }),
          sel,
          ...(cond ? cond.params.map((p) => paramControl(leaf, cond, p, null, { inline: true })) : []),
          readOnly ? null : el("button", { type: "button", class: "sec-btn sec-btn-sm rb2-x", "data-fk": `flt:remove:${i}`, "aria-label": `Remove ${filterLabel(leaf.type)} from Only run when`, text: "✕",
            onclick: () => { S.filter.splice(i, 1); clearFieldError("trigger_filter"); drawFilter(); refreshDerived(); focusKey(S.filter.length ? `flt:remove:${Math.min(i, S.filter.length - 1)}` : "flt:add"); } }),
        ]));
      });
      if (S.filter.length) box.appendChild(list);
      if (!readOnly && filterAvailable()) {
        const full = S.filter.length >= filterMax();
        const none = !types.length;
        box.appendChild(el("button", { type: "button", class: "sec-btn rb2-addbtn", "data-fk": "flt:add", text: "+ Add filter", "aria-disabled": ariaBool(full || none),
          "aria-describedby": full || none ? "rb2-filter-why" : null,
          onclick: () => {
            if (full || none) return;
            S.filter.push(B.newLeaf(types[0])); clearFieldError("trigger_filter"); drawFilter(); refreshDerived(); focusKey(`flt:type:${S.filter.length - 1}`);
          } }));
        if (full || none) box.appendChild(el("p", { class: "rb2-hint rb2-limit", id: "rb2-filter-why", text: none ? "This trigger has no conditions that can be used here." : `Only run when has at most ${filterMax()} conditions.` }));
      }
      if (broadNoFilter()) {
        box.appendChild(el("p", { class: "rb2-filter-broad", id: "rb2-filter-broad", role: "note",
          text: "Everything else runs on every event that reaches this rule and does not match, and this trigger happens all the time. Without Only run when, that is almost everyone on your server." }));
      }
      (S.fieldErrors.trigger_filter || []).forEach((m) => box.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
    }
    function drawMode() {
      clear(ui.modeBox);
      const why = logOnlyWhy();
      const value = mode();
      S.shownLock = why;
      ui.modeBox.appendChild(el("div", { class: "rb2-mode" }, [
        el("div", { class: "rb2-blockhead" }, [rbIcon("mode"), el("span", { class: "rb2-label", id: "rb2-mode-label", text: "Mode" })]),
        radioGroup({
          label: "Mode", options: why && value === "log_only" ? MODES.filter((m) => m.value === "log_only") : MODES, value, fk: "mode", disabled: readOnly,
          onChange: (v, fk) => { S.runState = v; clearFieldError("run_state"); drawMode(); drawSaveBar(); refreshDerived(); focusKey(fk); },
        }),
        el("p", { class: "rb2-hint rb2-mode-line", role: "status", text: MODE_LINE[value] + (S.loadedRunState && value !== S.loadedRunState ? " The mode changes when you save." : "") }),
        why ? el("p", { class: "rb2-hint rb2-mode-why", id: "rb2-mode-why", text: why }) : null,
        ...fe("run_state").map((m) => el("p", { class: "rb2-err", role: "alert", text: m })),
      ]));
    }
    function drawUsage() {
      clear(ui.usage); clear(ui.premium);
      if (!usage) return;
      const u = usage;
            ui.usage.appendChild(el("p", { class: "rb2-usage" }, [el("span", { class: u.at_limit ? "rb2-full" : "", text: u.unlimited ? `${u.used} rules · Unlimited` : `${u.used} / ${u.limit} rules used` })]));
      // B8, display only: the image-scanning (OCR) budget, and only while it is on. The numbers are provisional until the O0 measurement.
      if (u.ocr_enabled === true) {
        ui.usage.appendChild(el("p", { class: "rb2-usage", id: "rb2-ocr-budget", text: `Image scanning budget: ${u.ocr_used_today} of ${u.ocr_daily_budget} today (provisional)` }));
      }
      if (u.at_limit && !S.ruleId && canEdit) {
        const line = !u.boosted && verkoop                  // alleen dan is er iets dat de limiet verhoogt
          ? `You are using all ${u.limit} rules this server may hold. A Security Boost raises the cap.`
          : `This server is using all ${u.limit} of its rules. Disable or delete one to add another.`;
        ui.premium.appendChild(alertBox({ kind: verkoop ? "premium" : "warn", title: "Maximum rules reached", icon: el("span", { text: verkoop ? "★" : "⚠" }), message: el("div", {}, [el("p", { class: "sec-muted", text: line })]) }));
      }
    }

    // ---- the tree (rows) ---------------------------------------------------------------------------
    const fieldsFor = () => {
      const seen = []; const map = new Map();
      for (const t of allowedTypes()) {
        const c = B.conditionOf(registry, t); if (!c) continue;
        if (!map.has(c.field)) { map.set(c.field, []); seen.push(c.field); }
        map.get(c.field).push(c);
      }
      return { order: seen, map };
    };

    const breach = (mutate) => B.wouldBreach(S.root, registry, limits, mutate);
    const hintId = (gid) => `rb2-limit-${gid}`;

    function structural(focusFk) {
      if (S.view === "steps") { stepsChanged(focusFk); return; }
      S.nodeErrors.clear(); S.summary = [];
      drawTree(focusFk); drawSummary(); refreshDerived();
    }

    function drawMeter() {
      const tree = S.view === "text" ? (S.text.tree || { operator: "AND", conditions: [] }) : B.toTree(S.root, registry).tree;
      const s = B.stats(tree);
      const use = [`depth ${s.depth} of ${limits.max_depth}`, `${s.leaves} of ${limits.max_leaves} conditions`, `${s.regex} of ${limits.max_regex} regex`];
      if (hasImageConditions) use.push(`${s.images} of ${limits.max_images} image conditions`);
      const full = [];
      if (s.depth >= limits.max_depth) full.push("depth");
      if (s.leaves >= limits.max_leaves) full.push("conditions");
      if (s.regex >= limits.max_regex) full.push("regex");
      if (hasImageConditions && s.images >= limits.max_images) full.push("image conditions");
      clear(ui.meter);
      ui.meter.appendChild(document.createTextNode(`Limits: ${use.join(", ")}.`));
      if (full.length) ui.meter.appendChild(el("span", { class: "rb2-full", text: ` Limit reached: ${full.join(", ")}.` }));
    }

    function levelText(level) { return `level ${level} of ${limits.max_depth}`; }

    function groupView(g, level, isRoot, index) {
      const inner = level + (g.not ? 1 : 0);
      const wrap = el("div", { class: "rb2-group" + (isRoot ? " rb2-root" : ""), role: "group", "aria-label": isRoot ? "Top group" : `Group, ${levelText(inner)}`, "data-gid": g.id });
      const head = el("div", { class: "rb2-gh" });
      head.appendChild(el("span", { class: "rb2-gh-text", text: "Match" }));
      head.appendChild(radioGroup({
        label: isRoot ? "Match all or any of the conditions" : `Match all or any, ${levelText(inner)}`,
        options: [{ value: "AND", label: "ALL" }, { value: "OR", label: "ANY" }], value: g.operator, fk: `${g.id}:op`, disabled: readOnly,
        onChange: (v, fk) => { g.operator = v; structural(fk); },
      }));
      head.appendChild(el("span", { class: "rb2-gh-text", text: "of these" }));
      head.appendChild(el("span", { class: "rb2-note", text: `${levelText(inner)} · ${g.children.length} of ${limits.max_children} items` }));
      if (!isRoot) {
        const turningOn = !g.not;
        const blocked = turningOn ? breach(B.toggleNotOn(g.id)) : null;
        head.appendChild(notButton(g, blocked, "Invert this whole group (NOT)"));
        head.appendChild(el("button", {
          type: "button", class: "sec-btn sec-btn-sm rb2-x", "data-fk": `${g.id}:remove`, "aria-label": "Remove this group and everything in it", text: "Remove group",
          onclick: () => {
            const hit = B.findNode(S.root, g.id);
            hit.parent.children = hit.parent.children.filter((k) => k.id !== g.id);
            structural(`add:${hit.parent.id}`);
          },
        }));
      }
      wrap.appendChild(head);
      const errs = S.nodeErrors.get(g.id);
      if (errs) errs.node.forEach((m) => wrap.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
      if (errs && errs.fields.operator) errs.fields.operator.forEach((m) => wrap.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));

      const kids = el("div", { class: "rb2-kids" });
      g.children.forEach((k, i) => kids.appendChild(k.kind === "group" ? groupView(k, inner + 1, false, i) : leafView(k, g, i)));
      wrap.appendChild(kids);

      const addLeafBlock = breach(B.addLeafTo(g.id));
      const addGroupBlock = breach(B.addGroupTo(g.id));
      const noConditions = allowedTypes().length === 0;
      const foot = el("div", { class: "rb2-add" });
      const mkAdd = (text, key, why, handler) => el("button", {
        type: "button", class: "sec-btn rb2-addbtn", "data-fk": `${key}:${g.id}`, text, "aria-disabled": ariaBool(!!why),
        "aria-describedby": why ? hintId(g.id) : null, onclick: () => { if (!why) handler(); },
      });
      const addWhyLeaf = noConditions ? "none" : addLeafBlock;
      foot.appendChild(mkAdd("+ Condition", "add", addWhyLeaf, () => {
        const leaf = B.newLeaf(); g.children.push(leaf); structural(`${leaf.id}:field`);
      }));
      foot.appendChild(mkAdd("+ Group", "addgroup", noConditions ? "none" : addGroupBlock, () => {
        const sub = B.newGroup("AND"); const leaf = B.newLeaf(); sub.children.push(leaf); g.children.push(sub); structural(`${leaf.id}:field`);
      }));
      const reasons = [];
      if (noConditions) reasons.push("This event has no conditions to combine.");
      else {
        if (addLeafBlock) reasons.push(`No more conditions here: ${B.breachText(addLeafBlock, limits)}`);
        if (addGroupBlock && addGroupBlock !== addLeafBlock) reasons.push(`No more groups here: ${B.breachText(addGroupBlock, limits)}`);
        else if (addGroupBlock && !addLeafBlock) reasons.push(`No more groups here: ${B.breachText(addGroupBlock, limits)}`);
      }
      if (reasons.length) foot.appendChild(el("p", { class: "rb2-hint rb2-limit", id: hintId(g.id), text: reasons.join(" ") }));
      wrap.appendChild(foot);
      return wrap;
    }

    function notButton(node, blocked, label) {
      const b = el("button", {
        type: "button", class: "rb2-not", "data-fk": `${node.id}:not`, "aria-pressed": ariaBool(node.not),
        "aria-label": label, "aria-disabled": ariaBool(!!blocked), title: blocked ? B.breachText(blocked, limits) : label, text: "NOT",
        onclick: () => {
          if (blocked) { toast(B.breachText(blocked, limits), "err"); return; }
          node.not = !node.not; structural(`${node.id}:not`);
        },
      });
      return b;
    }

    function paramControl(leaf, cond, p, errs, opts = {}) {
      const id = `${leaf.id}-p-${p.name}`;
      const label = `${cond.field} ${cond.operator}: ${p.name.replace(/_/g, " ")}`;
      const value = leaf.params[p.name];
      const bad = errs && errs.fields[p.name];
      let control;
      const focusable = () => (control.matches(".rb2-pick") ? control.querySelector("[data-fk]") : control);
      const onInput = (read) => () => {
        leaf.params[p.name] = read();
        const holder = control.closest(".rb2-row, .rb2-sline");
        const e = S.nodeErrors.get(leaf.id);
        if (e && e.fields[p.name]) {
          delete e.fields[p.name];
          const box = root.querySelector(`[data-err="${leaf.id}:${p.name}"]`); if (box) box.remove();
          focusable().removeAttribute("aria-invalid");
        }
        if (holder) markHalf(holder, leaf);
        refreshDerived();
      };
      if (p.type === "bool") {
        control = el("input", { type: "checkbox", id, "data-fk": `${leaf.id}:p:${p.name}`, class: "rb2-check" });
        control.checked = value === true;
        control.addEventListener("change", onInput(() => control.checked));
        return el("div", { class: "rb2-param rb2-param-bool" }, [control, el("label", { for: id, text: p.name.replace(/_/g, " ") })]);
      }
      if (p.type === "role_id" || p.type === "channel_id") {
        control = pickerControl({ directory, kind: p.type === "role_id" ? "role" : "channel", id, fk: `${leaf.id}:p:${p.name}`, label, value,
          onPick: (v) => onInput(() => v)() });
      } else if (p.type === "select") {
        control = selectEl((p.options || []).map((o) => ({ value: o, label: o })), value || p.default || p.options[0], { id, "data-fk": `${leaf.id}:p:${p.name}`, "aria-label": label });
        if (!value) leaf.params[p.name] = control.value;
        control.addEventListener("change", onInput(() => control.value));
      } else {
        const attrs = { class: "sec-input" + (p.type === "pattern" ? " rb2-mono" : ""), id, type: p.type === "number" ? "number" : "text",
          placeholder: p.placeholder || "", "data-fk": `${leaf.id}:p:${p.name}`, "aria-label": label, autocomplete: "off", spellcheck: "false" };
        if (p.type === "number") { attrs.inputmode = "numeric"; if (p.min !== undefined) attrs.min = String(p.min); if (p.max !== undefined) attrs.max = String(p.max); }
        control = el("input", attrs);
        control.value = value || "";
        control.addEventListener("input", onInput(() => control.value));
      }
      if (bad) { focusable().setAttribute("aria-invalid", "true"); focusable().setAttribute("aria-describedby", `${leaf.id}-err-${p.name}`); }
      const multi = cond.params.length > 1;
      return el("div", { class: "rb2-param" + (opts.inline ? ` rb2-inline rb2-in-${p.type}` : (p.type === "pattern" ? " rb2-param-wide" : "")) }, [
        el("label", { class: multi && !opts.inline ? "rb2-sublabel" : "rb2-sr", for: id, text: p.name.replace(/_/g, " ") }),
        control,
        ...(bad || []).map((m) => el("p", { class: "rb2-err", role: "alert", id: `${leaf.id}-err-${p.name}`, "data-err": `${leaf.id}:${p.name}`, text: m })),
      ]);
    }

    // A half-made row: a warning border, a readable line that says what is missing, and aria-invalid on that control.
    // A row nothing was chosen in yet only counts after a Save.
    function markHalf(row, leaf) {
      const missing = B.missingParts(leaf, registry);
      const half = missing.length > 0 && (S.saveTried || !B.isUntouched(leaf));
      const hintFor = `${leaf.id}-half`;
      row.classList.toggle("rb2-half", half);
      row.querySelectorAll("[data-miss]").forEach((c) => {
        c.removeAttribute("data-miss"); c.removeAttribute("aria-invalid");
        if (c.getAttribute("aria-describedby") === hintFor) c.removeAttribute("aria-describedby");
      });
      let hint = row.querySelector(".rb2-halfhint");
      if (!missing.length) { if (hint) hint.remove(); return; }
      if (!hint) { hint = el("p", { class: "rb2-halfhint", id: hintFor }); (row.querySelector(".rb2-c-val") || row).appendChild(hint); }
      hint.classList.toggle("rb2-halfhint-on", half);
      const words = B.missingWords(missing);
      hint.textContent = half ? `Incomplete: ${words}.` : words;
      if (!half) return;
      for (const m of missing) {
        const c = row.querySelector(`[data-fk="${leaf.id}:${m.part}"]`);
        if (!c) continue;
        c.setAttribute("data-miss", ""); c.setAttribute("aria-invalid", "true");
        if (!c.getAttribute("aria-describedby")) c.setAttribute("aria-describedby", hintFor);
      }
    }

    // The operators of a field as an open list, right after the field was chosen. The select next to it stays for later.
    function openOpMenu(lid) {
      const sel = root.querySelector(`[data-fk="${CSS.escape(`${lid}:op`)}"]`);
      if (!sel || sel.tagName !== "SELECT" || sel.matches(":disabled")) return;
      const menu = el("div", { class: "rb2-opmenu", role: "listbox", "aria-label": "Choose an operator" });
      const close = (refocus) => { document.removeEventListener("pointerdown", outside, true); menu.remove(); if (refocus && sel.isConnected) sel.focus(); };
      const outside = (e) => { if (!menu.contains(e.target)) close(false); };
      const items = [...sel.options].filter((o) => o.value).map((o) => el("button", {
        type: "button", role: "option", class: "rb2-opitem", tabindex: "-1", "data-value": o.value, text: o.textContent,
        "aria-selected": "false", "aria-disabled": o.disabled ? "true" : null,
        onclick: () => { if (o.disabled) return; close(false); sel.value = o.value; sel.dispatchEvent(new Event("change")); },
      }));
      menu.append(...items);
      menu.addEventListener("keydown", (e) => {
        const i = items.indexOf(document.activeElement);
        let j = null;
        if (e.key === "ArrowDown") j = (i + 1) % items.length;
        else if (e.key === "ArrowUp") j = (i - 1 + items.length) % items.length;
        else if (e.key === "Home") j = 0; else if (e.key === "End") j = items.length - 1;
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); return; }
        else if (e.key === "Tab") { close(true); return; }
        if (j === null) return;
        e.preventDefault(); items[j].focus();
      });
      menu.addEventListener("focusout", (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(false); });
      document.addEventListener("pointerdown", outside, true);
      sel.parentElement.appendChild(menu);
      const first = items.find((b) => b.getAttribute("aria-disabled") !== "true");
      if (first) first.focus();
    }

    function leafView(leaf, parent, index) {
      const errs = S.nodeErrors.get(leaf.id);
      const cond = B.conditionOf(registry, leaf.type);
      const { order, map } = fieldsFor();
      const row = el("div", { class: "rb2-row" + (errs ? " rb2-row-bad" : ""), role: "group", "aria-label": `Condition ${index + 1}`, "data-lid": leaf.id });
      const turningOn = !leaf.not;
      row.appendChild(el("div", { class: "rb2-c-not" }, [notButton(leaf, turningOn ? breach(B.toggleNotOn(leaf.id)) : null, "Invert this condition (NOT)")]));

      if (leaf.legacy) {
        row.appendChild(el("div", { class: "rb2-c-legacy" }, [
          el("p", { class: "rb2-legacy-title", text: `Not editable here: ${leaf.type || "unknown condition"}` }),
          el("code", { class: "rb2-mono rb2-code", text: JSON.stringify(leaf.legacy) }),
          el("p", { class: "rb2-hint", text: "This old condition is not part of the new builder. Remove it, or keep it and the backend will tell you what it needs." }),
        ]));
      } else {
        const pickedField = cond ? cond.field : (leaf.pickedField || "");
        const typeOk = !leaf.type || allowedTypes().includes(leaf.type);
        const fieldOptions = [{ value: "", label: "Choose a field…" }, ...order.map((f) => ({ value: f, label: f }))];
        if (cond && !order.includes(cond.field)) fieldOptions.push({ value: cond.field, label: `${cond.field} (not for this event)` });
        const field = selectEl(fieldOptions, pickedField, { class: "sec-select", id: `${leaf.id}-field`, "data-fk": `${leaf.id}:field`, "aria-label": `Condition ${index + 1}, field` });
        // Arrow keys and letters on a CLOSED select choose at once; then the operator list must not steal the focus.
        let browsing = false;
        field.addEventListener("pointerdown", () => { browsing = false; });
        field.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !leaf.type && leaf.pickedField) { e.preventDefault(); openOpMenu(leaf.id); return; }
          if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" || (e.key.length === 1 && e.key !== " "))) browsing = true;
        });
        field.addEventListener("change", () => {
          const byKeys = browsing;
          leaf.pickedField = field.value; leaf.type = ""; leaf.params = {};
          const conds = map.get(field.value) || [];
          if (conds.length === 1) { leaf.type = conds[0].type; setDefaults(leaf); }
          structural(`${leaf.id}:field`);
          if (conds.length > 1 && !byKeys) openOpMenu(leaf.id);
        });
        row.appendChild(el("div", { class: "rb2-c-field" }, [field]));

        const conds = map.get(pickedField) || (cond ? [cond] : []);
        const opOptions = [{ value: "", label: pickedField ? "Choose an operator…" : "Choose a field first" }];
        for (const c of conds) {
          const would = c.type !== leaf.type ? breach(B.setTypeOn(leaf.id, c.type)) : null;
          opOptions.push({ value: c.type, label: c.operator + (would ? " (limit reached)" : ""), disabled: !!would });
        }
        if (cond && !conds.includes(cond)) opOptions.push({ value: cond.type, label: cond.operator });
        // A field with one operator has nothing to choose: the operator is there as text.
        let op;
        if (conds.length === 1 && conds[0].type === leaf.type) {
          op = el("span", { class: "rb2-optext", id: `${leaf.id}-op`, "data-fk": `${leaf.id}:op`, tabindex: "-1", text: conds[0].operator });
        } else {
          op = selectEl(opOptions, leaf.type, { class: "sec-select", id: `${leaf.id}-op`, "data-fk": `${leaf.id}:op`, "aria-label": `Condition ${index + 1}, operator`, disabled: pickedField ? null : "" });
          op.addEventListener("change", () => { leaf.type = op.value; leaf.params = {}; setDefaults(leaf); structural(`${leaf.id}:op`); });
        }
        row.appendChild(el("div", { class: "rb2-c-op" }, [op]));

        const val = el("div", { class: "rb2-c-val" });
        if (cond) {
          if (!cond.params.length) val.appendChild(el("span", { class: "rb2-none", text: "no value needed" }));
          cond.params.forEach((p) => val.appendChild(paramControl(leaf, cond, p, errs)));
          if (Object.keys(leaf.extra).length) val.appendChild(el("p", { class: "rb2-err", text: `Unknown field${Object.keys(leaf.extra).length > 1 ? "s" : ""}: ${Object.keys(leaf.extra).join(", ")}` }));
        }
        row.appendChild(val);
        if (!typeOk) row.appendChild(el("p", { class: "rb2-err rb2-c-full", text: "This condition is not available for the chosen event. Pick another or change the event." }));
      }

      const info = cond ? el("button", {
        type: "button", class: "sec-btn sec-btn-sm rb2-info", "data-fk": `${leaf.id}:info`, "aria-label": "What does this condition do?",
        "aria-expanded": ariaBool(readOnly || S.openInfo.has(leaf.id)), "aria-controls": `${leaf.id}-explain`, text: "i",
        onclick: () => { S.openInfo.has(leaf.id) ? S.openInfo.delete(leaf.id) : S.openInfo.add(leaf.id); drawTree(`${leaf.id}:info`); },
      }) : null;
      row.appendChild(el("div", { class: "rb2-c-ctl" }, [info, el("button", {
        type: "button", class: "sec-btn sec-btn-sm rb2-x", "data-fk": `${leaf.id}:remove`, "aria-label": `Remove condition ${index + 1}`, text: "✕",
        onclick: () => { parent.children = parent.children.filter((k) => k.id !== leaf.id); structural(`add:${parent.id}`); },
      })]));
      if (cond && (readOnly || S.openInfo.has(leaf.id))) row.appendChild(el("p", { class: "rb2-explain rb2-c-full", id: `${leaf.id}-explain`, text: cond.explain }));
      if (errs) errs.node.forEach((m) => row.appendChild(el("p", { class: "rb2-err rb2-c-full", role: "alert", text: m })));
      if (errs && errs.fields.type) errs.fields.type.forEach((m) => row.appendChild(el("p", { class: "rb2-err rb2-c-full", role: "alert", text: m })));
      markHalf(row, leaf);
      return row;
    }

    function setDefaults(leaf) {
      const c = B.conditionOf(registry, leaf.type);
      if (!c) return;
      for (const p of c.params) leaf.params[p.name] = p.type === "bool" ? false : (p.type === "select" ? (p.default || p.options[0]) : "");
    }

    function drawTree(fk) {
      const key = fk || activeKey();
      drawMeter();
      clear(ui.tree);
      if (S.view !== "rows" && S.view !== "flow") { ui.tree.hidden = true; return; }
      ui.tree.hidden = false;
      const noConditions = allowedTypes().length === 0;
      if (noConditions) ui.tree.appendChild(alertBox({ kind: "info", title: "No conditions for this event", message: "Conditions can only be combined for events that carry something to look at (messages, joins, role updates, reactions). Pick another event." }));
      else if (!S.root.children.length) ui.tree.appendChild(el("div", { class: "rb2-empty" }, [
        el("p", { class: "rb2-empty-title", text: "No conditions yet" }),
      ]));
      ui.tree.appendChild(groupView(S.root, 1, true, 0));
      focusKey(key);
    }

    // ---- reads as ---------------------------------------------------------------------------------------
    function drawReads() {
      clear(ui.reads);
      const more = helpToggle(opened, "reads", "Reads as", ["This is written from the rule itself, so it always says what Bucky will do."]);
      ui.reads.append(cardHead("reads", el("h2", { class: "rb2-h", id: "rb2-h-reads", text: "Reads as" }), more), more.panel);
      const tree = currentTree({ skipBlank: true });
      const text = B.readsAs({ tree, registry, eventType: S.eventType, runState: mode(), actions: cleanActions() });
      ui.reads.appendChild(el("p", { class: "rb2-reads", id: "rb2-reads", "aria-labelledby": "rb2-h-reads", text }));
      const parts = B.readsList({ tree, registry, actions: cleanActions() });
      const items = (nodes) => el("ul", {}, nodes.map((n) => el("li", {}, [el("span", { text: n.text }), n.children ? items(n.children) : null])));
      const section = (title, nodes, none) => [el("p", { class: "rb2-rl-title", text: title }), nodes.length ? items(nodes) : el("p", { class: "rb2-note", text: none })];
      ui.reads.appendChild(el("div", { class: "rb2-readslist", id: "rb2-reads-list", role: "group", "aria-label": "The rule line by line" }, [
        ...section("If", parts.conditions, "No condition yet."),
        ...section("Then", parts.actions.map((t) => ({ text: t })), "No action yet."),
      ]));
    }

    // ---- the flow view (1.8.0, D2): see ./soc_flow_scherm.js -------------------------------------------------------
    let flowScreen = null;
    function drawFlow(full = false) {
      if (!flowScreen) return;
      if (S.view !== "flow") { flowScreen.hide(); flowScreen.pane.hidden = true; return; }
      flowScreen.pane.hidden = false;
      if (full) flowScreen.draw(); else { flowScreen.drawCanvas(); flowScreen.drawBar(); }
    }

    // ---- the text view (Expression) -----------------------------------------------------------------------------
    const T = S.text;
    function conditionHelp() {
      const rows = allowedTypes().map((t) => {
        const c = B.conditionOf(registry, t); if (!c) return null;
        const args = c.params.length ? `(${c.params.map((p) => `${p.name}=${p.type === "number" ? "5" : p.type === "bool" ? "true" : p.type === "keywords" || p.type === "permissions" ? "[\"a\",\"b\"]" : "\"…\""}`).join(", ")})` : "";
        return el("li", {}, [el("code", { class: "rb2-mono", text: t + args }), ` ${c.field} ${c.operator}`]);
      }).filter(Boolean);
      return el("details", { class: "rb2-details" }, [
        el("summary", { text: "How to write an expression" }),
        el("p", { class: "rb2-hint", text: "Join conditions with AND and OR, turn one around with NOT, and group with parentheses. NOT binds first, then AND, then OR. Values are numbers, true/false, \"text\" in double quotes, or lists like [\"a\",\"b\"]. Start typing a condition name for suggestions." }),
        el("ul", { class: "rb2-help-list" }, rows),
      ]);
    }
    let drawGutter = () => {};
    let paintLayer = () => {};
    function errBox(count, children) {
      return el("div", { class: "rb2-errbox", role: "alert" }, [el("strong", { text: `${count} problem${count === 1 ? "" : "s"}` }), ...children]);
    }
    const hintOf = (e) => { const h = e && (e.hint || e.suggestion || e.did_you_mean); return h ? el("span", { class: "rb2-didyou", text: ` Did you mean “${h}”?` }) : null; };
    function caretText(sx) {
      const nl = String.fromCharCode(10);
      const lineText = (String(T.value).split(nl)[sx.line - 1] || "").replace(/\s/g, " ");
      return lineText + nl + " ".repeat(Math.max(0, sx.column - 1)) + "^";
    }
    function drawTextStatus() {
      const box = root.querySelector("#rb2-text-status");
      if (!box) return;
      clear(box);
      const area = root.querySelector("#rb2-expression");
      if (area) area.setAttribute("aria-invalid", ["syntax", "invalid"].includes(T.status) ? "true" : "false");
      const fmt = root.querySelector("#rb2-format");
      if (fmt) fmt.setAttribute("aria-disabled", T.status === "ok" ? "false" : "true");
      drawGutter(); paintLayer();
      if (T.status === "pending") box.appendChild(el("p", { class: "rb2-hint", text: "Checking…" }));
      else if (T.status === "empty") box.appendChild(el("p", { class: "rb2-hint", text: "Type an expression, for example: contains_link AND NOT user_is_bot" }));
      else if (T.status === "failed") box.appendChild(errBox(1, [el("p", { class: "rb2-err", text: T.message })]));
      else if (T.status === "ok") {
        const s = B.stats(T.tree);
        box.appendChild(el("p", { class: "rb2-ok", text: `✓ Valid: ${s.leaves} condition${s.leaves === 1 ? "" : "s"}, ${s.depth} level${s.depth === 1 ? "" : "s"} deep.` }));
        if (T.notes.length) box.appendChild(alertBox({ kind: "warn", title: "The rows cannot show this exactly", message: T.notes.join(" ") }));
      } else if (T.status === "syntax") {
        const sx = T.syntax;
        box.appendChild(errBox(1, [
          el("p", { class: "rb2-err", text: `Line ${sx.line}, column ${sx.column}: ${sx.message}` }),
          el("pre", { class: "rb2-caret rb2-mono", "aria-hidden": "true", text: caretText(sx) }),
          el("button", { type: "button", class: "sec-btn sec-btn-sm", text: "Go to the error", onclick: () => {
            if (area) { area.focus(); area.setSelectionRange(sx.offset, Math.min(String(T.value).length, sx.offset + 1)); }
          } }),
        ]));
      } else if (T.status === "invalid") {
        const ul = el("ul", { class: "rb2-errlist" });
        T.errors.forEach((e) => {
          const at = e.place ? TX.lineColumn(T.value, e.place.start) : null;
          ul.appendChild(el("li", { class: "rb2-err" }, [at ? `Line ${at.line}, column ${at.column}: ` : `${B.pathToWords(e.path)}: `, e.message, hintOf(e)]));
        });
        box.appendChild(errBox(T.errors.length, [ul]));
      }
    }
    // where in the text does the error sit? (the wavy underline in the colour layer, and its line in the gutter)
    function syntaxMark(sx) {
      const text = String(T.value);
      const tok = TX.tokenize(text).find((t) => sx.offset >= t.start && sx.offset < t.end && t.kind !== "ws");
      if (tok) return { start: tok.start, end: tok.end };
      return sx.offset < text.length ? { start: sx.offset, end: sx.offset + 1 } : null;
    }
    async function runParse() {
      const seq = ++T.seq;
      if (!String(T.value).trim()) { T.status = "empty"; T.tree = null; T.rawTree = null; T.marks = []; T.notes = []; drawTextStatus(); refreshDerived(); return; }
      T.status = "pending"; drawTextStatus();
      const sent = T.value;
      try {
        const r = await soc.post("/rules/parse", { expression: sent, event_type: S.eventType });
        if (seq !== T.seq) return;
        T.marks = []; T.rawTree = null;
        if (r && r.ok) {
          T.status = "ok"; T.tree = r.tree; T.rawTree = r.tree; T.syntax = null; T.errors = []; T.notes = B.fromTree(r.tree, registry).notes;
          if (T.pasted && sent === T.value) {                                // a valid paste is laid out; an invalid one stays as pasted
            T.pasted = false;
            const laid = TX.layoutExpression(sent);
            const area = root.querySelector("#rb2-expression");
            if (area && laid !== sent && area.value === sent) { T.value = laid; area.value = laid; area.setSelectionRange(laid.length, laid.length); }
          }
        }
        else if (r && r.syntax_error) { T.status = "syntax"; T.syntax = r.syntax_error; T.tree = null; const m = syntaxMark(r.syntax_error); T.marks = m ? [m] : []; }
        else {
          T.status = "invalid"; T.tree = null; T.rawTree = (r && r.tree) || null;
          T.errors = ((r && r.errors) || [{ path: "conditions", message: (r && r.error) || "The expression is not valid." }]).map((e) => ({ ...e, place: TX.placeOfError(sent, T.rawTree, e.path) }));
          T.marks = T.errors.map((e) => e.place).filter(Boolean);
        }
      } catch (err) {
        if (seq !== T.seq) return;
        T.status = "failed"; T.tree = null; T.marks = []; T.message = err.message || "The expression could not be checked.";
      }
      drawTextStatus(); refreshDerived();
    }
    const parseSoon = debounce(runParse, 450);

    async function formatText() {
      if (T.status !== "ok") return;
      try {
        const r = await soc.post("/rules/format", { conditions: T.tree });
        T.value = TX.layoutExpression(r.expression || T.value);    // the backend gives one line; lay it out over lines, indented per group
        T.marks = [];
        const area = root.querySelector("#rb2-expression");
        if (area) area.value = T.value;
        drawGutter(); paintLayer(); focusKey("expression");
      } catch (err) { toast(err.message || "The expression could not be formatted.", "err"); }
    }

    // The colour layer lives BEHIND the real textarea and is aria-hidden. It is switched off (the textarea then shows
    // its own text) when the browser forces colours, or cannot hide the textarea's text while keeping its caret.
    const forcedColors = window.matchMedia ? window.matchMedia("(forced-colors: active)") : null;
    const layerOk = () => !!(window.CSS && CSS.supports && CSS.supports("caret-color", "auto")) && !(forcedColors && forcedColors.matches);
    let forcedHandler = null;

    // Suggestions (a combobox on the textarea): names from registry v2 only.
    function suggestionsAt(text, pos) {
      const before = text.slice(0, pos);
      const m = before.match(/[A-Za-z_][A-Za-z0-9_]*$/);
      const prefix = m ? m[0] : "";
      const start = pos - prefix.length;
      const line = before.slice(before.lastIndexOf("\n") + 1);
      if ((line.match(/(?<!\\)"/g) || []).length % 2 === 1) return null;                   // inside a text in quotes
      // what stands before the word? walk the pieces before it and keep a stack of brackets
      const toks = TX.tokenize(text.slice(0, start)).filter((t) => t.kind !== "ws");
      const stack = [];
      toks.forEach((t, i) => {
        const ch = text[t.start];
        if (t.kind !== "br") return;
        if (ch === "(") { const prev = toks[i - 1]; stack.push({ call: prev && prev.kind === "fn" ? text.slice(prev.start, prev.end) : null }); }
        else if (ch === ")") { if (stack.length && stack[stack.length - 1].call !== undefined) stack.pop(); }
        else if (ch === "[") stack.push({ list: true });
        else if (ch === "]") stack.pop();
      });
      const last = toks[toks.length - 1];
      const lastCh = last ? text[last.start] : "";
      const top = stack[stack.length - 1];
      let kind; let items;
      if (top && top.list) return null;
      if (top && top.call) {
        if (!(last && (lastCh === "(" || lastCh === ","))) return null;                     // a value position: nothing to suggest
        const cond = B.conditionOf(registry, top.call);
        if (!cond) return null;
        kind = "field";
        items = cond.params.map((p) => ({ value: `${p.name}=`, label: p.name, detail: p.type === "bool" ? "true or false" : p.type }));
      } else if (!last || last.kind === "kw" || (last.kind === "br" && lastCh === "(")) {
        kind = "condition";
        items = allowedTypes().map((t) => { const c = B.conditionOf(registry, t); return c ? { value: c.params.length ? `${t}(` : t, label: t, detail: `${c.field} ${c.operator}` } : null; }).filter(Boolean);
        if (last && last.kind === "kw") { /* after AND/OR/NOT a condition follows */ }
      } else if (last && (last.kind === "fn" || (last.kind === "br" && lastCh === ")"))) {
        kind = "keyword";
        items = ["AND", "OR"].map((k) => ({ value: k + " ", label: k, detail: "join two conditions" }));
      } else return null;
      const q = prefix.toLowerCase();
      const hits = items.filter((i) => i.label.toLowerCase().startsWith(q))
        .concat(items.filter((i) => !i.label.toLowerCase().startsWith(q) && q && i.label.toLowerCase().includes(q)));
      // a suggestion that would change nothing (the whole name is already typed) is not offered: Enter then types a newline
      const useful = hits.filter((i) => i.value.trimEnd() !== prefix);
      return { kind, start, prefix, items: useful.slice(0, 8) };
    }

    function drawTextPane() {
      clear(ui.textPane);
      ui.textPane.hidden = S.view !== "text";
      if (forcedHandler && forcedColors) { forcedColors.removeEventListener("change", forcedHandler); forcedHandler = null; }
      drawGutter = () => {}; paintLayer = () => {};
      if (S.view !== "text") return;
      const area = el("textarea", { class: "rb2-code rb2-mono", id: "rb2-expression", rows: "6", wrap: "soft", spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", inputmode: "text", enterkeyhint: "enter",
        role: "combobox", "aria-autocomplete": "list", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-controls": "rb2-ac",
        "aria-describedby": "rb2-text-status", "aria-label": "Rule expression (several lines)", "data-fk": "expression" });
      area.value = T.value;
      const gut = el("div", { class: "rb2-gut rb2-mono", "aria-hidden": "true" });
      const layerIn = el("div", { class: "rb2-layer-in" });                   // the coloured text; it is moved with a transform, so it follows the textarea scroll without lag
      const layer = el("div", { class: "rb2-layer", "aria-hidden": "true" }, [layerIn]);
      const list = el("ul", { class: "rb2-ac", id: "rb2-ac", role: "listbox", "aria-label": "Suggestions", hidden: "" });
      const count = el("p", { class: "rb2-sr", id: "rb2-ac-count", role: "status" });
      const ed = el("div", { class: "rb2-ed" }, [gut, el("div", { class: "rb2-codebox" }, [layer, area])]);
      // The layer, the line numbers and the height of the field are all worked out from ONE measurement: the layer wraps
      // exactly like the textarea (same font, padding and wrapping), so each logical line's height says how many numbers
      // rows it takes. The field grows with the text (at least 6 lines, at most 60% of the window) and then scrolls.
      const LINE = 20; const PAD = 12;
      const paint = () => {
        const on = layerOk();
        ed.classList.toggle("rb2-layered", on);
        const lines = [document.createElement("div")]; lines[0].className = "rb2-ll";
        for (const p of TX.pieces(T.value, T.marks)) {
          p.text.split("\n").forEach((part, k) => {
            if (k > 0) { const d = document.createElement("div"); d.className = "rb2-ll"; lines.push(d); }
            if (!part) return;
            const span = document.createElement("span");
            span.className = `rb2-t-${p.kind}${p.bad ? " rb2-t-bad" : ""}`;
            span.textContent = part;                                       // text, never markup
            lines[lines.length - 1].appendChild(span);
          });
        }
        layerIn.replaceChildren(...lines);
        fit();
        const bad = new Set((T.status === "syntax" && T.syntax ? [T.syntax.line] : []).concat((T.marks || []).map((m) => TX.lineColumn(T.value, m.start).line)));
        gut.replaceChildren(...lines.map((ln, i) => {
          const h = Math.max(LINE, Math.round(ln.getBoundingClientRect().height));
          const g = el("div", { class: "rb2-gl" + (bad.has(i + 1) ? " rb2-gl-bad" : ""), text: String(i + 1) });
          g.style.height = `${h}px`;
          return g;
        }));
        syncLayer();
      };
      // grow the field to its text; a scrollbar takes width from the textarea, so the layer gives up the same width
      function fit() {
        const max = Math.max(6 * LINE + 2 * PAD, Math.round(window.innerHeight * 0.6));
        const min = 6 * LINE + 2 * PAD;
        for (let pass = 0; pass < 2; pass++) {
          layer.style.right = `${Math.max(0, area.offsetWidth - area.clientWidth)}px`;
          area.style.height = "auto";
          const want = Math.min(max, Math.max(min, layerIn.getBoundingClientRect().height + 2 * PAD));
          area.style.height = `${Math.ceil(want)}px`;
        }
      }
      drawGutter = () => {};
      paintLayer = paint;
      function syncLayer() { layerIn.style.transform = `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`; gut.scrollTop = area.scrollTop; }
      if (forcedColors) { forcedHandler = () => paintLayer(); forcedColors.addEventListener("change", forcedHandler); }

      // ---- the combobox
      const ac = { items: [], idx: -1, open: false, start: 0, nav: false };
      const closeAc = () => { ac.open = false; ac.idx = -1; ac.nav = false; list.hidden = true; list.replaceChildren(); area.setAttribute("aria-expanded", "false"); area.removeAttribute("aria-activedescendant"); count.textContent = ""; };
      const markIdx = () => {
        [...list.children].forEach((li, i) => li.setAttribute("aria-selected", ariaBool(i === ac.idx)));
        if (ac.idx >= 0) { area.setAttribute("aria-activedescendant", `rb2-ac-o${ac.idx}`); const li = list.children[ac.idx]; if (li && li.scrollIntoView) li.scrollIntoView({ block: "nearest" }); }
      };
      const openAc = (res) => {
        if (!res || !res.items.length) { closeAc(); return; }
        ac.items = res.items; ac.start = res.start; ac.idx = 0; ac.open = true; ac.nav = false;
        list.replaceChildren(...res.items.map((it, i) => {
          const li = el("li", { role: "option", id: `rb2-ac-o${i}`, "aria-selected": "false" }, [el("span", { class: "rb2-ac-name rb2-mono", text: it.label }), el("small", { text: it.detail })]);
          li.addEventListener("mousedown", (e) => { e.preventDefault(); accept(i); });
          return li;
        }));
        list.hidden = false; area.setAttribute("aria-expanded", "true"); markIdx();
        count.textContent = `${res.items.length} suggestion${res.items.length === 1 ? "" : "s"}. Tab takes the first one, or use the up and down arrow keys and Enter. Escape closes the list. Enter alone starts a new line.`;
      };
      const update = (force) => {
        if (area.selectionStart !== area.selectionEnd) { closeAc(); return; }
        const res = suggestionsAt(area.value, area.selectionStart);
        if (!res || (!res.prefix && !force)) { closeAc(); return; }
        openAc(res);
      };
      function accept(i) {
        const it = ac.items[i]; if (!it) return;
        const pos = area.selectionStart;
        area.value = area.value.slice(0, ac.start) + it.value + area.value.slice(pos);
        const caret = ac.start + it.value.length;
        area.setSelectionRange(caret, caret);
        closeAc();
        area.dispatchEvent(new Event("input", { bubbles: true }));
        area.focus();
      }
      area.addEventListener("keydown", (e) => {
        if (ac.open) {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); ac.idx = (ac.idx + (e.key === "ArrowDown" ? 1 : -1) + ac.items.length) % ac.items.length; ac.nav = true; markIdx(); return; }
          // Tab takes the highlighted suggestion; Enter only does so once you chose one with the arrow keys, otherwise Enter is a new line
          if (e.key === "Tab" || (e.key === "Enter" && ac.nav)) { if (ac.idx >= 0) { e.preventDefault(); accept(ac.idx); return; } }
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAc(); return; }
        } else if (e.key === " " && e.ctrlKey) { e.preventDefault(); update(true); }
      });
      area.addEventListener("keyup", (e) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) update(false); });
      area.addEventListener("click", () => closeAc());
      area.addEventListener("blur", () => closeAc());
      area.addEventListener("scroll", () => { gut.scrollTop = area.scrollTop; syncLayer(); }, { passive: true });
      // iOS Safari scrolls a textarea with momentum and fires "scroll" late: keep the layer in step while a finger is on it
      let raf = 0; const follow = () => { gut.scrollTop = area.scrollTop; syncLayer(); raf = requestAnimationFrame(follow); };
      area.addEventListener("touchstart", () => { if (!raf) raf = requestAnimationFrame(follow); }, { passive: true });
      area.addEventListener("touchend", () => { setTimeout(() => { cancelAnimationFrame(raf); raf = 0; }, 900); }, { passive: true });
      // a new width wraps the lines differently: measure again (only the width is watched, so growing the field cannot loop)
      if (window.ResizeObserver) {
        let lastW = 0;
        const ro = new ResizeObserver(() => { const w = Math.round(area.getBoundingClientRect().width); if (w && w !== lastW) { lastW = w; paint(); } });
        ro.observe(area);
      }
      area.addEventListener("input", (e) => {
        T.pasted = !!(e && e.inputType === "insertFromPaste");           // typing never re-lays the text out (the caret would jump); a valid paste may
        T.seq++;                                                          // an answer for older text is dropped
        T.value = area.value; T.status = String(area.value).trim() ? "pending" : "empty"; T.tree = null; T.marks = [];
        drawTextStatus(); refreshDerived(); parseSoon(); update(false);
      });
      ui.textPane.appendChild(el("div", { class: "rb2-edwrap" }, [ed, list]));     // the list floats over what is below, so closing it moves nothing
      ui.textPane.appendChild(count);
      ui.textPane.appendChild(el("div", { id: "rb2-text-status", class: "rb2-text-status", "aria-live": "polite" }));
      ui.textPane.appendChild(el("div", { class: "rb2-add" }, [
        el("button", { type: "button", class: "sec-btn", id: "rb2-format", "data-fk": "format", text: "Format", "aria-disabled": "true", "aria-describedby": "rb2-text-status", onclick: () => formatText() }),
        el("button", { type: "button", class: "sec-btn", id: "rb2-switch-back", "data-fk": "switchback", text: "Show as rows", onclick: () => setView("rows", { heading: true }) }),
      ]));
      ui.textPane.appendChild(conditionHelp());
      drawTextStatus();
    }

    // ---- switching views ------------------------------------------------------------------------------------------
    // The view you leave writes the tree back, the view you open reads it. Rows and Steps share the model `S.root`
    // (nothing to copy); the text view holds the parsed tree while you type and hands it over when you leave.
    const announce = (msg) => { ui.viewLive.textContent = ""; window.setTimeout(() => { ui.viewLive.textContent = msg; }, 30); };
    const canText = canEdit && !builtIn;
    function fitNow() {
      if (S.view === "text") {
        if (T.status === "empty") return { ok: true };
        if (T.status === "ok") return SP.pastInStappen(T.tree, registry);
        return { ok: false, reason: "The expression has problems. Fix it first, then Steps can show it." };
      }
      return SP.pastInStappen(B.toTree(S.root, registry).tree, registry);
    }
    function drawViewSwitch() {
      clear(viewFs);
      viewFs.appendChild(el("legend", { class: "rb2-label", id: "rb2-view-legend", text: "View" }));
      const seg = el("div", { class: "rb2-seg", role: "radiogroup", "aria-labelledby": "rb2-view-legend" });
      const btns = VIEWS.map((v) => el("button", { type: "button", class: "rb2-seg-btn", role: "radio", id: `rb2-view-${v.value}`, "data-fk": `view:${v.value}`, text: v.label }));
      btns.forEach((b, i) => {
        const v = VIEWS[i].value;
        b.addEventListener("click", () => { if (b.getAttribute("aria-disabled") === "true") { b.focus(); return; } setView(v, { heading: true }); });
        b.addEventListener("keydown", (e) => {
          let j = null;
          if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % VIEWS.length;
          else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + VIEWS.length) % VIEWS.length;
          else if (e.key === "Home") j = 0; else if (e.key === "End") j = VIEWS.length - 1;
          if (j === null) return;
          e.preventDefault();
          const nb = btns[j];
          nb.focus();                                                      // arrows move the focus ...
          if (nb.getAttribute("aria-disabled") !== "true") setView(VIEWS[j].value, { heading: false, keepFocus: nb });   // ... and choose, like any radio group
        });
        seg.appendChild(b);
      });
      viewFs.appendChild(seg);
      viewFs.appendChild(ui.viewWhy);
      updateViewSwitch();
    }
    function updateViewSwitch() {
      const fit = fitNow();
      const stepsOff = !fit.ok && S.view !== "steps";
      const textOff = !canText && S.view !== "text";
      VIEWS.forEach((v) => {
        const b = root.querySelector(`#rb2-view-${v.value}`);
        if (!b) return;
        b.setAttribute("aria-checked", ariaBool(S.view === v.value));
        b.tabIndex = S.view === v.value ? 0 : -1;
        const off = (v.value === "steps" && stepsOff) || (v.value === "text" && textOff);
        if (off) { b.setAttribute("aria-disabled", "true"); b.setAttribute("aria-describedby", "rb2-view-why"); }
        else { b.removeAttribute("aria-disabled"); b.removeAttribute("aria-describedby"); }
      });
      const why = stepsOff ? fit.reason : (textOff ? "Writing the rule as text needs the right to edit rules." : "");
      ui.viewWhy.textContent = why;
      ui.viewWhy.hidden = !why;
    }

    async function loadTextFromModel() {
      const { tree } = B.toTree(S.root, registry, { skipBlank: true });
      let value = "";
      if (B.stats(tree).leaves > 0) {
        try { value = (await soc.post("/rules/format", { conditions: tree })).expression || ""; }
        catch (err) { toast(err.message || "The rule could not be written as text.", "err"); return false; }
      }
      value = TX.layoutExpression(value);                                  // the backend gives one line; the editor shows it over several
      T.value = value; T.status = value ? "pending" : "empty"; T.tree = null; T.rawTree = null; T.marks = []; T.errors = []; T.notes = [];
      return true;
    }
    // Leaving the text view: its tree becomes the model. `proceed: false` = stay (the person said no).
    async function readText() {
      for (let i = 0; i < 3 && T.status === "pending"; i++) await runParse();    // a late debounce may overtake one answer
      if (T.status === "ok") {
        const parsed = B.fromTree(T.tree, registry);
        if (parsed.notes.length) {
          const go = await confirmDialog({ title: "Leave the expression?", message: `The rows cannot show this exactly: ${parsed.notes.join(" ")} Leaving changes your expression.`, confirmLabel: "Leave the expression" });
          if (!go) return { proceed: false };
        }
        return { proceed: true, model: parsed.root };
      }
      if (T.status === "empty") return { proceed: true, model: B.newGroup("AND") };
      const go = await confirmDialog({ title: "The expression has problems", message: "If you leave the expression now, your changes to the text are thrown away and the rule stays as it was.", danger: true, confirmLabel: "Discard the text" });
      return { proceed: !!go, model: null };
    }

    let switching = false;
    async function setView(target, { heading = true, keepFocus = null, remember = true } = {}) {
      if (switching || target === S.view) return;
      if (target === "text" && !canText) { updateViewSwitch(); return; }
      switching = true;
      try {
        let model = null;
        if (S.view === "text") { const r = await readText(); if (!r.proceed) return; model = r.model; }
        if (target === "steps") {
          const fit = SP.pastInStappen(B.toTree(model || S.root, registry).tree, registry);
          if (!fit.ok) { announce(fit.reason); updateViewSwitch(); return; }
        }
        if (model) S.root = model;
        if (target === "text" && !(await loadTextFromModel())) return;
        S.view = target; S.nodeErrors.clear(); S.summary = [];
        if (remember) writeViewPref(target);
        redrawAll();
        announce(`Showing the rule as ${VIEWS.find((v) => v.value === target).label}.`);
        if (keepFocus) keepFocus.focus();
        else if (heading) focusViewHeading();
        if (target === "text" && T.value) runParse();
      } finally { switching = false; }
    }
    function focusViewHeading() {
      if (S.view === "flow") { const c = root.querySelector("#rb2-fl-stage [data-fk]"); if (c) c.focus(); return; }
      const h = S.view === "steps" ? stepNodes()[0].querySelector("h2") : root.querySelector("#rb2-h-if");
      if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
    }

    // Move the cards to where the chosen view wants them. A card is moved, never copied, so every id exists once.
    function layout() {
      const steps = S.view === "steps";
      cols.hidden = steps || S.view === "flow"; stepsPane.hidden = !steps;
      const h = root.querySelector("#rb2-h-if"); if (h) h.textContent = S.view === "text" ? "Expression" : (S.view === "flow" ? "Flow" : "If");
      ui.ifSub.textContent = IF_SUB[S.view] || IF_SUB.rows;
      readsCard.classList.toggle("rb2-bar", steps);
      if (steps) {
        stepsPane.insertBefore(readsCard, stepBar);
      } else {
        main.append(ruleCard, ifCard, thenCard); side.append(readsCard, testCard);
        ifCard.insertBefore(ui.meter, ui.ifErrors);
        root.insertBefore(ui.summary, listCard); root.insertBefore(ui.saveBar, listCard);
        clear(stepSlot);
      }
    }
    function redrawAll() {
      layout();
      drawRuleCard(); drawTree(); drawTextPane(); drawFlow(true); drawActions(); drawTest(); drawReads(); drawSteps(false); drawSaveBar(); drawSummary(); refreshDerived(); fitSide();
    }
    // After the model changed from outside the view (a preset): redraw, and keep the text in step with it.
    async function afterModelChange() {
      if (S.view === "text") { if (!(await loadTextFromModel())) return; }
      else if (S.view === "steps" && !SP.pastInStappen(B.toTree(S.root, registry).tree, registry).ok) {
        S.view = "rows"; writeViewPref("rows");
        announce("Steps cannot show this rule, so it is shown as Rows.");
      }
      redrawAll();
      if (S.view === "text" && T.value) runParse();
    }

    // ---- Steps ---------------------------------------------------------------------------------------------------
    // Five steps over the same model. Each edit changes S.root through stepsOf/rootFromSteps (soc_stappen.js) and redraws.
    const stepNodes = () => [[ruleCard], [bbCard, fineCard], [thenCard], [testCard], [reviewCard]][S.step];
    const evLabel = (v) => (registry.events.find((e) => e.value === v) || {}).label || v || "";
    const allLeaves = () => { const out = []; const walk = (n) => (n.kind === "group" ? n.children.forEach(walk) : out.push(n)); walk(S.root); return out; };
    const firstKeyOf = (leaf) => { const c = B.conditionOf(registry, leaf.type); const p = c && c.params.find((x) => x.type !== "bool"); return p ? `${leaf.id}:p:${p.name}` : `${leaf.id}:not`; };

    function goStep(i, focus = true) {
      if (i < 0 || i >= STEPS.length) return;
      S.step = i;
      drawSteps(focus);
    }
    function drawSteps(focus) {
      if (S.view !== "steps") return;
      clear(stepper);
      STEPS.forEach((st, i) => stepper.appendChild(el("li", { class: i === S.step ? "rb2-st-on" : (i < S.step ? "rb2-st-done" : "") }, [
        el("button", { type: "button", class: "rb2-stepbtn", "data-fk": `step:${i}`, "aria-current": i === S.step ? "step" : null, onclick: () => goStep(i, true) }, [
          el("b", { text: `${i + 1} ${st.name}` }), el("span", { text: st.sub }),
        ]),
      ])));
      if (S.step === 1) drawStepsIf();
      if (S.step === 4) drawReview();
      stepSlot.replaceChildren(...stepNodes());
      clear(stepBar);
      stepBar.appendChild(el("span", { class: "rb2-note", id: "rb2-stepcount" }));
      stepBar.appendChild(el("span", { class: "rb2-stepnav" }, [
        el("button", { type: "button", class: "sec-btn", id: "rb2-back", "data-fk": "back", text: "Back", disabled: S.step === 0 ? "" : null, onclick: () => goStep(S.step - 1, true) }),
        S.step < STEPS.length - 1 ? el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "rb2-next", "data-fk": "next", text: `Next: ${STEPS[S.step].next}`, onclick: () => goStep(S.step + 1, true) }) : null,
      ]));
      updateStepCount();
      if (focus) { const h = stepNodes()[0].querySelector("h2"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } }
    }
    function updateStepCount() {
      const c = root.querySelector("#rb2-stepcount");
      if (!c) return;
      const n = B.stats(B.toTree(S.root, registry).tree).leaves;
      c.textContent = `Step ${S.step + 1} of ${STEPS.length} · ${n} condition${n === 1 ? "" : "s"} used of ${limits.max_leaves}`;
    }

    // would one more condition of this type still fit? (measured on the whole serialised rule, like the backend)
    function stepBreach(type, toAny) {
      return B.wouldBreach(S.root, registry, limits, (copy) => {
        const leaf = B.newLeaf(type);
        if (toAny) {
          let grp = copy.children.find((k) => k.kind === "group");
          if (!grp) { grp = B.newGroup("OR"); copy.children.push(grp); }
          grp.children.push(leaf);
        } else copy.children.push(leaf);
      });
    }
    function addStepLeaf(type, { toAny = false, not = false } = {}) {
      const leaf = B.newLeaf(type); leaf.not = not; setDefaults(leaf);
      const st = SP.stepsOf(S.root);
      if (toAny) {
        let item = st.items.find((i) => i.kind === "any");
        if (!item) { item = { kind: "any", group: B.newGroup("OR") }; st.items.push(item); }
        item.group.children.push(leaf);
      } else st.items.push({ kind: "leaf", leaf });
      S.root = SP.rootFromSteps(st);
      return leaf;
    }
    function removeStepLeaves(pred, { onlyAny = false } = {}) {
      const st = SP.stepsOf(S.root);
      if (!onlyAny) st.items = st.items.filter((i) => !(i.kind === "leaf" && pred(i.leaf)));
      st.items.forEach((i) => { if (i.kind === "any") i.group.children = i.group.children.filter((l) => !pred(l)); });
      st.items = st.items.filter((i) => !(i.kind === "any" && !i.group.children.length));
      S.root = SP.rootFromSteps(st);
    }
    function stepsChanged(fk) {
      S.nodeErrors.clear(); S.summary = [];
      drawStepsIf(); drawSummary(); refreshDerived();
      focusKey(fk);
    }

    // The in-sentence choice ("has | does not have"). It sets the SAME `not` on the leaf as the NOT button in Rows,
    // so the tree, the limits (NOT costs a level) and Rows/Expression are unchanged.
    function choiceSelect(leaf, p, n) {
      const sel = selectEl([{ value: "yes", label: p.yes }, { value: "no", label: p.no }], leaf.not ? "no" : "yes",
        { class: "sec-select rb2-choice", "data-fk": `${leaf.id}:not`, "aria-label": `Condition ${n}: ${p.yes} or ${p.no}` });
      sel.addEventListener("change", () => {
        const wantNot = sel.value === "no";
        if (wantNot && !leaf.not) {
          const why = breach(B.toggleNotOn(leaf.id));
          if (why) { toast(B.breachText(why, limits), "err"); sel.value = "yes"; return; }
        }
        leaf.not = wantNot;
        stepsChanged(`${leaf.id}:not`);
      });
      return sel;
    }

    function stepLine(leaf, label, n) {
      const errs = S.nodeErrors.get(leaf.id);
      const sent = SP.sentenceFor(leaf.type, !!leaf.not, registry);
      const row = el("div", { class: "rb2-sline" + (errs ? " rb2-row-bad" : ""), role: "group", "aria-label": `Condition ${n}`, "data-lid": leaf.id, "data-type": leaf.type });
      row.appendChild(el("span", { class: "rb2-conn", text: label }));
      const sentence = el("div", { class: "rb2-sent" });
      sent.parts.forEach((p) => {
        if (p.choice) sentence.appendChild(choiceSelect(leaf, p, n));
        else if (p.text !== undefined) sentence.appendChild(document.createTextNode(p.text));
        else { const prm = sent.cond.params.find((x) => x.name === p.param); sentence.appendChild(paramControl(leaf, sent.cond, prm, errs, { inline: true })); }
      });
      if (sent.loose.length) sentence.appendChild(el("div", { class: "rb2-loose" }, sent.loose.map((prm) => paramControl(leaf, sent.cond, prm, errs, { inline: true }))));
      row.appendChild(sentence);
      const turningOn = !leaf.not;
      row.appendChild(el("div", { class: "rb2-c-ctl" }, [
        sent.hasChoice ? null : notButton(leaf, turningOn ? breach(B.toggleNotOn(leaf.id)) : null, "Invert this condition (NOT)"),
        el("button", { type: "button", class: "sec-btn sec-btn-sm rb2-x", "data-fk": `${leaf.id}:remove`, "aria-label": `Remove condition ${n}`, text: "✕",
          onclick: () => { removeStepLeaves((l) => l.id === leaf.id); stepsChanged("more"); } }),
      ]));
      if (errs) { errs.node.forEach((m) => row.appendChild(el("p", { class: "rb2-err rb2-c-full", role: "alert", text: m }))); (errs.fields.type || []).forEach((m) => row.appendChild(el("p", { class: "rb2-err rb2-c-full", role: "alert", text: m }))); }
      markHalf(row, leaf);
      return row;
    }

    function moreSelect(id, label, toAny) {
      const opts = [{ value: "", label }, ...allowedTypes().map((t) => B.conditionOf(registry, t)).filter(Boolean).map((c) => ({ value: c.type, label: `${c.field} ${c.operator}` }))];
      const sel = selectEl(opts, "", { id, "data-fk": toAny ? "any:more" : "more", "aria-label": label });
      sel.addEventListener("change", () => {
        const t = sel.value; if (!t) return;
        const why = stepBreach(t, toAny);
        if (why) { toast(B.breachText(why, limits), "err"); sel.value = ""; return; }
        const leaf = addStepLeaf(t, { toAny });
        stepsChanged(firstKeyOf(leaf));
      });
      return sel;
    }

    function anyBlock(group, startN) {
      const allowed = allowedTypes();
      const wrap = el("div", { class: "rb2-any", role: "group", "aria-labelledby": "rb2-any-title", "data-gid": group.id });
      wrap.appendChild(el("p", { class: "rb2-any-title", id: "rb2-any-title", text: "At least one of these is true (ANY)" }));
      const ticks = el("div", { class: "rb2-ticks", role: "group", "aria-label": "Options for this group" });
      ANY_OPTIONS.filter((o) => allowed.includes(o.type)).forEach((o) => {
        const id = `rb2-any-${o.id}`;
        const present = group.children.find((l) => l.type === o.type);
        const cb = el("input", { type: "checkbox", id, class: "rb2-check", "data-fk": `any:${o.id}` });
        cb.checked = present;
        cb.addEventListener("change", () => {
          if (cb.checked) {
            const why = stepBreach(o.type, true);
            if (why) { cb.checked = false; toast(B.breachText(why, limits), "err"); return; }
            const leaf = addStepLeaf(o.type, { toAny: true, not: o.not });
            stepsChanged(firstKeyOf(leaf));
          } else { removeStepLeaves((l) => l.type === o.type, { onlyAny: true }); stepsChanged(`any:${o.id}`); }
        });
        ticks.appendChild(el("div", { class: "rb2-param rb2-param-bool" }, [cb, el("label", { for: id, text: SP.sentenceText({ type: o.type, params: {}, not: present ? !!present.not : o.not }, registry) })]));
      });
      wrap.appendChild(ticks);
      const gErr = S.nodeErrors.get(group.id);
      if (gErr) gErr.node.forEach((m) => wrap.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
      group.children.forEach((l, i) => wrap.appendChild(stepLine(l, i === 0 ? "" : "or", startN + i)));
      wrap.appendChild(el("div", { class: "rb2-add" }, [moreSelect("rb2-any-more", "Add another option…", true)]));
      return wrap;
    }

    function drawStepsIf() {
      if (S.view !== "steps") return;
      const allowed = allowedTypes();
      clear(bbCard); clear(fineCard);
      // --- the building blocks
      const bbMore = helpToggle(opened, "blocks", "building blocks", ["Pick one or more building blocks. You can fine-tune each one in a moment."]);
      bbCard.append(cardHead("search", el("h2", { class: "rb2-h", id: "rb2-h-bb", tabindex: "-1", text: "What should this rule look for?" }), bbMore), bbMore.panel);
      const grid = el("div", { class: "rb2-bbgrid", role: "group", "aria-label": "Building blocks" });
      const leaves = allLeaves();
      CARDS.forEach((c) => {
        const st = SP.cardState(c, registry, allowed);
        const on = leaves.some((l) => l.type === c.type && !l.not);
        const why = st.available && !on ? stepBreach(c.type, !!c.any) : null;
        const blocked = !st.available || !!why;
        const btn = el("button", { type: "button", class: "rb2-bb" + (st.available ? "" : " rb2-bb-off"), id: `rb2-bb-${c.id}`, "data-fk": `bb:${c.id}`,
          "aria-pressed": ariaBool(on), "aria-disabled": blocked ? "true" : null }, [
          el("strong", { text: c.title }),
          el("span", { text: why ? `${c.text}. No room: ${B.breachText(why, limits)}` : c.text }),
          st.available ? null : el("em", { class: "rb2-bb-tag", text: st.reason }),
        ]);
        btn.addEventListener("click", () => {
          if (blocked) return;
          if (on) { removeStepLeaves((l) => l.type === c.type && !l.not); stepsChanged(`bb:${c.id}`); }
          else { const leaf = addStepLeaf(c.type, { toAny: !!c.any }); stepsChanged(firstKeyOf(leaf)); }
        });
        grid.appendChild(btn);
      });
      bbCard.appendChild(grid);
      const roomWhy = allowed.length ? B.wouldBreach(S.root, registry, limits, B.addLeafTo(S.root.id)) : null;
      bbCard.appendChild(el("div", { class: "rb2-add" }, [
        el("label", { class: "rb2-sr", for: "rb2-more", text: "Add another condition" }),
        moreSelect("rb2-more", "Add another condition…", false),
        roomWhy ? el("p", { class: "rb2-hint rb2-limit", text: `No more conditions: ${B.breachText(roomWhy, limits)}` }) : null,
      ]));
      if (!allowed.length) bbCard.appendChild(alertBox({ kind: "info", title: "No conditions for this event", message: "Conditions can only be combined for events that carry something to look at. Go back to step 1 and pick another event." }));

      // --- fine-tune: the sentences
      const fineMore = helpToggle(opened, "fine", "Fine-tune", ["Each building block you pick becomes a sentence here. For something more complex, like a group inside a group, switch to rows."]);
      fineCard.append(cardHead("tune", el("h2", { class: "rb2-h", id: "rb2-h-fine", tabindex: "-1", text: "Fine-tune" }), fineMore), fineMore.panel);
      fineCard.appendChild(ui.meter);
      const st = SP.stepsOf(S.root);
      if (!st.items.length) fineCard.appendChild(el("div", { class: "rb2-empty" }, [el("p", { class: "rb2-empty-title", text: "No conditions yet" })]));
      let n = 0; let first = true;
      const list = el("div", { class: "rb2-lines" });
      st.items.forEach((item) => {
        if (item.kind === "leaf") { n += 1; list.appendChild(stepLine(item.leaf, first ? "If" : "and", n)); }
        else { list.appendChild(el("div", { class: "rb2-sline rb2-anyline" }, [el("span", { class: "rb2-conn", text: first ? "If" : "and" }), anyBlock(item.group, n + 1)])); n += item.group.children.length; }
        first = false;
      });
      fineCard.appendChild(list);
      const hasAny = st.items.some((i) => i.kind === "any");
      const optionType = (ANY_OPTIONS.find((o) => allowed.includes(o.type)) || {});
      if (!hasAny && optionType.type) {
        const why = stepBreach(optionType.type, true);
        fineCard.appendChild(el("div", { class: "rb2-add" }, [el("button", { type: "button", class: "sec-btn rb2-addbtn", id: "rb2-add-any", "data-fk": "add-any", text: "+ At least one of these…",
          "aria-disabled": ariaBool(!!why), "aria-describedby": why ? "rb2-any-limit" : null,
          onclick: () => { if (why) return; const leaf = addStepLeaf(optionType.type, { toAny: true, not: !!optionType.not }); stepsChanged(firstKeyOf(leaf)); } }),
          why ? el("p", { class: "rb2-hint rb2-limit", id: "rb2-any-limit", text: B.breachText(why, limits) }) : null]));
      }
      (S.fieldErrors.conditions || []).forEach((m) => fineCard.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
      fineCard.appendChild(el("p", { class: "rb2-hint rb2-torows" }, [
        el("button", { type: "button", class: "rb2-linkbtn", id: "rb2-to-rows", "data-fk": "to-rows", text: "Switch to rows (advanced)", onclick: () => setView("rows", { heading: true }) })]));
    }

    function drawReview() {
      if (S.view !== "steps") return;
      clear(reviewCard);
      const reviewMore = helpToggle(opened, "review", "Review", ["Check the rule, choose whether it only logs or also acts, then save."]);
      reviewCard.append(cardHead("review", el("h2", { class: "rb2-h", id: "rb2-h-review", tabindex: "-1", text: "Review" }), reviewMore), reviewMore.panel);
      const { tree } = B.toTree(S.root, registry, { skipBlank: true });
      const expr = B.expressionSentence(tree, registry);
      const acts = cleanActions().map((a) => ((registry.actions.find((x) => x.action === a.action) || {}).label || a.action || "an action"));
      const sev = (SEVERITIES.find(([v]) => v === S.severity) || [0, ""])[1];
      const row = (k, v) => [el("dt", { text: k }), el("dd", { text: v })];
      reviewCard.appendChild(el("dl", { class: "rb2-review" }, [
        ...row("Rule", S.name.trim() || "Not named yet"), ...row("Event", evLabel(S.eventType)), ...row("If", expr || "No conditions yet"),
        ...row("Then", acts.length ? acts.join(", ") : "No actions yet"),
        ...(cleanFilter() ? row("Only when", cleanFilter().conditions.map((c) => B.leafSentence(B.fromTree({ operator: "AND", conditions: [c] }, registry).root.children[0], registry)).join(" and ")) : []),
        ...((elseAvailable() || S.elseActions.length) ? row("Everything else", elseNames().length ? `${elseNames().join(", ")} (on everything that reached this rule and does not match)` : "Nothing happens") : []),
        ...row("Severity", sev),
      ]));
      const todo = [];
      if (!S.name.trim()) todo.push({ text: "Give the rule a name", step: 0, key: "rb2-name" });
      if (!expr) todo.push({ text: "Add at least one condition", step: 1, key: "more" });
      if (!acts.length) todo.push({ text: "Add at least one action", step: 2, key: "addaction" });
      if (todo.length) {
        const ul = el("ul", { class: "rb2-errlist" });
        todo.forEach((t) => ul.appendChild(el("li", {}, [el("button", { type: "button", class: "rb2-linkbtn", text: t.text, onclick: () => { goStep(t.step, false); focusKey(t.key); } })])));
        reviewCard.appendChild(el("div", { class: "rb2-todo" }, [el("p", { class: "rb2-hint", text: "Before you save:" }), ul]));
      }
      reviewCard.appendChild(ui.modeBox);
      drawMode();
      reviewCard.appendChild(ui.summary);
      reviewCard.appendChild(ui.saveBar);
      drawSaveBar(); drawSummary();
    }

    // ---- presets --------------------------------------------------------------------------------------------------
    const modelForPreset = () => (S.view === "text" ? (S.text.status === "ok" ? B.fromTree(S.text.tree, registry).root : null) : S.root);
    async function togglePresets() {
      if (readOnly) return;
      S.presetsOpen = !S.presetsOpen;
      if (S.presetsOpen && !S.presets) {
        try { S.presets = await loadPresets(); } catch (err) { S.presetsOpen = false; toast(err.message || "The presets could not be loaded.", "err"); }
      }
      const b = root.querySelector("#rb2-presets"); if (b) b.setAttribute("aria-expanded", ariaBool(S.presetsOpen));
      drawPresetBox();
      if (S.presetsOpen) { const first = ui.presetBox.querySelector(".rb2-presetlist button"); if (first) first.focus(); } else focusKey("presets");
    }
    function drawPresetBox() {
      clear(ui.presetBox);
      if (S.presetNote) {
        ui.presetBox.appendChild(el("p", { class: "rb2-preset-note", role: "status" }, [
          S.presetNote + " ",
          S.undo ? el("button", { type: "button", class: "sec-btn sec-btn-sm", id: "rb2-undo", "data-fk": "undo", text: "Undo", onclick: () => undoPreset() }) : null,
        ]));
      }
      if (!S.presetsOpen || !S.presets) return;
      const panel = el("div", { class: "rb2-presetpanel", id: "rb2-preset-panel", role: "group", "aria-label": "Presets" });
      panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); togglePresets(); } });
      const intro = helpToggle(opened, "presets", "starting from a preset", ["Nothing is done until you switch to Enforce. The numbers are starting values, so test the rule and adjust them."]);
      panel.append(el("div", { class: "rb2-blockhead rb2-first" }, [el("p", { class: "rb2-oneline", text: "A preset always starts as Log only." }), intro.btn]), intro.panel);
      const base = modelForPreset();
      const ul = el("ul", { class: "rb2-presetlist" });
      let hidden = 0;
      S.presets.forEach((p) => {
        if (!PR.presetAvailable(p, registry).ok) { hidden += 1; return; }
        const model = PR.presetModel(p, registry);
        const sentence = B.readsAs({ tree: B.toTree(model, registry).tree, registry, eventType: p.event_type, runState: "log_only", actions: B.actionsToTree(B.actionsFromTree(p.actions), registry) });
        const sameEvent = p.event_type === S.eventType;
        const add = base && sameEvent ? PR.addPresetTo(base, p, registry, limits) : null;
        const addWhy = !base ? "Fix the expression first." : (!sameEvent ? `This preset is for “${evLabel(p.event_type)}”, this rule is for “${evLabel(S.eventType)}”. Replace the rule to use it.` : (add.root ? "" : `It would not fit: ${B.breachText(add.breach, limits)}`));
        const replaceWhy = !base ? "Fix the expression first." : "";
        const detail = helpToggle(opened, `preset-${p.id}`, p.name, [
          el("p", { class: "rb2-preset-reads" }, [el("strong", { text: "Reads as: " }), sentence]),
          el("p", { text: `Check: ${p.tune}` }),
        ]);
        const li = el("li", { class: "rb2-preset", "data-preset": p.id }, [
          el("div", { class: "rb2-blockhead" }, [el("h3", { class: "rb2-preset-name", text: p.name }), detail.btn]),
          el("p", { class: "rb2-preset-what", text: p.what }),
          detail.panel,
          el("div", { class: "rb2-add" }, [
            el("button", { type: "button", class: "sec-btn", "data-fk": `preset:${p.id}:add`, text: "Add to this rule", "aria-label": `Add ${p.name} to this rule`, "aria-disabled": ariaBool(!!addWhy), "aria-describedby": addWhy ? `rb2-pw-${p.id}` : null,
              onclick: () => { if (!addWhy) applyPreset(p, "add"); } }),
            el("button", { type: "button", class: "sec-btn", "data-fk": `preset:${p.id}:replace`, text: "Replace the rule", "aria-label": `Replace the rule with ${p.name}`, "aria-disabled": ariaBool(!!replaceWhy),
              onclick: () => { if (!replaceWhy) applyPreset(p, "replace"); } }),
            addWhy ? el("p", { class: "rb2-hint rb2-limit", id: `rb2-pw-${p.id}`, text: addWhy }) : null,
          ]),
        ]);
        ul.appendChild(li);
      });
      panel.appendChild(ul);
      if (hidden) panel.appendChild(el("p", { class: "rb2-hint", text: `${hidden} more preset${hidden === 1 ? "" : "s"} will show up here once this server supports what ${hidden === 1 ? "it needs" : "they need"}.` }));
      panel.appendChild(el("div", { class: "rb2-add" }, [el("button", { type: "button", class: "sec-btn", "data-fk": "presets-close", text: "Close presets", onclick: () => togglePresets() })]));
      ui.presetBox.appendChild(panel);
    }
    function takeSnapshot() {
      return { root: B.cloneModel(modelForPreset() || S.root), actions: JSON.parse(JSON.stringify(S.actions)), elseActions: JSON.parse(JSON.stringify(S.elseActions)), eventType: S.eventType, severity: S.severity, runState: S.runState, name: S.name };
    }
    async function applyPreset(p, mode) {
      const base = modelForPreset();
      if (!base) return;
      if (mode === "replace" && PR.ruleHasContent({ root: base, actions: S.actions.concat(S.elseActions) })) {
        const go = await confirmDialog({ title: "Replace this rule?", message: `This replaces the conditions and the actions of your rule with “${p.name}”. Your rule name stays. You can undo it once.`, confirmLabel: "Replace the rule", danger: true });
        if (!go) { focusKey(`preset:${p.id}:replace`); return; }
      }
      const snapshot = takeSnapshot();
      if (mode === "add") {
        const r = PR.addPresetTo(base, p, registry, limits);
        if (!r.root) { toast(`It would not fit: ${B.breachText(r.breach, limits)}`, "err"); return; }
        S.root = r.root;
      } else {
        S.root = PR.presetModel(p, registry);
        // a preset never has an If false branch (1.9.0: not in the rule pack), so replacing removes it
        S.eventType = p.event_type; S.severity = p.severity; S.actions = B.actionsFromTree(p.actions); S.elseActions = []; S.runState = p.run_state;
        if (!S.name.trim()) S.name = p.name;
        S.test.result = null; S.test.stale = false;
      }
      S.undo = snapshot;
      S.presetNote = mode === "add" ? `Added “${p.name}” to the rule.` : `Replaced the rule with “${p.name}”.`;
      S.presetsOpen = false; S.nodeErrors.clear(); S.summary = []; S.fieldErrors = {};
      await afterModelChange();
      focusKey("undo");
    }
    async function undoPreset() {
      const u = S.undo; if (!u) return;
      S.root = u.root; S.actions = u.actions; S.elseActions = u.elseActions || []; S.eventType = u.eventType; S.severity = u.severity; S.runState = u.runState; S.name = u.name;
      S.undo = null; S.presetNote = "Undone: the rule is as it was before the preset."; S.nodeErrors.clear(); S.summary = []; S.fieldErrors = {};
      S.test.result = null; S.test.stale = false;
      await afterModelChange();
      focusKey("presets");
    }


    // ---- actions ----------------------------------------------------------------------------------------------
    function actionErrs(i, field) { return S.fieldErrors[`actions[${i}]${field ? "." + field : ""}`] || []; }
    function drawActions() {
      clear(ui.actions);
      const thenMore = helpToggle(opened, "then", "Then", ["What happens when the rule matches. A rule needs at least one action."]);
      thenCard.replaceChildren(cardHead("then", el("h2", { class: "rb2-h", id: "rb2-h-then", tabindex: "-1", text: "Then" }), thenMore), thenMore.panel, ui.actions);
      const allowed = allowedActions();
      const defs = registry.actions.filter((a) => allowed.includes(a.action));
      const used = new Set(S.actions.map((a) => a.action));
      if (!S.actions.length) ui.actions.appendChild(el("div", { class: "rb2-empty" }, [
        el("p", { class: "rb2-empty-title", text: "No actions yet" }),
      ]));
      S.actions.forEach((a, i) => {
        const def = registry.actions.find((x) => x.action === a.action);
        const opts = [{ value: "", label: "Choose an action…" }, ...defs.map((d) => ({ value: d.action, label: d.label, disabled: used.has(d.action) && d.action !== a.action }))];
        if (a.action && !allowed.includes(a.action)) opts.push({ value: a.action, label: `${def ? def.label : a.action} (not for this event)` });
        const sel = selectEl(opts, a.action, { id: `act-${a.id}`, "data-fk": `${a.id}:action`, "aria-label": `Action ${i + 1}` });
        sel.addEventListener("change", () => { a.action = sel.value; a.values = {}; S.summary = []; delete S.fieldErrors[`actions[${i}].action`]; drawActions(); drawSummary(); refreshDerived(); focusKey(`${a.id}:action`); });
        const row = el("div", { class: "rb2-arow", role: "group", "aria-label": `Action ${i + 1}` }, [el("div", { class: "rb2-a-sel" }, [sel])]);
        const vals = el("div", { class: "rb2-a-vals" });
        for (const f of (def && def.fields) || []) {
          const id = `act-${a.id}-${f.name}`;
          const inp = el("input", { class: "sec-input", id, type: f.type === "number" ? "number" : "text", placeholder: f.placeholder || "", "aria-label": `Action ${i + 1}: ${f.name.replace(/_/g, " ")}`, "data-fk": `${a.id}:f:${f.name}`, autocomplete: "off", inputmode: f.type === "number" ? "numeric" : null });
          inp.value = a.values[f.name] || "";
          inp.addEventListener("input", () => { a.values[f.name] = inp.value; delete S.fieldErrors[`actions[${i}].${f.name}`]; refreshDerived(); });
          vals.appendChild(el("div", { class: "rb2-param" }, [el("label", { class: "rb2-sublabel", for: id, text: f.name.replace(/_/g, " ") }), inp,
            ...actionErrs(i, f.name).map((m) => el("p", { class: "rb2-err", role: "alert", text: m }))]));
        }
        row.appendChild(vals);
        row.appendChild(el("button", { type: "button", class: "sec-btn sec-btn-sm rb2-x", "data-fk": `${a.id}:remove`, "aria-label": `Remove action ${i + 1}`, text: "✕",
          onclick: () => { S.actions.splice(i, 1); S.fieldErrors = {}; drawActions(); refreshDerived(); focusKey("addaction"); } }));
        [...actionErrs(i), ...actionErrs(i, "action")].forEach((m) => row.appendChild(el("p", { class: "rb2-err rb2-c-full", role: "alert", text: m })));
        ui.actions.appendChild(row);
      });
      const full = S.actions.length + S.elseActions.length >= limits.max_actions;
      const none = defs.length === 0;
      const reason = full ? (S.elseActions.length ? `A rule can have at most ${limits.max_actions} actions in If true and Everything else together.` : `A rule can have at most ${limits.max_actions} actions.`) : (none ? "This event has no actions." : "");
      ui.actions.appendChild(el("div", { class: "rb2-add" }, [
        el("button", { type: "button", class: "sec-btn rb2-addbtn", "data-fk": "addaction", text: "+ Action", "aria-disabled": ariaBool(!!reason), "aria-describedby": reason ? "rb2-act-limit" : null,
          onclick: () => { if (reason) return; const a = { id: B.newId(), action: "", values: {} }; S.actions.push(a); drawActions(); refreshDerived(); focusKey(`${a.id}:action`); } }),
        reason ? el("p", { class: "rb2-hint rb2-limit", id: "rb2-act-limit", text: reason }) : null,
      ]));
      (S.fieldErrors.actions || []).forEach((m) => ui.actions.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
      if (logOnlyWhy()) ui.actions.appendChild(el("p", { class: "rb2-hint rb2-action-why", text: logOnlyWhy() }));
      ui.actions.appendChild(el("p", { class: "rb2-hint", text: mode() === "log_only" ? "Log only: these actions do not run." : "These actions run when the rule matches." }));
      drawElseNote();
      drawConflicts(ui.actions, "rb2-conflicts");
    }

    // ---- rules that get in each other's way (1.9.0, point 4): computed here from the rule list, nothing is sent ---------
    function currentConflicts() {
      let tree;
      try { tree = S.view === "text" ? S.text.tree : B.toTree(S.root, registry, { skipBlank: true }).tree; } catch (_) { tree = null; }
      if (!tree) return [];
      return conflicts({ id: S.ruleId, eventType: S.eventType, conditions: tree, actions: cleanActions(), elseActions: cleanElse() }, rules, registry);
    }
    function drawConflicts(host, id) {
      const list = currentConflicts();
      if (!list.length) return;
      host.appendChild(el("div", { class: "rb2-conflicts", id, role: "note", "aria-labelledby": `${id}-h` }, [
        el("p", { class: "rb2-elsewarn", id: `${id}-h`, text: ((n) => (n === 1 ? "This rule may get in the way of another rule:" : `This rule may get in the way of ${n} other rules:`))(new Set(list.map((c) => c.id)).size) }),
        el("ul", { class: "rb2-conflict-list" }, list.map((c) => el("li", { "data-conflict": c.kind }, [
          el("span", { text: c.text }), " ",
          el("a", { class: "rb2-linkbtn", href: `#rulebuilder2/${c.id}`, text: `Open “${c.name}”` }),
        ]))),
      ]));
    }

    // ---- the Everything else branch outside the Flow view (1.9.0; "If false" until 1.9.1) ---------------------------------------
    // Steps, Rows and Expression show the branch as one line and send you to Flow to edit it. The branch lives in
    // S.elseActions, which no view rebuilds, so switching views never loses it.
    function elseNames() { return cleanElse().map((a) => ((registry.actions.find((x) => x.action === a.action) || {}).label || a.action || "an action")); }
    function drawElseNote() {
      if (!elseAvailable() && !S.elseActions.length) return;
      const names = elseNames();
      const text = names.length
        ? `Everything else: ${names.join(", ")}. These run on everything that reached this rule and does not match the condition.`
        : "Everything else: nothing happens.";
      ui.actions.appendChild(el("div", { class: "rb2-elsenote", role: "note", id: "rb2-elsenote" }, [
        el("p", { class: names.length ? "rb2-hint rb2-elsewarn" : "rb2-hint", text }),
        S.view === "flow" ? null : el("button", { type: "button", class: "rb2-linkbtn", "data-fk": "to-flow-else",
          text: names.length ? "Edit Everything else in the Flow view" : "Add Everything else actions in the Flow view",
          onclick: () => setView("flow", { heading: true }) }),
      ]));
    }

    // ---- the test panel -----------------------------------------------------------------------------------------------
    const sampleBody = () => {
      const s = S.sample;
      const num = (v) => (/^\d{1,9}$/.test(String(v).trim()) ? parseInt(String(v).trim(), 10) : String(v));
      const body = { author: { is_bot: !!s.isBot } };
      if (String(s.age).trim()) body.author.account_age_days = num(s.age);
      const roles = String(s.roles).split(",").map((x) => x.trim()).filter(Boolean);
      if (roles.length) body.author.role_ids = roles;
      if (MESSAGE_EVENTS.has(S.eventType)) {
        body.content = s.content; body.attachments = num(s.attachments || "0"); body.mentions = num(s.mentions || "0");
        if (String(s.channel).trim()) body.channel_id = String(s.channel).trim();
      }
      if (S.eventType === "role_update") {
        const list = (t) => String(t).split(",").map((x) => x.trim()).filter(Boolean);
        body.permissions_before = list(s.before); body.permissions_after = list(s.after);
      }
      return body;
    };
    const testKey = () => JSON.stringify([currentTree({ skipBlank: true }), cleanActions(), cleanElse(), S.eventType]);

    function sampleField(id, label, control, name, hint) {
      return fieldBlock(id, label, control, { hint, errors: S.sampleErrors[name] || [] });
    }
    function drawTest() {
      clear(ui.testBody);
      const testMore = helpToggle(opened, "test", "testing", ["Try a made-up sample against the rule you are building. The real rule engine answers true, false or unknown for each part.", "Author's account age: leave it empty to see what happens when the date is unknown."]);
      testCard.replaceChildren(cardHead("test", el("h2", { class: "rb2-h", id: "rb2-h-test", tabindex: "-1", text: "Test this rule" }), testMore), testMore.panel, ui.testBody);
      if (UNTESTABLE_EVENTS.has(S.eventType)) {
        ui.testBody.appendChild(el("p", { class: "rb2-test-off", role: "status", text: `Testing is not possible yet for “${evLabel(S.eventType)}”.` }));
        ui.testBody.appendChild(el("p", { class: "rb2-hint", text: "You can still save the rule. In Log only it records what it would have done, without doing it." }));
        return;
      }
      ui.testBody.appendChild(el("p", { class: "rb2-oneline rb2-note", text: "Nothing is saved or run." }));
      const s = S.sample;
      const inp = (id, key, attrs = {}) => {
        const i = el("input", { class: "sec-input", id, type: "text", autocomplete: "off", "data-fk": id, ...attrs });
        i.value = s[key];
        i.addEventListener("input", () => { s[key] = i.value; markStale(); });
        return i;
      };
      const grid = el("div", { class: "rb2-grid2" });
      if (MESSAGE_EVENTS.has(S.eventType)) {
        const ta = el("textarea", { class: "sec-input", id: "t-content", rows: "3", "data-fk": "t-content", maxlength: "4000" });
        ta.value = s.content; ta.addEventListener("input", () => { s.content = ta.value; markStale(); });
        ui.testBody.appendChild(sampleField("t-content", "Sample message", ta, "sample.content"));
        grid.appendChild(sampleField("t-att", "Attachments", inp("t-att", "attachments", { type: "number", min: "0", max: "10", inputmode: "numeric" }), "sample.attachments"));
        grid.appendChild(sampleField("t-men", "Mentions", inp("t-men", "mentions", { type: "number", min: "0", max: "100", inputmode: "numeric" }), "sample.mentions"));
        grid.appendChild(sampleField("t-chan", "Channel id (optional)", inp("t-chan", "channel", { inputmode: "numeric" }), "sample.channel_id"));
      }
      if (S.eventType === "role_update") {
        grid.appendChild(sampleField("t-before", "Permissions before", inp("t-before", "before", { placeholder: "send_messages" }), "sample.permissions_before", "Names separated by commas."));
        grid.appendChild(sampleField("t-after", "Permissions after", inp("t-after", "after", { placeholder: "send_messages,administrator" }), "sample.permissions_after", "Names separated by commas."));
      }
      grid.appendChild(sampleField("t-age", "Author's account age (days)", inp("t-age", "age", { type: "number", min: "0", max: "10000", inputmode: "numeric", placeholder: "empty = Discord gives no date" }), "sample.author.account_age_days"));
      grid.appendChild(sampleField("t-roles", "Author's role ids", inp("t-roles", "roles", { placeholder: "123456789012345678, …" }), "sample.author.role_ids"));
      const bot = el("input", { type: "checkbox", id: "t-bot", class: "rb2-check", "data-fk": "t-bot" });
      bot.checked = !!s.isBot; bot.addEventListener("change", () => { s.isBot = bot.checked; markStale(); });
      grid.appendChild(el("div", { class: "rb2-field rb2-param-bool" }, [bot, el("label", { for: "t-bot", text: "The author is a bot" })]));
      ui.testBody.appendChild(grid);
      const buttons = el("div", { class: "rb2-add" }, [
        el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "rb2-run-test", "data-fk": "runtest", text: S.test.busy ? "Testing…" : "Test this rule", "aria-disabled": ariaBool(S.test.busy || !canEdit), onclick: () => { if (!S.test.busy && canEdit) runTest(); } }),
        MESSAGE_EVENTS.has(S.eventType) ? el("button", { type: "button", class: "sec-btn", text: "Fill an example", onclick: () => { s.content = EXAMPLE_MESSAGE; s.attachments = "1"; s.age = "2"; drawTest(); markStale(); focusKey("t-content"); } }) : null,
        !canEdit ? el("p", { class: "rb2-hint", text: "Testing needs the right to edit rules." }) : null,
      ]);
      ui.testBody.appendChild(buttons);
      ui.testBody.appendChild(el("div", { id: "rb2-test-result", class: "rb2-test-result", "aria-live": "polite" }));
      drawTestResult();
    }
    function markStale() {
      if (!S.test.result) return;
      S.test.stale = S.test.sent !== testKey();
      const note = root.querySelector("#rb2-stale");
      if (note) note.hidden = !S.test.stale;
    }
    function drawTestResult() {
      const box = root.querySelector("#rb2-test-result");
      if (!box) return;
      clear(box);
      if (S.test.error) { box.appendChild(el("p", { class: "rb2-err", role: "alert", text: S.test.error })); }
      const r = S.test.result;
      if (!r) return;
      const word = r.result === "true" ? "Would match" : (r.result === "false" ? "Would not match" : "Unknown: this sample cannot decide it");
      box.appendChild(el("p", { class: "rb2-result-head" }, [
        el("span", { class: `rb2-pill rb2-pill-${r.result}`, text: word }), " ",
        el("span", { class: "rb2-note", text: "Nothing was saved or run." }),
        " ", el("span", { class: "rb2-note rb2-stale", id: "rb2-stale", hidden: S.test.stale ? null : "", text: "The rule changed after this test." }),
      ]));
      if (r.tree) box.appendChild(resultTree(r.tree, S.test.sentTree, true));
      (r.notes || []).forEach((n) => box.appendChild(el("p", { class: "rb2-hint", text: n })));
      if (r.would_do && r.would_do.length) {
        const label = (a) => ((registry.actions.find((x) => x.action === a) || {}).label || a);
        box.appendChild(el("p", { class: "rb2-hint", text: `${mode() === "log_only" ? "Would run (once Enforce is on)" : "Would run"}: ${r.would_do.map(label).join(", ")}${r.destructive && r.destructive.length ? ". Destructive: " + r.destructive.map(label).join(", ") : ""}.` }));
      }
      if (r.would_do_else && r.would_do_else.length) {
        const label = (a) => ((registry.actions.find((x) => x.action === a) || {}).label || a);
        box.appendChild(el("p", { class: "rb2-hint rb2-elsewarn", text: `Everything else, ${mode() === "log_only" ? "would run (once Enforce is on)" : "would run"}: ${r.would_do_else.map(label).join(", ")}.` }));
      }
    }
    function resultTree(node, sent, top) {
      const real = nodeAtPath(sent, node.path);
      const wrap = el("ul", { class: "rb2-rtree", role: top ? "tree" : "group" });
      const glyph = node.result === "true" ? "✓" : (node.result === "false" ? "✗" : "?");
      let label;
      if (node.kind === "group") {
        const op = (registry.operators.find((o) => o.value === node.operator) || {}).label || node.operator;
        label = `${op}:`;
      } else label = real ? B.leafSentence(real, registry) : (node.type || "condition");
      const li = el("li", { role: top ? "treeitem" : "group", "aria-label": `${label} ${node.result}` }, [
        el("span", { class: `rb2-res rb2-res-${node.result}` }, [el("span", { "aria-hidden": "true", text: glyph }), ` ${node.result}`]),
        " ", el("span", { class: "rb2-rlabel", text: label }),
        node.reason ? el("span", { class: "rb2-note", text: ` (${node.reason})` }) : null,
      ]);
      if (node.children && node.children.length) li.appendChild(el("div", {}, node.children.map((c) => resultTree(c, sent, false))));
      wrap.appendChild(li);
      return wrap;
    }
    async function runTest() {
      S.test.busy = true; S.test.error = ""; S.sampleErrors = {};
      const { tree, paths } = S.view !== "text" ? B.toTree(S.root, registry, { skipBlank: true }) : { tree: S.text.tree, paths: {} };
      if (!tree) { S.test.busy = false; S.test.error = "Make the expression valid first."; drawTest(); return; }
      if (!B.stats(tree).leaves) { S.test.busy = false; S.test.error = "Add at least one condition to test."; drawTest(); return; }
      drawTest(); focusKey("runtest");
      try {
        const tbody = { event_type: S.eventType, conditions: tree, actions: cleanActions(), sample: sampleBody() };
        if (elseAvailable()) tbody.else_actions = cleanElse();
        if (filterAvailable() && cleanFilter()) tbody.trigger_filter = cleanFilter();
        const r = await soc.post("/rules/test", tbody);
        S.test.result = r; S.test.sentTree = tree; S.test.sent = testKey(); S.test.stale = false;
      } catch (err) {
        S.test.result = null;
        const errs = err.errors || [];
        errs.filter((e) => String(e.path).startsWith("sample")).forEach((e) => { (S.sampleErrors[e.path] = S.sampleErrors[e.path] || []).push(e.message); });
        const rest = errs.filter((e) => !String(e.path).startsWith("sample"));
        S.test.error = rest.length ? `The rule has problems, so it cannot be tested yet: ${rest.map((e) => `${B.pathToWords(e.path)}: ${e.message}`).join(" ")}` : (errs.length ? "" : err.message);
        if (!rest.length && !errs.length) S.test.error = err.message;
        if (rest.length && S.view !== "text") { const m = B.mapErrors(rest, paths); S.nodeErrors = m.byNode; drawTree(); drawStepsIf(); }
      }
      S.test.busy = false;
      drawTest();
      focusKey("runtest");
    }

    // ---- save ---------------------------------------------------------------------------------------------------------------
    // `warnings` of a save: [{rule, path, message}]. The path points into the tree that was sent.
    function warningItems(res, tree) {
      const list = res && Array.isArray(res.warnings) ? res.warnings : [];
      return list.filter((w) => w && w.message).map((w) => {
        const leaf = nodeAtPath(tree, String(w.path || "").replace(/\.[a-z_]+$/, ""));
        return { message: String(w.message), where: leaf && leaf.type ? B.leafSentence(leaf, registry) : "" };
      });
    }
    function drawSaveBar() {
      clear(ui.saveBar);
      const label = S.ruleId ? "Save changes" : `Save rule (${mode() === "enforce" ? "Enforce" : "Log only"})`;
      const textBad = S.view === "text" && S.text.status !== "ok";
      ui.saveBar.appendChild(el("button", {
        type: "button", class: "sec-btn sec-btn-primary", id: "rb2-save", "data-fk": "save", text: S.saving ? "Saving…" : label,
        "aria-disabled": ariaBool(readOnly || S.saving || (!S.ruleId && usage && usage.at_limit)), "aria-describedby": "rb2-save-why",
        onclick: () => { if (!readOnly && !S.saving && !(!S.ruleId && usage && usage.at_limit)) save(); },
      }));
      ui.saveBar.appendChild(el("a", { class: "sec-btn sec-btn-ghost", href: S.ruleId ? "#rulebuilder2" : "#rules", text: S.ruleId ? "Close without saving" : "Cancel" }));
      const why = readOnly ? "Read-only: nothing can be saved here." : (!S.ruleId && usage && usage.at_limit ? "Rule limit reached." : (textBad ? "Make the expression valid first; saving uses the checked text." : ""));
      ui.saveBar.appendChild(el("p", { class: "rb2-hint", id: "rb2-save-why", text: why }));
    }
    function drawSummary() {
      clear(ui.summary);
      if (!S.summary.length) return;
      ui.summary.appendChild(el("p", { class: "rb2-summary-title", role: "alert", text: `The rule was not saved. ${S.summary.length === 1 ? "One thing needs" : S.summary.length + " things need"} your attention:` }));
      const ul = el("ul", { class: "rb2-errlist" });
      S.summary.forEach((s) => ul.appendChild(el("li", {}, [s.key ? el("button", { type: "button", class: "rb2-linkbtn", text: s.text, onclick: () => focusKey(s.key) }) : el("span", { text: s.text })])));
      ui.summary.appendChild(ul);
    }
    function showBlocked(kind) {
      clear(ui.blocked);
      ui.blocked.appendChild(unavailableNotice(kind));
    }

    async function save(confirmed = false, elseCode = null) {
      S.fieldErrors = {}; S.nodeErrors.clear(); S.summary = []; S.generalErrors = [];
      S.saveTried = true;
      let tree; let paths = {};
      if (S.view === "text") {
        for (let i = 0; i < 3 && S.text.status === "pending"; i++) await runParse();
        if (S.text.status !== "ok") { S.summary = [{ text: "The expression is not valid yet. Fix it first.", key: "expression" }]; drawSummary(); focusKey("expression"); return; }
        tree = S.text.tree;
      } else ({ tree, paths } = B.toTree(S.root, registry));
      const body = { name: S.name.trim(), event_type: S.eventType, severity: S.severity, conditions: tree, actions: cleanActions() };
      if (elseAvailable()) body.else_actions = cleanElse();
      if (excAvailable()) body.exceptions = S.exceptions.slice();
      // 1.9.1: always sent when offered (null = no filter), so clearing it is saved too
      if (filterAvailable()) body.trigger_filter = cleanFilter();
      if (!S.ruleId || mode() !== S.loadedRunState) body.run_state = mode();
      if (confirmed) body.confirm_enforce = true;
      if (elseCode) body.confirm_else = elseCode;
      S.saving = true; drawSaveBar();
      try {
        const res = S.ruleId ? await soc.put(`/rules/${S.ruleId}`, body) : await soc.post("/rules", body);
        S.saving = false;
        toast(S.ruleId ? "Rule saved." : "Rule created.");
        if (res && Array.isArray(res.notes) && res.notes.length) toast(String(res.notes[0]));
        const id = (res && res.id) || S.ruleId;
        const items = warningItems(res, tree);
        // 1.9.1: a change to a rule with Everything else actions put it back in Test mode. A backend of 1.9.0 never sends the flag.
        const reset = !!(res && res.reset_to_test_mode === true);
        if ((items.length || reset) && id) savedNotice = { gid: guildId(), id: Number(id), items, reset };
        // Without an id the page is not drawn again, so the warnings go on this one.
        clear(ui.saved);
        if (items.length && !id) { ui.saved.appendChild(warningNotice(items)); ui.saved.scrollIntoView({ block: "center" }); }
        document.dispatchEvent(new CustomEvent("bucky:soc-rule-created", { detail: { id, name: body.name } }));
        window.location.hash = id ? `#rulebuilder2/${id}` : "#rulebuilder2";
        if (id && S.ruleId === id) window.dispatchEvent(new HashChangeEvent("hashchange"));
      } catch (err) {
        S.saving = false;
        const errs = err.errors || [];
        if (err.status === 409 && errs.some((e) => e.path === "confirm_enforce")) {
          const names = (String(err.message).match(/\(([^)]*)\)/) || [null, ""])[1];
          drawSaveBar();
          const go = await confirmDialog({
            title: "Make this rule active?",
            message: `This rule will start taking real action when it matches${names ? ": " + names : ""}. Members can lose messages or get a timeout. You can set it back to Log only at any time.`,
            danger: true, confirmLabel: "Make it active",
          });
          if (go) return save(true, elseCode);
          return;
        }
        // 1.9.1: Everything else punishes. The server sends what it counted in Test mode and a code bound to those numbers.
        if (err.status === 409 && errs.some((e) => e.path === "confirm_else") && err.confirmElse) {
          drawSaveBar();
          const go = await confirmDialog({
            title: "Make Everything else active?", message: elseConfirmText(err.elseTest || {}, err.elseDestructive || []),
            danger: true, confirmLabel: "Make it active",
          });
          if (go) return save(true, err.confirmElse);
          return;
        }
        if (err.status === 503 && /0141/.test(err.message || "")) { showBlocked("column"); drawSaveBar(); window.scrollTo(0, 0); return; }
        handleSaveErrors(err, paths);
        drawSaveBar();
      }
    }

    // The Test mode numbers in one plain paragraph (confirmDialog shows text, never HTML).
    function elseConfirmText(t, destructive) {
      const label = (a) => ((registry.actions.find((x) => x.action === a) || {}).label || a);
      const what = destructive.map(label).join(", ") || "real actions";
      const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
      const counted = n(t.evaluated)
        ? `In Test mode, since your last change (at most ${n(t.days) || 7} days), ${n(t.evaluated)} events reached this rule. ${n(t.else)} of them (${t.else_percent ?? 0}%) went to Everything else, ${n(t.matched)} matched.`
        : "Bucky has not counted any events for this rule in Test mode yet, so there are no numbers to check.";
      return `${counted} Once active, Everything else will really do this on events like those: ${what}. The counts are in the incident list.`;
    }

    function handleSaveErrors(err, paths) {
      const errs = err.errors && err.errors.length ? err.errors : [{ path: "", message: err.message }];
      const summary = [];
      if (S.view !== "text") {
        const m = B.mapErrors(errs, paths);
        S.nodeErrors = m.byNode;
        const fieldKey = { name: "rb2-name", event_type: "rb2-event", severity: "rb2-severity", run_state: `mode:${mode()}` };
        for (const e of m.general) {
          const p = String(e.path || "");
          const slot = p.startsWith("exceptions") ? "exceptions" : (p.startsWith("trigger_filter") ? "trigger_filter" : (p || "general"));
          (S.fieldErrors[slot] = S.fieldErrors[slot] || []).push(e.message);
          summary.push({ text: e.message, key: fieldKey[p] || (p.startsWith("actions[") ? actionKey(p) : (p === "actions" ? "addaction" : (slot === "exceptions" ? "exc:kind" : (slot === "trigger_filter" ? (S.filter.length ? "flt:type:0" : "flt:add") : null)))) });
        }
        m.byNode.forEach((v, id) => {
          [...v.node, ...Object.entries(v.fields).flatMap(([f, ms]) => ms.map((x) => x))].forEach((text) => summary.push({ text, key: `${id}:${Object.keys(v.fields)[0] ? (v.fields.type ? "op" : "p:" + Object.keys(v.fields)[0]) : "field"}` }));
        });
        // the root group's own messages ("needs at least one condition", "too many conditions") belong to the card
        const rootErr = S.nodeErrors.get(S.root.id);
        if (rootErr) { rootErr.node.forEach((t) => (S.fieldErrors.conditions = S.fieldErrors.conditions || []).push(t)); }
      } else {
        for (const e of errs) {
          const p = String(e.path || "");
          if (p.startsWith("conditions")) { S.text.status = "invalid"; S.text.errors = errs.filter((x) => String(x.path).startsWith("conditions")); summary.push({ text: `${B.pathToWords(e.path)}: ${e.message}`, key: "expression" }); }
          else { (S.fieldErrors[p || "general"] = S.fieldErrors[p || "general"] || []).push(e.message); summary.push({ text: e.message, key: null }); }
        }
        drawTextStatus();
      }
      if (!summary.length) summary.push({ text: err.message, key: null });
      // Half-made rows come first, with a jump to the first one.
      const half = S.view === "text" ? [] : B.incompleteLeaves(S.root, registry);
      let jump = null; let halfText = "";
      if (half.length) {
        jump = `${half[0].leaf.id}:${half[0].missing[0].part}`;
        halfText = half.length === 1 ? "1 row is incomplete" : `${half.length} rows are incomplete`;
        summary.unshift({ text: halfText, key: jump });
      }
      S.summary = summary;
      if (!err.errors) toast(err.message || "Failed to save the rule", "err");
      drawRuleCard(); drawTree(); drawStepsIf(); drawActions(); drawSummary(); renderIfErrors(); if (S.view === "steps") drawReview();
      if (jump) toast(halfText, "err");
      // In Steps the message list is on Review: stay there, the first line jumps to the row.
      if (!jump || S.view === "steps") { ui.summary.focus(); return; }
      focusKey(jump);
      const row = root.querySelector(`[data-lid="${half[0].leaf.id}"]`);
      if (row) row.scrollIntoView({ block: "center" });
    }
    const actionKey = (p) => { const m = p.match(/^actions\[(\d+)\](?:\.(\w+))?/); const a = m && S.actions[Number(m[1])]; return a ? (m[2] && m[2] !== "action" ? `${a.id}:f:${m[2]}` : `${a.id}:action`) : null; };

    function renderIfErrors() {
      clear(ui.ifErrors);
      (S.fieldErrors.conditions || []).forEach((m) => ui.ifErrors.appendChild(el("p", { class: "rb2-err", role: "alert", text: m })));
    }

    // ---- the list of rules -------------------------------------------------------------------------------------------------
    function drawList() {
      clear(listCard);
      listCard.appendChild(cardHead("list", el("h2", { class: "rb2-h", id: "rb2-h-list", text: "Your rules" })));
      listCard.appendChild(blockTools.toolbar);
      if (!rules.length) { listCard.appendChild(el("p", { class: "rb2-hint", text: "No rules yet. The rule you build above will show up here." })); return; }
      const ul = el("ul", { class: "rb2-rules" });
      rules.forEach((r) => {
        const old = Array.isArray(r.conditions_json);
        ul.appendChild(el("li", { class: "rb2-rule" + (S.ruleId === Number(r.id) ? " rb2-rule-current" : ""), "data-rule-id": String(r.id) }, [
          el("div", { class: "rb2-rule-main" }, [
            blockTools.pick(r),
            el("span", { class: "rb2-rule-name", text: r.name }),
            el("span", { class: "rb2-note", text: ` ${r.event_type} · severity ${r.severity}` }),
          ]),
          el("div", { class: "rb2-rule-ctl" }, [
            el("span", { class: "rb2-state" + (r.run_state === "log_only" ? "" : " rb2-state-enforce"), text: r.run_state === "log_only" ? "Log only" : "Enforce" }),
            el("span", { class: "rb2-state", text: r.enabled ? "Enabled" : "Disabled" }),
            old ? el("span", { class: "rb2-state", text: "Old format" }) : null,
            el("a", { class: "sec-btn sec-btn-sm", href: `#rulebuilder2/${r.id}`, "aria-label": `${canEdit ? "Edit" : "View"} ${r.name}`, text: canEdit ? "Edit" : "View" }),
          ]),
        ]));
      });
      listCard.appendChild(ul);
      listCard.appendChild(el("p", { class: "rb2-hint" }, [el("a", { href: "#rulebuilder2", text: "Start a new rule" }), " · ", el("a", { href: "#rules", text: "Delete or switch rules on the Detection Rules page" })]));
    }

    // ---- everything that depends on the current rule --------------------------------------------------------------------
    function refreshDerived() {
      if (S.shownLock !== logOnlyWhy()) { drawMode(); drawSaveBar(); }
      drawMeter();
      drawReads();
      drawFlow();
      markStale();
      updateViewSwitch();
      updateStepCount();
      // the add / NOT buttons answer from the current size: refresh them without redrawing the rows
      root.querySelectorAll(".rb2-addbtn[data-fk^='add:'], .rb2-addbtn[data-fk^='addgroup:']").forEach((btn) => {
        const gid = btn.dataset.fk.split(":")[1];
        if (!B.findNode(S.root, gid)) return;
        const why = btn.dataset.fk.startsWith("addgroup:") ? breach(B.addGroupTo(gid)) : breach(B.addLeafTo(gid));
        btn.setAttribute("aria-disabled", ariaBool(!!why));
      });
    }

    // ---- first paint ---------------------------------------------------------------------------------------------------------
    ui.ifSub = el("p", { id: "rb2-if-sub", text: IF_SUB.rows });
    const ifMore = helpToggle(opened, "if", "conditions", [ui.ifSub, "Start with one condition, for example “Message text contains a link”, then add more or group them."]);
    ifCard.append(cardHead("if", el("h2", { class: "rb2-h", id: "rb2-h-if", tabindex: "-1", text: "If" }), ifMore), ifMore.panel);
    ifCard.appendChild(ui.chips);
    ifCard.appendChild(ui.meter);
    ifCard.appendChild(ui.ifErrors);
    ifCard.appendChild(ui.tree);
    ifCard.appendChild(el("div", { id: "rb2-expression-pane" }, [ui.textPane]));
    flowScreen = createFlowScreen({
      S, registry, limits, readOnly, ui, allowedTypes, allowedActions, mode, logOnlyWhy,
      drawTree: () => drawTree(), structural: (fk) => structural(fk),
      setEvent: (v) => {
        S.eventType = v; S.flow.triggerSet = true; S.nodeErrors.clear(); clearFieldError("event_type");
        S.filter = S.filter.filter((l) => !l.type || filterTypes().includes(l.type));
        drawTree(); drawActions(); drawTest(); drawRuleCard(); refreshDerived();
      },
      // 1.9.1: "Only run when" lives on the trigger card in Flow (the same box as in the other views, moved)
      filterAvailable: () => filterAvailable() || S.filter.length > 0,
      drawFilter: () => drawFilter(),
      filterTree: () => cleanFilter(),
      filterText: () => (cleanFilter() ? cleanFilter().conditions.map((c) => filterLabel(c.type)) : []),
      setName: (v) => { S.name = v; clearFieldError("name"); drawSaveBar(); },
      setRunState: (v) => { S.runState = v; clearFieldError("run_state"); drawMode(); drawSaveBar(); refreshDerived(); },
      actionsChanged: () => { S.fieldErrors = {}; S.summary = []; drawActions(); drawSummary(); refreshDerived(); },
      elseAvailable,
      elseChanged: () => { S.fieldErrors = {}; S.summary = []; drawActions(); drawSummary(); refreshDerived(); },
      conflicts: () => currentConflicts(),
      exceptionsText: () => S.exceptions.map(excName),
    });
    fieldset.insertBefore(flowScreen.pane, stepsPane);
    readsCard.appendChild(ui.reads);
    ui.textPane.hidden = true;
    // keep the right column in view while scrolling when it fits the screen, or nearly (then it scrolls on its own)
    const fitSide = () => { if (!root.contains(side)) { window.removeEventListener("resize", fitSide); return; } side.classList.toggle("rb2-stick", side.scrollHeight <= (window.innerHeight - 32) * 1.25); };
    window.addEventListener("resize", fitSide);
    if (window.ResizeObserver) new ResizeObserver(fitSide).observe(side);
    drawViewSwitch();
    drawRuleCard(); drawUsage(); drawTree(); drawReads(); drawActions(); drawTest(); drawSaveBar(); drawList(); fitSide();
    blockTools.ready.then(() => { if (!stale()) drawList(); });     // the buttons depend on GET /rules/transfer
    // The onboarding tour fills in a small rule through this event (`emit` of the step `soc-create`). Only on a NEW rule,
    // always as Log only whatever the template says, and shown as Rows so the visitor sees the whole rule and Save rule.
    // A newer render replaces this listener (the token), so a stale page never fills a form that is gone.
    if (document.__rb2Template) document.removeEventListener("bucky:rulebuilder-template", document.__rb2Template);
    document.__rb2Template = (e) => {
      const t = e && e.detail;
      if (stale() || readOnly || S.ruleId || !t || typeof t !== "object") return;
      const parsed = B.fromTree(t.conditions, registry);
      S.root = parsed.root; S.notes = parsed.notes || [];
      S.name = typeof t.name === "string" ? t.name : "";
      if (registry.events.some((x) => x.value === t.event_type)) S.eventType = t.event_type;
      if (SEVERITIES.some(([v]) => v === Number(t.severity))) S.severity = Number(t.severity);
      S.actions = B.actionsFromTree(t.actions || []);
      S.runState = "log_only";
      S.view = "rows";
      S.nodeErrors.clear(); S.summary = []; S.fieldErrors = {}; S.test.result = null; S.test.stale = false; S.undo = null;
      redrawAll();
    };
    document.addEventListener("bucky:rulebuilder-template", document.__rb2Template);
    // which view? A new rule starts in Steps; an existing one in the view you used last when it fits, otherwise Rows.
    const pref = readViewPref();
    let start = "steps";
    if (existing) start = pref === "text" && canText ? "text" : pref === "flow" ? "flow" : (pref === "steps" && SP.pastInStappen(B.toTree(S.root, registry).tree, registry).ok ? "steps" : "rows");
    if (start !== "rows") { S.view = "rows"; await setView(start, { heading: false, remember: false }); }
  },
};

// Everything comes from the API, so it goes in as text.
function warningNotice(items) {
  return el("div", { class: "rb2-savewarn", id: "rb2-save-warnings", role: "alert" }, [
    alertBox({ kind: "warn", title: `Rule saved, with ${items.length === 1 ? "1 warning" : `${items.length} warnings`}`, message: el("ul", {}, items.map((w) => el("li", {}, [
      w.where ? el("strong", { text: `${w.where}: ` }) : null,
      el("span", { text: w.message }),
    ]))) }),
  ]);
}

// 1.9.1: the backend put the rule back in Test mode because its conditions, If false actions or exceptions changed.
function resetNotice() {
  return el("div", { class: "rb2-savewarn", id: "rb2-reset-notice", role: "alert" }, [
    alertBox({ kind: "warn", title: "Reset to Test mode", message: el("div", {}, [
      el("p", { text: "You changed the conditions, Only run when, the Everything else actions or the exceptions of a rule with Everything else actions. It now only records what it would do." }),
      el("p", { text: "Check what it records, then set it to Enforce again." }),
    ]) }),
  ]);
}

function unavailableNotice(kind) {
  const why = kind === "column"
    ? "The database update for Log only / Enforce (migration 0141) has not been applied on this server yet."
    : "The backend has not been updated for it yet (rule registry v2).";
  return el("div", { class: "rb2-unavailable" }, [
    alertBox({ kind: "warn", icon: el("span", { text: "ⓘ" }), title: "The new rule builder is not available yet", message: el("div", {}, [
      el("p", { text: why }),
      el("p", { class: "sec-muted", text: "Nothing is wrong with your rules: the rules you have keep running. You can see and switch them on the Detection Rules page." }),
    ]) }),
    el("div", { class: "sec-actions" }, [el("a", { class: "sec-btn sec-btn-primary", id: "rb2-to-rules", href: "#rules", text: "Open Detection Rules" })]),
  ]);
}
