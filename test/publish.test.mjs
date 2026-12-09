import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Nothing here touches the real networks: fetch is replaced and any unexpected address fails the test.
const home = mkdtempSync(join(tmpdir(), 'rf-pub-'));
process.env.REELFORGE_HOME = home;
const PUB = await import('../src/publish.mjs');
const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; rmSync(home, { recursive: true, force: true }); });
PUB.setPollSpeed(0);
PUB.setVault({ encrypt: (s) => Buffer.from(s).toString('hex'), decrypt: (s) => Buffer.from(s, 'hex').toString() });

const video = join(home, 'v.mp4');
writeFileSync(video, '0123456789');
let calls = [];
let over = {};
const json = (o, status = 200, headers = {}) => new Response(status === 308 ? null : JSON.stringify(o), { status, headers });

beforeEach(() => {
  calls = [];
  over = {};
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const key = `${init.method || 'GET'} ${u.host}${u.pathname}`;
    const body = init.body instanceof Blob ? await init.body.text() : init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body ? JSON.parse(init.body) : null;
    calls.push({ key, body, headers: init.headers || {}, url: String(url) });
    for (const [k, fn] of Object.entries(over)) if (key.includes(k)) { const r = fn(body, init); if (r) return r; }
    if (key.endsWith('oauth2.googleapis.com/token')) return json({ access_token: 'yt-access', refresh_token: 'yt-refresh' });
    if (key.includes('/youtube/v3/channels')) return json({ items: [{ snippet: { title: 'Mi canal' } }] });
    if (key.startsWith('POST www.googleapis.com/upload')) return json({}, 200, { location: 'https://www.googleapis.com/upload/session1' });
    if (key === 'PUT www.googleapis.com/upload/session1') return json({ id: 'YT1', status: { privacyStatus: 'private' } });
    if (key.endsWith('/me/accounts')) return json({ data: [{ id: 'P1', name: 'Mi página', access_token: 'page-token', instagram_business_account: { id: 'IG1', username: 'yo' } }] });
    if (key.endsWith('/IG1/media')) return json({ id: 'BOX', uri: 'https://rupload.facebook.com/ig-api-upload/v27.0/BOX' });
    if (key.startsWith('POST rupload.facebook.com')) return json({ success: true });
    if (key.endsWith('/BOX')) return json({ status_code: 'FINISHED' });
    if (key.endsWith('/IG1/media_publish')) return json({ id: 'M1' });
    if (key.endsWith('/M1')) return json({ permalink: 'https://www.instagram.com/reel/x/' });
    if (key.endsWith('/P1/video_reels')) return json(body.upload_phase === 'start' ? { video_id: 'FB1', upload_url: 'https://rupload.facebook.com/video-upload/v27.0/FB1' } : { success: true });
    if (key.endsWith('/FB1')) return json({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } } });
    throw new Error(`petición inesperada: ${key}`);
  };
});

const post = { title: 'Título', description: 'Texto', hashtags: '#uno #dos' };
const run = (networks, extra = {}) => {
  const dir = mkdtempSync(join(home, 'p-'));
  const logs = [];
  return PUB.publishAll({ dir, source: video, file: video, networks, posts: Object.fromEntries(networks.map((n) => [n, post])), opts: { privacy: 'private', ai: true }, log: (l) => logs.push(l), ...extra })
    .then((res) => ({ dir, logs, res: Object.fromEntries(res.map((r) => [r.network, r])) }));
};
const ALL = ['youtube', 'instagram', 'facebook'];

test('conectar: OAuth con PKCE y estado, y páginas de Meta; nada secreto en claro', async () => {
  const name = await PUB.connectYoutube({ clientId: 'x.apps.googleusercontent.com', clientSecret: 'client-secret' }, (u) => {
    const q = new URL(u).searchParams;
    assert.equal(q.get('code_challenge_method'), 'S256');
    const hit = (qs) => new Promise((res) => request(`${q.get('redirect_uri')}/?${qs}`, (r) => { r.resume(); res(r.statusCode); }).end());
    hit('code=robado&state=otro').then((s) => { assert.equal(s, 404); return hit(`code=bueno&state=${q.get('state')}`); });
  });
  assert.equal(name, 'Mi canal');
  assert.equal(calls[0].body.code, 'bueno');
  assert.equal(await PUB.connectMeta({ token: 'user-token' }), 1);
  const saved = readFileSync(PUB.PUBLISH_FILE, 'utf8');
  for (const s of ['client-secret', 'yt-refresh', 'page-token', 'user-token']) assert.ok(!saved.includes(s), s);
  const a = PUB.accounts();
  assert.ok(a.youtube.ready && a.instagram.ready && a.facebook.ready);
  assert.ok(!JSON.stringify(a).includes(Buffer.from('page-token').toString('hex')));
});

