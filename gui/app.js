/* ReelForge renderer — talks to the main process only through window.rf */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false && k !== '') el.append(k instanceof Node ? k : String(k));
  return el;
};
const call = (ch, ...a) => window.rf.invoke(ch, ...a);

const state = { info: null, projects: [], current: null, skills: [], hooks: null, activeTask: null, taskEnd: {}, music: null, playing: false };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), 2600);
}
const fail = (e) => { toast(`✖ ${e.message || e}`); logLine(`✖ ${e.message || e}`, 'err'); };

// ── views ──
function show(view) {
  $$('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${view}`));
  if (view !== 'project') { state.current = null; renderProjectList(); }
  if (view === 'skills') loadSkills();
  if (view === 'themes') initThemes();
  if (view === 'voice') initVoice();
}
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) show(nav.dataset.nav);
});

// ── log / tasks ──
function logLine(text, cls) {
  const log = $('#log');
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
  log.append(h('span', { class: cls || '' }, text + '\n'));
  while (log.childNodes.length > 4000) log.firstChild.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}
window.rf.onTask((kind, p) => {
  if (kind === 'start') {
    state.activeTask = p.id;
    logLine(`▶ ${p.label}`, 'hd');
    $('#task-status').textContent = `en curso: ${p.label}`;
    $('#cancel').disabled = false;
  } else if (kind === 'line') {
    const cls = /✖|error|Error/.test(p.line) ? 'err' : /✔|✓/.test(p.line) ? 'ok' : '';
    logLine(p.line, cls);
  } else {
    const word = { ok: '✔ listo', error: '✖ falló', cancelled: '⚠ cancelado' }[p.status];
    logLine(`${word} · ${p.label}`, p.status === 'ok' ? 'ok' : 'err');
    if (state.activeTask === p.id) {
      state.activeTask = null;
      $('#cancel').disabled = true;
      $('#task-status').textContent = '';
    }
    toast(`${word}: ${p.label}`);
    state.taskEnd[p.id]?.(p);
    delete state.taskEnd[p.id];
  }
});
$('#cancel').onclick = () => state.activeTask && call('task:cancel', state.activeTask);
$('#clear-log').onclick = () => ($('#log').textContent = '');

async function task(ch, ...args) {
  try {
    const id = await call(ch, ...args);
    return new Promise((res) => (state.taskEnd[id] = res));
  } catch (e) { fail(e); return { status: 'error' }; }
}

// ── projects sidebar ──
async function loadProjects() {
  state.projects = await call('projects:list');
  renderProjectList();
}
function renderProjectList() {
  const ul = $('#projects');
  ul.replaceChildren(...state.projects.map((p) => {
    const pr = state.info.presets[p.meta.preset];
    return h('li', { class: state.current?.dir === p.dir ? 'active' : '', onclick: () => openProject(p.dir) },
      h('div', { class: 't' }, p.meta.title || p.slug),
      h('div', { class: 's' }, `${pr?.label || p.meta.preset} · ${p.meta.duration}s · ${new Date(p.mtime).toLocaleDateString()}`));
  }));
  $('#proj-count').textContent = state.projects.length ? `(${state.projects.length})` : '';
}

const fillSelect = (sel, entries, value) => {
  sel.replaceChildren(...entries.map(([v, label]) => h('option', { value: v }, label)));
  if (value != null) sel.value = value;
};
const presetEntries = () => Object.entries(state.info.presets).map(([k, p]) => [k, `${p.label} · ${p.width}×${p.height} · ≤${p.maxSeconds}s`]);
const themeEntries = () => Object.keys(state.info.themes).map((k) => [k, state.info.customThemes.includes(k) ? `★ ${k}` : k]);
const styleEntries = () => Object.entries(state.info.styles).map(([k, v]) => [k, v.label]);
// Element checkboxes carry no name, so FormData skips them; read them with selectedElements().
function renderElementChecks(box, selected = []) {
  const on = new Set(selected || []);
  $(box).replaceChildren(...Object.entries(state.info.elements).map(([k, v]) =>
    h('label', { class: 'chip-check', title: v.desc },
      h('input', { type: 'checkbox', value: k, checked: on.has(k) }), v.label)));
}
const selectedElements = (box) => $$(`${box} input:checked`).map((i) => i.value);

// ── new project + hooks ──
$('#new-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  data.duration = Number(data.duration);
  data.elements = selectedElements('#new-elements');
  try {
    const dir = await call('project:create', data);
    await applyNewEndImage(dir);
    e.target.reset();
    renderElementChecks('#new-elements', []);
    toast('✔ Proyecto creado');
    await loadProjects();
    openProject(dir);
  } catch (err) { fail(err); }
});

// Minimal project, then the guide chat does the rest (idea → research → script → skills → generate).
$('#new-chat').onclick = async () => {
  const f = $('#new-form');
  const data = Object.fromEntries(new FormData(f));
  data.title = data.title.trim() || 'Nuevo reel';
  data.duration = Number(data.duration);
  data.elements = selectedElements('#new-elements');
  try {
    const dir = await call('project:create', data);
    await applyNewEndImage(dir);
    f.reset();
    renderElementChecks('#new-elements', []);
    await loadProjects();
    await openProject(dir);
    selectTab('chat');
    $('#chat-input').focus();
  } catch (err) { fail(err); }
};

$('#open-hooks').onclick = async () => {
  const panel = $('#hooks-panel');
  panel.classList.toggle('hidden');
  if (!state.hooks) {
    state.hooks = await call('hooks:list');
    if (!state.hooks.length) {
      $('#hook-list').replaceChildren(h('p', { class: 'muted' }, 'La base de hooks no está clonada. Ve a Skills → “Clonar / actualizar repos”.'));
      return;
    }
  }
  renderHooks();
};
$('#hook-search').oninput = () => renderHooks();
function renderHooks() {
  if (!state.hooks?.length) return;
  const q = $('#hook-search').value.toLowerCase();
  const out = [];
  for (const c of state.hooks) {
    const hs = c.hooks.filter((x) => !q || (x.formula + x.example).toLowerCase().includes(q));
    if (!hs.length) continue;
    out.push(h('div', { class: 'cat' }, c.name));
    for (const x of hs) out.push(h('div', { class: 'h', onclick: () => pickHook(x) }, x.formula, h('div', { class: 'ex' }, `ej.: ${x.example}`)));
  }
  $('#hook-list').replaceChildren(...out);
}
function pickHook(x) {
  const box = $('#hook-fill');
  if (!x.placeholders.length) {
    $('#new-hook').value = x.formula;
    $('#hooks-panel').classList.add('hidden');
    return;
  }
  const inputs = x.placeholders.map((p) => h('input', { placeholder: p, 'data-ph': p }));
  const preview = h('div', { class: 'muted' }, x.formula);
  const values = () => Object.fromEntries(inputs.map((i) => [i.dataset.ph, i.value]));
  inputs.forEach((i) => (i.oninput = async () => (preview.textContent = await call('hooks:fill', x.formula, values()))));
  box.replaceChildren(
    h('b', {}, 'Rellena los huecos'), ...inputs, preview,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'primary', onclick: async () => {
        $('#new-hook').value = await call('hooks:fill', x.formula, values());
        $('#hooks-panel').classList.add('hidden');
        box.classList.add('hidden');
      } }, 'Usar este hook'),
      h('button', { type: 'button', class: 'ghost', onclick: () => box.classList.add('hidden') }, 'Cancelar')));
  box.classList.remove('hidden');
  inputs[0].focus();
}

