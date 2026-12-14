// Text generation for ReelForge: Claude Code (default) or any OpenAI-compatible server, such as a FreeLLMAPI
// instance (https://github.com/tashfeenahmed/freellmapi) running on your own machine or on a server you control.
// Config lives in <HOME>/llm.json. The key is only sent to the base URL the user set.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from './config.mjs';
import { askClaudeJson, parseJsonObject } from './ai.mjs';
import { DIRECT, isDirect, askDirect, directModels, keyProblem } from './direct.mjs';

export const LLM_FILE = join(HOME, 'llm.json');
export const LLM_PROVIDERS = {
  claude: { label: 'Claude Code (tu suscripción de Claude)' },
  openai: { label: 'FreeLLMAPI o tu propio servidor' },
  anthropic: { label: 'Claude con clave API' },
  chatgpt: { label: 'ChatGPT con clave API' },
};
const DEFAULTS = { provider: 'claude', baseUrl: 'http://127.0.0.1:3001/v1', apiKey: '', model: 'auto', engine: 'escenas', power: 'alta', closer: 'Suscríbete para más ciencia viral', budget: 150, fusion: true };
// Keys of the direct engines, kept apart from the server's so switching engines never loses or mixes them.
const directRows = (d, prev = {}) => Object.fromEntries(Object.keys(DIRECT).map((id) => [id, {
  apiKey: String(d?.[id]?.apiKey || '').trim() || prev[id]?.apiKey || '',
  model: String(d?.[id]?.model || prev[id]?.model || DIRECT[id].models[0]?.[0] || '').trim(),
}]));
// How the AI server builds animations. "escenas": the AI plans the scenes and ReelForge draws them with its own
// kit (reliable, rich). "libre": the AI writes the whole HTML (only good with very strong models).
export const ENGINES = { escenas: 'Escenas (recomendado)', libre: 'Libre: la IA escribe todo el HTML' };
// "rápida": one planning call. "alta": the plan gets a review pass. "máxima": two review passes and the
// richest look (grid, more particles).
export const POWERS = { rapida: 'Rápida', alta: 'Alta', maxima: 'Máxima' };
const pick = (v, list, d) => (Object.keys(list).includes(v) ? v : d);

export function loadLlmConfig() {
  try {
    if (!existsSync(LLM_FILE)) return { ...DEFAULTS, direct: directRows() };
    const c = JSON.parse(readFileSync(LLM_FILE, 'utf8'));
    return {
      provider: pick(c.provider, LLM_PROVIDERS, 'claude'),
      direct: directRows(c.direct),
      baseUrl: normalizeBaseUrl(c.baseUrl),
      apiKey: String(c.apiKey || ''),
      model: String(c.model || DEFAULTS.model).trim(),
      engine: pick(c.engine, ENGINES, DEFAULTS.engine),
      power: pick(c.power, POWERS, DEFAULTS.power),
      closer: String(c.closer ?? DEFAULTS.closer).trim().slice(0, 80),
      budget: Math.max(45, Math.min(600, Number(c.budget) || DEFAULTS.budget)),
      fusion: c.fusion !== false,
    };
  } catch {
    return { ...DEFAULTS, direct: directRows() };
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
    provider: pick(input.provider, LLM_PROVIDERS, 'claude'),
    direct: directRows(input.direct, prev.direct),
    baseUrl: normalizeBaseUrl(input.baseUrl),
    apiKey: String(input.apiKey || '').trim() || prev.apiKey,
    model: String(input.model || DEFAULTS.model).trim(),
    engine: pick(input.engine, ENGINES, prev.engine),
    power: pick(input.power, POWERS, prev.power),
    closer: String(input.closer ?? prev.closer).trim().slice(0, 80),
    budget: Math.max(45, Math.min(600, Number(input.budget) || prev.budget)),
    fusion: typeof input.fusion === 'boolean' ? input.fusion : prev.fusion,
  };
  if (isDirect(cfg.provider)) {
    const bad = keyProblem(cfg.provider, cfg.direct[cfg.provider].apiKey);
    if (bad) throw new Error(bad);
  }
  if (!/^https?:\/\//.test(cfg.baseUrl)) throw new Error('La URL debe empezar con http:// o https:// (por ejemplo http://IP:3001/v1).');
  const tmp = LLM_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  renameSync(tmp, LLM_FILE);
  return cfg;
}

export function maskedLlmConfig() {
  const c = loadLlmConfig();
  const mask = (k) => (k ? `••••${k.slice(-4)}` : '');
  const direct = Object.fromEntries(Object.entries(c.direct).map(([id, d]) => [id, { model: d.model, apiKey: mask(d.apiKey), hasKey: !!d.apiKey }]));
  return { ...c, direct, apiKey: mask(c.apiKey), hasKey: !!c.apiKey };
}

// Checks the key of a direct engine (the typed one, or the saved one) and lists its models.
export const listDirect = (id, key) => directModels(id, String(key || '').trim() || loadLlmConfig().direct[id]?.apiKey);

// What the progress log shows as the model in use.
export const modelLabel = (cfg = loadLlmConfig()) => (isDirect(cfg.provider) ? cfg.direct[cfg.provider].model : cfg.model);

function headers(cfg) {
  return { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) };
}

