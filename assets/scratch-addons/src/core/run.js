'use strict';
// Resolve "which script(s) does `scratch run <file> [line]` mean?" against the compiled project.
const path = require('path');
const { compileProject } = require('./project');

/** Is this opcode an event (hat) block that can start a script? */
const isHat = op => /^(event_when|control_start_as_clone)|_when[A-Z0-9]|_whenGesture|^procedures_definition$/.test(op || '') && op !== 'procedures_definition';

/**
 * files: Map of the project folder; rel: path of the .srth file relative to the project root (e.g. "Sprite1/code.srth");
 * line: 1-based line number or null (null = every `when_green_flag_clicked` script of that object).
 * Returns { target, scripts: [blockId], hats: [{line, opcode}] } or throws an Error with a helpful message.
 */
function planRun(files, rel, line) {
  const norm = rel.split(path.sep).join('/');
  const cp = compileProject(files); // the whole project: block ids depend on the compile order, same as the pushed code
  if (cp.errors.length) {
    const e = cp.errors[0];
    throw new Error(`Cannot run: ${e.file}:${e.line}: ${e.msg}`);
  }
  const r = cp.results.find(x => x.t.codePath === norm);
  if (!r) throw new Error(`"${rel}" is not an object's code file (expected stage.srth or <object>/code.srth)`);
  const scripts = r.res.scripts || [];
  const hats = scripts.filter(s => isHat(s.opcode));
  if (line == null) {
    const gf = hats.filter(s => s.opcode === 'event_whenflagclicked');
    if (!gf.length) throw new Error(`${rel} has no when_green_flag_clicked script`);
    return { target: r.name, scripts: gf.map(s => s.id), hats: gf };
  }
  const hit = scripts.find(s => s.line === line);
  if (hit && isHat(hit.opcode)) return { target: r.name, scripts: [hit.id], hats: [hit] };
  const inside = scripts.filter(s => s.line <= line).pop();
  const near = inside && isHat(inside.opcode) ? ` (the script starting on line ${inside.line} is an event block)` : '';
  throw new Error(`Line ${line} of ${rel} is not an event block${near}. Put the cursor on a line such as when_green_flag_clicked.`);
}

module.exports = { planRun, isHat };
