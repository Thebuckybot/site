// De opening van de arcade speelt een keer per bezoek (31-12-2026). Dit klassieke script staat in de kop, dus bij een
// volgende keer is de laag al weg voor er iets getekend wordt. js/arcade.js onthoudt dat hij gespeeld is.
(function () {
    try {
        if (window.sessionStorage.getItem("bucky.arcade.opened") === "1") {
            document.documentElement.classList.add("opening-gezien");
        }
    } catch (e) { /* geen opslag: dan speelt hij */ }
}());
