import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'rf-voz-'));
process.env.REELFORGE_HOME = dir; // nunca la configuración real
const take = join(dir, 'take.wav');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.12*sin(2*PI*150*t)*abs(sin(4*PI*t))+0.06*sin(2*PI*900*t)*abs(sin(4*PI*t))+0.01*(random(0)-0.5)':d=3:s=48000", take]);
const S = await import('../src/voicestudio.mjs');

test('las reglas salen de SKILL.md', () => {
  const list = S.voiceSkills();
  assert.equal(list.length, 3);
  assert.ok(list.every((s) => s.name && s.rules.length > 40));
});

test('la IA decide, el resultado dura lo mismo y no satura', async () => {
  const seen = [];
  const out = join(dir, 'ok.mp3');
  const r = await S.studioFile(take, out, { text: 'hola', ask: async (p) => { seen.push(p); return { ok: true, lufs: -14, denoise: 30, why: ['La acerco.'] }; } });
  assert.equal(r.ai, true);
  assert.ok(seen[0].includes(S.voiceSkills()[0].rules.slice(0, 40)));
  const [a, b] = [await S.decode(take), await S.decode(out)];
  assert.ok(Math.abs(a.length - b.length) < 2400, `${a.length} ${b.length}`);
  assert.ok(b.every((v) => Math.abs(v) < 1));
  assert.ok(r.after.lufs > r.before.lufs);
});

test('sin IA aplica los criterios fijos y lo dice', async () => {
  const r = await S.studioFile(take, join(dir, 'reglas.mp3'), { ask: async () => { throw new Error('saturado'); } });
  assert.equal(r.ai, false);
  assert.match(r.note, /saturado/);
});

test('con ElevenLabs: aísla y la IA decide el resto; sin créditos, limpia la PC y avisa', async () => {
  const VE = await import('../src/voiceenhance.mjs');
  const { saveVoiceConfig } = await import('../src/voice.mjs');
  const { saveLlmConfig } = await import('../src/llm.mjs');
  let broke = false; const hits = [];
  const srv = createServer((q, r) => {
    hits.push(q.url); q.resume();
    q.on('end', () => {
      if (q.url.includes('audio-isolation')) { r.writeHead(broke ? 401 : 200); r.end(broke ? 'quota' : readFileSync(take)); return; }
      r.writeHead(200, { 'content-type': 'application/json' });
      r.end(JSON.stringify({ data: [], choices: [{ message: { content: '{"ok":true,"lufs":-14,"denoise":30,"why":["La acerco."]}' } }] }));
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  process.env.REELFORGE_ELEVEN_BASE = base;
  saveVoiceConfig({ providers: [{ id: 'p1', provider: 'elevenlabs', apiKey: 'clave-de-prueba', voice: 'v', enabled: true }] });
  saveLlmConfig({ provider: 'openai', baseUrl: `${base}/v1`, apiKey: 'x', model: 'auto' });
  try {
    const a = await VE.enhanceVoice('studio-el', take, join(dir, 'el.mp3'));
    assert.match(a.attribution, /ElevenLabs/); assert.equal(a.ai, true); assert.deepEqual(a.warnings.filter((w) => /ElevenLabs/.test(w)), []);
    broke = true;
    const b = await VE.enhanceVoice('studio-el', take, join(dir, 'el2.mp3'));
    assert.match(b.attribution, /DeepFilterNet3/); assert.ok(b.warnings.some((w) => /limpieza con IA de esta PC/.test(w)));
    assert.ok(!readdirSync(dir).some((f) => /\.(part|el)\.mp3$/.test(f)));
    assert.ok(hits.some((u) => u.includes('audio-isolation')));
  } finally { srv.close(); srv.closeAllConnections?.(); }
});
