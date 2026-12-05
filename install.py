#!/usr/bin/env python3
"""Scratch SRTH installer (shipped inside every release).

Installs the program into a FIXED folder and the extension into VS Code:
    Windows  %LOCALAPPDATA%\\ScratchSrth      macOS  ~/Library/Application Support/ScratchSrth      Linux  ~/.local/share/scratch-srth

    python install.py              install / update
    python install.py --dir PATH   use another folder
    python install.py --no-vscode  do not touch VS Code
    python install.py --pip        also `pip install` the srth Python library from this release
    python install.py --uninstall  remove the folder and the VS Code extension
"""
import argparse
import glob
import json
import os
import platform
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EXT_ID = "juancrakyt.scratch-srth"


def default_dir():
    s = platform.system()
    if s == "Windows":
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local"), "ScratchSrth")
    if s == "Darwin":
        return os.path.expanduser("~/Library/Application Support/ScratchSrth")
    return os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "scratch-srth")


def find_code():
    names = ["code", "code-insiders", "codium", "cursor"]
    if platform.system() == "Windows":
        names = [n + ".cmd" for n in names] + names
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def run(cmd):
    print("  $", " ".join(cmd))
    return subprocess.run(cmd, capture_output=True, text=True, shell=(platform.system() == "Windows" and cmd[0].lower().endswith(".cmd")))


def main():
    ap = argparse.ArgumentParser(description="Scratch SRTH installer")
    ap.add_argument("--dir", default=default_dir())
    ap.add_argument("--no-vscode", action="store_true")
    ap.add_argument("--pip", action="store_true")
    ap.add_argument("--uninstall", action="store_true")
    a = ap.parse_args()
    dest = os.path.abspath(a.dir)

    if a.uninstall:
        code = find_code()
        if code:
            run([code, "--uninstall-extension", EXT_ID])
        shutil.rmtree(dest, ignore_errors=True)
        print("Removed", dest)
        return 0

    program = os.path.join(HERE, "program")
    if not os.path.isdir(program):
        print("error: the 'program' folder is missing next to install.py (use the release zip).", file=sys.stderr)
        return 1
    print("Installing into", dest)
    os.makedirs(dest, exist_ok=True)
    for name in os.listdir(program):
        src, dst = os.path.join(program, name), os.path.join(dest, name)
        if os.path.isdir(dst):
            shutil.rmtree(dst)
        if os.path.isdir(src):
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)
    version = "unknown"
    try:
        with open(os.path.join(program, "package.json"), encoding="utf-8") as f:
            version = json.load(f).get("version", version)
    except OSError:
        pass
    with open(os.path.join(dest, "installed.json"), "w", encoding="utf-8") as f:
        json.dump({"version": version, "dir": dest}, f, indent=2)

    # launchers: `scratch` (needs Node.js >= 18, or use `pip install srth` which bundles it)
    if platform.system() == "Windows":
        shutil.copy2(os.path.join(program, "scratch.cmd"), os.path.join(dest, "scratch.cmd"))
    else:
        launcher = os.path.join(dest, "scratch")
        with open(launcher, "w", encoding="utf-8", newline="\n") as f:
            f.write('#!/bin/sh\nexec node "$(dirname "$0")/src/cli.js" "$@"\n')
        os.chmod(launcher, 0o755)
    print("  scratch command:", dest, "(add this folder to your PATH to use `scratch` anywhere)")
    print("  Scratch Addons addon (srth-sync):", os.path.join(dest, "assets", "scratch-addons", "addons", "srth-sync"))

    vsix = sorted(glob.glob(os.path.join(HERE, "*.vsix")))
    if not a.no_vscode and vsix:
        code = find_code()
        if code:
            r = run([code, "--install-extension", vsix[-1], "--force"])
            print(r.stdout.strip() or r.stderr.strip())
        else:
            print("  VS Code was not found in PATH. Install manually:  code --install-extension", vsix[-1])
    if a.pip:
        wheels = sorted(glob.glob(os.path.join(HERE, "*.whl")))
        r = subprocess.run([sys.executable, "-m", "pip", "install", "--upgrade", *(wheels[-1:] or ["srth"])])
        if r.returncode:
            print("  pip install failed")
    print("Done. Version", version)
    return 0


if __name__ == "__main__":
    sys.exit(main())
