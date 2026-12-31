import { API_URL } from "./config.js";
import { apiFetch } from "./dashboard.js";
import { loginStand } from "./login-stand.js";
import { leesSessieCache, loginUrl } from "./sessie.js";
import { zetVmNav } from "./vm-nav.js";

document.addEventListener("DOMContentLoaded", () => {

    // De opening is CSS (arcade.css). Hier starten de luiken na twee beelden (dan
    // staat de pagina eronder er), en gaat de laag weg als de laatste beweging
    // klaar is. De klok is voor een tabblad op de achtergrond, waar geen beelden
    // komen. Met minder beweging, en bij een volgende keer in hetzelfde bezoek
    // (js/arcade-opening.js), is er geen animatie en is hij meteen weg.
    const opening = document.getElementById("arcade-opening");
    const gaOpen = () => opening.classList.add("gaat");
    requestAnimationFrame(() => requestAnimationFrame(gaOpen));
    setTimeout(gaOpen, 1500);
    // Alleen de luiken: het vangnet op de laag zelf (arcade.css) telt niet mee.
    const luiken = opening.getAnimations({ subtree: true }).filter((a) => a.effect.target !== opening).map((a) => a.finished);
    const weg = () => { onthoudOpening(); opening.remove(); };
    Promise.all(luiken).then(weg, weg);


    // ==============================
    // Game logic.
    // ==============================

    hangRefreshOp();
    loadProfile();

    const headsBtn = document.getElementById("heads-btn");
    const tailsBtn = document.getElementById("tails-btn");

    if (headsBtn && tailsBtn) {
        headsBtn.addEventListener("click", () => playCoinflip("heads"));
        tailsBtn.addEventListener("click", () => playCoinflip("tails"));
    }

});

/** Een keer per bezoek: onthouden dat de opening gezien is (per tabblad, niets naar de server). */
function onthoudOpening() {
    try {
        window.sessionStorage.setItem("bucky.arcade.opened", "1");
    } catch (_e) { /* geen opslag: dan speelt hij een volgende keer weer */ }
}

// WIE ER IS. Eerst wat dit tabblad al weet (zonder netwerk), dan de echte stand:
// dezelfde /api/me als de login-poort van js/site-version.js, niet nog een.
async function loadProfile() {
    for (const link of document.querySelectorAll("[data-auth-login]")) link.href = loginUrl("arcade.html");
    const bekend = leesSessieCache();
    if (bekend) tekenSpeler(bekend);

    const stand = await loginStand();
    tekenSpeler(stand.loggedIn ? stand.user : null);
    if (stand.loggedIn) await ververisStats();
}

/** De kop en de spelerskaart. textContent: alles hier komt van de server. */
function tekenSpeler(user) {
    const binnen = Boolean(user && user.id);
    for (const el of document.querySelectorAll("[data-auth-in]")) el.hidden = !binnen;
    for (const el of document.querySelectorAll("[data-auth-uit]")) el.hidden = binnen;
    zetVmNav(binnen);
    document.querySelector(".player-hero-card").hidden = !binnen;
    if (!binnen) return;

    const naam = String(user.username || "");
    document.getElementById("hero-username").textContent = naam;
    document.getElementById("hero-initial").textContent = naam.trim().charAt(0).toUpperCase();

    // Zonder eigen avatar (of als hij niet laadt) blijft de beginletter staan.
    const plaatje = document.getElementById("hero-avatar");
    const adres = getDiscordAvatar(user);
    if (adres && plaatje.getAttribute("src") !== adres) {
        plaatje.hidden = true;
        plaatje.onload = () => { plaatje.hidden = false; };
        plaatje.src = adres;
    }
}

// DE STATS APART, ZODAT DE REFRESH-KNOP ZE OPNIEUW KAN HALEN.
// Zo werk je je shards bij zonder de hele pagina te herladen, en raak je je
// potje in de spellen eronder niet kwijt.
//
// Geeft true terug als het gelukt is, zodat de knop iets kan zeggen.
async function ververisStats() {
    let arcadeData;
    try {
        const arcadeRes = await apiFetch(`${API_URL}/api/arcade/profile`);
        arcadeData = await arcadeRes.json();
    } catch (error) {
        console.error("Arcade stats load failed:", error);
        return false;
    }
    if (!arcadeData || typeof arcadeData.coins === "undefined") return false;

    // textContent, geen innerText/innerHTML: dit komt van de server.
    const getal = (n) => Number(n).toLocaleString("en-GB");
    document.getElementById("coins").textContent = getal(arcadeData.coins);
    document.getElementById("xp").textContent = getal(arcadeData.xp);
    document.getElementById("level").textContent = getal(arcadeData.level);
    document.getElementById("xp-progress").style.width = (arcadeData.xp % 100) + "%";
    return true;
}

// DE KNOP OP DE SPELERSKAART.
//
// Waarom er een status naast staat en niet alleen een draaiend icoon: een
// animatie zegt "er gebeurt iets", niet "het is gelukt". Wie de shards net
// heeft verdiend met de Wordle wil bevestigd zien dat ze binnen zijn, en een
// schermlezer moet dat ook horen - vandaar de aria-live ernaast.
function hangRefreshOp() {
    const knop = document.getElementById("hero-refresh");
    const status = document.getElementById("hero-refresh-status");
    if (!knop) return;

    let bezig = false;
    knop.addEventListener("click", async () => {
        if (bezig) return;
        bezig = true;
        knop.classList.add("is-busy");
        knop.disabled = true;
        if (status) status.textContent = "Refreshing...";

        const gelukt = await ververisStats();

        knop.classList.remove("is-busy");
        knop.disabled = false;
        bezig = false;
        if (status) {
            status.textContent = gelukt
                ? "Updated just now."
                : "Could not refresh. Try again in a moment.";
        }
    });
}

function getDiscordAvatar(user) {
    if (!user?.id || !user?.avatar) return null;
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.png`;
}

async function playCoinflip(choice) {
    const betInput = document.getElementById("bet");
    const resultEl = document.getElementById("result");
    const headsBtn = document.getElementById("heads-btn");
    const tailsBtn = document.getElementById("tails-btn");

    const bet = parseInt(betInput.value);

    // -------- BASIC VALIDATION --------
    if (isNaN(bet) || bet <= 0) {
        resultEl.innerText = "Invalid bet amount.";
        return;
    }

    // -------- UI LOCK --------
    headsBtn.disabled = true;
    tailsBtn.disabled = true;
    resultEl.innerText = "Flipping...";

    try {
        const res = await apiFetch(`${API_URL}/api/arcade/play/coinflip`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bet, choice })
        });

        const data = await res.json();

        if (!res.ok || data.error) {
            resultEl.innerText = data.error || "Something went wrong.";
            return;
        }

        // -------- RESULT --------
        resultEl.innerText = data.win
            ? `You won! Result: ${data.result}`
            : `You lost. Result: ${data.result}`;

        // -------- UPDATE STATS --------
        document.getElementById("coins").innerText = data.coins;
        document.getElementById("xp").innerText = data.xp;

    } catch (err) {
        console.error("Coinflip error:", err);
        resultEl.innerText = "Network error.";
    } finally {
        // -------- UI UNLOCK --------
        headsBtn.disabled = false;
        tailsBtn.disabled = false;
    }
}
