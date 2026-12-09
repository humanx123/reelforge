import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MODEL_ARGS } from './run.mjs';
import { join } from 'node:path';
import { HF_BIN, PRESETS } from './config.mjs';
import { runStreaming, which } from './run.mjs';
import { skillDir, repoDir } from './skills.mjs';
import { askJson } from './llm.mjs';
import { splitScript } from './project.mjs';

// The phrases that must be on screen word for word, because the voice-over reads exactly these.
export function screenPhrases(meta) {
  return [meta.hook, ...splitScript(meta.script || ''), meta.cta].map((p) => String(p || '').trim()).filter(Boolean);
}

// Phrases of the project missing from the html. Case, accents and punctuation are ignored, so uppercase
// via CSS or "..." instead of "…" still count; a shortened or reworded phrase does not.
const normText = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function missingPhrases(html, meta) {
  const page = normText(String(html).replace(/<[^>]+>/g, ' '));
  return screenPhrases(meta).filter((p) => !page.includes(normText(p)));
}

// 0..1, from the edit distance between the normalized strings.
function similarity(a, b) {
  a = normText(a); b = normText(b);
  if (!a || !b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

// Models often copy a phrase with a small slip ("DA CLASES" for "Das clases"). A text on screen that is almost
// the same as a missing phrase is replaced by the exact phrase, keeping it in capitals when it was in capitals.
export function fixNearPhrases(html, meta) {
  const notes = [];
  let out = html;
  for (const phrase of missingPhrases(out, meta)) {
    const texts = new Set();
    for (const m of out.matchAll(/>([^<>]{4,})</g)) texts.add(m[1].trim());
    for (const m of out.matchAll(/data-text="([^"]{4,})"/g)) texts.add(m[1].trim());
    const near = [...texts].filter((t) => t && similarity(t, phrase) >= 0.8);
    for (const t of near) {
      const exact = t === t.toUpperCase() ? phrase.toUpperCase() : phrase;
      out = out.split(t).join(exact.replace(/"/g, '&quot;'));
    }
    if (near.length) notes.push(`texto corregido al guion: "${phrase.slice(0, 50)}"`);
  }
  return { html: out, notes };
}

export const MODES = {
  enhance: 'Mejora la composición existente: más ritmo, transiciones y jerarquía visual, sin cambiar el texto.',
  rebuild: 'Reconstruye index.html desde cero a partir de reelforge.json aplicando las skills del pipeline.',
  captions: 'Añade subtítulos palabra a palabra sincronizados al guion (estilo karaoke) dentro de la composición.',
  custom: '',
};

export function buildPrompt(meta, skills, { mode = 'enhance', instructions = '' } = {}) {
  const preset = PRESETS[meta.preset] ?? PRESETS.reels;
  const skillLines = skills.length
    ? skills.map((s) => `- ${s.name} (${s.repo}, motor ${s.engine}): lee ${join(skillDir(s), 'SKILL.md')}`).join('\n')
    : '- (ninguna: usa tu criterio de motion design)';
  return `Estás editando un reel vertical de ReelForge en el directorio actual (HyperFrames: HTML + GSAP → MP4).

Datos del proyecto (reelforge.json):
- Título: ${meta.title}
- Hook (0–3 s): ${meta.hook}
- Guion: ${meta.script}
- CTA: ${meta.cta} · ${meta.handle}
- Formato: ${preset.label} ${preset.width}x${preset.height} @ ${preset.fps} fps, ${meta.duration} s
- Idioma: ${meta.lang}${meta.endImage ? `\n- Logo o imagen final: ${meta.endImage} (muéstralo en los últimos 3 s, centrado y sin deformar; no lo pongas al inicio)` : ''}

Skills a aplicar, en orden (lee cada SKILL.md antes de tocar nada y sigue sus reglas de estilo, ritmo y hooks;
si una skill asume Remotion, Python o APIs externas, extrae sólo sus principios de diseño y aplícalos en HyperFrames):
${skillLines}

Tarea: ${MODES[mode] || ''} ${instructions}

Contrato obligatorio (ver CLAUDE.md): composición raíz data-composition-id="main", cada clip con class="clip",
data-start, data-duration, data-track-index y data-hf-id único; animación sólo en la timeline GSAP pausada
window.__timelines["main"] con fromTo; GSAP local en assets/gsap.min.js; sin red, sin setTimeout.
No ejecutes scripts de los repos de skills. Al terminar ejecuta:
  node "${HF_BIN}" lint .
  node "${HF_BIN}" check .
y corrige hasta que ambos pasen. Responde con un resumen corto en español de lo que cambiaste.`;
}

export function claudeArgs(prompt, skills, { model } = {}) {
  const dirs = [...new Set(skills.map((s) => repoDir(s.repo)))];
  const args = [...MODEL_ARGS, '-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(node:*)'];
  for (const d of dirs) args.push('--add-dir', d);
  if (model) args.push('--model', model);
  return args;
}

// Turns stream-json events into short human log lines.
export function describeEvent(line) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return line;
  }
  if (ev.type === 'assistant') {
    return (ev.message?.content ?? [])
      .map((c) => (c.type === 'text' ? c.text.trim() : c.type === 'tool_use' ? `⚙ ${c.name} ${toolHint(c.input)}` : ''))
      .filter(Boolean)
      .join('\n') || null;
  }
  if (ev.type === 'result') return `✔ Claude terminó (${ev.subtype}${ev.total_cost_usd != null ? `, $${ev.total_cost_usd.toFixed(3)}` : ''})`;
  return null;
}

const toolHint = (i = {}) => String(i.file_path || i.command || i.pattern || '').slice(0, 80);

export async function generate(dir, meta, skills, opts = {}, onLine = () => {}) {
  const bin = (await which('claude')) || 'claude';
  const prompt = buildPrompt(meta, skills, opts);
  return runStreaming(bin, claudeArgs(prompt, skills, opts), {
    cwd: dir,
    signal: opts.signal,
    onLine: (l) => {
      const msg = describeEvent(l);
      if (msg) for (const part of msg.split('\n')) onLine(part);
    },
  });
}

// Generation through an OpenAI-compatible server (no Claude Code, so no file tools): the model returns the whole
// index.html in one JSON answer, ReelForge writes it and runs the same lint/check as the Claude path.
export function apiPrompt(meta, current, { mode = 'enhance', instructions = '' } = {}) {
  return `Eres un director de motion graphics. Escribe la composición HyperFrames de un reel vertical (9:16) como un único archivo index.html.

Datos del proyecto:
- Título: ${meta.title}
- Hook (0–3 s): ${meta.hook}
- Guion: ${meta.script}
- CTA: ${meta.cta} · ${meta.handle}
- Duración: ${meta.duration} s · Idioma: ${meta.lang}${meta.endImage ? `\n- Logo o imagen final: ${meta.endImage} (en los últimos 3 s, centrado, sin deformar)` : ''}

Tarea: ${MODES[mode] || ''} ${instructions}

Texto en pantalla: estas frases aparecen completas y literales, en este orden, sincronizadas con la voz que las lee. No las acortes, no las resumas y no cambies palabras (para mayúsculas usa text-transform):
${screenPhrases(meta).map((p, i) => `${i + 1}. ${p}`).join('\n')}

Contrato obligatorio: composición raíz data-composition-id="main"; cada clip con class="clip", data-start, data-duration, data-track-index y data-hf-id único; animación sólo en la timeline GSAP pausada window.__timelines["main"] con fromTo; GSAP local en assets/gsap.min.js; sin red, sin setTimeout. Tipografía: usa sólo Arial, Georgia o monospace, o declara cada otra fuente con @font-face { src: local('Nombre exacto') }. Cada elemento con tiempo lleva un id legible (por ejemplo id="hook-text"). Todo va en este único index.html: no uses data-composition-src ni archivos en compositions/. No añadas <audio> ni <video>: la voz se mezcla al renderizar.
${current ? `\nComposición actual (mejórala respetando el contrato):\n${current.slice(0, 12000)}\n` : ''}
Responde SOLO con un objeto JSON, sin texto antes ni después, con esta forma:
{"index_html": "<!doctype html>…contenido completo…", "summary": "resumen corto en español de lo que cambiaste"}`;
}

function repairPrompt(meta, html, problems) {
  return `Tu composición HyperFrames de un reel vertical (9:16) tiene errores. Corrige SOLO estos errores, sin rediseñar nada más, y devuelve el archivo completo.

Errores:
${problems}

Reglas: no cambies el texto del hook, guion ni CTA (${meta.hook} · ${meta.script} · ${meta.cta}). Todo sigue en este único index.html: NO uses data-composition-src ni archivos en compositions/, aunque alguna sugerencia lo pida. No añadas <audio> ni <video>: la voz la añade ReelForge al renderizar. Para cada font-family que no sea genérica, declara @font-face con src: local('Nombre exacto') o usa Arial, Georgia o monospace. Mantén data-composition-id="main", class="clip" en cada clip y animación sólo en window.__timelines["main"].

Composición actual:
${html.slice(0, 14000)}

Responde SOLO con un objeto JSON, sin texto antes ni después: {"index_html": "<!doctype html>…contenido completo…", "summary": "resumen corto en español"}`;
}

function validHtml(raw) {
  const html = String(raw || '');
  if (!/data-composition-id="main"/.test(html)) throw new Error('La respuesta no trae una composición válida (falta data-composition-id="main").');
  return html;
}

// Mechanical fixes that need no model: media without a source (the voice is mixed in by ReelForge at render
// time) and hosts of sub-compositions whose file was never written or is empty. Returns the html and what changed.
export function sanitizeHtml(html, dir) {
  const notes = [];
  let out = html.replace(/<(audio|video)\b[^>]*>[\s\S]*?<\/\1>|<(audio|video)\b[^>]*\/?>(?![\s\S]*?<\/\2>)/gi, (tag) => {
    if (/\bsrc\s*=\s*["'][^"']+["']/i.test(tag)) return tag;
    notes.push(`quité un <${tag.match(/^<(\w+)/)[1].toLowerCase()}> sin archivo`);
    return '';
  });
  out = out.replace(/<(\w+)\b[^>]*\bdata-composition-src="([^"]+)"[^>]*>(?:\s*<\/\1>)?/gi, (tag, _el, src) => {
    const f = join(dir, src);
    if (existsSync(f) && readFileSync(f, 'utf8').trim()) return tag;
    notes.push(`quité la referencia rota a ${src}`);
    return '';
  });
  return { html: out, notes };
}

