// Videos largos 16:9 para YouTube (10–20 min), por capítulos.
// Reglas tomadas (MIT) de cinematic-film (Moh4696/cinematic-skill): una cámara que viaja por un tablero,
// un protagonista por frase, golpes en la palabra dicha, nada inventado que parezca real;
// de explainer-video (doorlessai) y video-explainer (petergyang): gancho en 3 s, el foco cambia cada 3–6 s,
// capítulos, subtítulos por palabra, master a -14 LUFS y QA automática; de cinetic (Leonxlnx): ritmo y escalada.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { STYLES, ELEMENTS, styleBrief } from './styles.mjs';
import { buildLook } from './looks.mjs';
import { join } from 'node:path';
import { HOME, HF_BIN, GSAP_FILE, writeFileAtomic } from './config.mjs';
import { runStreaming } from './run.mjs';
import { synthesize, audioDuration } from './voice.mjs';
import { spokenEs } from './spoken-es.mjs';

export const LONG_DIR = join(HOME, 'largos');
export const WPM = 175; // medido: la voz edge es-MX a +4 % habla ~185 palabras/min; 175 deja margen para llegar a los minutos pedidos
export const MIN_MINUTES = 10;
const W = 1920, H = 1080;

export const LOOKS = {
  pizarra: { label: 'Pizarra (oscuro, cuadrícula)', bg: '#0c0e11', ink: '#f3efe6', dim: '#8b8f98', line: 'rgba(255,255,255,.035)', accents: ['#7fd4c1', '#ff8a65', '#ffd166', '#9db4ff', '#f28dc3', '#a5e07a'] },
  plano: { label: 'Plano técnico (azul)', bg: '#0d2a4a', ink: '#eef6ff', dim: '#8fb3d9', line: 'rgba(190,225,255,.09)', accents: ['#ffffff', '#ffd166', '#7fe7ff', '#ffb38a', '#b5f2a0', '#ff9ec7'] },
  noche: { label: 'Noche (espacio, tecnología)', bg: '#05060a', ink: '#f5f5f7', dim: '#7c8090', line: 'rgba(140,160,255,.05)', accents: ['#8ab4ff', '#c58cff', '#5ef0c8', '#ffcf6e', '#ff7b9c', '#7de2ff'] },
  papel: { label: 'Papel (claro)', bg: '#efe9dc', ink: '#1d1c1a', dim: '#6d675c', line: 'rgba(0,0,0,.05)', accents: ['#c2410c', '#1d4ed8', '#047857', '#7c3aed', '#b45309', '#be123c'] },
  microscopio: { label: 'Microscopio (fluorescencia sobre negro)', bg: '#020805', ink: '#e8fff1', dim: '#6f9a82', line: 'rgba(80,255,160,.07)', grid: 'dots', radius: 999, accents: ['#3dff9a', '#ff4fd8', '#4fc3ff', '#ffe14f', '#ff7a4f', '#b18cff'] },
  laboratorio: { label: 'Laboratorio (blanco clínico)', bg: '#f6f8fa', ink: '#0f1b2a', dim: '#5b6b7d', line: 'rgba(15,27,42,.06)', radius: 6, accents: ['#0077b6', '#d62828', '#2a9d8f', '#6a4c93', '#e76f51', '#118ab2'] },
  neon: { label: 'Neón (morado y cian)', bg: '#0b0420', ink: '#fdf7ff', dim: '#9a86c4', line: 'rgba(255,79,216,.08)', grid: 'dots', radius: 40, accents: ['#ff4fd8', '#33f0ff', '#ffe066', '#7cff6b', '#ff8a3d', '#a78bff'] },
  documental: { label: 'Documental (sepia, sin rejilla)', bg: '#1a1612', ink: '#f2e8d8', dim: '#a39580', line: 'transparent', grid: 'none', radius: 2, accents: ['#e0a458', '#c96f53', '#8fb39a', '#d9c27e', '#b78fbf', '#86a9c9'] },
};

// Lo que la IA puede pedir en pantalla. Cada uno es un "protagonista" que llena el cuadro.
export const TEMPLATES = {
  title: '{t:"title", n:"1", text:"Nombre del capítulo"}',
  text: '{t:"text", text:"Frase corta de 2 a 7 palabras"}',
  big: '{t:"big", big:"240 000", label:"qué es esa cifra"}',
  count: '{t:"count", to:240000, label:"qué se cuenta"}',
  dots: '{t:"dots", n:100, k:90, label:"9 de cada 10 ..."}',
  bars: '{t:"bars", label:"título", bars:[{l:"A", v:3, s:"3 %"}, {l:"B", v:9, s:"9 %"}]}',
  list: '{t:"list", items:["2 a 4 palabras", "...", "..."]}',
  compare: '{t:"compare", a:"Antes", av:"detalle", b:"Ahora", bv:"detalle"}',
  steps: '{t:"steps", items:["Paso 1", "Paso 2", "Paso 3"]}',
  timeline: '{t:"timeline", items:[{y:"2003", l:"qué pasó"}, {y:"2013", l:"..."}]}',
  quote: '{t:"quote", text:"palabras escritas de verdad en el estudio", who:"Autor, revista, año"}',
  warn: '{t:"warn", text:"Lo que todavía no se sabe"}',
  tip: '{t:"tip", n:"1", text:"Consejo práctico"}',
  ref: '{t:"ref", ref:"id-de-la-fuente"}',
  img: '{t:"img", q:"búsqueda en inglés (ej. Mimivirus capsid structure)", de:"articulo o foto", cap:"pie de figura de 2 a 7 palabras"}',
  svg: '{t:"svg", svg:"<svg viewBox=\'0 0 800 500\'>…</svg> esquema centrado que ocupe casi todo el viewBox, de 8 a 16 trazos (path, circle, ellipse, rect, line con x1 y1 x2 y2, polyline, polygon) y máximo 3 text cortos sin encimarse; formas reconocibles; class=\'a\' resalta lo que pasa en la frase, class=\'f\' rellena; sin colores ni estilos", cap:"pie de 2 a 7 palabras"}',
  sub: '{t:"sub"}',
};

const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'video';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f2 = (x) => Number(x).toFixed(2);
const words = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
export const fmtTime = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };

// ── proyectos ──
export const projectDir = (id) => join(LONG_DIR, slug(id));
export function listLong() {
  if (!existsSync(LONG_DIR)) return [];
  return readdirSync(LONG_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(LONG_DIR, d.name, 'guion.json')))
    .map((d) => { const g = loadGuion(d.name); return { id: d.name, title: g.title, done: existsSync(join(LONG_DIR, d.name, 'final.mp4')), mtime: statSync(join(LONG_DIR, d.name, 'guion.json')).mtimeMs }; })
    .sort((a, b) => b.mtime - a.mtime);
}
export const loadGuion = (id) => JSON.parse(readFileSync(join(projectDir(id), 'guion.json'), 'utf8'));
export function saveGuion(g) {
  const n = normalizeGuion(g);
  mkdirSync(projectDir(n.id), { recursive: true });
  writeFileAtomic(join(projectDir(n.id), 'guion.json'), JSON.stringify(n, null, 2));
  return n;
}

// ── guion ──
const vocab = Object.values(TEMPLATES).map((t) => `  ${t}`).join('\n');
const RULES = `Reglas de un video largo que retiene (de canales de divulgación profesionales):
- Los primeros 3 segundos son un gancho concreto: una paradoja, una cifra fuerte o una pregunta. Nunca "hola, bienvenidos".
- Sigue un mismo ejemplo de principio a fin y, al final, responde la pregunta del inicio.
- Un protagonista por frase: cada beat tiene UNA cosa en pantalla (campo v) que ilustra exactamente lo que se dice.
- Beats cortos: "say" de 8 a 22 palabras (3 a 8 segundos). El foco cambia en cada beat; no repitas la misma plantilla dos veces seguidas.
- Español de México, frases cortas, voz activa, sin muletillas ni adjetivos de anuncio. Números escritos con letra en "say".
- Textos en pantalla de 1 a 7 palabras. Nada inventado que parezca real: "quote" sólo con palabras escritas de verdad; si dudas, usa "text".
- Usa {t:"img"} para lo que se puede ver de verdad: una cada 4 a 6 beats. Con de:"articulo" la app trae una figura de un artículo open access con licencia Creative Commons (Europe PMC) y la cita con autor, revista y DOI; con de:"foto" busca primero en Wikimedia Commons. Prefiere figuras de artículos para resultados, estructuras y datos. No inventes enlaces.
- Usa {t:"svg"} para explicar un mecanismo o un proceso que no tiene foto (cómo entra un virus, cómo se copia un gen): un dibujo de líneas que se traza solo, una cada 6 a 8 beats. Coordenadas dentro del viewBox, trazos grandes y claros, máximo 3 textos cortos.
- Toda cifra y afirmación sale de las fuentes dadas. Dilo con honestidad cuando algo no está probado o es en animales.`;

export const outlinePrompt = ({ topic, minutes, notes = '', refs = [], channel = '' }) => `Eres guionista de un canal de YouTube de divulgación en español${channel ? ` (${channel})` : ''}.
Planea un video largo de ${minutes} minutos sobre: ${topic}
${notes ? `Notas del autor:\n${notes}\n` : ''}${refs.length ? `Fuentes verificadas (usa sólo éstas, por su id):\n${refs.map((r) => `- ${r.id}: ${r.authors} (${r.date}). ${r.title}. ${r.journal}. doi ${r.doi}`).join('\n')}\n` : 'Propón de 3 a 8 fuentes reales revisadas por pares con DOI exacto (se comprobarán en Crossref; las inventadas se descartan).\n'}
${RULES}
Divide en 6 a 12 capítulos: el primero "Intro" (unos 30 s, el gancho y la promesa), el último "Cierre" (resume, responde el gancho e invita a suscribirse).
Responde SOLO JSON:
{"title":"título para YouTube, máximo 70 caracteres","thumb":"texto de miniatura, 2 a 4 palabras","hook":"la pregunta o paradoja del gancho","tags":["..."],
 "refs":[{"id":"corto","journal":"","date":"año","title":"","authors":"Primer autor, et al.","doi":"10.xxxx/..."}],
 "chapters":[{"id":"1-nombre","name":"Nombre corto","goal":"qué se cuenta y con qué fuentes","minutes":1.5}]}`;

export const chapterPrompt = ({ outline, chapter, index, wordsTarget, prevLast = '' }) => `Escribe el capítulo ${index + 1} de ${outline.chapters.length} del video "${outline.title}".
Gancho del video: ${outline.hook}
Capítulo: ${chapter.name}${chapter.goal ? ` — ${chapter.goal}` : ""}
${prevLast ? `El capítulo anterior terminó con: "${prevLast}". Continúa sin repetirlo.\n` : ''}Largo: unas ${wordsTarget} palabras habladas en total (sumando todos los "say").
Fuentes (cítalas por id; pon un beat {t:"ref"} cuando uses una por primera vez):
${outline.refs.map((r) => `- ${r.id}: ${r.authors} (${r.date}). ${r.title}. ${r.journal}`).join('\n')}
${RULES}
${index > 0 && index < outline.chapters.length - 1 ? `Empieza con {t:"title", n:"${index}", text:"${chapter.name}"}.` : ''}${index === outline.chapters.length - 1 ? 'Termina con un beat {t:"sub"}.' : ''}
Plantillas de "v" que puedes usar:
${vocab}
Responde SOLO JSON: {"beats":[{"say":"...","v":{...}}]}`;

