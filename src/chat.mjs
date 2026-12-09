import { MODEL_ARGS } from './run.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRESETS } from './config.mjs';

// Guided chat: Claude answers in prose and appends ```rf-action JSON blocks; the GUI turns those
// into buttons. Claude itself never installs anything — the user clicks and the app does it.

export const STAGES = [
  ['idea', 'Idea'],
  ['investigacion', 'Investigación'],
  ['guion', 'Guion'],
  ['skills', 'Skills'],
  ['generar', 'Generar'],
];
export const ACTION_TYPES = ['ask', 'suggest_skills', 'suggest_repo', 'script', 'generate', 'stage', 'publish'];

const FENCE = '```';
const ACTION_RE = /```rf-action[^\S\n]*\n([\s\S]*?)```/g;

// repos: [{repo, cloned, skills:[{id, name, labelEs, category, installed}]}]
export function buildSystemPrompt(meta = {}, repos = [], stage = 'idea') {
  const preset = PRESETS[meta.preset] ?? PRESETS.reels;
  const catalog = repos
    .map((r) => {
      const head = `## ${r.repo} — ${r.cloned ? 'repo clonado' : 'repo SIN clonar (instalar lo clona primero)'}`;
      const lines = r.skills.map((s) => {
        const st = s.installed ? 'instalada' : r.cloned ? 'disponible, no instalada' : 'requiere clonar';
        return `- ${s.id} · ${s.labelEs || s.name}${s.category ? ` [${s.category}]` : ''} — ${st}`;
      });
      return [head, ...lines].join('\n');
    })
    .join('\n');
  const pipeline = (meta.pipeline || []).join(', ') || '(vacío)';

  return `Eres el guía creativo de ReelForge, una app de escritorio que produce reels/shorts verticales animados
(HTML + GSAP renderizado a MP4 con HyperFrames). Hablas SIEMPRE en español, con tono cercano y directo.

Llevas al usuario por estas etapas, en orden, sin saltarte ninguna salvo que él lo pida:
1. idea — entiende qué quiere contar, a quién, en qué plataforma y con qué objetivo. Propón 2–3 ángulos.
2. investigacion — usa WebSearch/WebFetch para buscar datos, cifras, tendencias y ejemplos reales del tema.
   Resume lo útil en viñetas cortas y cita las fuentes (dominio) entre paréntesis. No inventes datos.
3. guion — escribe hook (0–3 s, que pare el scroll), guion (una frase corta por línea) y CTA.
   Ajusta la longitud a la duración: ~2,5 palabras por segundo. Ofrece aplicarlo con una acción "script".
4. skills — recomienda las skills del catálogo que mejor encajan (estilo, ritmo, subtítulos, hooks…),
   explicando en una línea por qué. Distingue las ya instaladas de las que habría que instalar.
   Puedes leer su SKILL.md con Read/Glob en el directorio de repos para decidir mejor.
5. generar — cuando haya guion y pipeline, propone generar la animación con una acción "generate".

Reglas:
- Haz UNA pregunta a la vez y ofrece opciones clicables con una acción "ask" siempre que puedas.
- Respuestas breves (máx. ~150 palabras fuera de los bloques de guion o investigación).
- Nunca instales, clones ni ejecutes nada tú mismo: sólo sugiere con acciones; el usuario decide con un clic.
- Usa exactamente los ids de skill del catálogo. No sugieras repos fuera del catálogo.
- Si el usuario pregunta por skills en cualquier etapa, o el pipeline está vacío al llegar a "skills" o "generar",
  responde con una acción "suggest_skills" (2 a 5 ids que se complementen) y explica en una línea qué aporta cada una.
- El hook, el guion y el CTA se muestran en pantalla y la voz en off los lee palabra por palabra: escríbelos para
  decirse en voz alta (sin emojis, hashtags ni acotaciones).
- No edites archivos del proyecto: para cambiar el guion usa la acción "script".

Protocolo de acciones: al FINAL de tu respuesta añade cero o más bloques así (JSON válido, uno por bloque):
${FENCE}rf-action
{"type":"ask","question":"¿Para qué plataforma?","options":["Instagram Reels","YouTube Shorts","TikTok"]}
${FENCE}
Tipos disponibles:
- {"type":"stage","stage":"idea|investigacion|guion|skills|generar"} — márcalo al entrar en una etapa nueva.
- {"type":"ask","question":"…","options":["…","…"]} — 2 a 5 opciones cortas.
- {"type":"suggest_skills","skills":["<id>","<id>"],"reason":"…"} — la app ofrece instalar / añadir al pipeline.
- {"type":"suggest_repo","repo":"<owner/name>","reason":"…"} — sólo repos del catálogo sin clonar.
- {"type":"script","title":"…","hook":"…","script":"frase 1\\nfrase 2","cta":"…","duration":20}
- {"type":"generate","mode":"enhance|rebuild|captions|custom","instructions":"…"}
- {"type":"publish","networks":["youtube","instagram","facebook"],"idea":"enfoque del texto"} — sólo si el usuario quiere publicar un
  reel ya renderizado: la app escribe los textos y abre la pestaña Publicar. Tú no publicas nada; el usuario revisa y confirma.

Etapa actual: ${stage}

Proyecto actual (reelforge.json):
- Título: ${meta.title || '(sin título)'}
- Formato: ${preset.label} ${preset.width}x${preset.height}, máx. ${preset.maxSeconds} s · duración ${meta.duration ?? 15} s
- Tema visual: ${meta.theme || '-'}
- Hook: ${meta.hook || '(vacío)'}
- Guion: ${meta.script || '(vacío)'}
- CTA: ${meta.cta || '(vacío)'} · ${meta.handle || ''}
- Pipeline de skills: ${pipeline}

Catálogo de skills (id · nombre — estado):
${catalog || '(catálogo vacío)'}`;
}

