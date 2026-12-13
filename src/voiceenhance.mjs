// Mejora de una voz grabada (teleprompter de la PC o celular por el relay).
// Dos caminos:
//  · IA local: la skill voice-enhance (https://github.com/kajisho5/voice-enhance-skill, MIT), revisada antes de
//    integrarla: sin código de red, procesos sin shell. "isolate" quita ruido y fondo con DeepFilterNet3 y
//    "dereverb" quita el eco de la habitación con WPE (nara_wpe). El resultado es automático: hay que escucharlo.
//  · ElevenLabs con las claves que ya están en Configuración › Voz: "Aislar voz" (audio-isolation) o
//    "Pasar a mi voz" (voice-changer con la voz elegida; conserva ritmo y entonación de la grabación).
// Las claves nunca salen de la PC: el celular sólo manda su audio y recibe el resultado.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync, renameSync, createWriteStream } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HOME } from './config.mjs';
import { loadVoiceConfig } from './voice.mjs';
import { cleanFile, studioFile, ATTRIBUTION } from './voicestudio.mjs';
import { askJson } from './llm.mjs';

// Versiones fijas: lo que se revisó es lo que se instala.
export const VE = {
  repo: 'https://github.com/kajisho5/voice-enhance-skill',
  commit: '42a95bb70889edaa43fc6cf78c40c0d40d336dc0', // v1.1.1
  ffRepo: 'https://github.com/kajisho5/ffmpeg-skill',
  ffCommit: 'f282621d55f25e8ded02afb369e7b996918b6854',
  dfBin: 'https://github.com/Rikorose/DeepFilterNet/releases/download/v0.5.6/deep-filter-0.5.6-x86_64-pc-windows-msvc.exe',
  dfModel: 'https://github.com/Rikorose/DeepFilterNet/raw/v0.5.6/models/DeepFilterNet3_onnx.tar.gz',
};
export const ENGINE_DIR = process.env.REELFORGE_VOICE_ENGINE_DIR || join(HOME, 'voice-enhance');
const BIN = join(ENGINE_DIR, 'deep-filter.exe');
const MODEL = join(ENGINE_DIR, 'DeepFilterNet3_onnx.tar.gz');
const OWN_FF = join(ENGINE_DIR, 'ffmpeg-skill');
const CLAUDE_FF = join(homedir(), '.claude', 'skills', 'ffmpeg-skill');
const PY = process.env.REELFORGE_PYTHON || 'python';

export const METHODS = {
  studio: { label: 'Estudio de voz con IA', engine: 'studio' },
  'studio-el': { label: 'Estudio de voz con IA + ElevenLabs', engine: 'studio' },
  isolate: { label: 'IA local · quitar ruido y fondo', engine: 'local' },
  dereverb: { label: 'IA local · quitar eco de la habitación', engine: 'local' },
  'el-isolate': { label: 'ElevenLabs · aislar voz', engine: 'elevenlabs' },
  'el-voice': { label: 'ElevenLabs · pasar a mi voz', engine: 'elevenlabs' },
};

const ffDir = () => (existsSync(join(OWN_FF, 'scripts', 'audio.py')) ? OWN_FF : existsSync(join(CLAUDE_FF, 'scripts', 'audio.py')) ? CLAUDE_FF : '');

