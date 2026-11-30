import { MODEL_ARGS } from './run.mjs';
import { join } from 'node:path';
import { HF_BIN, PRESETS } from './config.mjs';
import { runStreaming, which } from './run.mjs';
import { skillDir, repoDir } from './skills.mjs';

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
