import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Fake Anthropic and OpenAI on one port. No real key or service is used here.
const CK = 'sk-ant-api03-prueba000000000000000000', OK = 'sk-proj-prueba00000000000000000000';
const seen = [];
let mode = 'ok';
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; }).on('end', () => {
    const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const auth = `${req.headers.authorization || ''} ${req.headers['x-api-key'] || ''}`;
    const q = body ? JSON.parse(body) : null;
    seen.push({ url: req.url, q, auth });
    const path = req.url.split('?')[0];
    if (auth.includes(CK)) {
      if (path === '/v1/models') return json(200, { data: [{ id: 'claude-opus-5-5', type: 'model' }, { id: 'claude-haiku-5-5', type: 'model' }], has_more: false });
      if (mode === 'refusal' || mode === 'ok') {
        const ev = (t, o) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...o })}\n\n`);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: q.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '{"hola":1}' } });
        ev('content_block_stop', { index: 0 });
        ev('message_delta', { delta: { stop_reason: mode === 'refusal' ? 'refusal' : 'end_turn' }, usage: { output_tokens: 2 } });
        ev('message_stop', {});
        return res.end();
      }
      return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } });
    }
    if (auth.includes(OK)) {
      if (path === '/v1/models') return json(200, { data: ['gpt-5-mini', 'gpt-5', 'gpt-4o', 'gpt-5-2025-08-07', 'tts-1'].map((id) => ({ id })) });
      if (mode === 'broke') return json(429, { error: { code: 'insufficient_quota', message: 'quota' } });
      if (mode === 'busy') { mode = 'ok'; return json(503, {}); }
      return json(200, { choices: [{ message: { content: '{"gpt":2}' } }] });
    }
    json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid' } });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;
process.env.REELFORGE_ANTHROPIC_BASE = url;
process.env.REELFORGE_OPENAI_BASE = url;
process.env.REELFORGE_HOME = mkdtempSync(join(tmpdir(), 'rf-direct-'));
const LLM = await import('../src/llm.mjs');
const D = await import('../src/direct.mjs');
test.after(() => server.close());
test.beforeEach(() => { mode = 'ok'; });

test('a key of the wrong service, or a subscription token, is explained before any request', () => {
  assert.match(D.keyProblem('anthropic', OK), /sk-ant-/);
  assert.match(D.keyProblem('chatgpt', CK), /OpenAI/);
  assert.match(D.keyProblem('anthropic', 'sk-ant-oat01-aaaaaaaaaaaaaaaaaaaa'), /suscripción/);
  assert.equal(D.keyProblem('anthropic', CK), '');
  assert.equal(seen.length, 0);
});

test('each engine keeps its own key and the server key is never sent to them', async () => {
  LLM.saveLlmConfig({ provider: 'openai', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'freellmapi-secreta' });
  LLM.saveLlmConfig({ provider: 'anthropic', direct: { anthropic: { apiKey: CK } } });
  LLM.saveLlmConfig({ provider: 'chatgpt', direct: { chatgpt: { apiKey: OK, model: 'gpt-5' } } });
  const c = LLM.loadLlmConfig();
  assert.equal(c.direct.anthropic.apiKey, CK);
  assert.equal(c.direct.chatgpt.apiKey, OK);
  assert.equal(c.apiKey, 'freellmapi-secreta');
  const shown = JSON.stringify(LLM.maskedLlmConfig());
  for (const k of [CK, OK, 'freellmapi-secreta']) assert.ok(!shown.includes(k));
  assert.deepEqual(await LLM.askJson('x'), { gpt: 2 });
  assert.ok(seen.every((s) => !s.auth.includes('freellmapi-secreta')));
  assert.match(readFileSync(LLM.LLM_FILE, 'utf8'), /"provider": "chatgpt"/);
});

test('Claude: lists the models of the key, streams the answer and respects the power', async () => {
  LLM.saveLlmConfig({ provider: 'anthropic', power: 'maxima' });
  assert.deepEqual((await LLM.listDirect('anthropic')).map(([m]) => m), ['claude-opus-5-5', 'claude-haiku-5-5']);
  assert.deepEqual(await LLM.askJson('x'), { hola: 1 });
  const { q } = seen.at(-1);
  assert.equal(q.model, 'claude-opus-5-5');
  assert.equal(q.output_config.effort, 'high');
  assert.match((await LLM.testLlm()).detail, /Claude responde/);
  assert.equal(LLM.claudeCliRoute().env.ANTHROPIC_API_KEY, CK);
  mode = 'refusal';
  await assert.rejects(LLM.completeText('x', { waits: [5] }), /prefirió no responder/);
  mode = 'broke';
  await assert.rejects(LLM.completeText('x', { waits: [5] }), /no tiene saldo/);
});

test('ChatGPT: ranks models, retries when busy and stops when there is no balance', async () => {
  LLM.saveLlmConfig({ provider: 'chatgpt' });
  assert.deepEqual((await LLM.listDirect('chatgpt')).map(([m]) => m), ['gpt-5', 'gpt-5-mini', 'gpt-4o'].filter((m) => /^gpt-\d/.test(m)));
  mode = 'busy';
  assert.equal(await LLM.completeText('x', { waits: [5] }), '{"gpt":2}');
  mode = 'broke';
  const n = seen.length;
  await assert.rejects(LLM.completeText('x', { waits: [5, 5] }), /no tiene saldo/);
  assert.equal(seen.length, n + 1);
  assert.deepEqual(LLM.claudeCliRoute().env, {});
});

test('a direct engine cannot be chosen without its key', () => {
  process.env.REELFORGE_HOME = mkdtempSync(join(tmpdir(), 'rf-direct-'));
  assert.throws(() => LLM.saveLlmConfig({ provider: 'anthropic', direct: { anthropic: { apiKey: 'corta' } } }), /clave completa/);
  assert.throws(() => LLM.saveLlmConfig({ provider: 'inventado', baseUrl: 'ftp://x' }), /http/);
});
