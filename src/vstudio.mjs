// 🎙 Voces de VoiceStudio en esta PC. VoiceStudio corre aparte (localhost:3900) y ReelForge sólo le habla por
// su API local: lista los perfiles de voz que el usuario creó allí y pide audio con uno de ellos.
// Si VoiceStudio no está abierto, nada de esto estorba: la narración sigue con las otras voces.
export const VS_URL = (process.env.VOICESTUDIO_URL || 'http://127.0.0.1:3900').replace(/\/+$/, '');
export const VS_LABEL = 'VoiceStudio (esta PC)';
const PING_MS = 2500;
const SPEAK_MS = 180000;

// La API devuelve la lista de perfiles en distintas formas; se aceptan las habituales.
export function normalizeVoices(j) {
  const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : Array.isArray(j?.voices) ? j.voices : [];
  return list
    .map((v) => {
      const id = String(v?.id ?? v?.voice_id ?? v?.name ?? '').trim();
      const name = String(v?.name ?? v?.label ?? id).trim();
      return id ? { id, name } : null;
    })
    .filter(Boolean);
}

// Perfiles de voz disponibles. Sin VoiceStudio abierto devuelve [] (no es un error para la lista de voces).
export async function vsVoices(base = VS_URL) {
  try {
    const r = await fetch(`${base}/v1/audio/voices`, { signal: AbortSignal.timeout(PING_MS) });
    if (!r.ok) return [];
    return normalizeVoices(await r.json());
  } catch {
    return [];
  }
}

// Audio MP3 de un texto con un perfil de VoiceStudio.
export async function vsSpeak({ voice, model = 'tts-1', text }, base = VS_URL) {
  if (!voice) throw new Error('Elige un perfil de voz de VoiceStudio.');
  let r;
  try {
    r = await fetch(`${base}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, voice, input: text, response_format: 'mp3' }),
      signal: AbortSignal.timeout(SPEAK_MS),
    });
  } catch {
    throw new Error('VoiceStudio no responde. Ábrelo en esta PC.');
  }
  if (!r.ok) throw new Error(`VoiceStudio ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new Error('VoiceStudio devolvió audio vacío.');
  return buf;
}
