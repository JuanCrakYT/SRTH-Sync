#!/usr/bin/env python3
"""Installer logic: installs only when neither the source code nor a working installation exists; PATH detection."""
import os, shutil, subprocess, sys, tempfile, glob
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
payload = os.path.join(ROOT, "dist", "payload.zip")
if not os.path.exists(payload):
    print("SKIP installer (build dist/payload.zip first: python tools/release.py --skip-tests --no-vsix --no-installer)"); sys.exit(0)
iso = tempfile.mkdtemp(prefix="srth_iso_")
shutil.copy2(os.path.join(ROOT, "installer", "srth_installer.py"), iso)
shutil.copy2(payload, iso)
dest = os.path.join(iso, "target")
run = lambda *a: subprocess.run([sys.executable, "-I", os.path.join(iso, "srth_installer.py"), "--silent", "--dir", dest, "--no-vscode", *a], cwd=iso, capture_output=True, text=True).stdout
try:
    o = run(); assert "Installing into" in o and os.path.isfile(os.path.join(dest, "src", "cli.js")), o
    o = run(); assert "already available (working installation)" in o and "Installing into" not in o, o
    o = run("--force"); assert "Installing into" in o, o
    sys.path.insert(0, iso)
    import srth_installer as s
    assert s.in_path(os.path.dirname(sys.executable)) == (os.path.normcase(os.path.dirname(sys.executable)) in [os.path.normcase(x.rstrip("/\\")) for x in os.environ["PATH"].split(os.pathsep)])
    os.environ["PATH"] += os.pathsep + dest + os.sep
    assert s.in_path(dest) and not s.in_path(dest + "-other")
    print("✔ installer (skips when installed, --force, PATH detection)")
finally:
    shutil.rmtree(iso, ignore_errors=True)
