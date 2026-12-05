# Pull request text for ScratchAddons/ScratchAddons

Everything below is taken from the files of this project (`assets/scratch-addons/addons/srth-sync/`).

---

**Title:** Add "SRTH Sync (VS Code)" addon

**Description**

Adds the addon `srth-sync`. It connects the project editor (`projects` pages) to a WebSocket server that runs on the user's own
computer (`127.0.0.1`, port setting, default `8765`), started by a separate VS Code extension
(https://github.com/JuanCrakYT/Scratch-Conversor). The extension lets a project be written as `.srth` text files (Scratch 3 block
names as text) and kept in sync with the editor.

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

Network: it only opens `ws://127.0.0.1:<port>`; it makes no other requests. The local server rejects connections whose `Origin` is not a Scratch page.

**Testing**
- Browser tested: Edge
- All features were tested, with the exception of native Scratch extensions for physical hardware (such as micro:bit or LEGO Education WeDo 2.0).

**Things I would like feedback on**
- Whether an addon that needs an external program (the VS Code extension) is acceptable for this repository.
- Is validating the WebSocket Origin header sufficient for a local connection, or are additional security measures expected?
- Are there any concerns about transmitting debugger information (logs, errors, FPS, running threads, etc.) to an external local application?
- Would you recommend implementing automated tests for the communication protocol between the addon and the VS Code extension?
- Do you have any recommendations for maintaining compatibility between future ScratchAddons updates and the external VS Code extension?
- User consent: Should the addon require explicit user confirmation before allowing an external application to control the Scratch project?
- Localhost security: Are there additional protections recommended against unauthorized local WebSocket connections, beyond validating the Origin header?
- Addon lifecycle: Are there any restrictions on using dynamicEnable and dynamicDisable for an addon that maintains a persistent WebSocket connection?
- Localization: Should the addon provide translations beyond English before being accepted?
- Testing requirements: Would maintainers expect tests covering connection failures, reconnections, invalid messages and compatibility with different Scratch editor states?
