import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { normalizeVoices, vsCreateProfile, vsDeleteProfile } from '../src/vstudio.mjs';
import { cloneVoice, toCloneWav, CLONE_SCRIPT } from '../src/voiceclone.mjs';

// VoiceStudio simulado: nunca se llama al real.
function fake(seen) {
  const srv = createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('latin1');
      seen.push({ method: req.method, url: req.url, type: req.headers['content-type'] || '', body });
      if (req.method === 'POST' && req.url === '/profiles') {
        if (!/name="ref_audio"/.test(body)) { res.writeHead(422); return res.end('clone profiles require ref_audio'); }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ id: 'ab12cd34', name: 'Mi voz', kind: 'clone' }));
      }
      if (req.method === 'DELETE' && req.url === '/profiles/ab12cd34') { res.writeHead(200); return res.end('{}'); }
      res.writeHead(404); res.end('no');
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

test('normalizeVoices oculta los alias de OpenAI y deja los perfiles', () => {
  const j = { voices: [{ voice_id: 'alloy', name: 'Alloy', type: 'openai_alias' }, { voice_id: 'ab12cd34', name: 'Mi voz', type: 'profile' }] };
  assert.deepEqual(normalizeVoices(j), [{ id: 'ab12cd34', name: 'Mi voz' }]);
});

test('vsCreateProfile manda multipart con nombre, tipo clone, texto y audio', async () => {
  const seen = [];
  const srv = await fake(seen);
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const r = await vsCreateProfile({ name: '  Mi voz ', audio: Buffer.from('RIFFfake'), refText: 'Hola', language: 'Spanish' }, base);
    assert.deepEqual(r, { id: 'ab12cd34', name: 'Mi voz' });
    const s = seen[0];
    assert.match(s.type, /^multipart\/form-data/);
    for (const rx of [/name="name"\r\n\r\nMi voz\r\n/, /name="kind"\r\n\r\nclone\r\n/, /name="language"\r\n\r\nSpanish\r\n/, /name="ref_text"\r\n\r\nHola\r\n/, /name="ref_audio"; filename="muestra.wav"/, /RIFFfake/]) assert.match(s.body, rx);
    assert.equal(await vsDeleteProfile('ab12cd34', base), true);
    assert.equal(seen[1].method, 'DELETE');
    await assert.rejects(vsCreateProfile({ name: '', audio: Buffer.from('x') }, base), /nombre/);
    await assert.rejects(vsCreateProfile({ name: 'a', audio: Buffer.alloc(0) }, base), /grabación/);
  } finally { srv.close(); }
});

test('vsCreateProfile explica cuando VoiceStudio está cerrado', async () => {
  await assert.rejects(vsCreateProfile({ name: 'a', audio: Buffer.from('x') }, 'http://127.0.0.1:9'), /Ábrelo en esta PC/);
});

test('cloneVoice exige consentimiento y una muestra de al menos 5 s', async () => {
  const create = async (o) => ({ id: 'p1', name: o.name, got: o });
  await assert.rejects(cloneVoice({ name: 'x', bytes: [1], consent: false }, { create }), /permiso/);
  await assert.rejects(cloneVoice({ name: 'x', bytes: [1], consent: true }, { create, toWav: async () => ({ wav: Buffer.from('w'), seconds: 3.2 }) }), /3\.2 s/);
  const r = await cloneVoice({ name: 'Mi voz', bytes: [1], consent: true, refText: CLONE_SCRIPT }, { create, toWav: async () => ({ wav: Buffer.from('w'), seconds: 12.34 }) });
  assert.equal(r.id, 'p1');
  assert.equal(r.seconds, 12.3);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
test('toCloneWav convierte a WAV mono 24 kHz y corta a 30 s', { skip: !hasFfmpeg && 'sin FFmpeg' }, async () => {
  const src = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=40', '-f', 'ogg', '-c:a', 'libopus', 'pipe:1'], { maxBuffer: 1 << 26 });
  const { wav, seconds } = await toCloneWav(src.stdout, 'audio/ogg');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt16LE(22), 1); // mono
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.ok(seconds > 29 && seconds <= 30.05, `duración ${seconds}`);
});
