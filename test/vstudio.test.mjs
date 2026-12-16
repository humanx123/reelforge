import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { normalizeVoices, vsVoices, vsSpeak } from '../src/vstudio.mjs';

// Servidor simulado de la API local de VoiceStudio: nunca se llama al real (sin créditos ni GPU).
function fakeVoiceStudio(seen) {
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body });
      if (req.url === '/v1/audio/voices') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'perfil-ana-01', name: 'Ana' }, { voice_id: 'perfil-luis', name: 'Luis' }] }));
      }
      if (req.url === '/v1/audio/speech') {
        if (JSON.parse(body).voice === 'no-existe') { res.writeHead(404); return res.end('perfil no encontrado'); }
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        return res.end(Buffer.from('ID3fakeaudio'));
      }
      res.writeHead(404); res.end();
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

test('normalizeVoices acepta las formas habituales de la lista', () => {
  assert.deepEqual(normalizeVoices([{ id: 'a', name: 'Ana' }]), [{ id: 'a', name: 'Ana' }]);
  assert.deepEqual(normalizeVoices({ voices: [{ voice_id: 'b', label: 'Luis' }] }), [{ id: 'b', name: 'Luis' }]);
  assert.deepEqual(normalizeVoices({ data: [{ name: 'solo-nombre' }, {}, null] }), [{ id: 'solo-nombre', name: 'solo-nombre' }]);
  assert.deepEqual(normalizeVoices({ nada: true }), []);
});

test('vsVoices lee los perfiles del servidor local', async () => {
  const seen = [];
  const srv = await fakeVoiceStudio(seen);
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    assert.deepEqual(await vsVoices(base), [{ id: 'perfil-ana-01', name: 'Ana' }, { id: 'perfil-luis', name: 'Luis' }]);
  } finally { srv.close(); }
});

test('vsVoices devuelve [] cuando VoiceStudio no está abierto (no es un error)', async () => {
  assert.deepEqual(await vsVoices('http://127.0.0.1:9'), []);
});

test('vsSpeak pide MP3 con el perfil y el texto', async () => {
  const seen = [];
  const srv = await fakeVoiceStudio(seen);
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const buf = await vsSpeak({ voice: 'perfil-ana-01', text: 'Hola mundo' }, base);
    assert.equal(buf.toString('utf8'), 'ID3fakeaudio');
    const sent = JSON.parse(seen.at(-1).body);
    assert.equal(sent.voice, 'perfil-ana-01');
    assert.equal(sent.input, 'Hola mundo');
    assert.equal(sent.response_format, 'mp3');
    assert.equal(seen.at(-1).url, '/v1/audio/speech');
  } finally { srv.close(); }
});

test('vsSpeak sin perfil, sin servidor o con error del servidor lanza un mensaje útil', async () => {
  await assert.rejects(vsSpeak({ voice: '', text: 'x' }), /Elige un perfil/);
  await assert.rejects(vsSpeak({ voice: 'a', text: 'x' }, 'http://127.0.0.1:9'), /no responde/);
  const srv = await fakeVoiceStudio([]);
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    await assert.rejects(vsSpeak({ voice: 'no-existe', text: 'x' }, base), /VoiceStudio 404: perfil no encontrado/);
  } finally { srv.close(); }
});
