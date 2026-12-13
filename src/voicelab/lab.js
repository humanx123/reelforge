// 🎚 Estudio de voz: mide una grabación, la IA decide con las skills qué arreglar y aquí se aplica.
// Este archivo es idéntico en ReelForge Móvil y en ReelForge para Windows. Sólo trabaja con muestras
// (Float32Array, mono): no toca la red ni el disco, y nunca cambia la duración, para que las marcas de
// sincronía con las animaciones sigan valiendo.

export const VOICE_SKILLS = [
  {
    id: 'ingeniero-voz', stage: 'voz', name: 'Ingeniero de voz', icon: '🎚',
    summary: 'La IA lee las mediciones de tu grabación y decide qué limpiar y cuánto, como un técnico de estudio.',
    rules: `- Diagnostica primero y corrige sólo lo que la medición muestra. Una grabación limpia se toca muy poco.
- Resta antes de sumar: quita graves y barro antes de subir claridad o aire. Una voz apagada suele tener demasiado medio-grave, no poco agudo.
- Retumbe (20-80 Hz) → "hp" 80-100. Voz retumbona (80-250 Hz) → "weight" -2 a -4. Apagada, como detrás de cartón (250-600 Hz) → "mud" -2 a -4.
- Palabras poco claras (2-5 kHz bajo) → "presence" +1 a +3. Dura o chillona → "presence" -1 a -3. Opaca y con poco ruido → "air" +1 a +3.
- Eses que escupen (silbido alto) → "deess" 0.4 a 0.8. Si subes presencia o aire, sube también un poco "deess".
- Ruido: relación voz/ruido de más de 45 dB → "denoise" 0 a 12; de 30 a 45 → 15 a 25; de 18 a 30 → 25 a 40; menos de 18 → 40 a 70.
- Frases con volumen desigual → "even" más alto. Nunca arregles el volumen con ecualización.`,
  },
  {
    id: 'voz-redes', stage: 'voz', name: 'Voz para redes', icon: '📢',
    summary: 'Volumen y claridad para que se entienda en la bocina de un celular y encima de la música.',
    rules: `- El destino es la bocina de un teléfono, con música suave debajo: la palabra se entiende a la primera.
- Volumen final "lufs" entre -16 y -14. Más fuerte sólo aplasta la voz, porque las redes la vuelven a bajar.
- "even" entre 0.4 y 0.7: ritmo parejo, sin bombeo.
- No subas graves buscando «voz de radio»: un celular no los reproduce y ensucian la mezcla.`,
  },
  {
    id: 'voz-natural', stage: 'voz', name: 'Voz natural', icon: '🌿',
    summary: 'Límites para que sigas sonando a ti: sin voz metálica, sin pausas muertas ni efectos exagerados.',
    rules: `- Debe seguir sonando a la misma persona en el mismo día. Ante la duda, menos.
- Nunca más de 3 ajustes de tono a la vez y ninguno pasa de 4 dB.
- Un poco de ruido de fondo es mejor que una voz metálica: no uses "denoise" de más de 40 si la relación voz/ruido es mayor de 20 dB.
- "gate" máximo 0.5: las respiraciones se oyen bajitas, no desaparecen. "warm" máximo 0.4.`,
  },
];

const db = (x) => 10 * Math.log10(Math.max(x, 1e-12));
const lin = (d) => 10 ** (d / 20);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r1 = (x) => Math.round(x * 10) / 10;
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))];

// ── filters (RBJ cookbook) ──
function coef(type, f, rate, gain = 0, q = 0.707) {
  const w = (2 * Math.PI * Math.min(f, rate * 0.45)) / rate, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = 10 ** (gain / 40);
  let b, a;
  if (type === 'hp') { b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]; a = [1 + al, -2 * c, 1 - al]; }
  else if (type === 'bp') { b = [al, 0, -al]; a = [1 + al, -2 * c, 1 - al]; }
  else if (type === 'peak') { b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A]; }
  else {
    const k = 2 * Math.sqrt(A) * al; // high shelf
    b = [A * (A + 1 + (A - 1) * c + k), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - k)];
    a = [A + 1 - (A - 1) * c + k, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - k];
  }
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
}
function filter(x, [b0, b1, b2, a1, a2], out = new Float32Array(x.length)) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y; out[i] = y;
  }
  return out;
}

