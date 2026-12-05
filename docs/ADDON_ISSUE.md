# Issue text for ScratchAddons/ScratchAddons (new addon request)

I have not seen the form itself, only the notes you pasted: it asks for a title, a description, "How this addon works" and "Possible alternatives".
Paste each part into the field with the same name. Check the exact field names in the form.

**Title:** `Proposal: Add SRTH Sync integration with VS Code`

**Description**
SRTH Sync lets a Scratch 3 project be written as plain-text `.srth` files in VS Code and kept in sync with the project editor.
It consists of a VS Code extension, "SRTH Sync", and an addon, `srth-sync`, that I would like to propose for Scratch Addons.
What it would add: editing a project's scripts as text and applying them to the open project without reloading it, pulling code or the whole
project back from VS Code, running the green flag / stopping / running a single script from VS Code, and optionally showing the data of the
existing `debugger` addon in VS Code. Project: https://github.com/JuanCrakYT/Scratch-Conversor

**How this addon works**
The addon runs in the project editor and connects to a WebSocket server on `127.0.0.1` (port setting, default 8765) that is started by the
VS Code extension. The text-to-blocks compiler, the file handling and the editor integration are in the extension; the addon only handles the
browser side (applying code to the editor's VM, pulling the project, green flag / stop / run script, and the debugger bridge). It makes no other
network requests, is `enabledByDefault: false`, and shows a notice that the extension is required. For browser connections the server checks the
`Origin` header; it does not authenticate clients.

**Possible alternatives**
I looked through the existing addons and none talks to a local program or syncs a project with external text files. The closest ones are
`debugger` (the addon reuses its data and only sends it to VS Code while it is active), `download-button` and `drag-drop` (they move project/asset
files by hand), and `middle-click-popup` (block search by name). None of them could absorb this: the feature depends on a separate extension,
so I think it needs to be its own addon. I considered shipping it only as a userscript outside Scratch Addons, but then users would have no
settings page, translations or update path.
([you] Edit the last sentence if it does not match what you considered.)

**Question for the maintainers**
Does this kind of integration (an addon that needs a separate local program) fit Scratch Addons? If yes, I will open a pull request, and I would
like to know about the security expectations for the local connection and whether you want tests or changes first.

**Files to attach (you said you can add files):** a screenshot of the editor menu with the addon connected, a short screen recording or GIF of
pushing code from VS Code, and a small sample project folder (zip with `stage.srth` and one sprite) so reviewers can try it.