test('publica en las tres redes con los parámetros correctos y guarda el historial', async () => {
  const { dir, res } = await run(ALL);
  assert.deepEqual(ALL.map((n) => res[n].status), ['ok', 'ok', 'ok']);
  const yt = calls.find((c) => c.key.startsWith('POST www.googleapis.com/upload')).body;
  assert.deepEqual(yt.status, { privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: true });
  assert.equal(calls.find((c) => c.key.startsWith('PUT')).body, '0123456789');
  const ig = calls.find((c) => c.key.endsWith('/IG1/media')).body;
  assert.equal(ig.media_type, 'REELS');
  assert.equal(ig.caption, 'Texto\n\n#uno #dos');
  assert.equal(calls.find((c) => c.body?.upload_phase === 'finish').body.video_state, 'PUBLISHED');
  for (const c of calls.filter((x) => x.key.startsWith('POST rupload'))) { assert.equal(c.headers.Authorization, 'OAuth page-token'); assert.equal(c.headers.file_size, '10'); }
  assert.ok(calls.every((c) => !/token=|page-token/.test(c.url)), 'ningún token en la URL');
  assert.deepEqual(PUB.alreadyPublished(dir, 'v.mp4', ALL), ALL);
  assert.deepEqual(PUB.alreadyPublished(dir, 'v-con-handle.mp4', ALL), []);
  assert.deepEqual(PUB.projectPublished(dir, ALL), ALL, 'otro render del mismo proyecto cuenta como ya publicado');
});

test('si una red falla, las demás se publican', async () => {
  over['/IG1/media'] = () => json({ error: { message: 'permiso' } }, 400);
  const { dir, res } = await run(ALL);
  assert.deepEqual(ALL.map((n) => res[n].status), ['ok', 'error', 'ok']);
  assert.deepEqual(PUB.alreadyPublished(dir, 'v.mp4', ALL), ['youtube', 'facebook']);
});

test('una respuesta perdida al publicar queda incierta y no se reintenta', async () => {
  over['/IG1/media_publish'] = () => { throw new TypeError('fetch failed'); };
  const { dir, res, logs } = await run(['instagram']);
  assert.equal(res.instagram.status, 'incierto');
  assert.equal(calls.filter((c) => c.key.endsWith('media_publish')).length, 1);
  assert.match(logs.join('\n'), /Puede que sí se haya publicado/);
  assert.deepEqual(PUB.alreadyPublished(dir, 'v.mp4', ['instagram']), ['instagram']);
});

test('YouTube reanuda una subida cortada desde el último byte recibido', async () => {
  let n = 0;
  over['PUT www.googleapis.com'] = (_b, init) => {
    n++;
    if (n === 1) throw new TypeError('fetch failed');
    if (n === 2) { assert.equal(init.headers['Content-Range'], 'bytes */10'); return json(null, 308, { range: 'bytes=0-3' }); }
    assert.equal(init.headers['Content-Range'], 'bytes 4-9/10');
    return null;
  };
  const { res } = await run(['youtube']);
  assert.equal(res.youtube.status, 'ok');
  assert.equal(calls.at(-1).body, '456789');
});

test('el token no se envía a una dirección de subida ajena', async () => {
  over['/P1/video_reels'] = () => json({ video_id: 'FB1', upload_url: 'https://rupload.facebook.com.malo.test/x' });
  const { res } = await run(['facebook']);
  assert.equal(res.facebook.status, 'error');
  assert.ok(!calls.some((c) => c.key.includes('malo')));
});

test('Facebook: un rechazo al procesar cuenta como error', async () => {
  over['/FB1'] = (_b, init) => (init.method === 'GET' ? json({ status: { video_status: 'error', processing_phase: { error: { message: 'baja resolución' } } } }) : null);
  const { res } = await run(['facebook']);
  assert.equal(res.facebook.status, 'error');
  assert.match(res.facebook.error, /baja resolución/);
});

test('textos y requisitos por red', () => {
  const y = PUB.cleanPost('youtube', { title: '<a>' + 'x'.repeat(200), description: 'ñ'.repeat(6000), hashtags: ['#uno', 'uno', 'dos tres'] });
  assert.ok(y.title.length <= 100 && !/[<>]/.test(y.title));
  assert.ok(Buffer.byteLength(y.text) <= 5000);
  assert.deepEqual(y.tags, ['uno', 'dostres']);
  assert.equal(PUB.cleanPost('instagram', { description: 'a', hashtags: '#a #b #c #d #e #f #g' }).tags.length, 5);
  assert.equal(PUB.videoProblems({ width: 1080, height: 1920, duration: 30 }, ALL).length, 0);
  assert.equal(PUB.videoProblems({ width: 1080, height: 1080, duration: 120 }, ALL).length, 2);
});

test('channel references: handle, id, URL or mine', async () => {
  const { parseChannelRef } = await import('../src/publish.mjs');
  assert.deepEqual(parseChannelRef('https://www.youtube.com/@QuantumFracture'), { handle: 'QuantumFracture' });
  assert.deepEqual(parseChannelRef('UCsXVk37bltHxD1rDPwtNM8Q'), { id: 'UCsXVk37bltHxD1rDPwtNM8Q' });
  assert.deepEqual(parseChannelRef('mine'), { mine: true });
  assert.equal(parseChannelRef('dos palabras'), null);
});
