import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.REELFORGE_HOME = mkdtempSync(join(tmpdir(), 'rf-bot-'));
const B = await import('../src/bot.mjs');

const info = { width: 1080, height: 1920, duration: 30, hasAudio: true };

test('settings are clamped and default to private with approval', () => {
  const s = B.normalizeSettings({ duration: 500, privacy: 'x', networks: ['tiktok'], minScore: -5 });
  assert.equal(s.duration, 60);
  assert.equal(s.privacy, 'private');
  assert.deepEqual(s.networks, ['youtube']);
  assert.equal(s.minScore, 0);
  assert.equal(s.approval, true);
});

test('turning the schedule on sets the next run in the future', () => {
  const s = B.saveSettings({ niche: 'ciencia', auto: { enabled: true, everyHours: 2 } });
  assert.ok(s.auto.nextAt > Date.now() + 3600e3);
  assert.equal(B.isDue(s, []), false);
  assert.equal(B.isDue({ ...s, auto: { ...s.auto, nextAt: 0 } }, []), true);
  const today = [{ auto: true, at: new Date().toISOString() }, { auto: true, at: new Date().toISOString() }];
  assert.equal(B.isDue({ ...s, auto: { ...s.auto, nextAt: 0, maxPerDay: 2 } }, today), false);
  assert.equal(B.isDue({ ...s, auto: { ...s.auto, nextAt: 0 } }, [], { busy: true }), false);
});

test('runs are saved, updated and stale ones are closed', () => {
  const r = B.newRun('agujeros negros');
  B.saveRun({ ...r, title: 'X' });
  assert.equal(B.getRun(r.id).title, 'X');
  B.closeStaleRuns();
  assert.equal(B.getRun(r.id).status, 'failed');
  assert.equal(B.nextTopic({ topics: 'agujeros negros\nADN' }, B.listRuns()), 'ADN');
});

test('a clean video scores high, a horizontal one is critical', () => {
  const ok = B.scoreVideo({ info, measures: { lufs: -14, peak: -1, black: [], freezes: [], silences: [] }, review: { hook: 8, retention: 8, clarity: 8 } });
  assert.equal(ok.score, 100);
  const bad = B.scoreVideo({ info: { ...info, width: 1920, height: 1080 }, measures: {} });
  assert.ok(bad.critical && bad.score <= 40);
});

test('ffmpeg measures are parsed', () => {
  const m = B.parseMeasures(['[blackdetect] black_start:3.2 black_end:4.0 black_duration:0.8', '[freezedetect] lavfi.freezedetect.freeze_duration: 3.5', '[silencedetect] silence_end: 9 | silence_duration: 2.7', 'Summary:', '  I:         -15.2 LUFS', '  Peak:        -0.9 dBFS']);
  assert.deepEqual(m.black, [{ start: 3.2, end: 4 }]);
  assert.deepEqual(m.freezes, [3.5]);
  assert.deepEqual(m.silences, [2.7]);
  assert.equal(m.lufs, -15.2);
  assert.equal(m.peak, -0.9);
});

test('ranking uses views per hour and #Shorts is added once', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const runs = [
    { id: 'a', title: 'A', publishedAt: '2026-12-03T10:00:00Z', stats: { youtube: { views: 100, likes: 1, comments: 0 } } },
    { id: 'b', title: 'B', publishedAt: '2026-12-01T12:00:00Z', stats: { youtube: { views: 480, likes: 1, comments: 0 } } },
  ];
  assert.deepEqual(B.ranking(runs, now).map((r) => r.id), ['a', 'b']);
  assert.match(B.insights(runs, now), /Lo que mejor funcionó/);
  assert.equal(B.shortsPost({ hashtags: '#ciencia #shorts' }).hashtags, '#ciencia #shorts');
  assert.equal(B.shortsPost({ hashtags: '#ciencia' }).hashtags, '#Shorts #ciencia');
});