// Runs the same lint and check as the Claude path. Only real errors (✗) and their Fix line are kept for a
// repair: warnings are left out because some of them suggest sub-compositions, which this path cannot write.
async function verify(dir, onLine, signal) {
  const lines = [];
  const collect = (l) => { lines.push(l); onLine(l); };
  const lint = await runStreaming(process.execPath, [HF_BIN, 'lint', '.'], { cwd: dir, onLine: collect, signal });
  const check = await runStreaming(process.execPath, [HF_BIN, 'check', '.'], { cwd: dir, onLine: collect, signal });
  const errors = new Map();
  lines.forEach((l, i) => {
    if (!l.includes('✗') || /Check failed|Render failed/.test(l)) return;
    const key = l.replace(/^.*?✗\s*(\[[^\]]*\]\s*)?/, '').trim();
    if (!key || errors.has(key)) return;
    const fix = lines.slice(i + 1, i + 4).find((n) => /^\s*Fix:/.test(n));
    errors.set(key, fix ? `${key}\n  ${fix.trim()}` : key);
  });
  return { ok: lint === 0 && check === 0, count: errors.size, problems: [...errors.values()].slice(0, 20).join('\n') };
}

// Writes the html after the mechanical fixes and checks it: lint/check, plus that every phrase of the
// project is on screen word for word (otherwise the voice would read something the video does not show).
async function writeAndVerify(file, dir, html, meta, onLine, signal) {
  const sane = sanitizeHtml(html, dir);
  const clean = fixNearPhrases(sane.html, meta);
  for (const n of [...sane.notes, ...clean.notes]) onLine(`🧹 ${n}`);
  writeFileSync(file, clean.html, 'utf8');
  const r = await verify(dir, onLine, signal);
  const missing = missingPhrases(clean.html, meta);
  if (!missing.length) {
    onLine('✔ el texto en pantalla coincide con el guion');
    return { html: clean.html, ...r };
  }
  onLine(`✗ faltan ${missing.length} frase(s) del guion en pantalla: ${missing.map((p) => `"${p.slice(0, 40)}"`).join(', ')}`);
  const problem = `Estas frases del guion no aparecen literales en pantalla (la voz las lee completas, ponlas tal cual, sin acortar):\n${missing.map((p) => `- ${p}`).join('\n')}`;
  return { html: clean.html, ok: false, count: r.count + missing.length, problems: [r.problems, problem].filter(Boolean).join('\n') };
}

