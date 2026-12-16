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
  loadClone();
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

// ── 🧬 Clonar mi voz en VoiceStudio ──
// Grabas el texto de muestra (o eliges una toma o un archivo) y ReelForge crea el perfil en VoiceStudio de esta PC.
// Luego la voz aparece en Contenido › Voz como «VoiceStudio · nombre» y en el celular como «Voz de mi PC».
const CL = { st: null, rec: null, stream: null, chunks: [], t0: 0, tick: null, sample: null, busy: false, url: '' };

async function loadClone() {
  try { CL.st = await call('vclone:status'); } catch { CL.st = null; }
  renderClone();
}

function clSetSample(blob, label, from) {
  if (CL.url) URL.revokeObjectURL(CL.url);
  CL.url = blob ? URL.createObjectURL(blob) : '';
  CL.sample = blob ? { blob, label, from } : null;
  renderClone();
}

async function clRecord() {
  if (CL.rec) {
    clearInterval(CL.tick);
    const rec = CL.rec; CL.rec = null;
    const done = new Promise((r) => (rec.onstop = r));
    await new Promise((r) => setTimeout(r, 300));
    rec.stop(); await done;
    CL.stream.getTracks().forEach((t) => t.stop());
    const secs = (performance.now() - CL.t0) / 1000;
    clSetSample(new Blob(CL.chunks, { type: rec.mimeType || 'audio/webm' }), `Grabación de ${secs.toFixed(1)} s`, 'rec');
    if (secs < CL.st.min) toast(`Grabaste ${secs.toFixed(1)} s: VoiceStudio necesita al menos ${CL.st.min} s. Lee todo el texto.`);
    return;
  }
  try { CL.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } }); }
  catch { return fail(new Error('No pude abrir el micrófono. Revisa el permiso de micrófono de Windows para aplicaciones de escritorio.')); }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  CL.chunks = [];
  CL.rec = new MediaRecorder(CL.stream, mime ? { mimeType: mime, audioBitsPerSecond: 160000 } : {});
  CL.rec.ondataavailable = (e) => e.data.size && CL.chunks.push(e.data);
  CL.rec.start(500);
  CL.t0 = performance.now();
  renderClone();
  CL.tick = setInterval(() => {
    const s = (performance.now() - CL.t0) / 1000;
    const el = $('#vc-time'); if (el) el.textContent = `● ${s.toFixed(1)} s`;
    if (s >= CL.st.max) clRecord(); // VoiceStudio sólo usa los primeros ${CL.st.max} s
  }, 100);
}

async function clCreate() {
  const name = $('#vc-name').value.trim();
  if (!name) return toast('Ponle un nombre a tu voz.');
  if (!$('#vc-consent').checked) return toast('Marca la casilla: la voz es tuya o tienes permiso de su dueño.');
  if (!CL.sample) return toast('Primero graba la muestra, elige una toma o sube un archivo.');
  CL.busy = true; renderClone();
  try {
    const opts = { name, consent: true, language: $('#vc-lang').value, refText: CL.sample.from === 'rec' ? CL.st.script : '' };
    const r = CL.sample.from === 'take'
      ? await call('vclone:fromTake', state.current.dir, CL.sample.take, opts)
      : await call('vclone:create', new Uint8Array(await CL.sample.blob.arrayBuffer()), { ...opts, mime: CL.sample.blob.type });
    state.voiceList = null; VR.elVoices = null;
    logLine(`🧬 Voz clonada «${r.name}» creada en VoiceStudio con ${r.seconds} s de muestra.`, 'ok');
    toast(`✔ Voz «${r.name}» lista. Elígela en Contenido › Voz como «VoiceStudio · ${r.name}».`);
    clSetSample(null);
    $('#vc-name').value = '';
    await loadClone();
    const [pv, ...vv] = ($('#vo-voice')?.value || '').split('|'); fillVoices(pv ? { provider: pv, voice: vv.join('|') } : null).catch(() => {});
  } catch (e) { fail(e); }
  CL.busy = false; renderClone();
}

async function clTest(v, btn) {
  btn.disabled = true; btn.textContent = '… generando';
  try {
    const bytes = await call('vclone:test', v.id, 'Hola, así suena mi voz clonada en ReelForge. ¡Más ciencia viral!');
    const a = new Audio(URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })));
    a.play();
  } catch (e) { fail(e); }
  btn.disabled = false; btn.textContent = '▶ Probar';
}

async function clDelete(v) {
  if (!confirm(`¿Borrar la voz «${v.name}» de VoiceStudio? No se puede deshacer.`)) return;
  try { await call('vclone:delete', v.id); state.voiceList = null; toast(`Voz «${v.name}» borrada.`); loadClone(); } catch (e) { fail(e); }
}

