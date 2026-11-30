import { runStreaming, which, MODEL_ARGS } from './run.mjs';

// One-shot Claude call that must answer with a JSON object. Returns the parsed object or throws.
export async function askClaudeJson(prompt, { signal } = {}) {
  const bin = (await which('claude')) || 'claude';
  const out = [];
  const code = await runStreaming(bin, [...MODEL_ARGS, '-p', prompt, '--output-format', 'text'], {
    onLine: (l) => out.push(l),
    signal,
  });
  const text = out.join('\n');
  if (code !== 0) throw new Error(`claude terminó con código ${code}: ${text.slice(-200) || 'sin salida'}`);
  return parseJsonObject(text);
}

// Takes the first {...} block in the answer (Claude may wrap it in a code fence or add prose).
export function parseJsonObject(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('La respuesta de Claude no contiene JSON.');
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    throw new Error('No pude leer el JSON de la respuesta de Claude.');
  }
}
