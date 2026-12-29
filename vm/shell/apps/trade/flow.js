/**
 * From "Buy for 87,295" to the receipt, with everything that can go wrong in between. The same for the exchange and the market; the
 * words come from the app. What may be sent, and when, is decided in once.js; this shows it.
 *
 * An open request outlives its window. Whoever closes the window while an order is on its way, or goes on in another one, hears how it
 * ended in a notification, and whoever opens the app again finds the open one at the top.
 */
import { h } from "../../dom.js";
import { icoon } from "../../icons.js";
import { button } from "./parts.js";

/**
 * `words` has, for this app:
 *   done(end)        { title, body, text, others }     the receipt; `text` is the same in one line
 *   refused(end)     { title, text, next }             `next` is { text, act }: what helps, when something does
 *   history(action)  { text, act }                     where a player can see what really happened
 *   letGo(action)    the sentence after somebody stopped asking
 *   app              { id, name }
 * `changed(far, end)` is called when something happened: `far` when the figures on the screen may be old now, `end` when it ended.
 * `focusBack()` gives the focus a place when the bar it was in is gone, and `meld` is the one of the frame.
 */
export function makeFlow({ ctx, once, dialog, meld, words, changed, focusBack }) {
    const me = {};
    const bar = h("section", { class: "os-tr-open", "aria-label": "Waiting for an answer", tabindex: "-1", hidden: true });
    let gone = false;
    once.owner = me;

    const tell = (end) => {
        const { title, text } = end.end === "done" ? words.done(end) : words.refused(end);
        meld(`${title}. ${text}`);
    };

    /** Nobody knows how it ended. Say what it was, and that asking again is safe. */
    function showOpen({ action, checks, answer }) {
        dialog.show({
            about: action, title: "No answer yet", sub: action.about.text,
            body: [h("p",
                { text: checks ? "Bucky still cannot say how this ended. It may have gone through." : "Bucky did not answer in time, so this may have gone through." }),
                checks > 0 && h("p", { class: "os-stiltekst", text: answer.message }),
                h("p", { text: "Check again sends exactly the same request. It can never count twice." })],
            main: { text: "Check again", act: once.check }, others: [{ text: "Close" }]
        });
    }

    function showRefused(end) {
        const { title, text, next } = words.refused(end);
        const again = end.again && { text: "Try again", act: () => send(end.action) };
        dialog.show({ about: end.action, title, body: h("p", { text }), main: again || next, others: [{ text: "Close" }] });
    }

    /** The bar above the app: as long as a request is open, whatever page the player is on. */
    function drawBar({ phase, action, checks }) {
        const had = bar.contains(document.activeElement);
        bar.hidden = phase === "free" || (phase === "busy" && !checks);
        if (bar.hidden) {
            bar.replaceChildren();
            if (had) focusBack();
            return;
        }
        const waits = phase === "busy";
        const history = words.history(action);
        bar.replaceChildren(icoon("warn"), h("p", {}, h("strong", { text: action.about.text }), waits ? " Checking…" : " No answer yet. It may have gone through."),
            h("div", { class: "os-acties" }, button("Check again", once.check, { disabled: waits, key: "open:check" }),
                button(history.text, history.act, { look: "os-stil", key: "open:history" }),
                checks > 0 && button("Stop checking", once.letGo, { look: "os-stil", disabled: waits, key: "open:stop" })));
        if (had) (waits ? bar : bar.querySelector("button")).focus({ preventScroll: true });
    }

    const stop = once.listen((state, end) => {
        if (once.owner !== me) return stop();
        const away = gone || !ctx.voor();
        // It was asked again by itself, and that did not help. The player has to know, and can only do something in the app.
        if (away && state.phase === "open" && state.checks) meld(`No answer yet: ${state.action.about.text}. It may have gone through.`,
            { naam: `Open ${words.app.name}`, doe: () => ctx.open(words.app.id) });
        if (gone) {
            if (end) tell(end);
            if (state.phase === "free") stop();
            return undefined;
        }
        drawBar(state);
        const inSight = dialog.is(end ? end.action : state.action);
        if (!end) {
            if (inSight && state.phase === "busy") dialog.busy(state.checks ? "Checking…" : "Sending…");
            if (inSight && state.phase === "open") showOpen(state);
            changed(false);
            return undefined;
        }
        changed(end.end !== "refused" || end.answer.kind === "no", end);
        if (end.end === "let-go") {
            if (inSight) dialog.close();
            meld(words.letGo(end.action));
            words.history(end.action).act();
        } else if (inSight && end.end === "done") {
            const { title, body, others } = words.done(end);
            dialog.show({ about: end.action, title, body, main: { text: "Done", act: dialog.close }, others: others || [] });
        } else if (inSight) showRefused(end);
        if (end.end !== "let-go" && (!inSight || away)) tell(end);
        return undefined;
    });

    function send(action) {
        dialog.becomes(action);
        // Nothing went out: there is an older one, and the bar says so.
        once.start(action).then((end) => { if (!end && dialog.is(action)) dialog.close(); });
    }

    drawBar(once.state());
    return {
        bar,
        /** The player pressed the button that repeats the amount. */
        send,
        /** May something new be bought, sold or posted? Not while an older one is on its way or open. */
        free: () => once.state().phase === "free",
        /** What to say to somebody who wants to leave while there is one. Nothing is lost then, it goes on. */
        open: () => (once.state().phase === "free" ? false : `No answer yet: ${once.state().action.about.text}. Signing out does not stop it.`),
        stop(reason) {
            gone = true;
            // Signed out: what this player did is nobody else's business.
            if (reason === "uit" || once.state().phase === "free") stop();
        }
    };
}
