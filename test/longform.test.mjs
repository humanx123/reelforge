import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.REELFORGE_HOME = mkdtempSync(join(tmpdir(), 'rf-long-'));
const L = await import('../src/longform.mjs');

const say = (n) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(' ');
const chapter = (name, beats) => ({ name, beats: Array.from({ length: beats }, (_, i) => ({ say: say(18), v: i % 2 ? { t: 'text', text: 'Hola' } : { t: 'big', big: '9', label: 'x' } })) });

test('normalize fixes unknown templates, fake refs and doi urls', () => {
  const g = L.normalizeGuion({ title: 'Virus gigantes', refs: [{ id: 'La Scola', doi: 'https://doi.org/10.1126/science.1081867' }],
    chapters: [{ name: 'A', beats: [{ say: 'uno', v: { t: 'nope', text: 'x' } }, { say: 'dos', v: { t: 'ref', ref: 'otra' } }, { say: 'tres', v: { t: 'ref', ref: 'la-scola' } }] }] });
  assert.equal(g.id, 'virus-gigantes');
  assert.equal(g.refs['la-scola'].doi, '10.1126/science.1081867');
  assert.deepEqual(g.chapters[0].beats.map((b) => b.v.t), ['text', 'text', 'ref']);
});

test('lint blocks short videos and unverified sources, passes a 10+ min script', () => {
  const short = L.normalizeGuion({ title: 'x', chapters: [chapter('A', 3), chapter('B', 3), chapter('C', 3)] });
  assert.match(L.lintGuion(short).errors.join(), /faltan/);
  const long = L.normalizeGuion({ title: 'x', refs: [{ id: 'a', doi: '10.1/x', verified: true }], chapters: [chapter("A", 34), chapter("B", 34), { ...chapter("C", 34), beats: [...chapter("C", 34).beats, { say: 'suscríbete', v: { t: 'sub' } }] }] });
  const l = L.lintGuion(long);
  assert.deepEqual(l.errors, []);
  assert.ok(l.seconds >= 600);
  long.refs.a.verified = false;
  assert.match(L.lintGuion(long).errors.join(), /Crossref/);
});

test('verifyRefs keeps real DOIs with Crossref metadata and flags mismatches', async () => {
  const fetchFn = async (url) => url.includes('bad')
    ? { ok: false, status: 404 }
    : { ok: true, json: async () => ({ message: { DOI: '10.1/ok', title: ['A giant virus in amoebae'], 'container-title': ['Science'], published: { 'date-parts': [[2003, 3]] }, author: [{ family: 'La Scola', given: 'Bernard' }, { family: 'X' }] } }) };
  const out = await L.verifyRefs({ ok: { id: 'ok', doi: '10.1/ok', title: 'A giant virus in amoebae' }, wrong: { id: 'wrong', doi: '10.1/ok', title: 'Plastic in testicles' }, bad: { id: 'bad', doi: '10.1/bad' } }, { fetchFn });
  assert.equal(out.ok.verified, true);
  assert.equal(out.ok.authors, 'La Scola B, et al.');
  assert.equal(out.ok.journal, 'Science');
  assert.equal(out.wrong.verified, false);
  assert.equal(out.bad.verified, false);
});

test('writeGuion asks for an outline, then one call per chapter, and saves it', async () => {
  const prompts = [];
  const askJson = async (p) => {
    prompts.push(p);
    if (prompts.length === 1) return { title: 'Virus gigantes', thumb: 'Virus gigantes', hook: '¿Y si un virus fuera más grande que una bacteria?', tags: ['virus'], refs: [], chapters: [{ id: 'intro', name: 'Intro', minutes: 1 }, { id: 'a', name: 'Mimivirus', minutes: 5 }, { id: 'b', name: 'Cierre', minutes: 1 }] };
    return { beats: [{ say: say(15), v: { t: 'text', text: 'x' } }] };
  };
  const g = await L.writeGuion({ topic: 'virus gigantes', minutes: 12 }, { askJson });
  assert.equal(prompts.length, 4);
  assert.match(prompts[0], /12 minutos/);
  assert.match(prompts[2], /unas 15\d\d palabras/); // 5/7 of 12 min at 175 wpm, +5 %
  assert.equal(L.loadGuion(g.id).chapters.length, 3);
  assert.equal(L.listLong()[0].id, 'virus-gigantes');
});

test('description has YouTube chapter stamps and sources; srt timing is right', () => {
  const g = L.normalizeGuion({ title: 't', hook: 'h', refs: [{ id: 'a', doi: '10.1/x', authors: 'A', date: '2003', title: 'T', journal: 'J' }], chapters: [chapter('Intro', 1), chapter('Dos', 1)] });
  const d = L.description(g, L.chapterStarts([65.2, 30]));
  assert.match(d, /^0:00 Intro$/m);
  assert.match(d, /^1:05 Dos$/m);
  assert.match(d, /https:\/\/doi.org\/10.1\/x/);
  assert.match(L.srt([{ start: 3661.5, end: 3662, text: 'hola' }]), /01:01:01,500 --> 01:01:02,000\nhola/);
});

