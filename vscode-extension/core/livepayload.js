'use strict';
// Construye el mensaje "apply" (bloques expandidos + variables) que el addon aplica al VM en vivo.
const { compileProject } = require('./project');

function buildApplyPayload(files, only) {
  const cp = compileProject(files, { only });
  if (cp.errors.length) { const e = new Error('Errores de compilación'); e.details = cp.errors; throw e; }
  const targets = cp.results.map(({ t, name, res }) => {
    const d = t.data;
    const variables = [], lists = [];
    const idv = (n, local) => cp.idFor(local ? name : 'Stage', local ? 'local' : 'global', n, 'var');
    const idl = (n, local) => cp.idFor(local ? name : 'Stage', local ? 'local' : 'global', n, 'list');
    const cloud = new Set(d.cloud_variables || []);
    for (const [n, v] of Object.entries(d.variables || {})) variables.push({ name: n, id: idv(n, !t.isStage), value: v, cloud: cloud.has(n) });
    for (const [n, v] of Object.entries(d.lists || {})) lists.push({ name: n, id: idl(n, !t.isStage), value: v });
    for (const x of res.declared.vars) variables.push({ name: x.name, id: x.id, value: 0, cloud: false });
    for (const x of res.declared.lists) lists.push({ name: x.name, id: x.id, value: [] });
    const broadcasts = Object.entries(cp.broadcasts).map(([n, id]) => ({ name: n, id }));
    return { name, isStage: t.isStage, blocks: res.blocks, comments: res.comments, variables, lists, broadcasts, declared: res.declared };
  });
  return { targets, warnings: cp.warnings };
}
module.exports = { buildApplyPayload };
