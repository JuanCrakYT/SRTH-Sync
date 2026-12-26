'use strict';
// OS notifications: modes (off / unfocused / always) and that the text reaches the notifier untouched (no shell interpolation).
const assert = require('assert');
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
let mode = 'unfocused', focused = true;
const origLoad = Module._load;
Module._load = function (req, ...a) {
  if (req === 'vscode') return { window: { state: { get focused() { return focused; } } }, workspace: { getConfiguration: () => ({ get: (k, d) => (k === 'notifications.os' ? mode : d) }) } };
  return origLoad.call(this, req, ...a);
};
const { notify } = require('../vscode-extension/notify');
(async () => {
  assert.strictEqual(notify('t', 'm'), false, 'focused window: no OS notification');
  focused = false; mode = 'off';
  assert.strictEqual(notify('t', 'm'), false, 'off');
  if (process.platform === 'linux') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nsend-'));
    const out = path.join(dir, 'out.txt');
    fs.writeFileSync(path.join(dir, 'notify-send'), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${out}"\n`, { mode: 0o755 });
    process.env.PATH = dir + path.delimiter + process.env.PATH;
    mode = 'unfocused';
    assert.strictEqual(notify('Title $(x)', 'a "quoted" `msg`; rm -rf'), true);
    await new Promise(r => setTimeout(r, 600));
    const got = fs.readFileSync(out, 'utf8').split('\n');
    assert(got.includes('Title $(x)') && got.includes('a "quoted" `msg`; rm -rf'), JSON.stringify(got));
    focused = true; mode = 'always';
    assert.strictEqual(notify('a', 'b'), true, 'always notifies even when focused');
  }
  console.log('✔ OS notifications');
})();
