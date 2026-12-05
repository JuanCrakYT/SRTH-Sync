# Pull request text for ScratchAddons/ScratchAddons

Open the Issue first (`docs/ADDON_ISSUE.md`) and wait for the maintainers' answer. Use this text for the pull request only after that.
Everything below is taken from the files of this project (`assets/scratch-addons/addons/srth-sync/`). Lines marked **[you]** are things only you
can confirm: fill them in or delete them.

---

**Title:** Add "SRTH Sync" addon

**Description**

Adds the addon `srth-sync`. It connects the project editor (`projects` pages) to a WebSocket server that runs on the user's own
computer (`127.0.0.1`, port setting, default `8765`), started by a separate VS Code extension, "SRTH Sync"
(https://github.com/JuanCrakYT/Scratch-Conversor). The extension lets a project be written as `.srth` text files (Scratch 3 block
names as text) and kept in sync with the editor. Related issue: **[you]** link to the Issue.

What the addon does (see `userscript.js`):
- Connects automatically (setting "Connect automatically") or from the editor menu bar button; shows the connection state.
- On request from VS Code: applies code to the loaded project without reloading it (`apply`), presses the green flag (`greenFlag`),
  stops everything (`stopAll`), runs one script (`runScript`), sends the project as `.sb3` (`requestSb3`), loads a project (`loadProject`).
- Menu: "Pull code from VS Code", "Pull full project from VS Code (reload)", "Active PCs (collaboration)…", "Disconnect".
- `debugger-bridge.js`: sends the data of the `debugger` addon (log / warn / error / breakpoint / timers, FPS, clones, running threads)
  to VS Code, only while the `debugger` addon is active and VS Code has its panel open.
- Uses the editor's VM through `addon.tab.traps` / the addon API; `dynamicEnable` and `dynamicDisable` are supported.

Files: `addons/srth-sync/{addon.json,userscript.js,protocol.js,debugger-bridge.js}`, `addons-l10n/en/srth-sync.json`, entry in `addons/addons.json`.
The addon is `enabledByDefault: false`, tagged `beta`, `versionAdded` `1.46.0`, and shows a notice that the VS Code extension is required.
License of the project: GPL-3.0.

Network: the addon only opens `ws://127.0.0.1:<port>`; it makes no other requests. The local server checks the `Origin` header of browser
connections against a list of allowed origins (Scratch pages), but it does not authenticate clients: a program that is not a browser
(and therefore sends no `Origin`) can also connect from the same computer.

**Testing**
- Browser tested: Edge. **[you]** Confirm.
- **[you]** Which features you tested (everything except Scratch extensions for physical hardware such as micro:bit or LEGO Education WeDo 2.0?).

**Things I would like feedback on**
1. Is an addon that depends on an external program (the VS Code extension) acceptable in this repository?
2. Is the `Origin` check enough for a local WebSocket connection, or are other protections expected (for example a token)? As described above, it validates the browser's origin but does not authenticate the client.
3. Should the addon ask the user for explicit confirmation before an external application can control the project (apply code, green flag, load a project)?
4. Are there restrictions on `dynamicEnable` / `dynamicDisable` for an addon that keeps a persistent WebSocket connection?
5. Would you expect automated tests for the addon ↔ extension protocol (connection failures, reconnection, invalid messages, different editor states)?
6. How would you recommend keeping the addon compatible with future Scratch Addons updates while the extension is released separately?
