'use strict';
const X = require('./extensions');
// Tabla de bloques de Scratch 3 (inglés) -> sintaxis .srth
// Notación del patrón: texto literal tal como se escribe; (NAME:tipo) = slot de valor;
// [NAME:tipo] = dropdown de campo. Tipos de valor: num pos whole int angle text color bool any msg
// '@menu' = input con menú (shadow), '$enum' = campo enumerado, var/list/message/free = campos libres.

const CATS = {
  motion: 'motion', mot: 'motion', looks: 'looks', loo: 'looks', sound: 'sound', sou: 'sound',
  events: 'events', eve: 'events', control: 'control', con: 'control', sensing: 'sensing', sen: 'sensing',
  operators: 'operators', ope: 'operators', variables: 'variables', var: 'variables',
  list: 'list', lis: 'list', pen: 'pen',
};
// extensiones: nombre completo, 3 primeras letras (si no chocan con otra extensión) y alias
{
  const full = {};
  for (const [n, cat] of Object.entries(X.EXT_NAMES)) full[n.replace(/:/g, '_')] = cat;
  Object.assign(CATS, full, X.EXT_ALIASES);
  const by3 = {};
  for (const cat of Object.values(X.EXT_NAMES)) { const k = cat.slice(0, 3); (by3[k] = by3[k] || new Set()).add(cat); }
  for (const [k, set] of Object.entries(by3)) {
    if (CATS[k] && CATS[k] !== [...set][0]) continue;       // ya es de una categoría base (mot, loo...)
    CATS[k] = set.size === 1 ? [...set][0] : '?' + [...set].join('/');   // '?...' = ambiguo: hay que escribir el nombre completo
  }
}

const KEYS = {};
['space', 'up_arrow', 'down_arrow', 'right_arrow', 'left_arrow', 'any'].forEach(k => KEYS[k] = k.replace(/_/g, ' '));
'abcdefghijklmnopqrstuvwxyz0123456789'.split('').forEach(k => KEYS[k] = k);
KEYS.enter = 'enter';

const ENUMS = {
  rotstyle: { left_right: 'left-right', dont_rotate: "don't rotate", all_around: 'all around' },
  lookfx: { color: 'COLOR', fisheye: 'FISHEYE', whirl: 'WHIRL', pixelate: 'PIXELATE', mosaic: 'MOSAIC', brightness: 'BRIGHTNESS', ghost: 'GHOST' },
  layer: { front: 'front', back: 'back' },
  fwdbwd: { forward: 'forward', backward: 'backward' },
  numname: { number: 'number', name: 'name' },
  soundfx: { pitch: 'PITCH', 'pan_left/right': 'PAN' },
  gtmenu: { loudness: 'LOUDNESS', timer: 'TIMER' },
  stopopt: { this_script: 'this script', all: 'all', other_scripts_in_sprite: 'other scripts in sprite' },
  dragmode: { draggable: 'draggable', not_draggable: 'not draggable' },
  mathop: { abs: 'abs', floor: 'floor', ceiling: 'ceiling', sqrt: 'sqrt', sin: 'sin', cos: 'cos', tan: 'tan', asin: 'asin', acos: 'acos', atan: 'atan', ln: 'ln', in: 'ln', log: 'log', e: 'e ^', '10': '10 ^' },
  current: { year: 'YEAR', month: 'MONTH', date: 'DATE', day_of_week: 'DAYOFWEEK', hour: 'HOUR', minute: 'MINUTE', second: 'SECOND' },
  key: KEYS,
  penparam: { color: 'color', saturation: 'saturation', brightness: 'brightness', transparency: 'transparency' },
  prop: { 'backdrop_#': 'backdrop #', backdrop_name: 'backdrop name', volume: 'volume', x_position: 'x position', y_position: 'y position', direction: 'direction', 'costume_#': 'costume #', costume_name: 'costume name', size: 'size' },
};
Object.assign(ENUMS, X.ENUMS);
// canon de impresión para duplicados (alias): el primero que aparece con ese valor interno
const ENUM_CANON = {};
for (const [n, m] of Object.entries(ENUMS)) {
  ENUM_CANON[n] = {};
  for (const [k, v] of Object.entries(m)) if (!(v in ENUM_CANON[n])) ENUM_CANON[n][v] = k;
}
ENUM_CANON.mathop.ln = 'ln';

