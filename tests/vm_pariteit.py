"""Deel 1 van de VM-lijst, regel voor regel, met de test die elke regel bewijst (fase 1a2, 23-12-2026).

De lijst zelf staat in de projectmap: inbox/reviews/vm-bouw/vm-lijst.md. Hier staat
wat de VM in de arcade kan, met een nummer per regel in de volgorde van die lijst.
Een test zegt met @regel("1.2.4") welke regel hij bewijst. test_vm_pariteit.py faalt
zodra een regel geen test meer heeft, dus er kan niets stilletjes wegvallen.

  python tests/vm_pariteit.py       de tabel, in markdown
"""
from __future__ import annotations

import ast
import pathlib
import warnings

HIER = pathlib.Path(__file__).resolve().parent

REGELS = {
    # 1.1 Schil en bureaublad
    "1.1.1": "Opstartscherm",
    "1.1.2": "Inlogscherm, zonder wachtwoordveld",
    "1.1.3": "Werkt onder 768 px (Pocket)",
    "1.1.4": "Bureaublad toont de map ~/Desktop",
    "1.1.5": "Een klik selecteert, een tweede opent, ook met tikken",
    "1.1.6": "Vensters slepen, minimaliseren, maximaliseren, sluiten, naar voren",
    "1.1.7": "Schikken met Windows-toets plus pijltjes, niet tijdens typen",
    "1.1.8": "Taakbalk met open vensters, naam, avatar en klok",
    "1.1.9": "Meldingen, hoogstens twee tegelijk",
    "1.1.10": "Focusmodus vervalt: de VM is een hele pagina",
    "1.1.11": "Openen via een link, en oude links sturen door",
    "1.1.12": "Een app die vastloopt wordt opgevangen",
    "1.1.13": "Meerdere vensters van BuckyCode en Browser, een van de rest",
    # 1.2 Mail
    "1.2.1": "Drie vlakken: mappen, lijst, bericht",
    "1.2.2": "Inbox en Sent met ongelezen-teller, per dag",
    "1.2.3": "Openen zet op gelezen, ook op de server",
    "1.2.4": "Verzenden met To, Cc, Bcc, onderwerp en tekst",
    "1.2.5": "Grenzen: 10 per minuut, 20 ontvangers",
    "1.2.6": "Bijlagen toevoegen vanaf een pad en weghalen",
    "1.2.7": "Bijlage bekijken en Save to Files",
    "1.2.8": "Run op een .py-bijlage, zonder toegang tot iets",
    "1.2.9": "Voorbeeldmail, en werken zonder verbinding",
    "1.2.10": "Mail die via beheer gepland is komt aan",
    # Wat de nieuwe Mail erbij kreeg (etappe 1, 27-12-2026).
    "1.2.11": "Reply en Reply all, met de tekst eronder en nooit naar Bucky zelf",
    "1.2.12": "Forward, met de bijlagen",
    "1.2.13": "Weggooien met Undo, 30 dagen Deleted, terughalen, voorgoed weg",
    "1.2.14": "Bladeren door alle post, zonder gat en zonder dubbelen",
    "1.2.15": "Zoeken in namen, onderwerp, tekst en bestandsnamen",
    "1.2.16": "Bestanden kiezen uit mappen voor een bijlage",
    "1.2.17": "Kladjes: een antwoord schrijft nooit over een ander bericht heen",
    # 1.3 Files
    "1.3.1": "Zijbalk, kruimelpad, map omhoog, tegels",
    "1.3.2": "Voorbeeld van een bestand, ook markdown, met eigenaar en lengte",
    "1.3.3": "Open in BuckyCode, en een tweede klik opent",
    "1.3.4": "Ververst vanzelf als een andere app iets wijzigt",
    "1.3.5": "De beginbestanden, met 21 voorbeeldscripts",
    # 1.4 Terminal
    "1.4.1": "ls -a -l -R, cd, pwd, tree, find -name, du",
    "1.4.2": "cat, head, tail, grep -i, touch, mkdir, chmod +x",
    "1.4.3": "edit, open, files, browser [adres]",
    "1.4.4": "run met argumenten, python, python3, ./script, &",
    "1.4.5": "ps, jobs, top, kill, killall, status, fg, bg",
    "1.4.6": "help, clear, en vorige opdrachten met pijltjes",
    "1.4.7": "input() in een script, en processen beheren terwijl het loopt",
    # 1.5 BuckyCode en de scripttaal
    "1.5.1": "Openen, bewerken, opslaan met Ctrl+S, teken voor niet opgeslagen",
    "1.5.2": "Kleuring, inspringen met Tab, markdown bekijken",
    "1.5.3": "Run met Ctrl+Enter, uitvoervenster, wissen",
    "1.5.4": "Hetzelfde bestand opent niet twee keer",
    "1.5.5": "Alle modules van de scripttaal",
    "1.5.6": "help() en dir() in een script",
    "1.5.7": "Rechten per module, en sandbox_escapes groen",
    # 1.6 Organization
    "1.6.1": "Overview: banner, termijn, ranglijst, laatste bericht",
    "1.6.2": "Feed: lezen, plaatsen, antwoorden, verwijderen, melden, elke 15 s",
    "1.6.3": "Challenges met voortgang, beloning en geschiedenis",
    "1.6.4": "Upgrades per categorie, met prijzen",
    "1.6.5": "War: aanvallen, vrede, credits, geschiedenis",
    "1.6.6": "Treasury: kas, donateurs, transacties, orgbank, rente",
    "1.6.7": "Election met kandidaten en stand",
    "1.6.8": "Members",
    "1.6.9": "You: rang, bijdrage, plek, rente, credits en Cipher",
    "1.6.10": "Scherm voor wie geen org heeft, met openbare ranglijst",
    "1.6.11": "Eigen kleuren en textuur per org",
    # 1.7 Browser
    "1.7.1": "Tabbladen, terug, vooruit, herladen, adresbalk die zoekt",
    "1.7.2": "Bladwijzers, nieuw tabblad, niet gevonden en fout",
    "1.7/search": "bucky://search",
    "1.7/bucky": "bucky://bucky",
    "1.7/challenges": "bucky://bucky/challenges, met de code-opgave die de server nakijkt",
    "1.7/wiki": "bucky://wiki",
    "1.7/tube": "bucky://tube",
    "1.7/dev": "bucky://dev",
    "1.7/news": "bucky://news",
    "1.7/incidents": "bucky://incidents",
    "1.7/maintenance": "bucky://maintenance",
    "1.7/leaks": "bucky://leaks",
    "1.7/community": "bucky://community",
    "1.7/profile": "bucky://profile en /<id>, met Customise",
    "1.7/organizations": "bucky://organizations en /<slug>",
    "1.7/leaderboards": "bucky://leaderboards, vier ranglijsten",
    "1.7/pulse": "bucky://pulse",
    "1.7/warroom": "bucky://warroom",
    "1.7/docs": "bucky://docs en per module",
    "1.7/hidden": "bucky://hidden/... en archive/transmission-0",
    # 1.8 Apps en de lege plekken
    "1.8.1": "Apps, de lijst met zoekveld",
    "1.8.2": "Mission Hub op slot, met hetzelfde scherm",
    "1.8.3": "Database en OSINT: under construction",
    # 1.9 Backend
    "1.9.1": "Geen route van de VM verdwijnt",
    "1.9.2": "Leaks en mail plannen vanuit beheer blijft werken",
    "1.9.3": "Woordspel en vrije spellen blijven in de arcade",
    # 1.10 Tests die blijven
    "1.10.1": "Vier nodetests in vm/tests",
    "1.10.2": "Vijf tests van de arcade en de oude VM",
    "1.10.3": "Deze pariteitstest",
}

