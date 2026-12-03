// Copia src/core y src/server dentro de vscode-extension/ para poder empaquetarla como .vsix autocontenida.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
for (const d of ['core', 'server']) {
  const dst = path.join(root, 'vscode-extension', d);
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'src', d), dst, { recursive: true });
}
fs.rmSync(path.join(root, 'vscode-extension', 'docs'), { recursive: true, force: true });
fs.cpSync(path.join(root, 'docs'), path.join(root, 'vscode-extension', 'docs'), { recursive: true });
const media = path.join(root, 'vscode-extension', 'media');
fs.mkdirSync(path.join(media, 'icons'), { recursive: true });
const sa = path.join(root, 'assets', 'scratch-addons');
fs.copyFileSync(path.join(sa, 'libraries', 'thirdparty', 'cs', 'chart.min.js'), path.join(media, 'chart.min.js'));
for (const f of fs.readdirSync(path.join(sa, 'addons', 'debugger', 'icons'))) fs.copyFileSync(path.join(sa, 'addons', 'debugger', 'icons', f), path.join(media, 'icons', f));
console.log('✔ core/, server/ y docs/ copiados a vscode-extension/');
