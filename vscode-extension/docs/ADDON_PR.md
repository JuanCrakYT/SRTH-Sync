# Pull request text for ScratchAddons/ScratchAddons

**Title:** Add "SRTH Sync (VS Code)" addon

**What it does**
Links the Scratch editor with VS Code through a server running on the user's own computer (`ws://127.0.0.1:<port>`), so a
project can be written as `.srth` text files (Scratch 3 block names as text). Features: push code to the editor without
reloading it, pull the project / code from VS Code, show the VS Code debugger data (reuses the `debugger` addon),
run a script from the editor, and list collaborating PCs (the VS Code extension relays them; the browser never contacts another PC).

**Why an addon:** it needs the editor's VM (`addon.tab.traps.vm`) and the editor menu bar.

**Checklist**
- [x] `addons/srth-sync/addon.json`, `userscript.js`, `protocol.js`, `debugger-bridge.js`
- [x] English strings only in `addons-l10n/en/srth-sync.json`
- [x] `enabledByDefault: false`, `versionAdded` set for the next release, tag `beta`
- [x] Added to `addons/addons.json` above the "NEW ADDONS ABOVE THIS" marker
- [x] `dynamicEnable` / `dynamicDisable` supported (disconnects when disabled)
- [x] Only connects to `127.0.0.1`; shows a notice that the VS Code extension is required
- [x] No external requests, no remote code

**Companion project:** https://github.com/JuanCrakYT/Scratch-Conversor (VS Code extension, CLI, Python library)

**Testing:** enabled the addon with the extension running; connect/disconnect, pull, push, run script, debugger tab.
