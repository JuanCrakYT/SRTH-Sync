'use strict';
// Copies src/ into python/srth/_js so `pip install srth` carries the JS core (no other download needed).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const dest = path.join(root, 'python', 'srth', '_js');
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(path.join(root, 'src'), dest, { recursive: true });
console.log('python/srth/_js updated');