test('chapter page renders every template and the camera timeline', () => {
  const refs = { a: { id: 'a', doi: '10.1/x', authors: 'A', date: '2003', title: 'T', journal: 'J' } };
  const vs = [{ t: 'title', n: '1', text: 'x' }, { t: 'count', to: 5, label: 'l' }, { t: 'dots', n: 10, k: 3, label: 'l' }, { t: 'bars', label: 'l', bars: [{ l: 'a', v: 1, s: '1' }] }, { t: 'list', items: ['a'] },
    { t: 'compare', a: 'a', av: 'b', b: 'c', bv: 'd' }, { t: 'steps', items: ['a', 'b'] }, { t: 'timeline', items: [{ y: '1', l: 'a' }] }, { t: 'quote', text: 'q', who: 'w' }, { t: 'warn', text: 'w' }, { t: 'tip', n: '1', text: 't' }, { t: 'ref', ref: 'a' }, { t: 'sub' }];
  const g = L.normalizeGuion({ title: 't', refs: Object.values(refs), chapters: [{ name: 'A', beats: vs.map((v) => ({ say: 'dos palabras', v })) }] });
  const T = vs.map((_, i) => ({ start: 0.5 + i * 4, end: 3 + i * 4 }));
  const html = L.chapterPage(g, g.chapters[0], T, T.at(-1).end + 1, { from: 0, to: 1 }, '#fff');
  assert.equal((html.match(/class="cell"/g) || []).length, vs.length);
  assert.match(html, /window.__timelines\["main"\] = tl/);
  assert.match(html, /draw\("#s1"/);
  assert.match(html, /id="wipe"[^>]*><b>A<\/b>/);
  assert.match(html, /wf\("#c0 \.tt"/);
  assert.equal((html.match(/<circle /g) || []).length, 22);
  assert.match(L.thumbHtml(g), /<span>T<\/span>/);
});

test('long QA wants 16:9 1080p, 10+ min, -14 LUFS and no black or frozen stretches', () => {
  const info = { width: 1920, height: 1080, duration: 700, hasAudio: true };
  assert.equal(L.scoreLong({ info, measures: { lufs: -14.1, peak: -1.6, silences: [], black: [], freezes: [] } }).ok, true);
  const bad = L.scoreLong({ info: { ...info, duration: 300 }, measures: { lufs: -20, freezes: [8] } });
  assert.deepEqual(bad.checks.filter((c) => !c.ok).map((c) => c.label), ['Dura más de 10 min', 'Volumen de YouTube (-14 LUFS)', 'La imagen no se queda quieta más de 6 s']);
});

test('own voice takes are keyed by the line text and the enhanced one wins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lfv-'));
  const k = L.takeKey('Hola mundo ');
  assert.match(k, L.TAKE_KEY);
  assert.equal(k, L.takeKey('Hola mundo'));
  assert.equal(L.ownTake(dir, 'Hola mundo'), null);
  mkdirSync(join(dir, 'voz'));
  writeFileSync(join(dir, 'voz', `${k}.webm`), 'x');
  assert.match(L.ownTake(dir, 'Hola mundo'), /\.webm$/);
  writeFileSync(join(dir, 'voz', `${k}-mejorada.mp3`), 'x');
  assert.match(L.ownTake(dir, 'Hola mundo'), /-mejorada\.mp3$/);
  assert.equal(L.ownTake(dir, 'Otra frase'), null);
});

