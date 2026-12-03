'use strict';
// Extensiones nativas de Scratch 3 (music, pen, video sensing, face sensing, text to speech, translate, makey makey,
// micro:bit, force & acceleration, LEGO EV3, LEGO BOOST, WeDo 2.0) + addon Debugger de Scratch Addons.
// Obtenidos del proyecto "All_Extensions.sb3" y de scratch-vm. Las opciones son exactamente las de Scratch.
const mk = (...pairs) => { const o = {}; for (let i = 0; i < pairs.length; i += 2) o[pairs[i]] = pairs[i + 1]; return o; };
const seq = (from, to, f) => { const o = {}; for (let i = from; i <= to; i++) { const [k, v] = f(i); o[k] = v; } return o; };

// nombre en el código (prefijo "nombre." / "nombre;") -> clave interna de categoría
const EXT_NAMES = {
  music: 'music', pen: 'pen', video_sensing: 'video_sensing', face_sensing: 'face_sensing', text2speech: 'text2speech', translate: 'translate',
  makey_makey: 'makey_makey', 'micro:bit': 'micro_bit', force_and_acceleration: 'force_and_acceleration', lego_ev3: 'lego_ev3', lego_boost: 'lego_boost',
  'wedo_2:0': 'wedo_2_0', debugger: 'debugger',
};
// nombre que imprime el decompilador para cada categoría
const EXT_DISPLAY = { micro_bit: 'micro:bit', wedo_2_0: 'wedo_2:0' };
// Alias adicionales aceptados como prefijo
const EXT_ALIASES = { micro_bit: 'micro_bit', microbit: 'micro_bit', wedo_2_0: 'wedo_2_0', wedo2: 'wedo_2_0', wedo_2: 'wedo_2_0', wedo: 'wedo_2_0', force: 'force_and_acceleration', ev3: 'lego_ev3', boost: 'lego_boost', gdx: 'force_and_acceleration', makey: 'makey_makey', video: 'video_sensing', face: 'face_sensing', tts: 'text2speech' };

const L = {
  drum: ['Snare Drum', 'Bass Drum', 'Side Stick', 'Crash Cymbal', 'Open Hi-Hat', 'Closed Hi-Hat', 'Tambourine', 'Hand Clap', 'Claves', 'Wood Block', 'Cowbell', 'Triangle', 'Bongo', 'Conga', 'Cabasa', 'Guiro', 'Vibraslap', 'Cuica'],
  instrument: ['Piano', 'Electric Piano', 'Organ', 'Guitar', 'Electric Guitar', 'Bass', 'Pizzicato', 'Cello', 'Trombone', 'Clarinet', 'Saxophone', 'Flute', 'Wooden Flute', 'Bassoon', 'Choir', 'Vibraphone', 'Music Box', 'Steel Drums', 'Marimba', 'Synth Lead', 'Synth Pad'],
};
const T2S_LANG = { Arabic: 'ar', 'Chinese (Mandarin)': 'zh-cn', Danish: 'da', Dutch: 'nl', English: 'en', French: 'fr', German: 'de', Hindi: 'hi', Icelandic: 'is', Italian: 'it', Japanese: 'ja', Korean: 'ko', Norwegian: 'nb', Polish: 'pl', 'Portuguese (Brazilian)': 'pt-br', Portuguese: 'pt', Romanian: 'ro', Russian: 'ru', Spanish: 'es', 'Spanish (Latin American)': 'es-419', Swedish: 'sv', Turkish: 'tr', Welsh: 'cy' };
const TR_LANG = { Amharic: 'am', Arabic: 'ar', Azerbaijani: 'az', Basque: 'eu', Bulgarian: 'bg', Catalan: 'ca', 'Chinese (Simplified)': 'zh-cn', 'Chinese (Traditional)': 'zh-tw', Croatian: 'hr', Czech: 'cs', Danish: 'da', Dutch: 'nl', English: 'en', Estonian: 'et', Finnish: 'fi', French: 'fr', Galician: 'gl', German: 'de', Greek: 'el', Hebrew: 'he', Hungarian: 'hu', Icelandic: 'is', Indonesian: 'id', 'Irish Gaelic': 'ga', Italian: 'it', Japanese: 'ja', Korean: 'ko', 'Kurdish (Sorani)': 'ckb', Latvian: 'lv', Lithuanian: 'lt', Maori: 'mi', Norwegian: 'nb', Persian: 'fa', Polish: 'pl', Portuguese: 'pt', Romanian: 'ro', Russian: 'ru', 'Scots Gaelic': 'gd', Serbian: 'sr', Slovak: 'sk', Slovenian: 'sl', Spanish: 'es', Swedish: 'sv', Thai: 'th', Turkish: 'tr', Ukrainian: 'uk', Vietnamese: 'vi', Welsh: 'cy', Zulu: 'zu' };
const TILT = { front: 'front', back: 'back', left: 'left', right: 'right' };
const TILT_ANY = { ...TILT, any: 'any' };
const UDLR = { up: 'up', down: 'down', left: 'left', right: 'right' };
const UDLR_ANY = { ...UDLR, any: 'any' };
const MOTORS_BOOST = { A: 'A', B: 'B', C: 'C', D: 'D', AB: 'AB', ABCD: 'ABCD' };
const WEDO_MOTORS = { motor: 'motor', 'motor A': 'motor A', 'motor B': 'motor B', 'all motors': 'all motors' };

