# SRTH Sync

Write Scratch 3 projects as plain-text `.srth` files in Visual Studio Code and keep them in sync with the Scratch editor.

## Features

- **Language support** for `.srth`: syntax highlighting, completion for every Scratch block, diagnostics, CodeLens.
- **Scratch block colours, character by character**: every word, bracket and operator is coloured with the Scratch colour of the block it belongs to (motion blue, looks purple, sound pink, events yellow, control orange, sensing light blue, operators green, variables orange, lists red-orange, My Blocks pink, pen/extensions teal). Nested blocks inside `( )` get their own colour, `var.x` / `list.x` / `arg.x` are coloured as references, and strings, numbers and comments keep your theme colours. Setting `srth.blockColors`: `token` (default) | `line` (tint the whole line) | `off`.
- **Sync with the browser** through the *SRTH Sync* Scratch Addons addon: **Push** (VS Code → Scratch, no reload) and **Pull** (Scratch → VS Code, with a diff review).
- **Import / export** `.sb3` files.
- **Run**: `SRTH: Run Script at Cursor` and the `Run script` CodeLens above every event block; green flag / stop all.
- **Debugger** in the Activity Bar (left sidebar, *SRTH Sync* icon): Logs, Threads, Performance and Timing, fed by the Scratch Addons `debugger` addon.
- **Connections view** (same sidebar): the Scratch tabs connected to this PC (click one to make it the target) and the other PCs connected to you.
- **Collaboration between PCs** (see below).
- **Updates** from GitHub (versions list, install, roll back).

## `scratch` command line

```
scratch run                    start the linked Scratch project and stay attached; stopping the command stops the project
scratch run <file> <line>      run the script whose event block is on that line (e.g. when_green_flag_clicked)
scratch run <file>             run the green-flag scripts of that file
scratch green-flag | stop-all  one-shot commands
```

### With Code Runner (Jun Han)
Add to your settings, then use Code Runner's **Run** and **Stop** buttons:

```json
"code-runner.executorMap": { "srth": "scratch run" },
"code-runner.runInTerminal": true
```

`scratch run` without arguments stays alive until you stop it, and stopping it stops the project in Scratch.

## Collaboration between PCs

Browsers cannot connect to other computers directly, so each PC uses its **own** VS Code, and the VS Code instances link to each other:

1. On the PC that shares the project enable `srth.collaboration.enabled` (or just run **SRTH: Connect to PC** on the other one).
2. On the other PC run **SRTH: Connect to PC** and type the address of the first PC (default port `8766`).
3. The first PC shows a prompt with the **name and address of the PC** that wants to connect: *Allow* / *Deny*.
4. Once connected, `.srth` / `data.json` files are shared when saved, the *Connections* view lists the active PCs and their Scratch tabs, and you can send **Green flag / Stop all** to another PC (**SRTH: Active PCs**). In Scratch, the SRTH menu has **Active PCs** with the same list.

Costumes and sounds are not shared; only text files. Only connect to PCs you trust, on a network you trust.

## Settings

`srth.blockColors`, `srth.port`, `srth.autoStart`, `srth.autoPush`, `srth.diffOnPull`, `srth.allowedOrigins`, `srth.collaboration.enabled`, `srth.collaboration.name`, `srth.collaboration.port`, `srth.checkUpdates`.

## License

GPL-3.0-only