const MENUS = {
  goto: { op: 'motion_goto_menu', field: 'TO', vals: { random_position: '_random_', mouse_pointer: '_mouse_' }, def: '_random_' },
  glideto: { op: 'motion_glideto_menu', field: 'TO', vals: { random_position: '_random_', mouse_pointer: '_mouse_' }, def: '_random_' },
  towards: { op: 'motion_pointtowards_menu', field: 'TOWARDS', vals: { random_position: '_random_', mouse_pointer: '_mouse_' }, def: '_mouse_' },
  costume: { op: 'looks_costume', field: 'COSTUME', vals: {}, def: '' },
  backdrop: { op: 'looks_backdrops', field: 'BACKDROP', vals: {}, def: '' },
  sound: { op: 'sound_sounds_menu', field: 'SOUND_MENU', vals: {}, def: '' },
  clone: { op: 'control_create_clone_of_menu', field: 'CLONE_OPTION', vals: { myself: '_myself_' }, def: '_myself_' },
  touching: { op: 'sensing_touchingobjectmenu', field: 'TOUCHINGOBJECTMENU', vals: { mouse_pointer: '_mouse_', edge: '_edge_' }, def: '_mouse_' },
  distanceto: { op: 'sensing_distancetomenu', field: 'DISTANCETOMENU', vals: { mouse_pointer: '_mouse_' }, def: '_mouse_' },
  keyopt: { op: 'sensing_keyoptions', field: 'KEY_OPTION', vals: KEYS, def: 'space' },
  ofobj: { op: 'sensing_of_object_menu', field: 'OBJECT', vals: { stage: '_stage_' }, def: '_stage_' },
  penparam: { op: 'pen_menu_colorParam', field: 'colorParam', vals: ENUMS.penparam, def: 'color' },
  msg: { op: 'event_broadcast_menu', field: 'BROADCAST_OPTION', vals: {}, def: '', broadcast: true },
};
Object.assign(MENUS, X.MENUS);
const MENU_BY_OP = {};
for (const [n, m] of Object.entries(MENUS)) { m.name = n; MENU_BY_OP[m.op] = m; }

const NUMTYPE = { num: ['math_number', 'NUM', 4], pos: ['math_positive_number', 'NUM', 5], whole: ['math_whole_number', 'NUM', 6],
  int: ['math_integer', 'NUM', 7], angle: ['math_angle', 'NUM', 8], color: ['colour_picker', 'COLOUR', 9], text: ['text', 'TEXT', 10], any: ['text', 'TEXT', 10],
  note: [X.TYPES.note[0], X.TYPES.note[1], null], matrix: [X.TYPES.matrix[0], X.TYPES.matrix[1], null] };