// menús: nombre -> { op: bloque shadow, field, vals: etiqueta->valor, def, strict }
const M = (op, field, vals, def) => ({ op, field, vals, def, strict: true });
const MENUS = {
  drum: M('music_menu_DRUM', 'DRUM', seq(1, 18, i => [`(${i}) ${L.drum[i - 1]}`, String(i)]), '1'),
  instrument: M('music_menu_INSTRUMENT', 'INSTRUMENT', seq(1, 21, i => [`(${i}) ${L.instrument[i - 1]}`, String(i)]), '1'),
  vattr: M('videoSensing_menu_ATTRIBUTE', 'ATTRIBUTE', { motion: 'motion', direction: 'direction' }, 'motion'),
  vsubj: M('videoSensing_menu_SUBJECT', 'SUBJECT', { sprite: 'this sprite', stage: 'stage' }, 'this sprite'),
  vstate: M('videoSensing_menu_VIDEO_STATE', 'VIDEO_STATE', { on: 'on', on_flipped: 'on-flipped', off: 'off' }, 'on'),
  voice: M('text2speech_menu_voices', 'voices', { alto: 'ALTO', tenor: 'TENOR', squeak: 'SQUEAK', giant: 'GIANT', kitten: 'KITTEN' }, 'ALTO'),
  t2slang: M('text2speech_menu_languages', 'languages', T2S_LANG, 'en'),
  trlang: M('translate_menu_languages', 'languages', TR_LANG, 'en'),
  mkkey: M('makeymakey_menu_KEY', 'KEY', { space: 'SPACE', 'up arrow': 'UP', 'down arrow': 'DOWN', 'right arrow': 'RIGHT', 'left arrow': 'LEFT', w: 'w', a: 'a', s: 's', d: 'd', f: 'f', g: 'g' }, 'SPACE'),
  mkseq: M('makeymakey_menu_SEQUENCE', 'SEQUENCE', mk('left up right', 'LEFT UP RIGHT', 'right up left', 'RIGHT UP LEFT', 'left right', 'LEFT RIGHT', 'right left', 'RIGHT LEFT', 'up down', 'UP DOWN', 'down up', 'DOWN UP', 'up right down left', 'UP RIGHT DOWN LEFT', 'up left down right', 'UP LEFT DOWN RIGHT', 'up up down down left right left right', 'UP UP DOWN DOWN LEFT RIGHT LEFT RIGHT'), 'LEFT UP RIGHT'),
  mbbtn: M('microbit_menu_buttons', 'buttons', { A: 'A', B: 'B', any: 'any' }, 'A'),
  mbgesture: M('microbit_menu_gestures', 'gestures', { moved: 'moved', shaken: 'shaken', jumped: 'jumped' }, 'moved'),
  mbtiltany: M('microbit_menu_tiltDirectionAny', 'tiltDirectionAny', TILT_ANY, 'front'),
  mbtilt: M('microbit_menu_tiltDirection', 'tiltDirection', TILT, 'front'),
  mbpin: M('microbit_menu_touchPins', 'touchPins', { 0: '0', 1: '1', 2: '2' }, '0'),
  gdxgesture: M('gdxfor_menu_gestureOptions', 'gestureOptions', { shaken: 'shaken', 'started falling': 'started falling', 'turned face up': 'turned face up', 'turned face down': 'turned face down' }, 'shaken'),
  gdxpush: M('gdxfor_menu_pushPullOptions', 'pushPullOptions', { pushed: 'pushed', pulled: 'pulled' }, 'pushed'),
  gdxtiltany: M('gdxfor_menu_tiltAnyOptions', 'tiltAnyOptions', TILT_ANY, 'front'),
  gdxtilt: M('gdxfor_menu_tiltOptions', 'tiltOptions', TILT, 'front'),
  gdxaxis: M('gdxfor_menu_axisOptions', 'axisOptions', { x: 'x', y: 'y', z: 'z' }, 'x'),
  ev3motor: M('ev3_menu_motorPorts', 'motorPorts', { A: '0', B: '1', C: '2', D: '3' }, '0'),
  ev3sensor: M('ev3_menu_sensorPorts', 'sensorPorts', { 1: '0', 2: '1', 3: '2', 4: '3' }, '0'),
  bmotor: M('boost_menu_MOTOR_ID', 'MOTOR_ID', MOTORS_BOOST, 'A'),
  bmotorrep: M('boost_menu_MOTOR_REPORTER_ID', 'MOTOR_REPORTER_ID', { A: 'A', B: 'B', C: 'C', D: 'D' }, 'A'),
  bdir: M('boost_menu_MOTOR_DIRECTION', 'MOTOR_DIRECTION', { 'this way': 'this way', 'that way': 'that way', reverse: 'reverse' }, 'this way'),
  bcolor: M('boost_menu_COLOR', 'COLOR', { red: 'red', blue: 'blue', green: 'green', yellow: 'yellow', white: 'white', black: 'black', 'any color': 'any' }, 'red'),
  btilt: M('boost_menu_TILT_DIRECTION', 'TILT_DIRECTION', UDLR, 'up'),
  btiltany: M('boost_menu_TILT_DIRECTION_ANY', 'TILT_DIRECTION_ANY', UDLR_ANY, 'up'),
  wmotor: M('wedo2_menu_MOTOR_ID', 'MOTOR_ID', WEDO_MOTORS, 'motor'),
  wdir: M('wedo2_menu_MOTOR_DIRECTION', 'MOTOR_DIRECTION', { 'this way': 'this way', 'that way': 'that way', reverse: 'reverse' }, 'this way'),
  wop: M('wedo2_menu_OP', 'OP', { '<': '<', '>': '>' }, '<'),
  wtilt: M('wedo2_menu_TILT_DIRECTION', 'TILT_DIRECTION', UDLR, 'up'),
  wtiltany: M('wedo2_menu_TILT_DIRECTION_ANY', 'TILT_DIRECTION_ANY', UDLR_ANY, 'up'),
};
// campos directos (dropdown dentro del bloque, sin shadow): [nombre]
const ENUMS = {
  facepart: { nose: '2', mouth: '3', left_eye: '0', right_eye: '1', between_eyes: '6', left_ear: '4', right_ear: '5', top_of_head: '7' },
  facetilt: { left: 'left', right: 'right' },
};
// tipos de valor especiales: [opcode shadow, campo]
const TYPES = { note: ['note', 'NOTE'], matrix: ['matrix', 'MATRIX'] };

