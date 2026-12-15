import { api, soc } from "../api.js";
import { el, pageHeader, table, badge, pager, errorState, fmtTime, debounce, openModal, shownNumber, numberLabel, toast } from "../ui.js";

const SEV = { 5: "bad", 4: "bad", 3: "warn", 2: "muted", 1: "muted" };
// 1.9.1: the reasons of "This is not right" (the backend knows exactly these) and the periods of the filter.
const REPORT_REASONS = [
  ["should_not_match", "It should not have matched"],
  ["wrong_action", "It matched, but the action was wrong"],
  ["other", "Something else"],
];
const REPORT_LABEL = Object.fromEntries(REPORT_REASONS);
const REPORT_MAX = 200;
const PERIOD_HOURS = { "24h": 24, "7d": 24 * 7, "30d": 24 * 30 };
const RESULT = {
  true: ["Matched", "ok", ""],
  false: ["Did not match", "muted", ""],
  unknown: ["Could not be judged", "warn", ""],
  not_checked: ["Not checked", "muted", "An earlier condition already decided the outcome, so this one was not looked at."],
};

// De lijst en het detail (sessie 27). Het patroon is dat van de lijsten van PagerDuty, Sentry, GitHub en Datadog:
// een tabel met een leesbare kolom "wat is er gebeurd", een klikbare rij (de hele rij, niet alleen een knop), en een
// zijpaneel met het detail dat de lijst niet past. Voor het toetsenbord: de rij zelf is focusbaar (Enter of spatie opent),
// het paneel is een dialoog met een focusval, Escape sluit en de focus gaat terug naar de rij.
export default {
  async render(root) {
    let page = 0, filters = { module: "", actor: "", severity: "", rule: "", kind: "", since: "" }, items = [];

    const load = async () => {
      const qs = new URLSearchParams({ page, per_page: 15 });
      for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
      const data = await api.get(`/incidents?${qs.toString()}`);
      items = data.items || [];
      // 1.9.1: a backend of 1.9.0 does not know `since` and sends everything; filter here too, so the list is never wrong.
      if (filters.since && PERIOD_HOURS[filters.since]) {
        const grens = Date.now() - PERIOD_HOURS[filters.since] * 3600 * 1000;
        items = items.filter((i) => !i.created_at || Date.parse(i.created_at) >= grens);
      }
      draw(data);
    };

    // SV2-MAN-003: anti_bots incidents carry two entities + an attribution status
    // in details.evidence. Render them explicitly so it is impossible to confuse
    // the added bot with the responsible member.
    const ATTR_TONE = { resolved: "ok", ambiguous: "warn", unresolved: "muted", unavailable: "bad" };
    const isAntiBot = (i) => i.module_key === "anti_bots";
    const ev = (i) => (i.details && i.details.evidence) || {};

    const executorCell = (i) => {
      if (!isAntiBot(i)) {
        return el("div", {}, [
          el("code", { text: i.actor_id || "?" }),
          i.actor_name ? el("div", { class: "sec-muted inc-actor-name", text: i.actor_name }) : null,
        ]);
      }
      const e = ev(i);
      const bot = e.added_bot_id || "?";
      const actor = e.responsible_actor_id;
      return el("div", {}, [
        el("div", {}, [el("span", { class: "sec-muted", text: "Added bot: " }), el("code", { text: String(bot) })]),
        el("div", {}, [el("span", { class: "sec-muted", text: "Responsible member: " }),
          actor ? el("code", { text: String(actor) }) : el("em", { class: "sec-muted", text: "unresolved" })]),
      ]);
    };
    const confidenceCell = (i) => {
      if (isAntiBot(i)) {
        const st = ev(i).attribution_status || "unresolved";
        return badge("attr: " + st, ATTR_TONE[st] || "muted");
      }
      return badge(i.attribution_confidence || "-", i.attribution_confidence === "confirmed" ? "ok" : "muted");
    };

    const ruleName = (r) => (r && r.name) || (r ? `Rule #${r.id}` : "");
    const ruleCell = (i) => {
      if (!i.rule) return el("span", { class: "sec-muted", text: "No rule" });
      return el("div", { class: "inc-rule-cell" }, [
        // De knop is voor schermlezers en voor de muis; toetsenbordgebruikers komen via de rij (tabindex -1: geen dubbele tabstop).
        el("button", { type: "button", class: "sec-link-btn inc-rule", tabindex: "-1", "aria-haspopup": "dialog",
          text: ruleName(i.rule), onclick: (e) => { e.stopPropagation(); open(i); } }),
        i.dry_run ? badge("Test", "brand") : null,
        i.rule.exists === false ? el("span", { class: "sec-muted inc-gone", text: "deleted" }) : null,
      ]);
    };
    const reasonCell = (i) => el("span", { class: "sec-muted", text: i.reason || (i.details && i.details.reason) || "-" });

    // ---- het detailpaneel ----------------------------------------------------------------------
    const guild = () => api.guildId();
    let sluitPaneel = null;

    const open = (incident) => {
      if (sluitPaneel) sluitPaneel();
      const host = document.getElementById("sec-modal-host");
      const body = el("div", { class: "inc-d-body", "aria-live": "polite" }, [el("p", { class: "sec-muted", text: "Loading the details..." })]);
      const closeBtn = el("button", { type: "button", class: "sec-btn sec-btn-ghost", "aria-label": "Close the incident details", text: "Close" });
      const panel = el("div", { class: "sec-modal sec-drawer", role: "dialog", "aria-modal": "true", "aria-labelledby": "inc-d-title" }, [
        el("div", { class: "inc-d-head" }, [el("h2", { id: "inc-d-title", class: "inc-d-title", text: `Incident ${numberLabel(incident)}` }), closeBtn]),
        body,
      ]);
      const onBackdrop = (e) => { if (e.target === host) sluit(); };
      const sluit = openModal(panel, {
        onClose: () => {
          if (host) host.removeEventListener("click", onBackdrop);
          document.documentElement.classList.remove("inc-lock");
          sluitPaneel = null;
          const rij = root.querySelector(`tr[data-incident-id="${incident.id}"]`);
          if (rij) rij.focus();
        },
      });
      sluitPaneel = sluit;
      document.documentElement.classList.add("inc-lock");   // de pagina erachter scrollt niet zolang het paneel open is
      if (host) host.addEventListener("click", onBackdrop);
      closeBtn.addEventListener("click", () => sluit());
      closeBtn.focus();
      const laad = (focusSel) => api.get(`/incidents/${encodeURIComponent(incident.id)}`).then(
        (d) => {
          if (d && d.number != null) panel.querySelector("#inc-d-title").textContent = `Incident ${numberLabel(d)}`;
          body.replaceChildren(...detail(d, sluit, laad));
          const doel = focusSel && body.querySelector(focusSel);
          if (doel) doel.focus();
        },
        (err) => body.replaceChildren(el("p", { class: "sec-muted", role: "alert",
          text: err && err.status === 404 ? "This incident is no longer available." : (err && err.message) || "The details could not be loaded." })),
      );
      laad();
    };

    // ---- 1.9.1: the timeline ----------------------------------------------------------------------
    // After Datadog's incident timeline and Sentry's activity feed: one cell per step, oldest first, each with when,
    // who and what. Only what the incident already holds; never the message itself.
    const runLabel = (s) => (s === "log_only" ? "Test mode" : s === "enforce" ? "Enforce" : null);
    const tijdlijn = (d) => {
      const cellen = [];
      const cel = (wanneer, soort, kids) => cellen.push(el("li", { class: "inc-tl-cell", "data-step": soort }, [
        el("span", { class: "inc-tl-when", text: wanneer ? fmtTime(wanneer) : "" }),
        el("div", { class: "inc-tl-what" }, kids),
      ]));
      const wie = d.actor && d.actor.id ? (d.actor.name ? `${d.actor.name} (${d.actor.id})` : d.actor.id) : "an unknown member";
      const telling = d.else_summary && Number.isInteger(d.else_summary.evaluated) ? d.else_summary : null;
      if (telling) {
        // 1.9.1: one row per window of Everything else in Test mode, not one per message. Numbers and ids only.
        const pct = telling.evaluated ? Math.round((1000 * telling.else) / telling.evaluated) / 10 : 0;
        cel(d.created_at, "event", [el("strong", { text: "Counted: " }),
          el("span", { text: `${telling.evaluated} ${String(d.event_type || "event").replace(/_/g, " ")} events reached this rule in this window. ${telling.else} (${pct}%) went to Everything else, ${telling.matched || 0} matched.` })]);
        const vb = (telling.examples || []).map((x) => [x.user_id && `member ${x.user_id}`, x.channel_id && `channel ${x.channel_id}`].filter(Boolean).join(" in ")).filter(Boolean);
        if (vb.length) cel(null, "event", [el("strong", { text: "Examples: " }), el("span", { text: `${vb.join("; ")}.` })]);
      } else {
        cel(d.created_at, "event", [el("strong", { text: "Event: " }),
          el("span", { text: `${String(d.event_type || "event").replace(/_/g, " ")} by ${wie}${d.channel_id ? ` in channel ${d.channel_id}` : ""}.` })]);
      }
      if (d.rule) {
        const naam = d.rule.name ? `"${d.rule.name}"` : `#${d.rule.id}`;
        const tak = telling ? "counted its Everything else in Test mode" : d.branch === "if_false" ? "did not match, so its Everything else actions ran" : d.branch === "if_true" ? "matched (If true)" : "fired";
        cel(d.created_at, "rule", [el("strong", { text: "Rule: " }), el("span", { text: `${naam} ${tak}.` })]);
      }
      const namen = (d.actions || []).map((a) => a.label + (a.outcome ? ` (${a.outcome})` : ""));
      if (d.dry_run) {
        cel(d.created_at, "action", [badge("Test mode", "brand"), el("span", { text: namen.length ? ` Nothing was done. It would have: ${namen.join(", ")}.` : " Nothing was done." })]);
      } else if (d.actions_kind === "done") {
        cel(d.created_at, "action", [badge("Enforce", "warn"), el("span", { text: namen.length ? ` Did: ${namen.join(", ")}.` : " No actions." })]);
      }
      for (const r of d.reports || []) {
        cel(r.at, "report", [el("strong", { text: "Reported as not right" }),
          el("span", { text: `${r.by ? ` by ${r.by}` : ""}: ${REPORT_LABEL[r.reason] || "Something else"}.` }),
          r.note ? el("p", { class: "inc-tl-note", text: r.note }) : null]);
      }
      return el("ol", { class: "inc-tl", "aria-label": "Timeline, oldest first" }, cellen);
    };

    // ---- 1.9.1: one-off actions -------------------------------------------------------------------
    // Only when the backend says it has them (`one_off`); a backend of 1.9.0 does not, and then there is nothing here.
    const eenmalig = (d, laad) => {
      const out = [el("h3", { class: "inc-d-h", text: "Act on this incident" })];
      const fout = el("p", { class: "inc-act-err", role: "alert", hidden: "" });
      const toonFout = (err) => { fout.textContent = (err && err.message) || "That did not work."; fout.hidden = false; };
      const knoppen = el("div", { class: "sec-actions inc-acts" });
      const uitklap = [];
      // Same right as editing a rule; a read-only viewer does not get the button (the backend refuses it anyway).
      if (d.one_off.rule_test_mode && !api.isReadOnly()) {
        // The confirmation stays inside the panel: the page has one modal host, and a confirm dialog there would close it.
        const b = el("button", { type: "button", class: "sec-btn", id: "inc-act-testmode", "aria-expanded": "false",
          "aria-controls": "inc-testmode-confirm", text: "Put the rule in Test mode" });
        const ja = el("button", { type: "button", class: "sec-btn sec-btn-primary", id: "inc-testmode-yes", text: "Put it in Test mode" });
        const nee = el("button", { type: "button", class: "sec-btn sec-btn-ghost", id: "inc-testmode-no", text: "Cancel" });
        const vraag = el("div", { class: "inc-report", id: "inc-testmode-confirm", role: "group", "aria-labelledby": "inc-testmode-q", hidden: "" }, [
          el("p", { id: "inc-testmode-q", class: "inc-confirm-q", text: "Put this rule in Test mode?" }),
          el("p", { class: "sec-muted inc-note", text: "The rule keeps running, but only records what it would do. You can set it to Enforce again in the Rule Builder." }),
          el("div", { class: "inc-acts" }, [ja, nee]),
        ]);
        const zet = (open) => { vraag.hidden = !open; b.setAttribute("aria-expanded", open ? "true" : "false"); (open ? ja : b).focus(); };
        b.addEventListener("click", () => zet(vraag.hidden));
        nee.addEventListener("click", () => zet(false));
        ja.addEventListener("click", async () => {
          ja.disabled = true;           // one click is one request
          try {
            await api.post(`/incidents/${encodeURIComponent(d.id)}/rule-test-mode`, {});
            toast("The rule is in Test mode now. The bot follows within about 30 seconds.");
            laad("#inc-act-report");
          } catch (err) { ja.disabled = false; toonFout(err); }
        });
        uitklap.push(vraag);
        knoppen.appendChild(b);
      }
      const melden = el("button", { type: "button", class: "sec-btn", id: "inc-act-report", "aria-expanded": "false",
        "aria-controls": "inc-report-form", text: "This is not right" });
      knoppen.appendChild(melden);
      out.push(knoppen, ...uitklap);

      const reden = el("select", { class: "sec-select", id: "inc-report-reason" }, [
        el("option", { value: "", text: "Pick a reason" }), ...REPORT_REASONS.map(([v, t]) => el("option", { value: v, text: t }))]);
      const notitie = el("textarea", { class: "sec-input inc-report-note", id: "inc-report-note", maxlength: String(REPORT_MAX), rows: "3",
        "aria-describedby": "inc-report-hint" });
      const teller = el("span", { class: "sec-muted", text: `0 / ${REPORT_MAX}` });
      notitie.addEventListener("input", () => { teller.textContent = `${notitie.value.length} / ${REPORT_MAX}`; });
      const stuur = el("button", { type: "submit", class: "sec-btn sec-btn-primary", id: "inc-report-send", text: "Send to the rule managers" });
      const form = el("form", { class: "inc-report", id: "inc-report-form", hidden: "", novalidate: "" }, [
        el("label", { for: "inc-report-reason", text: "What is wrong?" }), reden,
        el("label", { for: "inc-report-note", text: "Note (optional)" }), notitie,
        el("p", { class: "sec-muted inc-note", id: "inc-report-hint", text: `Plain text, at most ${REPORT_MAX} characters. Do not paste the message itself.` }),
        el("div", { class: "inc-report-row" }, [teller, stuur]),
      ]);
      melden.addEventListener("click", () => {
        const open = form.hidden;
        form.hidden = !open;
        melden.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) reden.focus();
      });
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        fout.hidden = true;
        const tekst = notitie.value.trim();
        if (!reden.value) { toonFout({ message: "Pick a reason first." }); reden.focus(); return; }
        if (/[<>]/.test(tekst)) { toonFout({ message: "The note cannot contain < or >." }); notitie.focus(); return; }
        stuur.disabled = true;          // one click is one report (the backend also keeps one per person per incident)
        try {
          const res = await api.postAsViewer(`/incidents/${encodeURIComponent(d.id)}/report`, tekst ? { reason: reden.value, note: tekst } : { reason: reden.value });
          toast(res && res.already_reported ? "You already reported this incident." : "Sent. The rule managers can see it on this incident.");
          laad("#inc-act-report");
        } catch (err) { stuur.disabled = false; toonFout(err); }
      });
      out.push(form, fout);
      return out;
    };

    const veld = (label, ...kids) => [el("dt", { text: label }), el("dd", {}, kids)];
    const detail = (d, sluit, laad) => {
      const out = [];
      const ruleKids = [];
      if (!d.rule) {
        ruleKids.push(el("span", { class: "sec-muted", text: "This incident did not come from a rule." }));
      } else if (d.rule.exists) {
        // tabindex 0: Safari en WebKit slaan gewone links over bij Tab, en dan bereikt de focusval van openModal zijn laatste element nooit.
        ruleKids.push(el("a", { class: "inc-link", tabindex: "0", href: `#rulebuilder2/${encodeURIComponent(d.rule.id)}`, onclick: () => sluit(),
          text: ruleName(d.rule) }), el("span", { class: "sec-muted", text: ` (rule #${d.rule.id})` }));
      } else {
        ruleKids.push(el("span", { text: d.rule.name_when_it_fired ? `"${d.rule.name_when_it_fired}" ` : `Rule #${d.rule.id} ` }),
          el("p", { class: "sec-muted inc-gone-note", text: "This rule has been deleted, so there is nothing to open. This is what it was called when it fired." }));
      }
      out.push(el("div", { class: "inc-d-badges" }, [
        d.dry_run ? badge("Test (Log only)", "brand") : badge("Live", "muted"),
        badge("sev " + d.severity, SEV[d.severity] || "muted"),
      ]));
      if (d.reason) out.push(el("p", { class: "inc-d-reason", text: d.reason }));
      out.push(el("h3", { class: "inc-d-h", text: "Timeline" }), tijdlijn(d));
      if (d.rule && runLabel(d.rule.run_state)) out.push(el("p", { class: "sec-muted inc-note", id: "inc-rule-now", text: `The rule is in ${runLabel(d.rule.run_state)} now.` }));
      if (d.one_off && typeof d.one_off === "object") out.push(...eenmalig(d, laad));
      const exec = d.actor && d.actor.id ? [el("code", { text: d.actor.id }), d.actor.name ? el("span", { class: "sec-muted", text: ` ${d.actor.name}` }) : null]
        : [el("span", { class: "sec-muted", text: "Unknown" })];
      const msg = d.message_id ? [el("code", { text: d.message_id })] : [el("span", { class: "sec-muted", text: "No message on this event" })];
      const chan = d.channel_id ? [el("code", { text: d.channel_id })] : [el("span", { class: "sec-muted", text: "No channel on this event" })];
      out.push(el("dl", { class: "inc-dl" }, [
        ...veld("Rule", ...ruleKids),
        ...veld("Mode", el("span", { text: d.dry_run ? "Test (Log only): nothing was done" : "Live" })),
        ...veld("Event", el("code", { text: d.event_type || "-" })),
        ...veld("Channel", ...chan),
        ...veld("Message", ...msg),
        ...veld("Executor", ...exec),
        ...veld("When", el("span", { text: fmtTime(d.created_at) })),
      ]));
      if (d.discord_link) {
        out.push(el("p", {}, [el("a", { class: "inc-link", tabindex: "0", href: d.discord_link, target: "_blank", rel: "noopener noreferrer",
          text: d.message_id ? "Open the message in Discord" : "Open the channel in Discord" })]));
      }
      out.push(el("h3", { class: "inc-d-h", text: "Conditions" }));
      if (d.conditions && d.conditions.length) {
        out.push(el("ul", { class: "inc-list" }, d.conditions.map((c) => {
          const [text, tone, uitleg] = RESULT[c.result] || RESULT.unknown;
          return el("li", {}, [el("span", { class: "inc-cond-name", text: c.label }), badge(text, tone),
            uitleg ? el("span", { class: "sec-muted inc-explain", text: uitleg }) : null]);
        })));
        out.push(el("p", { class: "sec-muted inc-note", text: "Only the type and the outcome of each condition are kept, never the message itself." }));
      } else {
        out.push(el("p", { class: "sec-muted", text: "This incident was recorded before conditions were kept, so there is nothing to show here." }));
      }
      out.push(el("h3", { class: "inc-d-h", text: d.actions_kind === "would_do" ? "What the rule would have done" : "What the rule did" }));
      if (d.actions && d.actions.length) {
        out.push(el("ul", { class: "inc-list" }, d.actions.map((a) =>
          el("li", {}, [el("span", { class: "inc-cond-name", text: a.label }), a.outcome ? el("span", { class: "sec-muted", text: a.outcome }) : null]))));
        if (d.actions_kind === "would_do") out.push(el("p", { class: "sec-muted inc-note", text: "This was a test, so none of these ran." }));
      } else {
        out.push(el("p", { class: "sec-muted", text: d.actions_kind === "unknown" ? "This incident was recorded before actions were kept." : "No actions." }));
      }
      return out;
    };

    // ---- de lijst ------------------------------------------------------------------------------
    const draw = (data) => {
      const wrap = table([
        { label: "#", render: (i) => shownNumber(i) },
        { label: "Rule", render: ruleCell },
        { label: "Event / module", render: (i) => i.module_key || i.event_type },
        { label: "Severity", render: (i) => badge("sev " + i.severity, SEV[i.severity] || "muted") },
        { label: "Reason", render: reasonCell },
        { label: "Executor / Entities", render: executorCell },
        { label: "Confidence", render: confidenceCell },
        { label: "When", render: (i) => el("span", { text: fmtTime(i.created_at) }) },
      ], items, (i) => ({
        class: "inc-row", tabindex: "0", "data-incident-id": i.id,
      }));
      for (const tr of wrap.querySelectorAll("tbody tr.inc-row")) {
        const i = items.find((x) => String(x.id) === tr.getAttribute("data-incident-id"));
        tr.addEventListener("click", (e) => { if (!e.target.closest("a, button")) open(i); });
        tr.addEventListener("keydown", (e) => {
          if (e.target !== tr) return;
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(i); }
        });
      }
      root.querySelector("#inc-body").replaceChildren(wrap, pager(page, items.length >= 15, (p) => { page = p; load(); }));
    };

    try {
      root.appendChild(pageHeader("Incidents", "Every detection, newest first. Select a row, or press Enter on it, to see what happened. Filter and page server-side."));
      const modIn = el("input", { class: "sec-input", placeholder: "module key…", "aria-label": "Filter by module key" });
      const actIn = el("input", { class: "sec-input", placeholder: "executor id…", "aria-label": "Filter by executor id" });
      const sevSel = el("select", { class: "sec-select", "aria-label": "Filter by severity" },
        [el("option", { value: "", text: "Any severity" }), 1, 2, 3, 4, 5].map((s) => s instanceof Node ? s : el("option", { value: s, text: "sev " + s })));
      const ruleSel = el("select", { class: "sec-select", "aria-label": "Filter by rule" }, [el("option", { value: "", text: "Any rule" })]);
      const kindSel = el("select", { class: "sec-select", "aria-label": "Filter by test or real" }, [
        el("option", { value: "", text: "Test and real" }), el("option", { value: "test", text: "Test only" }), el("option", { value: "real", text: "Real only" })]);
      const sinceSel = el("select", { class: "sec-select", id: "inc-since", "aria-label": "Filter by period" }, [
        el("option", { value: "", text: "Any time" }), el("option", { value: "24h", text: "Last 24 hours" }),
        el("option", { value: "7d", text: "Last 7 days" }), el("option", { value: "30d", text: "Last 30 days" })]);
      const apply = debounce(() => {
        filters = { module: modIn.value.trim(), actor: actIn.value.trim(), severity: sevSel.value, rule: ruleSel.value, kind: kindSel.value, since: sinceSel.value };
        page = 0; load();
      });
      modIn.addEventListener("input", apply); actIn.addEventListener("input", apply);
      for (const s of [sevSel, ruleSel, kindSel, sinceSel]) s.addEventListener("change", apply);
      root.appendChild(el("div", { class: "sec-toolbar" }, [modIn, actIn, sevSel, ruleSel, kindSel, sinceSel]));
      root.appendChild(el("div", { id: "inc-body" }));
      // De regels voor het filter: wie de lijst mag lezen mag ook de regels lezen. Lukt het niet, dan blijft het filter leeg.
      soc.get("/rules").then((r) => {
        const lijst = Array.isArray(r) ? r : (r && r.rules) || [];
        for (const x of lijst) if (x && x.id != null) ruleSel.appendChild(el("option", { value: x.id, text: x.name || `Rule #${x.id}` }));
        if (lijst.length === 0) ruleSel.hidden = true;
      }, () => { ruleSel.hidden = true; });
      await load();
    } catch (err) { errorState(root, err, () => this.render(root)); }
  },
};
