// 🎚 Estudio de voz con IA en la PC: la skill voz-estudio + la IA configurada deciden, y aquí se aplica.
// El trabajo pesado corre en un hilo aparte para que la ventana no se congele. No necesita Python: DeepFilterNet3
// va incluido como WebAssembly (src/voicelab/). FFmpeg sólo abre la grabación y guarda el MP3.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { studio, VOICE_SKILLS } from './voicelab/lab.js';

const RATE = 48000;
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const SKILL_FILE = here('./skills-propias/voz-estudio/SKILL.md');
export const ATTRIBUTION = 'DeepFilterNet3 (Rikorose, MIT/Apache-2.0) en esta PC';

if (!isMainThread && workerData?.voicepart) {
  const { denoiser } = await import('./voicelab/dfn.js');
  const { samples, dB } = workerData;
  const out = await denoiser(() => ({ wasm: readFileSync(here('./voicelab/df.wasm')), model: readFileSync(here('./voicelab/dfn3.bin')) }))(samples, RATE, dB);
  parentPort.postMessage(out, [out.buffer]);
}

if (!isMainThread && workerData?.voicestudio) {
  const { spread } = await import('./voicelab/dfn.js');
  let waiting = null;
  const post = (m, t) => parentPort.postMessage(m, t);
  parentPort.on('message', (d) => { const w = waiting; waiting = null; if (d.error) w?.rej(new Error(d.error)); else w?.res(d.value); });
  const ask = (prompt) => new Promise((res, rej) => { waiting = { res, rej }; post({ type: 'ask', prompt }); });
  const log = (text) => post({ type: 'log', text });
  const denoise = (x, _rate, dB) => spread(x, Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2))), (_i, part) => new Promise((res, rej) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { voicepart: true, samples: part, dB } });
    w.once('message', res); w.once('error', rej);
  }));
  const { samples, ai, opts, only } = workerData;
  try {
    const r = only ? { samples: await denoise(samples, RATE, 100) } : await studio(samples, RATE, { ...opts, ask: ai ? ask : null, denoise, log });
    post({ type: 'done', result: r }, [r.samples.buffer]);
  } catch (e) { post({ type: 'error', error: e.message || String(e) }); }
  parentPort.close();
}

// Las reglas salen de SKILL.md (editable); si alguien lo deja sin reglas, se usan las de fábrica.
export function voiceSkills() {
  try {
    const body = readFileSync(SKILL_FILE, 'utf8').split(/^## Reglas\s*$/m)[1] || '';
    const list = body.split(/^### /m).slice(1).map((s) => { const [name, ...rest] = s.split(/\r?\n/); return { name: name.trim(), rules: rest.join('\n').trim() }; }).filter((s) => s.name && s.rules);
    if (list.length) return list;
  } catch {}
  return VOICE_SKILLS;
}

const ff = (args, input) => new Promise((resolve, reject) => {
  const c = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true });
  const out = [], err = [];
  c.stdout.on('data', (d) => out.push(d)); c.stderr.on('data', (d) => err.push(d));
  c.on('error', () => reject(new Error('No encuentro FFmpeg en esta PC.')));
  c.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`FFmpeg: ${Buffer.concat(err).toString('utf8').slice(-200)}`))));
  c.stdin.on('error', () => {}); c.stdin.end(input);
});

export async function decode(file) {
  const b = await ff(['-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1']);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + Math.floor(b.length / 4) * 4));
}
export async function encode(samples, out) {
  const tmp = `${out}.part.mp3`;
  try {
    await ff(['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '192k', tmp], Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    writeFileSync(out, readFileSync(tmp));
  } finally { rmSync(tmp, { force: true }); }
}

function inWorker(data, { ask, log = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { voicestudio: true, ...data }, transferList: [data.samples.buffer] });
    w.on('message', async (d) => {
      if (d.type === 'log') log(d.text);
      else if (d.type === 'done') { resolve(d.result); w.terminate(); }
      else if (d.type === 'error') { reject(new Error(d.error)); w.terminate(); }
      else if (d.type === 'ask') { try { w.postMessage({ value: await ask(d.prompt) }); } catch (e) { w.postMessage({ error: e.message || String(e) }); } }
    });
    w.on('error', reject);
    w.on('exit', () => reject(new Error('El estudio de voz se cerró antes de terminar.')));
  });
}

// Sólo quitar el ruido (lo que pide el celular o la opción manual cuando no está el motor de Python).
export async function cleanFile(input, out) {
  const r = await inWorker({ samples: await decode(input), only: true });
  await encode(r.samples, out);
  return { warnings: [], attribution: ATTRIBUTION };
}

// `cleaned`: la misma toma ya sin ruido (ElevenLabs). `ask(prompt)` → JSON de la IA, o null para usar sólo las reglas.
export async function studioFile(input, out, { ask = null, text = '', cleaned = '', log = () => {} } = {}) {
  const original = await decode(input);
  if (original.length < RATE * 0.5) throw new Error('La grabación es demasiado corta.');
  let samples = original;
  // Misma duración que la toma original, aunque el otro motor devuelva unos milisegundos de más o de menos.
  if (cleaned) { const c = await decode(cleaned); samples = new Float32Array(original.length); samples.set(c.subarray(0, samples.length)); }
  const r = await inWorker({ samples, ai: !!ask, opts: { skills: voiceSkills(), text, clean: !!cleaned } }, { ask, log });
  await encode(r.samples, out);
  const { samples: _, ...info } = r;
  return info;
}
