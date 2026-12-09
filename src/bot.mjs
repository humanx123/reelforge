// The bot: comes up with a reel, builds it, checks it and publishes it as a YouTube Short (and Reel, if chosen).
// This file holds what can be tested without Electron: settings, run history, prompts, the quality score and
// the schedule. The steps that run tools (generate, render, upload) live in gui/main.mjs and reuse the app's own.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from './config.mjs';

export const BOT_FILE = join(HOME, 'bot.json');
export const PRIVACY = ['private', 'unlisted', 'public'];

export const DEFAULT_SETTINGS = {
  active: true,         // master switch: while the app is open the bot builds, publishes and is watched; off = paused
  niche: '',            // what the channel is about
  audience: '',         // who it talks to
  topics: '',           // optional list of topics to use first, one per line
  template: '',         // slug of a project whose look (theme, style, skills, voice, handle) the bot copies
  duration: 30,
  networks: ['youtube'],
  privacy: 'private',
  approval: true,       // true: the bot stops before uploading and waits for "Publicar"
  minScore: 70,
  retries: 1,           // extra build attempts when the score is under minScore
  ai: true,             // marks the upload as AI-made where the network supports it
  handle: '',           // the channel's account (e.g. @micanal), shown on the closing frames of every reel
  voiceStrict: true,    // only the ElevenLabs voice: without credits the bot waits instead of using another voice
  auto: { enabled: false, everyHours: 24, maxPerDay: 1, nextAt: 0 },
  // Publishing queue: finished videos go out one at a time. Each new one waits until the previous one has
  // passed its audience peak (its views per hour fell and stayed low) and then for the hour with most traffic.
  queue: { enabled: false, privacy: 'public', hours: '18-22', minHours: 12, maxHours: 72, drop: 25, category: '28', note: '' },
};

function readAll() {
  if (!existsSync(BOT_FILE)) return { settings: { ...DEFAULT_SETTINGS }, runs: [], guide: normalizeGuide() };
  try {
    const raw = JSON.parse(readFileSync(BOT_FILE, 'utf8'));
    return { settings: normalizeSettings(raw.settings), runs: Array.isArray(raw.runs) ? raw.runs : [], guide: normalizeGuide(raw.guide) };
  } catch { return { settings: { ...DEFAULT_SETTINGS }, runs: [], guide: normalizeGuide() }; }
}
function writeAll(data) {
  writeFileSync(BOT_FILE + '.tmp', JSON.stringify(data, null, 2));
  renameSync(BOT_FILE + '.tmp', BOT_FILE);
}

const NETS = ['youtube', 'instagram', 'facebook'];
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
export function normalizeSettings(s = {}) {
  const d = DEFAULT_SETTINGS;
  const a = s.auto || {};
  const nets = (Array.isArray(s.networks) ? s.networks : d.networks).filter((n) => NETS.includes(n));
  return {
    active: s.active !== false,
    niche: String(s.niche ?? d.niche).slice(0, 400),
    audience: String(s.audience ?? d.audience).slice(0, 300),
    topics: String(s.topics ?? d.topics).slice(0, 4000),
    template: String(s.template ?? d.template).slice(0, 200),
    duration: num(s.duration, 10, 60, d.duration),
    networks: nets.length ? [...new Set(nets)] : ['youtube'],
    privacy: PRIVACY.includes(s.privacy) ? s.privacy : d.privacy,
    approval: s.approval !== false,
    minScore: num(s.minScore, 0, 100, d.minScore),
    retries: num(s.retries, 0, 2, d.retries),
    ai: s.ai !== false,
    voiceStrict: s.voiceStrict !== false,
    handle: (() => { const h = String(s.handle ?? d.handle).replace(/\s+/g, '').slice(0, 40); return h && !h.startsWith('@') ? `@${h}` : h; })(),
    auto: {
      enabled: !!a.enabled,
      everyHours: num(a.everyHours, 1, 168, d.auto.everyHours),
      maxPerDay: num(a.maxPerDay, 1, 6, d.auto.maxPerDay),
      nextAt: Number(a.nextAt) || 0,
    },
    queue: normalizeQueue(s.queue),
  };
}
function normalizeQueue(q = {}) {
  const d = DEFAULT_SETTINGS.queue;
  return {
    enabled: !!q.enabled,
    privacy: PRIVACY.includes(q.privacy) ? q.privacy : d.privacy,
    hours: /^\d{1,2}-\d{1,2}$/.test(String(q.hours || '')) ? String(q.hours) : d.hours,
    minHours: num(q.minHours, 1, 168, d.minHours),
    maxHours: num(q.maxHours, 2, 336, d.maxHours),
    drop: num(q.drop, 5, 90, d.drop),
    category: /^\d{1,3}$/.test(String(q.category || '')) ? String(q.category) : d.category,
    note: String(q.note || '').slice(0, 300),
  };
}

