'use strict';
// `scratch run <file> <line>`: resolves a line to the script that starts there (or explains why not).
const assert = require('assert');
const core = require('../src/core');
const { newProject } = require('../src/core/template');

const files = newProject();
files.set('Sprite1/code.srth', Buffer.from('when_green_flag_clicked\n    move(10)steps\n\nwhen[space]key_pressed\n    say("hi")\n\nwhen_green_flag_clicked\n    turn_right(15)degrees\n'));
const plan = (line) => core.run.planRun(files, 'Sprite1/code.srth', line);

const a = plan(1);
assert.strictEqual(a.target, 'Sprite1');
assert.strictEqual(a.scripts.length, 1);
const b = plan(4);
assert.strictEqual(b.scripts.length, 1);
assert.notStrictEqual(a.scripts[0], b.scripts[0]);
assert.strictEqual(plan(7).scripts.length, 1);
assert.strictEqual(plan(null).scripts.length, 2, 'no line = every green flag script of the file');
assert.throws(() => plan(2), /not an event block/);
assert.throws(() => core.run.planRun(files, 'nope/code.srth', 1), /not an object's code file/);

// the ids must match what is pushed to the browser (same compile)
const { buildApplyPayload } = require('../src/core/livepayload');
const pushed = buildApplyPayload(files).targets.find(t => t.name === 'Sprite1');
assert(pushed.blocks[a.scripts[0]], 'the run id exists in the pushed payload');
console.log('✔ run plan (scratch run <file> <line>)');
