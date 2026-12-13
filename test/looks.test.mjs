import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STYLES, styleKeys, styleSkills } from '../src/styles.mjs';
import { LOOKS, contrast } from '../src/looks.mjs';
import { renderScenes, normalizeBoard, phrases } from '../src/scenes.mjs';
import { missingPhrases } from '../src/generate.mjs';
import { allSkills } from '../src/skills.mjs';

const meta = {
  title: 'Prueba', slug: 'prueba', preset: 'shorts', theme: 'noche', duration: 24, handle: '@canal',
  hook: 'Tu intestino tiene su propio cerebro.',
  script: 'Contiene 500 millones de neuronas.\nEl cerebro decide rápido, el intestino decide lento.\nResponde a comida, estrés y sueño.\nComes fibra y crecen bacterias.',
  cta: 'Cuida tus bacterias.',
};
const board = normalizeBoard({ scenes: [
  { kind: 'hook', headline: 'Segundo cerebro', icon: 'brain' },
  { kind: 'stat', value: '500', label: 'millones' },
  { kind: 'compare', a: { label: 'Cerebro', level: 90 }, b: { label: 'Intestino', level: 40 } },
  { kind: 'list', items: [{ label: 'Comida' }, { label: 'Estrés' }, { label: 'Sueño' }] },
  { kind: 'process', items: [{ label: 'Fibra' }, { label: 'Bacterias' }] },
  { kind: 'cta' }] }, meta);

test('cada estilo tiene dibujo propio, grupo, descripción y muestra', () => {
  assert.deepEqual(Object.keys(LOOKS).sort(), styleKeys().filter((k) => k !== 'limpio').sort());
  for (const [k, s] of Object.entries(STYLES)) {
    assert.ok(s.group && s.label && s.desc, k);
    assert.ok(existsSync(fileURLToPath(new URL(`../gui/styles/${k}.webp`, import.meta.url))), `falta la muestra de ${k}`);
  }
});

test('las skills de cada estilo existen en el catálogo', () => {
  const names = new Set(allSkills().map((s) => s.name));
  for (const [k, s] of Object.entries(STYLES)) for (const n of s.skills) assert.ok(names.has(n), `${k}: ${n}`);
  const got = styleSkills({ style: 'papel', pipeline: ['haiderfarooq3__paper-reel/paper-reel'] }, allSkills());
  assert.deepEqual(got.map((s) => s.name), ['paper-cutout']);
  assert.deepEqual(styleSkills({ style: 'papel' }, allSkills(), () => false), []);
  assert.deepEqual(styleSkills({ style: 'no-existe' }, allSkills()), []);
});

test('todos los estilos dibujan el guion completo, sin red y siempre igual', () => {
  const seen = new Set();
  for (const style of styleKeys()) {
    for (const theme of ['noche', 'papel']) {
      const html = renderScenes({ ...meta, style, theme }, board);
      assert.deepEqual(missingPhrases(html, meta), [], style);
      assert.equal(html, renderScenes({ ...meta, style, theme }, board), `${style} no es determinista`);
      assert.doesNotMatch(html.replace(/<(style|script)[\s\S]*?<\/\1>/g, ''), /\/\*|\*\//, `${style}: comentario visible`);
      assert.doesNotMatch(html, /undefined|NaN|\[object/, style);
      assert.doesNotMatch(html.replace(/http:\/\/www\.w3\.org\/[^"' )]*/g, ''), /https?:\/\//, style);
      if (theme === 'noche') seen.add(html);
    }
  }
  assert.equal(seen.size, styleKeys().length);
  assert.equal(phrases(meta).length, board.length);
});

test('la letra de cada estilo se lee sobre su fondo', () => {
  for (const [k, l] of Object.entries(LOOKS)) if (l.p) {
    assert.ok(contrast(l.p[1], l.p[0]) >= 4.5, `${k}: texto ${contrast(l.p[1], l.p[0]).toFixed(1)}`);
  }
});

test('la interfaz carga sus scripts después de todos los elementos que usan', () => {
  const read = (f) => readFileSync(fileURLToPath(new URL(`../gui/${f}`, import.meta.url)), 'utf8');
  const html = read('index.html');
  const before = html.slice(0, html.indexOf('<script src="app.js"'));
  for (const f of ['app.js', 'vrec.js']) for (const [, id] of read(f).matchAll(/^\$\('#([\w-]+)'\)/gm)) assert.ok(before.includes(`id="${id}"`), `${f}: #${id}`);
});