// ── project view ──
async function openProject(dir) {
  try {
    const info = await call('project:get', dir);
    state.current = info;
    show('project');
    state.current = info;
    renderProjectList();
    renderProject(true);
    loadChat(dir);
  } catch (e) { fail(e); }
}

function renderProject(reloadFrame) {
  const { meta, dir, slug } = state.current;
  $('#p-title').textContent = meta.title || slug;
  $('#p-dir').textContent = dir;
  $('#e-end-name').textContent = meta.endImage ? meta.endImage.split('/').pop() : 'sin imagen';
  $('#vo-text').value = meta.voiceOver?.text || '';
  fillVoices(meta.voiceOver).catch(() => {});
  const f = $('#edit-form');
  fillSelect($('#e-preset'), presetEntries(), meta.preset);
  fillSelect($('#e-theme'), themeEntries(), meta.theme);
  fillSelect($('#e-style'), styleEntries(), meta.style || 'limpio');
  renderElementChecks('#e-elements', meta.elements);
  for (const k of ['title', 'duration', 'handle', 'hook', 'script', 'cta']) f.elements[k].value = meta[k] ?? '';
  renderRenders();
  renderPipeline();
  if (reloadFrame) loadFrame();
}

$('#p-open-folder').onclick = () => call('shell:open', state.current.dir);
$('#p-open-html').onclick = () => call('shell:open', state.current.dir + '\\index.html');

function selectTab(name) {
  $$('.tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== `tab-${name}`));
}
$$('.tabs button').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));

async function saveProject(regen) {
  const data = Object.fromEntries(new FormData($('#edit-form')));
  data.duration = Number(data.duration);
  data.elements = selectedElements('#e-elements');
  const [vp, vv] = ($('#vo-voice').value || '|').split('|');
  data.voiceOver = { text: $('#vo-text').value.trim(), provider: vp || '', voice: vv || '' };
  try {
    state.current = await call('project:save', state.current.dir, data, regen);
    renderProject(regen);
    loadProjects();
    toast(regen ? '✔ Guardado y plantilla regenerada' : '✔ Datos guardados');
  } catch (e) { fail(e); }
}
$('#edit-form').addEventListener('submit', (e) => { e.preventDefault(); saveProject(true); });
$('#save-only').onclick = () => saveProject(false);