// ── measuring ──
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

const BANDS = { rumble: [20, 80], weight: [80, 250], mud: [250, 600], middle: [600, 2000], presence: [2000, 5000], edge: [5000, 10000], air: [10000, 16000] };

// Integrated loudness (ITU-R BS.1770, mono).
export function loudness(x, rate) {
  const y = filter(filter(x, coef('shelf', 1500, rate, 4)), coef('hp', 38, rate, 0, 0.5));
  const n = Math.round(rate * 0.4), hop = Math.round(rate * 0.1), e = [];
  for (let i = 0; i + n <= y.length; i += hop) { let s = 0; for (let k = i; k < i + n; k++) s += y[k] * y[k]; e.push(s / n); }
  if (!e.length) { let s = 0; for (const v of y) s += v * v; e.push(s / Math.max(1, y.length)); }
  const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  const g1 = e.filter((v) => db(v) - 0.691 > -70);
  if (!g1.length) return -70;
  const rel = db(mean(g1)) - 10;
  return db(mean(g1.filter((v) => db(v) > rel))) - 0.691;
}

function frames(x, rate, ms = 20) {
  const n = Math.round((rate * ms) / 1000), out = new Float32Array(Math.max(1, Math.floor(x.length / n)));
  for (let i = 0; i < out.length; i++) { let s = 0; const a = i * n, b = Math.min(x.length, a + n); for (let k = a; k < b; k++) s += x[k] * x[k]; out[i] = db(s / n); }
  return out;
}

export function measure(x, rate) {
  let peak = 0, clip = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; if (v > 0.985) clip++; }
  const lv = frames(filter(x, coef('hp', 80, rate)), rate), sorted = Float32Array.from(lv).sort();
  const noise = Math.max(-90, pct(sorted, 0.08)), top = pct(sorted, 0.92);
  const gate = Math.max(noise + (top - noise) * 0.45, top - 28);
  const voiced = lv.filter((v) => v > gate).sort();
  const speech = voiced.length ? pct(voiced, 0.5) : top;

  // Average spectrum of the parts with voice, as level of each band against the whole voice.
  const N = 2048, win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const sum = Object.fromEntries(Object.keys(BANDS).map((k) => [k, 0]));
  let total = 0; const hiss = [];
  const fl = Math.round(rate * 0.02), step = Math.max(N, Math.floor(x.length / 900));
  for (let i = 0; i + N < x.length; i += step) {
    if (lv[Math.floor((i + N / 2) / fl)] <= gate) continue;
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let k = 0; k < N; k++) re[k] = x[i + k] * win[k];
    fft(re, im);
    const f = {}; let t = 0;
    for (const [name, [a, b]] of Object.entries(BANDS)) {
      let s = 0; for (let k = Math.ceil((a * N) / rate); k < Math.min(N / 2, (b * N) / rate); k++) s += re[k] * re[k] + im[k] * im[k];
      f[name] = s; sum[name] += s; if (name !== 'rumble') t += s;
    }
    total += t; hiss.push(f.edge / (t || 1));
  }
  const bands = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, r1(db(v / (total || 1)))]));
  hiss.sort((a, b) => a - b);

  // How uneven the volume is from one second to the next, counting only voice.
  const secs = [];
  for (let i = 0; i + 50 <= lv.length; i += 25) { const s = lv.slice(i, i + 50).filter((v) => v > gate); if (s.length > 12) secs.push(s.reduce((a, b) => a + b, 0) / s.length); }
  secs.sort((a, b) => a - b);

  // Room echo, estimated from how fast the sound dies after each word. Needs a quiet background to be read.
  const falls = [];
  for (let i = 1; i + 12 < lv.length; i++) {
    if (lv[i] > gate + 4 && lv[i] >= lv[i - 1] && lv[i] - lv[i + 1] > 0.6) {
      let k = i; while (k + 1 < lv.length && lv[k + 1] < lv[k] && lv[k + 1] > noise + 6) k++;
      if (lv[i] - lv[k] > 15) falls.push((60 * (k - i) * 0.02) / (lv[i] - lv[k]));
    }
  }
  falls.sort((a, b) => a - b);
  const snr = speech - noise;
  return {
    seconds: r1(x.length / rate), lufs: r1(loudness(x, rate)), peak: r1(20 * Math.log10(Math.max(peak, 1e-6))), clipped: Math.round((clip / Math.max(1, x.length)) * 1e6) / 1e4,
    noise: r1(noise), speech: r1(speech), snr: r1(snr), bands, hiss: r1(db(hiss.length ? pct(hiss, 0.95) : 0)),
    uneven: secs.length > 2 ? r1(pct(secs, 0.9) - pct(secs, 0.1)) : 0, echo: snr > 22 && falls.length >= 4 ? Math.round(pct(falls, 0.5) * 100) / 100 : null,
  };
}

