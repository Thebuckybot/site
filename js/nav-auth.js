import { API_URL } from "./config.js";
// De sessie zelf (/api/me, de cache, uitloggen) staat sinds 13-10-2026 in
// sessie.js, zonder bijwerkingen, zodat v2 en de arcade hem kunnen gebruiken
// zonder deze balk te tekenen. Hier is hij precies wat hij was.
import { clearUserData, fetchMetDeadline, haalLogin, uitloggen } from "./sessie.js";
// "My cards" (of "My Profile") staat er alleen als de site dat meldt (kaart-ingang.js: bij twijfel verborgen).
import { toonIngangen } from "./kaart-ingang.js";
// "VM" in de balk: alleen ingelogd (hier) en met de vlag aan (vm-nav.js).
import { zetVmNav } from "./vm-nav.js";

const navMenu = document.getElementById("nav-menu");

// Een <li><a>tekst</a></li> voor de balk, met DOM en zonder innerHTML (zie
// bucky1.0/tests/test_site_html_injectie.py). `id` mag leeg blijven.
function navLi(href, text, id = "") {
  const li = document.createElement("li");
  const a = document.createElement("a");
  if (id) a.id = id;
  a.href = href;
  a.textContent = text;
  li.appendChild(a);
  return li;
}

// Deze elementen willen we altijd tonen, ongeacht login status
function essentialLinks() {
  return [navLi("tos.html", "Terms of Service"), navLi("privacy.html", "Privacy Policy")];
}

// DE BALK HANGT AAN GEEN ENKELE FETCH. Dat is de les van 12 augustus: de HTML
// heeft een leeg <ul>, renderNav was de enige vuller, en die draaide pas nadat
// /api/me had geantwoord - zonder timeout. Eén hangend of door CORS geblokkeerd
// antwoord en de héle balk bleef leeg, op elke pagina. De premiumlink kreeg
// eerder al zijn eigen vangrails, maar de balk zelf was altijd al gegijzeld
// door de login-check.
//
// Daarom: (1) de balk wordt METEEN getekend, voordat er ook maar één request
// vertrekt - uitgelogd als default, ingelogd als er een sessiecache ligt;
// (2) elke fetch hier draagt een deadline, zodat "traag" nooit "nooit" wordt.
function renderNavDirect() {
  // Ingelogd tekenen als de vorige pagina dat wist, anders uitgelogd. Beide
  // zijn compleet; checkLogin werkt het daarna bij als de server iets anders
  // zegt. Een verkeerde eerste gok kost een knopwissel - een lege balk kost
  // de hele navigatie.
  let user = null;
  try {
    user = JSON.parse(sessionStorage.getItem("user_info") || "null");
  } catch (err) {
    user = null;
  }
  renderNav(Boolean(user), user);
}

// Geen token meer in de browser (sessiemodel, 27-9-2026): de sessie is een
// httpOnly-cookie. Dit ruimt alleen nog een oud token en een oude ?token= op.
// Zelfde als storeTokenFromUrl in dashboard.js.
function storeTokenFromUrl() {
  try { localStorage.removeItem("api_token"); } catch (_) { /* privévenster */ }
  const params = new URLSearchParams(window.location.search);
  if (params.has("token")) {
    params.delete("token");
    const newUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "");
    window.history.replaceState({}, "", newUrl);
  }
}


function renderNav(loggedIn, user = null) {
  navMenu.replaceChildren(...essentialLinks()); // toon eerst altijd cruciale links

  if (loggedIn && user) {
    // 🔥 Arcade (NIEUW)
    navMenu.appendChild(navLi("arcade.html", "Arcade", "arcade-link"));

    // De VM op zijn eigen pagina: verborgen tot vm-nav.js de vlag kent.
    const vmLi = navLi("vm.html", "VM", "vm-link");
    vmLi.hidden = true;
    vmLi.setAttribute("data-vm-nav", "");
    navMenu.appendChild(vmLi);
    zetVmNav(true, navMenu);

    // Dashboard link
    navMenu.appendChild(navLi("dashboard.html", "Dashboard", "dashboard-link"));

    // De kaarteditor: verborgen tot de site meldt dat hij aan staat.
    const kaartLi = navLi("v2/cards.html", "My cards", "kaart-link");
    kaartLi.hidden = true;
    kaartLi.setAttribute("data-kaart-ingang", "");
    navMenu.appendChild(kaartLi);
    toonIngangen(navMenu);

    // Logout knop
    const logoutLi = document.createElement("li");
    const logoutBtn = document.createElement("button");
    logoutBtn.id = "logout-btn";
    logoutBtn.textContent = "Logout";
    logoutBtn.style.cursor = "pointer";
    logoutBtn.addEventListener("click", doLogout);
    logoutLi.appendChild(logoutBtn);
    navMenu.appendChild(logoutLi);

  } else {
    zetVmNav(false, navMenu);
    // Login knop
    const loginLi = navLi(`${API_URL}/login`, "", "login-link");
    const loginBtn = document.createElement("button");
    loginBtn.id = "discord-login-button";
    loginBtn.textContent = "Login";
    loginLi.firstChild.replaceChildren(loginBtn);
    navMenu.appendChild(loginLi);
  }
}

