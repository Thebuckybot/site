// The role / channel picker of the rule builder: a searchable list from GET /api/security/<gid>/directory.
//
// The value is ALWAYS the id as a string. The list only helps you find it:
//   * names that are the same stay separate entries (they are told apart by the id);
//   * a saved id that is not in the list gets a yellow warning and blocks nothing;
//   * no list (503, an older backend, or `stale: true`) = a plain field to paste the id, with the reason.
// Everything from the API goes in as TEXT.
import { api } from "./api.js";
import { el, debounce } from "./ui.js";

const ID = /^\d{15,22}$/;
const SERVER_PAGE = 50;       // the directory answers at most this many; `q` searches the rest by name

const isItem = (i) => i && typeof i.id === "string" && typeof i.name === "string";

async function fetchDirectory(kind, q) {
  const json = await api.getRaw(`/directory?kind=${kind}&q=${encodeURIComponent(q)}`);
  const body = json && json.data && Array.isArray(json.data.items) ? json.data : json;
  if (!body || !Array.isArray(body.items)) throw Object.assign(new Error("no list"), { status: 503 });
  return body;
}

// Roles as Discord lists them (highest first); channels top to bottom.
function sortItems(kind, items) {
  const pos = (i) => Number(i.position) || 0;
  return items.slice().sort((a, b) => (kind === "role" ? pos(b) - pos(a) : pos(a) - pos(b)) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** One directory per page render: each kind is fetched once; the next render asks again. */
export function createDirectory() {
  const state = new Map();                                   // kind -> {status: loading|ok|stale|unavailable, items}
  const waiting = new Map();
  function load(kind) {
    if (waiting.has(kind)) return waiting.get(kind);
    state.set(kind, { status: "loading", items: [] });
    const p = fetchDirectory(kind, "").then(
      (body) => ({ status: body.stale ? "stale" : "ok", partial: body.items.length >= SERVER_PAGE, items: sortItems(kind, body.items.filter(isItem)) }),
      () => ({ status: "unavailable", items: [] }),
    ).then((s) => { state.set(kind, s); return s; });
    waiting.set(kind, p);
    return p;
  }
  return { load, peek: (kind) => state.get(kind) || null, search: (kind, q) => fetchDirectory(kind, q).then((b) => b.items.filter(isItem)) };
}

const displayName = (kind, item) => (kind === "channel" && item.type !== "category" && item.type !== "voice" ? `#${item.name}` : item.name);
const metaOf = (kind, item) => (kind === "channel" ? String(item.type || "") : (item.managed ? "managed" : ""));

const fallbackText = (kind, status) => `The ${kind} list is ${status === "stale" ? "out of date" : "not available"} right now, so paste the ${kind} id (Developer Mode, right-click, Copy ID).`;

/**
 * A control for one id. `onPick(id)` is called for every change.
 * Returns the wrapper; the focusable control inside it carries `id` and `data-fk` in every shape.
 */
export function pickerControl({ directory, kind, id, fk, label, value, onPick }) {
  const wrap = el("div", { class: "rb2-pick", "data-kind": kind });
  let current = String(value || "");
  const control = () => wrap.querySelector(`#${CSS.escape(id)}`);

  function plainInput(why) {
    const input = el("input", { class: "sec-input", id, "data-fk": fk, type: "text", inputmode: "numeric", autocomplete: "off", spellcheck: "false",
      "aria-label": label, placeholder: `${kind} id` });
    input.value = current;
    input.addEventListener("input", () => { current = input.value; onPick(current); });
    return [input, why ? el("p", { class: "rb2-pick-why", text: why }) : null];
  }

  function combo(state) {
    const found = state.items.find((i) => i.id === current);
    const trigger = el("button", { type: "button", class: "sec-select rb2-pick-btn", id, "data-fk": fk, role: "combobox", "aria-haspopup": "listbox", "aria-expanded": "false",
      "aria-label": `${label}: ${found ? `${found.name}, id ${found.id}` : (current ? `id ${current}` : "nothing chosen")}`, "data-value": current }, [
      el("span", { class: "rb2-pick-name", text: found ? displayName(kind, found) : (current || `Choose a ${kind}…`) }),
      found ? el("small", { class: "rb2-pick-id", text: found.id }) : null,
    ]);
    trigger.addEventListener("click", () => (wrap.querySelector(".rb2-pick-pop") ? close(true) : open(state)));
    trigger.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(state); } });
    const missing = current && !found && ID.test(current);
    // A full page is not the whole server: then a missing id proves nothing.
    const note = !missing ? null : state.partial
      ? el("p", { class: "rb2-pick-why", text: `This ${kind} is not among the first ${SERVER_PAGE} listed, so its name is not shown. The id is kept.` })
      : el("p", { class: "rb2-pick-warn", role: "status", text: `Warning: this ${kind} no longer exists on this server.` });
    return [trigger, note];
  }

  function draw() {
    // Attributes the builder puts on the control (errors, half-made rows) survive a change of shape.
    const old = control();
    const keep = old ? ["aria-invalid", "aria-describedby", "data-miss"].map((a) => [a, old.getAttribute(a)]).filter(([, v]) => v !== null) : [];
    const hadFocus = wrap.contains(document.activeElement);
    const state = directory.peek(kind);
    const status = state ? state.status : "loading";
    const kids = status === "ok" ? combo(state) : plainInput(status === "loading" ? "" : fallbackText(kind, status));
    wrap.replaceChildren(...kids.filter(Boolean));
    const c = control();
    for (const [a, v] of keep) c.setAttribute(a, v);
    if (hadFocus) c.focus();
  }

  let outside = null;
  function close(refocus) {
    const pop = wrap.querySelector(".rb2-pick-pop");
    if (outside) { document.removeEventListener("pointerdown", outside, true); outside = null; }
    if (!pop) return;
    pop.remove();
    const c = control();
    if (c) { c.setAttribute("aria-expanded", "false"); if (refocus) c.focus(); }
  }

  function open(state) {
    if (wrap.querySelector(".rb2-pick-pop")) return;
    const listId = `${id}-list`;
    const search = el("input", { class: "sec-input rb2-pick-search", type: "text", autocomplete: "off", spellcheck: "false", autocapitalize: "off",
      role: "combobox", "aria-expanded": "true", "aria-controls": listId, "aria-autocomplete": "list", "aria-label": `Search ${kind}s by name or id`, placeholder: `Search ${kind}s…` });
    const list = el("ul", { class: "rb2-pick-list", id: listId, role: "listbox", "aria-label": `${kind}s` });
    const note = el("p", { class: "rb2-pick-note", role: "status" });
    const pop = el("div", { class: "rb2-pick-pop" }, [search, list, note]);
    let pool = state.items.slice();
    let shown = [];
    let at = 0;

    const mark = () => {
      [...list.children].forEach((li, i) => li.classList.toggle("rb2-pick-at", i === at));
      const li = list.children[at];
      if (li) { search.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
      else search.removeAttribute("aria-activedescendant");
    };
    const choose = (pickedId) => {
      current = pickedId;
      close(false);
      draw();
      control().focus();
      onPick(current);
    };
    const render = () => {
      const q = search.value.trim().toLowerCase();
      const name = q.replace(/^[#@]/, "");
      const hits = pool.filter((i) => !q || i.name.toLowerCase().includes(name) || i.id.includes(q));
      shown = hits.map((i) => ({ id: i.id, name: displayName(kind, i), meta: metaOf(kind, i) }));
      if (ID.test(q) && !pool.some((i) => i.id === q)) shown.push({ id: q, name: "Use this id", meta: "not in the list" });
      at = Math.max(0, shown.findIndex((i) => i.id === current));
      list.replaceChildren(...shown.map((it, n) => {
        const li = el("li", { role: "option", id: `${id}-o${n}`, "data-id": it.id, "aria-selected": it.id === current ? "true" : "false" }, [
          el("span", { class: "rb2-pick-name", text: it.name }),
          it.meta ? el("span", { class: "rb2-pick-meta", text: it.meta }) : null,
          el("small", { class: "rb2-pick-id", text: it.id }),
        ]);
        li.addEventListener("mousedown", (e) => e.preventDefault());     // the search box keeps the focus
        li.addEventListener("click", () => choose(it.id));
        return li;
      }));
      note.textContent = !shown.length ? `No ${kind} matches. You can also paste a ${kind} id.`
        : (state.partial && !q ? `Showing the first ${hits.length}. Type a name to find others.` : `${shown.length} ${kind}${shown.length === 1 ? "" : "s"}`);
      mark();
    };
    // The backend may hold more than its first answer: ask it too and add what is new.
    const askServer = debounce(() => {
      const q = search.value.trim();
      if (!q) return;
      directory.search(kind, q).then((items) => {
        const known = new Set(pool.map((i) => i.id));
        const extra = items.filter((i) => !known.has(i.id));
        if (!extra.length || !pop.isConnected) return;
        pool = pool.concat(extra); state.items.push(...extra); render();
      }, () => {});
    }, 250);

    search.addEventListener("input", () => { render(); askServer(); });
    search.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (shown.length) { at = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length; mark(); } }
      else if (e.key === "Enter") { e.preventDefault(); if (shown[at]) choose(shown[at].id); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "Tab") close(true);                              // Tab then moves on from the control itself
    });
    wrap.appendChild(pop);
    control().setAttribute("aria-expanded", "true");
    outside = (e) => { if (!wrap.contains(e.target)) close(false); };
    document.addEventListener("pointerdown", outside, true);
    render();
    // keep the list on the screen
    const over = pop.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
    if (over > 0) pop.style.left = `${-Math.ceil(over)}px`;
    search.focus();
  }

  draw();
  if (!directory.peek(kind) || directory.peek(kind).status === "loading") {
    directory.load(kind).then(() => {
      const c = control();
      // never swap the field away from under someone who is typing in it
      if (c && c === document.activeElement && c.tagName === "INPUT") c.addEventListener("blur", () => draw(), { once: true });
      else draw();
    });
  }
  return wrap;
}