// [opcode, categoría, tipo, patrón, alias[]]
const T = [
  // música
  ['music_playDrumForBeats', 'music', 'stack', 'play_drum(DRUM:@drum)for(BEATS:num)beats'],
  ['music_restForBeats', 'music', 'stack', 'rest_for(BEATS:num)beats'],
  ['music_playNoteForBeats', 'music', 'stack', 'play_note(NOTE:note)for(BEATS:num)beats'],
  ['music_setInstrument', 'music', 'stack', 'set_instrument_to(INSTRUMENT:@instrument)', ['set_intrument_to(INSTRUMENT:@instrument)']],
  ['music_setTempo', 'music', 'stack', 'set_tempo_to(TEMPO:num)'],
  ['music_changeTempo', 'music', 'stack', 'change_tempo_by(TEMPO:num)'],
  ['music_getTempo', 'music', 'reporter', 'music.tempo'],
  // video sensing
  ['videoSensing_whenMotionGreaterThan', 'video_sensing', 'hat', 'when_video_motion_greater_than(REFERENCE:num)'],
  ['videoSensing_videoOn', 'video_sensing', 'reporter', 'video_sensing.video(ATTRIBUTE:@vattr)on(SUBJECT:@vsubj)'],
  ['videoSensing_videoToggle', 'video_sensing', 'stack', 'turn_video(VIDEO_STATE:@vstate)'],
  ['videoSensing_setVideoTransparency', 'video_sensing', 'stack', 'set_video_transparency_to(TRANSPARENCY:num)'],
  // face sensing
  ['faceSensing_goToPart', 'face_sensing', 'stack', 'go_to[PART:$facepart]'],
  ['faceSensing_pointInFaceTiltDirection', 'face_sensing', 'stack', 'point_in_direction_of_face_tilt'],
  ['faceSensing_setSizeToFaceSize', 'face_sensing', 'stack', 'set_size_to_face_size'],
  ['faceSensing_whenTilted', 'face_sensing', 'hat', 'when_face_tilts[DIRECTION:$facetilt]'],
  ['faceSensing_whenSpriteTouchesPart', 'face_sensing', 'hat', 'when_this_sprite_touches[PART:$facepart]'],
  ['faceSensing_whenFaceDetected', 'face_sensing', 'hat', 'when_a_face_is_detected'],
  ['faceSensing_faceIsDetected', 'face_sensing', 'bool', 'face_sensing.a_face_is_detected'],
  ['faceSensing_faceTilt', 'face_sensing', 'reporter', 'face_sensing.face_tilt_angle'],
  ['faceSensing_faceSize', 'face_sensing', 'reporter', 'face_sensing.face_size'],
  // text to speech
  ['text2speech_speakAndWait', 'text2speech', 'stack', 'speak(WORDS:any)'],
  ['text2speech_setVoice', 'text2speech', 'stack', 'set_voice_to(VOICE:@voice)'],
  ['text2speech_setLanguage', 'text2speech', 'stack', 'set_language_to(LANGUAGE:@t2slang)'],
  // translate
  ['translate_getTranslate', 'translate', 'reporter', 'translate.translate(WORDS:any)to(LANGUAGE:@trlang)'],
  ['translate_getViewerLanguage', 'translate', 'reporter', 'translate.language'],
  // makey makey
  ['makeymakey_whenMakeyKeyPressed', 'makey_makey', 'hat', 'when(KEY:@mkkey)key_pressed'],
  ['makeymakey_whenCodePressed', 'makey_makey', 'hat', 'when(SEQUENCE:@mkseq)pressed_in_order'],
  // micro:bit
  ['microbit_whenButtonPressed', 'micro_bit', 'hat', 'when(BTN:@mbbtn)button_pressed'],
  ['microbit_isButtonPressed', 'micro_bit', 'bool', 'micro:bit.(BTN:@mbbtn)button_pressed'],
  ['microbit_whenGesture', 'micro_bit', 'hat', 'when(GESTURE:@mbgesture)'],
  ['microbit_displaySymbol', 'micro_bit', 'stack', 'display(MATRIX:matrix)'],
  ['microbit_displayText', 'micro_bit', 'stack', 'display_text(TEXT:any)'],
  ['microbit_displayClear', 'micro_bit', 'stack', 'clear_display'],
  ['microbit_whenTilted', 'micro_bit', 'hat', 'when_tilted(DIRECTION:@mbtiltany)'],
  ['microbit_isTilted', 'micro_bit', 'bool', 'micro:bit.tilted(DIRECTION:@mbtiltany)'],
  ['microbit_getTiltAngle', 'micro_bit', 'reporter', 'micro:bit.tilt_angle(DIRECTION:@mbtilt)', ['micro:bit.tilt_ange(DIRECTION:@mbtilt)']],
  ['microbit_whenPinConnected', 'micro_bit', 'hat', 'when_pin(PIN:@mbpin)connected'],
  // force & acceleration (gdxfor)
  ['gdxfor_whenGesture', 'force_and_acceleration', 'hat', 'when(GESTURE:@gdxgesture)'],
  ['gdxfor_whenForcePushedOrPulled', 'force_and_acceleration', 'hat', 'when_force_sensor(PUSH_PULL:@gdxpush)'],
  ['gdxfor_getForce', 'force_and_acceleration', 'reporter', 'force_and_acceleration.force'],
  ['gdxfor_whenTilted', 'force_and_acceleration', 'hat', 'when_tilted(TILT:@gdxtiltany)'],
  ['gdxfor_isTilted', 'force_and_acceleration', 'bool', 'force_and_acceleration.tilted(TILT:@gdxtiltany)'],
  ['gdxfor_getTilt', 'force_and_acceleration', 'reporter', 'force_and_acceleration.tilt_angle(TILT:@gdxtilt)'],
  ['gdxfor_isFreeFalling', 'force_and_acceleration', 'bool', 'force_and_acceleration.falling'],
  ['gdxfor_getSpinSpeed', 'force_and_acceleration', 'reporter', 'force_and_acceleration.spin_speed(DIRECTION:@gdxaxis)'],
  ['gdxfor_getAcceleration', 'force_and_acceleration', 'reporter', 'force_and_acceleration.acceleration(DIRECTION:@gdxaxis)'],
  // LEGO EV3
  ['ev3_motorTurnClockwise', 'lego_ev3', 'stack', 'motor(PORT:@ev3motor)turn_this_way_for(TIME:num)seconds'],
  ['ev3_motorTurnCounterClockwise', 'lego_ev3', 'stack', 'motor(PORT:@ev3motor)turn_that_way_for(TIME:num)seconds'],
  ['ev3_motorSetPower', 'lego_ev3', 'stack', 'motor(PORT:@ev3motor)set_power(POWER:num)percent', ['motor(PORT:@ev3motor)set_powet(POWER:num)percent']],
  ['ev3_getMotorPosition', 'lego_ev3', 'reporter', 'lego_ev3.motor(PORT:@ev3motor)position'],
  ['ev3_whenButtonPressed', 'lego_ev3', 'hat', 'when_button(PORT:@ev3sensor)pressed'],
  ['ev3_beep', 'lego_ev3', 'stack', 'beep_note(NOTE:note)for(TIME:num)secs'],
  ['ev3_whenDistanceLessThan', 'lego_ev3', 'hat', 'when_distance_<_(DISTANCE:num)'],
  ['ev3_buttonPressed', 'lego_ev3', 'bool', 'lego_ev3.button(PORT:@ev3sensor)pressed'],
  ['ev3_getDistance', 'lego_ev3', 'reporter', 'lego_ev3.distance'],
  ['ev3_getBrightness', 'lego_ev3', 'reporter', 'lego_ev3.brightness'],
  ['ev3_whenBrightnessLessThan', 'lego_ev3', 'hat', 'when_brightness_<_(DISTANCE:num)'],
  // LEGO BOOST
  ['boost_seeingColor', 'lego_boost', 'bool', 'lego_boost.seeing(COLOR:@bcolor)brick'],
  ['boost_getMotorPosition', 'lego_boost', 'reporter', 'lego_boost.motor(MOTOR_REPORTER_ID:@bmotorrep)position'],
  ['boost_getTiltAngle', 'lego_boost', 'reporter', 'lego_boost.tilt_angle(TILT_DIRECTION:@btilt)'],
  ['boost_whenColor', 'lego_boost', 'hat', 'when(COLOR:@bcolor)brick_seen'],
  ['boost_motorOnFor', 'lego_boost', 'stack', 'turn_motor(MOTOR_ID:@bmotor)for(DURATION:num)seconds'],
  ['boost_motorOnForRotation', 'lego_boost', 'stack', 'turn_motor(MOTOR_ID:@bmotor)for(ROTATION:num)rotations'],
  ['boost_motorOn', 'lego_boost', 'stack', 'turn_motor(MOTOR_ID:@bmotor)on'],
  ['boost_motorOff', 'lego_boost', 'stack', 'turn_motor(MOTOR_ID:@bmotor)off'],
  ['boost_setMotorPower', 'lego_boost', 'stack', 'set_motor(MOTOR_ID:@bmotor)speed_to(POWER:num)percent'],
  ['boost_setMotorDirection', 'lego_boost', 'stack', 'set_motor(MOTOR_ID:@bmotor)direction(MOTOR_DIRECTION:@bdir)'],
  ['boost_whenTilted', 'lego_boost', 'hat', 'when_tilted(TILT_DIRECTION:@btiltany)'],
  ['boost_setLightHue', 'lego_boost', 'stack', 'set_light_color_to(HUE:num)'],
  // WeDo 2.0
  ['wedo2_motorOnFor', 'wedo_2_0', 'stack', 'turn(MOTOR_ID:@wmotor)on_for(DURATION:num)seconds'],
  ['wedo2_motorOn', 'wedo_2_0', 'stack', 'turn(MOTOR_ID:@wmotor)on'],
  ['wedo2_motorOff', 'wedo_2_0', 'stack', 'turn(MOTOR_ID:@wmotor)off'],
  ['wedo2_startMotorPower', 'wedo_2_0', 'stack', 'set(MOTOR_ID:@wmotor)power_to(POWER:num)'],
  ['wedo2_setMotorDirection', 'wedo_2_0', 'stack', 'set(MOTOR_ID:@wmotor)direction_to(MOTOR_DIRECTION:@wdir)'],
  ['wedo2_whenTilted', 'wedo_2_0', 'hat', 'when_tilted(TILT_DIRECTION_ANY:@wtiltany)'],
  ['wedo2_setLightHue', 'wedo_2_0', 'stack', 'set_light_color_to(HUE:num)'],
  ['wedo2_whenDistance', 'wedo_2_0', 'hat', 'when_distance(OP:@wop)(REFERENCE:num)'],
  ['wedo2_getDistance', 'wedo_2_0', 'reporter', 'wedo_2:0.distance'],
  ['wedo2_isTilted', 'wedo_2_0', 'bool', 'wedo_2:0.tilted(TILT_DIRECTION_ANY:@wtiltany)'],
  ['wedo2_getTiltAngle', 'wedo_2_0', 'reporter', 'wedo_2:0.tilt_angle(TILT_DIRECTION:@wtilt)'],
];