export const loadSettings = () => readAll().settings;
export function saveSettings(input) {
  const all = readAll();
  const next = normalizeSettings({ ...all.settings, ...input, auto: { ...all.settings.auto, ...(input?.auto || {}) }, queue: { ...all.settings.queue, ...(input?.queue || {}) } });
  // Turning the schedule on (or changing its rhythm) starts counting from now.
  const was = all.settings.auto;
  if (next.auto.enabled && (!was.enabled || was.everyHours !== next.auto.everyHours)) next.auto.nextAt = Date.now() + next.auto.everyHours * 3600e3;
  all.settings = next;
  writeAll(all);
  return next;
}
export function setNextAt(at) {
  const all = readAll();
  all.settings.auto.nextAt = at;
  writeAll(all);
}

// ── runs ──
export const listRuns = () => readAll().runs;
export const getRun = (id) => readAll().runs.find((r) => r.id === id) || null;
export function saveRun(run) {
  const all = readAll();
  const i = all.runs.findIndex((r) => r.id === run.id);
  const next = { ...(i >= 0 ? all.runs[i] : {}), ...run, updatedAt: new Date().toISOString() };
  if (i >= 0) all.runs[i] = next; else all.runs.unshift(next);
  all.runs = all.runs.slice(0, 150);
  writeAll(all);
  return next;
}
export function newRun(topic = '', extra = {}) {
  return saveRun({ id: `bot-${Date.now().toString(36)}`, at: new Date().toISOString(), status: 'creating', step: 'idea', topic, steps: [], ...extra });
}
// A run left half-way when the app closed can never finish: it is marked so the list does not lie.
export function closeStaleRuns() {
  const all = readAll();
  let changed = false;
  for (const r of all.runs) {
    // A queued upload cut half-way may be online: it goes back to the queue with a warning, never silently twice.
    if (r.status === 'publishing' && (r.queued || r.scheduled)) { r.status = r.scheduled ? 'scheduled' : 'queued'; r.error = 'La app se cerró mientras subía: comprueba en YouTube Studio que no esté ya publicado.'; changed = true; continue; }
    if (['creating', 'analyzing', 'publishing'].includes(r.status)) { r.status = 'failed'; r.error = 'La app se cerró antes de terminar.'; changed = true; }
  }
  if (changed) writeAll(all);
}

// Topics from the user's list that the bot has not used yet, in order.
export function nextTopic(settings, runs) {
  const used = new Set(runs.map((r) => String(r.topic || '').toLowerCase().trim()));
  return settings.topics.split(/\n+/).map((t) => t.trim()).filter(Boolean).find((t) => !used.has(t.toLowerCase())) || '';
}

// ── schedule ──
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export function runsToday(runs, now = Date.now()) {
  return runs.filter((r) => r.auto && sameDay(r.at, now)).length;
}
// Whether the scheduler should start a run now. busy: a bot run is already going.
export function isDue(settings, runs, { now = Date.now(), busy = false } = {}) {
  const a = settings.auto;
  if (!a.enabled || busy || !settings.niche.trim()) return false;
  if (now < (a.nextAt || 0)) return false;
  return runsToday(runs, now) < a.maxPerDay;
}

