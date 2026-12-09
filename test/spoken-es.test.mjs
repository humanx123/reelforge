import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spokenEs, numberEs } from '../src/spoken-es.mjs';
import { cuePlan, moodFor } from '../src/soundtrack.mjs';

test('numbers are read in Spanish words', () => {
  assert.equal(numberEs(2024), 'dos mil veinticuatro');
  assert.equal(numberEs(1500000), 'un millón quinientos mil');
  assert.equal(spokenEs('20% menos demencia'), 'veinte por ciento menos demencia');
  assert.equal(spokenEs('21 años y 1 día'), 'veintiún años y un día');
  assert.equal(spokenEs('un mapa 3D'), 'un mapa tres de');
  assert.equal(spokenEs('+50 % en 2016'), 'más cincuenta por ciento en dos mil dieciséis');
  assert.equal(spokenEs('0.05 mm'), 'cero punto cero cinco milímetros');
  assert.equal(spokenEs('10,000 personas, 2× más'), 'diez mil personas, dos veces más');
  assert.doesNotMatch(spokenEs('El 7 de 10 y 3,5 km'), /\d/);
});

test('sound effects follow the phrases of the voice', () => {
  const t = [{ text: 'Hola', start: 0.2, end: 2 }, { text: 'Un 20% menos', start: 2.3, end: 5 }, { text: 'Suscríbete para más ciencia viral.', start: 5.3, end: 7 }];
  const cues = cuePlan(t, 9);
  assert.equal(cues[0].type, 'impact');
  assert.equal(cues.filter((c) => c.type === 'whoosh').length, 2);
  assert.ok(cues.some((c) => c.type === 'tick'));
  assert.ok(cues.some((c) => c.type === 'bell'));
  assert.ok(cues.every((c) => c.at >= 0 && c.at < 9));
  assert.equal(moodFor('microplásticos en el cerebro'), 'serious');
  assert.equal(moodFor('la energía oscura del universo'), 'wonder');
});
