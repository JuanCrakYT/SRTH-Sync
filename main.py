#!/usr/bin/env python3
"""Scratch Conversor (.srth) - lanzador en Python.

El núcleo (parser / compilador / decompilador / servidor) está en JavaScript en src/,
porque la extensión de VS Code y el addon del navegador lo necesitan tal cual.
Este archivo es un envoltorio fino: reenvía los argumentos a `node src/cli.js`.

Uso:
    python main.py unpack  juego.sb3  [carpeta]
    python main.py pack    carpeta    [salida.sb3]
    python main.py check   carpeta
    python main.py new     carpeta
    python main.py serve   carpeta [--port 8765] [--watch] [--pull]
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    node = shutil.which("node")
    if node is None:
        print("error: no se encontró Node.js (v18 o superior). Instálalo desde https://nodejs.org", file=sys.stderr)
        return 127
    cli = ROOT / "src" / "cli.js"
    return subprocess.call([node, str(cli), *sys.argv[1:]])


if __name__ == "__main__":
    raise SystemExit(main())