// ── performance ──
const hoursSince = (iso, now) => Math.max(1, (now - Date.parse(iso)) / 3600e3);
// The published runs with numbers, best first by views per hour (fair between old and new videos).
export function ranking(runs, now = Date.now()) {
  return runs
    .filter((r) => r.stats?.youtube && r.publishedAt)
    .map((r) => ({ id: r.id, title: r.title, hook: r.hook, ...r.stats.youtube, perHour: r.stats.youtube.views / hoursSince(r.publishedAt, now) }))
    .sort((a, b) => b.perHour - a.perHour);
}
export function insights(runs, now = Date.now()) {
  const r = ranking(runs, now);
  if (r.length < 2) return '';
  const fmt = (x) => `- "${x.title}" (hook: "${x.hook || '-'}"): ${x.views} vistas, ${x.likes} me gusta, ${x.comments} comentarios`;
  const best = r.slice(0, 3);
  const worst = r.length > 3 ? r.slice(-2) : [];
  return `Lo que mejor funcionó en el canal:\n${best.map(fmt).join('\n')}${worst.length ? `\nLo que peor funcionó:\n${worst.map(fmt).join('\n')}` : ''}`;
}

// ── prompts ──
export const ideaPrompt = (s, { topic, source, recent, learned, handle, extra = '' }) => `Eres el productor de un canal de YouTube Shorts e Instagram Reels en español.
Canal: ${s.niche}
Público: ${s.audience || '(general)'}
${topic ? `Tema de este video (obligatorio): ${topic}` : 'Elige tú un tema concreto que encaje con el canal y que interese hoy.'}
${source ? `Fuente verificada (usa SOLO estos datos, no añadas otros):\n${source}` : ''}
Duración: ${s.duration} s · Usuario: ${handle || '-'}
Títulos ya hechos (no los repitas ni hagas uno casi igual):
${recent.length ? recent.map((t) => `- ${t}`).join('\n') : '(ninguno)'}
${learned || ''}
${extra}

Reglas:
- Este texto aparece en pantalla y lo lee una voz en off palabra por palabra: frases que suenen naturales dichas en voz alta.
- Hook: una frase corta que pare el scroll (2–3 s). Guion: de 3 a 6 frases cortas, una idea por frase. CTA: una frase breve.
- Longitud total: unas ${Math.round(s.duration * 2.5)} palabras.
- Sin emojis, hashtags ni acotaciones. No inventes cifras, nombres ni fechas: si no estás seguro de un dato, cuéntalo sin el dato.
Responde SOLO con un objeto JSON: {"title": "título corto del proyecto", "hook": "…", "script": "frase 1\\nfrase 2\\nfrase 3", "cta": "…", "why": "por qué este tema, en una frase"}`;

export const reviewPrompt = (meta, facts) => `Eres editor de YouTube Shorts. Evalúa este video antes de publicarlo.
Hook (primeros 3 s): ${meta.hook}
Guion: ${String(meta.script || '').replace(/\n+/g, ' / ')}
CTA: ${meta.cta}
Datos medidos del video: ${facts}
Puntúa de 0 a 10: "hook" (¿para el scroll?), "retention" (¿mantiene hasta el final?), "clarity" (¿se entiende sin sonido?).
"notes": hasta 3 problemas concretos. "fixes": instrucciones breves para mejorar la animación (no el texto), o "" si no hace falta.
Responde SOLO con un objeto JSON: {"hook": 0, "retention": 0, "clarity": 0, "notes": ["…"], "fixes": "…"}`;

// ── quality analysis ──
// Reads the lines of one ffmpeg pass with blackdetect, freezedetect, silencedetect and ebur128.
export function parseMeasures(lines) {
  const text = Array.isArray(lines) ? lines.join('\n') : String(lines);
  const all = (re) => [...text.matchAll(re)].map((m) => Number(m[1]));
  const black = [...text.matchAll(/black_start:\s*([\d.]+)\s+black_end:\s*([\d.]+)/g)].map((m) => ({ start: Number(m[1]), end: Number(m[2]) }));
  const summary = text.slice(text.lastIndexOf('Summary:') >= 0 ? text.lastIndexOf('Summary:') : 0);
  const pick = (re) => { const m = summary.match(re); return m ? Number(m[1]) : null; };
  return {
    black,
    freezes: all(/freeze_duration:\s*([\d.]+)/g),
    silences: all(/silence_duration:\s*([\d.]+)/g),
    lufs: pick(/I:\s*(-?[\d.]+)\s*LUFS/),
    peak: pick(/Peak:\s*(-?[\d.]+)\s*dBFS/),
  };
}