// ── deciding ──
const LIMITS = { denoise: [0, 70], hp: [50, 130], weight: [-5, 2], mud: [-5, 2], presence: [-4, 4], air: [-3, 4], deess: [0, 1], even: [0, 1], gate: [0, 0.7], warm: [0, 0.5], lufs: [-18, -13] };

// The same criteria as the skills, without AI: the safety net when there is no server, and the starting point for it.
export function rulesPlan(m) {
  const b = m.bands, p = { denoise: 0, hp: 75, weight: 0, mud: 0, presence: 0, air: 0, deess: 0.2, even: 0.45, gate: 0.2, warm: 0.1, lufs: -15 }, why = [];
  if (m.snr < 45) { p.denoise = m.snr < 18 ? 50 : m.snr < 30 ? 32 : 20; why.push(m.snr < 30 ? 'Se oye ruido de fondo detrás de la voz: lo quito.' : 'Hay un poco de ruido de fondo: lo bajo.'); }
  if (b.rumble > -14) { p.hp = 95; why.push('Hay retumbe grave (golpes, aire o tráfico): lo corto.'); }
  if (b.weight > -2.5) { p.weight = -2.5; why.push('La voz retumba en los graves: la aligero.'); }
  if (b.mud > -3) { p.mud = -2.5; why.push('Suena apagada, como tras un cartón: limpio los medios graves.'); }
  if (b.presence < -17) { p.presence = 2.5; why.push('A las consonantes les falta claridad: la subo.'); } else if (b.presence > -6) { p.presence = -2; why.push('Suena un poco dura: la suavizo.'); }
  if (b.air < -32 && m.snr > 25) p.air = 1.5;
  if (m.hiss > -4) { p.deess = 0.6; why.push('Las eses silban: las suavizo.'); }
  if (m.uneven > 5) { p.even = 0.65; why.push('Unas frases suenan más fuerte que otras: las emparejo.'); }
  if (Math.abs(m.lufs - p.lufs) > 1.5) why.push(m.lufs < p.lufs ? 'Está bajita para redes: subo el volumen.' : 'Está demasiado fuerte: la bajo para que no se aplaste.');
  return { ...p, why: why.length ? why : ['La grabación ya está bien: sólo ajusto el volumen para redes.'] };
}

export function normalizePlan(j, base) {
  const out = { ...base };
  for (const [k, [a, b]] of Object.entries(LIMITS)) { const v = j?.[k]; const n = typeof v === 'string' && v.trim() ? Number(v) : v; if (typeof n === 'number' && Number.isFinite(n)) out[k] = clamp(n, a, b); }
  const why = (Array.isArray(j?.why) ? j.why : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 160)).slice(0, 5);
  if (why.length) out.why = why;
  return out;
}

const rowsOf = (m) => `- Duración: ${m.seconds} s. Volumen: ${m.lufs} LUFS. Pico: ${m.peak} dB${m.clipped > 0.01 ? ` (saturada en el ${m.clipped} % de las muestras)` : ''}.
- Relación voz/ruido: ${m.snr} dB (ruido de fondo a ${m.noise} dB).
- Nivel de cada banda respecto a la voz completa, en dB: retumbe 20-80 Hz ${m.bands.rumble}; cuerpo 80-250 ${m.bands.weight}; barro 250-600 ${m.bands.mud}; medios 600-2000 ${m.bands.middle}; presencia 2-5 kHz ${m.bands.presence}; filo 5-10 kHz ${m.bands.edge}; aire 10-16 kHz ${m.bands.air}.
- Silbido de las eses: ${m.hiss} dB (normal: menos de -5). Diferencia de volumen entre frases: ${m.uneven} dB (normal: menos de 5).
- Eco de la habitación: ${m.echo == null ? 'no se pudo medir' : `${m.echo} s (seco: menos de 0.35)`}.`;
const KEYS = `{"denoise":0-70,"hp":50-130,"weight":-5 a 2,"mud":-5 a 2,"presence":-4 a 4,"air":-3 a 4,"deess":0-1,"even":0-1,"gate":0-0.7,"warm":0-0.5,"lufs":-18 a -13,"why":["razón corta 1","razón corta 2"]}`;
const numbers = ({ why, ...p }) => JSON.stringify(p);