function run(cmd, args, { env, timeout = 15 * 60e3, log } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    const t = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => { err.push(d); log?.(String(d).trim().slice(-200)); });
    child.on('error', (e) => { clearTimeout(t); reject(e); });
    child.on('close', (code) => { clearTimeout(t); resolve({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') }); });
  });
}

const veEnv = () => ({
  ...(existsSync(BIN) ? { VOICE_ENHANCE_DEEP_FILTER: BIN } : {}),
  ...(existsSync(MODEL) ? { VOICE_ENHANCE_DFN_MODEL: MODEL } : {}),
  ...(ffDir() ? { VOICE_ENHANCE_FFMPEG_SKILL_DIR: ffDir() } : {}),
  PYTHONIOENCODING: 'utf-8',
});
const ve = (args, opts) => run(PY, ['-c', 'from voice_enhance_skill.cli import main; import sys; sys.exit(main())', ...args], { ...opts, env: veEnv() });
const lastJson = (s) => { const i = s.indexOf('{'); try { return JSON.parse(s.slice(i)); } catch { return null; } };

// Qué hay instalado. Nunca descarga nada (doctor de la skill + archivos propios).
export async function engineStatus() {
  const el = loadVoiceConfig().providers.filter((p) => p.provider === 'elevenlabs' && p.apiKey && p.enabled !== false);
  const s = { python: false, skill: false, ffmpegSkill: !!ffDir(), deepFilter: existsSync(BIN) && existsSync(MODEL), wpe: false, ready: { isolate: true, dereverb: false }, elevenlabs: el.length > 0, elevenVoice: el[0]?.voice || '', warnings: [], doctor: null };
  try { s.python = (await run(PY, ['--version'], { timeout: 15000 })).code === 0; } catch {}
  if (!s.python) return s;
  const pkg = await run(PY, ['-c', 'import voice_enhance_skill, sys; print(voice_enhance_skill.__version__ if hasattr(voice_enhance_skill, "__version__") else "ok")'], { timeout: 20000 });
  s.skill = pkg.code === 0 ? pkg.out.trim() || 'ok' : false;
  s.wpe = (await run(PY, ['-c', 'import nara_wpe, numpy'], { timeout: 30000 })).code === 0;
  if (s.skill) {
    const d = await ve(['doctor', '--offline', '--json'], { timeout: 60000 }).catch(() => null);
    s.doctor = d ? lastJson(d.out) : null;
    for (const w of s.doctor?.warnings || []) s.warnings.push(typeof w === 'string' ? w : w.message || JSON.stringify(w));
  }
  // Quitar ruido funciona siempre: DeepFilterNet3 va incluido (src/voicelab). El motor de Python sólo hace falta para el eco.
  s.ready.dereverb = !!(s.skill && s.ffmpegSkill && s.wpe);
  return s;
}

// Lo que "Instalar motor de mejora" baja, para mostrarlo antes de que el usuario acepte.
export const INSTALL_PLAN = [
  `voice-enhance-skill 1.1.1 (pip, ${VE.repo} @ ${VE.commit.slice(0, 7)}, MIT) + nara_wpe y numpy`,
  `ffmpeg-skill (${VE.ffRepo} @ ${VE.ffCommit.slice(0, 7)}, MIT, ~120 MB)`,
  'deep-filter 0.5.6 para Windows (DeepFilterNet, MIT/Apache-2.0, 26,9 MB)',
  'modelo DeepFilterNet3_onnx.tar.gz (8,0 MB)',
];

async function download(url, file, log) {
  log(`Descargando ${url.split('/').pop()}…`);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`No se pudo descargar ${url.split('/').pop()} (${r.status}).`);
  const tmp = file + '.part';
  await pipeline(Readable.fromWeb(r.body), createWriteStream(tmp));
  rmSync(file, { force: true });
  renameSync(tmp, file);
  log(`✔ ${file.split(/[\\/]/).pop()} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
}

export async function installEngine(log = () => {}) {
  mkdirSync(ENGINE_DIR, { recursive: true });
  if ((await run(PY, ['--version'], { timeout: 15000 }).catch(() => ({ code: 1 }))).code !== 0) throw new Error('Falta Python 3.9 o más nuevo (python.org). Instálalo y vuelve a intentar.');
  log('Instalando voice-enhance-skill con pip…');
  const pip = await run(PY, ['-m', 'pip', 'install', '--user', '--disable-pip-version-check', `voice-enhance-skill[wpe] @ git+${VE.repo}@${VE.commit}`], { log, timeout: 20 * 60e3 });
  if (pip.code !== 0) throw new Error(`pip falló: ${pip.err.slice(-300)}`);
  if (!ffDir()) {
    log('Clonando ffmpeg-skill…');
    const c1 = await run('git', ['clone', '--quiet', VE.ffRepo, OWN_FF], { log, timeout: 10 * 60e3 });
    if (c1.code !== 0) throw new Error(`git clone falló: ${c1.err.slice(-200)}`);
    await run('git', ['-C', OWN_FF, 'checkout', '--quiet', VE.ffCommit], { timeout: 60000 });
  }
  if (!existsSync(BIN)) await download(VE.dfBin, BIN, log);
  if (!existsSync(MODEL)) await download(VE.dfModel, MODEL, log);
  return engineStatus();
}

const ffmpeg = (args) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 10 * 60e3 });

// Cualquier grabación (webm/opus del navegador, m4a del celular) a WAV sin tocar la frecuencia:
// el cambio a 48 kHz que pide DeepFilterNet lo hace la propia skill a través de ffmpeg-skill.
async function toWav(input, out) {
  const r = await ffmpeg(['-i', input, '-vn', '-c:a', 'pcm_s16le', out]);
  if (r.code !== 0) throw new Error(`No pude leer la grabación: ${r.err.slice(-200)}`);
}

async function localEnhance(method, input, out, log) {
  if (method === 'isolate') { log('Quitando ruido con DeepFilterNet3…'); return cleanFile(input, out); }
  const st = await engineStatus();
  if (!st.ready[method]) throw Object.assign(new Error(method === 'dereverb' && st.ready.isolate ? 'Falta nara_wpe para quitar eco. Usa «Instalar motor de mejora».' : 'El motor de mejora con IA local no está instalado. En la PC: 🎙 Voz › «Instalar motor de mejora».'), { code: 'ENGINE_UNAVAILABLE' });
  const work = join(dirname(out), `.ve-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  try {
    const wav = join(work, 'in.wav'), clean = join(work, 'out.wav');
    await toWav(input, wav);
    log(method === 'isolate' ? 'Quitando ruido con DeepFilterNet3…' : 'Quitando eco con WPE…');
    const r = await ve([method, wav, '-o', clean, '--json', '--offline', ...(ffDir() ? ['--ffmpeg-skill', ffDir()] : [])], { log, timeout: 30 * 60e3 });
    const j = lastJson(r.out);
    if (r.code !== 0 || !j || j.ok === false || !existsSync(clean)) throw new Error(j?.error?.message || `voice-enhance terminó con ${r.code}: ${r.err.slice(-200)}`);
    const enc = await ffmpeg(['-i', clean, '-c:a', 'libmp3lame', '-b:a', '160k', out]);
    if (enc.code !== 0) throw new Error(`No pude guardar el MP3: ${enc.err.slice(-200)}`);
    const warnings = (j.warnings || []).map((w) => (typeof w === 'string' ? w : w.message || JSON.stringify(w)));
    // The skill asks to keep its provenance attribution with the result.
    const eng = j.provenance?.engine?.attribution || (method === 'isolate' ? 'DeepFilterNet (Rikorose), MIT OR Apache-2.0' : 'nara_wpe (fgnt), MIT');
    return { warnings, attribution: `${eng} · voice-enhance-skill ${j.provenance?.skill?.version || ''} (kajisho5, MIT)`.replace(/ +\(/, ' (') };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

const EL_BASE = () => process.env.REELFORGE_ELEVEN_BASE || 'https://api.elevenlabs.io';

// Prueba cada clave de ElevenLabs configurada, en orden, hasta que una responda (créditos agotados → la siguiente).
async function elevenEnhance(method, input, out, { voice } = {}, log) {
  const rows = loadVoiceConfig().providers.filter((p) => p.provider === 'elevenlabs' && p.apiKey && p.enabled !== false);
  if (!rows.length) throw Object.assign(new Error('No hay clave de ElevenLabs en la PC (Configuración › Voz).'), { code: 'NO_ELEVENLABS' });
  const audio = readFileSync(input);
  const name = input.split(/[\\/]/).pop();
  let last;
  for (const [i, row] of rows.entries()) {
    const fd = new FormData();
    fd.append('audio', new Blob([audio]), name);
    let url;
    if (method === 'el-isolate') url = `${EL_BASE()}/v1/audio-isolation`;
    else {
      const v = (i === 0 && voice) || row.voice;
      url = `${EL_BASE()}/v1/voice-changer/${encodeURIComponent(v)}?output_format=mp3_44100_128`;
      fd.append('model_id', 'eleven_multilingual_sts_v2');
      fd.append('remove_background_noise', 'true');
    }
    log(`ElevenLabs (clave ${i + 1} de ${rows.length})…`);
    const r = await fetch(url, { method: 'POST', headers: { 'xi-api-key': row.apiKey, Accept: 'audio/mpeg' }, body: fd });
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer());
      // audio-isolation no promete formato: se normaliza a MP3.
      const raw = out + '.raw';
      writeFileSync(raw, buf);
      const enc = await ffmpeg(['-i', raw, '-c:a', 'libmp3lame', '-b:a', '160k', out]);
      rmSync(raw, { force: true });
      if (enc.code !== 0) throw new Error(`ElevenLabs devolvió un audio ilegible: ${enc.err.slice(-160)}`);
      return { warnings: [], attribution: method === 'el-isolate' ? 'ElevenLabs Voice Isolator' : 'ElevenLabs Voice Changer (eleven_multilingual_sts_v2)' };
    }
    const txt = (await r.text()).slice(0, 200);
    last = new Error(`ElevenLabs ${r.status}: ${txt}`);
    if (![401, 402, 429].includes(r.status) && !/quota|credit/i.test(txt)) break;
  }
  throw last;
}

// 🎚 La IA decide con la skill voz-estudio. Con ElevenLabs sólo cambia quién quita el ruido; si falla, lo hace la PC.
const ASK_MS = [180000, 60000]; // para decidir y para revisar; después, los criterios fijos de la skill
async function studioEnhance(method, input, out, { text = '' } = {}, log) {
  const extra = [];
  let cleaned = '', attribution = ATTRIBUTION;
  if (method === 'studio-el') {
    cleaned = `${out}.el.mp3`;
    try { attribution = (await elevenEnhance('el-isolate', input, cleaned, {}, log)).attribution; } catch (e) { cleaned = ''; extra.push(`${e.message} Usé la limpieza con IA de esta PC.`); }
  }
  let turn = 0;
  const ask = (prompt) => {
    const signal = AbortSignal.timeout(ASK_MS[Math.min(turn++, 1)]);
    const late = new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('la IA tardó demasiado')), { once: true }));
    return Promise.race([askJson(prompt, { signal, log }), late]);
  };
  try {
    const r = await studioFile(input, out, { ask, text, cleaned, log });
    for (const w of r.plan.why) log(`🎚 ${w}`);
    if (!r.ai) extra.push(`La IA no respondió (${String(r.note).split('\n')[0].slice(0, 160)}). Usé los criterios fijos de la skill.`);
    return { attribution, warnings: [...extra, ...r.warnings], why: r.plan.why, rows: r.rows, ai: r.ai, reviewed: r.reviewed };
  } finally { if (cleaned) rmSync(cleaned, { force: true }); }
}

// input: archivo de audio; out: .mp3 a escribir. Devuelve { file, method, warnings, attribution }.
export async function enhanceVoice(method, input, out, opts = {}, log = () => {}) {
  if (!METHODS[method]) throw new Error(`Método desconocido: ${method}`);
  const info = METHODS[method].engine === 'studio' ? await studioEnhance(method, input, out, opts, log) : METHODS[method].engine === 'local' ? await localEnhance(method, input, out, log) : await elevenEnhance(method, input, out, opts, log);
  return { file: out, method, label: METHODS[method].label, ...info };
}
