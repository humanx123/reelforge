// Human-voice narration through external TTS APIs. Several providers/keys can be configured; they are used in
// rotation, and if one call fails the next one is tried. Config lives in <HOME>/voice.json (local, never sent anywhere
// except to the provider's own API).
import { spokenEs } from './spoken-es.mjs';
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { HOME } from './config.mjs';
import { vsSpeak, vsVoices, VS_LABEL } from './vstudio.mjs';

export const VOICE_FILE = join(HOME, 'voice.json');
const KOKORO_DIR = join(HOME, 'voices', 'kokoro');
const KOKORO_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'kokoro_tts.py');

// Local Kokoro voice through Python (kokoro-onnx). Needs no key; it is the offline fallback.
function kokoroSynth({ voice, text }) {
  const lang = voice.startsWith('e') ? 'es' : 'en-us';
  return new Promise((resolve, reject) => {
    const child = spawn('python', [KOKORO_SCRIPT, join(KOKORO_DIR, 'kokoro-v1.0.onnx'), join(KOKORO_DIR, 'voices-v1.0.bin'), voice, lang], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Kokoro ${code}: ${Buffer.concat(err).toString('utf8').slice(-200)}`));
      resolve(Buffer.concat(out));
    });
    child.stdin.end(text, 'utf8');
  });
}

// Microsoft neural voices through the edge-tts Python package: very natural Spanish, no key needed.
// rate/pitch tweaks ("+6%") go in the model field: "rate=+6%,pitch=-2Hz".
function edgeSynth({ voice, model, text }) {
  const opts = Object.fromEntries(String(model || '').split(',').map((x) => x.split('=').map((y) => y.trim())).filter(([k, v]) => ['rate', 'pitch', 'volume'].includes(k) && /^[+-]\d+(%|Hz)$/.test(v || '')));
  const args = ['-m', 'edge_tts', '--voice', voice, '--text', text, ...Object.entries(opts).map(([k, v]) => `--${k}=${v}`), '--write-media', '-'];
  return new Promise((resolve, reject) => {
    const child = spawn('python', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Microsoft Neural ${code}: ${Buffer.concat(err).toString('utf8').slice(-200)}`));
      resolve(Buffer.concat(out));
    });
  });
}

// Delivery of the voice: emotive and lively for Shorts. eleven_v3 only takes stability 0 / 0.5 / 1 (creative,
// natural, robust); the older models also take style and speaker boost. The language keeps English-born voices in Spanish.
export const ELEVEN_SETTINGS = {
  v3: { stability: 0.5, similarity_boost: 0.8 },
  v2: { stability: 0.3, similarity_boost: 0.8, style: 0.55, use_speaker_boost: true },
};
// eleven_v3 takes stage directions in brackets that are not read aloud: the channel's Spanish is Mexican and lively.
export const ELEVEN_DIRECTION = { es: '[Mexican Spanish accent][excited] ' };
export function elevenDirection(model, lang) {
  return /^eleven_v3/.test(model || '') ? ELEVEN_DIRECTION[String(lang || '').slice(0, 2)] || '' : '';
}
// One emotion per phrase, so the eleven_v3 voice moves like a person telling a story instead of one flat tone:
// curious on questions, serious on caveats, warm on the closing, amazed on the facts that land.
export function phraseEmotion(phrase, i) {
  const p = String(phrase || '');
  if (/suscr[ií]bete|ciencia viral/i.test(p)) return '[warmly]';
  if (/\b(no es|no se|no uses|solo en|todav[ií]a no|ojo|pero|faltan|peque[ñn]o|cuidado)\b/i.test(p)) return '[serious]';
  // Health advice ("ve al médico", "acude a atención médica") is said calmly and seriously, never excited.
  if (/acud[ei]|atenci[oó]n m[eé]dica|m[eé]dic[oa]\b|consult[ae]|complicaci[oó]n/i.test(p)) return '[serious]';
  if (/\?\s*$/.test(p)) return '[curious]';
  if (i === 0) return '[excited]';
  if (/!\s*$|\b(primer|nunca|todas?|completo|r[ée]cord|incre[ií]ble|millones?|mil)\b/i.test(p)) return '[amazed]';
  return i % 2 ? '[intrigued]' : '[excited]';
}
// Text sent to eleven_v3 with an emotion before each phrase, plus where each character of the plain text ended up,
// so the alignment the API returns still points at the plain text the timings are built from.
export function elevenTagged(text, spans, model, lang) {
  const dir = elevenDirection(model, lang);
  if (!dir || !spans?.length) return { text: dir + text, map: [...text].map((_, i) => i + dir.length) };
  let out = dir;
  const map = new Array(text.length);
  let at = 0;
  spans.forEach((s, k) => {
    for (; at < s.start; at++) { map[at] = out.length; out += text[at]; }
    out += phraseEmotion(s.text, k) + ' ';
  });
  for (; at < text.length; at++) { map[at] = out.length; out += text[at]; }
  return { text: out, map };
}
function elevenBody(text, model, lang) {
  const v3 = /^eleven_v3/.test(model);
  return { text: elevenDirection(model, lang) + text, model_id: model, voice_settings: v3 ? ELEVEN_SETTINGS.v3 : ELEVEN_SETTINGS.v2, ...(lang && { language_code: String(lang).slice(0, 2) }) };
}

