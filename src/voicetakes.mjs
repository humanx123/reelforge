// 🎙 Voz: tomas grabadas con el teleprompter, su mejora y su uso como voz del reel.
// Las tomas viven en renders/ como take-<ts>.<ext>; cada una lleva un .json al lado con las marcas del
// teleprompter (segundo en que empezó cada frase) y, si es una versión mejorada, de qué toma salió y con qué.
import { existsSync, statSync, writeFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname, resolve, sep, basename, relative } from 'node:path';
import { PROJECTS_DIR } from './config.mjs';
import * as P from './project.mjs';
import { screenPhrases } from './generate.mjs';
import { runStreaming } from './run.mjs';
import { enhanceVoice, METHODS } from './voiceenhance.mjs';

export const TAKE_RX = /^take-\d+(-[a-z-]+)?\.(webm|ogg|m4a|mp3|wav)$/i;

function projectRoot(dir) {
  const root = resolve(dir);
  if (!root.startsWith(resolve(PROJECTS_DIR) + sep)) throw new Error('Proyecto fuera de la carpeta de ReelForge.');
  return root;
}
export function takeFile(dir, name) {
  const root = projectRoot(dir);
  if (!TAKE_RX.test(String(name || ''))) throw new Error('Toma inválida.');
  const f = join(root, 'renders', name);
  if (!existsSync(f)) throw new Error('Esa toma ya no existe.');
  return f;
}
const sidecar = (f) => f.replace(/\.[^.]+$/, '.json');
const readSide = (f) => { try { return JSON.parse(readFileSync(sidecar(f), 'utf8')); } catch { return {}; } };
const ffmpeg = (args) => runStreaming('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {}).catch(() => 1);
async function seconds(file) {
  const out = [];
  await runStreaming('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { onLine: (l) => out.push(l) }).catch(() => {});
  return Math.round((Number(out[0]) || 0) * 100) / 100;
}
export const takePhrases = (meta) => screenPhrases(meta).map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
const latestVideo = (dir) => P.listRenders(dir).filter((f) => /\.(mp4|mov|webm)$/i.test(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

export async function listTakes(dir) {
  const rd = join(resolve(dir), 'renders');
  const files = existsSync(rd) ? readdirSync(rd).filter((n) => TAKE_RX.test(n)).map((n) => join(rd, n)) : [];
  const out = [];
  for (const f of files) out.push({ ...readSide(f), name: basename(f), mtime: statSync(f).mtimeMs, seconds: await seconds(f) });
  // The MP3 copy made to use an original take is not shown twice.
  const names = new Set(out.map((t) => t.name));
  return out.filter((t) => !(/^take-\d+\.mp3$/i.test(t.name) && ['webm', 'ogg', 'm4a', 'wav'].some((e) => names.has(t.name.replace(/mp3$/i, e)))))
    .sort((a, b) => b.mtime - a.mtime);
}

// Timings of a take: the teleprompter marks when there is one per phrase, else shared out by length.
export function takeTimings(phrases, secs, marks) {
  const r2 = (x) => Math.round(x * 100) / 100;
  if (Array.isArray(marks) && marks.length === phrases.length && marks.every((m, i) => Number.isFinite(m) && m < secs && (i === 0 || m >= marks[i - 1]))) {
    return phrases.map((t, i) => ({ text: t, start: r2(Math.max(0, marks[i])), end: r2(Math.min(secs, i + 1 < marks.length ? marks[i + 1] : secs)) }));
  }
  const total = phrases.reduce((n, p) => n + p.length, 0) || 1;
  let c = 0;
  return phrases.map((t) => { const a = (c / total) * secs; c += t.length; return { text: t, start: r2(a), end: r2((c / total) * secs) }; });
}

export async function takesInfo(dir) {
  const root = projectRoot(dir);
  const meta = P.readProject(root);
  const v = latestVideo(root);
  return { phrases: takePhrases(meta), slug: basename(root), video: v ? basename(v) : '', videoRel: v ? relative(root, v).split(sep).join('/') : '',
    takes: await listTakes(root), current: meta.voiceOver?.audio || '' };
}

export async function saveTake(dir, bytes, { marks = [], mime = '' } = {}) {
  const root = projectRoot(dir);
  const buf = Buffer.from(bytes);
  if (buf.length < 1000) throw new Error('La grabación está vacía.');
  if (buf.length > 200 * 1024 * 1024) throw new Error('La grabación es demasiado grande.');
  mkdirSync(join(root, 'renders'), { recursive: true });
  const name = `take-${Date.now()}.${/ogg/.test(mime) ? 'ogg' : /mp4|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'webm'}`;
  const f = join(root, 'renders', name);
  writeFileSync(f, buf);
  // MediaRecorder's webm has no duration in its header: remux it once so players and ffprobe read it.
  if (name.endsWith('.webm')) {
    const fixed = f + '.fix.webm';
    if ((await ffmpeg(['-i', f, '-c', 'copy', fixed])) === 0 && existsSync(fixed)) copyFileSync(fixed, f);
    rmSync(fixed, { force: true });
  }
  writeFileSync(sidecar(f), JSON.stringify({ marks: (marks || []).map(Number).filter(Number.isFinite), kind: 'original' }));
  return { name, takes: await listTakes(root) };
}

export async function deleteTake(dir, name) {
  const f = takeFile(dir, name);
  const cur = P.readProject(dir).voiceOver?.audio || '';
  if (cur === name || cur === name.replace(/\.[^.]+$/, '.mp3')) throw new Error('Esa toma es la voz del reel: usa otra antes de borrarla.');
  rmSync(f, { force: true }); rmSync(sidecar(f), { force: true });
  return listTakes(dir);
}

export async function enhanceTake(dir, name, method, opts = {}, log = () => {}) {
  const src = takeFile(dir, name);
  if (!METHODS[method]) throw new Error('Método desconocido.');
  if (readSide(src).kind === 'mejorada') throw new Error('Mejora la toma original, no una ya mejorada.');
  const out = join(dirname(src), `${name.replace(/\.[^.]+$/, '')}-${method}.mp3`);
  rmSync(out, { force: true });
  const r = await enhanceVoice(method, src, out, { voice: opts.voice || '', text: takePhrases(P.readProject(dir)).join(' ') }, log);
  writeFileSync(sidecar(out), JSON.stringify({ marks: readSide(src).marks || [], kind: 'mejorada', from: name, method, label: r.label, warnings: r.warnings, attribution: r.attribution, why: r.why, rows: r.rows, ai: r.ai, reviewed: r.reviewed }));
  return { ...r, name: basename(out) };
}

export async function useTake(dir, name) {
  const f = takeFile(dir, name);
  const meta = P.readProject(dir);
  const phrases = takePhrases(meta);
  if (!phrases.length) throw new Error('El reel no tiene frases todavía: escribe el guion en Contenido.');
  // Render and narration take an MP3 from renders/: an original webm take is converted once.
  let use = name;
  if (!/\.mp3$/i.test(name)) {
    use = name.replace(/\.[^.]+$/, '.mp3');
    if ((await ffmpeg(['-i', f, '-vn', '-c:a', 'libmp3lame', '-b:a', '160k', join(dirname(f), use)])) !== 0) throw new Error('No pude convertir la toma a MP3 (¿FFmpeg instalado?).');
    writeFileSync(sidecar(join(dirname(f), use)), JSON.stringify(readSide(f)));
  }
  const file = join(dirname(f), use);
  const side = readSide(file);
  const secs = await seconds(file);
  if (!secs) throw new Error('No pude leer la duración de la toma.');
  const timings = takeTimings(phrases, secs, side.marks);
  const text = phrases.join(' ');
  const duration = Math.min(60, Math.max(10, Math.ceil(secs + 2.5)));
  P.writeProject(dir, { ...meta, duration, voiceOver: { ...(meta.voiceOver || {}), enabled: true, text, audioText: text, audio: use,
    audioProvider: side.label ? `tu voz · ${side.label}` : 'tu voz grabada', timings, seconds: secs } });
  return { audio: use, seconds: secs, duration, timings, takes: await listTakes(dir) };
}
