// 🧹 DeepFilterNet3 (Hendrik Schröter, MIT / Apache-2.0) compilado a WebAssembly: quita el ruido de una voz con
// una red neuronal, dentro del propio aparato. Es el mismo modelo de la skill voice-enhance. Trabaja a 48 kHz.
// Este archivo es idéntico en ReelForge Móvil y en ReelForge para Windows.
import { initSync, df_create, df_get_frame_length, df_process_frame } from './df.js';

export const RATE = 48000;
const DELAY = 1440; // the network answers 30 ms late: 10 ms of window and 20 ms of look-ahead
let ready = false;

// `load()` → { wasm, model } as bytes. Asked only the first time.
let files = null;
export function denoiser(load, onProgress = () => {}) {
  return async (x, rate, dB) => {
    if (rate !== RATE) throw new Error('DeepFilterNet3 trabaja a 48 kHz.');
    if (!files) files = await load();
    if (!ready) { initSync(files.wasm); ready = true; }
    const st = df_create(files.model, dB);
    const n = df_get_frame_length(st), out = new Float32Array(x.length), frame = new Float32Array(n);
    const total = x.length + DELAY;
    for (let i = 0, k = 0; i < total; i += n, k++) {
      frame.fill(0);
      if (i < x.length) frame.set(x.subarray(i, Math.min(x.length, i + n)));
      const y = df_process_frame(st, frame);
      for (let j = 0; j < n; j++) { const t = i + j - DELAY; if (t >= 0 && t < out.length) out[t] = y[j]; }
      if (k % 200 === 0) onProgress(Math.min(1, i / total));
    }
    return out;
  };
}

// Reparte una grabación larga entre varios hilos. Cada tramo arranca 1 s antes, para que la red ya esté escuchando,
// y se funde 50 ms con el anterior. `run(i, samples)` limpia un tramo en su hilo.
const WARM = RATE, FADE = 2400, MIN = 6 * RATE;
export async function spread(x, threads, run) {
  const n = Math.max(1, Math.min(threads, Math.floor(x.length / MIN)));
  if (n === 1) return run(0, x);
  const cut = (i) => Math.round((x.length * i) / n);
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => run(i, x.slice(Math.max(0, cut(i) - WARM), cut(i + 1)))));
  const out = new Float32Array(x.length);
  parts.forEach((p, i) => {
    const from = Math.max(0, cut(i) - WARM), start = i ? cut(i) - FADE : 0;
    for (let t = start; t < cut(i + 1); t++) {
      const w = i && t < cut(i) ? (t - start) / FADE : 1;
      out[t] = out[t] * (1 - w) + p[t - from] * w;
    }
  });
  return out;
}