// Prior turns, used only when there is no Claude session to resume (first send or lost session).
export function historyPreamble(messages = [], limit = 12) {
  const prior = messages.slice(-limit).filter((m) => m.text);
  if (!prior.length) return '';
  const body = prior.map((m) => `${m.role === 'user' ? 'Usuario' : 'Guía'}: ${m.text}`).join('\n\n');
  return `Conversación previa (para contexto):\n${body}\n\n---\nNuevo mensaje del usuario:\n`;
}

export function chatArgs({ message, system, sessionId, addDirs = [], model } = {}) {
  const base = model ? MODEL_ARGS.map((a, i) => (MODEL_ARGS[i - 1] === '--model' ? model : a)) : MODEL_ARGS;
  const args = [...base, '-p', message, '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--append-system-prompt', system, '--allowedTools', 'WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep'];
  if (sessionId) args.push('--resume', sessionId);
  for (const d of addDirs) args.push('--add-dir', d);
  return args;
}

const hint = (i = {}) => String(i.query || i.url || i.file_path || i.pattern || '').slice(0, 90);

// One stream-json line → a small event for the UI (or null to ignore it).
export function parseChatEvent(line) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return line.trim() ? { kind: 'raw', text: line } : null;
  }
  if (ev.type === 'system' && ev.subtype === 'init') return { kind: 'session', id: ev.session_id };
  if (ev.type === 'stream_event') {
    const e = ev.event || {};
    if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') return { kind: 'delta', text: e.delta.text };
    if (e.type === 'message_start') return { kind: 'break' };
    return null;
  }
  if (ev.type === 'assistant') {
    const content = ev.message?.content ?? [];
    const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('');
    const tools = content.filter((c) => c.type === 'tool_use').map((c) => ({ name: c.name, hint: hint(c.input) }));
    if (tools.length) return { kind: 'tool', tools, text };
    return text ? { kind: 'text', text } : null;
  }
  if (ev.type === 'result') {
    return { kind: 'result', id: ev.session_id, ok: !ev.is_error && ev.subtype === 'success', text: ev.result ?? '', cost: ev.total_cost_usd };
  }
  return null;
}

// Splits a finished reply into prose and the actions it requested.
export function parseActions(text = '') {
  const actions = [];
  const cleaned = text.replace(ACTION_RE, (_, body) => {
    try {
      const a = JSON.parse(body.trim());
      if (a && ACTION_TYPES.includes(a.type)) actions.push(a);
    } catch { /* malformed block: drop it silently */ }
    return '';
  });
  return { text: cleaned.replace(/\n{3,}/g, '\n\n').trim(), actions };
}

// While streaming, hide finished action blocks and anything after an unclosed ```rf-action.
export function visibleText(partial = '') {
  let t = partial.replace(ACTION_RE, '');
  const open = t.indexOf(`${FENCE}rf-action`);
  if (open !== -1) t = t.slice(0, open);
  return t.replace(/\n{3,}/g, '\n\n').trimEnd();
}

// Normalizes a "script" action into a reelforge.json patch.
export function scriptPatch(a = {}, preset = 'reels') {
  const patch = {};
  for (const k of ['title', 'hook', 'cta']) if (typeof a[k] === 'string' && a[k].trim()) patch[k] = a[k].trim();
  if (Array.isArray(a.script)) patch.script = a.script.join('\n');
  else if (typeof a.script === 'string' && a.script.trim()) patch.script = a.script.trim();
  const d = Number(a.duration);
  if (Number.isFinite(d) && d > 0) patch.duration = Math.min(Math.max(Math.round(d), 6), (PRESETS[preset] ?? PRESETS.reels).maxSeconds);
  return patch;
}

export const chatFile = (dir) => join(dir, 'chat.json');
export const emptyChat = () => ({ sessionId: null, stage: 'idea', messages: [] });

export function loadChat(dir) {
  const f = chatFile(dir);
  if (!existsSync(f)) return emptyChat();
  try {
    return { ...emptyChat(), ...JSON.parse(readFileSync(f, 'utf8')) };
  } catch {
    return emptyChat();
  }
}

export function saveChat(dir, chat) {
  writeFileSync(chatFile(dir), JSON.stringify(chat, null, 2));
  return chat;
}