test('layered chat: outline → refs → write chapters by plan → look; plan survives normalize', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ message: { DOI: '10.1/ok', title: ['A giant virus in amoebae'], 'container-title': ['Science'], published: { 'date-parts': [[2003]] }, author: [{ family: 'La Scola' }] } }) });
  const asked = [];
  const askJson = async (p) => { asked.push(p); return { beats: [{ say: say(18), v: { t: 'img', q: 'Mimivirus', cap: 'Mimivirus' } }] }; };
  let { g, layer } = await L.applyLongChat(null, [{ op: 'outline', title: 'Virus chat', topic: 'virus', minutes: 12, chapters: [{ name: 'Intro', minutes: 1 }, { name: 'Medio', minutes: 8 }, { name: 'Cierre', minutes: 1 }] }], { askJson, fetchFn });
  assert.equal(layer, 'fuentes'); assert.equal(g.plan.length, 3); assert.equal(g.chapters.length, 0);
  ({ g, layer } = await L.applyLongChat(g, [{ op: 'refs', refs: [{ id: 'scola', doi: '10.1/ok', title: 'A giant virus in amoebae' }] }], { askJson, fetchFn }));
  assert.equal(layer, 'capitulos'); assert.ok(g.refs.scola.verified);
  ({ g, layer } = await L.applyLongChat(g, [{ op: 'write', chapters: [1], notes: 'más corto' }], { askJson, fetchFn }));
  assert.equal(layer, null); assert.deepEqual(g.chapters.map((c) => c.name), ['Medio']); assert.match(asked.at(-1), /más corto/);
  ({ g, layer } = await L.applyLongChat(g, [{ op: 'write', chapters: 'all' }, { op: 'look', look: 'neon' }, { op: 'look', look: 'inventado' }], { askJson, fetchFn }));
  assert.deepEqual(g.chapters.map((c) => c.name), ['Intro', 'Medio', 'Cierre']); assert.equal(g.look, 'neon'); assert.equal(layer, 'video');
  assert.deepEqual(L.loadGuion(g.id).plan.map((c) => c.name), ['Intro', 'Medio', 'Cierre']);
  assert.match(L.longChatPrompt({ g, layer: 'video', messages: [], message: 'hola' }), /Medio \(8 min\) ✔ escrito/);
});

test('commons image: needs a free license and the subject in the file; credits go to the description', async () => {
  const page = (title, lic, i) => ({ title, index: i, imageinfo: [{ mime: 'image/jpeg', width: 1200, url: 'u', thumburl: 't', descriptionurl: `https://commons.wikimedia.org/wiki/${title}`, extmetadata: { LicenseShortName: { value: lic }, Artist: { value: '<a href="x">Ana Pérez</a>' } } }] });
  let calls = 0;
  const fetchFn = async () => (calls++ === 0 ? { ok: false, status: 429 } : { ok: true, json: async () => ({ query: { pages: { a: page('File:Sputnik 1 satellite.jpg', 'Public domain', 1), b: page('File:Sputnik virophage NC.jpg', 'CC BY-NC 4.0', 2), c: page('File:Sputnik virophage TEM.jpg', 'CC BY-SA 4.0', 3) } } }) });
  const hit = await L.commonsImage('Sputnik virophage', { fetchFn });
  assert.equal(hit.link, 'https://commons.wikimedia.org/wiki/File:Sputnik virophage TEM.jpg');
  assert.equal(hit.credit, 'Ana Pérez'); assert.equal(hit.license, 'CC BY-SA 4.0');
  const g = L.normalizeGuion({ title: 'x', chapters: [{ name: 'A', beats: [{ say: 'uno', v: { t: 'img', q: 'Sputnik', cap: 'Virófago', file: '0123456789abcdef.jpg', credit: 'Ana Pérez', license: 'CC BY-SA 4.0', link: hit.link } }, { say: 'dos', v: { t: 'img', cap: 'malo', file: '../../x.jpg', link: 'https://evil.example/x' } }] }] });
  assert.equal(g.chapters[0].beats[1].v.file, undefined);
  assert.match(L.description(g, [0]), /Imágenes y figuras \(licencias libres\):\n• Virófago: Ana Pérez, CC BY-SA 4\.0 \(Wikimedia Commons\)\. https:\/\/commons/);
  const html = L.chapterPage(g, g.chapters[0], [{ start: 0.5, end: 3 }, { start: 3.5, end: 5 }], 6, { from: 0, to: 1 }, '#f00');
  assert.match(html, /src="assets\/0123456789abcdef\.jpg"/); assert.match(html, /Imagen: Ana Pérez · CC BY-SA 4\.0/);
});

test('svg drawings: only shapes and text survive, unsafe ones fall back to text, and the page draws them', () => {
  const ok = L.cleanSvg('<svg viewBox="0 0 800 500"><circle cx="200" cy="250" r="120" class="a" onload="alert(1)"/><path d="M1 1 L7 4" style="x"/><line x1="1" y1="2" x2="3" y2="4"/><text x="1" y="2">Virus</text></svg>');
  assert.equal(ok, '<svg viewBox="0 0 800 500"><circle cx="200" cy="250" r="120" class="a" pathLength="1"/><path d="M1 1 L7 4" pathLength="1"/><line x1="1" y1="2" x2="3" y2="4" pathLength="1"/><text x="1" y="2">Virus</text></svg>');
  for (const bad of ['<svg><script>x</script></svg>', '<svg><a href="x"><circle r="1"/></a></svg>', '<svg><foreignObject/></svg>', '<div/>', '<svg><circle r="1"/>']) assert.equal(L.cleanSvg(bad), null, bad);
  const g = L.normalizeGuion({ title: 'x', chapters: [{ name: 'A', beats: [{ say: 'uno', v: { t: 'svg', svg: ok, cap: 'Así entra' } }, { say: 'dos', v: { t: 'svg', svg: '<svg><script/></svg>', cap: 'Malo' } }] }] });
  assert.deepEqual(g.chapters[0].beats.map((b) => b.v.t), ['svg', 'text']);
  assert.match(L.chapterPage(g, g.chapters[0], [{ start: 0.5, end: 3 }, { start: 3.5, end: 5 }], 6, { from: 0, to: 1 }, '#f00'), /class="ill"><svg viewBox[\s\S]*strokeDashoffset/);
});