// [opcode, categoría, tipo, patrón, alias[]]
// tipos: stack hat c ccap cap reporter bool
const T = [
  // motion
  ['motion_movesteps', 'motion', 'stack', 'move(STEPS:num)steps'],
  ['motion_turnright', 'motion', 'stack', 'turn_right(DEGREES:num)degrees'],
  ['motion_turnleft', 'motion', 'stack', 'turn_left(DEGREES:num)degrees'],
  ['motion_goto', 'motion', 'stack', 'go_to(TO:@goto)'],
  ['motion_gotoxy', 'motion', 'stack', 'go_to_x(X:num)y(Y:num)'],
  ['motion_glideto', 'motion', 'stack', 'glide(SECS:num)secs_to(TO:@glideto)'],
  ['motion_glidesecstoxy', 'motion', 'stack', 'glide(SECS:num)secs_to_x(X:num)y(Y:num)'],
  ['motion_pointindirection', 'motion', 'stack', 'point_in_direction(DIRECTION:angle)'],
  ['motion_pointtowards', 'motion', 'stack', 'point_towards(TOWARDS:@towards)'],
  ['motion_changexby', 'motion', 'stack', 'change_x_by(DX:num)'],
  ['motion_setx', 'motion', 'stack', 'set_x_to(X:num)'],
  ['motion_changeyby', 'motion', 'stack', 'change_y_by(DY:num)'],
  ['motion_sety', 'motion', 'stack', 'set_y_to(Y:num)'],
  ['motion_ifonedgebounce', 'motion', 'stack', 'if_on_edge_bounce'],
  ['motion_setrotationstyle', 'motion', 'stack', 'set_rotation_style[STYLE:$rotstyle]'],
  ['motion_xposition', 'motion', 'reporter', 'motion.x_position'],
  ['motion_yposition', 'motion', 'reporter', 'motion.y_position'],
  ['motion_direction', 'motion', 'reporter', 'motion.direction'],
  // looks
  ['looks_sayforsecs', 'looks', 'stack', 'say(MESSAGE:text)for(SECS:num)seconds'],
  ['looks_say', 'looks', 'stack', 'say(MESSAGE:text)'],
  ['looks_thinkforsecs', 'looks', 'stack', 'think(MESSAGE:text)for(SECS:num)seconds'],
  ['looks_think', 'looks', 'stack', 'think(MESSAGE:text)'],
  ['looks_switchcostumeto', 'looks', 'stack', 'switch_costume_to(COSTUME:@costume)'],
  ['looks_nextcostume', 'looks', 'stack', 'next_costume'],
  ['looks_switchbackdropto', 'looks', 'stack', 'switch_backdrop_to(BACKDROP:@backdrop)'],
  ['looks_nextbackdrop', 'looks', 'stack', 'next_backdrop'],
  ['looks_changesizeby', 'looks', 'stack', 'change_size_by(CHANGE:num)'],
  ['looks_setsizeto', 'looks', 'stack', 'set_size_to(SIZE:num)percent'],
  ['looks_changeeffectby', 'looks', 'stack', 'change[EFFECT:$lookfx]effect_by(CHANGE:num)'],
  ['looks_seteffectto', 'looks', 'stack', 'set[EFFECT:$lookfx]effect_to(VALUE:num)'],
  ['looks_cleargraphiceffects', 'looks', 'stack', 'clear_graphic_effects', ['clear_grpahic_effects']],
  ['looks_show', 'looks', 'stack', 'show'],
  ['looks_hide', 'looks', 'stack', 'hide'],
  ['looks_gotofrontback', 'looks', 'stack', 'go_to[FRONT_BACK:$layer]layer'],
  ['looks_goforwardbackwardlayers', 'looks', 'stack', 'go[FORWARD_BACKWARD:$fwdbwd](NUM:int)layers'],
  ['looks_costumenumbername', 'looks', 'reporter', 'looks.costume[NUMBER_NAME:$numname]'],
  ['looks_backdropnumbername', 'looks', 'reporter', 'looks.backdrop[NUMBER_NAME:$numname]'],
  ['looks_size', 'looks', 'reporter', 'looks.size'],
  // sound
  ['sound_playuntildone', 'sound', 'stack', 'play_sound(SOUND_MENU:@sound)until_done'],
  ['sound_play', 'sound', 'stack', 'play_sound(SOUND_MENU:@sound)'],
  ['sound_stopallsounds', 'sound', 'stack', 'stop_all_sounds'],
  ['sound_changeeffectby', 'sound', 'stack', 'change[EFFECT:$soundfx]effect_by(VALUE:num)'],
  ['sound_seteffectto', 'sound', 'stack', 'set[EFFECT:$soundfx]effect_to(VALUE:num)'],
  ['sound_cleareffects', 'sound', 'stack', 'clear_sound_effects'],
  ['sound_changevolumeby', 'sound', 'stack', 'change_volume_by(VOLUME:num)'],
  ['sound_setvolumeto', 'sound', 'stack', 'set_volume_to(VOLUME:num)percent'],
  ['sound_volume', 'sound', 'reporter', 'sound.volume'],
  // events
  ['event_whenflagclicked', 'events', 'hat', 'when_green_flag_clicked'],
  ['event_whenkeypressed', 'events', 'hat', 'when[KEY_OPTION:$key]key_pressed'],
  ['event_whenthisspriteclicked', 'events', 'hat', 'when_this_sprite_clicked'],
  ['event_whenstageclicked', 'events', 'hat', 'when_stage_clicked'],
  ['event_whenbackdropswitchesto', 'events', 'hat', 'when_backdrop_switches_to[BACKDROP:free]'],
  ['event_whengreaterthan', 'events', 'hat', 'when[WHENGREATERTHANMENU:$gtmenu]_>_(VALUE:num)'],
  ['event_whenbroadcastreceived', 'events', 'hat', 'when_i_receive[BROADCAST_OPTION:message]', ['when_i_recive[BROADCAST_OPTION:message]']],
  ['event_broadcast', 'events', 'stack', 'broadcast(BROADCAST_INPUT:@msg)'],
  ['event_broadcastandwait', 'events', 'stack', 'broadcast(BROADCAST_INPUT:@msg)_and_wait'],
  // control
  ['control_wait', 'control', 'stack', 'wait(DURATION:pos)seconds'],
  ['control_repeat', 'control', 'c', 'repeat(TIMES:whole)'],
  ['control_forever', 'control', 'ccap', 'forever'],
  ['control_if', 'control', 'c', 'if'],              // especiales (condición con espacio)
  ['control_if_else', 'control', 'c', 'if'],
  ['control_wait_until', 'control', 'stack', 'wait_until'],
  ['control_repeat_until', 'control', 'c', 'repeat_until'],
  ['control_stop', 'control', 'cap', 'stop[STOP_OPTION:$stopopt]'],
  ['control_start_as_clone', 'control', 'hat', 'when_i_start_as_a_clone'],
  ['control_create_clone_of', 'control', 'stack', 'create_clone_of[CLONE_OPTION:@clone]'],
  ['control_delete_this_clone', 'control', 'cap', 'delete_this_clone', ['detele_this_clone']],
  // sensing
  ['sensing_touchingobject', 'sensing', 'bool', 'sensing.touching[TOUCHINGOBJECTMENU:@touching]'],
  ['sensing_touchingcolor', 'sensing', 'bool', 'sensing.touching_color(COLOR:color)'],
  ['sensing_coloristouchingcolor', 'sensing', 'bool', 'sensing.color(COLOR:color)is_touching(COLOR2:color)'],
  ['sensing_distanceto', 'sensing', 'reporter', 'sensing.distance_to[DISTANCETOMENU:@distanceto]'],
  ['sensing_askandwait', 'sensing', 'stack', 'ask(QUESTION:text)and_wait'],
  ['sensing_answer', 'sensing', 'reporter', 'sensing.answer'],
  ['sensing_keypressed', 'sensing', 'bool', 'sensing.key[KEY_OPTION:@keyopt]pressed'],
  ['sensing_mousedown', 'sensing', 'bool', 'sensing.mouse_down'],
  ['sensing_mousex', 'sensing', 'reporter', 'sensing.mouse_x'],
  ['sensing_mousey', 'sensing', 'reporter', 'sensing.mouse_y'],
  ['sensing_setdragmode', 'sensing', 'stack', 'set_drag_mode[DRAG_MODE:$dragmode]'],
  ['sensing_loudness', 'sensing', 'reporter', 'sensing.loudness'],
  ['sensing_timer', 'sensing', 'reporter', 'sensing.timer'],
  ['sensing_resettimer', 'sensing', 'stack', 'reset_timer'],
  ['sensing_of', 'sensing', 'reporter', 'sensing.[PROPERTY:$prop]_of_[OBJECT:@ofobj]'],
  ['sensing_current', 'sensing', 'reporter', 'sensing.current[CURRENTMENU:$current]'],
  ['sensing_dayssince2000', 'sensing', 'reporter', 'sensing.days_since_2000'],
  ['sensing_online', 'sensing', 'bool', 'sensing.online', ['sensing_online']],
  ['sensing_username', 'sensing', 'reporter', 'sensing.username'],
  // operators
  ['operator_random', 'operators', 'reporter', 'operators.pick_random(FROM:num)_to_(TO:num)'],
  ['operator_join', 'operators', 'reporter', 'join(STRING1:text)(STRING2:text)'],
  ['operator_letter_of', 'operators', 'reporter', 'letter(LETTER:whole)_of_(STRING:text)'],
  ['operator_length', 'operators', 'reporter', 'length_of(STRING:text)'],
  ['operator_contains', 'operators', 'bool', 'operators.(STRING1:text)_contains_(STRING2:text)'],
  ['operator_mathop', 'operators', 'reporter', '[OPERATOR:$mathop]_of_(NUM:num)'],
  ['operator_round', 'operators', 'reporter', 'round(NUM:num)'],
  // variables
  ['data_setvariableto', 'variables', 'stack', 'set[VARIABLE:var]to(VALUE:any)'],
  ['data_changevariableby', 'variables', 'stack', 'change[VARIABLE:var]by(VALUE:num)'],
  ['data_showvariable', 'variables', 'stack', 'show_variable[VARIABLE:var]'],
  ['data_hidevariable', 'variables', 'stack', 'hide_variable[VARIABLE:var]'],
  // lists
  ['data_addtolist', 'list', 'stack', 'add(ITEM:text)_to_[LIST:list]'],
  ['data_deleteoflist', 'list', 'stack', 'delete(INDEX:int)_of_[LIST:list]'],
  ['data_deletealloflist', 'list', 'stack', 'delete_all_of[LIST:list]'],
  ['data_insertatlist', 'list', 'stack', 'insert(ITEM:text)_at_(INDEX:int)_of_[LIST:list]'],
  ['data_replaceitemoflist', 'list', 'stack', 'replace_item(INDEX:int)_of_[LIST:list]_with_(ITEM:text)'],
  ['data_itemoflist', 'list', 'reporter', 'list.item(INDEX:int)_of_[LIST:list]'],
  ['data_itemnumoflist', 'list', 'reporter', 'list.item_#_of_(ITEM:text)_in_[LIST:list]'],
  ['data_lengthoflist', 'list', 'reporter', 'list.length_of_[LIST:list]'],
  ['data_listcontainsitem', 'list', 'bool', 'list.[LIST:list]_contains(ITEM:text)'],
  ['data_showlist', 'list', 'stack', 'show_list[LIST:list]'],
  ['data_hidelist', 'list', 'stack', 'hide_list[LIST:list]'],
  // pen (extensión)
  ['pen_clear', 'pen', 'stack', 'erase_all'],
  ['pen_stamp', 'pen', 'stack', 'stamp'],
  ['pen_penDown', 'pen', 'stack', 'pen_down'],
  ['pen_penUp', 'pen', 'stack', 'pen_up'],
  ['pen_setPenColorToColor', 'pen', 'stack', 'set_pen_color_to(COLOR:color)'],
  ['pen_changePenColorParamBy', 'pen', 'stack', 'change_pen[COLOR_PARAM:@penparam]by(VALUE:num)'],
  ['pen_setPenColorParamTo', 'pen', 'stack', 'set_pen[COLOR_PARAM:@penparam]to(VALUE:num)'],
  ['pen_changePenSizeBy', 'pen', 'stack', 'change_pen_size_by(SIZE:num)'],
  ['pen_setPenSizeTo', 'pen', 'stack', 'set_pen_size_to(SIZE:num)'],
];