test('queue: peak detection, evaluation and next step', () => {
  const H = 3600e3;
  const t0 = Date.UTC(2026, 11, 3, 1, 0); // any fixed moment
  const q = { enabled: true, privacy: 'public', hours: '18-22', minHours: 12, maxHours: 72, drop: 25, category: '28', note: '' };
  let live = { id: 'l', queued: true, queueOrder: 1, status: 'published', title: 'Uno', publishedAt: new Date(t0).toISOString(), privacyNow: 'public', publicSince: new Date(t0).toISOString() };
  // growing audience: 100/h, 200/h, 300/h … then it fades to 20/h
  const views = [100, 300, 600, 900, 1100, 1200, 1220, 1240];
  views.forEach((v, i) => { live = B.addSnapshot(live, { views: v, likes: 5, comments: 1, privacy: 'public' }, t0 + (i + 1) * 2 * H); });
  const vel = B.velocities(live);
  assert.equal(vel.length, 8);
  assert.equal(Math.max(...vel.map((x) => x.perHour)), 150);
  const p = B.peakStatus(live, q, t0 + 16 * H);
  assert.equal(p.done, true);
  assert.match(p.reason, /pico/);
  assert.equal(B.peakStatus(live, q, t0 + 5 * H).done, false); // under minHours

  const next = { id: 'n', queued: true, queueOrder: 2, status: 'queued', title: 'Dos' };
  const s = { queue: q };
  assert.equal(B.queueStep({ queue: { ...q, enabled: false } }, [live, next]).action, 'idle');
  assert.equal(B.queueStep(s, [live, next], t0 + 16 * H).action, 'evaluate');
  const ev = B.evaluateRun(live, [live, next], q, t0 + 16 * H);
  assert.equal(ev.views, 1240);
  assert.match(ev.verdict, /Primer video/);
  const done = { ...live, evaluation: ev };
  const evening = new Date(t0); evening.setHours(19, 0, 0, 0);
  const morning = new Date(t0); morning.setHours(9, 0, 0, 0);
  assert.equal(B.queueStep(s, [done, next], evening.getTime()).action, 'publish');
  const w = B.queueStep(s, [done, next], morning.getTime());
  assert.equal(w.action, 'wait');
  assert.equal(new Date(w.until).getHours(), 18);
  // the very first video goes out at once, whatever the hour
  assert.equal(B.queueStep(s, [{ ...next, queueOrder: 1 }], morning.getTime()).action, 'publish');
  // a video YouTube left private blocks the queue until it is made public
  const priv = { ...live, privacyNow: 'private', publicSince: undefined, history: [] };
  const st = B.queueStep(s, [priv, next], t0 + 80 * H);
  assert.equal(st.action, 'wait');
  assert.match(st.reason, /privado/);
});

test('queue: traffic windows and learned best hours', () => {
  const at = (h) => { const d = new Date(2026, 11, 3, h, 30); return d.getTime(); };
  assert.equal(B.inWindow(at(19), '18-22'), true);
  assert.equal(B.inWindow(at(23), '18-22'), false);
  assert.equal(B.inWindow(at(1), '22-2'), true);
  assert.equal(new Date(B.nextWindow(at(23), '18-22')).getDate(), 4);
  const q = { hours: '18-22' };
  const r = (id, hour, perHour) => ({ id, queued: true, queueOrder: 1, status: 'published', evaluation: { hour, perHour, views: perHour * 10 } });
  assert.equal(B.bestHours([r('a', 13, 50), r('b', 19, 10)], q), '18-22'); // fewer than 3: keeps the setting
  assert.equal(B.bestHours([r('a', 13, 50), r('b', 19, 10), r('c', 13, 40)], q), '13-17');
  const s = B.saveSettings({ queue: { enabled: true, hours: 'x', drop: 500 } });
  assert.equal(s.queue.hours, '18-22');
  assert.equal(s.queue.drop, 90);
  assert.equal(s.queue.category, '28');
});