// --- Premium in de navigatiebalk -------------------------------------------
//
// DE VLAG IS NIET DE BRON, DE GEPUBLICEERDE DATA IS DAT. `website.enabled` staat
// in een configbestand van de bot; de site kan dat niet lezen en hoort dat ook
// niet te willen. Wat de site wél kan zien is of er tiers zijn om te tonen, en
// dat is precies hetzelfde feit één stap later: de bot schrijft de tiers pas weg
// mét `published = 1` als de vlag aanstaat.
//
// Daarmee bestaat het venster niet meer waarin de vlag aanstaat en de pagina nog
// niets heeft. De link verschijnt op hetzelfde moment als de inhoud, want het IS
// de inhoud.
//
// DIT MAG DE REST VAN DE NAVIGATIE NOOIT OPHOUDEN OF SLOPEN. Daarom staat het in
// een eigen functie die NA `renderNav` draait, niets await wat de nav blokkeert,
// en zijn eigen fouten opeet. Een navigatiebalk die verdwijnt omdat één extra
// link niet op te halen was, is oneindig erger dan een ontbrekende link.
async function addPremiumLink() {
  if (!navMenu) return;
  try {
    const res = await fetchMetDeadline(`${API_URL}/api/premium/tiers`, {
      credentials: "include",
    });
    if (!res.ok) return;                 // 404 = nog niet open, 503 = even niet
    const data = await res.json();
    if (!data || data.available !== true) return;
    if (!Array.isArray(data.tiers) || data.tiers.length === 0) return;
    if (navMenu.querySelector("#premium-link")) return;

    const li = document.createElement("li");
    const a = document.createElement("a");
    a.id = "premium-link";
    a.href = "premium.html";
    a.textContent = "Premium";
    li.appendChild(a);
    navMenu.appendChild(li);
  } catch (err) {
    /* geen premium in de balk; de rest van de balk staat er al */
  }
}

async function checkLogin() {
  const stand = await haalLogin();
  renderNav(stand.loggedIn, stand.user);
}

async function doLogout() {
  try {
    const ok = await uitloggen();

    if (ok) {
      renderNav(false);
      window.location.href = "index.html";
    } else {
      alert("Logout failed.");
    }
  } catch (err) {
    console.error("Logout error:", err);
    alert("Logout failed due to network error.");
  }
}


// Sync logout/login over meerdere tabs
window.addEventListener("storage", (event) => {
  if (event.key === "user_info" && !event.newValue) {
    // `renderNav` begint met `replaceChildren(...essentialLinks())` en veegt
    // de premiumlink dus weg. Hij hoort daarna opnieuw te komen, want uitloggen in
    // een ander tabblad verandert niets aan of premium open staat.
    renderNav(false);
    addPremiumLink();
  }
});

document.addEventListener("DOMContentLoaded", () => {
  storeTokenFromUrl();
  // TEKENEN VOOR HET NETWERK. De balk staat er vanaf de eerste tick, uit de
  // sessiecache of als uitgelogde default; checkLogin is daarna een UPGRADE en
  // geen voorwaarde. Premium blijft erachter gehaakt omdat renderNav het menu
  // wist - maar met de deadline op /api/me vuurt die finally altijd binnen
  // acht seconden, ook als de server zwijgt.
  renderNavDirect();
  checkLogin().finally(() => addPremiumLink());
});