// Checks that the server answers and lists its models.
export async function testLlm() {
  const cfg = loadLlmConfig();
  if (cfg.provider === 'claude') return { ok: true, detail: 'Usando Claude Code.' };
  if (isDirect(cfg.provider)) {
    const row = cfg.direct[cfg.provider];
    const t = Date.now();
    await directModels(cfg.provider, row.apiKey);
    const text = await askDirect(cfg.provider, row, 'Responde sólo: OK', { signal: AbortSignal.timeout(60000), power: 'rapida' });
    if (!text.trim()) throw new Error(`${DIRECT[cfg.provider].label} no devolvió texto.`);
    return { ok: true, detail: `${DIRECT[cfg.provider].label} responde en ${((Date.now() - t) / 1000).toFixed(1)} s · ${row.model}` };
  }
  const r = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}${r.status === 401 ? ' (revisa la clave)' : ''}.`);
  const j = await r.json().catch(() => null);
  if (!j || !Array.isArray(j.data)) throw new Error(`${cfg.baseUrl}/models no devolvió una lista de modelos: revisa que la dirección termine en /v1.`);
  if (!j.data.length) throw new Error('El servidor responde pero no tiene modelos disponibles: revisa los proveedores en su panel.');
  return { ok: true, detail: `Conectado · ${j.data.length} modelos disponibles${agentWanted(cfg) ? (canFuse(j.data) ? ' · agente Claude · Opus (fusion) listo' : ' · este servidor no ofrece fusion') : ''}` };
}

// The chat runs the `claude` CLI (it needs its web and file tools). With FreeLLMAPI selected, the CLI is pointed at
// that server's Anthropic-compatible endpoint; with Claude selected, it gets nothing extra and uses the user's login.
export function claudeCliRoute() {
  const cfg = loadLlmConfig();
  if (cfg.provider === 'anthropic') {
    return { env: { ANTHROPIC_API_KEY: cfg.direct.anthropic.apiKey, ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_BASE_URL: DIRECT.anthropic.base() }, model: cfg.direct.anthropic.model, label: 'Claude (tu clave API)' };
  }
  // ChatGPT cannot drive the `claude` CLI, so with it the chat still uses the user's Claude login.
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

// The «Claude · Opus» agent: FreeLLMAPI's `fusion`, where several models answer at once and a judge joins the best of
// each one. Used for the texts that decide a reel (idea, script, storyboard); corrections use the normal models.
export const FUSION = 'fusion';
const FUSION_WAIT = 290000; // Node gives up on a silent answer at 300 s
const agentWanted = (cfg) => cfg.provider === 'openai' && cfg.fusion && cfg.power !== 'rapida' && modelChain(cfg.model).at(-1) === 'auto';
const canFuse = (list) => list.some((m) => m.id === FUSION && m.available !== false);
const fuses = new Map();
async function agentReady(cfg) {
  if (!agentWanted(cfg)) return false;
  const was = fuses.get(cfg.baseUrl);
  if (was && Date.now() - was.at < 600000) return was.ok;
  try {
    const r = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(10000) });
    if (!r.ok) return false;
    const ok = canFuse((await r.json()).data || []);
    fuses.set(cfg.baseUrl, { at: Date.now(), ok });
    return ok;
  } catch { return false; }
}
async function askAgent(cfg, prompt, signal) {
  const limit = AbortSignal.timeout(FUSION_WAIT);
  const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST', headers: headers(cfg), signal: signal ? AbortSignal.any([signal, limit]) : limit,
    body: JSON.stringify({ model: FUSION, messages: [{ role: 'user', content: prompt }], temperature: 0.8 }),
  });
  if (!r.ok) throw new Error(`respondió ${r.status}`);
  const text = (await r.json())?.choices?.[0]?.message?.content;
  if (!text) throw new Error('respuesta vacía');
  return { text, via: (r.headers.get('x-routed-via') || '').replace(/^fusion\((.*)\)$/, '$1').replace(' -> ', ' · juez: ') };
}

// One text completion. Returns the raw string. `agent`: the fusion agent goes first, if the server has it.
// Free providers behind FreeLLMAPI often answer "busy" (429/502/503/504) or time out; each new attempt lets
// FreeLLMAPI route to another model or wait out the cooldown, so those are retried a few times before failing.
export const RETRY_WAITS = [6000, 15000, 30000];
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

export async function completeText(prompt, { signal, log = () => {}, waits = RETRY_WAITS, agent = false } = {}) {
  // The FreeLLMAPI desktop app on this PC is started on demand (and its key refreshed) if it is off.
  const first = loadLlmConfig();
  const direct = isDirect(first.provider) && DIRECT[first.provider];
  if (!direct) await (await import('./freellm.mjs')).ensureLocal().catch(() => {});
  if (agent) {
    const cfg = loadLlmConfig();
    if (await agentReady(cfg)) {
      log('✳ Agente Claude · Opus (fusion): varios modelos escriben y un juez une lo mejor…');
      try {
        const { text, via } = await askAgent(cfg, prompt, signal);
        if (via) log(`  ✔ ${via}`);
        return text;
      } catch (e) {
        if (signal?.aborted) throw e;
        log(`  ↻ el agente no pudo (${e.name === 'TimeoutError' ? 'tardó demasiado' : e.message}); sigo con ${modelChain(cfg.model)[0]}…`);
      }
    }
  }
  let lastErr;
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    if (attempt) {
      log(`  ↻ ${direct ? direct.label : 'el servidor de IA'} está saturado (${lastErr.short}); reintento ${attempt}/${waits.length} en ${Math.round(waits[attempt - 1] / 1000)} s…`);
      await new Promise((res, rej) => {
        const t = setTimeout(res, waits[attempt - 1]);
        signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason || new Error('cancelado')); }, { once: true });
      });
    }
    if (direct) {
      try {
        const text = await askDirect(first.provider, first.direct[first.provider], prompt, { signal, power: first.power });
        if (text) return text;
        lastErr = Object.assign(new Error(`${direct.label} no devolvió texto.`), { short: 'respuesta vacía' });
      } catch (e) {
        if (signal?.aborted || e.fatal) throw e;
        lastErr = Object.assign(e, { short: e.short || 'error' });
      }
      continue;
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
  if (direct) throw new Error(`${lastErr.message}. Espera un minuto y vuelve a intentarlo.`);
  throw new Error(`${lastErr.message}
