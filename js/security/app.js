// Security Center bootstrap: wires the shell, grouped sidebar, routing, refresh.
// Every section — including SOC and the Rule Builder — is a lazily-imported page
// module exporting { render(root) }. Navigation only ever swaps the workspace;
// it never leaves the Security Center.
import { guildId, api } from "./api.js";
import { el, clear } from "./ui.js";
import { buildSidebar, setActive, sectionLabel, isInternal, verbergSecties, kopVan } from "./router.js";
import { zoekveld, gebruiker, boventitel, boventitelZodra, serverKop, serverWissel } from "../dashboard_zij.js";
import { haalFeatures } from "../features.js";

// One place renders the read-only INDICATOR, driven by the server's /me tier. It
// adds the `sec-readonly` body class (which drives the write-hiding safety net) and
// a small pill inside the EXISTING topbar actions. It deliberately does NOT inject a
// banner or any new child into the `.sec-app` grid — a third grid item would break
// the two-column auto-placement and displace the sidebar/main (SV2-READONLY-002).
// The pill lives in `.sec-main`'s flow, so grid geometry is byte-identical to
// Administrator mode; the only visual differences are hidden write controls + pill.
async function applyReadonlyIndicator() {
  try {
    const perms = await api.me();
    if (!perms || perms.can_edit) return;
    document.body.classList.add("sec-readonly");
    if (document.getElementById("sec-readonly-pill")) return;
    const pill = el("span", {
      id: "sec-readonly-pill", class: "sec-readonly-pill", role: "status",
      title: "Read-only access - only the server owner or a whitelisted Security Admin can make changes.",
    }, [
      el("span", { class: "ic", "aria-hidden": "true", text: "🔒" }),
      el("span", { text: "Read Only" }),
    ]);
    const actions = document.querySelector(".sec-top-actions");
    const refresh = document.getElementById("sec-refresh");
    if (actions && refresh) actions.insertBefore(pill, refresh);
    else if (actions) actions.appendChild(pill);
  } catch (_) { /* non-fatal: reads still work, writes 403 server-side */ }
}

const appEl = document.getElementById("sec-app");
const nav = document.getElementById("sec-nav");
const content = document.getElementById("sec-content");
const breadcrumb = document.getElementById("sec-breadcrumb");

function currentKey() {
  // "#rulebuilder2/12" opens the builder on rule 12: only what comes before the first "/" is the section.
  // "#rulebuilder" is the address of the former builder (bookmarks, rule-builder.html); it now leads to the one builder.
  const hash = window.location.hash || "#overview";
  if (/^#rulebuilder(\/|$)/.test(hash)) {
    const naar = hash.replace(/^#rulebuilder/, "#rulebuilder2");
    window.history.replaceState(null, "", window.location.pathname + window.location.search + naar);
    return "rulebuilder2";
  }
  const key = hash.slice(1).split("/")[0];
  return isInternal(key) ? key : "overview";
}

function setBreadcrumb(key) {
  clear(breadcrumb);
  breadcrumb.appendChild(el("a", { class: "crumb-root crumb-link", href: "#overview", text: "Security" }));
  breadcrumb.appendChild(el("span", { class: "sep crumb-root", text: "/" }));
  breadcrumb.appendChild(el("span", { text: sectionLabel(key) }));
}

function navigate(key) {
  // Internal-only: switching a section just updates the hash; the hashchange
  // handler swaps the workspace inside the same shell.
  window.location.hash = "#" + key;
}

async function loadSection(key) {
  setActive(nav, key);
  setBreadcrumb(key);
  clear(content);
  content.appendChild(el("div", { class: "sec-loading", text: "Loading " + sectionLabel(key) + "…" }));
  try {
    const mod = await import(`./pages/${key}.js`);
    clear(content);
    const stopBoven = boventitelZodra(content, kopVan(key));
    try { await mod.default.render(content); } finally { stopBoven(); }
    boventitel(content, kopVan(key));
    // Een nieuw scherm begint bovenaan; de focus gaat naar de inhoud zonder dat
    // de browser zelf scrolt (die zette de kop anders onder de balk).
    window.scrollTo(0, 0);
    content.focus({ preventScroll: true });
  } catch (err) {
    clear(content);
    content.appendChild(el("div", { class: "sec-card dv2-foutkaart", role: "alert" }, [
      el("div", { class: "sec-page-title", text: "Failed to load this page" }),
      el("p", { class: "sec-muted", text: (err && err.message) || String(err) }),
    ]));
    console.error(err);
  }
  appEl.classList.remove("nav-open");
}

// De server bovenaan het zijpaneel (gedeeld met het Server Center).
function setServerChip() { serverKop(guildId()); }

// De wissel naar het Server Center. De guild moet mee in de URL, anders stuurt
// die pagina je meteen terug naar de serverkiezer.
function wireDepartments() {
  const naarServer = document.getElementById("sec-to-server");
  if (naarServer) naarServer.href = `server.html?guild_id=${encodeURIComponent(guildId() || "")}`;
}

function boot() {
  if (!guildId()) { window.location.href = "dashboard.html"; return; }
  setServerChip();
  wireDepartments();
  buildSidebar(nav, navigate);
  zoekveld(nav);
  serverWissel("security.html", guildId());
  gebruiker();
  document.getElementById("sec-refresh").addEventListener("click", () => loadSection(currentKey()));
  document.getElementById("sec-burger").addEventListener("click", () => appEl.classList.toggle("nav-open"));
  // Mobile drawer: tap the scrim or press Escape to close it.
  const scrim = document.getElementById("sec-scrim");
  if (scrim) scrim.addEventListener("click", () => appEl.classList.remove("nav-open"));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") appEl.classList.remove("nav-open"); });
  window.addEventListener("hashchange", () => loadSection(currentKey()));
  appEl.setAttribute("aria-busy", "false");
  applyReadonlyIndicator();
  loadSection(currentKey());
}

/**
 * De vlaggen EERST, en pas dan de zijbalk.
 *
 * De volgorde is het hele punt. Tekent de zijbalk voordat de stand binnen is,
 * dan staat er een SOC-knop die een tel later verdwijnt, en wie snel klikt zit
 * al in een workspace die uit hoort te staan. Bij een netwerkfout wordt er
 * niets verborgen - dezelfde afspraak als in features.js: de server weigert dan
 * nog steeds, dus het ergste geval is een pagina die niet werkt in plaats van
 * een halve Security Center die verdwijnt omdat het even hikte.
 */
async function start() {
  try {
    const stand = await haalFeatures();
    const uit = [];
    if (stand.soc === false) uit.push("soc", "rules", "liveevents");
    // De Rule Builder heeft een EIGEN vlag naast die van het SOC, want hij is
    // nieuw en de rest niet. `soc` uit haalt hem sowieso mee: hij bouwt regels
    // die zonder SOC nergens heen gaan.
    if (stand.soc === false || stand.rule_builder === false) uit.push("rulebuilder2");
    verbergSecties(uit);
  } catch {
    /* niets verbergen; zie hierboven */
  }
  boot();
}

start();
