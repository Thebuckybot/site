/**
 * Where the older VM modules put the HTML strings they build.
 *
 * In the arcade that is plain innerHTML, as it always was. vm.html has a stricter page policy (no style attributes, no outside
 * images) and installs its own writer from vm/shell/brug.js, which rebuilds the markup from an allow-list. The modules themselves
 * do not know the difference, so there is one copy of every page.
 */
let writer = (element, html) => { element.innerHTML = html; };

/** Replace everything inside `element` with `html`. */
export function writeHtml(element, html) {
    writer(element, html);
}

/** Install another writer for this page: (element, html) => void. */
export function setHtmlWriter(fn) {
    writer = fn;
}