test('schedule: publishes at its time, earliest first, and holds the queue nearby', () => {
  const H = 3600e3;
  const t0 = Date.UTC(2026, 11, 5, 16, 0);
  const iso = (t) => new Date(t).toISOString();
  const a = { id: 'a', scheduled: true, status: 'scheduled', title: 'A', scheduleAt: iso(t0 + 4 * H) };
  const b = { id: 'b', scheduled: true, status: 'scheduled', title: 'B', scheduleAt: iso(t0) };
  assert.equal(B.scheduleStep([a, b], t0 - H).action, 'wait');
  assert.equal(B.scheduleStep([a, b], t0 - H).id, 'b');
  const now = B.scheduleStep([a, b], t0 + 60e3);
  assert.equal(now.action, 'publish');
  assert.equal(now.id, 'b');
  assert.equal(B.scheduleStep([a, { ...b, status: 'published', publishedAt: iso(t0) }], t0 + H).id, 'a');
  assert.equal(B.scheduleStep([{ ...a, status: 'rejected' }], t0).action, 'idle');
  assert.equal(B.scheduleNear([a], t0 + 3 * H), true);
  assert.equal(B.scheduleNear([a], t0 - H), false);
  assert.equal(B.scheduleNear([{ ...b, status: 'published', publishedAt: iso(t0) }], t0 + H), true);
  assert.equal(B.scheduleNear([{ ...b, status: 'rejected' }], t0), false);
  assert.deepEqual(B.queueRuns([a, b]), []);
});

test('guide: slots skip taken times and stay 3 h ahead', () => {
  const now = new Date(2026, 11, 7, 11, 0).getTime();
  const taken = [new Date(2026, 11, 7, 19, 0).toISOString()];
  const out = B.planSlots(3, '13,19', taken, now).map((t) => new Date(t));
  assert.deepEqual(out.map((d) => [d.getDate(), d.getHours()]), [[8, 13], [8, 19], [9, 13]]);
});

test('guide: settings are clamped and plan items saved with an id', () => {
  const g = B.saveGuide({ count: 20, slots: 'x', plan: [{ title: 'A', status: 'raro' }] });
  assert.equal(g.count, 7);
  assert.equal(g.slots, '13,19');
  assert.equal(g.plan[0].status, 'proposed');
  assert.ok(g.plan[0].id);
  B.updateGuideItem(g.plan[0].id, { status: 'todo', at: '2026-12-09T19:00:00Z' });
  assert.equal(B.nextGuideItem(B.loadGuide()).title, 'A');
  assert.equal(B.loadSettings().duration, 30); // the guide does not touch the bot settings
});

test('the bot is on by default and its switch is saved', () => {
  assert.equal(B.normalizeSettings({}).active, true);
  assert.equal(B.saveSettings({ active: false }).active, false);
  assert.equal(B.loadSettings().active, false);
  assert.equal(B.saveSettings({ niche: 'x' }).active, false); // saving the form keeps the switch
  assert.equal(B.saveSettings({ active: true }).active, true);
});

test('watchdog: dead loop, hung tasks, uploads left half-way and late schedules', () => {
  const now = Date.parse('2026-12-12T19:30:00Z');
  const runs = [
    { id: 'a', status: 'scheduled', scheduleAt: '2026-12-12T19:00:00Z' },
    { id: 'b', status: 'scheduled', scheduleAt: '2026-12-12T22:30:00Z' },
    { id: 'c', status: 'publishing', scheduled: true },
  ];
  const ok = B.watchdogCheck({ now, lastTickAt: now - 60e3, task: { label: '🤖 Bot · tema', since: now - 30 * 60e3 }, runs });
  assert.equal(ok.tick, false); assert.equal(ok.abort, false);
  assert.deepEqual(ok.reset, []); // a task is running: the upload may be real
  assert.deepEqual(ok.late, ['a']);
  const bad = B.watchdogCheck({ now, lastTickAt: now - 10 * 60e3, task: { label: '🤖 Programado · x', since: now - 45 * 60e3 }, runs });
  assert.equal(bad.tick, true); assert.equal(bad.abort, true);
  const idle = B.watchdogCheck({ now, lastTickAt: now, runs });
  assert.deepEqual(idle.reset, ['c']);
  assert.deepEqual(B.watchdogCheck({ now, lastTickAt: now, busy: true, runs }).reset, []);
  assert.equal(B.nextScheduled(runs).id, 'a');
});
