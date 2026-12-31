/* buckybot.app v3: the header of every v3 page: the menu and the login state.
   Loaded as its own module on each page; it needs no homepage code. The theme button is
   js/thema.js (in the <head>), so there is nothing to do for it here.
   The page works without this file; without JavaScript css/geen-js.css shows the menu open. */
import { haalLogin, leesSessieCache, loginUrl } from "../../js/sessie.js";
import { zetVmNav } from "../../js/vm-nav.js";

/* ---- The menu ------------------------------------------------------------- */
function nav() {
    const header = document.querySelector("[data-nav]");
    const toggle = header && header.querySelector(".nav-toggle");
    const menu = header && header.querySelector("#nav-menu");
    const brand = header && header.querySelector(".brand");
    const right = header && header.querySelector(".nav-right");
    if (!header || !toggle || !menu || !brand || !right) return;
    const set = (open) => {
        header.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", String(open));
    };
    toggle.addEventListener("click", () => set(!header.classList.contains("is-open")));
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && header.classList.contains("is-open")) { set(false); toggle.focus(); }
    });
    // Same boundary as v3-basis.css (981 px): on a wide screen the menu is always there, in the middle of the
    // bar (so in the DOM after the brand). On a narrow screen it drops down under the bar and belongs after the
    // Menu button in the tab order (WCAG 2.4.3): then it moves behind the buttons. Tab from the button enters
    // the open menu and Shift+Tab goes back, without trapping the focus.
    const wide = window.matchMedia("(min-width: 981px)");
    const place = () => {
        // Moving the menu in the DOM drops the focus (activeElement becomes body), and on a wide screen the
        // Menu button is hidden. Either way the focus moves to something that is still there.
        const active = document.activeElement;
        const inMenu = menu.contains(active);
        if (wide.matches) { set(false); brand.after(menu); if (inMenu || active === toggle) brand.focus(); }
        else { right.after(menu); if (inMenu) toggle.focus(); }
    };
    wide.addEventListener("change", place);
    place();
}

/* ---- Login: the same session as v1 and v2 (js/sessie.js) ------------------ */
function returnPath() {
    const base = new URL("../../", import.meta.url).pathname;
    // The backend only returns to (v2/)name.html (sessions.safe_return_path), so a v3 page names the v2 page from its
    // switch tag; that page sends a visitor who runs v3 straight back here.
    const tag = document.querySelector("script[data-page][data-v2]");
    let path = tag ? new URL(tag.getAttribute("data-v2"), window.location.href).pathname : window.location.pathname;
    if (!path.startsWith(base)) return "";
    path = path.slice(base.length);
    if (path === "" || path.endsWith("/")) path += "index.html";
    return path;
}

function drawAuth(user) {
    const signedIn = Boolean(user && user.id);
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = !signedIn;
    for (const el of document.querySelectorAll("[data-auth-uit]")) el.hidden = signedIn;
    zetVmNav(signedIn);
}

function auth() {
    for (const a of document.querySelectorAll("[data-auth-login]")) a.href = loginUrl(returnPath());
    drawAuth(leesSessieCache());
    haalLogin().then((state) => drawAuth(state.loggedIn ? state.user : null));
    window.addEventListener("storage", (e) => { if (e.key === "user_info" && !e.newValue) drawAuth(null); });
}

nav();
// A page that reads the session itself (the dashboard) says so: a second /api/me here would be wasted, and on a
// network error it would wipe the cached list that page still shows.
if (!document.body.hasAttribute("data-eigen-sessie")) auth();
