#!/usr/bin/env bash
# Phase 4.5B headless regression runner.
# Copies site/vm into a temp ESM workspace (the repo ships no package.json so the
# browser loads modules directly; Node needs "type":"module") and runs the suite.
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"          # .../site/vm
tmp="$(mktemp -d)"
cp -r "$here" "$tmp/vm"
echo '{"type":"module"}' > "$tmp/package.json"
node "$tmp/vm/tests/phase45b_regression.mjs"
code=$?
# v3 blok 3 - de War Room. Aparte suite: hij stubt de gatewayClient, en dat mag
# de runtime-suite hierboven niet zien.
node "$tmp/vm/tests/warroom_leaks.mjs" || code=$?
# Bevindingen G-1 en G-3 - de XSS-oppervlaktes. Aparte suite omdat hij niets
# stubt en niets van de runtime nodig heeft: hij draait de renderfuncties kaal.
node "$tmp/vm/tests/xss_surfaces.mjs" || code=$?
# Sandbox escapes: the interpreter runs other players' scripts, so its
# boundary has its own table of attempts.
node "$tmp/vm/tests/sandbox_escapes.mjs" || code=$?
# What people do with files: rename, move, copy, the Trash, Undo, and Tab in
# Terminal. Nothing may disappear without a way back.
node "$tmp/vm/tests/files_sim.mjs" || code=$?
node "$tmp/vm/tests/handelingen_sim.mjs" 100 || code=$?
# Mail: the lists stay right while mail comes in, goes to Deleted and comes back,
# and an answer goes to the right people.
node "$tmp/vm/tests/mail_sim.mjs" 100 || code=$?
node "$tmp/vm/tests/mail_tekst_sim.mjs" || code=$?
# Settings: every accent stays readable, rubbish never reaches the screen, and
# the search finds what people type (also in Dutch).
node "$tmp/vm/tests/instellingen_sim.mjs" || code=$?
# Stap W-3: het klembord, zoeken over alles (nooit iets van een ander) en onthouden vensters.
node "$tmp/vm/tests/w3_sim.mjs" || code=$?
# Saving: random edits on two devices against a simulated server. No work may
# get lost, and a reload shows exactly what was saved.
node "$tmp/vm/tests/opslag_sim.mjs" 100 || code=$?
# The same over a bad network: the real saving code with its own clock, and
# answers that come late, out of order or never.
cp -r "$here/../js" "$tmp/js"
node "$tmp/vm/tests/opslag_net_sim.mjs" 100 || code=$?
rm -rf "$tmp"
exit $code