export function normalizeGuion(g = {}) {
  const look = LOOKS[g.look] ? g.look : 'pizarra';
  const refs = Object.fromEntries((Array.isArray(g.refs) ? g.refs : Object.entries(g.refs || {}).map(([id, r]) => ({ id, ...r })))
    .filter((r) => r && r.doi).map((r) => [slug(r.id || r.doi), { ...r, id: slug(r.id || r.doi), doi: String(r.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi\.org\//, '').trim() }]));
  const chapters = (g.chapters || []).map((c, i) => ({
    id: `${i}-${slug(c.id?.replace(/^\d+-/, '') || c.name)}`,
    name: String(c.name || `Capítulo ${i}`).slice(0, 40),
    beats: (c.beats || []).filter((b) => b && (b.say || b.v)).map((b) => ({ say: String(b.say || '').trim(), ...(b.hold ? { hold: Number(b.hold) } : {}), v: fixVisual(b.v, refs) })),
  })).filter((c) => c.beats.length);
  return {
    id: slug(g.id || g.title), title: String(g.title || 'Video largo').slice(0, 100), thumb: String(g.thumb || '').slice(0, 40), hook: String(g.hook || ''),
    topic: String(g.topic || ''), minutes: Number(g.minutes) || 12, look, anim: STYLES[g.anim] ? g.anim : 'limpio',
    elements: (Array.isArray(g.elements) ? g.elements : []).filter((k) => ELEMENTS[k]), voice: g.voice === 'config' ? 'config' : 'edge',
    tags: (Array.isArray(g.tags) ? g.tags : []).map(String).slice(0, 15), channel: String(g.channel || ''), refs, chapters,
    ...(g.plan?.length ? { plan: g.plan.slice(0, 14).map((c) => ({ name: String(c.name || '').slice(0, 40), goal: String(c.goal || ''), minutes: Number(c.minutes) || 1 })) } : {}),
  };
}
function fixVisual(v, refs) {
  if (!v || typeof v !== 'object' || !TEMPLATES[v.t]) return { t: 'text', text: String(v?.text || v?.label || '').slice(0, 60) || '…' };
  if (v.t === 'ref' && !refs[slug(v.ref)]) return { t: 'text', text: 'Fuente pendiente' };
  if (v.t === 'ref') return { t: 'ref', ref: slug(v.ref) };
  if (v.t === 'svg') { const svg = cleanSvg(v.svg); return svg ? { t: 'svg', svg, cap: String(v.cap || '').slice(0, 60) } : { t: 'text', text: String(v.cap || '…').slice(0, 60) }; }
  if (v.t === 'img') {
    const o = { t: 'img', q: String(v.q || v.cap || '').slice(0, 120), cap: String(v.cap || '').slice(0, 60) };
    if (v.de === 'articulo' || v.de === 'foto') o.de = v.de;
    if (/^[a-f0-9]{16}\.(jpg|png|webp)$/.test(v.file || '')) Object.assign(o, { file: v.file, credit: String(v.credit || '').slice(0, 160), license: String(v.license || '').slice(0, 40), src: SOURCES.includes(v.src) ? v.src : SOURCES[0], link: /^https:\/\/(commons\.wikimedia\.org|doi\.org|europepmc\.org)\//.test(v.link) ? v.link : '' });
    return o;
  }
  const arr = (x) => (Array.isArray(x) ? x : []).slice(0, 6);
  if (v.t === 'list' || v.t === 'steps') return { ...v, items: arr(v.items).map((x) => String(x).slice(0, 40)) };
  if (v.t === 'timeline') return { ...v, items: arr(v.items).map((x) => ({ y: String(x.y ?? ''), l: String(x.l ?? '').slice(0, 40) })) };
  if (v.t === 'bars') return { ...v, bars: arr(v.bars).map((b) => ({ l: String(b.l ?? ''), v: Math.max(0, Number(b.v) || 0), s: String(b.s ?? b.v ?? '') })) };
  if (v.t === 'dots') { const n = Math.min(400, Math.max(2, Number(v.n) || 100)); return { ...v, n, k: Math.min(n, Math.max(0, Number(v.k) || 0)) }; }
  if (v.t === 'count') return { ...v, to: Math.max(0, Math.round(Number(v.to) || 0)) };
  return v;
}

export function estimateSeconds(g) {
  return g.chapters.reduce((a, c) => a + c.beats.reduce((b, x) => b + (words(x.say) / WPM) * 60 + 0.4 + (x.hold || (x.say ? 0 : 4)), 0.4) + 0.6, 0);
}

// Lo que impide o desaconseja renderizar, en palabras que el usuario entiende.
export function lintGuion(g, { minMinutes = MIN_MINUTES } = {}) {
  const errors = [], warnings = [];
  const est = estimateSeconds(g);
  if (est < minMinutes * 60) errors.push(`Dura unos ${(est / 60).toFixed(1)} min: faltan ${Math.ceil(((minMinutes * 60 - est) / 60) * WPM)} palabras para llegar a ${minMinutes} min.`);
  if (g.chapters.length < 3) errors.push('Necesita al menos 3 capítulos.');
  const first = g.chapters[0]?.beats[0];
  if (first && words(first.say) > 16) warnings.push('El gancho dura más de 5 s: déjalo en una frase corta.');
  if (/^(hola|bienvenid)/i.test(first?.say || '')) warnings.push('No empieces con un saludo: empieza con el gancho.');
  const used = new Set();
  g.chapters.forEach((c) => c.beats.forEach((b, i) => {
    const n = words(b.say);
    if (n > 30) warnings.push(`${c.name}: frase de ${n} palabras (más de 10 s con la misma imagen). Pártela.`);
    if (i && b.v.t === c.beats[i - 1].v.t && !['title', 'ref'].includes(b.v.t)) warnings.push(`${c.name}: "${b.v.t}" dos veces seguidas parece diapositiva.`);
    if (b.v.t === 'ref') used.add(b.v.ref);
  }));
  for (const r of Object.values(g.refs)) {
    if (r.verified === false) errors.push(`La fuente "${r.id}" (doi ${r.doi}) no existe en Crossref o no coincide el título.`);
    else if (r.verified !== true) warnings.push(`La fuente "${r.id}" aún no se comprueba en Crossref.`);
  }
  if (!Object.keys(g.refs).length) warnings.push('No tiene fuentes.');
  if (!g.chapters.at(-1)?.beats.some((b) => b.v.t === 'sub')) warnings.push('El cierre no invita a suscribirse.');
  return { errors, warnings, seconds: Math.round(est), words: g.chapters.reduce((a, c) => a + c.beats.reduce((b, x) => b + words(x.say), 0), 0) };
}

// Crossref manda: si el DOI no existe o el título no se parece, la fuente queda marcada como falsa.
const toks = (s) => new Set(String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3));
export function titleMatch(a, b) {
  const A = toks(a), B = toks(b);
  if (!A.size || !B.size) return 0;
  let hit = 0; for (const w of A) if (B.has(w)) hit++;
  return hit / Math.min(A.size, B.size);
}
export function crossrefRef(id, m) {
  const a = m.author?.[0];
  const year = (m.published?.['date-parts'] || m.issued?.['date-parts'] || [[]])[0];
  return {
    id, doi: m.DOI, title: (m.title || [''])[0], journal: (m['container-title'] || [''])[0] || m.publisher || '',
    date: String(year[0] || ''), authors: a ? `${a.family || a.name || ''} ${(a.given || '').split(/\s+/).map((x) => x[0]).join('')}`.trim() + ((m.author?.length || 0) > 1 ? ', et al.' : '') : '',
    verified: true,
  };
}
export async function verifyRefs(refs, { fetchFn = fetch, signal, log = () => {} } = {}) {
  const out = {};
  for (const r of Object.values(refs)) {
    try {
      const res = await fetchFn(`https://api.crossref.org/works/${encodeURIComponent(r.doi)}`, { signal, headers: { 'User-Agent': 'ReelForge (desktop app)' } });
      if (!res.ok) throw new Error(`Crossref ${res.status}`);
      const m = (await res.json()).message;
      const ok = !r.title || titleMatch(r.title, m.title?.[0] || '') >= 0.5;
      out[r.id] = ok ? crossrefRef(r.id, m) : { ...r, verified: false };
      log(`${ok ? '✔' : '✖'} ${r.doi} ${ok ? out[r.id].title.slice(0, 70) : '(el título no coincide)'}`);
    } catch (e) {
      if (signal?.aborted) throw e;
      out[r.id] = { ...r, verified: false };
      log(`✖ ${r.doi}: ${e.message}`);
    }
  }
  return out;
}
// Fuentes que el usuario pega (un DOI por línea) → metadatos reales de Crossref.
export async function refsFromDois(text, opts) {
  const dois = [...new Set(String(text || '').match(/10\.\d{4,9}\/[^\s"<>,;]+/g) || [])].map((d) => d.replace(/[.)\]]+$/, ''));
  const got = await verifyRefs(Object.fromEntries(dois.map((d, i) => [`f${i + 1}`, { id: `f${i + 1}`, doi: d }])), opts);
  return Object.values(got).filter((r) => r.verified);
}

// Escribe el guion con la IA: primero el plan, luego capítulo por capítulo (así el largo sí se cumple).
export async function writeGuion({ topic, minutes = 12, notes = '', dois = '', look = 'pizarra', anim = 'limpio', elements = [], channel = '' }, { askJson, signal, log = () => {}, fetchFn } = {}) {
  minutes = Math.min(30, Math.max(MIN_MINUTES, Number(minutes) || 12));
  const given = dois ? await refsFromDois(dois, { fetchFn, signal, log }) : [];
  log(`Plan del video (${minutes} min)…`);
  const outline = await askJson(outlinePrompt({ topic, minutes, notes, refs: given, channel }), { signal, log, agent: true });
  outline.refs = given.length ? given : (outline.refs || []).map((r) => ({ ...r, id: slug(r.id || r.doi) }));
  outline.chapters = (outline.chapters || []).slice(0, 14);
  if (!given.length && outline.refs.length) {
    log('Comprobando en Crossref las fuentes que propuso la IA…');
    const checked = await verifyRefs(Object.fromEntries(outline.refs.map((r) => [r.id, r])), { fetchFn, signal, log });
    outline.refs = Object.values(checked).filter((r) => r.verified);
  }
  const totalMin = outline.chapters.reduce((a, c) => a + (Number(c.minutes) || 1), 0) || 1;
  const chapters = [];
  for (const [i, ch] of outline.chapters.entries()) {
    const wordsTarget = Math.max(60, Math.round(((Number(ch.minutes) || 1) / totalMin) * minutes * WPM * 1.05));
    log(`Capítulo ${i + 1}/${outline.chapters.length}: ${ch.name} (~${wordsTarget} palabras)…`);
    const r = await askJson(styleBrief({ style: anim, elements }) + chapterPrompt({ outline, chapter: ch, index: i, wordsTarget, prevLast: chapters.at(-1)?.beats.at(-1)?.say }), { signal, log, agent: true });
    chapters.push({ id: ch.id, name: ch.name, beats: r.beats || [] });
  }
  return saveGuion({ ...outline, topic, minutes, look, anim, elements, channel, chapters, refs: outline.refs });
}

// ── chat por capas: la IA arma el video una capa a la vez y el autor aprueba o corrige cada una ──
export const LAYERS = [['idea', 'Idea'], ['indice', 'Índice'], ['fuentes', 'Fuentes'], ['capitulos', 'Capítulos'], ['estilo', 'Estilo'], ['video', 'Video']];
const LAYER_IDS = LAYERS.map((l) => l[0]);
export const chatPath = (id) => join(projectDir(id), 'chat.json');
export const loadLongChat = (id) => (id && existsSync(chatPath(id)) ? JSON.parse(readFileSync(chatPath(id), 'utf8')) : { layer: 'idea', messages: [] });
export function saveLongChat(id, c) { mkdirSync(projectDir(id), { recursive: true }); writeFileAtomic(chatPath(id), JSON.stringify(c, null, 2)); }

export const longChatPrompt = ({ g, layer, messages, message, minutes }) => `Eres el productor de un video largo de YouTube (divulgación científica en español de México) dentro de ReelForge.
Construyes el video con el autor en capas, una a la vez, y en cada capa le muestras lo que hiciste y le preguntas si sigue o cambia algo:
1. idea: entiende el tema, el público y el ángulo; propón 2 o 3 ganchos y la duración (10 a 30 min).
2. indice: arma el título, el gancho y los capítulos (6 a 12: "Intro" primero, "Cierre" al final).
3. fuentes: propone de 3 a 8 artículos revisados por pares con DOI exacto (o usa los DOI que dé el autor). Se comprueban en Crossref; los que no existen se descartan.
4. capitulos: escribe los capítulos (uno, varios o todos, según pida el autor) y reescribe los que quiera cambiar.
5. estilo: elige el estilo visual: ${Object.entries(LOOKS).map(([k, v]) => `${k} (${v.label})`).join(', ')}. Y la animación (la misma lista de estilos de los reels): ${Object.entries(STYLES).map(([k, v]) => `${k} (${v.label})`).join(', ')}.
6. video: dile que ya puede grabar su voz por frase (opcional) y pulsar «🎬 Generar video».
No te saltes capas salvo que el autor lo pida. Habla corto y directo; no repitas el contenido de la capa en tu respuesta, el autor ya lo ve en pantalla.

Capa actual: ${layer}
Estado del video:
${g ? JSON.stringify({ title: g.title, hook: g.hook, minutes: g.minutes, look: g.look, plan: (g.plan || []).map((c, i) => `${i}. ${c.name} (${c.minutes} min)${g.chapters.some((x) => slug(x.name) === slug(c.name)) ? ' ✔ escrito' : ''}`), refs: Object.values(g.refs).map((r) => `${r.id}: ${r.title} (${r.date}) doi ${r.doi}`) }, null, 1) : '(aún no hay video; duración sugerida ' + minutes + ' min)'}

Conversación:
${messages.slice(-14).map((m) => `${m.role === 'user' ? 'Autor' : 'Tú'}: ${m.text}`).join('\n')}
Autor: ${message}

Responde SOLO JSON: {"reply":"lo que le dices al autor","do":[acciones]}. Acciones posibles (pon sólo las que el autor aprobó o pidió, o ninguna si sigues conversando):
{"op":"outline","topic":"tema","minutes":12,"title":"máx 70 caracteres","thumb":"2 a 4 palabras","hook":"pregunta o paradoja","tags":["..."],"chapters":[{"name":"Nombre corto","goal":"qué se cuenta","minutes":1.5}]}
{"op":"refs","refs":[{"id":"corto","doi":"10.xxxx/...","title":"","authors":"Primer autor, et al.","date":"año","journal":""}]}
{"op":"write","chapters":[índices del plan] o "all","notes":"indicaciones del autor para esos capítulos (opcional)"}
{"op":"look","look":"clave del estilo"}
{"op":"anim","anim":"clave de la animación"}
{"op":"layer","layer":"${LAYER_IDS.join('|')}"} (para avanzar o volver de capa sin cambiar nada)`;

// Aplica las acciones de la IA sobre el guion. askJson escribe los capítulos; fetchFn comprueba DOI en Crossref.
export async function applyLongChat(g, ops, { askJson, signal, log = () => {}, fetchFn, channel = '' } = {}) {
  let layer = null;
  for (const o of (Array.isArray(ops) ? ops : []).filter((x) => x && typeof x === 'object')) {
    if (o.op === 'outline' && Array.isArray(o.chapters) && o.chapters.length) {
      const minutes = Math.min(30, Math.max(MIN_MINUTES, Number(o.minutes) || g?.minutes || 12));
      const keep = g ? g.chapters.filter((c) => o.chapters.some((p) => slug(p.name) === slug(c.name))) : [];
      g = saveGuion({ ...(g || { look: 'pizarra', channel }), id: g?.id || o.title, title: o.title || g?.title, thumb: o.thumb ?? g?.thumb, hook: o.hook ?? g?.hook, tags: o.tags || g?.tags, topic: o.topic || g?.topic, minutes, plan: o.chapters, chapters: keep });
      log(`✔ Índice: ${g.plan.length} capítulos, ${minutes} min`); layer = 'fuentes';
    } else if (o.op === 'refs' && g && Array.isArray(o.refs)) {
      const cand = Object.fromEntries(o.refs.filter((r) => r?.doi).map((r) => [slug(r.id || r.doi), { ...r, id: slug(r.id || r.doi) }]));
      const ok = Object.values(await verifyRefs(cand, { fetchFn, signal, log })).filter((r) => r.verified);
      g = saveGuion({ ...g, refs: { ...g.refs, ...Object.fromEntries(ok.map((r) => [r.id, r])) } });
      log(`✔ Fuentes comprobadas: ${ok.length} de ${Object.keys(cand).length}`); if (ok.length) layer = 'capitulos';
    } else if (o.op === 'write' && g?.plan?.length) {
      const plan = g.plan, idx = o.chapters === 'all' ? plan.map((_, i) => i) : (Array.isArray(o.chapters) ? o.chapters : [o.chapters]).map(Number).filter((i) => plan[i]);
      const totalMin = plan.reduce((a, c) => a + c.minutes, 0) || 1, outline = { ...g, chapters: plan, refs: Object.values(g.refs) };
      const written = Object.fromEntries(g.chapters.map((c) => [slug(c.name), c]));
      for (const i of idx) {
        const ch = plan[i], wordsTarget = Math.max(60, Math.round((ch.minutes / totalMin) * g.minutes * WPM * 1.05));
        log(`Capítulo ${i + 1}/${plan.length}: ${ch.name} (~${wordsTarget} palabras)…`);
        const prev = plan[i - 1] && written[slug(plan[i - 1].name)];
        const r = await askJson(chapterPrompt({ outline, chapter: ch, index: i, wordsTarget, prevLast: prev?.beats.at(-1)?.say }) + (o.notes ? `\nIndicaciones del autor para este capítulo: ${o.notes}` : ''), { signal, log, agent: true });
        written[slug(ch.name)] = { name: ch.name, beats: r.beats || [] };
        g = saveGuion({ ...g, chapters: plan.map((c) => written[slug(c.name)]).filter(Boolean) });
      }
      if (plan.every((c) => written[slug(c.name)])) layer = 'estilo';
    } else if (o.op === 'anim' && g && STYLES[o.anim]) {
      g = saveGuion({ ...g, anim: o.anim }); log(`✔ Animación: ${STYLES[o.anim].label}`); layer = 'video';
    } else if (o.op === 'look' && g && LOOKS[o.look]) {
      g = saveGuion({ ...g, look: o.look }); log(`✔ Estilo: ${LOOKS[o.look].label}`); layer = 'video';
    } else if (o.op === 'layer' && LAYER_IDS.includes(o.layer)) layer = o.layer;
  }
  return { g, layer };
}

// ── textos para YouTube ──
export function chapterStarts(totals) { let t = 0; return totals.map((d) => { const s = t; t += d; return s; }); }
export function description(g, starts) {
  const refs = Object.values(g.refs);
  return [
    g.hook,
    '',
    'Capítulos:',
    ...g.chapters.map((c, i) => `${fmtTime(starts[i] || 0)} ${c.name}`),
    ...(refs.length ? ['', 'Fuentes:', ...refs.map((r) => `• ${r.authors} (${r.date}). ${r.title}. ${r.journal}. https://doi.org/${r.doi}`)] : []),
    ...(imgs(g).length ? ['', 'Imágenes y figuras (licencias libres):', ...imgs(g).map((v) => `• ${v.cap}: ${v.credit}, ${v.license} (${v.src || SOURCES[0]}). ${v.link}`)] : []),
  ].join('\n');
}
const imgs = (g) => [...new Map(g.chapters.flatMap((c) => c.beats.map((b) => b.v)).filter((v) => v.t === 'img' && v.file).map((v) => [v.file, v])).values()];

// Dibujos SVG de la IA: sólo figuras y texto, sin scripts, estilos, enlaces ni colores (el estilo los pinta).
const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text']);
const SVG_ATTRS = new Set(['viewbox', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'transform', 'class', 'font-size', 'text-anchor', 'stroke-width']);
export function cleanSvg(src) {
  src = String(src || '').trim();
  if (src.length > 8000 || !/^<svg[\s>]/i.test(src)) return null;
  let out = '', depth = 0, shapes = 0;
  for (const m of src.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) { if (depth && m[5].trim()) out += esc(m[5].trim().slice(0, 40)); continue; }
    const tag = m[2].toLowerCase();
    if (!SVG_TAGS.has(tag)) return null;
    if (m[1]) { out += `</${tag}>`; depth--; continue; }
    const attrs = [...m[3].matchAll(/([a-zA-Z][\w:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)]
      .map((a) => [a[1].toLowerCase(), a[3] ?? a[4]]).filter(([k, val]) => SVG_ATTRS.has(k) && /^[-\w.,\s#%()]*$/.test(val) && !/url|script/i.test(val))
      .map(([k, val]) => `${k === 'viewbox' ? 'viewBox' : k}="${esc(val)}"`);
    if (tag !== 'svg' && tag !== 'g' && tag !== 'text') shapes++;
    out += `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}${tag === 'svg' || tag === 'g' || tag === 'text' ? '' : ' pathLength="1"'}${m[4] ? '/' : ''}>`;
    if (!m[4]) depth++;
  }
  return depth === 0 && shapes > 0 && shapes <= 40 ? out : null;
}

export const SOURCES = ['Wikimedia Commons', 'Europe PMC'];
const UA = { 'User-Agent': 'ReelForge/0.8 (desktop video app)' };
const OPEN = /^(cc0|cc by|cc by-sa)$/i; // sin NC ni ND: se puede usar en un video con anuncios
// Figura de un artículo open access (Europe PMC). El sujeto (dos primeras palabras) debe estar en el pie de la figura.
export async function paperFigure(q, { fetchFn = fetch, signal } = {}) {
  const w = String(q || '').split(/\s+/).filter(Boolean);
  const keys = w.map((x) => slug(x).replace(/-/g, '')).filter((x) => x.length > 2);
  const query = `(${w.join(' ')}) AND OPEN_ACCESS:y AND (LICENSE:"cc by" OR LICENSE:"cc0" OR LICENSE:"cc by-sa")`;
  const r = await fetchFn(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&resultType=core&format=json&pageSize=6`, { signal, headers: UA });
  if (!r.ok) throw new Error(`Europe PMC respondió ${r.status}`);
  for (const a of ((await r.json()).resultList?.result || []).filter((a) => a.pmcid && OPEN.test(a.license || '')).slice(0, 4)) {
    const x = await fetchFn(`https://www.ebi.ac.uk/europepmc/webservices/rest/${a.pmcid}/fullTextXML`, { signal, headers: UA });
    if (!x.ok) continue;
    // La figura cuyo pie tiene más palabras de la búsqueda; el sujeto (primera palabra) es obligatorio.
    const figs = [...(await x.text()).matchAll(/<fig[\s>][\s\S]*?<\/fig>/g)].map(([fig]) => {
      const hay = slug(plain(fig.match(/<caption[^>]*>([\s\S]*?)<\/caption>/)?.[1])).replace(/-/g, '');
      return { fig, href: fig.match(/xlink:href="([^"]+)"/)?.[1], score: hay.includes(keys[0]) ? keys.filter((k) => hay.includes(k)).length : 0 };
    }).filter((f) => f.href && f.score).sort((p, q) => q.score - p.score);
    for (const { fig, href: h } of figs.slice(0, 1)) {
      const href = /\.(jpe?g|png|webp)$/i.test(h) ? h : `${h}.jpg`;
      const label = plain(fig.match(/<label>([\s\S]*?)<\/label>/)?.[1]) || 'figura';
      const who = String(a.authorString || '').split(',')[0].trim();
      return {
        url: `https://pmc.ncbi.nlm.nih.gov/articles/instance/${a.pmcid.slice(3)}/bin/${href}`, ext: href.match(/(png|webp)$/i)?.[1].toLowerCase() || 'jpg',
        credit: `${who}${/,/.test(a.authorString) ? ' et al.' : ''}, ${a.journalInfo?.journal?.title || a.journalTitle || 'artículo'} (${a.pubYear}), ${label}`.slice(0, 160),
        license: a.license.toUpperCase(), src: 'Europe PMC',
        link: a.doi ? `https://doi.org/${a.doi}` : `https://europepmc.org/article/PMC/${a.pmcid}`,
      };
    }
  }
  return null;
}
// Artículo primero si la IA pidió una figura de artículo; foto de Commons primero si pidió una foto. Si una fuente falla, prueba la otra.
// Devuelve la imagen ya descargada: si una fuente entrega otra cosa (p. ej. PMC pide un captcha), se prueba la otra; nunca se salta la verificación.
export async function findImage(v, opts = {}) {
  const { fetchFn = fetch, signal, log = () => {} } = opts;
  const order = v.de === 'foto' ? [commonsImage, paperFigure] : [paperFigure, commonsImage];
  for (const fn of order) {
    const hit = await fn(v.q, opts).catch((e) => { log(`⚠ ${e.message}`); return null; });
    if (!hit) continue;
    const res = await fetchFn(hit.url, { signal, headers: UA }).catch(() => null);
    const buf = res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
    if (isImage(buf)) return { ...hit, buf };
    log(`⚠ ${hit.src} no entregó la imagen (${res ? 'pidió verificación o respondió ' + res.status : 'sin conexión'}); pruebo otra fuente`);
  }
  return null;
}
// JPEG, PNG o WebP por sus primeros bytes (una página HTML con 200 no cuenta).
export const isImage = (b) => !!b && b.length > 1000 && (b[0] === 0xff && b[1] === 0xd8 || b.toString('latin1', 1, 4) === 'PNG' || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'));

// Busca en Wikimedia Commons una imagen con licencia libre y devuelve su archivo y su crédito.
const FREE = /^(cc0|public domain|pd\b|cc[ -]by(-sa)?([ -]\d(\.\d)?)?$|cc[ -]by(-sa)? \d)/i;
const plain = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
export async function commonsImage(q, opts = {}) {
  // Commons busca todas las palabras: si no hay nada, se quita la última y se reintenta.
  const w = String(q || '').split(/\s+/).filter(Boolean);
  // Las dos primeras palabras (el sujeto) deben estar en el nombre o la descripción del archivo: "Sputnik virophage" no es el satélite.
  const must = w.slice(0, 2);
  for (let n = w.length; n >= Math.min(must.length, w.length); n--) { const hit = await commonsOnce(w.slice(0, n).join(' '), { ...opts, must }); if (hit) return hit; }
  return null;
}
async function commonsOnce(q, { fetchFn = fetch, signal, must = [] } = {}) {
  const keys = must.map((x) => slug(x).replace(/-/g, '')).filter((x) => x.length > 2);
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=1600`;
  let j;
  for (let k = 0; ; k++) { // Commons limita las consultas seguidas (429 o "too busy"): se espera y se reintenta
    const r = await fetchFn(u, { signal, headers: { 'User-Agent': 'ReelForge/0.8 (desktop video app)' } });
    j = r.status === 429 ? { error: { code: 'too-busy' } } : r.ok ? await r.json() : { error: { code: `http ${r.status}` } };
    if (!/busy/.test(j.error?.code || '') || k === 4) break;
    await new Promise((ok) => setTimeout(ok, 4000 * (k + 1)));
  }
  if (j.error) throw new Error(`Commons: ${j.error.code}`);
  const pages = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index);
  for (const p of pages) {
    const ii = p.imageinfo?.[0], m = ii?.extmetadata || {};
    const lic = plain(m.LicenseShortName?.value);
    if (!ii || !/jpeg|png/.test(ii.mime) || ii.width < 500 || !FREE.test(lic)) continue;
    const hay = slug(`${p.title} ${plain(m.ImageDescription?.value)}`).replace(/-/g, '');
    if (!keys.every((k) => hay.includes(k))) continue;
    return { url: ii.thumburl || ii.url, ext: /png/.test(ii.mime) ? 'png' : 'jpg', credit: plain(m.Artist?.value).slice(0, 120) || 'Autor desconocido', license: lic, link: ii.descriptionurl, src: 'Wikimedia Commons' };
  }
  return null;
}
async function resolveImages(g, dir, { fetchFn = fetch, signal, log }) {
  let changed = false;
  for (const b of g.chapters.flatMap((c) => c.beats)) {
    if (b.v.t !== 'img' || (b.v.file && existsSync(join(dir, 'img', b.v.file)) && isImage(readFileSync(join(dir, 'img', b.v.file))))) continue;
    if (b.v.file) { changed = true; for (const k of ['file', 'credit', 'license', 'link', 'src']) delete b.v[k]; }
    const hit = await findImage(b.v, { fetchFn, signal, log });
    if (!hit) { log(`⚠ Sin imagen libre para "${b.v.q}"; se muestra el texto`); continue; }
    const file = `${createHash('sha1').update(hit.link).digest('hex').slice(0, 16)}.${hit.ext}`;
    mkdirSync(join(dir, 'img'), { recursive: true });
    writeFileSync(join(dir, 'img', file), hit.buf);
    Object.assign(b.v, { file, credit: hit.credit, license: hit.license, link: hit.link, src: hit.src });
    log(`🖼 ${b.v.cap || b.v.q}: ${hit.credit} (${hit.license}, ${hit.src})`); changed = true;
  }
  return changed ? saveGuion(g) : g;
}

export function srt(cues) {
  const t = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  return cues.map((c, i) => `${i + 1}\n${t(c.start)} --> ${t(c.end)}\n${c.text}\n`).join('\n');
}

// ── escena: un tablero por capítulo, la cámara viaja de un cuadro al siguiente ──
const COLS = 3, GAP = 260; // cuadros de 1920×1080 en una rejilla con aire entre ellos
const cellXY = (i) => ({ x: (i % COLS) * (W + GAP), y: Math.floor(i / COLS) * (H + GAP) });

function visual(v, id, S, E, refs) {
  const d = E - S;
  const at = (k, n) => S + 0.25 + (k / Math.max(1, n)) * Math.max(0.6, d - 0.8);
  let html = '', js = '';
  switch (v.t) {
    case 'title':
      html = `<div class="ttl"><div class="tn">${esc(v.n)}</div><div class="tt">${esc(v.text)}</div></div>`;
      js = `F("#${id} .tn",{clipPath:"inset(0 100% 0 0)",x:-60},{clipPath:"inset(0 0% 0 0)",x:0,duration:.7,ease:"power4.out"},${f2(S)});wf("#${id} .tt",${f2(S + 0.3)});`;
      break;
    case 'text':
      html = `<div class="txt">${esc(v.text)}</div>`;
      js = `wf("#${id} .txt",${f2(S + 0.1)});key("#${id} .txt",${f2(S + Math.min(2.2, d * 0.45))});`;
      break;
    case 'big': {
      const big = String(v.big ?? ''), fs = big.length > 10 ? 150 : big.length > 6 ? 200 : 260;
      html = `<div class="bigw"><div class="bg" style="font-size:${fs}px">${esc(big)}</div><div class="bl">${esc(v.label)}</div></div>`;
      js = `pop("#${id} .bg",${f2(S + 0.1)});F("#${id} .bl",{opacity:0,y:20},{opacity:1,y:0,duration:.4},${f2(S + 0.5)});`;
      break;
    }
    case 'count':
      html = `<div class="bigw"><div class="bg" style="font-size:240px"><span class="cn">0</span></div><div class="bl">${esc(v.label)}</div></div>`;
      js = `fade("#${id} .bg",${f2(S + 0.05)},.2);F("#${id} .bg",{scale:.85},{scale:1,duration:${f2(Math.min(2.4, d * 0.6))},ease:"power2.out"},${f2(S + 0.15)});count("#${id} .cn",0,${v.to},${f2(S + 0.15)},${f2(Math.min(2.4, d * 0.6))});F("#${id} .bl",{opacity:0,y:20},{opacity:1,y:0,duration:.4},${f2(S + 0.6)});`;
      break;
    case 'dots': {
      const cols = Math.ceil(Math.sqrt(v.n * 2.6)), size = Math.min(44, Math.floor(1300 / cols) - 6);
      html = `<div class="dots" style="grid-template-columns:repeat(${cols},${size}px)">${Array.from({ length: v.n }, (_, i) => `<i class="${i < v.k ? 'in' : ''}"></i>`).join('')}</div><div class="dl">${esc(v.label)}</div>`;
      js = `F("#${id} .dots i",{opacity:0,scale:0},{opacity:1,scale:1,duration:.12,stagger:${f2(Math.min(0.012, 0.9 / v.n))}},${f2(S + 0.1)});` + (v.k ? `tl.to("#${id} .dots i.in",{backgroundColor:"var(--acc)",duration:.15,stagger:${f2(Math.min(0.01, 0.9 / v.k))}},${f2(S + 1.1)});` : '') + `F("#${id} .dl",{opacity:0},{opacity:1,duration:.4},${f2(S + 1.4)});`;
      break;
    }
    case 'bars': {
      const max = Math.max(1e-9, ...v.bars.map((b) => b.v));
      const hi = v.bars.reduce((k, b, i) => (b.v > v.bars[k].v ? i : k), 0);
      html = `<div class="bars">${v.bars.map((b, k) => `<div class="br"><span class="bn">${esc(b.l)}</span><span class="bt"><i class="bf${k === hi ? ' hi' : ''}" style="width:${(b.v / max) * 100}%"></i></span><span class="bv">${esc(b.s)}</span></div>`).join('')}</div><div class="dl">${esc(v.label)}</div>`;
      js = `F("#${id} .br",{opacity:0,x:-40},{opacity:1,x:0,duration:.4,stagger:.2},${f2(S + 0.1)});F("#${id} .bf",{scaleX:0},{scaleX:1,duration:.9,stagger:.5,ease:"power2.out"},${f2(S + 0.4)});F("#${id} .dl",{opacity:0},{opacity:1,duration:.4},${f2(S + 0.4)});`;
      break;
    }
    case 'list':
      html = `<ul class="lst">${v.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
      js = v.items.map((_, k) => `F("#${id} li:nth-child(${k + 1})",{opacity:0,x:-50},{opacity:1,x:0,duration:.4,ease:"power3.out"},${f2(at(k, v.items.length))});`).join('');
      break;
    case 'steps':
      html = `<div class="stp">${v.items.map((t, k) => `${k ? '<b class="arw">→</b>' : ''}<div class="sb">${esc(t)}</div>`).join('')}</div>`;
      js = `F("#${id} .sb",{opacity:0,y:40},{opacity:1,y:0,duration:.4,stagger:${f2(Math.max(0.3, (d - 1) / v.items.length))},ease:"back.out(1.6)"},${f2(S + 0.15)});F("#${id} .arw",{opacity:0,x:-20},{opacity:1,x:0,duration:.3,stagger:${f2(Math.max(0.3, (d - 1) / v.items.length))}},${f2(S + 0.45)});`;
      break;
    case 'timeline':
      html = `<div class="tml"><i class="tline"></i>${v.items.map((x) => `<div class="tk"><b>${esc(x.y)}</b><i></i><span>${esc(x.l)}</span></div>`).join('')}</div>`;
      js = `F("#${id} .tline",{scaleX:0},{scaleX:1,duration:${f2(Math.min(1.6, d * 0.5))},ease:"power2.inOut"},${f2(S + 0.1)});F("#${id} .tk",{opacity:0,y:30},{opacity:1,y:0,duration:.4,stagger:${f2(Math.max(0.3, (d - 1.2) / v.items.length))}},${f2(S + 0.4)});`;
      break;
    case 'compare':
      html = `<div class="cmp"><div class="ca"><b>${esc(v.a)}</b><span>${esc(v.av)}</span></div><div class="cvs">vs</div><div class="cb"><b>${esc(v.b)}</b><span>${esc(v.bv)}</span></div></div>`;
      js = `F("#${id} .ca",{opacity:0,x:-80},{opacity:1,x:0,duration:.5,ease:"power3.out"},${f2(S + 0.1)});pop("#${id} .cvs",${f2(S + 0.4)});F("#${id} .cb",{opacity:0,x:80},{opacity:1,x:0,duration:.5,ease:"power3.out"},${f2(S + d * 0.45)});`;
      break;
    case 'quote':
      html = `<div class="qt"><div class="qm">“</div><div class="qx">${esc(v.text)}</div><div class="qw">${esc(v.who)}</div></div>`;
      js = `F("#${id} .qm",{opacity:0,scale:.5,y:-40},{opacity:1,scale:1,y:0,duration:.5,ease:"back.out(1.6)"},${f2(S)});wf("#${id} .qx",${f2(S + 0.2)});fade("#${id} .qw",${f2(S + Math.min(1.6, d * 0.5))});`;
      break;
    case 'warn':
      html = `<div class="wrn"><div class="wi">!</div><div class="wt">${esc(v.text)}</div></div>`;
      js = `F("#${id} .wrn",{opacity:0,x:120},{opacity:1,x:0,duration:.5,ease:"power4.out"},${f2(S + 0.05)});pop("#${id} .wi",${f2(S + 0.25)});wf("#${id} .wt",${f2(S + 0.35)});F("#${id} .wi",{scale:1},{scale:1.18,duration:.16,yoyo:true,repeat:1,ease:"power2.out"},${f2(S + Math.min(1.8, d * 0.5))});`;
      break;
    case 'tip':
      html = `<div class="tip"><div class="tpn">${esc(v.n)}</div><div class="tpt">${esc(v.text)}</div></div>`;
      js = `pop("#${id} .tpn",${f2(S + 0.05)});wf("#${id} .tpt",${f2(S + 0.3)});key("#${id} .tpt",${f2(S + Math.min(2.2, d * 0.45))});`;
      break;
    case 'ref': {
      const r = refs[v.ref];
      html = `<div class="ref"><div class="rk">Fuente</div><div class="rj">${esc(r.journal)} · ${esc(r.date)}</div><div class="rt">${esc(r.title)}</div><div class="ra">${esc(r.authors)}</div><div class="rd">doi.org/${esc(r.doi)}</div></div>`;
      js = `F("#${id} .ref",{opacity:0,y:60,rotation:-2},{opacity:1,y:0,rotation:0,duration:.55,ease:"back.out(1.5)"},${f2(S + 0.05)});F("#${id} .ref > *",{opacity:0,y:16},{opacity:1,y:0,duration:.35,stagger:.09,ease:"power3.out"},${f2(S + 0.3)});F("#${id} .rd",{color:"var(--ink)"},{color:"var(--acc)",duration:.3},${f2(S + Math.min(2, d * 0.5))});`;
      break;
    }
    case 'svg': // los trazos se dibujan uno tras otro a lo largo de la frase y el resaltado (class a) llega al final
      html = `<figure class="ill">${v.svg}${v.cap ? `<figcaption>${esc(v.cap)}</figcaption>` : ''}</figure>`;
      js = `F("#${id} .ill [pathLength]:not(.a)",{strokeDashoffset:1},{strokeDashoffset:0,duration:.8,stagger:${f2(Math.max(0.12, (d * 0.55) / 14))},ease:"power2.inOut"},${f2(S + 0.1)});F("#${id} .ill text",{opacity:0,y:10},{opacity:1,y:0,duration:.35,stagger:.2},${f2(S + d * 0.35)});F("#${id} .ill .a",{strokeDashoffset:1},{strokeDashoffset:0,duration:.6,stagger:.15,ease:"power3.out"},${f2(S + d * 0.6)});F("#${id} .ill .f",{fillOpacity:0},{fillOpacity:.3,duration:.5},${f2(S + d * 0.6)});F("#${id} figcaption",{opacity:0},{opacity:1,duration:.4},${f2(S + 0.4)});`;
      break;
    case 'img':
      if (!v.file) { html = `<div class="txt">${esc(v.cap || '…')}</div>`; js = `wf("#${id} .txt",${f2(S + 0.1)});`; break; }
      html = `<figure class="fig"><div class="fw"><img src="assets/${esc(v.file)}" alt=""></div><figcaption><b>${esc(v.cap)}</b><span>${v.src === 'Europe PMC' ? 'Figura' : 'Imagen'}: ${esc(v.credit)} · ${esc(v.license)} · ${esc(v.src || SOURCES[0])}</span></figcaption></figure>`;
      js = `F("#${id} .fw",{clipPath:"inset(0 0 100% 0)"},{clipPath:"inset(0 0 0% 0)",duration:.7,ease:"power4.out"},${f2(S + 0.05)});F("#${id} .fw img",{scale:1.12},{scale:1,duration:${f2(Math.max(1, d))},ease:"power1.out"},${f2(S + 0.05)});F("#${id} figcaption > *",{opacity:0,y:14},{opacity:1,y:0,duration:.35,stagger:.1,ease:"power3.out"},${f2(S + 0.45)});`;
      break;
    case 'sub':
      html = `<div class="sub"><div class="sbb">▶ Suscríbete</div><div class="sbbell">🔔</div><div class="sbh">${esc(v.handle || '')}</div></div>`;
      js = `pop("#${id} .sbb",${f2(S + 0.2)});F("#${id} .sbbell",{rotation:-25},{rotation:25,duration:.18,yoyo:true,repeat:7,ease:"sine.inOut"},${f2(S + 0.9)});fade("#${id} .sbbell",${f2(S + 0.8)},.2);fade("#${id} .sbh",${f2(S + 1.2)});`;
      break;
    default: throw new Error('Plantilla desconocida: ' + v.t);
  }
  return { html, js };
}

const css = (L) => `
  :root { --bg:${L.bg}; --ink:${L.ink}; --dim:${L.dim}; --disp:"Bahnschrift",sans-serif; --mono:"Cascadia Mono",monospace; }
  @font-face { font-family:"Bahnschrift"; src:url("assets/bahnschrift.ttf"); }
  @font-face { font-family:"Cascadia Mono"; src:url("assets/CascadiaMono.ttf"); }
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:${W}px; height:${H}px; overflow:hidden; background:var(--bg); }
  #root { position:relative; width:100%; height:100%; overflow:hidden; color:var(--ink); font-family:var(--disp); background:var(--bg); }
  .layer { position:absolute; inset:0; }
  #world { position:absolute; left:0; top:0; transform-origin:0 0; }
  #board { position:absolute; left:-2000px; top:-2000px; right:-2000px; bottom:-2000px; background-image:${L.grid === 'dots' ? `radial-gradient(${L.line} 3px,transparent 3.5px)` : L.grid === 'none' ? 'none' : `linear-gradient(${L.line} 2px,transparent 2px),linear-gradient(90deg,${L.line} 2px,transparent 2px)`}; background-size:${L.grid === 'dots' ? '56px 56px' : '80px 80px'}; }
  .cell { position:absolute; width:${W}px; height:${H}px; }
  .cell > * { position:absolute; }
  .frame { inset:40px; border:2px solid color-mix(in srgb, var(--acc) 30%, transparent); border-radius:${Math.min(L.radius ?? 28, 60)}px; background:var(--bg); }
  #far { position:absolute; left:0; top:0; }
  #far svg { position:absolute; overflow:visible; fill:none; stroke:var(--acc); stroke-width:3; opacity:.09; }
  .wd2 { display:inline-block; will-change:transform; }
  .hot { color:var(--acc); }
  #wipe { z-index:40; background:var(--acc); display:flex; align-items:center; justify-content:center; }
  #wipe b { font-size:120px; font-weight:800; color:var(--bg); letter-spacing:-.02em; padding:0 160px; text-align:center; text-wrap:balance; }
  #string { left:0; top:0; overflow:visible; }
  #string path { fill:none; stroke:var(--acc); stroke-width:6; stroke-linecap:round; opacity:.55; }
  #vig { background:radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.55) 100%); z-index:25; pointer-events:none; }
  #grain { z-index:26; opacity:.07; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='240' height='240' filter='url(%23n)'/%3E%3C/svg%3E"); }
  #head { position:absolute; left:64px; right:64px; top:44px; display:flex; justify-content:space-between; align-items:center; font-size:26px; letter-spacing:.16em; text-transform:uppercase; color:var(--dim); z-index:22; }
  #head b { color:var(--ink); }
  #chap { padding:8px 20px; border:2px solid var(--acc); color:var(--acc); border-radius:4px; font-weight:700; background:color-mix(in srgb, var(--bg) 80%, transparent); }
  .cap { z-index:20; }
  .cap-line { position:absolute; left:160px; right:160px; top:900px; font-size:48px; font-weight:700; line-height:1.15; text-align:center; text-wrap:balance; }
  .wd { display:inline-block; text-shadow:0 0 18px var(--bg), 0 4px 16px rgba(0,0,0,.6); }
  #bar { position:absolute; left:0; bottom:0; height:6px; width:100%; background:var(--acc); transform-origin:left center; z-index:30; }
  .ttl { left:0; right:0; top:220px; text-align:center; }
  .tn { font-size:260px; font-weight:800; line-height:1; color:transparent; -webkit-text-stroke:4px var(--acc); }
  .tt { font-size:110px; font-weight:800; letter-spacing:-.02em; margin-top:10px; }
  .txt { left:200px; right:200px; top:240px; height:480px; display:flex; align-items:center; justify-content:center; text-align:center; font-size:104px; font-weight:800; line-height:1.05; letter-spacing:-.02em; text-wrap:balance; }
  .bigw { left:0; right:0; top:230px; text-align:center; }
  .bg { font-weight:800; color:var(--acc); line-height:1; letter-spacing:-.03em; }
  .bl { font-size:52px; margin-top:30px; padding:0 200px; text-wrap:balance; }
  .dots { left:0; right:0; top:170px; display:grid; justify-content:center; gap:6px; }
  .dots i { display:block; aspect-ratio:1; border-radius:50%; background:color-mix(in srgb, var(--dim) 45%, transparent); }
  .dl { left:0; right:0; top:770px; text-align:center; font-size:46px; }
  .bars { left:240px; right:240px; top:240px; display:flex; flex-direction:column; gap:44px; }
  .br { display:grid; grid-template-columns:340px 1fr 220px; align-items:center; gap:30px; font-size:44px; }
  .bn { text-align:right; color:var(--dim); }
  .bt { height:72px; background:color-mix(in srgb, var(--dim) 12%, transparent); border-radius:8px; overflow:hidden; }
  .bf { display:block; height:100%; background:var(--dim); border-radius:8px; transform-origin:left center; }
  .bf.hi { background:var(--acc); }
  .bv { font-weight:800; font-size:54px; }
  .lst { left:0; right:0; top:190px; list-style:none; display:flex; flex-direction:column; align-items:center; gap:30px; }
  .lst li { font-size:70px; font-weight:700; padding:10px 40px; border-left:8px solid var(--acc); background:color-mix(in srgb, var(--dim) 10%, transparent); border-radius:6px; }
  .stp { left:120px; right:120px; top:330px; display:flex; align-items:center; justify-content:center; gap:28px; }
  .sb { flex:1; max-width:440px; min-height:260px; padding:30px; border:4px solid var(--acc); border-radius:24px; display:flex; align-items:center; justify-content:center; text-align:center; font-size:58px; font-weight:800; line-height:1.05; text-wrap:balance; }
  .arw { font-size:90px; color:var(--acc); }
  .tml { left:160px; right:160px; top:300px; height:400px; display:flex; justify-content:space-between; }
  .tline { position:absolute; left:0; right:0; top:150px; height:6px; background:var(--acc); transform-origin:left center; }
  .tk { position:relative; flex:1; display:flex; flex-direction:column; align-items:center; text-align:center; gap:24px; }
  .tk b { font-size:72px; font-weight:800; color:var(--acc); height:100px; }
  .tk i { width:36px; height:36px; border-radius:50%; background:var(--bg); border:6px solid var(--acc); }
  .tk span { font-size:40px; line-height:1.15; padding:0 16px; text-wrap:balance; }
  .cmp { left:140px; right:140px; top:250px; display:flex; align-items:center; gap:50px; }
  .ca, .cb { flex:1; min-height:440px; padding:50px; border-radius:28px; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:30px; text-align:center; border:4px solid var(--dim); }
  .cb { border-color:var(--acc); }
  .ca b, .cb b { font-size:90px; font-weight:800; } .cb b { color:var(--acc); }
  .ca span, .cb span { font-size:46px; color:var(--dim); text-wrap:balance; }
  .cvs { font-size:64px; font-weight:800; color:var(--dim); }
  .qt { left:240px; right:240px; top:200px; text-align:center; }
  .qm { font-size:260px; line-height:.8; color:var(--acc); font-family:Georgia,serif; }
  .qx { font-size:68px; font-weight:700; line-height:1.15; font-style:italic; text-wrap:balance; }
  .qw { margin-top:40px; font-family:var(--mono); font-size:30px; color:var(--dim); }
  .wrn { left:340px; right:340px; top:280px; padding:60px; border:5px solid #ffc46b; border-radius:20px; display:flex; align-items:center; gap:60px; background:rgba(255,196,107,.08); }
  .wi { flex:none; width:160px; height:160px; border-radius:50%; background:#ffc46b; color:#0c0e11; font-size:130px; font-weight:800; display:flex; align-items:center; justify-content:center; }
  .wt { font-size:84px; font-weight:800; line-height:1.05; text-wrap:balance; }
  .tip { left:240px; right:240px; top:300px; display:flex; align-items:center; gap:70px; }
  .tpn { flex:none; width:260px; height:260px; border-radius:50%; background:var(--acc); color:var(--bg); font-size:180px; font-weight:800; display:flex; align-items:center; justify-content:center; }
  .tpt { font-size:92px; font-weight:800; line-height:1.05; letter-spacing:-.02em; text-wrap:balance; }
  .fig { left:260px; right:260px; top:110px; margin:0; display:flex; flex-direction:column; align-items:center; gap:14px; }
  .fig .fw { max-width:100%; height:600px; overflow:hidden; border-radius:12px; border:3px solid var(--acc); }
  .ill { margin:0; display:flex; flex-direction:column; align-items:center; gap:18px; }
  .ill svg { width:1300px; max-width:100%; height:640px; overflow:visible; }
  .ill [pathLength] { fill:none; stroke:var(--ink); stroke-width:5; stroke-linecap:round; stroke-linejoin:round; stroke-dasharray:1; stroke-dashoffset:0; }
  .ill .a { stroke:var(--acc); stroke-width:8; }
  .ill .f { fill:var(--acc); fill-opacity:.3; }
  .ill text { fill:var(--ink); stroke:none; font:600 34px var(--disp); }
  .ill figcaption { font:600 30px/1.2 var(--disp); color:var(--ink); }
  .fig img { height:100%; width:auto; max-width:1400px; object-fit:cover; display:block; }
  .fig figcaption { text-align:center; display:flex; flex-direction:column; gap:4px; }
  .fig b { font:700 40px/1.1 var(--disp); color:var(--ink); }
  .fig span { font:400 24px/1.25 var(--mono); max-width:1300px; color:var(--dim); }
  .ref { left:220px; right:220px; top:260px; padding:44px 54px; border:3px solid var(--acc); border-radius:14px; background:color-mix(in srgb, var(--bg) 92%, transparent); text-align:center; }
  .rk { font-family:var(--mono); font-size:24px; letter-spacing:.2em; text-transform:uppercase; color:var(--acc); }
  .rj { font-size:54px; font-weight:800; margin-top:10px; }
  .rt { font-size:36px; line-height:1.2; margin-top:16px; text-wrap:balance; }
  .ra { font-family:var(--mono); font-size:24px; color:var(--dim); margin-top:14px; }
  .rd { font-family:var(--mono); font-size:26px; margin-top:8px; }
  .sub { left:0; right:0; top:220px; display:flex; flex-direction:column; align-items:center; gap:40px; }
  .sbb { font-size:110px; font-weight:800; background:#ff3b30; color:#fff; padding:30px 90px; border-radius:100px; }
  .sbbell { font-size:120px; }
  .sbh { font-size:44px; color:var(--dim); }
`;

// Una página HyperFrames por capítulo. T[i] = {start, end} de la voz de cada beat; total = duración del capítulo.
export function chapterPage(g, ch, T, total, range, accent) {
  let L = LOOKS[g.look] || LOOKS.pizarra;
  // Estilo de animación de los reels (mismo motor de looks.mjs): fondo vivo, paleta, letra, filtros de trazo y transiciones.
  let aseed = [...ch.id].reduce((a, c) => a * 17 + c.charCodeAt(0), 3) >>> 0;
  const lookJs = [];
  const A = g.anim && g.anim !== 'limpio' ? buildLook(g.anim, { theme: { ground: L.bg, ink: L.ink, accent }, themeKey: 'noche', dur: total, cuts: T.map((t) => t.start), rand: () => ((aseed = (aseed * 1103515245 + 12345) >>> 0) / 4294967296), T: (s) => lookJs.push(s) }) : null;
  let acss = '';
  if (A) {
    L = { ...L, bg: A.c.g, ink: A.c.k, dim: `color-mix(in srgb, ${A.c.k} 60%, ${A.c.g})`, grid: 'none' };
    accent = A.c.a;
    const stroke = /\.ico\{filter:(url\(#rf-[\w]+\))/.exec(A.look.css)?.[1];
    acss = `${A.baseCss} :root{--disp:${A.font.map((f) => `"${f}"`).join(',')},"Bahnschrift",sans-serif} #lookbg .world{width:100%;height:100%} #far,#board{display:none} .frame{background:color-mix(in srgb, var(--bg) 55%, transparent)} .cap-line{font-family:"Bahnschrift",sans-serif}${stroke ? ` .ill svg,.fig .fw{filter:${stroke}}` : ''}`;
  }
  const cells = [], js = [], caps = [], capJs = [], pts = [];
  ch.beats.forEach((b, i) => {
    const S = T[i].start, E = i < T.length - 1 ? T[i + 1].start : total;
    const id = `c${i}`, { x, y } = cellXY(i);
    pts.push([x + W / 2, y + H / 2]);
    const v = visual(b.v.t === 'sub' ? { ...b.v, handle: g.channel } : b.v, id, S, E, g.refs);
    cells.push(`<div id="${id}" class="cell" style="left:${x}px;top:${y}px"><div class="frame"></div>${v.html}</div>`);
    // aparece justo antes de su frase y se apaga cuando la cámara se va (sólo el protagonista brilla)
    js.push(`F("#${id}",{opacity:0},{opacity:1,duration:.35},${f2(Math.max(0, S - 0.45))});${i < T.length - 1 ? `tl.to("#${id}",{opacity:.16,duration:.5},${f2(E - 0.2)});` : ''}${v.js}`);
    if (!b.say) return;
    const ws = b.say.split(/\s+/).filter(Boolean);
    const wt = ws.map((w) => w.length + 2), sum = wt.reduce((a, c) => a + c, 0);
    let acc = 0;
    const times = ws.map((_, k) => { const t = S + (acc / sum) * (T[i].end - S); acc += wt[k]; return t; });
    caps.push(`<div id="cap-${i}" data-hf-id="cap-${i}" class="clip layer cap" data-start="${f2(Math.max(0, S - 0.05))}" data-duration="${f2(E - S)}" data-track-index="20"><p class="cap-line">${ws.map((w, k) => `<span id="w-${i}-${k}" class="wd">${esc(w)}</span>`).join(' ')}</p></div>`);
    // la frase completa se ve tenue y cada palabra se enciende al decirla: así queda centrada desde el principio
    capJs.push(ws.map((_, k) => `F("#w-${i}-${k}",{opacity:.32},{opacity:1,duration:.12,ease:"power2.out"},${(times[k] - 0.04).toFixed(3)});`).join(''));
  });
  // cámara: viaja al siguiente cuadro (alejándose un poco a medio camino) y luego empuja lento mientras se habla
  const cam = [];
  T.forEach((t, i) => {
    const { x, y } = cellXY(i), S = t.start, E = i < T.length - 1 ? T[i + 1].start : total;
    const pos = (s) => `{x:${f2(-x * s - (W * (s - 1)) / 2)},y:${f2(-y * s - (H * (s - 1)) / 2)},scale:${s}}`;
    if (i === 0) cam.push(`C(${pos(1)},0,0);`);
    else {
      const m = Math.max(0, S - 0.95), mid = cellXY(i - 1);
      cam.push(`C({x:${f2(-((mid.x + x) / 2) * 0.72 + W * 0.14)},y:${f2(-((mid.y + y) / 2) * 0.72 + H * 0.14)},scale:.72,ease:"power2.in"},.45,${f2(m)});C(${pos(1).slice(0, -1)},ease:"power2.out"},.5,${f2(m + 0.45)});`);
      cam.push(`draw("#s${i}",${f2(m)},.8);`);
    }
    cam.push(`C(${pos(1.045).slice(0, -1)},ease:"sine.inOut"},${f2(Math.max(0.5, E - S - 1))},${f2(S + 0.05)});`);
  });
  // transición propia del estilo, a media carrera de la cámara entre un beat y el siguiente
  const seams = A ? T.slice(1).map((t, k) => { const at = Math.max(0.4, t.start - 0.75), h = A.seam(k + 1, at); return h ? `<div id="seam-${k + 1}" data-hf-id="seam-${k + 1}" class="clip seam layer" data-start="${f2(at)}" data-duration="0.8" data-track-index="${6 + (k % 2)}" style="z-index:30">${h}</div>` : ''; }).join('\n  ') : '';
  // virus y células lejanas: sólo se mueven cuando viaja la cámara
  const rows = Math.ceil(T.length / COLS), fw = W + 0.35 * (COLS - 1) * (W + GAP), fh = H + 0.35 * (rows - 1) * (H + GAP);
  let seed = [...ch.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const far = Array.from({ length: 22 }, () => {
    const r = 30 + rnd() * 70, x = rnd() * fw, y = rnd() * fh, spikes = 8 + Math.floor(rnd() * 6);
    const sp = Array.from({ length: spikes }, (_, k) => { const a = (k / spikes) * Math.PI * 2; return `M${f2(Math.cos(a) * r)} ${f2(Math.sin(a) * r)}L${f2(Math.cos(a) * r * 1.35)} ${f2(Math.sin(a) * r * 1.35)}`; }).join('');
    return `<svg style="left:${f2(x)}px;top:${f2(y)}px" width="1" height="1"><circle r="${f2(r)}"/><path d="${sp}"/></svg>`;
  }).join('');
  const strings = pts.slice(1).map((p, i) => `<path id="s${i + 1}" d="M${pts[i][0]} ${pts[i][1]} L${p[0]} ${p[1]}"/>`).join('');
  const whoosh = T.slice(1).map((t, i) => `<audio id="sfx-${i}" data-hf-id="sfx-${i}" src="assets/whoosh.wav" data-start="${f2(Math.max(0, t.start - 1))}" data-duration="1.2" data-track-index="${31 + (i % 2)}" data-volume="0.1"></audio>`).join('\n');
  return `<!doctype html>
<html lang="es"><head><meta charset="UTF-8" /><meta name="viewport" content="width=${W}, height=${H}" />
<title>${esc(g.title)} · ${esc(ch.name)}</title><script src="assets/gsap.min.js"></script>
<style>${css(L)} :root { --acc:${accent}; }${acss}</style></head>
<body>
<div id="root" data-hf-id="root" data-composition-id="main" data-start="0" data-duration="${f2(total)}" data-width="${W}" data-height="${H}">
  <div id="stage" data-hf-id="stage" class="clip layer" data-start="0" data-duration="${f2(total)}" data-track-index="0">
    ${A ? `${A.defs}<div id="lookbg" data-hf-id="lookbg" class="layer">${A.bg}</div>` : ''}<div id="far" data-hf-id="far">${far}</div>
    <div id="world" data-hf-id="world"><div id="board"></div><svg id="string" width="10" height="10">${strings}</svg>${cells.join('')}</div>
    <div id="head" data-hf-id="head"><span><b>${esc(g.channel || 'Ciencia Viral')}</b></span><span id="chap">${esc(ch.name)}</span></div>
    <div id="vig" class="layer"></div><div id="grain" class="layer"></div>
    <div id="wipe" data-hf-id="wipe" class="layer"><b>${esc(ch.name)}</b></div>
  </div>
  ${seams}
  ${caps.join('\n  ')}
  <div id="barc" data-hf-id="barc" class="clip layer" data-start="0" data-duration="${f2(total)}" data-track-index="29"><div id="bar" data-hf-id="bar"></div></div>
  <audio id="voz" data-hf-id="voz" src="assets/voz.wav" data-start="0" data-duration="${f2(total)}" data-track-index="30" data-volume="1"></audio>
  <audio id="music" data-hf-id="music" src="assets/music.wav" data-start="0" data-duration="${f2(total)}" data-track-index="33" data-volume="0.1"></audio>
  ${whoosh}
</div>
<script>
(function () {
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  const F = (s, a, b, t) => tl.fromTo(s, a, b, t);
  const pop = (s, t, o = {}) => F(s, { opacity: 0, scale: .4 }, { opacity: 1, scale: 1, duration: .45, ease: "back.out(2.2)", ...o }, t);
  const fade = (s, t, d = .35) => F(s, { opacity: 0 }, { opacity: 1, duration: d }, t);
  const draw = (s, t, d = 1) => document.querySelectorAll(s).forEach((p) => { const L = p.getTotalLength ? p.getTotalLength() : 1000; F(p, { strokeDasharray: L, strokeDashoffset: L }, { strokeDashoffset: 0, duration: d, ease: "power2.inOut" }, t); });
  const C = (v, d, t) => { tl.to("#world", { ...v, duration: d }, t); tl.to("#far", { x: v.x * .35, y: v.y * .35, duration: d, ease: v.ease || "none" }, t); };
  // cascada de palabras: cada una sube con la misma curva, todas dentro de medio segundo
  const wf = (s, t) => document.querySelectorAll(s).forEach((el) => { const box = document.createElement('span'); box.append(...el.textContent.trim().split(/\\s+/).flatMap((w, k) => { const sp = document.createElement('span'); sp.className = 'wd2'; sp.textContent = w; return k ? [' ', sp] : [sp]; })); el.replaceChildren(box); const n = box.children.length; F(box.children, { opacity: 0, y: 70 }, { opacity: 1, y: 0, duration: .5, ease: "power4.out", stagger: Math.min(.07, .45 / n) }, t); });
  // revelado escalonado: la palabra más larga se enciende cuando el texto ya se leyó
  const key = (s, t) => document.querySelectorAll(s).forEach((el) => { const ws = [...el.querySelectorAll(".wd2")]; if (!ws.length) return; const k = ws.reduce((a, w) => (w.textContent.length > a.textContent.length ? w : a)); tl.to(k, { color: "var(--acc)", scale: 1.06, duration: .3, ease: "power2.out" }, t); });
  const count = (s, from, to, t, d) => { const el = document.querySelector(s); const o = { v: from }; tl.fromTo(o, { v: from }, { v: to, duration: d, ease: "power2.out", onUpdate: () => (el.textContent = Math.round(o.v).toLocaleString("es-MX")) }, t); };
  F("#head", { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: .5 }, 0.05);
  // cortinilla: entra por la derecha al final de un capítulo y sale por la izquierda al empezar el siguiente (misma dirección, corte a media carrera)
  F("#wipe", { xPercent: -25 }, { xPercent: -100, duration: .42, ease: "power4.out" }, 0);
  F("#wipe", { xPercent: 100 }, { xPercent: -25, duration: .42, ease: "power4.in", immediateRender: false }, ${f2(Math.max(0.5, total - 0.42))});
  F("#grain", { backgroundPosition: "0px 0px" }, { backgroundPosition: "240px 160px", duration: ${f2(total)}, ease: "steps(${Math.max(1, Math.round(total * 12))})" }, 0);
  F("#bar", { scaleX: ${f2(range.from)} }, { scaleX: ${f2(range.to)}, duration: ${f2(total)}, ease: "none" }, 0);
  ${cam.join('\n  ')}
  ${js.join('\n  ')}
  ${capJs.join('\n  ')}
  ${lookJs.join('\n  ')}
  window.__timelines["main"] = tl;
  tl.seek(0);
})();
</script></body></html>`;
}

export function thumbHtml(g) {
  const L = LOOKS[g.look] || LOOKS.pizarra, acc = L.accents[0];
  const text = (g.thumb || g.title).toUpperCase();
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @font-face { font-family:"Bahnschrift"; src:local("Bahnschrift"); }
  html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:${L.bg};font-family:Bahnschrift,"Segoe UI",sans-serif}
  .g{position:absolute;inset:0;background-image:linear-gradient(${L.line} 2px,transparent 2px),linear-gradient(90deg,${L.line} 2px,transparent 2px);background-size:56px 56px}
  .o{position:absolute;right:-160px;top:-160px;width:760px;height:760px;border-radius:50%;background:radial-gradient(closest-side,${acc}66,transparent)}
  .t{position:absolute;left:70px;top:70px;right:70px;bottom:130px;display:flex;align-items:center;font-size:${text.length > 22 ? 112 : 150}px;line-height:.95;font-weight:800;color:${L.ink};letter-spacing:-.02em;text-wrap:balance}
  .t span{color:${acc}}
  .c{position:absolute;left:70px;bottom:56px;font-size:34px;letter-spacing:.2em;color:${L.dim}}
  .b{position:absolute;left:0;right:0;bottom:0;height:16px;background:${acc}}
  </style></head><body><div class="g"></div><div class="o"></div>
  <div class="t"><div>${esc(text).replace(/(\S+)$/, '<span>$1</span>')}</div></div><div class="c">${esc((g.channel || '').toUpperCase())}</div><div class="b"></div></body></html>`;
}

// ── armado y render ──
async function sh(cmd, args, signal, cwd) {
  const out = [];
  const code = await runStreaming(cmd, args, { cwd, signal, onLine: (l) => out.push(l) });
  if (code !== 0) throw new Error(`${cmd} falló: ${out.slice(-4).join(' ').slice(0, 400)}`);
  return out;
}
const ffmpeg = (a, signal) => sh('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], signal);

// Pad suave original (sin samples que licenciar).
const musicArgs = (file, seconds, root) => {
  const f = (n) => (root * Math.pow(2, n / 12)).toFixed(3);
  const chord = [0, 7, 12, 16, 19].map((n, i) => `${(0.16 / (i + 1)).toFixed(3)}*sin(2*PI*${f(n)}*t)*(0.6+0.4*sin(2*PI*${(0.05 + i * 0.03).toFixed(2)}*t))`).join('+');
  return ['-f', 'lavfi', '-i', `aevalsrc='${chord}':s=48000:d=${seconds.toFixed(2)}`, '-af', `lowpass=f=2200,afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, seconds - 1.5).toFixed(2)}:d=1.5,volume=1.4`, '-ac', '2', file];
};
const whooshArgs = (file) => ['-f', 'lavfi', '-i', 'anoisesrc=d=1.2:c=pink:a=0.5', '-af', "bandpass=f=900:w=1400,volume='if(lt(t,0.7),t/0.7,(1.2-t)/0.5)':eval=frame,afade=t=out:st=0.9:d=0.3", '-ar', '48000', '-ac', '2', file];

// Una página de capítulo cuenta como editada si ya no coincide con la última que generó ReelForge.
const sha = (x) => createHash('sha1').update(x).digest('hex');
export function isEdited(cdir) {
  const f = join(cdir, 'index.html'), g = join(cdir, '.generado');
  return existsSync(f) && existsSync(g) && sha(readFileSync(f, 'utf8')) !== readFileSync(g, 'utf8').trim();
}

// ── tu voz: una toma por frase; el nombre sale del texto, así que si cambias la frase se vuelve a grabar ──
export const takeKey = (text) => createHash('sha1').update(String(text).trim()).digest('hex').slice(0, 16);
export const TAKE_KEY = /^[a-f0-9]{16}$/;
export function ownTake(dir, text) {
  const k = takeKey(text);
  for (const f of [`${k}-mejorada.mp3`, `${k}.webm`]) if (existsSync(join(dir, 'voz', f))) return join(dir, 'voz', f);
  return null;
}
export function takesList(id) {
  const g = loadGuion(id), v = join(projectDir(id), 'voz');
  return g.chapters.flatMap((ch) => ch.beats.filter((b) => b.say).map((b) => {
    const key = takeKey(b.say);
    return { ch: ch.name, say: b.say, key, rec: existsSync(join(v, `${key}.webm`)), better: existsSync(join(v, `${key}-mejorada.mp3`)) };
  }));
}

export async function buildLong(id, { render = true, only = null, log = () => {}, signal, fonts = 'C:/Windows/Fonts', fetchFn } = {}) {
  const dir = projectDir(id);
  const lint = lintGuion(loadGuion(id));
  if (lint.errors.length) throw new Error(lint.errors.join(' '));
  const g = await resolveImages(loadGuion(id), dir, { fetchFn, signal, log });
  const L = LOOKS[g.look] || LOOKS.pizarra;
  const cache = join(LONG_DIR, 'cache');
  mkdirSync(cache, { recursive: true });
  const pick = g.voice === 'config' ? null : { provider: 'edge', voice: 'es-MX-JorgeNeural', model: 'rate=+4%' };
  const voiceLine = async (text) => {
    const own = ownTake(dir, text);
    if (own) {
      const wav = own.replace(/\.[^.]+$/, '.trim.wav');
      if (!existsSync(wav) || statSync(wav).mtimeMs < statSync(own).mtimeMs) await ffmpeg(['-i', own, '-af', 'silenceremove=start_periods=1:start_threshold=-40dB,areverse,silenceremove=start_periods=1:start_threshold=-40dB,areverse,aresample=48000', '-ac', '2', wav], signal);
      return { file: wav, dur: await audioDuration(wav) };
    }
    const key = createHash('sha1').update(`${JSON.stringify(pick)}|${text}`).digest('hex').slice(0, 16);
    const mp3 = join(cache, `${key}.mp3`), wav = join(cache, `${key}.trim.wav`);
    if (!existsSync(mp3)) await synthesize(spokenEs(text), mp3, { pick, strict: !!pick });
    if (!existsSync(wav)) await ffmpeg(['-i', mp3, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,aresample=48000', '-ac', '2', wav], signal);
    return { file: wav, dur: await audioDuration(wav) };
  };
  const takes = g.chapters.flatMap((c) => c.beats.filter((b) => b.say)), mine = takes.filter((b) => ownTake(dir, b.say)).length;
  if (mine) log(`🎙 Tu voz en ${mine} de ${takes.length} frases${mine < takes.length ? ' (las demás con voz sintética)' : ''}`);
  const built = [];
  for (const [ci, ch] of g.chapters.entries()) {
    log(`🎙 Voz · ${ch.name}`);
    const lines = [];
    for (const b of ch.beats) lines.push(b.say ? await voiceLine(b.say) : null);
    const T = []; let t = 0.5;
    ch.beats.forEach((b, i) => { const dur = lines[i] ? lines[i].dur : b.hold || 4; T.push({ start: t, end: t + dur }); t += dur + (b.hold && lines[i] ? b.hold : 0) + 0.45; });
    built.push({ ch, lines, T, total: T.at(-1).end + 0.7, accent: L.accents[ci % L.accents.length] });
  }
  const grand = built.reduce((a, b) => a + b.total, 0);
  const starts = chapterStarts(built.map((b) => b.total));
  const cues = [];
  built.forEach(({ ch, T }, ci) => ch.beats.forEach((b, i) => b.say && cues.push({ start: starts[ci] + T[i].start, end: starts[ci] + T[i].end, text: b.say })));
  writeFileSync(join(dir, 'subtitulos.srt'), srt(cues));
  writeFileSync(join(dir, 'descripcion.txt'), description(g, starts));
  log(`Duración: ${fmtTime(grand)} en ${built.length} capítulos`);

  const outs = [];
  for (const [ci, { ch, lines, T, total, accent }] of built.entries()) {
    const cdir = join(dir, 'caps', ch.id), out = join(cdir, 'renders', 'cap.mp4');
    outs.push(out);
    if (only && ch.id !== only) continue;
    mkdirSync(join(cdir, 'assets'), { recursive: true });
    copyFileSync(GSAP_FILE, join(cdir, 'assets', 'gsap.min.js'));
    for (const b of ch.beats) if (b.v.t === 'img' && b.v.file) copyFileSync(join(dir, 'img', b.v.file), join(cdir, 'assets', b.v.file));
    for (const f of ['bahnschrift.ttf', 'CascadiaMono.ttf']) if (existsSync(join(fonts, f))) copyFileSync(join(fonts, f), join(cdir, 'assets', f));
    writeFileSync(join(cdir, 'hyperframes.json'), JSON.stringify({ $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' } }, null, 2));
    const said = lines.map((l, i) => (l ? i : -1)).filter((i) => i >= 0);
    const voz = join(cdir, 'assets', 'voz.wav');
    if (said.length) {
      const delays = said.map((i, k) => `[${k}:a]adelay=${Math.round(T[i].start * 1000)}|${Math.round(T[i].start * 1000)}[a${k}]`).join(';');
      await ffmpeg([...said.flatMap((i) => ['-i', lines[i].file]), '-filter_complex', `${delays};${said.map((_, k) => `[a${k}]`).join('')}amix=inputs=${said.length}:normalize=0,apad=whole_dur=${total.toFixed(2)}[o]`, '-map', '[o]', '-ar', '48000', '-ac', '2', voz], signal);
    } else await ffmpeg(['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${total.toFixed(2)}`, voz], signal);
    await ffmpeg(musicArgs(join(cdir, 'assets', 'music.wav'), total, [110, 98, 123.5, 104][ci % 4]), signal);
    await ffmpeg(whooshArgs(join(cdir, 'assets', 'whoosh.wav')), signal);
    const page = chapterPage(g, ch, T, total, { from: starts[ci] / grand, to: (starts[ci] + total) / grand }, accent);
    // Un capítulo con la misma página que su último render no se vuelve a renderizar.
    const done = !isEdited(cdir) && existsSync(out) && existsSync(join(cdir, '.generado')) && readFileSync(join(cdir, '.generado'), 'utf8') === sha(page);
    if (isEdited(cdir)) log(`✏ ${ch.name}: conservo tu edición de HyperFrames (borra la edición para regenerarla)`);
    else { writeFileSync(join(cdir, 'index.html'), page); writeFileSync(join(cdir, '.generado'), sha(page)); }
    if (!render) continue;
    if (done) { log(`✔ ${ch.name}: sin cambios, uso el render anterior`); continue; }
    mkdirSync(join(cdir, 'renders'), { recursive: true });
    const t0 = Date.now();
    log(`🎬 Render ${ci + 1}/${built.length} · ${ch.name} (${fmtTime(total)})`);
    await sh(process.execPath, [HF_BIN, 'render', '.', '-o', 'renders/cap.mp4', '-f', '30', '-q', 'delivery', '--format', 'mp4'], signal, cdir);
    log(`✔ ${ch.name} en ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  if (!render || only) return { seconds: grand, starts, dir };
  // une y masteriza a -14 LUFS (lo que normaliza YouTube), pico a -1 dBTP
  log('Uniendo capítulos y masterizando a -14 LUFS…');
  const list = join(dir, 'concat.txt');
  writeFileSync(list, outs.map((o) => `file '${o.replace(/\\/g, '/')}'`).join('\n'));
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', join(dir, 'final.mp4')], signal);
  log(`✅ ${join(dir, 'final.mp4')}`);
  return { seconds: grand, starts, dir, file: join(dir, 'final.mp4') };
}

// QA del video terminado (los mismos medidores que el bot de Shorts, con reglas de video largo).
export function scoreLong({ info, measures = {} }) {
  const checks = [];
  const add = (ok, label, detail = '') => checks.push({ ok, label, detail });
  add(info.width === 1920 && info.height === 1080, 'Formato 16:9 a 1080p', `${info.width}×${info.height}`);
  add(info.duration >= MIN_MINUTES * 60, `Dura más de ${MIN_MINUTES} min`, fmtTime(info.duration));
  add(info.hasAudio, 'Tiene sonido');
  if (measures.lufs != null) add(measures.lufs >= -15.5 && measures.lufs <= -12.5, 'Volumen de YouTube (-14 LUFS)', `${measures.lufs} LUFS`);
  if (measures.peak != null) add(measures.peak <= -0.5, 'Sin saturación', `pico ${measures.peak} dBFS`);
  const quiet = (measures.silences || []).filter((d) => d >= 2.5);
  add(!quiet.length, 'Sin silencios largos', quiet.length ? `${quiet.length} tramo(s)` : '');
  const blacks = (measures.black || []).filter((b) => b.end - b.start >= 0.5 && b.start > 0.2);
  add(!blacks.length, 'Sin pantallas en negro', blacks.map((b) => `${fmtTime(b.start)}`).join(', '));
  const frozen = (measures.freezes || []).filter((d) => d >= 6);
  add(!frozen.length, 'La imagen no se queda quieta más de 6 s', frozen.length ? `${frozen.length} tramo(s)` : '');
  return { ok: checks.every((c) => c.ok), checks };
}
