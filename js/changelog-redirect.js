// changelog.html (de plek van v1) stuurt door naar v2/changelog.html, met de querystring (?tag=, ?kind=) en het anker
// (#slug) erbij: een gedeelde link blijft werken. De changelog is er alleen in de v2-look. Een klassiek, synchroon script
// in de <head> (de CSP staat geen inline script toe); de <meta http-equiv="refresh"> in de pagina is de terugval zonder
// JavaScript.
(function () {
  window.location.replace("v2/changelog.html" + window.location.search + window.location.hash);
})();
