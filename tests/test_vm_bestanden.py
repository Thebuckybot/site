"""Files, Terminal, BuckyCode en de scripttaal in vm.html (fase 1a2, 23-12-2026).

Regel 1.3, 1.4 en 1.5 van de VM-lijst: alles wat de oude VM hier kan, kan de
nieuwe ook. Scripts zijn streng getest: wat een script mag, en wat niet.

DRAAIEN:  python -m pytest tests/test_vm_bestanden.py
"""
from __future__ import annotations

import pathlib
import re
import sys
import time

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vm_hulp import SITE, browser, geen_overloop, regel, tab  # noqa: E402,F401

SCRIPTS = ["args_demo", "help_demo", "leaderboard_demo", "leaks_demo", "organizations_demo", "profile_demo", "reports_demo"]


def klaar(t):
    """Wacht tot de prompt er weer staat: dan houdt geen script de terminal meer bezet."""
    t.pg.wait_for_function("() => document.querySelector('.os-term-ps').innerText.trim().endsWith('$')")
    return t.win("terminal").locator(".os-term-uit").inner_text()


def antwoord(t, *regels):
    """Alleen wat deze regels opleveren: het scherm eerst leeg."""
    t.term("clear")
    t.term(*regels)
    uit = klaar(t)
    return "\n".join(r for r in uit.split("\n") if not re.match(r"^\S*\$ ", r)).strip()


def schrijf(t, pad, *regels):
    t.term(*[f"echo '{r}' {'>' if i == 0 else '>>'} {pad}" for i, r in enumerate(regels)])


def weergave(win, naam):
    """Details, List of Tiles, via het menu View (stap V-1: eerst was dit een knop die heen en weer ging)."""
    win.get_by_role("button", name="View: ").click()
    win.page.get_by_role("menuitemradio", name=naam).click()


