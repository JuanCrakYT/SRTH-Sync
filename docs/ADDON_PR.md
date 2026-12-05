# Pull request text for ScratchAddons/ScratchAddons

Everything below is taken from the files of this project (`assets/scratch-addons/addons/srth-sync/`). Lines marked **[you]**
are things only you can confirm: fill them in or delete them. Do not claim anything that you have not done.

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
(Verify this claim against `src/server/link.js` / `allowedOrigins` before you keep this sentence.)

**Testing**
- **[you]** Browser(s) and version(s) tested: …
- **[you]** What you tried (connect / push / pull / run script / debugger): …

**Things I would like feedback on**
- Whether an addon that needs an external program (the VS Code extension) is acceptable for this repository.
- **[you]** Anything else you want to ask the maintainers.

---

Before opening it: read the repository's `CONTRIBUTING.md` / pull request template (not included in the `ScratchAddons-master.zip` you gave me)
and follow whatever it says, including any rules about tests, screenshots or how code written with AI help must be disclosed.
`python tools/make-addon-pr.py <checkout>` copies the files for you (it leaves out the "GitHub versions / update" menu entry, which only
makes sense outside the official extension, because the official extension updates addons itself).