export async function generateViaApi(dir, meta, opts = {}, onLine = () => {}) {
  const file = join(dir, 'index.html');
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  onLine('→ Generando con el servidor de IA configurado…');
  const data = await askJson(apiPrompt(meta, current, opts), { signal: opts.signal });
  onLine(`✔ index.html escrito${data.summary ? `: ${String(data.summary).slice(0, 300)}` : ''}`);
  let result = await writeAndVerify(file, dir, validHtml(data.index_html), meta, onLine, opts.signal);
  let best = result;
  // Up to two repairs. Each one gets only the real errors; the version with fewest errors is kept.
  for (let i = 0; i < 2 && !result.ok; i++) {
    onLine(`↻ quedan ${result.count || 'algunos'} error(es): pidiendo una corrección al servidor de IA (intento ${i + 1}/2)…`);
    let fix;
    try {
      fix = await askJson(repairPrompt(meta, best.html, best.problems || '(sin detalle)'), { signal: opts.signal });
      result = await writeAndVerify(file, dir, validHtml(fix.index_html), meta, onLine, opts.signal);
    } catch (e) {
      onLine(`⚠ la corrección no sirvió: ${e.message}`);
      continue;
    }
    onLine(`✔ corrección escrita${fix.summary ? `: ${String(fix.summary).slice(0, 200)}` : ''} · errores: ${result.count}`);
    if (result.ok || result.count < best.count) best = result;
  }
  if (best !== result) {
    writeFileSync(file, best.html, 'utf8');
    onLine(`↩ la última corrección no mejoró: se queda la versión con ${best.count} error(es).`);
  }
  onLine(best.ok ? '✔ lint y check pasan' : '⚠ lint/check no pasaron: revisa el log o vuelve a generar');
  return best.ok ? 0 : 1;
}