function elevenError(status, body) {
  if (/quota_exceeded/.test(body)) return new Error('la cuenta se quedó sin créditos este mes (quota_exceeded); mejora el plan o espera al reinicio de créditos');
  if (status === 402 || /paid_plan_required/.test(body)) {
    return new Error('ElevenLabs: el plan gratuito no permite voces de la biblioteca por API. Usa una voz de tu propia cuenta (en Configuración › Voz) o mejora el plan.');
  }
  return new Error(`ElevenLabs ${status}: ${body.slice(0, 160)}`);
}

// ElevenLabs with the time of every character, so each phrase of the reel gets its exact start and end.
async function elevenTimed({ apiKey, voice, model, text, lang, spans }) {
  const tagged = elevenTagged(text, spans, model, lang);
  const body = { ...elevenBody(text, model, lang), text: tagged.text };
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw elevenError(r.status, await r.text());
  const j = await r.json();
  const a = j.alignment || {};
  // The times also cover the direction and emotion tags: read them back at each plain-text character.
  const st = a.character_start_times_seconds || [], en = a.character_end_times_seconds || [];
  return { buf: Buffer.from(j.audio_base64 || '', 'base64'), starts: tagged.map.map((k) => st[k]), ends: tagged.map.map((k) => en[k]) };
}

// Credits left on one ElevenLabs key (characters).
async function keyCredits(apiKey) {
  const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': apiKey } });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
  const j = await r.json();
  return { left: Math.max(0, (j.character_limit || 0) - (j.character_count || 0)), limit: j.character_limit || 0, tier: j.tier || '',
    resetAt: j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toISOString() : '' };
}
// Credits of all the ElevenLabs keys together (the bot uses whichever has credits), or null without ElevenLabs.
// keys[i] matches the i-th ElevenLabs row; rows that could not be read count as unknown (null).
export async function elevenCredits() {
  const rows = loadVoiceConfig().providers.filter((p) => p.provider === 'elevenlabs' && p.apiKey && p.enabled !== false);
  if (!rows.length) return null;
  const keys = await Promise.all(rows.map((p) => keyCredits(p.apiKey).catch(() => null)));
  const ok = keys.filter(Boolean);
  if (!ok.length) throw new Error('No pude leer los créditos de ElevenLabs.');
  const resets = ok.map((k) => k.resetAt).filter(Boolean).sort();
  return { left: Math.max(...ok.map((k) => k.left)), limit: Math.max(...ok.map((k) => k.limit)), tier: ok.map((k) => k.tier).join(', '),
    resetAt: resets[0] || '', keys: keys.map((k) => (k ? { left: k.left, limit: k.limit } : null)),
    // A key without the user_read permission cannot tell its credits: it may still have them.
    unknown: keys.some((k) => !k) };
}

