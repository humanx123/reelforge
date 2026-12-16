// 🧬 Clonar tu voz en VoiceStudio desde ReelForge: convierte la muestra (grabada aquí o una toma del proyecto)
// a WAV mono limpio de 5 a 30 s y crea el perfil en VoiceStudio. El audio sólo viaja a localhost.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runStreaming } from './run.mjs';
import { vsCreateProfile, CLONE_MAX_S } from './vstudio.mjs';

// Texto para leer en voz alta: frases variadas con los sonidos del español, unos 15 a 20 s.
export const CLONE_SCRIPT = 'Hola, esta es mi voz para ReelForge. Hoy les cuento por qué el cielo se ve azul, ' +
  'cómo duermen los pulpos y qué pasa en el cerebro cuando aprendemos algo nuevo. ¿Listos? ¡Vamos con la ciencia!';

const extOf = (mime = '') => (/ogg/.test(mime) ? '.ogg' : /wav/.test(mime) ? '.wav' : /mpeg|mp3/.test(mime) ? '.mp3' : /mp4|m4a|aac/.test(mime) ? '.m4a' : '.webm');

// Cualquier audio → WAV 24 kHz mono, sin silencio al inicio, máximo CLONE_MAX_S segundos.
export async function toCloneWav(bytes, mime = '', run = runStreaming) {
  const dir = mkdtempSync(join(tmpdir(), 'rf-clone-'));
  try {
    const src = join(dir, `in${extOf(mime)}`);
    const out = join(dir, 'muestra.wav');
    writeFileSync(src, Buffer.from(bytes));
    const code = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vn', '-ac', '1', '-ar', '24000',
      '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-18:TP=-2', '-t', String(CLONE_MAX_S), '-c:a', 'pcm_s16le', out], {}).catch(() => 1);
    if (code !== 0 || !existsSync(out)) throw new Error('No pude preparar la muestra (¿FFmpeg instalado?).');
    const wav = readFileSync(out);
    return { wav, seconds: Math.max(0, (wav.length - 44) / (24000 * 2)) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function cloneVoice({ name, bytes, mime, refText, language, consent }, deps = {}) {
  if (!consent) throw new Error('Confirma que la voz es tuya o que tienes permiso de su dueño.');
  const { wav, seconds } = await (deps.toWav || toCloneWav)(bytes, mime);
  if (seconds < 5) throw new Error(`La muestra dura ${seconds.toFixed(1)} s: graba al menos 5 s (ideal 10 a 20 s).`);
  const p = await (deps.create || vsCreateProfile)({ name, audio: wav, filename: 'muestra.wav', refText, language });
  return { ...p, seconds: Math.round(seconds * 10) / 10 };
}
