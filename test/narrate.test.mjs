import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasOwnVoice, narrateArgs } from '../src/ffmpeg.mjs';

test('la voz se mezcla con el audio del video y no lo recorta', () => {
  const a = narrateArgs('v.mp4', 'n.mp3', 'o.mp4', { hasAudio: true, duration: 45 });
  assert.match(a.join(' '), /\[0:a\].*amix/);
  assert.equal(a[a.indexOf('-t') + 1], '45');
  assert.ok(!a.includes('-shortest'));
  assert.ok(!narrateArgs('v.mp4', 'n.mp3', 'o.mp4', { duration: 45 }).join(' ').includes('[0:a]'), 'sin audio propio no se pide esa pista');
});

test('detecta si la composición ya lleva voz', () => {
  assert.ok(hasOwnVoice('<audio id="vo" src="assets/a.wav">'));
  assert.ok(hasOwnVoice('<audio id="a1" src="assets/voz-sincronizada.wav">'));
  assert.ok(!hasOwnVoice('<audio id="music" data-hf-id="vo" src="assets/music.wav"><audio id="volcano" src="assets/whoosh.wav">'));
  assert.ok(!hasOwnVoice('<!-- <audio id="vo" src="assets/voz.mp3"> --><p id="voz">'));
});