#: Wat niet in deze repo te bewijzen is, met de plek waar het wel staat (de backend, C:\work\bucky-vm).
ELDERS = {
    "1.2.10": ["backend/tests/test_vm_mail_keten.py", "backend/tests/test_beheer_vm.py"],
    "1.9.1": ["backend/tests/test_vm_routes_blijven.py"],
    "1.9.2": ["backend/tests/test_beheer_vm.py"],
}


def bewijs():
    """regel -> lijst van 'bestand::test', gelezen uit de broncode van de tests."""
    uit = {r: [] for r in REGELS}
    for pad in sorted(HIER.glob("test_vm_*.py")):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")          # een oude test heeft een losse backslash in een tekst
            boom = ast.parse(pad.read_text(encoding="utf-8"))
        for f in ast.walk(boom):
            for d in getattr(f, "decorator_list", []):
                if isinstance(d, ast.Call) and getattr(d.func, "id", "") == "regel":
                    for a in d.args:
                        uit.setdefault(a.value, []).append(f"{pad.name}::{f.name}")
    return uit


def tabel():
    b = bewijs()
    regels = ["| Regel | Wat | Test |", "|---|---|---|"]
    for r, wat in REGELS.items():
        tests = b[r] + ELDERS.get(r, [])
        regels.append(f"| {r} | {wat} | {'<br>'.join(f'`{t}`' for t in tests) or '**geen**'} |")
    return "\n".join(regels)


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    print(tabel())