T.push(...X.T);

// operadores infijos (estilo Python)
const BINOPS = {
  '+': ['operator_add', 'NUM1', 'NUM2', 5], '-': ['operator_subtract', 'NUM1', 'NUM2', 5],
  '*': ['operator_multiply', 'NUM1', 'NUM2', 6], '/': ['operator_divide', 'NUM1', 'NUM2', 6], '%': ['operator_mod', 'NUM1', 'NUM2', 6],
  '==': ['operator_equals', 'OPERAND1', 'OPERAND2', 4], '<': ['operator_lt', 'OPERAND1', 'OPERAND2', 4], '>': ['operator_gt', 'OPERAND1', 'OPERAND2', 4],
  and: ['operator_and', 'OPERAND1', 'OPERAND2', 2], or: ['operator_or', 'OPERAND1', 'OPERAND2', 1],
};
const OP_TO_BIN = {};
for (const [s, v] of Object.entries(BINOPS)) OP_TO_BIN[v[0]] = { sym: s, a: v[1], b: v[2], prec: v[3] };
// tipos de slot de operadores
const OPSLOT = {
  operator_add: 'num', operator_subtract: 'num', operator_multiply: 'num', operator_divide: 'num', operator_mod: 'num',
  operator_equals: 'text', operator_lt: 'text', operator_gt: 'text', operator_and: 'bool', operator_or: 'bool',
};

