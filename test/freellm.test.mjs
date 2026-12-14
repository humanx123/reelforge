import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// A fake FreeLLMAPI desktop app: local session, unified key and a model list.
const KEY = 'freellmapi-test0000000000000000abcd';
const server = createServer((req, res) => {
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/api/auth/status') return json(200, { desktop: true });
  if (req.url === '/api/auth/desktop-session' && req.method === 'POST') return json(200, { token: 'sess-1' });
  if (req.url === '/api/settings/api-key') return req.headers.authorization === 'Bearer sess-1' ? json(200, { apiKey: KEY }) : json(401, {});
  if (req.url === '/v1/models') return req.headers.authorization === `Bearer ${KEY}` ? json(200, { data: [{ id: 'a' }, { id: 'b' }] }) : json(401, {});
  json(404, {});
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const root = mkdtempSync(join(tmpdir(), 'rf-fl-'));
process.env.APPDATA = root;
process.env.REELFORGE_HOME = join(root, 'rf');
mkdirSync(join(root, 'FreeLLMAPI'), { recursive: true });
mkdirSync(process.env.REELFORGE_HOME, { recursive: true });
writeFileSync(join(root, 'FreeLLMAPI', 'config.json'), JSON.stringify({ port }));

const FL = await import('../src/freellm.mjs');
const LLM = await import('../src/llm.mjs');

test.after(() => server.close());

test('reads the port of the desktop app and recognises its local URL only', () => {
  assert.equal(FL.flPort(), port);
  assert.equal(FL.flBaseUrl(), `http://127.0.0.1:${port}/v1`);
  assert.ok(FL.isLocalDesktopUrl(`http://127.0.0.1:${port}/v1`));
  assert.ok(!FL.isLocalDesktopUrl('http://192.168.1.5:3001/v1'));
  assert.ok(!FL.isLocalDesktopUrl(`http://127.0.0.1:${port + 1}/v1`));
});

test('links ReelForge to the local server with its own key', async () => {
  assert.ok(await FL.isUp());
  await FL.link();
  const cfg = JSON.parse(readFileSync(LLM.LLM_FILE, 'utf8'));
  assert.equal(cfg.provider, 'openai');
  assert.equal(cfg.baseUrl, `http://127.0.0.1:${port}/v1`);
  assert.equal(cfg.apiKey, KEY);
  const t = await LLM.testLlm();
  assert.match(t.detail, /2 modelos/);
  const st = await FL.flStatus();
  assert.equal(st.running, true);
  assert.equal(st.linked, true);
});

test('busy providers are retried, other errors are not', async () => {
  let calls = 0;
  const busy = createServer((req, res) => {
    calls++;
    if (calls < 3) { res.writeHead(502); return res.end('{"error":"rate_limited"}'); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'hola' } }] }));
  });
  await new Promise((r) => busy.listen(0, '127.0.0.1', r));
  LLM.saveLlmConfig({ provider: 'openai', baseUrl: `http://127.0.0.1:${busy.address().port}/v1`, apiKey: 'k', model: 'auto' });
  const lines = [];
  assert.equal(await LLM.completeText('x', { waits: [10, 10, 10], log: (l) => lines.push(l) }), 'hola');
  assert.equal(calls, 3);
  assert.equal(lines.length, 2);
  calls = -100; // now every call answers 502 → gives up after the retries with advice
  await assert.rejects(LLM.completeText('x', { waits: [5, 5] }), /saturados/);
  busy.close();
});

test('a model preference list falls back to the next model', async () => {
  assert.deepEqual(LLM.modelChain('nemotron-3-ultra-550b, auto'), ['nemotron-3-ultra-550b', 'auto']);
  assert.deepEqual(LLM.modelChain(''), ['auto']);
  const seen = [];
  const srv = createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const m = JSON.parse(b).model; seen.push(m);
      if (m === 'top') { res.writeHead(429); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: `ok ${m}` } }] }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  LLM.saveLlmConfig({ provider: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'top, auto' });
  assert.equal(await LLM.completeText('x', { waits: [5] }), 'ok auto');
  assert.deepEqual(seen, ['top', 'auto']);
  srv.close();
});

test('scene engine: board is cleaned and the page keeps every phrase', async () => {
  const SC = await import('../src/scenes.mjs');
  const G = await import('../src/generate.mjs');
  const meta = { title: 'T', hook: 'El 90% no lo sabe.', script: 'Uno dos tres.\nCuatro cinco.', cta: 'Síguenos.', handle: '@x', duration: 12, theme: 'noche', preset: 'shorts', slug: 't' };
  const b = SC.normalizeBoard({ scenes: [{ kind: 'stat', value: '50%' }, { kind: 'stat', value: '7', keyword: 'nada' }, { kind: 'compare' }, {}] }, meta);
  assert.deepEqual(b.map((s) => s.kind), ['hook', 'icon', 'icon', 'cta']);
  assert.equal(b[1].keyword, '');
  const html = SC.renderScenes(meta, b);
  assert.match(html, /data-composition-id="main"/);
  assert.deepEqual(G.missingPhrases(html, meta), []);
  assert.match(html, /Suscríbete para más ciencia viral/);
});

test('the Opus agent: fusion first, then the normal models', async () => {
  const seen = [];
  let fusion = 200;
  const srv = createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'auto' }, { id: 'fusion', available: true }, { id: 'claude-opus-4-5', owned_by: 'freellmapi' }, { id: 'deepseek-v4', execution_status: 'ready' }] }));
      const m = JSON.parse(b).model; seen.push(m);
      if (m === 'fusion') { res.statusCode = fusion; res.setHeader('x-routed-via', 'fusion(a+b -> c)'); }
      res.end(JSON.stringify({ choices: [{ message: { content: m === 'fusion' && fusion === 201 ? 'sin json' : `{"m":"${m}"}` } }] }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = { provider: 'openai', baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'k', model: 'deepseek-v4, auto', power: 'alta', fusion: true };
  const run = async (cfg, opts = { agent: true }) => { seen.length = 0; LLM.saveLlmConfig({ ...base, ...cfg }); return [(await LLM.askJson('x', opts)).m, ...seen]; };
  const lines = [];
  assert.deepEqual(await run({}, { agent: true, log: (l) => lines.push(l) }), ['fusion', 'fusion']);
  assert.match(lines.join('\n'), /a\+b · juez: c/);
  assert.deepEqual(await run({}, {}), ['deepseek-v4', 'deepseek-v4']); // corrections
  assert.deepEqual(await run({ fusion: false }), ['deepseek-v4', 'deepseek-v4']);
  assert.deepEqual(await run({ power: 'rapida' }), ['deepseek-v4', 'deepseek-v4']);
  assert.deepEqual(await run({ model: 'deepseek-v4' }), ['deepseek-v4', 'deepseek-v4']); // one exact model
  for (fusion of [400, 502, 201]) assert.deepEqual(await run({}), ['deepseek-v4', 'fusion', 'deepseek-v4']);
  assert.match((await LLM.testLlm()).detail, /agente Claude · Opus \(fusion\) listo/);
  assert.equal(await LLM.bestModels(), 'deepseek-v4, auto'); // the Opus slot is not a model
  assert.equal(LLM.saveLlmConfig({ ...base, fusion: undefined }).fusion, true);
  srv.close();
});
