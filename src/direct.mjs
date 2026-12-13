// Claude and ChatGPT with the user's own API key, straight to Anthropic or OpenAI: no server in between.
// (The "Claude Code" engine is separate: it uses the login of the `claude` CLI.)
const base = (env, d) => (process.env[env] || d).replace(/\/+$/, ''); // overridable, so tests run against a local server
export const DIRECT = {
  anthropic: {
    label: 'Claude', company: 'Anthropic', base: () => base('REELFORGE_ANTHROPIC_BASE', 'https://api.anthropic.com'),
    keyUrl: 'https://platform.claude.com/settings/keys', billHost: 'platform.claude.com', hint: 'sk-ant-…',
    models: [['claude-opus-5-5', 'Opus 5.5 · recomendado'], ['claude-sonnet-5-5', 'Sonnet 5.5 · más rápido'], ['claude-haiku-5-5', 'Haiku 5.5 · el más económico'], ['claude-fable-5-2', 'Fable 5.2 · el más potente y caro']],
  },
  chatgpt: {
    label: 'ChatGPT', company: 'OpenAI', base: () => base('REELFORGE_OPENAI_BASE', 'https://api.openai.com'),
    keyUrl: 'https://platform.openai.com/api-keys', billHost: 'platform.openai.com', hint: 'sk-…',
    models: [], // read from the account
  },
};
export const isDirect = (provider) => Object.hasOwn(DIRECT, provider);

// '' when the key looks right for that service; if not, what is wrong, in plain words.
export function keyProblem(id, key) {
  const k = String(key || '').trim();
  if (k.length < 20 || /\s/.test(k)) return 'Pega la clave completa.';
  if (/^sk-ant-(oat|ort|sid)/.test(k)) return 'Ese es un acceso de tu suscripción de Claude, no una clave API. Para usar tu suscripción elige el motor «Claude Code».';
  if (id === 'anthropic' && !k.startsWith('sk-ant-')) return 'Las claves de Claude empiezan con sk-ant-.';
  if (id === 'chatgpt' && (!k.startsWith('sk-') || k.startsWith('sk-ant-') || k.startsWith('sk-or-'))) return 'Esa no es una clave de OpenAI: empiezan con sk- (y no con sk-ant- ni sk-or-).';
  return '';
}

// OpenAI publishes dozens of ids: keep the general chat models, newest first, the full size before mini/nano, «pro» last.
export function rankGpt(ids) {
  const ver = (id) => Number(id.match(/^gpt-(\d+(?:\.\d+)?)/)?.[1] || 0);
  const size = (id) => (/-pro\b/.test(id) ? 3 : /nano/.test(id) ? 2 : /mini/.test(id) ? 1 : 0);
  return [...new Set(ids)].filter((id) => /^gpt-\d/.test(id) && !/audio|realtime|image|tts|transcribe|search|codex|chat-latest|instruct|-\d{4}(-\d{2}-\d{2})?$/.test(id))
    .sort((a, b) => ver(b) - ver(a) || size(a) - size(b) || a.length - b.length);
}

// `fatal` errors need the user (wrong key, no balance): retrying them is pointless.
const fatal = (msg) => Object.assign(new Error(msg), { fatal: true });
const badKey = (d) => fatal(`La clave de ${d.label} no es válida. Revísala en Configuración › IA generativa.`);
const noMoney = (d) => fatal(`Tu cuenta de ${d.company} no tiene saldo para la API. Agrégalo en ${d.billHost} › Billing. La suscripción mensual no lo incluye.`);

