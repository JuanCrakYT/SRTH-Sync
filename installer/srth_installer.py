#!/usr/bin/env python3
"""SRTH Sync installer.

Double-click (GUI): choose the folder and the version, press Install.
Command line:
    SrthSync-Setup --silent [--dir PATH] [--version 1.2.0|bundled] [--no-vscode] [--no-vm] [--pip] [--add-to-path]
    SrthSync-Setup --list-versions
    SrthSync-Setup --uninstall [--dir PATH]

Default folder: Windows %LOCALAPPDATA%\\SrthSync, macOS ~/Library/Application Support/SrthSync, Linux ~/.local/share/srth-sync.
It installs the program (compiler, `scratch` command, Scratch VM, Scratch Addons addon files) and the VS Code extension.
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


# ------------------------------------------------------------------ install / uninstall
def install(dest, version=None, vscode=True, vm=True, pip=False, add_to_path=False, log=print):
    dest = os.path.abspath(dest)
    z, label = open_payload(version, log)
    tmp = tempfile.mkdtemp(prefix="srth_inst_")
    try:
        z.extractall(tmp)
        prog = os.path.join(tmp, "program")
        if not os.path.isdir(prog):
            raise RuntimeError("Invalid package (program/ missing).")
        log(f"Installing into {dest}")
        os.makedirs(dest, exist_ok=True)
        for name in os.listdir(prog):
            if name == "vm" and not vm:
                continue
            s, d = os.path.join(prog, name), os.path.join(dest, name)
            if os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
            shutil.copytree(s, d) if os.path.isdir(s) else shutil.copy2(s, d)
        ver = json.load(open(os.path.join(prog, "package.json"), encoding="utf-8")).get("version", "unknown")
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
        if platform.system() == "Windows":
            _windows_integration(dest, ver, add_to_path, log)
        elif add_to_path:
            log(f"  Add {dest} to your PATH to use `scratch` anywhere.")
        log(f"Done. Version {ver}.")
        return dest
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _windows_integration(dest, ver, add_to_path, log):
    try:
        import winreg
    except ImportError:
        return
    try:
        key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SrthSync")
        for k, v in (("DisplayName", "SRTH Sync"), ("DisplayVersion", ver), ("InstallLocation", dest), ("Publisher", "JuanCrakYT"),
                     ("UninstallString", f'"{os.path.join(dest, "uninstall.exe")}" --uninstall --silent --dir "{dest}"')):
            winreg.SetValueEx(key, k, 0, winreg.REG_SZ, v)
        winreg.CloseKey(key)
        log("  Registered in Apps & features (uninstall).")
        if add_to_path:
            env = winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment", 0, winreg.KEY_READ | winreg.KEY_WRITE)
            try:
                cur, _t = winreg.QueryValueEx(env, "Path")
            except FileNotFoundError:
                cur = ""
            if dest.lower() not in cur.lower().split(";"):
                winreg.SetValueEx(env, "Path", 0, winreg.REG_EXPAND_SZ, (cur.rstrip(";") + ";" if cur else "") + dest)
                log("  Added to your user PATH (open a new terminal).")
            winreg.CloseKey(env)
    except OSError as e:
        log("  Windows registration skipped: " + str(e))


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
    root.geometry("560x430")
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

    opts = {k: tk.BooleanVar(value=v) for k, v in (("vscode", True), ("vm", True), ("path", platform.system() == "Windows"), ("pip", False))}
    for k, label in (("vscode", "Install the VS Code extension"), ("vm", "Include the Scratch VM"), ("path", "Add the folder to PATH (so `scratch` works in any terminal)"), ("pip", "Also install the Python library (pip install srth)")):
        ttk.Checkbutton(frm, text=label, variable=opts[k]).pack(anchor="w")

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
                install(dir_var.get(), version, opts["vscode"].get(), opts["vm"].get(), opts["pip"].get(), opts["path"].get(), log)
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
    ap.add_argument("--add-to-path", action="store_true")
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
        install(a.dir, a.version, not a.no_vscode, not a.no_vm, a.pip, a.add_to_path)
        return 0
    try:
        gui()
    except ImportError:
        print("tkinter is not available: running a silent install into", a.dir)
        install(a.dir, a.version, True, True, False, False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
