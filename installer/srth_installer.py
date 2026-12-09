#!/usr/bin/env python3
"""SRTH Sync installer.

Double-click (GUI): choose the folder and the version, press Install.
Command line:
    SrthSync-Setup --silent [--dir PATH] [--version 1.2.0|bundled] [--no-vscode] [--no-vm] [--pip] [--no-path] [--force]
    SrthSync-Setup --list-versions
    SrthSync-Setup --uninstall [--dir PATH]

Default folder: Windows %LOCALAPPDATA%\\SrthSync, macOS ~/Library/Application Support/SrthSync, Linux ~/.local/share/srth-sync.
It installs the program only when neither the source code nor a working installation is found (--force overrides), asks whether to add
the folder to PATH (checked by default, skipped if it is already there). It installs the program (compiler, `scratch` command, Scratch VM, Scratch Addons addon files) and the VS Code extension.
"""
import argparse
import glob
import io
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

REPO = "JuanCrakYT/Scratch-Conversor"
EXT_ID = "juancrakyt.srth-sync"
APP = "SrthSync"


def resource(name):
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    for p in (os.path.join(base, name), os.path.join(base, "..", "dist", name)):
        if os.path.exists(p):
            return p
    return None


def default_dir():
    s = platform.system()
    if s == "Windows":
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local"), APP)
    if s == "Darwin":
        return os.path.expanduser("~/Library/Application Support/" + APP)
    return os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "srth-sync")


def find_code():
    names = ["code", "code-insiders", "codium", "cursor"]
    if platform.system() == "Windows":
        names = [n + ".cmd" for n in names] + names
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def _run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, shell=(platform.system() == "Windows" and cmd[0].lower().endswith(".cmd")))


# ------------------------------------------------------------------ versions (GitHub releases)
def list_versions(timeout=10):
    """[{tag, name, zip_url}] of the published releases (newest first). Empty when offline."""
    req = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases", headers={"User-Agent": "srth-sync-installer"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.load(r)
    out = []
    for rel in data:
        zip_url = next((a["browser_download_url"] for a in rel.get("assets", []) if a["name"].startswith("srth-sync-") and a["name"].endswith(".zip")), None)
        if zip_url:
            out.append({"tag": rel["tag_name"], "name": rel.get("name") or rel["tag_name"], "zip_url": zip_url})
    return out


def bundled_version():
    p = resource("payload.zip")
    if not p:
        return None
    with zipfile.ZipFile(p) as z:
        return json.loads(z.read("program/package.json")).get("version")


