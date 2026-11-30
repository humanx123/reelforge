// Human-voice narration through external TTS APIs. Several providers/keys can be configured; they are used in
// rotation, and if one call fails the next one is tried. Config lives in <HOME>/voice.json (local, never sent anywhere
// except to the provider's own API).
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { HOME } from './config.mjs';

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

export const PROVIDERS = {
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
    async synth({ apiKey, voice, model, text }) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: model }),
      });
      if (!r.ok) {
        const body = await r.text();
        if (r.status === 402 || /paid_plan_required/.test(body)) {
          throw new Error('ElevenLabs: el plan gratuito no permite voces de la biblioteca por API. Usa una voz de tu propia cuenta (en Configuración › Voz) o mejora el plan.');
        }
        throw new Error(`ElevenLabs ${r.status}: ${body.slice(0, 160)}`);
      }
      return Buffer.from(await r.arrayBuffer());
    },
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
  { id: 'ef_dora', name: 'Dora · español, femenina' },
  { id: 'em_alex', name: 'Alex · español, masculina' },
  { id: 'em_santa', name: 'Santa · español, masculina' },
];
export async function listVoices() {
  const groups = [{ provider: 'kokoro', label: PROVIDERS.kokoro.label, voices: KOKORO_VOICES }];
  const el = loadVoiceConfig().providers.find((p) => p.provider === 'elevenlabs' && p.apiKey);
  if (!el) return { groups, error: 'ElevenLabs sin clave: solo aparece la voz local.' };
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': el.apiKey } });
    if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
    const j = await r.json();
    groups.push({
      provider: 'elevenlabs',
      label: PROVIDERS.elevenlabs.label,
      voices: (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name + (v.labels?.accent ? ` · ${v.labels.accent}` : '') })),
    });
    return { groups };
  } catch (e) {
    return { groups, error: `No pude listar las voces de ElevenLabs: ${e.message}` };
  }
}

// pick = { provider, voice } chooses the voice for this narration; if it fails, the other providers are the fallback.
export async function synthesize(text, outFile, { log = () => {}, pick = null } = {}) {
  const usable = loadVoiceConfig().providers.filter((p) => p.enabled && PROVIDERS[p.provider] && (PROVIDERS[p.provider].local || p.apiKey));
  if (!usable.length) throw new Error('No hay ninguna voz configurada. Agrega una API en Configuración › Voz.');
  let order;
  if (pick?.provider) {
    const chosen = usable.find((p) => p.provider === pick.provider);
    if (!chosen) throw new Error(`${PROVIDERS[pick.provider]?.label || pick.provider} no está configurado (falta clave o está desactivado).`);
    order = [{ ...chosen, voice: pick.voice || chosen.voice }, ...usable.filter((p) => p !== chosen)];
  } else {
    order = attemptOrder(usable);
  }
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
      log(`⚠ ${PROVIDERS[p.provider].label} falló, probando la siguiente`);
    }
  }
  throw new Error(`Todas las voces fallaron. ${errors.join(' | ')}`);
}

// Narration = hook + guion + CTA, in the order they appear on screen.
export function narrationText(meta) {
  return [meta.hook, meta.script, meta.cta].map((s) => (s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('. ');
}
