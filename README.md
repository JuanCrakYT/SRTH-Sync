# Scratch Conversor (`.srth`)

Write Scratch 3 projects as plain text code and keep them in sync with the Scratch editor in your browser.

`.srth` is a small, Python-style text language whose logic is exactly that of the Scratch 3 blocks. A project is just a folder of text files (plus costume and sound files), so you can use real editors, version control, search and diffs, while still seeing the result live in scratch.mit.edu.

## Features

- **`.srth` language**: parser, compiler and decompiler. `.sb3` → folder → `.sb3` round-trips code, comments, variables, lists, monitors and assets.
- **Live sync**: save a file in VS Code and the blocks update in the browser editor without a reload; pull changes back from the browser at any time.
- **VS Code extension** ("Scratch SRTH"): syntax highlighting, error diagnostics, autocompletion, local server, Push / Pull / Green Flag / Stop All, diff before pulling, and a debugger panel.
- **Scratch Addons addon** ("SRTH Sync (VS Code)"): the browser side of the connection.
- **CLI**: unpack, pack, check, create and serve projects without VS Code.
- Pure JavaScript, no runtime dependencies. Requires Node.js 18 or newer.

## Repository layout

```
Scratch Conversor/
├─ assets/scratch-addons/   Scratch Addons 1.45.2 + the new "srth-sync" addon (load as an unpacked extension)
├─ src/core/                parser, compiler, decompiler, .sb3 <-> folder, zip (pure JS, no dependencies)
├─ src/server/              localhost WebSocket server + browser protocol
├─ src/cli.js               unpack / pack / check / new / serve / green-flag / stop-all / updates
├─ vscode-extension/        "Scratch SRTH" extension (language, highlighting, errors, autocompletion, server, push/pull, debugger)
├─ tests/                   automated tests
├─ docs/                    README.md + LOGIC.md (the full language and format reference)
├─ main.py / scratch.cmd    launchers (Python / Windows) -> node src/cli.js
└─ tools/                   gen-docs.js (block catalog), sync-extension.js (copies src/ into vscode-extension/)
```

`docs/README.md` and `docs/LOGIC.md` are copied **loose** into every project you create, import or pull (no `docs/` folder is created inside projects).

## Installation

### 1. Browser: the Scratch Addons addon

The addon **SRTH Sync (VS Code)** is **not enabled by default**. It runs inside Scratch Addons:

- **Once the addon is merged upstream** into Scratch Addons, install Scratch Addons from your browser's store, open its settings and enable **SRTH Sync (VS Code)**.
- **Until then**, load the bundled fork:
  1. Open `chrome://extensions` (or your Chromium browser's equivalent) and turn on *Developer mode*.
  2. Click *Load unpacked* and select `assets/scratch-addons`.
  3. Disable the store version of Scratch Addons first so the two do not clash.
  4. Open the Scratch Addons settings and enable **SRTH Sync (VS Code)**.

When it is enabled you will see a colored dot next to "SRTH" in the editor bar (gray = disconnected, green = connected). Click it to connect; while connected, clicking opens a menu with **Pull from VS Code** (code only, or the full project) and a disconnect option. The addon's server port (default 8765) must match `srth.port` in VS Code.

### 2. VS Code extension

Build and install a VSIX:

```
node tools/sync-extension.js          # copies src/core, src/server and docs into vscode-extension/
cd vscode-extension
npx @vscode/vsce package              # produces scratch-srth-<version>.vsix
code --install-extension scratch-srth-*.vsix
```

Alternatives for development: copy `vscode-extension/` to `~/.vscode/extensions/scratch-srth`, or open it in VS Code and press F5. A Marketplace release is planned for later.

## Quick start

1. Create a project: `python main.py new my-game` (or run **Scratch: New Project** in VS Code), or import one with `python main.py unpack game.sb3`.
2. Open the folder in VS Code. It must contain `stage.srth`; the server starts automatically on port 8765 (**Scratch: Start Server** starts it manually).
3. Open a project at scratch.mit.edu/projects/editor with the addon enabled; the dot next to "SRTH" turns green. To start from the same project, you can load the matching `.sb3` first (`python main.py pack my-game game.sb3`).
4. Edit a `.srth` file and save. It is compiled and pushed to the browser; on a syntax error nothing is sent and the error appears in the Problems panel.

```srth
when_green_flag_clicked
    go_to_x(0)y(0)
    repeat(10):
        move(10)steps  # comment attached to this block
        wait(0.1)seconds
```

VS Code commands (`Ctrl+Shift+P` → "Scratch:"): Start/Stop Server, Push to Browser, Push Full Project, Pull from Browser, Green Flag, Stop All, Check Project, New Project, Import/Export .sb3, Show Menu, Open Debugger, Ignore Unrecognized Blocks, Check for Updates, Versions.

The complete language and format reference is in [`docs/LOGIC.md`](docs/LOGIC.md), including the generated catalog of every block.

## VS Code settings

| Setting | Default | Description |
|---|---|---|
| `srth.port` | `8765` | Local server port (must match the addon's). |
| `srth.autoStart` | `true` | Start the server when a `.srth` project is opened. |
| `srth.autoPush` | `true` | Push to the browser whenever you save a `.srth` / `data.json` file. |
| `srth.diffOnPull` | `true` | Before applying **Pull from Browser**, show a diff of the files that would change and ask for confirmation. |
| `srth.programFolder` | `""` | Folder of the "Scratch Conversor" program (the one containing `assets/scratch-addons`). When set, installing a version from *Versions* also updates it (browser addon, CLI, docs). Empty = only the VS Code extension is updated. |
| `srth.allowedOrigins` | scratch.mit.edu, scratchfoundation.github.io, localhost:8601, turbowarp.org | Web origins allowed to connect to the server. |
| `srth.checkUpdates` | `true` | Notify when there is a new commit on GitHub. |
| `srth.updateCheckMinutes` | `10` | How often to check GitHub (minimum 5). |
| `srth.repo` / `srth.branch` | `JuanCrakYT/Scratch-Conversor` / `main` | Repository and branch used for updates. |

### Debugger panel

**Scratch: Open Debugger** (or the Debugger button in the status bar / editor toolbar) opens a panel with the same interface as the Scratch Addons `debugger` addon: Logs, Threads, Performance and Timing. Data comes from the browser only while the `debugger` addon is enabled and the panel is open. Logs, performance and timing can be exported.

### Unofficial blocks

Unrecognized blocks are reported as errors. Run **Scratch: Ignore Unrecognized Blocks (toggle, this object)** to write `"unofficial_functions": true` into that object's `data.json`; unknown blocks are then saved as unofficial functions (calls to custom blocks without a definition). `raw.opcode(...)` can create a block with any opcode. See [`docs/LOGIC.md`](docs/LOGIC.md), section 13.2.

## CLI

```
python main.py unpack <file.sb3> [folder]        # .sb3 -> project folder (.srth + assets)
python main.py pack   <folder> [out.sb3]         # compile the folder into an .sb3
python main.py check  <folder>                   # compile and report syntax errors (writes nothing)
python main.py new    <folder>                   # create a new project with the standard structure
python main.py serve  <folder> [--port N] [--watch] [--pull]
                                                 # localhost server for the browser addon, without VS Code
                                                 #   --watch  send files to the browser when they are saved
                                                 #   --pull   on connect, pull the browser project into the folder
python main.py green-flag [--port N]             # start the project (a `serve` server must be running)
python main.py stop-all   [--port N]             # stop all scripts (a `serve` server must be running)
python main.py check-updates                     # check whether a newer version exists
python main.py versions                          # list the latest GitHub commits (versions); * = installed
python main.py update [sha|latest]               # install a version (no argument = latest; an older commit = roll back)
```

On Windows use `scratch.cmd ...` instead of `python main.py ...`; you can also run `node src/cli.js ...` directly. `check` exits with status 1 when there are errors. Installing a version saves a backup in `.srth-backups/` first.

## `scratch run`

`scratch run` (no arguments) starts the project in the linked Scratch and keeps running until you stop it (Ctrl+C, or the Stop button of Code Runner), which stops the project in Scratch; `scratch run <file> <line>` runs only the script whose event block (e.g. `when_green_flag_clicked`) is on that line. Differs from the one-shot `scratch green-flag` / `scratch stop-all`. Code Runner setup: `"code-runner.executorMap": { "srth": "scratch run" }`.

## Python library (`pip install srth`)

```python
import pygame
import srth
pygame.init(); screen = pygame.display.set_mode((960, 720))
srth.open("MyProject")                                   # choose the folder
while True:
    pygame.event.pump()
    srth.render(screen, center=(480, 360), scale=2)      # Scratch (0,0) = this pygame point
    pygame.display.flip()
```

Also: variables/lists, costumes/sounds extraction, reading and editing code and `data.json`. Details in [`python/README.md`](python/README.md). The wheel bundles the JS core and a Node runtime.

## Collaboration between PCs

`Scratch: Connect to PC` in VS Code. The receiving PC gets a prompt with the other PC's name and address. VS Code (*Connections* view) and the Scratch addon (menu *Active PCs*) list the active PCs and Scratch tabs.

## Releases

`python tools/release.py --installer [--publish]` builds `dist/scratch-srth-<version>.zip` (program, **Scratch VM**, `.vsix`, Python wheel) and the **installer** `dist/ScratchSrth-Setup-<version>-<os>` (a `.exe` when run on Windows; the GitHub workflow `.github/workflows/release.yml` builds it for Windows, macOS and Linux on every `v*` tag). The installer lets you choose the folder (default `%LOCALAPPDATA%\ScratchSrth` on Windows) and the version (bundled, or any published GitHub release, downloaded on demand), installs the program + Scratch VM, installs the extension into VS Code, can add the folder to PATH, and registers an uninstaller. Silent mode: `ScratchSrth-Setup --silent --dir PATH --version 1.2.0`. `python tools/make-addon-pr.py <ScratchAddons checkout>` prepares the upstream addon pull request (text in `docs/ADDON_PR.md`).

## Security

The server listens only on `127.0.0.1` and rejects connections whose `Origin` is not in `srth.allowedOrigins` (by default scratch.mit.edu and the local editor), so other websites cannot write to your disk. Only add origins you trust.

## Tests

The live tests can use any scratch-vm checkout: `VM_PATH=/path/to/scratch-vm/src/index.js node tests/vm-live.js project.sb3` (after `npm install` in that folder).

```
node tests/language.js                            # language / compiler cases
node tests/full-roundtrip.js project.sb3          # .sb3 -> folder -> .sb3
node tests/vm-live.js project.sb3                 # against the real scratch-vm
node tests/integration.js
```

`vm-live.js` and `integration.js` use the real `scratch-vm`: run `npm i scratch-vm@0.2.0-prerelease.20220222132735` in a separate folder and set `VM_PATH=.../node_modules/scratch-vm`. There are also `tests/link-control.js` and `tests/updater.js`. `npm test` runs the main ones with `SB3=project.sb3`.

## License

Apache-2.0. See [`LICENSE`](LICENSE).