export const skillText = (skills) => skills.map((s) => `[${s.name}]\n${s.rules}`).join('\n\n');

export function planPrompt(m, base, skills, { text = '' } = {}) {
  return `Eres el ingeniero de sonido de un canal de videos cortos. Alguien grabó su voz con un celular o un micrófono casero y tú decides cómo arreglarla y darle calidad de estudio. No oyes el audio: lees sus mediciones.

Skills activas:
${skillText(skills)}

Mediciones de la grabación:
${rowsOf(m)}
${text ? `\nLo que dice (para saber el tono; no lo cambies): «${text.slice(0, 500)}»\n` : ''}
Qué hace cada ajuste: denoise = dB máximos de ruido que quita la IA DeepFilterNet3 (0 = no tocar); hp = corte de graves en Hz; weight, mud, presence, air = dB en esa banda; deess = suavizar eses; even = emparejar el volumen; gate = bajar las pausas; warm = calidez; lufs = volumen final.
Punto de partida calculado con reglas fijas: ${numbers(base)}
Mejóralo con tu criterio para ESTA grabación.

Responde sólo con un objeto JSON de esta forma:
${KEYS}
"why": de 2 a 4 frases cortas en español sencillo, dirigidas a quien grabó, que digan qué oíste mal y qué haces. Sin tecnicismos ni cifras.`;
}

export function reviewPrompt(before, after, plan, skills) {
  return `Eres el ingeniero de sonido. Ya procesaste una voz y ahora revisas tu propio trabajo con las mediciones de antes y después.

Skills activas:
${skillText(skills)}

Antes:
${rowsOf(before)}

Después:
${rowsOf(after)}

Ajustes que usaste: ${numbers(plan)}

Si el resultado ya es bueno, responde {"ok":true}. Si algo quedó corto o exagerado (sigue habiendo ruido, quedó opaca, chillona, muy desigual o demasiado procesada), responde con los ajustes corregidos, que se aplican de nuevo sobre la grabación ORIGINAL:
${KEYS}
Responde sólo con JSON.`;
}

// ── applying ──
const follower = (rate, ms) => Math.exp(-1 / ((rate * ms) / 1000));

function deess(x, rate, amount) {
  if (amount <= 0) return x;
  const s = filter(x, coef('bp', 7000, rate, 0, 0.9)), out = new Float32Array(x.length);
  const at = follower(rate, 1), re = follower(rate, 60);
  let es = 0, ev = 0;
  const limit = lin(-7 - amount * 9); // how loud the hiss may be against the voice around it
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(s[i]), v = Math.abs(x[i]);
    es = a > es ? at * es + (1 - at) * a : re * es + (1 - re) * a;
    ev = v > ev ? at * ev + (1 - at) * v : re * ev + (1 - re) * v;
    const ratio = es / (ev + 1e-6);
    const g = ratio > limit && ev > 1e-3 ? Math.max(1 - 0.75 * amount, limit / ratio) : 1;
    out[i] = x[i] - s[i] * (1 - g);
  }
  return out;
}