function renderClone() {
  const box = $('#vr-clone');
  const st = CL.st;
  const head = h('div', { class: 'row between' }, h('h4', {}, '🧬 Clonar mi voz (VoiceStudio)'),
    h('button', { class: 'ghost small', onclick: loadClone }, '⟳ Revisar'));
  if (!st) return box.replaceChildren(head, h('span', { class: 'muted tiny' }, 'No pude revisar VoiceStudio.'));
  if (!st.online) {
    return box.replaceChildren(head,
      h('div', { class: 'tiny vr-warn' }, `⚠ VoiceStudio no está abierto en esta PC (lo busco en ${st.url}).`),
      h('ol', { class: 'tiny' },
        h('li', {}, 'Instala VoiceStudio (gratis, código abierto) y ábrelo. La primera vez descarga su modelo de voz.'),
        h('li', {}, 'Déjalo abierto y pulsa «⟳ Revisar».'),
        h('li', {}, 'Aquí mismo grabas tu muestra y ReelForge crea la voz clonada.')),
      h('div', { class: 'row wrap' }, h('button', { class: 'primary small', onclick: () => call('vclone:site') }, '⬇ Descargar VoiceStudio')),
      h('div', { class: 'tiny muted' }, 'ReelForge no incluye VoiceStudio: le habla por su API local y tu audio nunca sale de esta PC.'));
  }
  const takes = (VR.info?.takes || []).filter((t) => t.kind !== 'mejorada');
  const takeSel = h('select', { id: 'vc-take' }, h('option', { value: '' }, 'Usar una toma de este proyecto…'),
    ...takes.map((t) => h('option', { value: t.name }, `🎙 ${t.name} · ${Number(t.seconds || 0).toFixed(1)} s`)));
  takeSel.onchange = () => {
    const t = takes.find((x) => x.name === takeSel.value);
    if (!t) return;
    if (CL.url) URL.revokeObjectURL(CL.url);
    CL.url = vrUrl(`renders/${t.name}`);
    CL.sample = { label: `Toma ${t.name} (se usan los primeros ${st.max} s)`, from: 'take', take: t.name, blob: null };
    renderClone();
  };
  const file = h('input', { type: 'file', accept: 'audio/*', class: 'hidden', id: 'vc-file' });
  file.onchange = () => { const f = file.files[0]; if (f) clSetSample(f, `Archivo ${f.name}`, 'file'); };
  const recOn = !!CL.rec;
  const name = $('#vc-name')?.value || '';
  const consent = $('#vc-consent')?.checked || false;
  const lang = $('#vc-lang')?.value || 'Auto';
  box.replaceChildren(...[head,
    h('div', { class: 'tiny' }, `✔ VoiceStudio abierto · ${st.voices.length} voz${st.voices.length === 1 ? '' : 'es'}`),
    st.voices.length ? h('ul', { class: 'vc-voices' }, ...st.voices.map((v) => {
      const b = h('button', { class: 'ghost small' }, '▶ Probar');
      b.onclick = () => clTest(v, b);
      return h('li', {}, h('b', {}, `🗣 ${v.name}`), b, h('button', { class: 'ghost small', title: 'Borrar de VoiceStudio', onclick: () => clDelete(v) }, '🗑'));
    })) : h('div', { class: 'tiny muted' }, 'Todavía no tienes voces clonadas. Crea la primera abajo.'),
    h('b', {}, 'Nueva voz'),
    h('div', { class: 'tiny muted' }, `1. Lee en voz alta este texto, tranquilo y con tu tono normal (${st.min} a ${st.max} s, en un lugar sin eco ni ruido):`),
    h('div', { class: 'vc-read' }, st.script),
    h('div', { class: 'row wrap' },
      h('button', { class: `primary small vc-rec${recOn ? ' on' : ''}`, onclick: clRecord, disabled: CL.busy }, recOn ? '■ Detener' : '● Grabar muestra'),
      h('span', { id: 'vc-time', class: 'tiny' }, recOn ? '● 0.0 s' : ''),
      h('span', { class: 'tiny muted' }, 'o'), takeSel,
      h('button', { class: 'ghost small', onclick: () => file.click(), disabled: recOn }, '📁 Subir audio'), file),
    CL.sample ? h('div', {}, h('div', { class: 'tiny' }, `Muestra: ${CL.sample.label}`), h('audio', { controls: true, src: CL.url })) : null,
    h('div', { class: 'tiny muted' }, '2. Ponle nombre y créala:'),
    h('div', { class: 'row wrap' },
      h('input', { type: 'text', id: 'vc-name', placeholder: 'Nombre de la voz (ej. Mi voz)', value: name, maxlength: 60 }),
      h('select', { id: 'vc-lang' }, ...[['Auto', 'Idioma automático'], ['Spanish', 'Español'], ['English', 'Inglés']].map(([v, l]) => h('option', { value: v, selected: v === lang }, l)))),
    h('label', { class: 'inline tiny' }, h('input', { type: 'checkbox', id: 'vc-consent', checked: consent }), ' Es mi voz, o su dueño me dio permiso de clonarla.'),
    h('div', { class: 'row wrap' }, h('button', { class: 'primary', onclick: clCreate, disabled: CL.busy || recOn || !CL.sample }, CL.busy ? '… creando la voz' : '🧬 Crear voz clonada')),
    h('div', { class: 'tiny muted' }, 'La muestra va sólo a VoiceStudio en esta PC. Luego usa la voz en Contenido › Voz o desde el celular («Voz de mi PC»). VoiceStudio es AGPL-3.0 y su modelo por defecto es de uso no comercial: revisa su licencia antes de vender reels con esa voz.')].filter(Boolean));
}
