#!/usr/bin/env python3
"""Scratch Conversor (.srth) - Python launcher.

The core (parser / compiler / decompiler / server) is written in JavaScript under src/,
because the VS Code extension and the browser addon need it as is.
This file is a thin wrapper: it forwards its arguments to `node src/cli.js`.

Usage:
    python main.py unpack  game.sb3   [folder]
    python main.py pack    folder      [out.sb3]
    python main.py check   folder
    python main.py new     folder
    python main.py serve   folder [--port 8765] [--watch] [--pull]
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    node = shutil.which("node")
    if node is None:
        print("error: Node.js (v18 or newer) not found. Install it from https://nodejs.org", file=sys.stderr)
        return 127
    cli = ROOT / "src" / "cli.js"
    return subprocess.call([node, str(cli), *sys.argv[1:]])


if __name__ == "__main__":
    raise SystemExit(main())