// Bloques del addon "Debugger" (Scratch Addons): llamadas a procedimientos con nombres ocultos (U+200B), sin definición.
const Z = '​​';
const DEBUGGER = [
  { labels: ['breakpoint'], proccode: `${Z}breakpoint${Z}`, params: [] },
  { labels: ['log', ''], proccode: `${Z}log${Z} %s`, params: [{ name: 'content', bool: false }] },
  { labels: ['warn', ''], proccode: `${Z}warn${Z} %s`, params: [{ name: 'content', bool: false }] },
  { labels: ['error', ''], proccode: `${Z}error${Z} %s`, params: [{ name: 'content', bool: false }] },
  { labels: ['start_timer', ''], proccode: `${Z}start timer${Z} %s`, params: [{ name: 'label', bool: false }] },
  { labels: ['stop_timer', ''], proccode: `${Z}stop timer${Z} %s`, params: [{ name: 'label', bool: false }] },
].map(f => ({ ...f, warp: false, argIds: f.params.map((p, i) => 'sa_dbg_' + i), implicit: 'debugger' }));

// Opciones/avisos para el editor: lista legible de cada menú
const menuOptions = name => (MENUS[name] ? Object.keys(MENUS[name].vals) : ENUMS[name] ? Object.keys(ENUMS[name]) : []);

module.exports = { EXT_NAMES, EXT_DISPLAY, EXT_ALIASES, MENUS, ENUMS, TYPES, T, DEBUGGER, menuOptions };
