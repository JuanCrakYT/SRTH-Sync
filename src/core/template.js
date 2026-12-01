'use strict';
// Proyecto nuevo con la estructura que describiste (Sprite1 / pop.wav / backdrop1.svg / stage.srth)
function wav(freq, ms, vol = 0.4, rate = 22050) {
  const n = Math.floor(rate * ms / 1000), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) { const env = Math.min(1, (n - i) / (rate * 0.05)); data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 32767 * vol * env), i * 2); }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return { buf: Buffer.concat([h, data]), rate, samples: n };
}
const svg = (body, w = 96, h = 100) => `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const json = o => JSON.stringify(o, null, 4) + '\n';

function newProject() {
  const f = new Map();
  const pop = wav(880, 120), miau = wav(440, 300);
  f.set('data.json', json({ type: 'stage', name: 'Stage', volume: 100, current_costume: 0, tempo: 60, video_transparency: 50, video_state: 'on', text_to_speech_language: null,
    variables: {}, lists: {}, costumes: [{ name: 'backdrop1', file: 'backdrop1.svg', rotationCenterX: 240, rotationCenterY: 180 }], sounds: [{ name: 'pop', file: 'pop.wav', rate: pop.rate, sampleCount: pop.samples }],
    broadcasts: [], extensions: [], monitors: [] }));
  f.set('stage.srth', '');
  f.set('backdrop1.svg', svg('<rect width="480" height="360" fill="#ffffff"/>', 480, 360));
  f.set('pop.wav', pop.buf);
  f.set('Sprite1/code.srth', '');
  f.set('Sprite1/costume1.svg', svg('<circle cx="48" cy="50" r="40" fill="#ff8c1a" stroke="#cf6a00" stroke-width="4"/><circle cx="34" cy="40" r="6" fill="#fff"/><circle cx="62" cy="40" r="6" fill="#fff"/><path d="M30 62 Q48 78 66 62" stroke="#fff" stroke-width="4" fill="none"/>'));
  f.set('Sprite1/costume2.svg', svg('<circle cx="48" cy="50" r="40" fill="#ff8c1a" stroke="#cf6a00" stroke-width="4"/><circle cx="34" cy="40" r="6" fill="#fff"/><circle cx="62" cy="40" r="6" fill="#fff"/><path d="M30 70 Q48 56 66 70" stroke="#fff" stroke-width="4" fill="none"/>'));
  f.set('Sprite1/Miau.wav', miau.buf);
  f.set('Sprite1/data.json', json({ type: 'sprite', name: 'Sprite1', position: { x: 0, y: 0 }, size: 100, direction: 90, rotation_style: 'all_around', show: true, draggable: false, layer: 1,
    volume: 100, current_costume: 0, variables: {}, lists: {}, costumes: [{ name: 'costume1', file: 'costume1.svg', bitmapResolution: 1, rotationCenterX: 48, rotationCenterY: 50 }, { name: 'costume2', file: 'costume2.svg', bitmapResolution: 1, rotationCenterX: 48, rotationCenterY: 50 }],
    sounds: [{ name: 'Miau', file: 'Miau.wav', rate: miau.rate, sampleCount: miau.samples }] }));
  return f;
}
module.exports = { newProject };