// Logo/imagen final. In an existing project it is copied to assets/ right away; the template picks it up on
// "Guardar y regenerar plantilla". In a new project it waits until the project exists.
// ── Voz en off (Contenido): texto a narrar + voz elegida ──
async function fillVoices(current) {
  if (!state.voiceList) state.voiceList = await call('voice:list');
  const opts = [];
  for (const g of state.voiceList.groups) for (const v of g.voices) opts.push([`${g.provider}|${v.id}`, `${g.label} · ${v.name}`]);
  const val = current?.provider ? `${current.provider}|${current.voice}` : (opts[0]?.[0] || '');
  if (val && !opts.some(([k]) => k === val)) opts.unshift([val, `${current.provider} · ${current.voice}`]);
  fillSelect($('#vo-voice'), opts, val);
  $('#vo-note').textContent = state.voiceList.error || (opts.length ? '' : 'No hay voces disponibles.');
}
$('#vo-fill').onclick = () => {
  const f = Object.fromEntries(new FormData($('#edit-form')));
  $('#vo-text').value = [f.hook, f.script, f.cta].map((s) => (s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('. ');
};
$('#vo-listen').onclick = () => {
  const text = $('#vo-text').value.trim() || undefined;
  const [provider, voice] = ($('#vo-voice').value || '|').split('|');
  task('voice:test', text, provider ? { provider, voice } : null);
};

let newEndImage = null;
const endName = (p) => (p ? p.split(/[\\/]/).pop() : 'sin imagen');
$('#e-end-pick').onclick = async () => {
  if (!state.current) return;
  const p = await call('dialog:file', 'image');
  if (!p) return;
  state.current = await call('project:setEndImage', state.current.dir, p, false);
  renderProject(false);
  toast('✔ Imagen final elegida · pulsa "Guardar y regenerar plantilla"');
};
$('#e-end-clear').onclick = async () => {
  if (!state.current) return;
  state.current = await call('project:setEndImage', state.current.dir, null, false);
  renderProject(false);
};
$('#new-end-pick').onclick = async () => {
  const p = await call('dialog:file', 'image');
  if (p) { newEndImage = p; $('#new-end-name').textContent = endName(p); }
};
$('#new-end-clear').onclick = () => { newEndImage = null; $('#new-end-name').textContent = 'sin imagen'; };
async function applyNewEndImage(dir) {
  if (!newEndImage) return;
  await call('project:setEndImage', dir, newEndImage, true);
  newEndImage = null;
  $('#new-end-name').textContent = 'sin imagen';
}

// ── preview iframe + GSAP transport ──
const frame = $('#frame');
// The preview must show what HyperFrames renders. Its runtime exposes window.__player.renderSeek(t), which is the
// same seek the renderer uses; the GSAP timeline is only a fallback for older compositions.
const playerOf = () => {
  try {
    const w = frame.contentWindow;
    if (w?.__player?.renderSeek) return { kind: 'hf', w };
    if (w?.__timelines?.main) return { kind: 'gsap', tl: w.__timelines.main };
  } catch {}
  return null;
};
const playerDuration = (pl) => (pl.kind === 'hf' ? Number(pl.w.__player.getDuration()) || 0 : pl.tl.duration());
const playerSeek = (pl, t) => {
  state.t = t;
  if (pl.kind === 'hf') pl.w.__player.renderSeek(t);
  else { pl.tl.pause(); pl.tl.seek(t); }
};
const playerTime = (pl) => (pl.kind === 'hf' ? state.t || 0 : pl.tl.time());
state.t = 0;

function loadFrame() {
  const { slug, meta } = state.current;
  const p = state.info.presets[meta.preset];
  frame.width = p.width;
  frame.height = p.height;
  frame.style.width = p.width + 'px';
  frame.style.height = p.height + 'px';
  state.playing = false;
  state.t = 0;
  $('#play').textContent = '▶';
  frame.src = `rf://app/proj/${encodeURIComponent(slug)}/index.html?t=${Date.now()}`;
  fitStage();
}
function fitStage() {
  if (!state.current) return;
  const p = state.info.presets[state.current.meta.preset];
  const wrap = $('.stage-wrap').getBoundingClientRect();
  const s = Math.min((wrap.width - 24) / p.width, (wrap.height - 24) / p.height);
  frame.style.transform = `scale(${s})`;
  const st = $('#stage');
  st.style.width = p.width * s + 'px';
  st.style.height = p.height * s + 'px';
}
new ResizeObserver(fitStage).observe($('.stage-wrap'));
frame.addEventListener('load', () => {
  const pl = playerOf();
  if (!pl) { logLine('⚠ La composición no expone el reproductor de HyperFrames: la vista previa no se puede controlar.', 'err'); return; }
  // Poster frame: show a readable moment instead of t=0, where entrances have not started yet.
  playerSeek(pl, Math.min(1, playerDuration(pl) * 0.1));
});

$('#play').onclick = () => {
  const pl = playerOf();
  if (!pl) return;
  if (state.playing) { state.playing = false; if (pl.kind === 'gsap') pl.tl.pause(); }
  else {
    if (playerTime(pl) >= playerDuration(pl) - 0.05) playerSeek(pl, 0);
    state.playing = true;
    if (pl.kind === 'gsap') pl.tl.play();
  }
  $('#play').textContent = state.playing ? '❚❚' : '▶';
};
$('#scrub').oninput = (e) => {
  const pl = playerOf();
  if (!pl) return;
  state.playing = false;
  $('#play').textContent = '▶';
  playerSeek(pl, (e.target.value / 1000) * playerDuration(pl));
};
$('#reload').onclick = () => state.current && loadFrame();
let lastTick = performance.now();
(function tick(now) {
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastTick = now;
  const pl = playerOf();
  if (pl && state.current) {
    const dur = playerDuration(pl) || 1;
    if (state.playing && pl.kind === 'hf') {
      const next = playerTime(pl) + dt;
      if (next >= dur) { state.playing = false; playerSeek(pl, dur); $('#play').textContent = '▶'; }
      else playerSeek(pl, next);
    }
    const t = playerTime(pl);
    if (document.activeElement !== $('#scrub')) $('#scrub').value = Math.round((t / dur) * 1000);
    $('#time').textContent = `${t.toFixed(1)}/${dur.toFixed(1)}s`;
    if (state.playing && pl.kind === 'gsap' && pl.tl.progress() >= 1) { state.playing = false; $('#play').textContent = '▶'; }
  }
  requestAnimationFrame(tick);
})(lastTick);

// ── AI + skills pipeline ──
function renderPipeline() {
  const sel = new Set(state.current.meta.pipeline || []);
  const q = $('#skill-filter').value.toLowerCase();
  const out = [];
  for (const r of state.skills) {
    const items = r.skills.filter((s) => !q || `${s.name} ${s.labelEs || ''} ${r.repo}`.toLowerCase().includes(q));
    if (!items.length) continue;
    out.push(h('div', { class: 'grp' }, `${r.repo}${r.cloned ? '' : ' · sin clonar'}`));
    for (const s of items) {
      const cb = h('input', { type: 'checkbox', checked: sel.has(s.id), onchange: () => togglePipe(s.id, cb.checked) });
      out.push(h('label', {}, cb, h('span', {}, s.labelEs || s.name, ' ', h('span', { class: 'r' }, s.name))));
    }
  }
  $('#pipeline').replaceChildren(...(out.length ? out : [h('p', { class: 'muted' }, 'No hay skills. Clónalas desde la vista Skills.')]));
  $('#pipe-count').textContent = `(${sel.size} elegidas)`;
}
$('#skill-filter').oninput = () => state.current && renderPipeline();
async function togglePipe(id, on) {
  const set = new Set(state.current.meta.pipeline || []);
  on ? set.add(id) : set.delete(id);
  state.current = await call('project:save', state.current.dir, { pipeline: [...set] }, false);
  $('#pipe-count').textContent = `(${set.size} elegidas)`;
}
$('#gen-mode').onchange = () => $('#gen-instr-wrap').classList.toggle('hidden', $('#gen-mode').value !== 'custom');
$('#gen-run').onclick = async () => {
  const mode = $('#gen-mode').value;
  const instructions = $('#gen-instr').value.trim();
  if (mode === 'custom' && !instructions) return toast('Escribe la instrucción');
  const creativity = $('#gen-creativity').value;
  const r = await task('run:generate', state.current.dir, { mode, instructions, creativity });
  if (r.status === 'ok') { await refresh(); renderProject(false); loadFrame(); }
  return r;
};

// Interactive full flow: generate → validate → snapshot → render. Each step is logged when it finishes;
// the flow stops at the first failure. Rendering is the slow, final step, so it asks before starting.
const FLOW_STEPS = ['Generar', 'Validar', 'Snapshot', 'Renderizar'];
$('#flow-run').onclick = async () => {
  const dir = state.current.dir;
  const quality = $('#r-quality').value;
  const format = $('#r-format').value;
  const plan = `Creatividad: ${$('#gen-creativity').value}
Calidad: ${quality} · Formato: ${format}`;
  if (!confirm(`Flujo completo: ${FLOW_STEPS.join(' → ')}
${plan}

¿Empezar?`)) return;
  logLine(`⚡ Flujo completo iniciado · ${FLOW_STEPS.join(' → ')}`, 'hd');
  const steps = [
    ['Generar', () => runGenerate()],
    ['Validar', () => task('run:validate', dir)],
    ['Snapshot', () => task('run:snapshot', dir)],
    ['Renderizar', () => {
      if (!confirm(`Renderizar ahora (${quality}, ${format})?`)) return { status: 'cancelled' };
      return task('run:render', dir, { quality, format });
    }],
  ];
  for (let i = 0; i < steps.length; i++) {
    const [name, run] = steps[i];
    const r = await run();
    if (r.status !== 'ok') {
      logLine(`✖ Flujo detenido en paso ${i + 1}/${steps.length} · ${name} (${r.status})`, 'err');
      return;
    }
    logLine(`✔ paso ${i + 1}/${steps.length} listo · ${name}`, 'ok');
  }
  logLine('🎉 Flujo completo terminado', 'ok');
  await showLatestRender();
};

async function runGenerate() {
  const mode = $('#gen-mode').value;
  const instructions = $('#gen-instr').value.trim();
  const creativity = $('#gen-creativity').value;
  if (mode === 'custom' && !instructions) { toast('Escribe la instrucción'); return { status: 'cancelled' }; }
  const r = await task('run:generate', state.current.dir, { mode, instructions, creativity });
  if (r.status === 'ok') { await refresh(); renderProject(false); loadFrame(); }
  return r;
}

// ── render + outputs ──
const dir = () => state.current.dir;
// After a successful render, refresh the list and play the newest video in the player.
async function showLatestRender() {
  await refresh();
  const latest = state.current.renders
    .filter((r) => /.(mp4|webm|mov)$/i.test(r.name))
    .sort((a, b) => b.mtime - a.mtime)[0];
  if (latest) playOutput(state.current.slug, latest, true);
}
$('#r-render').onclick = async () => {
  const r = await task('run:render', dir(), { quality: $('#r-quality').value, format: $('#r-format').value });
  if (r.status === 'ok') await showLatestRender();
};
$('#r-validate').onclick = () => task('run:validate', dir());
$('#r-snapshot').onclick = async () => { await task('run:snapshot', dir()); refresh(); };
$('#r-preview').onclick = () => task('run:preview', dir());
$('#r-stop').onclick = () => task('run:stopPreview', dir());

async function refresh() {
  if (!state.current) return;
  state.current = await call('project:get', state.current.dir);
  renderRenders();
}
const fmtSize = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
function renderRenders() {
  const { renders, slug } = state.current;
  const ul = $('#renders');
  if (!renders.length) return ul.replaceChildren(h('li', { class: 'muted' }, 'Aún no hay salidas. Renderiza el proyecto.'));
  ul.replaceChildren(...renders.map((r) => {
    const isVid = /\.(mp4|webm|mov)$/i.test(r.name);
    const isImg = /\.(png|jpe?g|gif)$/i.test(r.name);
    return h('li', {},
      h('span', { class: 'n', title: r.path }, r.name),
      h('span', { class: 'muted tiny' }, fmtSize(r.size)),
      (isVid || isImg) && h('button', { class: 'ghost small', onclick: () => playOutput(slug, r, isVid) }, isVid ? '▶ Ver' : '👁 Ver'),
      h('button', { class: 'ghost small', onclick: () => call('shell:open', r.path) }, 'Abrir'),
      h('button', { class: 'ghost small', onclick: () => call('shell:reveal', r.path) }, '📂'),
      h('button', { class: 'ghost small danger', onclick: async () => { if (!confirm(`¿Enviar “${r.name}” a la papelera?`)) return; await call('render:delete', r.path); refresh(); } }, '🗑'));
  }));
}
function playOutput(slug, r, isVid) {
  const url = `rf://app/proj/${encodeURIComponent(slug)}/renders/${encodeURIComponent(r.name)}?t=${r.mtime}`;
  const v = $('#video');
  if (isVid) { v.src = url; v.classList.remove('hidden'); v.play().catch(() => {}); }
  else call('shell:open', r.path);
}

// ── ffmpeg tools ──
$('#subs-remove').onclick = async () => {
  if (!confirm('¿Quitar los subtítulos quemados?\nLa copia con subtítulos y su .srt van a la papelera; el render original se conserva.')) return;
  const r = await task('run:removeSubs', dir());
  if (r.status === 'ok') { await refresh(); loadFrame(); }
};
$$('[data-ff]').forEach((b) => (b.onclick = async () => {
  const tool = b.dataset.ff;
  const opts = {};
  if (tool === 'thumb') opts.at = $('#thumb-at').value;
  if (tool === 'trim') { opts.start = $('#trim-start').value; opts.end = $('#trim-end').value; }
  if (tool === 'music') {
    if (!state.music) return toast('Elige primero un archivo de audio');
    opts.music = state.music; opts.duck = $('#duck').checked;
  }
  await task('run:ffmpeg', dir(), tool, opts);
  refresh();
}));
$('#pick-music').onclick = async () => {
  const p = await call('dialog:file', 'audio');
  if (p) { state.music = p; $('#music-name').textContent = p.split(/[\\/]/).pop(); }
};
// ── post-render edit: image + text overlays, interactive sliders ──
let editImage = null;
const bindSlider = (id) => { const el = $(id), out = $(id + '-v'); const upd = () => { if (out) out.textContent = Number(el.value).toFixed(2); }; el.addEventListener('input', upd); upd(); };
['#edit-img-w', '#edit-img-x', '#edit-img-y', '#edit-text-y'].forEach(bindSlider);
$('#edit-pick-img').onclick = async () => {
  const p = await call('dialog:file', 'image');
  if (p) { editImage = p; $('#edit-img-name').textContent = p.split(/[\/]/).pop(); }
};
$('#edit-clear-img').onclick = () => { editImage = null; $('#edit-img-name').textContent = 'sin imagen'; };
$('#edit-run').onclick = async () => {
  const text = $('#edit-text').value.trim();
  if (!editImage && !text) return toast('Elige una imagen o escribe un texto');
  const opts = {
    image: editImage, move: $('#edit-move').value,
    imgWidth: $('#edit-img-w').value, imgX: $('#edit-img-x').value, imgY: $('#edit-img-y').value,
    imgStart: $('#edit-img-start').value, imgDur: $('#edit-img-dur').value,
    text, textSize: $('#edit-text-size').value, textColor: $('#edit-text-color').value,
    textY: $('#edit-text-y').value, textStart: $('#edit-text-start').value, textDur: $('#edit-text-dur').value,
  };
  const r = await task('run:ffmpeg', dir(), 'edit', opts);
  if (r.status === 'ok') refresh();
};

$('#pick-reframe').onclick = async () => {
  const p = await call('dialog:file', 'video');
  if (p) await task('run:ffmpeg', dir(), 'reframe', { input: p });
};

// ── skills view ──
async function loadSkills() {
  state.skills = await call('skills:list');
  renderSkills();
}
$('#skills-search').oninput = () => renderSkills();
function renderSkills() {
  const q = $('#skills-search').value.toLowerCase();
  const list = $('#skills-list');
  list.replaceChildren(...state.skills.map((r) => {
    const items = r.skills.filter((s) => !q || `${s.name} ${s.labelEs || ''} ${s.category || ''}`.toLowerCase().includes(q));
    if (q && !items.length) return null;
    const inst = r.skills.filter((s) => s.installed).length;
    return h('div', { class: 'repo' },
      h('div', { class: 'repo-head' },
        h('b', {}, r.repo),
        h('div', { class: 'row' },
          h('span', { class: `badge ${r.cloned ? 'ok' : 'no'}` }, r.cloned ? 'clonado' : 'sin clonar'),
          h('span', { class: 'badge' }, `${inst}/${r.skills.length} instaladas`))),
      ...items.map((s) => h('div', { class: 'skill-row' },
        h('span', { class: 'n' }, s.labelEs || s.name, ' ', h('span', { class: 'muted tiny' }, s.name)),
        h('span', { class: 'c' }, s.category || ''),
        h('button', { class: 'ghost small', disabled: !r.cloned, onclick: () => describeSkill(s) }, 'Info'),
        h('button', { class: s.installed ? 'ghost small' : 'primary small', disabled: !r.cloned, onclick: () => toggleSkill(s) },
          s.installed ? 'Desinstalar' : 'Instalar'))));
  }).filter(Boolean));
}
async function describeSkill(s) {
  try { logLine(`── ${s.name} ──\n${await call('skills:describe', s.id)}`); } catch (e) { fail(e); }
}
async function toggleSkill(s) {
  try {
    if (s.installed) await call('skills:uninstall', s.id);
    else logLine(`✔ enlazada en ${await call('skills:install', s.id)}`, 'ok');
    await loadSkills();
  } catch (e) { fail(e); }
}
$('#sync-skills').onclick = async () => { await task('run:syncSkills'); state.hooks = null; loadSkills(); };
$('#install-all').onclick = async () => {
  const pending = state.skills.flatMap((r) => (r.cloned ? r.skills.filter((s) => !s.installed) : []));
  if (!pending.length) return toast('No hay skills pendientes de instalar');
  const btn = $('#install-all');
  btn.disabled = true;
  let ok = 0, failed = 0;
  try {
    for (const s of pending) {
      try { logLine(`✔ ${s.name} enlazada en ${await call('skills:install', s.id)}`, 'ok'); ok++; }
      catch (e) { failed++; fail(e); }
    }
    logLine(`Instaladas ${ok} de ${pending.length}${failed ? ` · ${failed} con error` : ''}`, failed ? 'err' : 'ok');
  } finally {
    btn.disabled = false;
    await loadSkills();
  }
};
$('#run-doctor').onclick = () => task('run:doctor');

// ── themes view: gallery + builder ──
let editingTheme = null; // key of the custom theme open in the builder, or null (new theme)
const themeFontCss = (key) => state.info.fonts[key]?.css || state.info.fonts.sans.css;
const fontKeyFromCss = (css) => Object.keys(state.info.fonts).find((k) => state.info.fonts[k].css === css) || 'sans';
const isCustomTheme = (k) => state.info.customThemes.includes(k);

async function refreshThemeInfo() {
  state.info = await call('app:info');
  const newSel = $('#new-theme'), editSel = $('#e-theme');
  fillSelect(newSel, themeEntries(), newSel.value || 'noche');
  fillSelect(editSel, themeEntries(), editSel.value || undefined);
  fillSelect($('#theme-base'), Object.keys(state.info.themes).map((k) => [k, k]));
  fillSelect($('#theme-font'), Object.entries(state.info.fonts).map(([k, v]) => [k, v.label]));
  renderThemes();
}
async function initThemes() {
  try {
    await refreshThemeInfo();
    if (!$('#theme-name').value && !editingTheme) loadIntoBuilder('noche', { copy: true });
  } catch (e) { fail(e); }
}
function renderThemes() {
  const keys = Object.keys(state.info.themes);
  $('#theme-count').textContent = `${keys.length} temas · ${state.info.customThemes.length} personalizados`;
  $('#theme-grid').replaceChildren(...keys.map((k) => {
    const t = state.info.themes[k];
    const custom = isCustomTheme(k);
    const card = h('div', { class: `theme-card${editingTheme === k ? ' active' : ''}`, onclick: () => loadIntoBuilder(k, { copy: false }) },
      h('div', { class: 'tc-top' },
        h('span', { class: 'tc-aa' }, 'Aa'),
        h('span', { class: 'tc-acc' })),
      h('div', { class: 'tc-name' }, `${custom ? '★ ' : ''}${k}`),
      h('div', { class: 'tc-row' },
        h('span', { class: 'tc-tag' }, custom ? 'personalizado' : 'integrado'),
        h('button', { class: 'ghost small', onclick: (e) => { e.stopPropagation(); loadIntoBuilder(k, { copy: true }); } }, 'Duplicar')));
    card.style.setProperty('--ground', t.ground);
    card.style.setProperty('--ink', t.ink);
    card.style.setProperty('--accent', t.accent);
    card.style.setProperty('--font', t.font);
    return card;
  }));
}
// copy: true starts a new theme from k; false opens k for editing (custom themes only).
function loadIntoBuilder(k, { copy }) {
  const t = state.info.themes[k];
  if (!t) return;
  editingTheme = !copy && isCustomTheme(k) ? k : null;
  $('#theme-name').value = editingTheme ? k : (copy && isCustomTheme(k) ? `${k} copia` : '');
  $('#theme-ground').value = t.ground;
  $('#theme-ink').value = t.ink;
  $('#theme-accent').value = t.accent;
  $('#theme-font').value = fontKeyFromCss(t.font);
  $('#theme-delete').disabled = !editingTheme;
  $('#theme-save').textContent = editingTheme ? 'Guardar cambios' : 'Guardar tema';
  paintThemePreview();
  renderThemes();
}
function paintThemePreview() {
  const p = $('#theme-preview');
  p.style.setProperty('--ground', $('#theme-ground').value);
  p.style.setProperty('--ink', $('#theme-ink').value);
  p.style.setProperty('--accent', $('#theme-accent').value);
  p.style.setProperty('--font', themeFontCss($('#theme-font').value));
}
['#theme-ground', '#theme-ink', '#theme-accent', '#theme-font'].forEach((sel) => { $(sel).oninput = paintThemePreview; $(sel).onchange = paintThemePreview; });
$('#theme-gen').onclick = async () => {
  const text = $('#theme-gen-text').value.trim();
  if (!text) return toast('Describe el tema que quieres');
  const btn = $('#theme-gen');
  btn.disabled = true;
  toast('Claude está diseñando el tema…');
  try {
    const key = await call('themes:generate', text);
    await refreshThemeInfo();
    loadIntoBuilder(key, { copy: false });
    $('#theme-gen-text').value = '';
    toast(`Tema “${key}” generado`);
    logLine(`✔ tema generado por Claude: “${key}”`, 'ok');
  } catch (err) { fail(err); } finally { btn.disabled = false; }
};
$('#suggest-style').onclick = async () => {
  if (!state.current) return;
  const btn = $('#suggest-style');
  btn.disabled = true;
  $('#suggest-note').textContent = 'Claude está eligiendo…';
  try {
    const r = await call('project:suggest', state.current.dir);
    await openProject(state.current.dir);
    $('#suggest-note').textContent = r.reason || '';
    toast('✔ Estilo y elementos sugeridos');
  } catch (err) { $('#suggest-note').textContent = ''; fail(err); } finally { btn.disabled = false; }
};
$('#theme-base').onchange = (e) => loadIntoBuilder(e.target.value, { copy: true });
$('#theme-reset').onclick = () => loadIntoBuilder('noche', { copy: true });
$('#theme-form').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#theme-name').value.trim();
  if (!name) return toast('Pon un nombre para el tema');
  try {
    const key = await call('themes:save', {
      name,
      ground: $('#theme-ground').value,
      ink: $('#theme-ink').value,
      accent: $('#theme-accent').value,
      fontKey: $('#theme-font').value,
    });
    // Renaming a custom theme saves under the new name: drop the old entry.
    if (editingTheme && editingTheme !== key) await call('themes:delete', editingTheme);
    editingTheme = key;
    await refreshThemeInfo();
    loadIntoBuilder(key, { copy: false });
    toast(`Tema “${key}” guardado`);
    logLine(`✔ tema “${key}” guardado`, 'ok');
  } catch (err) { fail(err); }
};
$('#theme-delete').onclick = async () => {
  if (!editingTheme) return;
  if (!confirm(`¿Borrar el tema “${editingTheme}”? Los reels que lo usan seguirán guardados con ese nombre.`)) return;
  try {
    await call('themes:delete', editingTheme);
    logLine(`✔ tema “${editingTheme}” borrado`, 'ok');
    editingTheme = null;
    await refreshThemeInfo();
    loadIntoBuilder('noche', { copy: true });
  } catch (err) { fail(err); }
};

// ── guided chat ──
// The main process runs `claude -p` per turn and streams `chat:event`s; replies end with ```rf-action
// JSON blocks that become cards here. Nothing is installed or generated until the user clicks.
const chat = { dir: null, messages: [], stage: 'idea', stages: [], busy: null, live: null };
const ACTION_RE = /```rf-action[^\S\n]*\n[\s\S]*?```/g;
const visibleText = (t) => {
  t = t.replace(ACTION_RE, '');
  const open = t.indexOf('```rf-action');
  if (open !== -1) t = t.slice(0, open);
  return t.replace(/\n{3,}/g, '\n\n').trimEnd();
};
const QUICK = [
  'Tengo una idea, ayúdame a pulirla',
  'Investiga qué funciona ahora en mi nicho',
  'Escribe un guion para este proyecto',
  '¿Qué skills me recomiendas para este reel?',
];
const TOOL_ICON = { WebSearch: '🔎', WebFetch: '🌐', Read: '📖', Glob: '🗂', Grep: '🔍' };

// Tiny, safe markdown: paragraphs, "- " lists, headings, **bold** and `code`; everything is text nodes.
function inline(text) {
  const out = [];
  for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**')) out.push(h('b', {}, part.slice(2, -2)));
    else if (part.startsWith('`') && part.endsWith('`')) out.push(h('code', {}, part.slice(1, -1)));
    else out.push(part);
  }
  return out;
}
function md(text) {
  const box = h('div', { class: 'md' });
  for (const block of String(text || '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
      const ordered = /^\s*\d/.test(lines[0]);
      box.append(h(ordered ? 'ol' : 'ul', {}, lines.map((l) => h('li', {}, inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))))));
    } else if (/^#{1,4}\s/.test(lines[0]) && lines.length === 1) {
      box.append(h('h4', {}, inline(lines[0].replace(/^#+\s*/, ''))));
    } else {
      box.append(h('p', {}, lines.flatMap((l, i) => (i ? [h('br'), ...inline(l)] : inline(l)))));
    }
  }
  return box;
}

async function loadChat(dir) {
  try {
    const c = await call('chat:get', dir);
    Object.assign(chat, { dir, messages: c.messages, stage: c.stage, stages: c.stages, live: null });
    renderChat();
  } catch (e) { fail(e); }
}

function renderStages() {
  const idx = chat.stages.findIndex(([k]) => k === chat.stage);
  $('#chat-stages').replaceChildren(...chat.stages.map(([k, label], i) =>
    h('li', { class: i < idx ? 'done' : i === idx ? 'now' : '' }, h('span', {}, i < idx ? '✓' : String(i + 1)), label)));
}

function renderChat() {
  renderStages();
  const box = $('#chat-msgs');
  const nodes = chat.messages.map((m, mi) => bubble(m, mi));
  if (!chat.messages.length) {
    nodes.push(h('div', { class: 'msg assistant intro' },
      md('¡Hola! Soy tu guía para este reel. Vamos paso a paso: **idea → investigación → guion → skills → generar**.\n\nCuéntame de qué va el video, para quién es y en qué plataforma lo publicarás. Yo investigo, te propongo el guion y te sugiero qué skills usar (e instalo las que falten si me lo confirmas).')));
  }
  if (chat.live) nodes.push(chat.live.el);
  box.replaceChildren(...nodes);
  $('#chat-chips').replaceChildren(...(chat.messages.length ? [] : QUICK.map((q) => h('button', { class: 'chip', onclick: () => sendChat(q) }, q))));
  setBusy(chat.busy);
  box.scrollTop = box.scrollHeight;
}

function bubble(m, mi) {
  const el = h('div', { class: `msg ${m.role}` }, m.role === 'user' ? h('div', { class: 'plain' }, m.text) : md(m.text));
  if (m.role === 'assistant') (m.actions || []).forEach((a, ai) => el.append(actionCard(a, mi, ai)));
  if (m.cost) el.append(h('div', { class: 'cost' }, `$${m.cost.toFixed(3)}`));
  return el;
}

function setBusy(id) {
  chat.busy = id;
  $('#chat-send').disabled = !!id;
  $('#chat-stop').classList.toggle('hidden', !id);
  $$('#chat-msgs .act button').forEach((b) => (b.disabled = !!id || b.dataset.locked === '1'));
}

async function sendChat(text) {
  text = String(text || '').trim();
  if (!text || chat.busy || !chat.dir) return;
  $('#chat-input').value = '';
  chat.messages.push({ role: 'user', text, ts: Date.now() });
  const status = h('div', { class: 'status' }, 'pensando…');
  const body = h('div', { class: 'plain' });
  chat.live = { el: h('div', { class: 'msg assistant live' }, body, status), body, status, text: '', dir: chat.dir };
  renderChat();
  try {
    setBusy(await call('chat:send', chat.dir, text));
  } catch (e) { chat.live = null; fail(e); renderChat(); }
}

window.rf.onChat((p) => {
  const live = chat.live;
  if (!live || (chat.busy && p.id !== chat.busy)) return;
  const box = $('#chat-msgs');
  const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
  if (p.kind === 'delta') {
    live.text += p.text;
    live.body.textContent = visibleText(live.text);
    live.status.textContent = live.text.includes('```rf-action') ? 'preparando opciones…' : 'escribiendo…';
  } else if (p.kind === 'break') {
    if (live.text) live.text += '\n\n';
  } else if (p.kind === 'tool') {
    for (const t of p.tools) {
      const line = `${TOOL_ICON[t.name] || '⚙'} ${t.name}${t.hint ? ': ' + t.hint : ''}`;
      live.status.textContent = line;
      logLine(`[chat] ${line}`);
    }
  } else if (p.kind === 'done') {
    chat.live = null;
    chat.busy = null;
    if (live.dir === chat.dir) {
      chat.messages.push(p.message);
      chat.stage = p.stage;
    }
    renderChat();
    return;
  } else if (p.kind === 'error') {
    chat.live = null;
    chat.busy = null;
    renderChat();
    const last = chat.messages[chat.messages.length - 1];
    $('#chat-msgs').append(h('div', { class: 'msg error' }, `✖ ${p.text}`,
      last?.role === 'user' ? h('button', { class: 'ghost small', onclick: () => { chat.messages.pop(); sendChat(last.text); } }, 'Reintentar') : null));
    logLine(`✖ chat: ${p.text}`, 'err');
    return;
  }
  if (stick) box.scrollTop = box.scrollHeight;
});

$('#chat-send').onclick = () => sendChat($('#chat-input').value);
$('#chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(e.target.value); }
});
$('#chat-stop').onclick = () => chat.busy && call('task:cancel', chat.busy);
$('#chat-reset').onclick = async () => {
  if (chat.busy || !chat.dir) return;
  const c = await call('chat:reset', chat.dir);
  Object.assign(chat, { messages: c.messages, stage: c.stage, live: null });
  renderChat();
  toast('Conversación reiniciada');
};

// ── action cards ──
const findSkill = (id) => {
  for (const r of state.skills) for (const s of r.skills) if (s.id === id || s.name === id) return { r, s };
  return null;
};
const skillStatus = ({ r, s }) => (s.installed ? ['instalada', 'ok'] : r.cloned ? ['sin instalar', 'warn'] : ['requiere clonar', 'no']);

async function markAction(mi, ai, done) {
  const a = chat.messages[mi]?.actions?.[ai];
  if (a) a.done = done;
  await call('chat:mark', chat.dir, mi, ai, done).catch(() => {});
}

// Clones missing repos, installs missing skills and adds them to the pipeline. Returns the ids added.
async function installAndUse(ids, install) {
  const found = ids.map(findSkill).filter(Boolean);
  for (const repo of new Set(found.filter((f) => !f.r.cloned).map((f) => f.r.repo))) {
    const r = await task('skills:cloneRepo', repo);
    if (r.status !== 'ok') throw new Error(`no se pudo clonar ${repo}`);
  }
  state.skills = await call('skills:list');
  const fresh = ids.map(findSkill).filter(Boolean);
  if (install) {
    for (const { s } of fresh.filter((f) => !f.s.installed)) logLine(`✔ ${s.name} enlazada en ${await call('skills:install', s.id)}`, 'ok');
    state.skills = await call('skills:list');
  }
  const set = new Set(state.current.meta.pipeline || []);
  fresh.forEach(({ s }) => set.add(s.id));
  state.current = await call('project:save', state.current.dir, { pipeline: [...set] }, false);
  renderPipeline();
  if (!$('#view-skills').classList.contains('hidden')) renderSkills();
  return fresh.map(({ s }) => s.labelEs || s.name);
}

function actionCard(a, mi, ai) {
  const done = a.done;
  const card = h('div', { class: `act ${a.type}${done ? ' is-done' : ''}` });
  const btn = (label, cls, fn) => {
    const b = h('button', { class: cls, onclick: async () => {
      setBusy('action');
      try { await fn(); } catch (e) { fail(e); }
      if (chat.busy === 'action') setBusy(null);
    } }, label);
    if (done) { b.disabled = true; b.dataset.locked = '1'; }
    return b;
  };
  const doneNote = (t) => done && h('div', { class: 'done-note' }, `✓ ${typeof done === 'string' ? done : t}`);
  // After a click the card locks and the chat continues on its own with a short follow-up.
  const finish = async (note, followUp) => {
    await markAction(mi, ai, note);
    setBusy(null);
    renderChat();
    if (followUp) sendChat(followUp);
  };

  if (a.type === 'ask') {
    card.append(h('div', { class: 'q' }, a.question || ''),
      h('div', { class: 'row wrap' }, (a.options || []).map((o) => btn(o, done === o ? 'primary small' : 'ghost small', () => finish(o, o)))));
  } else if (a.type === 'suggest_skills') {
    const items = (a.skills || []).map((id) => ({ id, f: findSkill(id) }));
    const known = items.filter((i) => i.f).map((i) => i.f.s.id);
    const needsWork = items.some((i) => i.f && !i.f.s.installed);
    card.append(h('div', { class: 'q' }, '🧩 Skills sugeridas'), a.reason && h('div', { class: 'muted tiny' }, a.reason),
      h('div', { class: 'skill-chips' }, items.map(({ id, f }) => {
        if (!f) return h('span', { class: 'badge no', title: 'no está en el catálogo' }, `${id} · desconocida`);
        const [st, cls] = skillStatus(f);
        return h('span', { class: `badge ${cls}`, title: f.r.repo }, `${f.s.labelEs || f.s.name} · ${st}`);
      })),
      doneNote('hecho') || h('div', { class: 'row wrap' },
        btn(needsWork ? '⇣ Instalar y usar' : '✔ Usar en el pipeline', 'primary small', async () => {
          const names = await installAndUse(known, true);
          await finish('instaladas y añadidas al pipeline', `Listo: ${names.join(', ')} ya están instaladas y en el pipeline del proyecto. Sigamos.`);
        }),
        needsWork && btn('Sólo añadir al pipeline', 'ghost small', async () => {
          const names = await installAndUse(known, false);
          await finish('añadidas al pipeline', `Añadí al pipeline (sin instalarlas en Claude Code): ${names.join(', ')}. Sigamos.`);
        }),
        btn('No, gracias', 'ghost small', () => finish('descartadas', 'Prefiero no usar esas skills. Sugiéreme otra opción o sigamos sin ellas.'))));
  } else if (a.type === 'suggest_repo') {
    const r = state.skills.find((x) => x.repo === a.repo);
    card.append(h('div', { class: 'q' }, `📦 Repo: ${a.repo}`), a.reason && h('div', { class: 'muted tiny' }, a.reason),
      r?.cloned && !done ? h('div', { class: 'done-note' }, '✓ ya está clonado') : doneNote('clonado') || h('div', { class: 'row' },
        btn('⇣ Clonar repo', 'primary small', async () => {
          const res = await task('skills:cloneRepo', a.repo);
          if (res.status !== 'ok') throw new Error(`no se pudo clonar ${a.repo}`);
          state.skills = await call('skills:list');
          renderPipeline();
          await finish('clonado', `Ya cloné ${a.repo}. ¿Qué skills de ese repo me recomiendas para este reel?`);
        }),
        btn('No', 'ghost small', () => finish('descartado', 'No quiero clonar ese repo, sigamos con lo instalado.'))));
  } else if (a.type === 'script') {
    const lines = Array.isArray(a.script) ? a.script : String(a.script || '').split('\n').filter(Boolean);
    card.append(h('div', { class: 'q' }, `🎬 Guion${a.title ? ': ' + a.title : ''}${a.duration ? ` · ${a.duration}s` : ''}`),
      h('div', { class: 'script' },
        a.hook && h('div', {}, h('span', { class: 'tag' }, 'HOOK'), a.hook),
        ...lines.map((l) => h('div', {}, l)),
        a.cta && h('div', {}, h('span', { class: 'tag' }, 'CTA'), a.cta)),
      doneNote('aplicado al proyecto') || h('div', { class: 'row wrap' },
        btn('✔ Aplicar al proyecto', 'primary small', async () => {
          state.current = await call('chat:applyScript', chat.dir, a);
          renderProject(true);
          loadProjects();
          toast('✔ Guion aplicado y plantilla regenerada');
          await finish('aplicado al proyecto', 'Apliqué el guion al proyecto. ¿Qué skills me recomiendas para animarlo?');
        }),
        btn('✎ Pedir cambios', 'ghost small', () => { const i = $('#chat-input'); i.value = 'Cambia el guion: '; i.focus(); })));
  } else if (a.type === 'generate') {
    const pipe = state.current?.meta.pipeline || [];
    card.append(h('div', { class: 'q' }, `✨ Generar animación · modo ${a.mode || 'enhance'}`),
      a.instructions && h('div', { class: 'muted tiny' }, a.instructions),
      h('div', { class: 'muted tiny' }, `Pipeline: ${pipe.length ? pipe.map((id) => findSkill(id)?.s.name || id).join(', ') : '(vacío)'}`),
      doneNote('generado') || h('div', { class: 'row' },
        btn('✨ Generar ahora', 'primary small', async () => {
          const r = await task('run:generate', chat.dir, { mode: a.mode || 'enhance', instructions: a.instructions || '' });
          if (r.status !== 'ok') throw new Error('la generación no terminó bien (mira el registro)');
          await refresh();
          renderProject(false);
          loadFrame();
          await finish('generado', 'Ya generé la animación y la estoy viendo en la vista previa. ¿Qué ajustes propones?');
        })));
  }
  return card;
}

// ── boot ──
(async () => {
  try {
    state.info = await call('app:info');
    fillSelect($('#new-preset'), presetEntries(), 'reels');
    fillSelect($('#new-theme'), themeEntries(), 'noche');
    fillSelect($('#new-style'), styleEntries(), 'limpio');
    renderElementChecks('#new-elements', []);
    const MODE_LABELS = { enhance: 'Mejorar animación (mantiene el texto)', rebuild: 'Reconstruir desde cero con el pipeline', captions: 'Añadir subtítulos karaoke', custom: 'Instrucción libre…' };
    fillSelect($('#gen-mode'), state.info.modes.map((m) => [m, MODE_LABELS[m] || m]));
    const exp = $('#export-btns');
    exp.replaceChildren(...Object.entries(state.info.exports).map(([k, label]) =>
      h('button', { class: 'ghost small', onclick: async () => { await task('run:ffmpeg', dir(), 'export', { platform: k }); refresh(); } }, label)));
    $('#paths').textContent = `Proyectos: ${state.info.projectsDir}`;
    if (!state.info.hooksFile) logLine('ℹ Base de hooks no encontrada: clona los repos en Skills.');
    state.skills = await call('skills:list');
    await loadProjects();
    logLine(`ReelForge listo · ${state.projects.length} proyectos · ${state.skills.reduce((n, r) => n + r.skills.length, 0)} skills en catálogo`, 'ok');
    if (state.projects.length) openProject(state.projects[0].dir);
  } catch (e) { fail(e); }
})();

// ── Configuración › Voz: rows of TTS providers, rotated at narration time ──
const VOICE_KEY_NOTE = 'Deja la clave en blanco para conservar la guardada.';
let voiceCatalog = [];
async function initVoice() {
  const cfg = await call('voice:get');
  voiceCatalog = cfg.catalog;
  $('#voice-rotation').value = cfg.rotation;
  const rows = cfg.providers.length ? cfg.providers : [];
  $('#voice-rows').replaceChildren(...rows.map(voiceRow));
  if (!rows.length) $('#voice-rows').replaceChildren(h('p', { class: 'muted' }, 'Aún no hay voces. Agrega una API para narrar.'));
}
function voiceRow(p) {
  const sel = h('select', {}, ...voiceCatalog.map((c) => h('option', { value: c.id }, c.label)));
  sel.value = p.provider;
  const key = h('input', { type: 'password', placeholder: p.hasKey ? p.apiKey : 'API key', title: VOICE_KEY_NOTE, 'data-k': 'apiKey' });
  const voice = h('input', { value: p.voice || '', placeholder: 'ID / nombre de voz', 'data-k': 'voice' });
  const model = h('input', { value: p.model || '', placeholder: 'modelo', 'data-k': 'model' });
  const on = h('input', { type: 'checkbox', checked: p.enabled !== false, 'data-k': 'enabled' });
  const row = h('div', { class: 'voice-row' }, sel, key, voice, model,
    h('label', { class: 'inline' }, on, ' activa'),
    h('button', { class: 'ghost small danger', onclick: () => row.remove() }, 'Quitar'));
  row._read = () => ({ provider: sel.value, apiKey: key.value, voice: voice.value, model: model.value, enabled: on.checked });
  return row;
}
$('#voice-add').onclick = () => {
  if (!voiceCatalog.length) return;
  const first = voiceCatalog[0];
  const row = voiceRow({ provider: first.id, voice: first.defaultVoice, model: first.defaultModel, enabled: true, hasKey: false });
  const rows = $('#voice-rows');
  if (rows.firstElementChild?.tagName === 'P') rows.replaceChildren();
  rows.append(row);
};
$('#voice-save').onclick = async () => {
  const providers = [...$('#voice-rows').querySelectorAll('.voice-row')].map((r) => r._read());
  try {
    await call('voice:save', { rotation: $('#voice-rotation').value, providers });
    toast('✔ Voces guardadas');
    logLine(`✔ configuración de voz guardada · ${providers.length} voces`, 'ok');
    initVoice();
  } catch (e) { fail(e); }
};
$('#voice-test').onclick = () => task('voice:test', $('#voice-test-text').value);
$('#narrate-run').onclick = async () => { const r = await task('run:narrate', dir()); if (r.status === 'ok') refresh(); };