Los proveedores gratuitos de FreeLLMAPI están saturados. Agrega claves propias (Groq, Google Gemini, Cerebras…) en su panel › Keys para que responda rápido, o elige Claude en Configuración › IA generativa.`);
}

// Same contract as askClaudeJson: a prompt that must answer with one JSON object.
// Some free models answer with prose around the JSON. The first answer is parsed as-is; if that fails, the
// request is repeated once with a stricter instruction, and the error shows what came back.
export async function askJson(prompt, { signal, log, agent } = {}) {
  if (loadLlmConfig().provider === 'claude') return askClaudeJson(prompt, { signal });
  const first = await completeText(prompt, { signal, log, agent });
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
// FreeLLMAPI lists the Claude slots too (claude-opus-4-5…): names routed to another model, with no status of their own.
const slot = (m) => /^claude-(opus|sonnet|haiku)-4-5$/.test(m.id) && m.owned_by === 'freellmapi' && !m.execution_status;
export async function bestModels(max = 4) {
  const cfg = loadLlmConfig();
  const r = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`El servidor de IA respondió ${r.status} al listar modelos.`);
  const list = ((await r.json()).data || []).filter((m) => m.id && m.available !== false && m.id !== 'auto' && !slot(m));
  const score = (id) => { if (/flash|mini|lite|nano|small|tiny|[0-9]b/i.test(id)) return 9; const i = RANK.findIndex((re) => re.test(id)); return i < 0 ? 9 : i; };
  const top = list.map((m) => m.id).sort((a, b) => score(a) - score(b)).filter((id) => score(id) < 9).slice(0, max);
  return [...top, 'auto'].join(', ');
}