# --------------------------------------------------------------------------- #
# 1.3 Files
# --------------------------------------------------------------------------- #
@regel("1.3.1")
def test_files_heeft_plekken_een_pad_omhoog_en_tegels(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    plekken = win.get_by_role("navigation", name="Places")
    assert plekken.get_by_role("button").all_inner_texts() == ["Home", "Desktop", "Documents", "Trash", "Downloads", "Logs", "Mail", "Projects", "Targets", "System", "Bucky VM"]
    plekken.get_by_role("button", name="Projects").click()
    win.locator(".os-files-naam", has_text="scripts").dblclick()
    pad = win.get_by_role("navigation", name="Folder path")
    assert [k.strip() for k in pad.get_by_role("button").all_inner_texts()] == ["Bucky VM", "projects", "scripts"]
    win.get_by_role("button", name="Parent folder").click()
    assert pad.get_by_role("button").count() == 2
    win.get_by_role("button", name="Previous folder").click()
    assert pad.get_by_role("button").count() == 3
    win.get_by_role("button", name="Next folder").click()
    pad.get_by_role("button", name="Bucky VM").click()
    assert "system" in win.locator(".os-files-lijst").inner_text()
    weergave(win, "Tiles")
    vakken = win.locator("ul.is-tegels li")
    a, b = vakken.nth(0).bounding_box(), vakken.nth(1).bounding_box()
    assert a["y"] == b["y"] and a["x"] != b["x"], "tegels staan naast elkaar"
    weergave(win, "List")
    assert win.locator("ul.is-tegels").count() == 0
    vakken = win.locator(".os-files-lijst > ul > li")
    assert vakken.nth(0).bounding_box()["x"] == vakken.nth(1).bounding_box()["x"], "in een lijst staan ze onder elkaar"
    weergave(win, "Details")
    assert win.get_by_role("columnheader").all_inner_texts()[:4] == ["Name", "Modified", "Type", "Size"]


@regel("1.3.2")
def test_files_toont_wat_er_in_een_bestand_staat(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    win.locator(".os-files-naam", has_text="readme.txt").click()
    kijk = win.locator("aside.os-files-kijk")
    tekst = kijk.inner_text()
    assert "Welcome operator." in tekst and "If you save your workstation" in tekst, "de tekst van de oude VM zegt dat alles na deze sessie weg is"
    assert re.search(r"Owner\s+system", tekst) and re.search(r"Size\s+244 B", tekst) and re.search(r"Type\s+Text", tekst) and "Modified" in tekst
    win.get_by_role("navigation", name="Places").get_by_role("button", name="Desktop").click()
    win.locator(".os-files-naam", has_text="welcome.md").click()
    inhoud = kijk.get_by_role("group", name="Contents")
    assert inhoud.locator("h1, h2, h3, h4").count() >= 1 and inhoud.locator("li").count() >= 1, "markdown is opgemaakt"
    assert "# " not in inhoud.inner_text()


@regel("1.3.3")
def test_een_bestand_gaat_open_in_buckycode(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("Files")
    naam = win.locator(".os-files-naam", has_text="readme.txt")
    naam.click()
    win.get_by_role("button", name="Open in BuckyCode").click()
    code = t.win("buckycode")
    code.wait_for()
    assert "Welcome operator." in code.get_by_label("Text").input_value()
    code.get_by_role("button", name="Close").first.click()
    win.locator(".os-files-naam", has_text="mission.txt").click()
    naam.click()                                   # een klik kiest
    pg.wait_for_timeout(600)
    assert code.count() == 0
    naam.click()                                   # de volgende opent
    code.wait_for()


@regel("1.3.4")
def test_files_loopt_mee_met_de_andere_apps(tab):
    t = tab()
    pg = t.binnen()
    files = t.app("Files")
    t.app("Terminal")
    t.term("touch ~/new.txt")
    rij = files.locator(".os-files-rij", has_text="new.txt")
    rij.wait_for()
    assert "0 B" in rij.inner_text()
    t.term("echo hello > ~/new.txt")
    pg.wait_for_function("() => [...document.querySelectorAll('.os-files-rij')].some(r => r.innerText.includes('new.txt') && /[56] B/.test(r.innerText))")
    t.app("Files")
    rij.locator(".os-files-naam").click()
    assert "hello" in files.locator("aside").inner_text()
    t.term("echo changed > ~/new.txt")
    pg.wait_for_function("() => document.querySelector('.os-files-kijk').innerText.includes('changed')")
    t.term("rm ~/new.txt")
    rij.wait_for(state="detached")


@regel("1.3.5")
def test_de_beginbestanden_zijn_dezelfde_als_in_de_oude_vm(tab):
    """Vergeleken met de bron zelf: core/filesystem.js, zoals de arcade hem ook gebruikt."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    alle = antwoord(t, "find /").split("\n")
    echt = pg.evaluate("""async () => {
      const m = await import('/vm/core/filesystem.js');
      const fs = m.createVirtualFilesystem('operator', { emit() {}, on() {} });
      const uit = []; const loop = (p) => { for (const k of fs.list(p)) { uit.push(k.path); if (k.type === 'dir') loop(k.path); } };
      loop('/'); return uit; }""")
    kort = lambda p: p.replace("/users/operator/home", "~", 1)
    mist = {kort(p) for p in echt} - set(alle)
    assert mist == set(), mist
    for p in ("~/readme.txt", "~/mission.txt", "~/Desktop", "/logs", "/downloads", "/targets", "/mail", "/system", "/projects/data", "/projects/reports", "/projects/exports", "/projects/archives"):
        assert p in alle, p
    assert len([p for p in alle if p.endswith(".py")]) == 21


def test_een_leeg_bureaublad_zegt_hoe_er_weer_iets_op_komt(tab):
    t = tab()
    pg = t.binnen()
    hint = pg.get_by_text("Your desktop is empty.")
    assert not hint.is_visible()
    t.app("Terminal")
    schrijf(t, "clean.py", 'd = "/users/operator/home/Desktop/"', "for n in files.list(d):", "  files.delete(d + n)")
    antwoord(t, "run clean.py")
    assert pg.locator(".os-icons button").count() == 0
    hint.wait_for()
    t.win("terminal").get_by_role("button", name="Minimise").click()
    hint.click(button="right")
    pg.get_by_role("menuitem", name="New folder").click()
    pg.locator(".os-icons").get_by_role("button", name="New folder").wait_for()
    assert not hint.is_visible()


def test_wat_van_het_systeem_is_kan_niet_weg(tab):
    t = tab()
    t.binnen()
    win = t.app("Files")
    win.get_by_role("navigation", name="Places").get_by_role("button", name="System").click()
    assert win.get_by_role("button", name="New", exact=True).is_disabled()
    t.app("Terminal")
    for r, mis in (("rm -r /system", "that belongs to the system"), ("touch /system/x", "read only"), ("mkdir /system/x", "read only"), ("echo x > /system/x", "read only"), ("mv /system ~/s", "belongs to the system"), ("rm -r ~", "that belongs to the system")):
        uit = antwoord(t, r)
        assert mis in uit and uit, r
    assert "system/" in antwoord(t, "ls /")


# --------------------------------------------------------------------------- #
# 1.4 Terminal
# --------------------------------------------------------------------------- #
@regel("1.4.1")
def test_rondkijken(tab):
    t = tab()
    t.binnen()
    t.app("Terminal")
    assert antwoord(t, "pwd") == "/users/operator/home"
    assert antwoord(t, "ls").split("\n") == ["Desktop/", "Documents/", "mission.txt", "readme.txt"]
    t.term("touch .hidden")
    assert ".hidden" not in antwoord(t, "ls") and ".hidden" in antwoord(t, "ls -a")
    lang = antwoord(t, "ls -l")
    assert re.search(r"^--\s+244\s+readme\.txt$", lang, re.M) and re.search(r"^d-\s+-\s+Desktop/$", lang, re.M)
    diep = antwoord(t, "ls -R ~/Desktop")
    assert "~/Desktop/projects:" in diep and "scratch.txt" in diep
    assert "Permission" not in antwoord(t, "ls -alR /projects")
    assert antwoord(t, "cd /projects/scripts", "pwd") == "/projects/scripts"
    assert antwoord(t, "cd ..", "pwd") == "/projects" and antwoord(t, "cd", "pwd") == "/users/operator/home"
    assert antwoord(t, "cd nope") == "cd: no such directory: nope"
    boom = antwoord(t, "tree ~/Desktop")
    assert "└ welcome.md" in boom and "├ projects/" in boom and "└ scratch.txt" in boom
    assert antwoord(t, "find /projects -name menu*") == "/projects/scripts/menu.py"
    assert "/projects/scripts" in antwoord(t, "du /projects") and re.search(r"244 B\s+~/readme.txt", antwoord(t, "du readme.txt"))


@regel("1.4.2")
def test_bestanden(tab):
    t = tab()
    t.binnen()
    t.app("Terminal")
    schrijf(t, "n.txt", *[f"Line {i}" for i in range(1, 13)])
    assert antwoord(t, "cat n.txt").split("\n")[0] == "Line 1"
    assert antwoord(t, "head n.txt").split("\n")[-1] == "Line 10" and antwoord(t, "head -n 2 n.txt") == "Line 1\nLine 2" and antwoord(t, "head -3 n.txt").endswith("Line 3")
    assert antwoord(t, "tail -n 2 n.txt") == "Line 11\nLine 12"
    assert antwoord(t, "grep line n.txt") == "(no matches)" and antwoord(t, "grep -i 'LINE 12' n.txt") == "Line 12"
    assert antwoord(t, "touch a.py") == "touched ~/a.py" and antwoord(t, "mkdir x/y") == "created directory ~/x/y"
    assert antwoord(t, "mkdir -p p/q") == "created directory ~/p/q" and "-p" not in antwoord(t, "ls").split("\n")
    assert antwoord(t, "chmod +x a.py", "ls") == "marked executable: ~/a.py\n" + antwoord(t, "ls") and "a.py*" in antwoord(t, "ls")
    assert "No such file" in antwoord(t, "cat nope") and "Is a directory" in antwoord(t, "cat x")


@regel("1.4.3")
def test_apps_openen_vanuit_de_terminal(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit plan.txt")
    code = t.win("buckycode")
    code.wait_for()
    assert "plan.txt" in code.locator(".os-title").inner_text()
    t.term("open /projects/data")
    t.win("files").wait_for()
    assert "data" in t.win("files").locator(".os-kruimels").inner_text()
    t.term("open readme.txt")
    pg.wait_for_function("() => document.querySelectorAll('.os-win[data-app=buckycode]').length === 2")
    t.win("files").get_by_role("button", name="Close").first.click()
    t.term("files")
    t.win("files").wait_for()
    t.term("browser bucky://news")
    net = t.win("browser")
    net.wait_for()
    pg.wait_for_function("() => (document.querySelector('.os-net-adres input') || { value: '' }).value.includes('news')")
    t.term("browser")
    pg.wait_for_function("() => document.querySelectorAll('.os-win[data-app=browser]').length === 2")


@regel("1.4.4")
def test_een_script_draaien_op_elke_manier(tab):
    t = tab()
    t.binnen()
    t.app("Terminal")
    for cmd in ("run", "python", "python3"):
        uit = antwoord(t, f"{cmd} /projects/examples/args_demo.py one 'two words' -u 42")
        assert "Positional args: ['one', 'two words', '42']" in uit and "User id as int: 42" in uit and "COMPLETE" in uit, cmd
    schrijf(t, "hi.py", 'print("hello from hi")')
    assert "Permission denied" in antwoord(t, "./hi.py")
    assert "hello from hi" in antwoord(t, "chmod +x hi.py", "./hi.py")
    uit = antwoord(t, "run hi.py &")
    t.pg.wait_for_function("() => document.querySelector('.os-term-uit').innerText.includes('completed')")
    uit = t.win("terminal").locator(".os-term-uit").inner_text()
    assert "[bg] hi.py launched" in uit and re.search(r"\[bg\] PID \d+ \(hi\.py\) completed", uit)
    # Wat geen script is, draait niet.
    assert "not a runnable" in antwoord(t, "run readme.txt") and "can't open file" in antwoord(t, "run nope.py")
    assert antwoord(t, "node x.js") == "node: command not found"
    schrijf(t, "bad.py", "print(1", "x ==")
    fout = antwoord(t, "run bad.py")
    assert "COMPLETE" not in fout and "bad.py" in fout


@regel("1.4.5", "1.4.7")
def test_een_script_dat_iets_vraagt_en_ondertussen_processen_beheren(tab):
    t = tab()
    t.binnen()
    t.app("Terminal")
    schrijf(t, "ask.py", 'name = input("Name?")', 'print("Hi " + name)', 'n = input("Again?")', 'print("Bye " + n)')
    t.term("clear", "run ask.py")
    win = t.win("terminal")
    win.get_by_text("Name?").first.wait_for()
    assert re.search(r"1\s+.*ask\.py|ask\.py", t.term("ps"))
    pid = re.search(r"PID (\d+) Started", win.locator(".os-term-uit").inner_text()).group(1)
    assert "ask.py" in t.term("jobs")
    assert "tasks" in t.term("top")
    status = t.term(f"status {pid}")
    assert "STATE" in status and "waiting" in status
    assert "Terminal busy" in t.term("ls"), "een gewone opdracht is geen antwoord"
    uit = t.term("Ada")
    assert "Hi Ada" in uit
    uit = t.term("Bob")
    assert "Bye Bob" in uit and "COMPLETE" in uit
    # kill en killall, op het lopende script en op naam
    t.term("clear", "run ask.py")
    win.get_by_text("Name?").first.wait_for()
    pid = re.search(r"PID (\d+) Started", win.locator(".os-term-uit").inner_text()).group(1)
    uit = t.term(f"kill {pid}")
    assert f"terminated PID {pid} (ask.py)" in uit and "ended." in uit
    assert antwoord(t, "pwd") == "/users/operator/home", "de terminal is weer vrij"
    t.term("clear", "run ask.py")
    win.get_by_text("Name?").first.wait_for()
    assert "terminated 1 process(es) named ask.py" in t.term("killall ask.py")
    assert "already" in antwoord(t, f"kill {pid}") and "no such process" in antwoord(t, "kill 999")
    # fg en bg waren in de oude VM ook alleen uitleg: er is er maar een die de terminal vasthoudt.
    assert antwoord(t, "fg") == "fg: no current job" and "put & after a command" in antwoord(t, "bg")


def test_een_script_houdt_de_tab_niet_vast_en_wachten_op_een_antwoord_telt_niet_mee(tab):
    """De motor kijkt zelf op de klok (de grens is 3 seconden). Wie over zijn antwoord nadenkt, verliest daar niets mee."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    schrijf(t, "heavy.py", 's = "ab" * 500000', "while True:", '  n = s.count("a")')
    begin = time.monotonic()
    uit = antwoord(t, "run heavy.py")
    assert 2.5 < time.monotonic() - begin < 5.5
    assert "time limit reached (3 seconds)" in uit and "Line: 3" in uit, uit
    assert "home" in antwoord(t, "pwd"), "daarna leeft alles nog"
    # Zelfs op de achtergrond is het een motor: ook dan stopt hij.
    t.term("clear", "run heavy.py &")
    pg.wait_for_function("() => /failed|time limit/i.test(document.querySelector('.os-term-uit').innerText)")
    # Een vraag, een lange stilte en dan pas een antwoord.
    schrijf(t, "ask.py", 'name = input("Name?")', "n = 0", "for i in range(20000):", "  n += i", 'print("Hi " + name, n)')
    t.term("clear", "run ask.py")
    t.win("terminal").get_by_text("Name?").first.wait_for()
    pg.wait_for_timeout(3400)
    t.term("Ada")
    assert "Hi Ada 199990000" in klaar(t)
    # Na het antwoord loopt de klok weer.
    schrijf(t, "after.py", 'input("Go?")', 's = "ab" * 500000', "while True:", '  n = s.count("a")')
    t.term("clear", "run after.py")
    t.win("terminal").get_by_text("Go?").first.wait_for()
    t.term("yes")
    assert "time limit reached" in klaar(t)


def test_een_draaiend_script_stopt_met_ctrl_c_en_met_de_knop(tab):
    t = tab(390, 844, touch=True)
    pg = t.binnen()
    win = t.app("Terminal")
    schrijf(t, "ask.py", 'input("Name?")')
    t.term("clear", "run ask.py")
    win.get_by_text("Name?").first.wait_for()
    stop = win.get_by_role("button", name="Stop")
    assert stop.bounding_box()["height"] >= 44
    stop.click()
    assert "ended." in klaar(t)
    t.term("run ask.py")
    pg.wait_for_function("() => document.querySelector('.os-term-stop')?.checkVisibility()")
    win.locator(".os-term-rij input").press("Control+c")
    assert klaar(t).count("ended.") == 2
    geen_overloop(pg)


@regel("1.4.6")
def test_help_clear_en_vorige_opdrachten(tab):
    t = tab()
    t.binnen()
    win = t.app("Terminal")
    veld = win.locator(".os-term-rij input")
    help_ = t.term("help")
    for woord in ("ls", "cd", "pwd", "tree", "find", "du", "cat", "head", "tail", "grep", "touch", "mkdir", "chmod", "edit", "open", "files", "browser", "run", "python", "ps", "jobs", "top", "kill", "killall", "status", "fg", "clear"):
        assert re.search(rf"\b{woord}\b", help_), woord
    assert t.term("clear").strip() == ""
    t.term("pwd", "whoami")
    veld.press("ArrowUp")
    assert veld.input_value() == "whoami"
    veld.press("ArrowUp")
    assert veld.input_value() == "pwd"
    veld.press("ArrowDown")
    assert veld.input_value() == "whoami"
    veld.press("ArrowDown")
    assert veld.input_value() == ""
    assert "command not found" in antwoord(t, "florp")


# --------------------------------------------------------------------------- #
# 1.5 BuckyCode en de scripttaal
# --------------------------------------------------------------------------- #
@regel("1.5.1")
def test_openen_bewerken_en_bewaren(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit ~/readme.txt")
    win = t.win("buckycode")
    veld = win.get_by_label("Text")
    stand = win.locator(".os-code-stand")
    assert stand.inner_text() == "Saved" and win.get_by_role("button", name="Save", exact=True).is_disabled()
    veld.press("Control+Home")
    veld.press_sequentially("EDIT ")
    assert stand.inner_text() == "Unsaved changes" and "Unsaved" in win.locator(".os-title").inner_text()
    assert "EDIT" not in t.term("cat ~/readme.txt"), "er wordt niets bewaard voor je het zegt"
    veld.press("Control+s")
    assert stand.inner_text() == "Saved"
    assert "EDIT Welcome operator." in t.term("cat ~/readme.txt")


@regel("1.5.1")
def test_sluiten_zonder_bewaren_kun_je_terugdraaien(tab):
    t = tab()
    pg = t.binnen()
    win = t.app("BuckyCode")
    win.get_by_label("Text").fill("not saved anywhere")
    win.get_by_role("button", name="Close").first.click()
    toast = pg.locator(".os-toast", has_text="without saving")
    toast.get_by_role("button", name="Reopen").click()
    assert t.win("buckycode").get_by_label("Text").input_value() == "not saved anywhere"
    # En een nieuwe tekst krijgt een naam op een plek die mag.
    win = t.win("buckycode")
    win.get_by_label("Text").press("Control+s")
    naam = win.get_by_role("textbox", name="Save as")
    naam.fill("/system/x.txt")
    naam.press("Enter")
    assert "read only" in win.locator(".os-code-naam").inner_text()
    naam.fill("~/kept.txt")
    naam.press("Enter")
    assert win.locator(".os-code-stand").inner_text() == "Saved"
    t.app("Terminal")
    assert antwoord(t, "cat ~/kept.txt") == "not saved anywhere"


def test_een_open_bestand_loopt_mee_als_je_het_hernoemt(tab):
    """Punt 6 uit fase 1a: de editor raakte een hernoemd bestand kwijt, en bewaren maakte dan een tweede bestand."""
    t = tab()
    t.binnen(); t.app("Terminal")
    t.term("mkdir ~/plans", "echo first > ~/plans/a.txt", "edit ~/plans/a.txt")
    win = t.win("buckycode")
    veld, stand = win.get_by_label("Text"), win.locator(".os-code-stand")
    # Niets te bewaren: na het hernoemen nog steeds niets te bewaren.
    t.term("mv ~/plans/a.txt ~/plans/b.txt")
    assert "b.txt" in win.locator(".os-title").inner_text() and stand.inner_text() == "Saved"
    # Wel iets te bewaren, en dan verhuist de map eromheen.
    veld.fill("second")
    t.term("mv ~/plans ~/done")
    assert stand.inner_text() == "Unsaved changes" and veld.input_value() == "second"
    veld.press("Control+s")
    assert stand.inner_text() == "Saved" and antwoord(t, "cat ~/done/b.txt") == "second"
    assert "No such file" in antwoord(t, "ls ~/plans") and antwoord(t, "ls ~/done") == "b.txt"
    t.controle()


@regel("1.5.2")
def test_kleur_inspringen_en_markdown(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit /projects/examples/args_demo.py", "clear")
    win = t.win("buckycode")
    veld = win.get_by_label("Text")
    laag = win.locator(".os-code-kleur")
    assert laag.locator("span").count() > 10
    assert laag.inner_text().rstrip("\n") == veld.input_value().rstrip("\n"), "de kleurlaag heeft precies dezelfde letters"
    assert len(set(laag.evaluate("e => [...e.querySelectorAll('span')].map(s => getComputedStyle(s).color)"))) >= 3
    t.term("edit ~/i.py")
    win = pg.locator(".os-win[data-app=buckycode]").last
    veld = win.get_by_label("Text")
    veld.fill("a\nb")
    veld.press("Control+a")
    veld.press("Tab")
    assert veld.input_value() == "  a\n  b"
    veld.press("Shift+Tab")
    assert veld.input_value() == "a\nb"
    veld.press("Control+z")
    assert veld.input_value() == "  a\n  b", "ongedaan maken van de browser blijft werken"
    veld.press("Escape")
    veld.press("Tab")
    assert not veld.evaluate("e => e === document.activeElement"), "na Escape verlaat Tab het tekstvak"
    t.term("edit ~/Desktop/welcome.md")
    win = pg.locator(".os-win[data-app=buckycode]").last
    win.get_by_role("button", name="Preview").click()
    lees = win.get_by_role("group", name="Preview")
    assert lees.locator("h1, h2, h3, h4").count() >= 1
    win.get_by_role("button", name="Edit").click()
    assert win.get_by_label("Text").is_visible()


@regel("1.5.3")
def test_een_script_draaien_in_buckycode(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit ~/r.py")
    win = t.win("buckycode")
    veld = win.get_by_label("Text")
    veld.fill('for i in range(3):\n  print("row", i)')
    veld.press("Control+Enter")
    log = win.get_by_role("log", name="Script output")
    pg.wait_for_function("() => document.querySelector('.os-code-uit').innerText.includes('COMPLETE')")
    assert "row 0\nrow 1\nrow 2" in log.inner_text() and win.locator(".os-code-stand").inner_text() == "Saved"
    win.get_by_role("button", name="Clear").click()
    assert win.locator(".os-code-uit").is_hidden()
    veld.fill("print(nope)")
    win.get_by_role("button", name="Run").click()
    pg.wait_for_function("() => document.querySelector('.os-code-uit').innerText.includes('Run failed')")
    assert "nope" in log.inner_text() and "is-fout" in win.locator(".os-code-uit").get_attribute("class")
    # Een vraag stellen kan alleen in de terminal; dat is dan een klik verder.
    veld.fill('print("Hi " + input("Name?"))')
    veld.press("Control+Enter")
    win.get_by_role("button", name="Run in Terminal").click()
    t.win("terminal").get_by_text("Name?").first.wait_for()
    assert "Hi Ada" in t.term("Ada")


@regel("1.5.4")
def test_hetzelfde_bestand_gaat_niet_twee_keer_open(tab):
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit ~/readme.txt")
    win = t.win("buckycode")
    win.get_by_label("Text").fill("typed here")
    t.term("edit ~/readme.txt", "open ~/readme.txt")
    assert win.count() == 1 and win.get_by_label("Text").input_value() == "typed here"
    assert "is-actief" in win.get_attribute("class")
    t.term("edit ~/mission.txt")
    assert win.count() == 2


#: Elke module een keer echt gebruikt, met wat er dan in de uitvoer hoort te staan (de speler is operator uit vm_preview_data).
MODULES = {
    "files": ("""p = "/users/operator/home/s.txt"
bucky.files.write(p, "one")
bucky.files.append(p, " two")
bucky.files.copy(p, "/projects/exports/c.txt")
bucky.files.delete(p)
print("files:", bucky.files.read("/projects/exports/c.txt"), bucky.files.exists(p))""", "files: one two False"),
    "json": ("""print("json:", bucky.json.parse('{"a": [1, 2]}')["a"][1], bucky.json.stringify({"b": 3}))""", 'json: 2 {"b":3}'),
    "leaks": ("""print("leaks:", len(bucky.leaks.latest()), bucky.leaks.stats()["total_incidents"])""", "leaks: 15 3"),
    "profile": ("""print("profile:", bucky.profile.coins(), bucky.profile.level(), bucky.profile.organization()["name"])""", "profile: 48210 34 CyTek Industries"),
    "organizations": ("""print("organizations:", len(bucky.organizations.list()), bucky.organizations.current()["id"])""", "organizations: 4 cytek"),
    "leaderboards": ("""print("leaderboards:", len(bucky.leaderboards.kinds()), bucky.leaderboards.richest()[0]["rank"])""", "leaderboards: 4 1"),
    "economy": ("""print("economy:", bucky.economy.balance(), bucky.economy.bank(), bucky.economy.networth())""", "economy: 48210 310000 502300"),
    "inventory": ("""print("inventory:", bucky.inventory.count())""", "inventory: 17"),
    "security": ("""print("security:", bucky.security.firewall()["level"], bucky.security.status()["posture"])""", "security: 2 compromised"),
    "hackbank": ("""print("hackbank:", bucky.hackbank.owned(), bucky.hackbank.cooldown())""", "hackbank: True 0"),
    "watchlist": ("""bucky.watchlist.add_org("syndicate")
print("watchlist:", bucky.watchlist.has("organizations", "syndicate"))""", "watchlist: True"),
    "search": ("""print("search:", len(str(bucky.search.all("cytek"))) > 20)""", "search: True"),
    "report": ("""r = bucky.report.create("Audit")
bucky.report.to_reports("audit.txt", r)
print("report:", len(bucky.files.list("/projects/reports")))""", "report: "),
    "process": ("""print("process:", bucky.process.current()["name"])""", "process: all.py"),
    "terminal": ("""bucky.terminal.banner("BIG BANNER")""", "BIG BANNER"),
    "ui": ("""bucky.ui.notify("Hello from a script")
print("ui:", len(dir(bucky.ui)))""", "ui: 6"),
    "events": ("""print("events:", len(bucky.events.list()) > 0)""", "events: True"),
    "schedule": ("""print("schedule:", len(bucky.schedule.cadences()))""", "schedule: 4"),
    "mail": ("""print("mail:", bucky.mail.identity(), bucky.mail.unread_count())""", "mail: operator-player@bucky.net 3"),
}
#: Bestaan al als naam, maar doen nog niets; en wat met geld te maken heeft kan een script alleen lezen.
NOG_NIET = ["bucky.database.tables()", "bucky.missions.list()", "bucky.economy.transfer('nova', 5)", "bucky.hackbank.run('nova')", "bucky.mail.send('nova@bucky.net', 'hi', 'there')",
            "bucky.mail.read(bucky.mail.inbox()[0]['messageId'])"]
#: Bestaat niet in deze taal, of is verboden terrein.
MAG_NIET = {"open('/etc/passwd')": "not defined", "eval('1')": "not defined", "fetch('https://x')": "not defined", "window": "not defined", "document.cookie": "not defined",
            "bucky.profile.constructor": "not allowed", "''.constructor": "not allowed", "bucky.__proto__": "not allowed", "bucky.files.write('/system/x', '1')": "read only", "bucky.files.read('/nope')": "cannot read"}


@pytest.fixture
def code(tab):
    """BuckyCode met een leeg script; geeft een functie die een tekst draait en de uitvoer teruggeeft."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    t.term("edit ~/all.py")
    win = t.win("buckycode")
    veld = win.get_by_label("Text")

    def draai(tekst):
        if win.locator(".os-code-uit").is_visible():
            win.get_by_role("button", name="Clear").click()
        veld.fill(tekst)
        veld.press("Control+Enter")
        pg.wait_for_function("() => /COMPLETE|Run failed/.test(document.querySelector('.os-code-uit').innerText)")
        return win.get_by_role("log").inner_text()
    draai.t = t
    return draai


@regel("1.5.5", "1.5.6")
def test_elke_module_van_de_scripttaal_werkt(code):
    code("print(1)")                                              # de eerste keer haalt hij de gegevens van de speler op
    uit = code("\n".join(f"import bucky.{naam}\n{vraag}" for naam, (vraag, _) in MODULES.items()) + "\nprint('NAMES', dir())\nprint('MEMBERS', dir(bucky.economy))\nhelp()\nhelp('economy')")
    assert "COMPLETE" in uit, uit[-900:]
    for naam, (_, verwacht) in MODULES.items():
        assert verwacht in uit, naam
    assert "Hello from a script" in code.t.pg.locator(".os-toasts").inner_text()
    na = uit.split("NAMES", 1)[1]
    for naam in [*MODULES, "database", "missions"]:
        assert naam in na, naam
    assert "MEMBERS ['balance'" in na and len(na.split("MEMBERS")[1]) > 300, "help() zegt iets"


@regel("1.5.5", "1.5.7")
def test_geld_verplaatsen_en_lege_modules_zeggen_dat_het_niet_kan(code):
    for vraag in NOG_NIET:
        uit = code(f"import bucky\n{vraag}\nprint('GOT PAST IT')")
        assert "Not available yet" in uit and "GOT PAST IT" not in uit, vraag
    assert [p for p in code.t.stand.log if p[0] == "POST"] == [], "een script verstuurt niets"


def test_een_script_leest_de_mail_die_je_geopend_hebt(code):
    """De nummers van de server en van de voorbeeldpost lopen door elkaar: een script kreeg de bijlagen van een ander bericht."""
    vraag = "import bucky\nfor x in bucky.mail.inbox():\n  if x['subject'] == 'Relay 7 is quiet again':\n    m = x\nprint('ATT', len(bucky.mail.attachments(m['messageId'])))"
    assert "ATT 0" in code(vraag), "nog niet geopend, dus nog onbekend"
    code.t.app("Mail").locator(".os-mail-rij", has_text="Relay 7").click()
    code.t.win("mail").get_by_text("The certificate was renewed at 04:10").last.wait_for()
    uit = code(vraag + "\nprint(bucky.mail.read(m['messageId'])['body'])\nprint(bucky.mail.attachments(m['messageId'])[0]['filename'])")
    assert "ATT 1" in uit and "The certificate was renewed" in uit and "relay-7.txt" in uit


@regel("1.5.7")
def test_een_script_komt_niet_buiten_de_vm(code):
    for vraag, mis in MAG_NIET.items():
        uit = code(f"import bucky\nprint({vraag})\nprint('GOT PAST IT')")
        assert mis in uit and "GOT PAST IT" not in uit, vraag
    assert "no module named 'os'" in code("import os")
    # Een lus zonder eind houdt vanzelf op, en de VM blijft reageren.
    uit = code("while True:\n  x = 1")
    assert "COMPLETE" not in uit and "limit" in uit.lower()
    code.t.app("Files")
    assert code.t.win("files").is_visible()


def test_alle_voorbeeldscripts_draaien(tab):
    """Alle 21, tot het eind. Wie iets vraagt krijgt een antwoord."""
    t = tab()
    pg = t.binnen()
    t.app("Terminal")
    alle = [p for p in antwoord(t, "find /projects -name *.py").split("\n") if p.endswith(".py")]
    assert len(alle) == 21
    veld = t.win("terminal").locator(".os-term-rij input")
    for pad in alle:
        t.term("clear", f"run {pad}")
        for _ in range(12):
            pg.wait_for_function("() => { const p = document.querySelector('.os-term-ps').innerText.trim(); return p.endsWith('$') || p.length > 0; }")
            if pg.locator(".os-term-ps").inner_text().strip().endswith("$"):
                break
            veld.fill("4" if pad.endswith("menu.py") else "1")          # 4 is in dat menu de uitgang
            veld.press("Enter")
        uit = klaar(t)
        assert "COMPLETE" in uit and "ERROR" not in uit, (pad, uit[-500:])
