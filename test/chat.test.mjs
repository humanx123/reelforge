import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseActions, visibleText, parseChatEvent, chatArgs, buildSystemPrompt, scriptPatch, historyPreamble } from '../src/chat.mjs';

const F = '```';

test('parseActions extracts valid blocks and strips them from the prose', () => {
  const text = `Hola, elige.\n\n${F}rf-action\n{"type":"ask","question":"¿Plataforma?","options":["A","B"]}\n${F}\n${F}rf-action\n{"type":"stage","stage":"guion"}\n${F}`;
  const r = parseActions(text);
  assert.equal(r.text, 'Hola, elige.');
  assert.deepEqual(r.actions.map((a) => a.type), ['ask', 'stage']);
});

test('parseActions drops malformed JSON and unknown types', () => {
  const r = parseActions(`x\n${F}rf-action\n{nope}\n${F}\n${F}rf-action\n{"type":"rm -rf"}\n${F}`);
  assert.equal(r.text, 'x');
  assert.equal(r.actions.length, 0);
});

test('visibleText hides finished and still-open action blocks while streaming', () => {
  assert.equal(visibleText(`Hola\n${F}rf-action\n{"type":"ask"`), 'Hola');
  assert.equal(visibleText(`Hola\n${F}rf-action\n{"type":"stage","stage":"idea"}\n${F}\nfin`), 'Hola\n\nfin');
});

test('parseChatEvent maps stream-json lines', () => {
  assert.deepEqual(parseChatEvent('{"type":"system","subtype":"init","session_id":"s1"}'), { kind: 'session', id: 's1' });
  assert.deepEqual(parseChatEvent(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ho' } } })), { kind: 'delta', text: 'ho' });
  const tool = parseChatEvent(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'WebSearch', input: { query: 'reels 2026' } }] } }));
  assert.equal(tool.kind, 'tool');
  assert.deepEqual(tool.tools, [{ name: 'WebSearch', hint: 'reels 2026' }]);
  const res = parseChatEvent(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, session_id: 's1', result: 'ok', total_cost_usd: 0.01 }));
  assert.equal(res.ok, true);
  assert.equal(parseChatEvent(''), null);
});

test('chatArgs only allows read/research tools and resumes sessions', () => {
  const a = chatArgs({ message: 'hola', system: 'SYS', sessionId: 'abc', addDirs: ['/repos'] });
  const tools = a.slice(a.indexOf('--allowedTools') + 1, a.indexOf('--allowedTools') + 6);
  assert.deepEqual(tools, ['WebSearch', 'WebFetch', 'Read', 'Glob', 'Grep']);
  assert.ok(!a.includes('Bash') && !a.includes('Edit') && !a.includes('Write'));
  assert.equal(a[a.indexOf('--resume') + 1], 'abc');
  assert.equal(a[a.indexOf('--add-dir') + 1], '/repos');
});

test('buildSystemPrompt includes the project, stage and catalog status', () => {
  const p = buildSystemPrompt({ title: 'Mi reel', preset: 'reels', pipeline: ['a/x'] },
    [{ repo: 'o/r', cloned: false, skills: [{ id: 'o/r:k', name: 'k', installed: false }] }], 'guion');
  assert.match(p, /Mi reel/);
  assert.match(p, /Etapa actual: guion/);
  assert.match(p, /o\/r:k · k — requiere clonar/);
  assert.match(p, /Pipeline de skills: a\/x/);
});

test('scriptPatch normalizes a script action', () => {
  assert.deepEqual(scriptPatch({ title: ' T ', hook: 'H', script: ['a', 'b'], cta: 'C', duration: 999 }, 'reels').script, 'a\nb');
  assert.ok(scriptPatch({ duration: 999 }, 'reels').duration <= 180);
  assert.equal(scriptPatch({ duration: 2 }).duration, 6);
  assert.deepEqual(scriptPatch({ title: '  ', foo: 1 }), {});
});

test('historyPreamble is empty without messages and labels roles', () => {
  assert.equal(historyPreamble([]), '');
  assert.match(historyPreamble([{ role: 'user', text: 'hola' }, { role: 'assistant', text: 'qué tal' }]), /Usuario: hola\n\nGuía: qué tal/);
});