// Slow rider: brings each phrase to the level of the strong ones, then a soft compressor for the peaks.
function level(x, rate, even) {
  if (even <= 0) return x;
  const n = Math.round(rate * 0.02), lv = frames(x, rate), sorted = Float32Array.from(lv).sort();
  const noise = pct(sorted, 0.08), top = pct(sorted, 0.92), gate = Math.max(noise + (top - noise) * 0.45, top - 26);
  const loud = new Float32Array(lv.length); let cur = null;
  for (let i = 0; i < lv.length; i++) {
    let s = 0, c = 0; for (let k = Math.max(0, i - 25); k < Math.min(lv.length, i + 25); k++) if (lv[k] > gate) { s += lv[k]; c++; }
    loud[i] = c > 5 ? s / c : NaN;
  }
  const good = loud.filter((v) => v === v).sort(); if (!good.length) return x;
  const target = pct(good, 0.75), max = 8 * even;
  const gains = new Float32Array(lv.length);
  for (let i = 0; i < lv.length; i++) { if (loud[i] === loud[i]) cur = clamp((target - loud[i]) * even * 1.2, -max, max); gains[i] = cur ?? 0; }
  for (let pass = 0; pass < 2; pass++) { const c = Float32Array.from(gains); for (let i = 0; i < c.length; i++) { let s = 0, k0 = Math.max(0, i - 10), k1 = Math.min(c.length, i + 11); for (let k = k0; k < k1; k++) s += c[k]; gains[i] = s / (k1 - k0); } }
  const out = new Float32Array(x.length), at = follower(rate, 4), re = follower(rate, 130), thr = target + 2, slope = 1 - 1 / (1 + 2.2 * even), knee = 8;
  let env = 1e-6;
  for (let i = 0; i < x.length; i++) {
    const f = i / n - 0.5, a = clamp(Math.floor(f), 0, gains.length - 1), b = Math.min(gains.length - 1, a + 1), t = clamp(f - a, 0, 1);
    const v = x[i] * lin(gains[a] * (1 - t) + gains[b] * t), p = v * v;
    env = p > env ? at * env + (1 - at) * p : re * env + (1 - re) * p;
    const over = db(env) - thr, o = over <= -knee / 2 ? 0 : over >= knee / 2 ? over : (over + knee / 2) ** 2 / (2 * knee);
    out[i] = v * lin(-o * slope);
  }
  return out;
}

function expander(x, rate, amount) {
  if (amount <= 0) return x;
  const lv = frames(x, rate, 10), sorted = Float32Array.from(lv).sort(), top = pct(sorted, 0.92), n = Math.round(rate * 0.01);
  const thr = top - 34 + amount * 6, floor = -18 * amount, out = new Float32Array(x.length);
  // Open 60 ms before the voice and close 160 ms after it, so no consonant is eaten.
  const open = Array.from(lv, (_, i) => { for (let k = Math.max(0, i - 16); k <= Math.min(lv.length - 1, i + 6); k++) if (lv[k] > thr) return 1; return 0; });
  const at = follower(rate, 12), re = follower(rate, 90); let g = 1;
  for (let i = 0; i < x.length; i++) { const t = open[Math.min(open.length - 1, Math.floor(i / n))] ? 1 : lin(floor); const k = t > g ? at : re; g = k * g + (1 - k) * t; out[i] = x[i] * g; }
  return out;
}

// Look-ahead limiter: nothing goes over the ceiling and the peaks are turned down before they arrive.
function limiter(x, rate, ceiling = -1.5) {
  const c = lin(ceiling), look = Math.round(rate * 0.003), out = new Float32Array(x.length), need = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); need[i] = a > c ? c / a : 1; }
  const dq = []; let head = 0, sum = 0, env = 1; const rel = follower(rate, 80), hist = new Float32Array(look).fill(1); sum = look;
  for (let i = 0; i < x.length + look; i++) {
    const v = i < x.length ? need[i] : 1;
    while (dq.length > head && dq[dq.length - 1][1] >= v) dq.pop();
    dq.push([i, v]); while (dq[head][0] < i - look) head++;
    if (head > 4096) { dq.splice(0, head); head = 0; }
    const m = dq[head][1];
    env = m < env ? m : rel * env + (1 - rel) * m;
    const h = i % look; sum += env - hist[h]; hist[h] = env;
    if (i >= look) out[i - look] = clamp(x[i - look] * Math.min(sum / look, 1), -c, c);
  }
  return out;
}

