'use strict';
// Servidor HTTP que imita lo mínimo de la API de GitHub (commits + zipball) para probar el actualizador sin red.
const http = require('http');
const { writeZip } = require('../src/core/zip');
const SHA1 = '1'.repeat(40), SHA2 = '2'.repeat(40), SHA3 = '3'.repeat(40);
const snap = {
  [SHA1]: { 'vscode-extension/package.json': '{"v":1}', 'vscode-extension/extension.js': '// v1', 'src/core/old.js': 'old', 'src/core/same.js': 'same', 'docs/README.md': 'doc v1', 'test/proyecto.txt': 'NO TOCAR', '.gitignore': 'x' },
  [SHA2]: { 'vscode-extension/package.json': '{"v":2}', 'vscode-extension/extension.js': '// v2', 'src/core/new.js': 'new', 'src/core/same.js': 'same', 'docs/README.md': 'doc v2', 'test/proyecto.txt': 'NO TOCAR' },
  [SHA3]: { 'vscode-extension/package.json': '{"v":3}', 'vscode-extension/extension.js': '// v3', 'src/core/new.js': 'new3', 'src/core/same.js': 'same', 'docs/README.md': 'doc v3' },
};
const commits = [SHA3, SHA2, SHA1].map((sha, i) => ({ sha, html_url: 'http://x/' + sha, commit: { message: `Cambio ${3 - i}\n\ncuerpo ${3 - i}`, author: { name: 'Juan', date: `2026-12-0${3 - i}T10:00:00Z` } } }));
function start(port = 0, initial) {
  const state = { hits: [], commits: (initial || commits).slice() };
  const srv = http.createServer((req, res) => {
    state.hits.push(req.url);
    let m;
    if ((m = req.url.match(/^\/repos\/([^/]+\/[^/]+)\/commits/))) {
      const body = JSON.stringify(state.commits), etag = '"e' + state.commits.length + '"';
      if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/json', etag }); return res.end(body);
    }
    if ((m = req.url.match(/^\/repos\/[^/]+\/[^/]+\/zipball\/([0-9a-f]{40})$/))) {
      const s = snap[m[1]]; if (!s) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(302, { location: '/codeload/' + m[1] }); return res.end();
    }
    if ((m = req.url.match(/^\/codeload\/([0-9a-f]{40})$/))) {
      const s = snap[m[1]];
      const entries = Object.entries(s).map(([k, v]) => [`JuanCrakYT-Scratch-Conversor-${m[1].slice(0, 7)}/${k}`, Buffer.from(v)]);
      res.writeHead(200, { 'content-type': 'application/zip' }); return res.end(writeZip(entries));
    }
    res.writeHead(404); res.end('{}');
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, state, url: 'http://127.0.0.1:' + srv.address().port, close: () => srv.close() })));
}
module.exports = { commits, start, SHA1, SHA2, SHA3 };
