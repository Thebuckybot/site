import { api, soc } from "../api.js";
import { el, pageHeader, table, badge, pager, errorState, fmtTime, debounce, openModal, shownNumber, numberLabel } from "../ui.js";

const SEV = { 5: "bad", 4: "bad", 3: "warn", 2: "muted", 1: "muted" };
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
    let page = 0, filters = { module: "", actor: "", severity: "", rule: "", kind: "" }, items = [];

    const load = async () => {
      const qs = new URLSearchParams({ page, per_page: 15 });
      for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
      const data = await api.get(`/incidents?${qs.toString()}`);
      items = data.items || [];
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
      api.get(`/incidents/${encodeURIComponent(incident.id)}`).then(
        (d) => {
          if (d && d.number != null) panel.querySelector("#inc-d-title").textContent = `Incident ${numberLabel(d)}`;
          body.replaceChildren(...detail(d, sluit));
        },
        (err) => body.replaceChildren(el("p", { class: "sec-muted", role: "alert",
          text: err && err.status === 404 ? "This incident is no longer available." : (err && err.message) || "The details could not be loaded." })),
      );
    };

    const veld = (label, ...kids) => [el("dt", { text: label }), el("dd", {}, kids)];
    const detail = (d, sluit) => {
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
      const apply = debounce(() => {
        filters = { module: modIn.value.trim(), actor: actIn.value.trim(), severity: sevSel.value, rule: ruleSel.value, kind: kindSel.value };
        page = 0; load();
      });
      modIn.addEventListener("input", apply); actIn.addEventListener("input", apply);
      for (const s of [sevSel, ruleSel, kindSel]) s.addEventListener("change", apply);
      root.appendChild(el("div", { class: "sec-toolbar" }, [modIn, actIn, sevSel, ruleSel, kindSel]));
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