function runTool(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(new Error(`${cmd} ${code}: ${Buffer.concat(err).toString('utf8').slice(-200)}`))));
  });
}
export const audioDuration = async (file) => Number((await runTool('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).trim()) || 0;

export const PROVIDERS = {
  edge: {
    label: 'Microsoft Neural (gratis)',
    local: true,
    defaultVoice: 'es-MX-JorgeNeural',
    defaultModel: 'rate=+0%',
    keyHint: 'no necesita clave (pip install edge-tts)',
    synth: edgeSynth,
  },
  kokoro: {
    label: 'Kokoro (local)',
    local: true,
    defaultVoice: 'ef_dora',
    defaultModel: 'kokoro-v1.0',
    keyHint: 'no necesita clave (voz local)',
    synth: kokoroSynth,
  },
  elevenlabs: {
    label: 'ElevenLabs',
    defaultVoice: 'EXAVITQu4vr4xnSDxMaL',
    defaultModel: 'eleven_multilingual_v2',
    keyHint: 'xi-api-key de elevenlabs.io',
    async synth({ apiKey, voice, model, text, lang = "es" }) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify(elevenBody(text, model, lang)),
      });
      if (!r.ok) throw elevenError(r.status, await r.text());
      return Buffer.from(await r.arrayBuffer());
    },
  },
  // Perfiles de voz de VoiceStudio en esta PC: sin clave; el perfil se elige de la lista (voice:list).
  voicestudio: {
    label: VS_LABEL,
    defaultVoice: '',
    defaultModel: 'tts-1',
    keyHint: 'sin clave: VoiceStudio abierto en esta PC (localhost:3900)',
    noKey: true,
    synth: ({ voice, model, text }) => vsSpeak({ voice, model, text }),
  },
  openai: {
    label: 'OpenAI TTS',
    defaultVoice: 'alloy',
    defaultModel: 'gpt-4o-mini-tts',
    keyHint: 'API key de platform.openai.com',
    async synth({ apiKey, voice, model, text }) {
      const r = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, voice, input: text, response_format: 'mp3' }),
      });
      if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 160)}`);
      return Buffer.from(await r.arrayBuffer());
    },
  },
};

const DEFAULT_CONFIG = { rotation: 'round', providers: [] };
let rr = 0; // round-robin cursor

export function loadVoiceConfig() {
  try {
    if (!existsSync(VOICE_FILE)) return structuredClone(DEFAULT_CONFIG);
    const c = JSON.parse(readFileSync(VOICE_FILE, 'utf8'));
    return { rotation: c.rotation === 'first' ? 'first' : 'round', providers: Array.isArray(c.providers) ? c.providers : [] };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

// Validates and stores the list. Blank keys in an update keep the previously saved key for that row.
export function saveVoiceConfig(input) {
  const prev = loadVoiceConfig();
  const providers = (input.providers || []).map((p, i) => {
    if (!PROVIDERS[p.provider]) throw new Error(`Proveedor desconocido: ${p.provider}`);
    const old = prev.providers[i] && prev.providers[i].provider === p.provider ? prev.providers[i] : null;
    const apiKey = (p.apiKey || '').trim() || old?.apiKey || '';
    return {
      provider: p.provider,
      apiKey,
      voice: (p.voice || '').trim() || PROVIDERS[p.provider].defaultVoice,
      model: (p.model || '').trim() || PROVIDERS[p.provider].defaultModel,
      enabled: p.enabled !== false,
    };
  });
  const cfg = { rotation: input.rotation === 'first' ? 'first' : 'round', providers };
  const tmp = VOICE_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  renameSync(tmp, VOICE_FILE);
  return cfg;
}

// What the GUI may show: same shape, but keys are masked.
export function maskedVoiceConfig() {
  const c = loadVoiceConfig();
  return { ...c, providers: c.providers.map((p) => ({ ...p, apiKey: p.apiKey ? `••••${p.apiKey.slice(-4)}` : '', hasKey: !!p.apiKey })) };
}

// Order in which providers are tried for one request: rotation moves the start point each call.
function attemptOrder(usable) {
  if (!usable.length) return [];
  if (loadVoiceConfig().rotation === 'first') return usable;
  const start = rr++ % usable.length;
  return [...usable.slice(start), ...usable.slice(0, start)];
}

// Voices the reel can use. Kokoro is always listed; ElevenLabs lists the voices of the account (needs its key).
const KOKORO_VOICES = [
  { id: 'ef_dora', name: 'Dora · femenina · español' },
  { id: 'em_alex', name: 'Alex · masculina · español' },
  { id: 'em_santa', name: 'Santa · masculina · español' },
];
const EDGE_VOICES = [
  { id: 'es-MX-JorgeNeural', name: 'Jorge · masculina · México' },
  { id: 'es-MX-DaliaNeural', name: 'Dalia · femenina · México' },
  { id: 'es-US-AlonsoNeural', name: 'Alonso · masculina · EE. UU.' },
  { id: 'es-US-PalomaNeural', name: 'Paloma · femenina · EE. UU.' },
  { id: 'es-CO-GonzaloNeural', name: 'Gonzalo · masculina · Colombia' },
  { id: 'es-CO-SalomeNeural', name: 'Salomé · femenina · Colombia' },
  { id: 'es-AR-TomasNeural', name: 'Tomás · masculina · Argentina' },
  { id: 'es-AR-ElenaNeural', name: 'Elena · femenina · Argentina' },
];
// A voice counts as Spanish when ElevenLabs verifies it in Spanish or labels it as Spanish.
function isSpanishVoice(v) {
  return v.labels?.language === 'es' || (v.verified_languages || []).some((l) => l.language === 'es');
}

export async function listVoices() {
  const groups = [{ provider: 'edge', label: PROVIDERS.edge.label, voices: EDGE_VOICES }, { provider: 'kokoro', label: PROVIDERS.kokoro.label, voices: KOKORO_VOICES }];
  // VoiceStudio sólo aparece si está abierto; sus perfiles son las voces que el usuario clonó allí.
  const vs = await vsVoices();
  if (vs.length) groups.push({ provider: 'voicestudio', label: PROVIDERS.voicestudio.label, voices: vs.map((v) => ({ id: v.id, name: `${v.name} · VoiceStudio` })) });
  const el = loadVoiceConfig().providers.find((p) => p.provider === 'elevenlabs' && p.apiKey);
  if (!el) return { groups, error: 'ElevenLabs sin clave: solo aparece la voz local.' };
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': el.apiKey } });
    if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
    const j = await r.json();
    groups.push({
      provider: 'elevenlabs',
      label: PROVIDERS.elevenlabs.label,
      // Only voices that speak Spanish, labelled by gender so the choice is female / male.
      voices: (j.voices || []).filter(isSpanishVoice).map((v) => ({ id: v.voice_id, name: `${v.name.split(' - ')[0]} · ${v.labels?.gender === 'female' ? 'femenina' : 'masculina'} · español` })),
    });
    return { groups };
  } catch (e) {
    return { groups, error: `No pude listar las voces de ElevenLabs: ${e.message}` };
  }
}

// Local voices (Kokoro) need no key, so they stay usable even when voice.json has no row for them.
export function usableProviders() {
  const rows = loadVoiceConfig().providers;
  const missingLocal = Object.entries(PROVIDERS)
    .filter(([k, v]) => v.local && !rows.some((p) => p.provider === k))
    .map(([k, v]) => ({ provider: k, apiKey: '', voice: v.defaultVoice, model: v.defaultModel, enabled: true }));
  // A model left over from another provider (e.g. "rate=+0%" of Microsoft) is not valid for ElevenLabs: use its default.
  const fixModel = (p) => (p.provider === 'elevenlabs' && !/^eleven_/.test(p.model || '') ? { ...p, model: PROVIDERS.elevenlabs.defaultModel } : p);
  return [...rows, ...missingLocal].map(fixModel).filter((p) => p.enabled && PROVIDERS[p.provider] && (PROVIDERS[p.provider].local || PROVIDERS[p.provider].noKey || p.apiKey));
}

// pick = { provider, voice } chooses the voice for this narration; if it fails, the other providers are the fallback,
// unless strict is on: then only the chosen voice is used and a failure stops the narration.
function voiceOrder(pick, strict) {
  const usable = usableProviders();
  if (!usable.length) throw new Error('No hay ninguna voz configurada. Agrega una API en Configuración › Voz.');
  if (!pick?.provider) return attemptOrder(usable);
  // Every key of the chosen provider is tried (several ElevenLabs accounts: the next one when one runs out of credits).
  // A voice in the pick goes to the first key only; the others keep the voice of their own row (voices are per account).
  const same = usable.filter((p) => p.provider === pick.provider);
  if (!same.length) throw new Error(`${PROVIDERS[pick.provider]?.label || pick.provider} no está configurado (falta clave o está desactivado).`);
  const own = same.map((p, i) => (i === 0 ? { ...p, voice: pick.voice || p.voice, model: pick.model || p.model } : p));
  return strict ? own : [...own, ...usable.filter((p) => p.provider !== pick.provider)];
}

// ElevenLabs, when there is a key: the voice the bot's reels must use (each key with the voice of its row).
export function preferredVoice() {
  return usableProviders().some((p) => p.provider === 'elevenlabs') ? { provider: 'elevenlabs' } : null;
}

// Narration of the reel's phrases with the start and end second of each one, so the animation can follow the voice.
// ElevenLabs gives the time of every character in one call; other voices read each phrase apart and are joined
// with a short pause, so their times are exact too.
export async function synthesizeTimed(phrases, outFile, { log = () => {}, pick = null, strict = false, gap = 0.2, lang = 'es' } = {}) {
  // The voice reads numbers and symbols in Spanish words; the timings keep the phrases as they show on screen.
  const shown = phrases.map((p) => String(p || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const { text, spans } = joinSpans(String(lang).startsWith('es') ? shown.map(spokenEs) : shown);
  if (!text) throw new Error('No hay texto que narrar.');
  const errors = [];
  for (const p of voiceOrder(pick, strict)) {
    const label = PROVIDERS[p.provider].label;
    try {
      log(`→ voz: ${label}${p.provider === 'elevenlabs' ? ` (${p.voice})` : ''}`);
      let timings;
      if (p.provider === 'elevenlabs') {
        const t = await elevenTimed({ apiKey: p.apiKey, voice: p.voice, model: p.model, text, lang, spans });
        if (!t.buf.length) throw new Error('respuesta vacía');
        writeFileSync(outFile, t.buf);
        const total = await audioDuration(outFile);
        timings = spans.map((s) => ({ text: s.text, start: t.starts[s.start] ?? null, end: t.ends[s.end - 1] ?? null }));
        if (timings.some((x) => x.start == null || x.end == null)) {
          // No alignment: share the time out by length.
          let c = 0;
          timings = spans.map((s) => { const a = (c / text.length) * total; c = s.end; return { text: s.text, start: a, end: (s.end / text.length) * total }; });
        }
      } else {
        const parts = [];
        for (const [i, s] of spans.entries()) {
          const buf = await PROVIDERS[p.provider].synth({ apiKey: p.apiKey, voice: p.voice, model: p.model, text: s.text });
          if (!buf.length) throw new Error('respuesta vacía');
          const f = `${outFile}.part${i}.mp3`;
          writeFileSync(f, buf);
          parts.push(f);
        }
        const durs = [];
        for (const f of parts) durs.push(await audioDuration(f));
        const inputs = parts.flatMap((f) => ['-i', f]);
        const chain = parts.map((_, i) => `[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=mono,apad=pad_dur=${gap}[a${i}]`).join(';');
        const filter = `${chain};${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[a]`;
        try {
          await runTool('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '[a]', '-c:a', 'libmp3lame', '-b:a', '128k', outFile]);
        } finally { for (const f of parts) rmSync(f, { force: true }); }
        let t = 0;
        timings = spans.map((s, i) => { const x = { text: s.text, start: t, end: t + durs[i] }; t += durs[i] + gap; return x; });
      }
      const seconds = await audioDuration(outFile);
      const r2 = (x) => Math.round(x * 100) / 100;
      return { provider: p.provider, voice: p.voice, file: outFile, text, seconds: r2(seconds), timings: timings.map((x, i) => ({ text: shown[i], start: r2(x.start), end: r2(x.end) })) };
    } catch (e) {
      errors.push(`${label}: ${e.message}`);
      log(`⚠ ${label} falló: ${e.message.slice(0, 220)}${strict ? '' : '. Probando la siguiente.'}`);
    }
  }
  throw new Error(strict ? errors.join(' | ') : `Todas las voces fallaron. ${errors.join(' | ')}`);
}

export async function synthesize(text, outFile, { log = () => {}, pick = null, strict = false, lang = 'es' } = {}) {
  if (String(lang).startsWith('es')) text = spokenEs(text);
  const order = voiceOrder(pick, strict);
  const errors = [];
  for (const p of order) {
    try {
      log(`→ voz: ${PROVIDERS[p.provider].label}`);
      const buf = await PROVIDERS[p.provider].synth({ apiKey: p.apiKey, voice: p.voice, model: p.model, text });
      if (!buf.length) throw new Error('respuesta vacía');
      writeFileSync(outFile, buf);
      return { provider: p.provider, file: outFile };
    } catch (e) {
      errors.push(`${PROVIDERS[p.provider].label}: ${e.message}`);
      log(`⚠ ${PROVIDERS[p.provider].label} falló: ${e.message.slice(0, 220)}. Probando la siguiente.`);
    }
  }
  throw new Error(`Todas las voces fallaron. ${errors.join(' | ')}`);
}

// Narration = hook + guion + CTA, in the order they appear on screen.
export function narrationText(meta) {
  return joinSpoken([meta.hook, ...String(meta.script || '').split(/\n+/), meta.cta]);
}

// Joins phrases with ". " unless a phrase already ends in punctuation (avoids "fijo.." in the voice text).
export function joinSpoken(parts) {
  return joinSpans(parts).text;
}
// Same join, keeping where each phrase sits in the text (character offsets).
export function joinSpans(parts) {
  let text = '';
  const spans = [];
  for (const raw of parts) {
    const p = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!p) continue;
    if (text) text += /[.!?…:;]$/.test(text) ? ' ' : '. ';
    spans.push({ text: p, start: text.length, end: text.length + p.length });
    text += p;
  }
  return { text, spans };
}
