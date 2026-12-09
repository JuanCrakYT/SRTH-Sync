#!/usr/bin/env python3
"""Build (and optionally publish) a SRTH Sync release.

    python tools/release.py                 build dist/srth-sync-<version>.zip (program + Scratch VM + .vsix + wheel)
    python tools/release.py --installer     build the installer program with PyInstaller (a .exe on Windows, where it is built by default; --no-installer skips it)
    python tools/release.py --publish       also create a GitHub release with `gh` (needs `gh auth login`)
    python tools/release.py --pypi          also upload the wheel/sdist to PyPI with twine (needs a token)
    python tools/release.py --skip-tests --no-vsix

The version comes from package.json; the VS Code extension and the Python package are set to the same one.
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DIST = os.path.join(ROOT, "dist")
NPX = "npx.cmd" if os.name == "nt" else "npx"


def sh(cmd, cwd=ROOT, check=True):
    print("$", " ".join(cmd))
    r = subprocess.run(cmd, cwd=cwd)
    if check and r.returncode:
        sys.exit(f"command failed ({r.returncode}): {' '.join(cmd)}")
    return r.returncode == 0


def set_version(version):
    for rel in ("vscode-extension/package.json",):
        p = os.path.join(ROOT, rel)
        d = json.load(open(p, encoding="utf-8")); d["version"] = version
        json.dump(d, open(p, "w", encoding="utf-8", newline="\n"), indent=2, ensure_ascii=False)
    p = os.path.join(ROOT, "pyproject.toml")
    s = open(p, encoding="utf-8").read()
    import re
    s = re.sub(r'(?m)^version = ".*"$', f'version = "{version}"', s, count=1)
    open(p, "w", encoding="utf-8", newline="\n").write(s)
    p = os.path.join(ROOT, "python", "srth", "__init__.py")
    s = open(p, encoding="utf-8").read()
    s = re.sub(r'__version__ = ".*"', f'__version__ = "{version}"', s)
    open(p, "w", encoding="utf-8", newline="\n").write(s)


def main():
    os.chdir(ROOT)
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", help="override the version (default: package.json)")
    ap.add_argument("--skip-tests", action="store_true")
    ap.add_argument("--no-vsix", action="store_true")
    ap.add_argument("--installer", action="store_true", help="build the installer executable (on Windows this is the default; other systems build a program for that system)")
    ap.add_argument("--no-installer", action="store_true", help="do not build the installer .exe (Windows)")
    ap.add_argument("--no-vm", action="store_true", help="do not bundle the Scratch VM")
    ap.add_argument("--publish", action="store_true")
    ap.add_argument("--pypi", action="store_true")
    a = ap.parse_args()

    pkg = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf-8"))
    version = a.version or pkg["version"]
    if a.version:
        pkg["version"] = version
        json.dump(pkg, open(os.path.join(ROOT, "package.json"), "w", encoding="utf-8", newline="\n"), indent=2)
    set_version(version)

    sh(["node", "tools/sync-extension.js"])
    sh(["node", "tools/sync-python.js"])
    sh(["node", "tools/gen-docs.js"], check=False)
    if not a.skip_tests:
        for t in ("tests/language.js", "tests/link-control.js", "tests/run-plan.js", "tests/peers.js", "tests/updater.js"):
            if os.path.exists(os.path.join(ROOT, t)):
                sh(["node", t])
        sh([sys.executable, "tests/python-lib.py"])

    shutil.rmtree(DIST, ignore_errors=True)
    os.makedirs(DIST)
    stage = os.path.join(DIST, "stage")
    os.makedirs(stage)

    # 1) Python wheel + sdist (built first: the extension bundles the wheel so updating it updates the library too)
    def clean_build():
        for junk in ("build", "python/srth.egg-info"):
            shutil.rmtree(os.path.join(ROOT, junk), ignore_errors=True)
    clean_build()                         # a leftover build/ folder shadows the `build` module ("'build' is a package...")
    # -I: ignore the current folder, so nothing in the project can shadow the `build` package
    py_ok = sh([sys.executable, "-I", "-m", "build", "--outdir", DIST], check=False)
    if not py_ok:
        print("warning: `python -m build` failed (pip install build); falling back to `pip wheel` (no sdist)")
        clean_build()
        py_ok = sh([sys.executable, "-m", "pip", "wheel", ".", "--no-deps", "-w", DIST], check=False)
    clean_build()
    wheels = glob.glob(os.path.join(DIST, f"srth-{version}-*.whl"))
    if not py_ok or len(wheels) != 1:
        sys.exit(f"ERROR: expected exactly one srth-{version} wheel in dist/, found {len(wheels)}. Not publishing an incomplete release.")

    ext_lib = os.path.join(ROOT, "vscode-extension", "python-lib")
    shutil.rmtree(ext_lib, ignore_errors=True)
    os.makedirs(ext_lib)
    shutil.copy2(wheels[0], ext_lib)       # the extension bundles exactly the wheel of this version
    shutil.copy2(os.path.join(ROOT, "LICENSE"), os.path.join(ROOT, "vscode-extension", "LICENSE"))
    # 2) VS Code extension (with python-lib/*.whl inside)
    vsix = None
    if not a.no_vsix:
        vsix = os.path.join(DIST, f"srth-sync-{version}.vsix")
        if not sh([NPX, "--yes", "@vscode/vsce", "package", "--no-dependencies", "--allow-missing-repository", "-o", vsix], cwd=os.path.join(ROOT, "vscode-extension"), check=False):
            print("warning: the .vsix was not built (is npm / network available?)")
            vsix = None
    # 3) program folder (what installer/srth_installer.py copies into the fixed folder)
    prog = os.path.join(stage, "program")
    os.makedirs(prog)
    for name in ("src", "docs", "package.json", "scratch.cmd", "LICENSE", "README.md", "main.py"):
        s = os.path.join(ROOT, name)
        d = os.path.join(prog, name)
        shutil.copytree(s, d, ignore=shutil.ignore_patterns("__pycache__")) if os.path.isdir(s) else shutil.copy2(s, d)
    addon = os.path.join(ROOT, "assets", "scratch-addons", "addons", "srth-sync")
    shutil.copytree(addon, os.path.join(prog, "assets", "scratch-addons", "addons", "srth-sync"))
    l10n = os.path.join(ROOT, "assets", "scratch-addons", "addons-l10n", "en", "srth-sync.json")
    os.makedirs(os.path.join(prog, "assets", "scratch-addons", "addons-l10n", "en"))
    shutil.copy2(l10n, os.path.join(prog, "assets", "scratch-addons", "addons-l10n", "en", "srth-sync.json"))
    # 3b) Scratch VM (vendor/scratch-vm + its production dependencies)
    if not a.no_vm:
        vm = os.path.join(prog, "vm")
        shutil.copytree(os.path.join(ROOT, "vendor", "scratch-vm"), vm)
        npm = "npm.cmd" if os.name == "nt" else "npm"
        if not sh([npm, "install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=vm, check=False):
            print("warning: npm install failed, the VM is bundled without node_modules")
    if vsix:
        shutil.copy2(vsix, stage)
    for w in glob.glob(os.path.join(DIST, "*.whl")) + glob.glob(os.path.join(DIST, "*.tar.gz")):
        shutil.copy2(w, stage)

    zpath = os.path.join(DIST, f"srth-sync-{version}.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for base, _d, files in os.walk(stage):
            for f in files:
                p = os.path.join(base, f)
                z.write(p, os.path.relpath(p, stage))
    # the same content, as the payload of the installer
    payload = os.path.join(DIST, "payload.zip")
    shutil.copy2(zpath, payload)
    shutil.rmtree(stage)
    print("Built", zpath)
    installer = None
    if (a.installer or (os.name == "nt" and not a.no_installer)) and not a.no_installer:
        if subprocess.run([sys.executable, "-c", "import PyInstaller"], capture_output=True).returncode != 0:
            print("PyInstaller is missing: installing it (pip install pyinstaller)")
            if not sh([sys.executable, "-m", "pip", "install", "pyinstaller"], check=False):
                sys.exit("ERROR: could not install PyInstaller; run `pip install pyinstaller` or use --no-installer.")
        osname = {"nt": "windows", "posix": "mac" if sys.platform == "darwin" else "linux"}[os.name]
        name = f"SrthSync-Setup-{version}-{osname}"
        sep = ";" if os.name == "nt" else ":"
        sh([sys.executable, "-m", "PyInstaller", "--noconfirm", "--onefile", "--windowed", "--name", name,
            "--add-data", f"{payload}{sep}.", "--distpath", DIST, "--workpath", os.path.join(DIST, "pyi"), "--specpath", os.path.join(DIST, "pyi"),
            os.path.join(ROOT, "installer", "srth_installer.py")])
        shutil.rmtree(os.path.join(DIST, "pyi"), ignore_errors=True)
        installer = glob.glob(os.path.join(DIST, name + "*"))[0]
        print("Built installer", installer)

    if a.publish:
        assets = [zpath] + ([installer] if installer else []) + ([vsix] if vsix else []) + glob.glob(os.path.join(DIST, "*.whl")) + glob.glob(os.path.join(DIST, "*.tar.gz"))
        sh(["gh", "release", "create", f"v{version}", *assets, "--title", f"SRTH Sync {version}", "--generate-notes"])
    if a.pypi:
        sh([sys.executable, "-m", "twine", "upload", *glob.glob(os.path.join(DIST, "*.whl")), *glob.glob(os.path.join(DIST, "*.tar.gz"))])


if __name__ == "__main__":
    main()
