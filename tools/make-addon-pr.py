#!/usr/bin/env python3
"""Apply the srth-sync addon to a checkout of https://github.com/ScratchAddons/ScratchAddons (ready for a PR).

    python tools/make-addon-pr.py /path/to/ScratchAddons

Copies addons/srth-sync/, adds addons-l10n/en/srth-sync.json and inserts "srth-sync" in addons/addons.json
above the "NEW ADDONS ABOVE THIS" marker. Then:  git checkout -b add-srth-sync && git add -A && git commit && gh pr create
"""
import os
import shutil
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "assets", "scratch-addons")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    up = os.path.abspath(sys.argv[1])
    if not os.path.isfile(os.path.join(up, "addons", "addons.json")):
        sys.exit("not a ScratchAddons checkout (addons/addons.json missing)")
    dst = os.path.join(up, "addons", "srth-sync")
    shutil.rmtree(dst, ignore_errors=True)
    shutil.copytree(os.path.join(SRC, "addons", "srth-sync"), dst)
    # the self-update menu entry makes no sense inside the official extension (it updates addons itself)
    us = os.path.join(dst, "userscript.js")
    t = open(us, encoding="utf-8").read()
    t = "".join(l for l in t.splitlines(True) if 'item(msg("menuVersions"), openVersions);' not in l)
    open(us, "w", encoding="utf-8", newline="\n").write(t)
    os.makedirs(os.path.join(up, "addons-l10n", "en"), exist_ok=True)
    shutil.copy2(os.path.join(SRC, "addons-l10n", "en", "srth-sync.json"), os.path.join(up, "addons-l10n", "en", "srth-sync.json"))
    p = os.path.join(up, "addons", "addons.json")
    s = open(p, encoding="utf-8").read()
    if '"srth-sync"' not in s:
        marker = '  "// NEW ADDONS ABOVE THIS'
        i = s.index(marker)
        s = s[:i] + '  "srth-sync",\n' + s[i:]
        open(p, "w", encoding="utf-8", newline="\n").write(s)
    print("Done. Review `git diff`, then open the pull request.")
    print("PR description: docs/ADDON_PR.md")


if __name__ == "__main__":
    main()
