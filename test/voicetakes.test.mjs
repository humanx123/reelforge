import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const home = mkdtempSync(join(tmpdir(), 'rf-voz-'));
process.env.REELFORGE_HOME = home;
const P = await import('../src/project.mjs');
const VT = await import('../src/voicetakes.mjs');
const G = await import('../src/generate.mjs');
const noFfmpeg = spawnSync('ffmpeg', ['-version']).status !== 0 && 'sin FFmpeg';

test('tiempos: usa las marcas del teleprompter y, si no cuadran, reparte por longitud', () => {
  assert.deepEqual(VT.takeTimings(['a', 'b'], 4, [0, 1.5]), [{ text: 'a', start: 0, end: 1.5 }, { text: 'b', start: 1.5, end: 4 }]);
  assert.deepEqual(VT.takeTimings(['aa', 'bb'], 4, [0]).map((t) => t.end), [2, 4]);
  assert.deepEqual(VT.takeTimings(['aa', 'bb'], 4, [3, 1]).map((t) => t.end), [2, 4]);
});

test('toma grabada: guardar, usar como voz del reel y borrar', { skip: noFfmpeg }, async () => {
  const made = P.createProject({ title: 'Voz', hook: 'Hola a todos.', script: 'Frase uno.\nFrase dos.', cta: 'Suscríbete.' });
  const dir = made.dir || made;
  const wav = join(home, 'x.webm');
  assert.equal(spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=220:d=12', '-c:a', 'libopus', wav]).status, 0);
  const { name } = await VT.saveTake(dir, readFileSync(wav), { marks: [0, 3, 6, 9], mime: 'audio/webm;codecs=opus' });
  const used = await VT.useTake(dir, name);
  assert.match(used.audio, /\.mp3$/);
  assert.equal(used.timings.length, 4);
  assert.equal(used.timings[2].start, 6);
  const meta = P.readProject(dir);
  assert.equal(meta.voiceOver.enabled, true);
  assert.ok(meta.duration >= 12);
  assert.equal((await VT.listTakes(dir)).length, 1);
  // Una toma mejorada (MP3) aparece en la lista junto a su original, y ninguna cuenta como video del reel.
  const better = name.replace('.webm', '-isolate.mp3');
  writeFileSync(join(dir, 'renders', better), readFileSync(join(dir, 'renders', used.audio)));
  writeFileSync(join(dir, 'renders', better.replace('.mp3', '.json')), JSON.stringify({ kind: 'mejorada', from: name, marks: [0, 3, 6, 9] }));
  assert.deepEqual((await VT.listTakes(dir)).map((t) => t.name).sort(), [name, better].sort());
  assert.deepEqual(P.listRenders(dir), []);
  await assert.rejects(VT.deleteTake(dir, name), /voz del reel/);
  await assert.rejects(async () => VT.takeFile(dir, '../reelforge.json'), /inválida/);
  await assert.rejects(async () => VT.takeFile(tmpdir(), name), /fuera/);
});

test('la animación anterior se puede recuperar al cambiar de estilo', () => {
  const dir = mkdtempSync(join(home, 'u-'));
  writeFileSync(join(dir, 'index.html'), 'nueva');
  assert.throws(() => G.swapPrevious(dir), /anterior/);
  writeFileSync(join(dir, 'index.anterior.bak'), 'vieja');
  G.swapPrevious(dir);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'vieja');
  assert.equal(readFileSync(join(dir, 'index.anterior.bak'), 'utf8'), 'nueva');
  rmSync(home, { recursive: true, force: true });
  assert.ok(!existsSync(home));
});
