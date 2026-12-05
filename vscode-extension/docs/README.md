<!-- srth-docs -->
# Scratch project in `.srth`

This folder is a Scratch 3 project written as text. You can edit it with VS Code and see the result instantly in the scratch.mit.edu editor.

## What is in here

| File | Purpose |
|---|---|
| `stage.srth` | Stage code |
| `SpriteName/code.srth` | code of each sprite |
| `data.json`, `SpriteName/data.json` | properties, variables, lists, messages, monitors |
| `*.svg *.png *.jpg`, `*.wav *.mp3` | costumes and sounds (detected automatically in each object's folder) |
| `README.md` | this file (copied loose, without a `docs/` folder) |
| `LOGIC.md` | **all the logic**: folder format, `data.json`, the language, comments, the full block catalog |

## Quick start

1. In VS Code, open this folder (it must contain `stage.srth`). The server starts on its own (port 8765).
2. Open scratch.mit.edu/projects/editor with the **SRTH Sync (VS Code)** addon enabled in Scratch Addons: the dot next to "SRTH" turns green.
3. Edit a `.srth` file and save: it is sent to the editor. If there are errors they show in the *Problems* panel and nothing is sent.
4. In the browser, click **SRTH** → *Pull from VS Code* whenever you want to bring the code (or the full project) over.

Example (`Sprite1/code.srth`):

```srth
# comment that travels to Scratch as a loose comment
when_green_flag_clicked
    go_to_x(0)y(0)
    repeat(10):
        move(10)steps  # comment attached to this block
        wait(0.1)seconds
```

## VS Code commands (`Ctrl+Shift+P` → "Scratch:")

Start/Stop Server · Push to Browser · Push Full Project · Pull from Browser · Green Flag · Stop All · Check Project · New Project · Import/Export .sb3 ·
Show Menu · Check for Updates · Versions (install / roll back) · Ignore Unrecognized Blocks · Open Debugger.

## Run, Code Runner and collaboration

* `scratch run` (no arguments) starts the linked Scratch project and **stays attached**; stopping the command stops the project. `scratch run <file> <line>` runs the script whose event block is on that line. With Code Runner use `"code-runner.executorMap": { "srth": "scratch run" }`.
* **Debugger** and **Connections** live in the Activity Bar (*Scratch SRTH* icon).
* **Collaboration**: `Scratch: Connect to PC` links two VS Code instances; the receiving PC is asked to allow it (it shows the other PC's name and address). `.srth` / `data.json` files are shared on save and both VS Code and the Scratch addon list the active PCs.
* **Python**: `pip install srth` runs a project in pygame (`import pygame` first, then `srth.open(folder)` and `srth.render(screen, center, scale)`); see `python/README.md`.

## Updates

The extension notifies you (in VS Code and in the browser) when there is a new commit in `JuanCrakYT/Scratch-Conversor`. From *Versions* you can install the latest one or roll back to an earlier one.

More details in [`LOGIC.md`](LOGIC.md).
