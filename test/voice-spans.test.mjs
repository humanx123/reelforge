import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinSpans, joinSpoken } from '../src/voice.mjs';

test('joinSpans keeps where each phrase sits in the narration', () => {
  const parts = ['¿Sabías esto?', '  Un estudio  lo midió', 'Suscríbete.'];
  const { text, spans } = joinSpans(parts);
  assert.equal(text, '¿Sabías esto? Un estudio lo midió. Suscríbete.');
  assert.equal(text, joinSpoken(parts));
  for (const s of spans) assert.equal(text.slice(s.start, s.end), s.text);
  assert.deepEqual(spans.map((s) => s.text), ['¿Sabías esto?', 'Un estudio lo midió', 'Suscríbete.']);
});

test('eleven_v3 gets one emotion per phrase and the timings still point at the plain text', async () => {
  const { elevenTagged, phraseEmotion } = await import('../src/voice.mjs');
  const parts = ['¿Y si una luz lavara el cerebro?', 'Lo midieron en ratones', 'No es un tratamiento probado.', 'Suscríbete para más ciencia viral.'];
  const { text, spans } = joinSpans(parts);
  const t = elevenTagged(text, spans, 'eleven_v3', 'es');
  assert.match(t.text, /^\[Mexican Spanish accent\]\[excited\] \[curious\] ¿Y si/);
  assert.match(t.text, /\[serious\] No es/);
  assert.match(t.text, /\[warmly\] Suscríbete/);
  for (let i = 0; i < text.length; i++) assert.equal(t.text[t.map[i]], text[i]);
  assert.equal(phraseEmotion('Ciento treinta y nueve mil neuronas', 1), '[amazed]');
  const plain = elevenTagged(text, spans, 'eleven_multilingual_v2', 'es');
  assert.equal(plain.text, text);
});

test('health advice is said seriously', async () => {
  const { phraseEmotion } = await import('../src/voice.mjs');
  assert.equal(phraseEmotion('Y acudir a atención médica ante cualquier complicación.', 0), '[serious]');
  assert.equal(phraseEmotion('Consulta a tu médico.', 3), '[serious]');
});