let sdk;
async function claude(apiKey, timeout) {
  sdk ??= (await import('@anthropic-ai/sdk')).default;
  // authToken: null → ignore any ANTHROPIC_AUTH_TOKEN of the user's own gateway.
  return new sdk({ apiKey, authToken: null, baseURL: DIRECT.anthropic.base(), maxRetries: 0, timeout });
}
function claudeError(e) {
  const d = DIRECT.anthropic;
  if (e instanceof sdk.AuthenticationError || e instanceof sdk.PermissionDeniedError) return badKey(d);
  if (e instanceof sdk.BadRequestError) return /credit balance/i.test(e.message) ? noMoney(d) : fatal(`Claude no aceptó la petición: ${e.message}`);
  if (e instanceof sdk.NotFoundError) return fatal('Ese modelo de Claude no está disponible en tu cuenta. Elige otro en Configuración › IA generativa.');
  return Object.assign(new Error(e instanceof sdk.RateLimitError ? 'Claude: límite de uso alcanzado' : `Claude no responde (${e.message})`), { short: String(e.status || 'sin conexión') });
}

const EFFORT = { rapida: 'low', alta: 'medium', maxima: 'high' };
async function askClaude({ apiKey, model }, prompt, { signal, power }) {
  const client = await claude(apiKey, 600000);
  let m;
  try {
    m = await client.beta.messages.stream({
      model, max_tokens: 64000, output_config: { effort: EFFORT[power] || 'medium' },
      // If the model declines a harmless topic (health, biology…), Anthropic retries it with another Claude in the same call.
      ...(model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      messages: [{ role: 'user', content: prompt }],
    }, { signal }).finalMessage();
  } catch (e) { if (signal?.aborted) throw e; throw claudeError(e); }
  if (m.stop_reason === 'refusal') throw fatal('Claude prefirió no responder a este tema. Cambia el enfoque o usa otro motor.');
  if (m.stop_reason === 'max_tokens') throw fatal('La respuesta de Claude salió demasiado larga y se cortó. Acorta el texto.');
  return m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

const bearer = (key) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${key}` });
async function openaiJson(r) {
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const d = DIRECT.chatgpt;
  if (r.status === 401) throw badKey(d);
  if (/insufficient_quota|billing/.test(`${j.error?.code} ${j.error?.type}`)) throw noMoney(d);
  if (r.status === 429 || r.status >= 500) throw Object.assign(new Error(`ChatGPT respondió ${r.status}`), { short: String(r.status) });
  throw fatal(`OpenAI no aceptó la petición: ${j.error?.message || r.status}`);
}
async function askGpt({ apiKey, model }, prompt, { signal }) {
  let r;
  try {
    r = await fetch(`${DIRECT.chatgpt.base()}/v1/chat/completions`, {
      method: 'POST', headers: bearer(apiKey), signal, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }),
    });
  } catch (e) { if (signal?.aborted) throw e; throw Object.assign(new Error(`ChatGPT no responde (${e.cause?.code || e.message})`), { short: 'sin conexión' }); }
  const m = (await openaiJson(r)).choices?.[0]?.message;
  if (m?.refusal) throw fatal('ChatGPT prefirió no responder a este tema. Cambia el enfoque o usa otro motor.');
  return m?.content || '';
}

// row = { apiKey, model }
export const askDirect = (id, row, prompt, opts = {}) => (id === 'anthropic' ? askClaude : askGpt)(row, prompt, opts);

// Checks the key (free: it only lists the models) and returns the models to offer as [id, label].
export async function directModels(id, key) {
  const bad = keyProblem(id, key);
  if (bad) throw new Error(bad);
  if (id === 'anthropic') {
    const client = await claude(key, 20000);
    const have = new Set();
    try { for await (const m of client.models.list({ limit: 100 })) have.add(m.id); } catch (e) { throw claudeError(e); }
    const list = DIRECT.anthropic.models.filter(([m]) => have.has(m));
    return list.length ? list : DIRECT.anthropic.models;
  }
  const r = await fetch(`${DIRECT.chatgpt.base()}/v1/models`, { headers: bearer(key), signal: AbortSignal.timeout(20000) });
  const list = rankGpt(((await openaiJson(r)).data || []).map((m) => m.id)).slice(0, 12);
  if (!list.length) throw new Error('Tu clave de OpenAI no tiene modelos de texto disponibles. Revisa sus permisos.');
  return list.map((m, i) => [m, i ? m : `${m} · recomendado`]);
}
