# Scratch Conversor (`.srth`)

Escribe proyectos de Scratch 3 como código de texto y sincronízalos con el editor del navegador.

```
Scratch Conversor/
├─ assets/scratch-addons/   Scratch Addons 1.45.2 + addon nuevo "srth-sync" (cargar como extensión sin empaquetar)
├─ src/core/                parser, compilador, decompilador, .sb3<->carpeta, zip (JS puro, sin dependencias)
├─ src/server/              servidor WebSocket localhost + protocolo con el navegador
├─ src/cli.js               unpack / pack / check / new / serve / control / updates
├─ vscode-extension/        extensión "Scratch SRTH" (lenguaje, resaltado, errores, autocompletado, servidor, push/pull)
├─ tests/                   pruebas automáticas
├─ test/                    "Grow a Garden" ya convertido a .srth (proyecto de prueba vinculable)
├─ docs/                    README.md + LOGICA.md (toda la lógica); se copian SUELTOS a cada proyecto (sin carpeta docs/)
├─ main.py / scratch.cmd    lanzadores (Python / Windows) -> node src/cli.js
└─ tools/sync-extension.js  copia src/core y src/server dentro de vscode-extension/
```

## Puesta en marcha

1. **Navegador**: `chrome://extensions` → modo desarrollador → *Cargar descomprimida* → `assets/scratch-addons`
   (desactiva antes la versión de la tienda de Scratch Addons para no duplicar). El addon **SRTH Sync** viene activado:
   verás un punto de color junto a "SRTH" en la barra del editor (gris = sin conexión, verde = conectado; clic = conectar; con la conexión activa, clic abre el menú **Pull desde VS Code** (código / proyecto completo) o desconectar).
2. **VS Code**: copia `vscode-extension/` a `~/.vscode/extensions/scratch-srth` (o ábrela y pulsa F5; o `npx @vscode/vsce package`). Abre la carpeta `test/` (o cualquier proyecto con `stage.srth`).
3. En VS Code: el servidor arranca solo (`Scratch: Start Server`, puerto 8765). Abre un proyecto en scratch.mit.edu/projects/editor, o carga el `.sb3` equivalente (`python main.py pack test juego.sb3`).
4. Edita un `.srth` y guarda → se envía al navegador. Comandos: **Push / Pull / Push Full / Green Flag / Stop All / Check / Import / Export** (`Ctrl+Shift+P` → "Scratch:").

## CLI

```
python main.py unpack juego.sb3 [carpeta]
python main.py pack   carpeta   [salida.sb3]
python main.py check  carpeta
python main.py new    carpeta
python main.py serve  carpeta --watch --pull      # sin VS Code
python main.py green-flag                         # servidor serve activo
python main.py stop-all                           # servidor serve activo
python main.py check-updates                      # comprobar actualizaciones
```
(Windows: `scratch.cmd ...`; requiere Node ≥ 18.)

## Seguridad

El servidor escucha solo en `127.0.0.1` y rechaza conexiones cuyo `Origin` no esté en `srth.allowedOrigins`
(por defecto scratch.mit.edu y el editor local), para que otras webs no puedan escribir en tu disco.

## Pruebas

`tests/language.js` (28 casos), `tests/full-roundtrip.js proyecto.sb3` (.sb3→carpeta→.sb3), `tests/vm-live.js` y `tests/integration.js`
(usan el `scratch-vm` real: `npm i scratch-vm@0.2.0-prerelease.20220222132735` en otra carpeta y `VM_PATH=.../node_modules/scratch-vm`).
