import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadCatalog } from '../src/config.mjs';
import { loadHooks, placeholders, fillHook } from '../src/hooks.mjs';
import { slugify, splitScript, buildTimeline, renderIndexHtml, createProject, listProjects, buildSrt, defaultMeta } from '../src/project.mjs';
import { skillDir, isCloned } from '../src/skills.mjs';
import { trimArgs, musicArgs, subtitleArgs, filterPath, exportArgs, concatList } from '../src/ffmpeg.mjs';
import { describeEvent, claudeArgs, buildPrompt } from '../src/generate.mjs';
import { hfArgs } from '../src/render.mjs';
import { remotionArgs } from '../src/remotion.mjs';

test('catálogo: 15 repos, 126 skills, cada SKILL.md existe en el clon', () => {
  const repos = loadCatalog();
  assert.equal(repos.length, 15);
  const skills = repos.flatMap((r) => r.skills);
  assert.equal(skills.length, 126);
  assert.equal(new Set(skills.map((s) => s.id)).size, skills.length);
  for (const s of skills) {
    if (!isCloned(s.repo)) continue;
    assert.ok(existsSync(join(skillDir(s), 'SKILL.md')), `${s.id} → ${skillDir(s)}`);
  }
});

test('hooks: la base de viral-hooks-skill se parsea por categorías', { skip: loadHooks().length === 0 && 'repo no clonado' }, () => {
  const cats = loadHooks();
  const hooks = cats.flatMap((c) => c.hooks);
  assert.ok(cats.length >= 5);
  assert.ok(hooks.length >= 90, `solo ${hooks.length} hooks`);
  for (const h of hooks) assert.ok(h.formula && h.id.length === 3);
});

test('hooks: placeholders y relleno', () => {
  assert.deepEqual(placeholders('Deja de [verbo] si quieres [meta] [meta]'), ['verbo', 'meta']);
  assert.equal(fillHook('Deja de [verbo] ya', { verbo: 'procrastinar' }), 'Deja de procrastinar ya');
  assert.equal(fillHook('Hola [x]', {}), 'Hola [x]');
});

test('slugify y splitScript', () => {
  assert.equal(slugify('¡Cómo crecer en Instagram!'), 'como-crecer-en-instagram');
  assert.equal(slugify('!!!'), 'reel');
  assert.deepEqual(splitScript('Uno. Dos!\nTres'), ['Uno.', 'Dos!', 'Tres']);
});

test('timeline: hook 0–3 s, CTA al final, cuerpo sin solapes', () => {
  const t = buildTimeline({ duration: 15, lines: ['a', 'b', 'c'] });
  assert.deepEqual(t.hook, { start: 0, duration: 3 });
  assert.equal(t.cta.start, 12.5);
  assert.equal(t.body[0].start, 3);
  const last = t.body.at(-1);
  assert.ok(last.start + last.duration <= t.cta.start + 1e-9);
});

test('scaffold HTML cumple el contrato HyperFrames y escapa el texto', () => {
  const html = renderIndexHtml(defaultMeta({ title: 'T', hook: '<b>x</b>', script: 'Uno. Dos.', duration: 12 }));
  assert.match(html, /data-composition-id="main"/);
  assert.match(html, /window\.__timelines\["main"\] = tl/);
  assert.match(html, /assets\/gsap\.min\.js/);
  assert.ok(!html.includes('<b>x</b>'));
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  const ids = [...html.matchAll(/data-hf-id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!/setTimeout|requestAnimationFrame|https?:\/\/cdn/.test(html));
});

test('createProject crea la estructura y evita colisiones de slug', () => {
  const root = mkdtempSync(join(tmpdir(), 'rf-'));
  try {
    const a = createProject({ title: 'Mi reel', duration: 500 }, { root });
    const b = createProject({ title: 'Mi reel' }, { root });
    assert.equal(a.meta.slug, 'mi-reel');
    assert.equal(b.meta.slug, 'mi-reel-2');
    assert.equal(a.meta.duration, 90);
    for (const f of ['index.html', 'reelforge.json', 'hyperframes.json', 'CLAUDE.md', 'assets/gsap.min.js']) assert.ok(existsSync(join(a.dir, f)), f);
    assert.equal(listProjects(root).length, 2);
    assert.equal(JSON.parse(readFileSync(join(a.dir, 'reelforge.json'), 'utf8')).title, 'Mi reel');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildSrt usa la misma timeline que el scaffold', () => {
  const srt = buildSrt({ duration: 15, hook: 'Hook', script: 'Uno. Dos.', cta: 'Sígueme' });
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:03,000\nHook\n/);
  assert.match(srt, /00:00:12,500 --> 00:00:15,000\nSígueme/);
  assert.equal(srt.match(/-->/g).length, 4);
});

test('ffmpeg: argumentos', () => {
  assert.deepEqual(trimArgs('i.mp4', 'o.mp4', { start: 1, end: 4 }).slice(0, 5), ['-y', '-ss', '1', '-to', '4']);
  assert.equal(filterPath('C:\\a\\b.srt'), 'C\\:/a/b.srt');
  assert.ok(subtitleArgs('i', 'C:\\x.srt', 'o').join(' ').includes("subtitles='C\\:/x.srt'"));
  assert.ok(musicArgs('v', 'm', 'o', { duck: true }).join(' ').includes('sidechaincompress'));
  assert.ok(!musicArgs('v', 'm', 'o').join(' ').includes('sidechaincompress'));
  assert.ok(exportArgs('i', 'o', 'youtube').includes('12M'));
  assert.equal(concatList(["C:\\it's.mp4"]), "file 'C:/it'\\''s.mp4'\n");
});

test('hyperframes y remotion: argumentos', () => {
  const a = hfArgs('render', '/p', { name: 'x', quality: 'looks' });
  assert.equal(a[1], 'render');
  assert.ok(a.join(' ').includes('-q looks --format mp4'));
  assert.ok(hfArgs('preview', '/p').includes('--background'));
  const r = remotionArgs({ composition: 'Ad', output: 'o.mp4', props: { a: 1 } });
  assert.deepEqual(r.slice(1, 4), ['--no-install', 'remotion', 'render']);
  assert.equal(r.at(-1), '{"a":1}');
});

test('generate: prompt, argumentos de claude y eventos stream-json', () => {
  const skills = loadCatalog()[0].skills.slice(0, 1);
  const args = claudeArgs('hola', skills);
  assert.equal(args[args.indexOf('-p') + 1], 'hola');
  assert.deepEqual(args.slice(args.indexOf('--setting-sources'), args.indexOf('--setting-sources') + 2), ['--setting-sources', 'project,local']);
  assert.ok(args.includes('--add-dir'));
  assert.ok(!args.includes('Bash'), 'Bash sin restringir no debe permitirse');
  assert.match(buildPrompt(defaultMeta({ title: 'X' }), skills), /SKILL\.md/);
  assert.equal(describeEvent('no json'), 'no json');
  assert.equal(describeEvent(JSON.stringify({ type: 'system' })), null);
  assert.equal(
    describeEvent(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'index.html' } }] } })),
    '⚙ Edit index.html',
  );
  assert.match(describeEvent(JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0.1234 })), /\$0\.123/);
});
