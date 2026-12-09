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
const DEFAULTS = { provider: 'claude', baseUrl: 'http://127.0.0.1:3001/v1', apiKey: '', model: 'auto', engine: 'escenas', power: 'alta', closer: 'Suscríbete para más ciencia viral', budget: 150 };
// How the AI server builds animations. "escenas": the AI plans the scenes and ReelForge draws them with its own
// kit (reliable, rich). "libre": the AI writes the whole HTML (only good with very strong models).
export const ENGINES = { escenas: 'Escenas (recomendado)', libre: 'Libre: la IA escribe todo el HTML' };
// "rápida": one planning call. "alta": the plan gets a review pass. "máxima": two review passes and the
// richest look (grid, more particles).
export const POWERS = { rapida: 'Rápida', alta: 'Alta', maxima: 'Máxima' };
const pick = (v, list, d) => (Object.keys(list).includes(v) ? v : d);

export function loadLlmConfig() {
  try {
    if (!existsSync(LLM_FILE)) return { ...DEFAULTS };
    const c = JSON.parse(readFileSync(LLM_FILE, 'utf8'));
    return {
      provider: c.provider === 'openai' ? 'openai' : 'claude',
      baseUrl: normalizeBaseUrl(c.baseUrl),
      apiKey: String(c.apiKey || ''),
      model: String(c.model || DEFAULTS.model).trim(),
      engine: pick(c.engine, ENGINES, DEFAULTS.engine),
      power: pick(c.power, POWERS, DEFAULTS.power),
      closer: String(c.closer ?? DEFAULTS.closer).trim().slice(0, 80),
      budget: Math.max(45, Math.min(600, Number(c.budget) || DEFAULTS.budget)),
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
    engine: pick(input.engine, ENGINES, prev.engine),
    power: pick(input.power, POWERS, prev.power),
    closer: String(input.closer ?? prev.closer).trim().slice(0, 80),
    budget: Math.max(45, Math.min(600, Number(input.budget) || prev.budget)),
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
    model: modelChain(cfg.model)[0],
    label: `FreeLLMAPI (${cfg.baseUrl})`,
  };
}

// "Modelo" may be a comma-separated preference list (best first, e.g. "nemotron-3-ultra-550b, auto"):
// each attempt moves to the next one, so a busy top model falls back instead of failing.
export function modelChain(model) {
  const list = String(model || '').split(',').map((m) => m.trim()).filter(Boolean);
  return list.length ? list : ['auto'];
}

// One text completion. Returns the raw string.
// Free providers behind FreeLLMAPI often answer "busy" (429/502/503/504) or time out; each new attempt lets
// FreeLLMAPI route to another model or wait out the cooldown, so those are retried a few times before failing.
export const RETRY_WAITS = [6000, 15000, 30000];
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

export async function completeText(prompt, { signal, log = () => {}, waits = RETRY_WAITS } = {}) {
  // The FreeLLMAPI desktop app on this PC is started on demand (and its key refreshed) if it is off.
  await (await import('./freellm.mjs')).ensureLocal().catch(() => {});
  let lastErr;
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    if (attempt) {
      log(`  ↻ el servidor de IA está saturado (${lastErr.short}); reintento ${attempt}/${waits.length} en ${Math.round(waits[attempt - 1] / 1000)} s…`);
      await new Promise((res, rej) => {
        const t = setTimeout(res, waits[attempt - 1]);
        signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason || new Error('cancelado')); }, { once: true });
      });
    }
    const cfg = loadLlmConfig();
    const models = modelChain(cfg.model);
    const model = models[attempt % models.length];
    let r;
    try {
      r = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: headers(cfg),
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.8 }),
        signal,
      });
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = Object.assign(new Error(`FreeLLMAPI no responde en ${cfg.baseUrl} (${e.cause?.code || e.message}). Enciéndelo, o usa «Instalar y configurar FreeLLMAPI» o elige Claude en Configuración › IA generativa.`), { short: e.cause?.code || 'sin respuesta' });
      continue;
    }
    if (r.ok) {
      const j = await r.json().catch(() => null);
      const text = j?.choices?.[0]?.message?.content;
      if (text) return text;
      lastErr = Object.assign(new Error('El servidor de IA no devolvió texto.'), { short: 'respuesta vacía' });
      continue;
    }
    const body = (await r.text().catch(() => '')).slice(0, 220);
    lastErr = Object.assign(new Error(`El servidor de IA respondió ${r.status} (${model}): ${body}`), { short: `${r.status} en ${model}` });
    if (!RETRYABLE.has(r.status)) throw lastErr;
  }
  throw new Error(`${lastErr.message}
Los proveedores gratuitos de FreeLLMAPI están saturados. Agrega claves propias (Groq, Google Gemini, Cerebras…) en su panel › Keys para que responda rápido, o elige Claude en Configuración › IA generativa.`);
}

// Same contract as askClaudeJson: a prompt that must answer with one JSON object.
// Some free models answer with prose around the JSON. The first answer is parsed as-is; if that fails, the
// request is repeated once with a stricter instruction, and the error shows what came back.
export async function askJson(prompt, { signal, log } = {}) {
  if (loadLlmConfig().provider === 'claude') return askClaudeJson(prompt, { signal });
  const first = await completeText(prompt, { signal, log });
  try {
    return parseJsonObject(first);
  } catch {
    const retry = await completeText(`${prompt}

IMPORTANTE: responde únicamente con el objeto JSON, sin texto antes ni después y sin comentarios.`, { signal, log });
    try {
      return parseJsonObject(retry);
    } catch {
      throw new Error(`El servidor de IA no devolvió JSON. Respuesta recibida: "${retry.slice(0, 160).replace(/\s+/g, ' ')}"`);
    }
  }
}

// The strongest models the server has available right now, best first, ending in "auto" as the safety net.
// Ranked by family; models the server reports as unavailable (no key, paused) are skipped.
const RANK = [/fable|opus/i, /nemotron.*ultra|deepseek.*(v4|r2)|kimi.*k[23]|qwen3.*(235|480)|gpt-?5|gemini.*(pro|3)/i, /sonnet|mistral.*large|llama.*(4|3\.3.*70)|glm.*4\.[5-9]|gpt-oss-120/i];
export async function bestModels(max = 4) {
  const cfg = loadLlmConfig();
  const r = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`El servidor de IA respondió ${r.status} al listar modelos.`);
  const list = ((await r.json()).data || []).filter((m) => m.id && m.available !== false && m.id !== 'auto');
  const score = (id) => { if (/flash|mini|lite|nano|small|tiny|[0-9]b/i.test(id)) return 9; const i = RANK.findIndex((re) => re.test(id)); return i < 0 ? 9 : i; };
  const top = list.map((m) => m.id).sort((a, b) => score(a) - score(b)).filter((id) => score(id) < 9).slice(0, max);
  return [...top, 'auto'].join(', ');
}
