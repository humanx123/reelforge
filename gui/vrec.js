/* 🎙 Voz: ver el texto, teleprompter sobre el video, grabar tomas y mejorarlas (voice-enhance o ElevenLabs).
   Se carga después de app.js y usa sus utilidades ($, h, call, task, toast, fail, state, fillSelect). */
const VR = { info: null, engine: null, idx: -1, timer: null, rec: null, stream: null, chunks: [], t0: 0, marks: [], recording: false, running: false, tick: null, elVoices: null };

const vrUrl = (rel) => `rf://app/proj/${encodeURIComponent(VR.info.slug)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
const vrWords = (t) => String(t).split(/\s+/).filter(Boolean).length;
const vrSecs = (t) => Math.max(1.2, (vrWords(t) / Number($('#vr-wpm').value)) * 60 + 0.35);

async function loadVrec() {
  if (!state.current) return;
  try { VR.info = await call('vrec:info', state.current.dir); } catch (e) { return fail(e); }
  const { phrases, videoRel } = VR.info;
  $('#vr-phrases').replaceChildren(...phrases.map((p) => h('li', {}, p)));
  $('#vr-count-ph').textContent = phrases.length ? `${phrases.length} frases · ~${Math.round(phrases.reduce((n, p) => n + vrSecs(p), 0))} s a esta velocidad` : '';
  $('#vr-prompter').replaceChildren(...(phrases.length ? phrases : ['Escribe el guion en Contenido para tener texto que leer.']).map((p) => h('p', {}, p)));
  $('#vr-prompter').style.transform = '';
  const v = $('#vr-video');
  if (videoRel) { if (v.dataset.rel !== videoRel) { v.src = vrUrl(videoRel); v.dataset.rel = videoRel; } $('#vr-novideo').classList.add('hidden'); }
  else { v.removeAttribute('src'); v.dataset.rel = ''; $('#vr-novideo').classList.remove('hidden'); }
  $('#vr-rec').disabled = $('#vr-rehearse').disabled = !phrases.length;
  renderTakes();
  loadEngine();
}

function vrFocus(i) {
  const ps = $$('#vr-prompter p');
  ps.forEach((p, j) => { p.classList.toggle('on', j === i); p.classList.toggle('done', j < i); });
  const el = ps[i];
  if (el) $('#vr-prompter').style.transform = `translateY(${-(el.offsetTop - $('#vr-stage').clientHeight * 0.4)}px)`;
}

// Next phrase: by the timer in automatic mode, or by Espacio / the button in manual mode. Each step leaves a mark
// (the second where the phrase starts), which becomes the phrase timings when the take is used in the reel.
function vrAdvance() {
  if (!VR.running) return;
  clearTimeout(VR.timer);
  const n = VR.info.phrases.length;
  VR.idx++;
  if (VR.idx >= n) return vrStop();
  VR.marks.push((performance.now() - VR.t0) / 1000);
  vrFocus(VR.idx);
  if ($('#vr-mode').value === 'auto') VR.timer = setTimeout(vrAdvance, vrSecs(VR.info.phrases[VR.idx]) * 1000);
}

async function vrStart(record) {
  if (VR.running || !VR.info?.phrases.length) return;
  if (record) {
    const raw = $('#vr-raw').checked;
    try { VR.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !raw, noiseSuppression: !raw, autoGainControl: true, channelCount: 1 } }); }
    catch (e) { return fail(new Error('No pude abrir el micrófono. Revisa el permiso de micrófono de Windows para aplicaciones de escritorio.')); }
  }
  VR.running = true; VR.recording = record;
  $('#vr-rec').disabled = $('#vr-rehearse').disabled = true;
  $('#vr-stop').disabled = false;
  vrFocus(-1); $('#vr-prompter').style.transform = '';
  const c = $('#vr-count');
  c.classList.remove('hidden');
  for (const n of [3, 2, 1]) { c.textContent = n; await new Promise((r) => setTimeout(r, 800)); if (!VR.running) { c.classList.add('hidden'); return; } }
  c.classList.add('hidden');
  const v = $('#vr-video');
  if ($('#vr-play').checked && v.dataset.rel) { v.currentTime = 0; v.play().catch(() => {}); }
  if (record) {
    VR.chunks = [];
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    VR.rec = new MediaRecorder(VR.stream, mime ? { mimeType: mime, audioBitsPerSecond: 160000 } : {});
    VR.rec.ondataavailable = (e) => e.data.size && VR.chunks.push(e.data);
    VR.rec.start(500);
    $('#vr-recdot').classList.remove('hidden');
  }
  VR.t0 = performance.now(); VR.marks = []; VR.idx = -1;
  VR.tick = setInterval(() => ($('#vr-time').textContent = ((performance.now() - VR.t0) / 1000).toFixed(1)), 100);
  $('#vr-next').disabled = false;
  vrAdvance();
}

async function vrStop() {
  if (!VR.running) return;
  VR.running = false;
  clearTimeout(VR.timer); clearInterval(VR.tick);
  $('#vr-video').pause();
  $('#vr-next').disabled = $('#vr-stop').disabled = true;
  $('#vr-rec').disabled = $('#vr-rehearse').disabled = false;
  $('#vr-recdot').classList.add('hidden');
  vrFocus(-1);
  if (!VR.recording || !VR.rec) return;
  const rec = VR.rec; VR.rec = null;
  const done = new Promise((r) => (rec.onstop = r));
  // A short tail so the last word is not cut.
  await new Promise((r) => setTimeout(r, 350));
  rec.stop(); await done;
  VR.stream.getTracks().forEach((t) => t.stop());
  const blob = new Blob(VR.chunks, { type: rec.mimeType || 'audio/webm' });
  const marks = VR.marks.length === VR.info.phrases.length ? VR.marks : [];
  try {
    const r = await call('vrec:save', state.current.dir, new Uint8Array(await blob.arrayBuffer()), { marks, mime: blob.type });
    VR.info.takes = r.takes;
    renderTakes();
    if ($('#vr-auto').checked) {
      toast('✔ Toma guardada. La IA la está mejorando…');
      const e = await task('vrec:enhance', state.current.dir, r.name, 'studio', {});
      if (e.status === 'ok') { loadVrec(); toast('✔ Voz mejorada. Compárala con la original y elige «Usar en el reel».'); }
    } else toast(`✔ Toma guardada (${r.name}). Ahora puedes mejorarla.`);
  } catch (e) { fail(e); }
}

$('#vr-rec').onclick = () => vrStart(true);
$('#vr-rehearse').onclick = () => vrStart(false);
$('#vr-next').onclick = () => vrAdvance();
$('#vr-stop').onclick = () => vrStop();
$('#vr-wpm').oninput = () => { $('#vr-wpm-l').textContent = `${$('#vr-wpm').value} palabras/min`; if (VR.info) $('#vr-count-ph').textContent = `${VR.info.phrases.length} frases · ~${Math.round(VR.info.phrases.reduce((n, p) => n + vrSecs(p), 0))} s a esta velocidad`; };
document.addEventListener('keydown', (e) => {
  if (!VR.running || $('#tab-vrec').classList.contains('hidden')) return;
  if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); vrAdvance(); }
  if (e.key === 'Escape') vrStop();
});

// ── tomas ──
const vrInUse = (t) => { const cur = VR.info.current; return cur === t.name || cur === t.name.replace(/\.[^.]+$/, '.mp3'); };
function methodSelect() {
  const st = VR.engine;
  const sel = h('select', {});
  const add = (k, label, ok, why) => sel.append(h('option', { value: k, disabled: !ok }, ok ? label : `${label} (${why})`));
  const m = st?.methods || {};
  add('isolate', m.isolate || 'IA local · quitar ruido', !!st?.ready?.isolate, 'instala el motor');
  add('dereverb', m.dereverb || 'IA local · quitar eco', !!st?.ready?.dereverb, 'instala el motor');
  add('el-isolate', m['el-isolate'] || 'ElevenLabs · aislar voz', !!st?.elevenlabs, 'sin clave');
  add('el-voice', m['el-voice'] || 'ElevenLabs · pasar a mi voz', !!st?.elevenlabs, 'sin clave');
  const first = [...sel.options].find((o) => !o.disabled);
  if (first) sel.value = first.value;
  return sel;
}
function voiceSelect() {
  const sel = h('select', { class: 'hidden', title: 'Voz de ElevenLabs a la que se pasa tu grabación' });
  const list = VR.elVoices || [];
  fillSelect(sel, list.length ? list : [[VR.engine?.elevenVoice || '', 'Voz configurada en Configuración › Voz']], VR.engine?.elevenVoice || list[0]?.[0]);
  return sel;
}

function renderTakes() {
  const ul = $('#vr-takes');
  const takes = VR.info?.takes || [];
  if (!takes.length) { ul.replaceChildren(h('li', { class: 'muted tiny' }, 'Todavía no hay tomas. Pulsa «● Grabar» y lee el texto al ritmo del teleprompter.')); return; }
  ul.replaceChildren(...takes.map((t) => {
    const use = vrInUse(t);
    const msel = methodSelect();
    const vsel = voiceSelect();
    msel.onchange = () => vsel.classList.toggle('hidden', msel.value !== 'el-voice');
    const orig = t.from && takes.find((x) => x.name === t.from);
    const enhance = async () => {
      if (!msel.value || msel.selectedOptions[0]?.disabled) return toast('Instala el motor de mejora o agrega una clave de ElevenLabs.');
      if (msel.value.startsWith('el-')) toast('Esto usa créditos de tu cuenta de ElevenLabs.');
      const r = await task('vrec:enhance', state.current.dir, t.name, msel.value, { voice: msel.value === 'el-voice' ? vsel.value : '' });
      if (r.status === 'ok') loadVrec();
    };
    const studio = async (m) => {
      if (m === 'studio-el') toast('Esto usa créditos de tu cuenta de ElevenLabs.');
      const r = await task('vrec:enhance', state.current.dir, t.name, m, {});
      if (r.status === 'ok') loadVrec();
    };
    const useIt = async () => {
      try {
        const r = await call('vrec:use', state.current.dir, t.name);
        toast(`✔ Voz del reel: ${r.seconds} s. El reel dura ${r.duration} s y las frases siguen tu ritmo.`);
        logLine(`🎙 Voz del reel = ${t.name} (${r.seconds} s, ${r.timings.length} frases con su tiempo). El próximo render la usa.`, 'ok');
        state.current = await call('project:get', state.current.dir);
        loadVrec();
      } catch (e) { fail(e); }
    };
    const del = async () => { try { VR.info.takes = await call('vrec:delete', state.current.dir, t.name); renderTakes(); } catch (e) { fail(e); } };
    const withVideo = () => {
      const a = new Audio(vrUrl(`renders/${t.name}`));
      const v = $('#vr-video');
      if (v.dataset.rel) { v.currentTime = 0; v.play().catch(() => {}); }
      a.play(); a.onended = () => v.pause();
      toast('Reproduciendo la toma con el video…');
    };
    return h('li', { class: use ? 'use' : '' },
      h('div', { class: 'row between' },
        h('b', {}, t.kind === 'mejorada' ? `✨ ${t.label || t.method}` : '🎙 Original', h('span', { class: 'muted tiny' }, `  ${t.name} · ${Number(t.seconds || 0).toFixed(1)} s${t.marks?.length ? ' · con marcas del teleprompter' : ''}`)),
        use ? h('span', { class: 'vr-badge ok' }, 'en el reel') : null),
      orig ? h('div', { class: 'ab' }, h('span', { class: 'tiny muted' }, 'A · original'), h('audio', { controls: true, preload: 'none', src: vrUrl(`renders/${orig.name}`) }),
        h('span', { class: 'tiny' }, 'B · mejorada'), h('audio', { controls: true, preload: 'none', src: vrUrl(`renders/${t.name}`) }))
        : h('audio', { controls: true, preload: 'none', src: vrUrl(`renders/${t.name}`) }),
      t.why?.length ? h('div', { class: 'vr-why' }, h('b', { class: 'tiny' }, t.ai ? `🎚 Lo que decidió la IA${t.reviewed ? ' (y revisó)' : ''}` : '🎚 Lo que se arregló'), h('ul', { class: 'tiny' }, ...t.why.map((x) => h('li', {}, x))),
        h('div', { class: 'tiny muted' }, (t.rows || []).map(([a, b, c]) => `${a}: ${b} → ${c}`).join('   ·   '))) : null,
      t.attribution ? h('div', { class: 'tiny muted' }, `Procesado con ${t.attribution}. Es automático: escúchalo antes de usarlo.`) : null,
      ...(t.warnings || []).map((w) => h('div', { class: 'tiny vr-warn' }, `⚠ ${w}`)),
      h('div', { class: 'row wrap' },
        t.kind !== 'mejorada' ? [h('button', { class: 'primary small', onclick: () => studio('studio') }, '✨ Mejorar mi voz con IA'),
          VR.engine?.elevenlabs ? h('button', { class: 'ghost small', title: 'ElevenLabs quita el ruido y el eco; la IA decide el resto. Gasta créditos de tu cuenta.', onclick: () => studio('studio-el') }, '✨ Con ElevenLabs') : null] : null,
        h('button', { class: 'ghost small', onclick: withVideo }, '▶ Con el video'),
        h('button', { class: use ? 'ghost small' : 'primary small', onclick: useIt, disabled: use }, use ? '✔ En uso' : '✔ Usar en el reel'),
        h('button', { class: 'ghost small', onclick: del, disabled: use, title: 'Borrar esta toma' }, '🗑')),
      t.kind !== 'mejorada' ? h('details', { class: 'tiny' }, h('summary', {}, 'Otras opciones'), h('div', { class: 'row wrap' }, msel, vsel, h('button', { class: 'ghost small', onclick: enhance }, 'Aplicar'))) : null);
  }));
}

// ── motor de mejora ──
async function loadEngine(force) {
  if (VR.engine && !force) return renderEngine();
  try { VR.engine = await call('vrec:engine'); } catch (e) { VR.engine = null; }
  if (VR.engine?.elevenlabs && !VR.elVoices) {
    try {
      const l = state.voiceList || (state.voiceList = await call('voice:list'));
      VR.elVoices = (l.groups.find((g) => g.provider === 'elevenlabs')?.voices || []).map((v) => [v.id, v.name]);
    } catch {}
  }
  renderEngine(); renderTakes();
}
function renderEngine() {
  const st = VR.engine;
  const box = $('#vr-engine');
  if (!st) return box.replaceChildren(h('span', { class: 'muted tiny' }, 'No pude revisar el motor de mejora.'));
  const yes = (b) => (b ? '✔' : '✖');
  const install = async () => {
    const r = await task('vrec:install');
    if (r.status) loadEngine(true);
  };
  box.replaceChildren(...[
    h('b', {}, 'Mejora con IA'),
    h('div', { class: 'tiny' }, `${yes(st.ready.isolate)} IA de esta PC · quitar ruido (DeepFilterNet3, incluido)   ${yes(st.ready.dereverb)} IA local · quitar eco (WPE)   ${yes(st.elevenlabs)} ElevenLabs de esta PC (Configuración › Voz)`),
    h('div', { class: 'tiny muted' }, 'La IA que elegiste en 🧠 IA decide los arreglos con la skill voz-estudio: sólo recibe las mediciones y el guion, nunca tu audio. El ruido se quita en esta PC. Para el eco está la skill voice-enhance de kajisho5 (MIT), opcional. ElevenLabs usa las claves y la voz que ya configuraste aquí y gasta créditos de tu cuenta.'),
    ...(st.warnings || []).map((w) => h('div', { class: 'tiny vr-warn' }, `⚠ ${w}`)),
    !st.python ? h('div', { class: 'tiny vr-warn' }, 'Para quitar eco en esta PC falta Python 3.9+ (python.org). Lo demás ya funciona.') : null,
    !st.ready.dereverb && st.python ? h('div', {},
      h('div', { class: 'tiny' }, 'Para quitar eco, instalar el motor opcional descarga:'), h('ul', { class: 'tiny' }, ...st.plan.map((x) => h('li', {}, x))),
      h('button', { class: 'primary small', onclick: install }, '⬇ Instalar motor de mejora')) : null,
    h('button', { class: 'ghost small', onclick: () => loadEngine(true) }, '⟳ Revisar')].filter(Boolean));
}
