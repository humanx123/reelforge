// Text generation for ReelForge: Claude Code (default) or any OpenAI-compatible server, such as a FreeLLMAPI
// instance (https://github.com/tashfeenahmed/freellmapi) running on your own machine or on a server you control.
// Config lives in <HOME>/llm.json. The key is only sent to the base URL the user set.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from './config.mjs';
import { askClaudeJson, parseJsonObject } from './ai.mjs';

export const LLM_FILE = join(HOME, 'llm.json');
export const LLM_PROVIDERS = {
  claude: { label: 'Claude Code' },
  openai: { label: 'FreeLLMAPI (API compatible con OpenAI)' },
};
const DEFAULTS = { provider: 'claude', baseUrl: 'http://127.0.0.1:3001/v1', apiKey: '', model: 'auto' };

export function loadLlmConfig() {
  try {
    if (!existsSync(LLM_FILE)) return { ...DEFAULTS };
    const c = JSON.parse(readFileSync(LLM_FILE, 'utf8'));
    return {
      provider: c.provider === 'openai' ? 'openai' : 'claude',
      baseUrl: normalizeBaseUrl(c.baseUrl),
      apiKey: String(c.apiKey || ''),
      model: String(c.model || DEFAULTS.model).trim(),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

// A bare host:port gets /v1 appended, because the API lives there (the root serves the web panel instead).
export function normalizeBaseUrl(raw) {
  let u = String(raw || DEFAULTS.baseUrl).trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/]+$/.test(u)) u += '/v1';
  return u;
}

// Blank key in an update keeps the saved key.
export function saveLlmConfig(input) {
  const prev = loadLlmConfig();
  const cfg = {
    provider: input.provider === 'openai' ? 'openai' : 'claude',
    baseUrl: normalizeBaseUrl(input.baseUrl),
    apiKey: String(input.apiKey || '').trim() || prev.apiKey,
    model: String(input.model || DEFAULTS.model).trim(),
  };
  if (!/^https?:\/\//.test(cfg.baseUrl)) throw new Error('La URL debe empezar con http:// o https:// (por ejemplo http://IP:3001/v1).');
  const tmp = LLM_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  renameSync(tmp, LLM_FILE);
  return cfg;
}

export function maskedLlmConfig() {
  const c = loadLlmConfig();
  return { ...c, apiKey: c.apiKey ? `••••${c.apiKey.slice(-4)}` : '', hasKey: !!c.apiKey };
}

function headers(cfg) {
  return { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) };
}

// Checks that the server answers and lists its models.
export async function testLlm() {
  const cfg = loadLlmConfig();
  if (cfg.provider === 'claude') return { ok: true, detail: 'Usando Claude Code.' };
  const r = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}${r.status === 401 ? ' (revisa la clave)' : ''}.`);
  const j = await r.json().catch(() => null);
  if (!j || !Array.isArray(j.data)) throw new Error(`${cfg.baseUrl}/models no devolvió una lista de modelos: revisa que la dirección termine en /v1.`);
  if (!j.data.length) throw new Error('El servidor responde pero no tiene modelos disponibles: revisa los proveedores en su panel.');
  return { ok: true, detail: `Conectado · ${j.data.length} modelos disponibles` };
}

// The chat runs the `claude` CLI (it needs its web and file tools). With FreeLLMAPI selected, the CLI is pointed at
// that server's Anthropic-compatible endpoint; with Claude selected, it gets nothing extra and uses the user's login.
export function claudeCliRoute() {
  const cfg = loadLlmConfig();
  if (cfg.provider !== 'openai') return { env: {}, model: undefined, label: 'Claude' };
  return {
    env: {
      ANTHROPIC_BASE_URL: cfg.baseUrl.replace(/\/v1$/, ''),
      ANTHROPIC_AUTH_TOKEN: cfg.apiKey || 'freellmapi',
      CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: '1',
    },
    model: cfg.model || 'auto',
    label: `FreeLLMAPI (${cfg.baseUrl})`,
  };
}

// One text completion. Returns the raw string.
export async function completeText(prompt, { signal } = {}) {
  const cfg = loadLlmConfig();
  const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: headers(cfg),
    body: JSON.stringify({ model: cfg.model || 'auto', messages: [{ role: 'user', content: prompt }], temperature: 0.8 }),
    signal,
  }).catch((e) => {
    if (signal?.aborted) throw e;
    throw new Error(`FreeLLMAPI no responde en ${cfg.baseUrl} (${e.cause?.code || e.message}). Enciéndelo o elige Claude en Configuración › IA generativa.`);
  });
  if (!r.ok) throw new Error(`El servidor de IA respondió ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const j = await r.json();
  const text = j?.choices?.[0]?.message?.content;
  if (!text) throw new Error('El servidor de IA no devolvió texto.');
  return text;
}

// Same contract as askClaudeJson: a prompt that must answer with one JSON object.
// Some free models answer with prose around the JSON. The first answer is parsed as-is; if that fails, the
// request is repeated once with a stricter instruction, and the error shows what came back.
export async function askJson(prompt, { signal } = {}) {
  if (loadLlmConfig().provider === 'claude') return askClaudeJson(prompt, { signal });
  const first = await completeText(prompt, { signal });
  try {
    return parseJsonObject(first);
  } catch {
    const retry = await completeText(`${prompt}

IMPORTANTE: responde únicamente con el objeto JSON, sin texto antes ni después y sin comentarios.`, { signal });
    try {
      return parseJsonObject(retry);
    } catch {
      throw new Error(`El servidor de IA no devolvió JSON. Respuesta recibida: "${retry.slice(0, 160).replace(/s+/g, ' ')}"`);
    }
  }
}
