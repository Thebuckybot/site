/**
 * Laat vm/settings/register.js waarden beoordelen. Aangeroepen door tests/test_vm_settings_register.py:
 *   node settings_register.mjs <register.json> <waarden.json>
 * waarden.json is een lijst van [sleutel, waarde]; de uitvoer is een lijst met per waarde [] (geweigerd) of [bewaarde waarde].
 */
import { readFileSync } from "node:fs";
import { maakRegister } from "../settings/register.js";

const [register, waarden] = process.argv.slice(2, 4).map((p) => JSON.parse(readFileSync(p, "utf-8")));
const reg = maakRegister(register);
const zones = register.lists.timezone.filter((z) => {
    if (z === "auto") return false;
    try {
        new Intl.DateTimeFormat("en-GB", { timeZone: z });
        return false;
    } catch {
        return true;
    }
});
process.stdout.write(JSON.stringify({
    sleutels: reg.sleutels,
    zones_onbekend: zones,
    uit: waarden.map(([k, v]) => {
        const r = reg.controleer(k, v);
        return r === undefined ? [] : [r];
    })
}));
