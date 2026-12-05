'use strict';
// Updates from GitHub: list of commits (= versions), install any of them (update or roll back) with a backup.
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { readZip, writeZip } = require('./zip');

const DEFAULT_REPO = 'JuanCrakYT/Scratch-Conversor';
const DEFAULT_API = process.env.SRTH_API || 'https://api.github.com';
const SHA_RE = /^[0-9a-f]{40}$/;
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

function get(url, { headers = {}, timeout = 60000, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http://') ? http : https;
    const req = lib.get(url, { headers: { 'User-Agent': 'scratch-srth-updater', Accept: 'application/vnd.github+json', ...headers } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (!redirects) return reject(new Error('Too many redirects'));
        // the redirect goes to another host (codeload): do not forward our own headers
        return get(new URL(res.headers.location, url).toString(), { timeout, redirects: redirects - 1 }).then(resolve, reject);
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.setTimeout(timeout, () => req.destroy(new Error('Timed out connecting to GitHub')));
    req.on('error', reject);
  });
}
const checkRepo = r => { if (!REPO_RE.test(r || '')) throw new Error(`Invalid repository: ${r}`); return r; };

/** Latest commits of the branch. With `etag` returns { notModified:true } if nothing changed. */
async function listCommits(repo, { api = DEFAULT_API, branch, limit = 30, etag, token } = {}) {
  checkRepo(repo);
  const q = `per_page=${limit}${branch ? '&sha=' + encodeURIComponent(branch) : ''}`;
  const headers = {};
  if (etag) headers['If-None-Match'] = etag;
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await get(`${api}/repos/${repo}/commits?${q}`, { headers });
  if (r.status === 304) return { notModified: true, etag };
  if (r.status === 403 || r.status === 429) throw new Error('GitHub rate-limited the requests (wait a few minutes)');
  if (r.status === 404) throw new Error(`Repository ${repo} not found (is it private?)`);
  if (r.status !== 200) throw new Error(`GitHub responded ${r.status}`);
  const list = JSON.parse(r.body.toString('utf8'));
  const commits = list.map(c => ({
    sha: c.sha, short: c.sha.slice(0, 7), message: String(c.commit.message || '').split('\n')[0],
    body: String(c.commit.message || '').split('\n').slice(1).join('\n').trim(),
    author: (c.commit.author && c.commit.author.name) || (c.author && c.author.login) || '', date: (c.commit.author && c.commit.author.date) || '', url: c.html_url,
  }));
  return { commits, etag: r.headers.etag };
}

/** Downloads the repo state at a commit -> Map<path relative to the program root, Buffer> */
async function downloadSnapshot(repo, sha, { api = DEFAULT_API } = {}) {
  checkRepo(repo);
  if (!SHA_RE.test(sha)) throw new Error('Invalid version (commit)');
  const r = await get(`${api}/repos/${repo}/zipball/${sha}`, { timeout: 300000 });
  if (r.status !== 200) throw new Error(`Could not download version ${sha.slice(0, 7)} (HTTP ${r.status})`);
  const all = readZip(r.body);
  const names = [...all.keys()];
  // the program root is where vscode-extension/package.json is (after stripping the folder GitHub adds)
  const marker = names.find(n => /(^|\/)vscode-extension\/package\.json$/.test(n) && n.split('/').length <= 3);
  if (!marker) throw new Error('That version does not look like Scratch Conversor (vscode-extension/package.json is missing)');
  const root = marker.slice(0, marker.length - 'vscode-extension/package.json'.length);
  const out = new Map();
  for (const [n, d] of all) if (n.startsWith(root)) out.set(n.slice(root.length), d);
  return out;
}

const within = (base, p) => { const r = path.resolve(p), b = path.resolve(base); return r === b || r.startsWith(b + path.sep); };

/** Computes which program files (programDir) and extension files (extensionDir) correspond to a snapshot */
function plan(snapshot, { programDir, extensionDir }) {
  const out = new Map(); // absolute path -> Buffer
  const put = (base, rel, data) => {
    if (rel.includes('..') || rel.startsWith('/')) return;
    const abs = path.join(base, ...rel.split('/'));
    if (within(base, abs)) out.set(abs, data);
  };
  for (const [rel, data] of snapshot) {
    if (rel.startsWith('vscode-extension/') && extensionDir) put(extensionDir, rel.slice('vscode-extension/'.length), data);
    if (programDir) {
      const top = rel.split('/')[0];
      if (top.startsWith('.') || top === 'test' || rel === 'CAMBIOS.txt') continue; // test/ is the user's own project; repo dotfiles
      put(programDir, rel, data);
    }
  }
  return out;
}

const readState = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

/** Installs a snapshot. Backs up whatever it replaces/deletes. Only writes what changed. */
function installSnapshot(snapshot, { programDir, extensionDir, backupDir, stateFile, sha, message }) {
  const target = plan(snapshot, { programDir, extensionDir });
  if (!target.size) throw new Error('Nothing to install (no destination folder)');
  const state = readState(stateFile);
  const bases = [programDir, extensionDir].filter(Boolean);
  const backup = [], changed = [], created = [];
  for (const [abs, data] of target) {
    let cur = null; try { cur = fs.readFileSync(abs); } catch { /* new */ }
    if (cur && cur.equals(data)) continue;
    if (cur) backup.push([abs, cur]); else created.push(abs);
    changed.push([abs, data]);
  }
  const removed = [];
  for (const abs of state.files || []) {
    if (target.has(abs) || !bases.some(b => within(b, abs))) continue;
    try { backup.push([abs, fs.readFileSync(abs)]); removed.push(abs); } catch { /* no longer exists */ }
  }
  let backupFile = null;
  if (backup.length) {
    fs.mkdirSync(backupDir, { recursive: true });
    backupFile = path.join(backupDir, `${new Date().toISOString().replace(/[:.]/g, '-')}_${(state.sha || 'no-version').slice(0, 7)}.zip`);
    const entries = backup.map(([abs], i) => [`files/${i}`, backup[i][1]]);
    entries.push(['manifest.json', Buffer.from(JSON.stringify({ from: state.sha || null, to: sha, files: backup.map(b => b[0]), created }, null, 1))]);
    fs.writeFileSync(backupFile, writeZip(entries));
  }
  for (const [abs, data] of changed) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, data); }
  for (const abs of removed) { try { fs.unlinkSync(abs); } catch { /* ignore */ } }
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({ sha, message: message || '', installedAt: new Date().toISOString(), files: [...target.keys()] }, null, 1));
  return { sha, changed: changed.length, created: created.length, removed: removed.length, backup: backupFile, total: target.size };
}

async function install(repo, sha, opts) {
  const snap = await downloadSnapshot(repo, sha, opts);
  return installSnapshot(snap, { ...opts, sha });
}
const installedSha = stateFile => readState(stateFile).sha || null;

module.exports = { DEFAULT_REPO, DEFAULT_API, SHA_RE, listCommits, downloadSnapshot, installSnapshot, install, installedSha, readState, plan };