// ---- pre-proceso de la tabla ----
function parsePattern(pat) {
  const parts = pat.split(/(\([A-Za-z0-9_]+:[@$A-Za-z0-9_]+\)|\[[A-Za-z0-9_]+:[@$A-Za-z0-9_]+\])/).filter(s => s !== '');
  return parts.map(p => {
    const m = /^([(\[])([A-Za-z0-9_]+):([@$A-Za-z0-9_]+)([)\]])$/.exec(p);
    if (m) return { slot: true, br: m[1], name: m[2], type: m[3] };
    return { slot: false, s: p };
  });
}
const trimU = s => s.replace(/^_+|_+$/g, '');
function sigOf(parts, catPrefixStripped) {
  const out = [];
  parts.forEach((p, i) => {
    if (p.slot) { out.push('@'); return; }
    let s = p.s;
    if (i === 0 && catPrefixStripped) s = s.replace(/^[a-z][a-z0-9_:]*\./i, '');
    s = trimU(s).toLowerCase();
    if (s) out.push(s);
  });
  return out.join('|');
}

const EXT_CATS = new Set(Object.values(X.EXT_NAMES));
const DEFS = [];
const BY_OP = {};
const BY_SIG = {};
for (const [op, cat, kind, pat, aliases] of T) {
  const parts = parsePattern(pat);
  const def = { op, cat, kind, pat, parts, slots: parts.filter(p => p.slot), special: false, ext: EXT_CATS.has(cat) };
  if (op === 'control_if' || op === 'control_if_else' || op === 'control_wait_until' || op === 'control_repeat_until') def.special = true;
  DEFS.push(def); BY_OP[op] = def;
  if (def.special) continue;
  const sigs = [sigOf(parts, true)];
  for (const a of aliases || []) sigs.push(sigOf(parsePattern(a), true));
  def.sigs = sigs;
  for (const s of sigs) (BY_SIG[s] = BY_SIG[s] || []).push(def);
}

// bloques de extensión con la misma firma y los mismos corchetes que otro bloque: hay que escribir "extensión;" delante
for (const defs of Object.values(BY_SIG)) {
  if (defs.length < 2) continue;
  const key = d => d.slots.map(s => s.br).join('');
  for (const d of defs) if (d.ext && d.kind !== 'reporter' && d.kind !== 'bool' && defs.some(o => o !== d && key(o) === key(d))) d.ambig = true;
}
module.exports = { CATS, ENUMS, ENUM_CANON, MENUS, MENU_BY_OP, NUMTYPE, DEFS, BY_OP, BY_SIG, BINOPS, OP_TO_BIN, OPSLOT, KEYS, sigOf, parsePattern, trimU, EXT: X, EXT_CATS };
