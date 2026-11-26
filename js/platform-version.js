import { API_URL } from "./config.js";
const doel = document.querySelectorAll("[data-platform-versie]");
if (doel.length) fetch(`${API_URL}/api/site/version`, { credentials: "omit" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => {
        const v = b && b.version;
        if (typeof v === "string" && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v)) for (const e of doel) { e.textContent = `v${v}`; e.hidden = false; }
    })
    .catch(() => {});
