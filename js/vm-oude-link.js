/**
 * Oude links naar de VM die in de arcade stond: `arcade.html?app=org&maximize=1#the-vm`, of alleen `arcade.html#the-vm`.
 * De VM staat nu alleen nog op vm.html, dus die links gaan door (31-12-2026).
 *
 * Een gewoon script bovenaan in de <head>, vóór js/site-version.js: anders stuurt de login-poort een uitgelogde bezoeker eerst
 * langs Discord, en daar raken de parameters kwijt. vm.html heeft zelf een lockscherm met de login.
 *
 * Alleen wat vm/core/launch.js herkent gaat mee (de org-app en maximaliseren), nooit de ruwe adresbalk. Een klassiek script kan
 * die module niet importeren; tests/test_vm_start.py houdt de twee gelijk.
 */
(function () {
    "use strict";
    var params = new URLSearchParams(window.location.search);
    var app = (params.get("app") || "").toLowerCase() === "org" ? "org" : "";
    var maximize = params.get("maximize") === "1";
    if (!app && !maximize && window.location.hash !== "#the-vm") return;
    var delen = [];
    if (app) delen.push("app=" + app);
    if (maximize) delen.push("maximize=1");
    document.documentElement.style.visibility = "hidden";
    window.location.replace("vm.html" + (delen.length ? "?" + delen.join("&") : ""));
})();