test('paper figure: open CC article, caption must name the subject, cited with DOI', async () => {
  const fig = (cap, href) => `<fig id="f"><label>Fig 2</label><caption><p>${cap}</p></caption><graphic xlink:href="${href}"/></fig>`;
  const fetchFn = async (u) => u.includes('/search?')
    ? { ok: true, json: async () => ({ resultList: { result: [{ pmcid: 'PMC1', license: 'cc by-nc' }, { pmcid: 'PMC22', license: 'cc by', doi: '10.1/x', authorString: 'Abrahao JS, Otro B.', journalInfo: { journal: { title: 'J Virol' } }, pubYear: '2026' }] } }) }
    : { ok: true, text: async () => fig('Phylogeny of viruses', 'a.f001') + fig('Mimivirus capsid seen by cryo-EM', 'a.f002.webp') };
  const hit = await L.paperFigure('Mimivirus capsid', { fetchFn });
  assert.deepEqual(hit, { url: 'https://pmc.ncbi.nlm.nih.gov/articles/instance/22/bin/a.f002.webp', ext: 'webp', credit: 'Abrahao JS et al., J Virol (2026), Fig 2', license: 'CC BY', src: 'Europe PMC', link: 'https://doi.org/10.1/x' });
});

test('findImage: a captcha page instead of the figure falls back to the other source', async () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(2000)]);
  const fetchFn = async (u) => {
    if (u.includes('/search?')) return { ok: true, json: async () => ({ resultList: { result: [{ pmcid: 'PMC9', license: 'cc by', doi: '10.1/y', authorString: 'A B.', pubYear: '2025' }] } }) };
    if (u.includes('fullTextXML')) return { ok: true, text: async () => '<fig><label>Fig 1</label><caption>Phage tail</caption><graphic xlink:href="p.jpg"/></fig>' };
    if (u.includes('pmc.ncbi')) return { ok: true, arrayBuffer: async () => Buffer.from('<html>recaptcha</html>'.padEnd(3000)) };
    if (u.includes('commons.wikimedia.org/w/api.php')) return { ok: true, json: async () => ({ query: { pages: { a: { title: 'File:Phage tail.jpg', index: 1, imageinfo: [{ mime: 'image/jpeg', width: 900, url: 'https://upload/x.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Phage_tail.jpg', extmetadata: { LicenseShortName: { value: 'CC0' } } }] } } } }) };
    return { ok: true, arrayBuffer: async () => jpg };
  };
  const logs = [];
  const hit = await L.findImage({ q: 'Phage tail', de: 'articulo' }, { fetchFn, log: (m) => logs.push(m) });
  assert.equal(hit.src, 'Wikimedia Commons'); assert.ok(L.isImage(hit.buf)); assert.match(logs.join('\n'), /Europe PMC no entregó la imagen/);
});

test('chapterPage: an animation style from the reels brings its background, palette, font and seams', () => {
  const g = L.normalizeGuion({ title: 'T', look: 'pizarra', anim: 'pizarra', elements: ['numero', 'nada'], chapters: [{ name: 'Uno', beats: [{ say: 'a', v: { t: 'text', text: 'Hola' } }, { say: 'b', v: { t: 'text', text: 'Adiós' } }] }] });
  assert.equal(g.anim, 'pizarra'); assert.deepEqual(g.elements, ['numero']);
  assert.equal(L.normalizeGuion({ title: 'T', anim: 'inventado' }).anim, 'limpio');
  const T = [{ start: 0, end: 2 }, { start: 3, end: 5 }];
  const page = L.chapterPage(g, g.chapters[0], T, 6, { from: 0, to: 1 }, '#fff');
  assert.match(page, /id="lookbg"/); assert.match(page, /id="seam-1"/); assert.match(page, /--bg:#24443a/); assert.match(page, /Segoe Print/);
  const plain = L.chapterPage({ ...g, anim: 'limpio' }, g.chapters[0], T, 6, { from: 0, to: 1 }, '#fff');
  assert.doesNotMatch(plain, /lookbg|seam-1/);
});
