// Original soundtrack for a reel, made here from oscillators and noise: a calm music bed that drops under the voice,
// and sound effects on the animation's beats (a whoosh into every scene, a pop when it lands, ticks on numbers,
// an impact on the hook and a bell on the call to action). Nothing is sampled, so there is nothing to license.
import { writeFileSync } from 'node:fs';

export const RATE = 44100;

// Small deterministic random generator, so the same reel always gets the same music.
function rng(seed) {
  let s = 2166136261;
  for (const c of String(seed)) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  return () => { s = Math.imul(s ^ (s >>> 15), 2246822507); s = Math.imul(s ^ (s >>> 13), 3266489909); s ^= s >>> 16; return (s >>> 0) / 4294967296; };
}

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Moods: a key and a four-chord loop (semitones from the root, each chord as a list of chord tones).
const MOODS = {
  curious: { scale: 'major', chords: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]] },   // Imaj7 vi IV V
  wonder: { scale: 'lydian', chords: [[0, 4, 7, 14], [2, 6, 9, 14], [9, 12, 16, 19], [7, 11, 14, 19]] },    // I II vi V
  serious: { scale: 'minor', chords: [[0, 3, 7, 10], [8, 12, 15, 19], [3, 7, 10, 14], [10, 14, 17, 21]] },  // i VI III VII
};
const ROOTS = [57, 60, 62, 65, 55]; // A3 C4 D4 F4 G3

// Words that make a reel sound serious (illness, risk) or full of wonder (space, discovery); the rest are curious.
export function moodFor(text = '') {
  const t = text.toLowerCase();
  if (/(c[aá]ncer|demencia|muerte|muri|riesgo|enfermedad|virus|contagi|t[oó]xic|pl[aá]stico|contamin|alzheimer|infecci)/.test(t)) return 'serious';
  if (/(universo|galaxia|estrella|espacio|planeta|asteroide|cosmos|energ[ií]a oscura|[oó]rbita|luz|descubr)/.test(t)) return 'wonder';
  return 'curious';
}

class Track {
  constructor(seconds) { this.n = Math.ceil(seconds * RATE); this.l = new Float32Array(this.n); this.r = new Float32Array(this.n); }
  add(at, samples, gain = 1, pan = 0) {
    const i0 = Math.round(at * RATE);
    const gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
    for (let i = 0; i < samples.length; i++) {
      const j = i0 + i;
      if (j < 0 || j >= this.n) continue;
      this.l[j] += samples[i] * gl; this.r[j] += samples[i] * gr;
    }
  }
}

// ── sound effects ──
function whoosh(rand, len = 0.5) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const cut = 0.02 + 0.25 * Math.sin(Math.PI * x) ** 2; // filter opens and closes: the air passing by
    lp += cut * ((rand() * 2 - 1) - lp); lp2 += cut * (lp - lp2);
    out[i] = (lp - lp2) * 3.2 * Math.sin(Math.PI * x) ** 1.5;
  }
  return out;
}
function pop(f0 = 320, f1 = 980, len = 0.14) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, f = f0 + (f1 - f0) * Math.min(1, t / 0.05);
    ph += 2 * Math.PI * f / RATE;
    out[i] = Math.sin(ph) * Math.exp(-t * 30) * Math.min(1, i / 40);
  }
  return out;
}
function tick(f = 2400, len = 0.03) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / RATE; out[i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 180); }
  return out;
}
function impact(rand, len = 1.1) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  let ph = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, f = 34 + 60 * Math.exp(-t * 9);
    ph += 2 * Math.PI * f / RATE;
    lp += 0.08 * ((rand() * 2 - 1) - lp);
    out[i] = Math.sin(ph) * Math.exp(-t * 3.2) * 0.9 + lp * Math.exp(-t * 14) * 1.4;
  }
  return out;
}
function bell(base = 1046.5, len = 1.6) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  const partials = [[1, 1, 2.2], [2.01, 0.45, 3.5], [2.76, 0.3, 4.5], [4.07, 0.15, 6]];
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let s = 0;
    for (const [m, a, d] of partials) s += a * Math.sin(2 * Math.PI * base * m * t) * Math.exp(-t * d);
    out[i] = s * 0.5 * Math.min(1, i / 60);
  }
  return out;
}
function riser(rand, len = 1.2) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  let lp = 0, ph = 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    lp += (0.01 + 0.2 * x * x) * ((rand() * 2 - 1) - lp);
    ph += 2 * Math.PI * (200 + 600 * x * x) / RATE;
    out[i] = (lp * 1.6 + Math.sin(ph) * 0.12) * x * x;
  }
  return out;
}