// Turns what was measured into a 0–100 score and a list of checks the user can read.
// critical problems (wrong format, broken composition) cap the score so the bot never publishes them.
export function scoreVideo({ info, measures = {}, lintErrors = 0, missing = [], review = null, maxSeconds = 60, wantsAudio = true }) {
  const checks = [];
  let score = 100;
  let critical = false;
  const add = (ok, label, detail = '', penalty = 0, crit = false) => {
    checks.push({ ok, label, detail, critical: !ok && crit });
    if (!ok) { score -= penalty; if (crit) critical = true; }
  };
  const ratio = info.width / info.height;
  add(Math.abs(ratio - 9 / 16) < 0.01, 'Formato vertical 9:16', `${info.width}×${info.height}`, 30, true);
  add(info.height >= 1920, 'Resolución 1080×1920', `${info.height}p`, 10);
  add(info.duration >= 5 && info.duration <= maxSeconds + 0.5, `Duración de 5 a ${maxSeconds} s`, `${info.duration.toFixed(1)} s`, 25, info.duration > 180);
  add(lintErrors === 0, 'La composición no tiene errores', lintErrors ? `${lintErrors} error(es) de lint` : '', 30, true);
  add(!missing.length, 'Todo el guion aparece en pantalla', missing.length ? `faltan: ${missing.map((p) => `"${p.slice(0, 40)}"`).join(', ')}` : '', Math.min(15, missing.length * 5));
  if (wantsAudio) {
    add(info.hasAudio, 'Tiene sonido', '', 20);
    if (info.hasAudio && measures.lufs != null) {
      add(measures.lufs >= -18 && measures.lufs <= -9, 'Volumen para móvil (-18 a -9 LUFS)', `${measures.lufs} LUFS`, 8);
      add(measures.peak == null || measures.peak <= -0.5, 'Sin saturación', measures.peak != null ? `pico ${measures.peak} dBFS` : '', 5);
    }
    const quiet = (measures.silences || []).filter((d) => d >= 2.5);
    add(!quiet.length, 'Sin silencios largos', quiet.length ? `${quiet.length} tramo(s) de ${Math.max(...quiet).toFixed(1)} s` : '', 5);
  }
  const blacks = (measures.black || []).filter((b) => b.end - b.start >= 0.5 && b.start > 0.2);
  add(!blacks.length, 'Sin pantallas en negro', blacks.length ? blacks.map((b) => `${b.start.toFixed(1)}–${b.end.toFixed(1)} s`).join(', ') : '', Math.min(20, blacks.length * 10));
  const frozen = (measures.freezes || []).filter((d) => d >= 3);
  add(!frozen.length, 'La imagen no se congela', frozen.length ? `${frozen.length} tramo(s), el mayor de ${Math.max(...frozen).toFixed(1)} s` : '', Math.min(20, frozen.length * 10));
  if (review) {
    const v = (k) => Math.min(10, Math.max(0, Number(review[k]) || 0));
    const h = v('hook'), r = v('retention'), c = v('clarity');
    add(h >= 7, 'Hook que engancha (IA)', `${h}/10`, Math.round((10 - h) * 1.5));
    add(r >= 6, 'Retención (IA)', `${r}/10`, 10 - r);
    add(c >= 6, 'Se entiende sin sonido (IA)', `${c}/10`, Math.round((10 - c) * 0.8));
  }
  score = Math.max(0, Math.round(score));
  if (critical) score = Math.min(score, 40);
  return { score, critical, checks };
}

