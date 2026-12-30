/**
 * Een module ophalen die pas nodig is als iemand hem gebruikt.
 *
 * Chrome onthoudt een mislukte import() tot de pagina herlaadt, ook als de verbinding er alweer is. "Try again" zou dan nooit meer
 * lukken, en herladen kost je alles wat alleen in het geheugen staat. Daarom eerst een gewone vraag naar het bestand. Mislukt die,
 * dan is er nog niets onthouden; lukt hij, dan komt de import uit dezelfde cache.
 */
export async function haalModule(adres, laad) {
    const antwoord = await fetch(adres);
    if (!antwoord.ok) throw new Error(`${adres} did not load`);
    await antwoord.text();
    return laad();
}
