/**
 * Apps die er wel staan maar waar nog niets achter zit. Mission Hub is klaar en staat uit; Database en OSINT zijn nog niet gebouwd.
 * Dat zijn twee verschillende dingen, dus ze zeggen ook iets anders. De 3D-wereld van Mission Hub wordt hier niet geladen.
 */
import { h } from "../dom.js";
import { icoon } from "../icons.js";

const WOORD = { offline: "Offline. Coming soon.", soon: "Under construction" };

export function dichtApp(app) {
    return {
        maat: [480, 380],
        ...app,
        maak: () => ({
            el: h("div", { class: "os-midden" }, icoon(app.staat === "offline" ? "lock" : app.icoon), h("h3", { text: app.naam }),
                h("p", { text: app.uitleg }), app.let_op && h("p", { class: "os-stiltekst", text: app.let_op }), h("p", { class: "os-merkje", text: WOORD[app.staat] }))
        })
    };
}