def open_payload(version, log):
    """Return (zipfile.ZipFile, label). `version` None/'bundled' uses the payload inside this installer."""
    if not version or version == "bundled":
        p = resource("payload.zip")
        if not p:
            raise RuntimeError("This installer has no bundled payload; choose a version to download.")
        return zipfile.ZipFile(p), "bundled"
    info = next((v for v in list_versions() if v["tag"].lstrip("v") == version.lstrip("v")), None)
    if not info:
        raise RuntimeError(f"Version {version} was not found on GitHub.")
    log(f"Downloading {info['zip_url']} ...")
    req = urllib.request.Request(info["zip_url"], headers={"User-Agent": "srth-sync-installer"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    return zipfile.ZipFile(io.BytesIO(data)), info["tag"]


# ------------------------------------------------------------------ what is already there?
def _norm(p):
    return os.path.normcase(os.path.normpath(os.path.expandvars(p.strip().strip('"')))).rstrip("\\/")


def _is_source(d):
    return all(os.path.exists(os.path.join(d, *p)) for p in (("tools", "release.py"), ("vscode-extension", "package.json"), ("src", "cli.js")))


def _is_program(d):
    return os.path.isfile(os.path.join(d, "src", "cli.js")) and any(os.path.isfile(os.path.join(d, n)) for n in ("scratch.cmd", "scratch"))


def _cli_works(d):
    """True when `node src/cli.js` in that folder prints the SRTH usage (or when Node is missing, so reinstalling would not help)."""
    node = shutil.which("node")
    if not node:
        return True
    try:
        r = subprocess.run([node, os.path.join(d, "src", "cli.js")], capture_output=True, text=True, timeout=20)
        return "SRTH Sync" in (r.stdout + r.stderr)
    except Exception:
        return False


def find_existing(start_dirs=None):
    """The source checkout or a working installation that makes installing the program unnecessary.
    Returns {"kind": "source"|"installed", "dir": path} or None."""
    seen = []
    walk_from = list(start_dirs or []) + [os.getcwd()]
    if getattr(sys, "frozen", False):
        walk_from.append(os.path.dirname(sys.executable))
    else:
        walk_from.append(os.path.dirname(os.path.abspath(__file__)))
    for s in walk_from:                                  # source code: this folder or any parent
        d = os.path.abspath(s)
        while True:
            if d not in seen:
                seen.append(d)
                if _is_source(d):
                    return {"kind": "source", "dir": d}
            up = os.path.dirname(d)
            if up == d:
                break
            d = up
    cands = [default_dir()] + [os.path.abspath(x) for x in (start_dirs or [])]
    for n in ("scratch.cmd", "scratch") if platform.system() == "Windows" else ("scratch",):
        w = shutil.which(n)
        if w:
            cands.append(os.path.dirname(os.path.realpath(w)))
    for d in cands:
        if os.path.isdir(d) and _is_program(d) and _cli_works(d):
            return {"kind": "installed", "dir": d}
    return None


def path_entries():
    """Entries of PATH: this process's plus (on Windows) the user and system ones stored in the registry."""
    out = [e for e in os.environ.get("PATH", "").split(os.pathsep) if e]
    if platform.system() == "Windows":
        try:
            import winreg
            for hive, sub in ((winreg.HKEY_CURRENT_USER, "Environment"), (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment")):
                try:
                    with winreg.OpenKey(hive, sub) as k:
                        out += [e for e in winreg.QueryValueEx(k, "Path")[0].split(";") if e]
                except OSError:
                    pass
        except ImportError:
            pass
    return out


def in_path(folder):
    f = _norm(folder)
    return any(_norm(e) == f for e in path_entries())


# ------------------------------------------------------------------ install / uninstall
def install(dest, version=None, vscode=True, vm=True, pip=False, add_to_path=False, log=print, force=False):
    dest = os.path.abspath(dest)
    existing = None if force else find_existing([dest])
    if existing:
        log(f"The project is already available ({'source code' if existing['kind'] == 'source' else 'working installation'}): {existing['dir']}")
        log("  Skipping the program install (use --force / 'Install anyway' to install it again).")
    z, label = open_payload(version, log)
    tmp = tempfile.mkdtemp(prefix="srth_inst_")
    try:
        z.extractall(tmp)
        prog = os.path.join(tmp, "program")
        if not os.path.isdir(prog):
            raise RuntimeError("Invalid package (program/ missing).")
        ver = json.load(open(os.path.join(prog, "package.json"), encoding="utf-8")).get("version", "unknown")
        if not existing:
            log(f"Installing into {dest}")
            os.makedirs(dest, exist_ok=True)
            for name in os.listdir(prog):
                if name == "vm" and not vm:
                    continue
                s, d = os.path.join(prog, name), os.path.join(dest, name)
                if os.path.isdir(d):
                    shutil.rmtree(d, ignore_errors=True)
                shutil.copytree(s, d) if os.path.isdir(s) else shutil.copy2(s, d)
            json.dump({"version": ver, "dir": dest, "source": label}, open(os.path.join(dest, "installed.json"), "w", encoding="utf-8"), indent=2)

            if platform.system() == "Windows":
                shutil.copy2(os.path.join(prog, "scratch.cmd"), os.path.join(dest, "scratch.cmd"))
            else:
                launcher = os.path.join(dest, "scratch")
                open(launcher, "w", encoding="utf-8", newline="\n").write('#!/bin/sh\nexec node "$(dirname "$0")/src/cli.js" "$@"\n')
                os.chmod(launcher, 0o755)
            # keep a copy of this installer as the uninstaller
            me = sys.executable if getattr(sys, "frozen", False) else None
            if me:
                shutil.copy2(me, os.path.join(dest, "uninstall" + (".exe" if platform.system() == "Windows" else "")))
            log("  Scratch Addons addon files: " + os.path.join(dest, "assets", "scratch-addons", "addons", "srth-sync"))
            if vm and os.path.isdir(os.path.join(dest, "vm")):
                log("  Scratch VM: " + os.path.join(dest, "vm"))
        vsix = sorted(glob.glob(os.path.join(tmp, "*.vsix")))
        if vscode and vsix:
            code = find_code()
            if code:
                for legacy in ("juancrakyt.scratch-srth", "scratch-conversor.scratch-srth"):   # removes broken leftovers of the old name
                    _run([code, "--uninstall-extension", legacy])
                r = _run([code, "--install-extension", vsix[-1], "--force"])
                log("  VS Code: " + (r.stdout.strip() or r.stderr.strip()))
            else:
                keep = os.path.join(dest, os.path.basename(vsix[-1]))
                shutil.copy2(vsix[-1], keep)
                log(f"  VS Code was not found in PATH. Install manually: code --install-extension \"{keep}\"")
        elif vscode:
            log("  No .vsix in this package.")
        if pip:
            wheels = sorted(glob.glob(os.path.join(tmp, "*.whl")))
            py = sys.executable if not getattr(sys, "frozen", False) else "python"
            # --no-deps: never replace the user's pygame / pygame-ce; only add the Node runtime when it is missing
            r = subprocess.run([py, "-m", "pip", "install", "--upgrade", "--force-reinstall", "--no-deps", *(wheels[-1:] or ["srth"])])
            if r.returncode == 0 and subprocess.run([py, "-c", "import nodejs_wheel"], capture_output=True).returncode != 0:
                r = subprocess.run([py, "-m", "pip", "install", "nodejs-wheel-binaries>=18"])
            log("  Python library: " + ("installed" if r.returncode == 0 else "pip failed"))
        path_dir = existing["dir"] if existing else dest
        if platform.system() == "Windows":
            if not existing:
                _windows_register(dest, ver, log)
            if add_to_path:
                if in_path(path_dir):
                    log(f"  {path_dir} is already in your PATH.")
                else:
                    _windows_add_to_path(path_dir, log)
        elif add_to_path and not in_path(path_dir):
            log(f"  Add {path_dir} to your PATH to use `scratch` anywhere.")
        log(f"Done. Version {ver}.")
        return dest
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _windows_register(dest, ver, log):
    try:
        import winreg
        key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SrthSync")
        for k, v in (("DisplayName", "SRTH Sync"), ("DisplayVersion", ver), ("InstallLocation", dest), ("Publisher", "JuanCrakYT"),
                     ("UninstallString", f'"{os.path.join(dest, "uninstall.exe")}" --uninstall --silent --dir "{dest}"')):
            winreg.SetValueEx(key, k, 0, winreg.REG_SZ, v)
        winreg.CloseKey(key)
        log("  Registered in Apps & features (uninstall).")
    except (ImportError, OSError) as e:
        log("  Windows registration skipped: " + str(e))


def _windows_add_to_path(folder, log):
    try:
        import winreg
        env = winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment", 0, winreg.KEY_READ | winreg.KEY_WRITE)
        try:
            cur, _t = winreg.QueryValueEx(env, "Path")
        except FileNotFoundError:
            cur = ""
        winreg.SetValueEx(env, "Path", 0, winreg.REG_EXPAND_SZ, (cur.rstrip(";") + ";" if cur else "") + folder)
        winreg.CloseKey(env)
        log("  Added to your user PATH (open a new terminal).")
        try:   # tell running programs (Explorer, new terminals) that the environment changed
            import ctypes
            ctypes.windll.user32.SendMessageTimeoutW(0xFFFF, 0x1A, 0, "Environment", 2, 5000, None)
        except Exception:
            pass
    except (ImportError, OSError) as e:
        log("  Could not edit PATH: " + str(e))


def uninstall(dest, log=print):
    code = find_code()
    if code:
        _run([code, "--uninstall-extension", EXT_ID])
        for legacy in ("juancrakyt.scratch-srth", "scratch-conversor.scratch-srth"):   # ids used before the rename
            _run([code, "--uninstall-extension", legacy])
    if platform.system() == "Windows":
        try:
            import winreg
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SrthSync")
        except Exception:
            pass
        try:   # take our folder out of the user PATH
            import winreg
            env = winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment", 0, winreg.KEY_READ | winreg.KEY_WRITE)
            cur, _t = winreg.QueryValueEx(env, "Path")
            keep = [e for e in cur.split(";") if e and _norm(e) != _norm(dest)]
            if len(keep) != len([e for e in cur.split(";") if e]):
                winreg.SetValueEx(env, "Path", 0, winreg.REG_EXPAND_SZ, ";".join(keep))
            winreg.CloseKey(env)
        except Exception:
            pass
    # the running uninstaller lives inside the folder: remove everything else and schedule the rest
    for name in os.listdir(dest) if os.path.isdir(dest) else []:
        if name.startswith("uninstall"):
            continue
        p = os.path.join(dest, name)
        shutil.rmtree(p, ignore_errors=True) if os.path.isdir(p) else os.remove(p)
    log(f"Removed {dest} (the uninstaller file itself can be deleted manually).")


# ------------------------------------------------------------------ GUI
def gui():
    import threading
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    root = tk.Tk()
    root.title("SRTH Sync - Setup")
    root.geometry("600x560")
    frm = ttk.Frame(root, padding=14)
    frm.pack(fill="both", expand=True)
    ttk.Label(frm, text="SRTH Sync", font=("Segoe UI", 16, "bold")).pack(anchor="w")
    ttk.Label(frm, text="Installs the program, the Scratch VM and the VS Code extension.").pack(anchor="w", pady=(0, 10))

    ttk.Label(frm, text="Install folder").pack(anchor="w")
    row = ttk.Frame(frm); row.pack(fill="x", pady=(0, 8))
    dir_var = tk.StringVar(value=default_dir())
    ttk.Entry(row, textvariable=dir_var).pack(side="left", fill="x", expand=True)
    ttk.Button(row, text="Browse...", command=lambda: dir_var.set(filedialog.askdirectory(initialdir=dir_var.get()) or dir_var.get())).pack(side="left", padx=(6, 0))

    ttk.Label(frm, text="Version").pack(anchor="w")
    bv = bundled_version()
    ver_var = tk.StringVar(value=f"bundled ({bv})" if bv else "")
    combo = ttk.Combobox(frm, textvariable=ver_var, state="readonly", values=[f"bundled ({bv})"] if bv else [])
    combo.pack(fill="x", pady=(0, 8))

    def load_versions():
        try:
            vs = list_versions()
            vals = ([f"bundled ({bv})"] if bv else []) + [v["tag"] for v in vs]
            root.after(0, lambda: combo.configure(values=vals))
        except Exception:
            pass
    threading.Thread(target=load_versions, daemon=True).start()

    existing = find_existing()
    opts = {k: tk.BooleanVar(value=v) for k, v in (("vscode", True), ("vm", True), ("path", platform.system() == "Windows"), ("pip", False), ("force", False))}
    status = ttk.Label(frm, foreground="#1a7f37", wraplength=520, justify="left")
    status.pack(anchor="w", pady=(0, 6))
    if existing:
        status.configure(text=("Source code found" if existing["kind"] == "source" else "A working installation was found") + f": {existing['dir']}\nThe program will not be installed again.")
        ttk.Checkbutton(frm, text="Install the program anyway", variable=opts["force"]).pack(anchor="w")
    else:
        status.configure(text="The program is not installed yet: it will be installed into the folder above.")
    for k, label in (("vscode", "Install the VS Code extension"), ("vm", "Include the Scratch VM"), ("path", "Add the folder to PATH (so `scratch` works in any terminal)"), ("pip", "Also install the Python library (pip install srth)")):
        cb = ttk.Checkbutton(frm, text=label, variable=opts[k])
        cb.pack(anchor="w")
        if k == "path":
            target = existing["dir"] if existing else dir_var.get()
            if in_path(target):
                opts["path"].set(False)
                cb.configure(state="disabled", text="Add the folder to PATH (already in your PATH)")

    box = tk.Text(frm, height=8, state="disabled")
    box.pack(fill="both", expand=True, pady=8)

    def log(msg):
        def w():
            box.configure(state="normal"); box.insert("end", msg + "\n"); box.see("end"); box.configure(state="disabled")
        root.after(0, w)

    btn = ttk.Button(frm, text="Install")
    btn.pack(anchor="e")

    def go():
        btn.configure(state="disabled")
        v = ver_var.get()
        version = None if v.startswith("bundled") or not v else v
        def work():
            try:
                install(dir_var.get(), version, opts["vscode"].get(), opts["vm"].get(), opts["pip"].get(), opts["path"].get(), log, opts["force"].get())
                root.after(0, lambda: messagebox.showinfo("SRTH Sync", "Installation finished."))
            except Exception as e:
                log("ERROR: " + str(e))
                root.after(0, lambda: messagebox.showerror("SRTH Sync", str(e)))
            root.after(0, lambda: btn.configure(state="normal"))
        threading.Thread(target=work, daemon=True).start()
    btn.configure(command=go)
    root.mainloop()


def main():
    ap = argparse.ArgumentParser(description="SRTH Sync installer")
    ap.add_argument("--dir", default=default_dir())
    ap.add_argument("--version", default="bundled")
    ap.add_argument("--silent", action="store_true", help="no window")
    ap.add_argument("--no-vscode", action="store_true")
    ap.add_argument("--no-vm", action="store_true")
    ap.add_argument("--pip", action="store_true")
    ap.add_argument("--add-to-path", action="store_true", help="(default on Windows)")
    ap.add_argument("--no-path", action="store_true", help="do not add the folder to PATH")
    ap.add_argument("--force", action="store_true", help="install the program even if the source code or a working installation exists")
    ap.add_argument("--list-versions", action="store_true")
    ap.add_argument("--uninstall", action="store_true")
    a = ap.parse_args()
    if a.list_versions:
        for v in list_versions():
            print(v["tag"])
        return 0
    if a.uninstall:
        uninstall(os.path.abspath(a.dir))
        return 0
    if a.silent or len(sys.argv) > 1:
        install(a.dir, a.version, not a.no_vscode, not a.no_vm, a.pip, (a.add_to_path or platform.system() == "Windows") and not a.no_path, force=a.force)
        return 0
    try:
        gui()
    except ImportError:
        print("tkinter is not available: running a silent install into", a.dir)
        install(a.dir, a.version, True, True, False, False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