// ── music ──
function pluck(f, len, bright = 0.35) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE, env = Math.exp(-t * 4.5) * Math.min(1, i / 120);
    out[i] = env * (Math.sin(2 * Math.PI * f * t) + bright * Math.exp(-t * 9) * Math.sin(4 * Math.PI * f * t) + 0.12 * Math.sin(6 * Math.PI * f * t));
  }
  return out;
}
function pad(freqs, len, attack = 1.2) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / attack) * Math.min(1, (len - t) / attack);
    let s = 0;
    for (const f of freqs) s += Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.004 * t + 1) * 0.7 + 0.15 * Math.sin(4 * Math.PI * f * t);
    out[i] = s * env / freqs.length;
  }
  return out;
}
function bass(f, len) {
  const n = Math.round(len * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE, env = Math.min(1, t / 0.08) * Math.min(1, (len - t) / 0.3);
    out[i] = (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * env;
  }
  return out;
}

function music(seconds, rand, mood) {
  const m = MOODS[mood] || MOODS.curious;
  const root = ROOTS[Math.floor(rand() * ROOTS.length)] - (mood === 'serious' ? 3 : 0);
  const bar = mood === 'serious' ? 4.4 : 4; // calm tempo: 60 / 0.5 s per beat
  const beat = bar / 8;
  const tr = new Track(seconds + 2);
  const pattern = [0, 1, 2, 3, 2, 1, 3, 2].map((k) => (rand() < 0.25 ? (k + 1) % 4 : k));
  for (let b = 0, t = 0; t < seconds + bar; b++, t += bar) {
    const ch = m.chords[b % m.chords.length];
    tr.add(t, pad(ch.map((s) => hz(root + s - 12)), bar + 1.2), 0.16, 0);
    tr.add(t, bass(hz(root + ch[0] - 24), bar), 0.22, 0);
    for (let k = 0; k < 8; k++) {
      if (rand() < 0.18) continue; // leave some air
      const note = root + ch[pattern[k] % ch.length] + 12;
      tr.add(t + k * beat, pluck(hz(note), 1.2), 0.09, k % 2 ? 0.35 : -0.35);
    }
  }
  // Soft echo for space.
  const d = Math.round(0.375 * RATE);
  for (let i = d; i < tr.n; i++) { tr.l[i] += tr.r[i - d] * 0.28; tr.r[i] += tr.l[i - d] * 0.28; }
  return tr;
}

// Music level over time: lower while the voice speaks, back up in the pauses.
function duckCurve(seconds, timings, low = 0.45) {
  const n = Math.ceil(seconds * RATE), g = new Float32Array(n).fill(1);
  for (const s of timings || []) {
    const a = Math.max(0, Math.round((s.start - 0.1) * RATE)), b = Math.min(n, Math.round((s.end + 0.15) * RATE));
    for (let i = a; i < b; i++) g[i] = low;
  }
  // Smooth the steps (~120 ms).
  const k = 1 - Math.exp(-1 / (0.12 * RATE));
  let v = g[0];
  for (let i = 0; i < n; i++) { v += k * (g[i] - v); g[i] = v; }
  return g;
}

// Where the sound effects go, from the narration's phrase times. Pure, so it can be tested.
export function cuePlan(timings = [], seconds = 30) {
  const cues = [{ type: 'impact', at: 0 }];
  timings.forEach((s, i) => {
    if (i > 0) cues.push({ type: 'whoosh', at: Math.max(0, s.start - 0.3) });
    cues.push({ type: 'pop', at: s.start + 0.25, i });
    if (/\d/.test(s.text)) for (let k = 0; k < 5; k++) cues.push({ type: 'tick', at: s.start + 0.5 + k * 0.09 });
    if (i === timings.length - 1 && /suscr[ií]bete/i.test(s.text)) {
      cues.push({ type: 'riser', at: Math.max(0, s.start - 1.2) });
      cues.push({ type: 'bell', at: s.start + 0.6 });
    }
  });
  return cues.filter((c) => c.at < seconds);
}

// Builds the whole soundtrack (music + effects) as a 44.1 kHz stereo WAV.
export function buildSoundtrack(file, { seconds, timings = [], seed = 'reel', mood = 'curious', musicLevel = 0.5, sfxLevel = 0.55 } = {}) {
  const rand = rng(seed);
  const mus = music(seconds, rand, mood);
  const duck = duckCurve(seconds, timings);
  const out = new Track(seconds);
  const fadeIn = 0.8 * RATE, fadeOut = 2 * RATE;
  for (let i = 0; i < out.n; i++) {
    const f = Math.min(1, i / fadeIn, (out.n - i) / fadeOut);
    out.l[i] = mus.l[i] * duck[i] * f * musicLevel;
    out.r[i] = mus.r[i] * duck[i] * f * musicLevel;
  }
  const pops = [[320, 980], [260, 760], [420, 1200]];
  for (const c of cuePlan(timings, seconds)) {
    const g = sfxLevel;
    if (c.type === 'impact') out.add(c.at, impact(rand), g * 0.9);
    if (c.type === 'whoosh') out.add(c.at, whoosh(rand), g * 0.7, rand() * 0.8 - 0.4);
    if (c.type === 'pop') { const [a, b] = pops[c.i % pops.length]; out.add(c.at, pop(a, b), g * 0.45, 0); }
    if (c.type === 'tick') out.add(c.at, tick(2200 + rand() * 600), g * 0.22, rand() * 0.6 - 0.3);
    if (c.type === 'riser') out.add(c.at, riser(rand), g * 0.35);
    if (c.type === 'bell') out.add(c.at, bell(), g * 0.5);
  }
  writeWav(file, out.l, out.r);
  return file;
}

function writeWav(file, l, r) {
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  const k = peak > 0.95 ? 0.95 / peak : 1;
  const data = Buffer.alloc(l.length * 4);
  for (let i = 0; i < l.length; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l[i] * k)) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r[i] * k)) * 32767), i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([h, data]));
}
