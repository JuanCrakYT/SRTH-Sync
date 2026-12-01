// Copia src/core y src/server dentro de vscode-extension/ para poder empaquetarla como .vsix autocontenida.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
for (const d of ['core', 'server']) {
  const dst = path.join(root, 'vscode-extension', d);
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'src', d), dst, { recursive: true });
}
console.log('✔ core/ y server/ copiados a vscode-extension/');