// What the bot sends to the AI as "facts" in the review, and to the repair when the score is low.
export const factsText = (info, m) => `${info.width}×${info.height}, ${info.duration.toFixed(1)} s, ${info.hasAudio ? `audio a ${m.lufs ?? '?'} LUFS` : 'sin audio'}`;
export function fixInstructions(result, review) {
  const bad = result.checks.filter((c) => !c.ok).map((c) => `- ${c.label}${c.detail ? `: ${c.detail}` : ''}`);
  return `El control de calidad encontró esto; corrígelo sin cambiar el texto del guion:\n${bad.join('\n')}${review?.fixes ? `\nSugerencia del editor: ${review.fixes}` : ''}`;
}

// YouTube files a vertical video under 3 min as a Short by itself; #Shorts in the tags helps it get there.
export function shortsPost(post = {}) {
  const tags = String(post.hashtags || '').split(/\s+/).filter(Boolean);
  if (!tags.some((t) => t.toLowerCase() === '#shorts')) tags.unshift('#Shorts');
  return { ...post, hashtags: tags.join(' ') };
}

// ── publishing queue ──
export const queueRuns = (runs) => runs.filter((r) => r.queued).sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0));
const parseHours = (h) => String(h).split('-').map(Number);
export function inWindow(now, hours) {
  const [a, b] = parseHours(hours);
  const h = new Date(now).getHours();
  return a < b ? h >= a && h < b : h >= a || h < b;
}
// Start of the next traffic window, as a timestamp (local time of this computer).
export function nextWindow(now, hours) {
  const [a] = parseHours(hours);
  const d = new Date(now);
  d.setHours(a, 0, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
// The window where the queue's videos did best (views per hour), once there are at least 3 to compare.
export function bestHours(runs, q) {
  const done = queueRuns(runs).filter((r) => r.evaluation && !r.evaluation.external && Number.isFinite(r.evaluation.hour));
  if (done.length < 3) return q.hours;
  const by = new Map();
  for (const r of done) { const x = by.get(r.evaluation.hour) || []; x.push(r.evaluation.perHour); by.set(r.evaluation.hour, x); }
  const [h] = [...by].map(([hour, v]) => [hour, v.reduce((a, b) => a + b, 0) / v.length]).sort((a, b) => b[1] - a[1])[0];
  const [a, b] = parseHours(q.hours);
  const span = a < b ? b - a : 24 - a + b;
  return `${h}-${(h + span) % 24}`;
}

const round = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
const since = (run) => Date.parse(run.publicSince || run.publishedAt);
// Views per hour between snapshots at least 1 h apart, from the moment the video became public.
export function velocities(run) {
  const start = since(run);
  const out = [];
  let prev = { t: start, v: 0 };
  for (const x of (run.history || []).filter((x) => x.t >= start).sort((a, b) => a.t - b.t)) {
    if (x.t - prev.t >= 3600e3) { out.push({ t: x.t, perHour: Math.max(0, x.v - prev.v) / ((x.t - prev.t) / 3600e3) }); prev = x; }
  }
  return out;
}
// Whether the video has had its audience: its views per hour dropped under drop % of its best hour, in the
// last two measures (a single quiet hour is not enough), or it reached maxHours.
export function peakStatus(run, q, now = Date.now()) {
  const age = (now - since(run)) / 3600e3;
  const vel = velocities(run);
  const peak = vel.length ? Math.max(...vel.map((x) => x.perHour)) : 0;
  const last2 = vel.slice(-2).map((x) => x.perHour);
  const recent = last2.length ? Math.max(...last2) : 0;
  const base = { age, peak: round(peak), recent: round(recent) };
  if (age < q.minHours) return { ...base, done: false, reason: `Publicado hace ${age.toFixed(1)} h: se mide al menos ${q.minHours} h antes de decidir.` };
  if (age >= q.maxHours) return { ...base, done: true, reason: `Llegó al tiempo máximo de espera (${q.maxHours} h).` };
  if (vel.length >= 3 && peak > 0 && recent <= (peak * q.drop) / 100) return { ...base, done: true, reason: `Ya pasó su pico: ${round(recent)} vistas/h frente a ${round(peak)} vistas/h en su mejor momento.` };
  if (vel.length >= 3 && peak === 0 && age >= 24) return { ...base, done: true, reason: 'Sin vistas nuevas en 24 h.' };
  return { ...base, done: false, reason: vel.length ? `Sigue con audiencia: ${round(recent)} vistas/h (pico ${round(peak)}).` : 'Juntando las primeras medidas de vistas.' };
}
// The numbers kept when a video leaves the watch, compared with the queue's earlier ones.
export function evaluateRun(run, runs, q, now = Date.now()) {
  const s = run.stats?.youtube || { views: 0, likes: 0, comments: 0 };
  const hours = Math.max(1, (now - since(run)) / 3600e3);
  const p = peakStatus(run, q, now);
  const prev = queueRuns(runs).filter((r) => r.evaluation && !r.evaluation.external && r.id !== run.id);
  const avg = prev.length ? prev.reduce((a, r) => a + r.evaluation.views, 0) / prev.length : null;
  const vsAvg = avg ? s.views / avg : null;
  const verdict = avg == null ? 'Primer video de la cola: queda como referencia.'
    : vsAvg >= 1.2 ? `Mejor que el promedio de la cola (${Math.round(vsAvg * 100)} %).`
      : vsAvg <= 0.8 ? `Por debajo del promedio de la cola (${Math.round(vsAvg * 100)} %).` : 'En el promedio de la cola.';
  return {
    at: new Date(now).toISOString(), views: s.views, likes: s.likes, comments: s.comments, hours: round(hours),
    perHour: round(s.views / hours), peakPerHour: p.peak, engagement: s.views ? Math.round(((s.likes + s.comments) / s.views) * 1000) / 10 : 0,
    vsAvg, hour: new Date(since(run)).getHours(), verdict, reason: p.reason,
  };
}
// What the queue should do now: publish the next video, evaluate the one on air, or wait (and why).
export function queueStep(settings, runs, now = Date.now()) {
  const q = settings.queue;
  if (!q.enabled) return { action: 'idle', reason: 'La cola está en pausa.' };
  const live = queueRuns(runs).find((r) => r.status === 'published' && !r.evaluation);
  if (live) {
    if (q.privacy === 'public' && live.privacyNow && live.privacyNow !== 'public') {
      return { action: 'wait', id: live.id, reason: `"${live.title}" está ${live.privacyNow === 'private' ? 'privado' : 'oculto'} en YouTube: hazlo público en YouTube Studio y la cola empieza a medirlo.` };
    }
    const p = peakStatus(live, q, now);
    return p.done ? { action: 'evaluate', id: live.id, reason: p.reason } : { action: 'wait', id: live.id, reason: `"${live.title}": ${p.reason}` };
  }
  const next = queueRuns(runs).find((r) => r.status === 'queued');
  if (!next) return { action: 'idle', reason: 'No quedan videos en la cola.' };
  const first = !queueRuns(runs).some((r) => r.publishedAt);
  const hours = bestHours(runs, q);
  if (first) return { action: 'publish', id: next.id, reason: 'Primer video de la cola: se publica ya.' };
  if (inWindow(now, hours)) return { action: 'publish', id: next.id, reason: `Es hora de más tráfico (${hours} h).` };
  const at = nextWindow(now, hours);
  return { action: 'wait', id: next.id, until: at, reason: `Siguiente: "${next.title}", ${new Date(at).toLocaleString('es-MX', { weekday: 'long', hour: '2-digit', minute: '2-digit' })} (hora de más tráfico).` };
}
// ── scheduled publishing: a video goes up at a set date and time, apart from the peak-driven queue ──
export const scheduledRuns = (runs) => runs.filter((r) => r.scheduled).sort((a, b) => Date.parse(a.scheduleAt) - Date.parse(b.scheduleAt));
// What the schedule should do now: publish the first video whose time came, or wait for the next one.
export function scheduleStep(runs, now = Date.now()) {
  const next = scheduledRuns(runs).find((r) => r.status === 'scheduled');
  if (!next) return { action: 'idle' };
  const at = Date.parse(next.scheduleAt);
  if (at <= now) return { action: 'publish', id: next.id, reason: `Programado para ${new Date(at).toLocaleString('es-MX', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.` };
  return { action: 'wait', id: next.id, until: at };
}
// Whether a scheduled video goes up, or went up, within `gapH` hours of now: the peak queue holds back so
// two Shorts do not compete for the same audience.
export function scheduleNear(runs, now = Date.now(), gapH = 2) {
  const gap = gapH * 3600e3;
  return scheduledRuns(runs).some((r) => {
    const t = r.status === 'scheduled' ? Date.parse(r.scheduleAt) : r.publishedAt ? Date.parse(r.publishedAt) : NaN;
    return Number.isFinite(t) && Math.abs(t - now) < gap && ['scheduled', 'publishing', 'published'].includes(r.status);
  });
}

// Adds a snapshot of the counters; a video seen public for the first time starts its clock there.
export function addSnapshot(run, { views = 0, likes = 0, comments = 0, privacy = '' }, now = Date.now()) {
  const history = [...(run.history || []), { t: now, v: views, l: likes, c: comments }].slice(-400);
  const publicSince = run.publicSince || (privacy === 'public' ? new Date(now).toISOString() : undefined);
  return { ...run, history, stats: { youtube: { views, likes, comments } }, statsAt: new Date(now).toISOString(), privacyNow: privacy || run.privacyNow, ...(publicSince && { publicSince }) };
}


// ── watchdog ──
// What the watchdog must fix, given the last heartbeat of the bot loop and the task it is running.
// tick: the loop stopped beating; abort: a task ran far longer than any normal build/upload; reset: a run left
// "publishing" with no task behind it; late: a scheduled upload is overdue (only reported).
export const WATCH_LIMITS = { tickMs: 3 * 60e3, publishMs: 40 * 60e3, buildMs: 150 * 60e3, lateMs: 15 * 60e3 };
export function watchdogCheck({ now = Date.now(), lastTickAt = 0, task = null, busy = false, runs = [] } = {}, L = WATCH_LIMITS) {
  const out = { tick: now - lastTickAt > L.tickMs, abort: false, reset: [], late: [] };
  if (task) out.abort = now - task.since > (/Programado|Cola|Publicar/.test(task.label || '') ? L.publishMs : L.buildMs);
  if (!task && !busy) out.reset = runs.filter((r) => r.status === 'publishing').map((r) => r.id);
  out.late = runs.filter((r) => r.status === 'scheduled' && Date.parse(r.scheduleAt) < now - L.lateMs).map((r) => r.id);
  return out;
}
// The next scheduled upload, for the status line.
export function nextScheduled(runs, now = Date.now()) {
  return runs.filter((r) => r.status === 'scheduled' && r.scheduleAt).sort((a, b) => Date.parse(a.scheduleAt) - Date.parse(b.scheduleAt))[0] || null;
}

// ── AI guide: studies the channel (and reference channels), uses the hook/strategy skills and proposes a plan of
// reels with a date and time each. Accepted items are built one at a time by the bot and left scheduled.
export const GUIDE_STATUS = ['proposed', 'todo', 'building', 'scheduled', 'queued', 'published', 'failed'];
export function normalizeGuide(g = {}) {
  const item = (x = {}) => ({
    id: String(x.id || `g-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    title: String(x.title || '').slice(0, 160), topic: String(x.topic || '').slice(0, 400), hook: String(x.hook || '').slice(0, 200),
    hookFormula: String(x.hookFormula || '').slice(0, 120), angle: String(x.angle || '').slice(0, 300), why: String(x.why || '').slice(0, 300),
    reference: String(x.reference || '').slice(0, 400), at: x.at && Number.isFinite(Date.parse(x.at)) ? new Date(x.at).toISOString() : '',
    status: GUIDE_STATUS.includes(x.status) ? x.status : 'proposed', runId: String(x.runId || ''), error: String(x.error || '').slice(0, 300),
  });
  return {
    refs: String(g.refs ?? '').slice(0, 1000),
    style: String(g.style ?? '').slice(0, 1500),
    count: num(g.count, 1, 7, 3),
    slots: /^\s*\d{1,2}(\s*,\s*\d{1,2})*\s*$/.test(String(g.slots || '')) ? String(g.slots).replace(/\s+/g, '') : '13,19',
    analysis: String(g.analysis ?? '').slice(0, 2000),
    note: String(g.note ?? '').slice(0, 300),
    plan: (Array.isArray(g.plan) ? g.plan : []).slice(0, 30).map(item),
  };
}
export const loadGuide = () => readAll().guide;
export function saveGuide(input = {}) {
  const all = readAll();
  all.guide = normalizeGuide({ ...all.guide, ...input });
  writeAll(all);
  return all.guide;
}
export function updateGuideItem(id, patch) {
  const all = readAll();
  all.guide = normalizeGuide({ ...all.guide, plan: all.guide.plan.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  writeAll(all);
  return all.guide.plan.find((x) => x.id === id) || null;
}
export const nextGuideItem = (guide) => guide.plan.filter((x) => x.status === 'todo').sort((a, b) => Date.parse(a.at || 0) - Date.parse(b.at || 0))[0] || null;

// The next free publishing slots (hours of the day, local time) from `from`, skipping times already taken
// (scheduled videos or other plan items) within 2 h, and at least 3 h ahead (time to build and check the reel).
export function planSlots(count, slots, taken = [], from = Date.now()) {
  const hours = String(slots).split(',').map(Number).filter((x) => x >= 0 && x < 24).sort((a, b) => a - b);
  const busy = taken.map((t) => Date.parse(t)).filter(Number.isFinite);
  const out = [];
  const d = new Date(from);
  for (let day = 0; day < 60 && out.length < count; day++) {
    for (const hr of hours) {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, hr, 0, 0, 0).getTime();
      if (t < from + 3 * 3600e3) continue;
      if ([...busy, ...out].some((b) => Math.abs(b - t) < 2 * 3600e3)) continue;
      out.push(t);
      if (out.length >= count) break;
    }
  }
  return out.map((t) => new Date(t).toISOString());
}

export const guidePrompt = (s, g, { recent, learned, mine, refs, skills }) => `Eres el estratega de contenido de un canal de YouTube Shorts en español.
Canal: ${s.niche || '(sin descripción)'}
Público: ${s.audience || '(general)'}
Duración de cada video: ${s.duration} s
${g.style ? `Reglas de estilo del canal (respétalas):\n${g.style}\n` : ''}
Análisis del propio canal (videos recientes en YouTube):
${mine || '(sin datos de YouTube)'}
${learned || ''}
${refs ? `Canales de referencia y sus videos más vistos:\n${refs}\n` : ''}
Títulos ya hechos o ya propuestos (no los repitas ni hagas uno casi igual):
${recent.length ? recent.map((t) => `- ${t}`).join('\n') : '(ninguno)'}
${s.topics.trim() ? `Temas que el dueño quiere tratar pronto:\n${s.topics.trim()}\n` : ''}
Skills del estudio que debes aplicar:
${skills}

Tarea:
1. "analysis": en 2–4 frases, qué funciona en el canal y en los de referencia (temas, tipo de hook, formato) y qué conviene probar ahora.
2. "items": propón ${g.count} reels nuevos, distintos entre sí, que encajen con el canal. Cada uno con:
   - "title": título de YouTube (máx. 70 caracteres, que despierte curiosidad sin mentir)
   - "topic": el tema concreto en una frase (un hallazgo, estudio o fenómeno real y reciente si el canal es de ciencia)
   - "hook": la primera frase hablada (máx. 12 palabras), creada con una fórmula de la skill de hooks
   - "hookFormula": el número y la categoría de la fórmula usada
   - "angle": la metáfora visual original del video, en una frase
   - "why": por qué funcionará, en una frase, con base en el análisis
   - "reference": la fuente fiable (revista, autores, año, DOI o URL) SOLO si estás seguro de que existe; si no, ""
No inventes cifras, estudios ni enlaces.
Responde SOLO con un objeto JSON: {"analysis": "…", "items": [{"title": "…", "topic": "…", "hook": "…", "hookFormula": "…", "angle": "…", "why": "…", "reference": "…"}]}`;