// Everything after the noise removal. Same length in and out.
export function master(x, rate, p) {
  let y = filter(x, coef('hp', p.hp, rate));
  const eq = [['weight', 'peak', 170, 0.8], ['mud', 'peak', 350, 0.9], ['presence', 'peak', 3200, 0.8], ['air', 'shelf', 9500, 0.7]];
  for (const [k, type, f, q] of eq) if (Math.abs(p[k]) >= 0.25) y = filter(y, coef(type, f, rate, p[k], q));
  y = deess(y, rate, p.deess);
  y = level(y, rate, p.even);
  y = expander(y, rate, p.gate);
  for (let pass = 0; pass < 2; pass++) {
    const g = lin(clamp(p.lufs - loudness(y, rate), -24, pass ? 4 : 30));
    for (let i = 0; i < y.length; i++) y[i] *= g;
    if (!pass && p.warm > 0) { const k = 1 + p.warm * 1.5, n = Math.tanh(k * 0.5) / 0.5; for (let i = 0; i < y.length; i++) y[i] = y[i] * 0.4 + (0.6 * Math.tanh(k * y[i])) / n; }
    y = limiter(y, rate);
  }
  return y;
}

// What the person gets to see: before → after, in plain words.
export function report(a, b) {
  const rows = [];
  const word = (s) => (s > 45 ? 'limpio' : s > 30 ? 'leve' : s > 18 ? 'se nota' : 'fuerte');
  rows.push(['Ruido de fondo', `${word(a.snr)} (${Math.round(a.snr)} dB bajo la voz)`, `${word(b.snr)} (${Math.round(b.snr)} dB)`]);
  rows.push(['Volumen', `${a.lufs} LUFS`, `${b.lufs} LUFS`]);
  rows.push(['Diferencia entre frases', `${a.uneven} dB`, `${b.uneven} dB`]);
  return rows;
}
export function cautions(m) {
  const w = [];
  if (m.clipped > 0.02) w.push('La grabación está saturada (muy cerca o muy fuerte). Eso no se recupera del todo: si puedes, graba otra toma un poco más lejos del micrófono.');
  if (m.echo != null && m.echo > 0.6) w.push('Se nota eco de la habitación. «ElevenLabs · aislar voz» lo quita mejor; o graba cerca de ropa, cortinas o dentro del auto.');
  if (m.snr < 10) w.push('El ruido está casi tan fuerte como la voz: escucha bien el resultado, puede sonar procesado.');
  return w;
}

// The whole job. `ask(prompt)` → parsed JSON from the AI (or null to work only with the rules).
// `denoise(samples, rate, dB)` → samples of the same length. `clean` true = another engine already removed the noise.
export async function studio(x, rate, { ask, denoise, skills = VOICE_SKILLS, text = '', review = true, clean = false, log = () => {}, before } = {}) {
  log('Midiendo tu grabación…');
  const start = before || measure(x, rate);
  const m = clean ? measure(x, rate) : start;
  let plan = rulesPlan(m), ai = false, note = '';
  if (clean) plan.denoise = 0;
  const fix = (p) => (clean ? { ...p, denoise: 0 } : p);
  if (ask && skills.length) {
    log('La IA decide los arreglos con tus skills…');
    try { plan = fix(normalizePlan(await ask(planPrompt(m, plan, skills, { text })), plan)); ai = true; } catch (e) { note = e.message; }
  }
  const cache = new Map();
  const run = async (p) => {
    const k = Math.round(p.denoise);
    if (k >= 3 && denoise && !cache.has(k)) { log('Quitando el ruido con DeepFilterNet3…'); cache.clear(); cache.set(k, await denoise(x, rate, k)); }
    log('Dando claridad y volumen…');
    const y = master(k >= 3 && denoise ? cache.get(k) : x, rate, p);
    return { y, m: measure(y, rate) };
  };
  let out = await run(plan), reviewed = false;
  if (ai && review) {
    log('La IA revisa el resultado…');
    try {
      const j = await ask(reviewPrompt(m, out.m, plan, skills));
      reviewed = true;
      if (j && j.ok !== true) {
        const p2 = fix(normalizePlan({ ...j, why: undefined }, plan));
        if (numbers(p2) !== numbers(plan)) { out = await run(p2); plan = p2; }
      }
    } catch { /* the first version is already good */ }
  }
  return { samples: out.y, plan, ai, reviewed, note, before: start, after: out.m, rows: report(start, out.m), warnings: cautions(start), skills: ai ? skills.map((s) => s.name) : [] };
}
