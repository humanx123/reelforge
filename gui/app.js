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
  if (view === 'llm') initLlm();
  if (view === 'social') initSocial();
  if (view === 'bot') initBot();
  if (view === 'long') initLong();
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
// Reels the AI guide has in production show at the top of the column as new reels, each with its step;
// once the bot creates the project, its entry opens it.
function guideEntries() {
  const g = state.guide; const runs = state.botRuns || [];
  if (!g) return [];
  const STEP = { todo: '⏳ en espera de crear', building: '⚙ creando' };
  return g.plan.filter((x) => ['todo', 'building'].includes(x.status)).sort((a, b) => Date.parse(a.at || 0) - Date.parse(b.at || 0)).map((it) => {
    const run = it.runId ? runs.find((r) => r.id === it.runId) : null;
    const when = '📥 luego a la cola';
    const step = it.status === 'building' && run?.step ? `⚙ ${run.step}` : g.note ? '⏸ esperando voz ElevenLabs' : STEP[it.status];
    return h('li', { class: `guide-li ${it.status}${run?.dir && state.current?.dir === run.dir ? ' active' : ''}`, title: it.hook,
      onclick: () => { if (run?.dir) openProject(run.dir); else { show('bot'); toast('Aún no empieza: el bot lo crea cuando termine el anterior.'); } } },
      h('div', { class: 't' }, `🆕 ${run?.title || it.title}`),
      h('div', { class: 's' }, `${step} · ${when}`));
  });
}
function renderProjectList() {
  const ul = $('#projects');
  const inGuide = new Set((state.botRuns || []).filter((r) => r.guideId && r.dir && ['creating', 'analyzing'].includes(r.status)).map((r) => r.dir));
  ul.replaceChildren(...guideEntries(), ...state.projects.filter((p) => !inGuide.has(p.dir)).map((p) => {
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
// Style selects are grouped (Motion, Dibujo, 3D…) and share a visual picker with a sample of each style.
function fillStyles(sel, value) {
  sel.replaceChildren(...styleGroups().map((g) => {
    const og = h('optgroup', {}, ...Object.entries(state.info.styles).filter(([, v]) => v.group === g).map(([k, v]) => h('option', { value: k }, v.label)));
    og.label = g;
    return og;
  }));
  sel.value = state.info.styles[value] ? value : 'limpio';
}
const styleGroups = () => [...new Set(Object.values(state.info.styles).map((v) => v.group))];
let styleTarget = null, styleGroup = '';
function renderStylePicker() {
  const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const q = plain($('#style-search').value.trim());
  const all = Object.entries(state.info.styles);
  const list = all.filter(([, v]) => (!styleGroup || v.group === styleGroup) && (!q || plain(`${v.label} ${v.desc} ${v.group}`).includes(q)));
  $('#style-count').textContent = `(${list.length} de ${all.length})`;
  $('#style-groups').replaceChildren(...['', ...styleGroups()].map((g) =>
    h('button', { type: 'button', class: `chip${g === styleGroup ? ' on' : ''}`, onclick: () => { styleGroup = g; renderStylePicker(); } }, g || 'Todos')));
  $('#style-grid').replaceChildren(...list.map(([k, v]) =>
    h('button', { type: 'button', class: `style-card${styleTarget?.value === k ? ' on' : ''}`, title: v.desc, onclick: () => { styleTarget.value = k; $('#style-dialog').close(); } },
      h('span', { class: 'strip', style: `background-image:url(styles/${k}.webp)` }), h('b', {}, v.label), h('small', {}, v.desc))));
}
for (const b of $$('[data-styles]')) b.onclick = () => { styleTarget = $('#' + b.dataset.styles); styleGroup = ''; $('#style-search').value = ''; renderStylePicker(); $('#style-dialog').showModal(); $('#style-grid .on')?.scrollIntoView({ block: 'center' }); };
$('#style-search').oninput = () => renderStylePicker();
$('#style-close').onclick = () => $('#style-dialog').close();
$('#style-dialog').onclick = (e) => { if (e.target.id === 'style-dialog') e.target.close(); };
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
    if (!$('#tab-vrec').classList.contains('hidden')) loadVrec();
    renderProject(true);
    loadChat(dir);
    if (!$('#tab-publish').classList.contains('hidden')) loadPublish();
  } catch (e) { fail(e); }
}

function renderProject(reloadFrame) {
  const { meta, dir, slug } = state.current;
  $('#p-title').textContent = meta.title || slug;
  $('#p-dir').textContent = dir;
  $('#e-end-name').textContent = meta.endImage ? meta.endImage.split('/').pop() : 'sin imagen';
  // Same text the animation shows: hook, script and CTA, unless a voice-over text was saved by hand.
  const voText = [meta.hook, ...String(meta.script || '').split(/\n+/), meta.cta].map((s) => (s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).reduce((acc, p) => (acc ? acc + (/[.!?…:;]$/.test(acc) ? ' ' : '. ') + p : p), '');
  $('#vo-text').value = meta.voiceOver?.text || voText;
  state.lastCopyText = voText;
  updateVoMatch();
  $('#vo-enabled').checked = meta.voiceOver?.enabled !== false; // on by default; existing projects too
  fillVoices(meta.voiceOver).catch(() => {});
  const f = $('#edit-form');
  fillSelect($('#e-preset'), presetEntries(), meta.preset);
  fillSelect($('#e-theme'), themeEntries(), meta.theme);
  fillStyles($('#e-style'), meta.style);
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
  if (name === 'publish') loadPublish();
  if (name === 'vrec') loadVrec();
}
$$('.tabs button').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));

async function saveProject(regen) {
  const data = Object.fromEntries(new FormData($('#edit-form')));
  data.duration = Number(data.duration);
  data.elements = selectedElements('#e-elements');
  data.voiceOver = voiceFromForm();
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
// Text the screen shows (hook + script + CTA), joined the way the narration joins it.
function copyText() {
  const f = Object.fromEntries(new FormData($('#edit-form')));
  return [f.hook, ...String(f.script || '').split(/\n+/), f.cta].map((s) => (s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).reduce((acc, p) => (acc ? acc + (/[.!?…:;]$/.test(acc) ? ' ' : '. ') + p : p), '');
}
const voWords = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
// Share of words in common, in order (word-level edit distance), between the voice text and the screen text.
function voSimilarity(a, b) {
  const x = voWords(a), y = voWords(b);
  if (!x.length && !y.length) return 1;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}
function updateVoMatch() {
  const el = $('#vo-match');
  const vo = $('#vo-text').value.trim();
  if (!vo) { el.className = 'vo-match tiny ok'; el.textContent = '✔ La voz leerá el hook, el guion y el CTA tal cual.'; return; }
  const sim = voSimilarity(vo, copyText());
  if (sim >= 0.98) { el.className = 'vo-match tiny ok'; el.textContent = '✔ La voz coincide con el texto en pantalla.'; return; }
  el.className = 'vo-match tiny warn';
  el.textContent = `⚠ La voz difiere del texto en pantalla (${Math.round(sim * 100)} % igual). Pulsa ↺ Igualar al guion si deben decir lo mismo.`;
}
// While the voice text still equals the screen text, editing the hook/script/CTA keeps it in step.
for (const k of ['hook', 'script', 'cta']) {
  $('#edit-form').elements[k].addEventListener('input', () => {
    const next = copyText();
    const vo = $('#vo-text').value.trim();
    if (!vo || voSimilarity(vo, state.lastCopyText || '') >= 0.98) $('#vo-text').value = next;
    state.lastCopyText = next;
    updateVoMatch();
  });
}
$('#vo-text').addEventListener('input', updateVoMatch);
$('#vo-fill').onclick = () => {
  $('#vo-text').value = copyText();
  state.lastCopyText = $('#vo-text').value;
  updateVoMatch();
};
$('#copy-ai').onclick = async () => {
  if (!state.current) return;
  const btn = $('#copy-ai');
  const f = $('#edit-form').elements;
  btn.disabled = true;
  $('#copy-note').textContent = 'La IA está escribiendo el guion…';
  try {
    const r = await call('project:writeCopy', state.current.dir, {
      title: f.title.value, duration: Number(f.duration.value) || undefined, handle: f.handle.value,
      hook: f.hook.value, script: f.script.value, cta: f.cta.value, idea: $('#copy-idea').value,
    });
    f.hook.value = r.hook;
    f.script.value = r.script;
    f.cta.value = r.cta;
    $('#vo-text').value = r.voice;
    state.lastCopyText = r.voice;
    updateVoMatch();
    await saveProject(false);
    $('#copy-note').textContent = '✔ Guardado. La voz lee exactamente este texto; si lo cambias a mano, la voz se ajusta sola.';
  } catch (err) { $('#copy-note').textContent = ''; fail(err); } finally { btn.disabled = false; }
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
      const why = state.recommended?.get(s.id);
      out.push(h('label', { class: why != null ? 'rec' : '', title: why || '' }, cb,
        h('span', {}, why != null && '⭐ ', s.labelEs || s.name, ' ', h('span', { class: 'r' }, s.name), why && h('span', { class: 'why' }, why))));
    }
  }
  $('#pipeline').replaceChildren(...(out.length ? out : [h('p', { class: 'muted' }, 'No hay skills. Clónalas desde la vista Skills.')]));
  $('#pipe-count').textContent = `(${sel.size} elegidas)`;
}
$('#skill-filter').oninput = () => state.current && renderPipeline();
$('#skills-rec').onclick = async () => {
  if (!state.current) return;
  const btn = $('#skills-rec');
  const box = $('#skill-rec');
  btn.disabled = true;
  box.classList.remove('hidden');
  box.replaceChildren(h('span', { class: 'muted tiny' }, 'La IA está eligiendo las skills…'));
  try {
    const r = await call('project:recommendSkills', state.current.dir);
    state.skills = await call('skills:list');
    state.recommended = new Map(r.skills.map((s) => [s.id, s.why]));
    const ids = r.skills.map((s) => s.id);
    const found = ids.map(findSkill).filter(Boolean);
    const needsWork = found.some((f) => !f.s.installed);
    const apply = async (install) => {
      box.querySelectorAll('button').forEach((b) => (b.disabled = true));
      try {
        const names = await installAndUse(ids, install);
        toast(`✔ En el pipeline: ${names.join(', ')}`);
        box.querySelector('.rec-actions').replaceChildren(h('span', { class: 'done-note' }, `✓ ${install ? 'instaladas y ' : ''}marcadas en el pipeline`));
      } catch (e) { fail(e); box.querySelectorAll('button').forEach((b) => (b.disabled = false)); }
    };
    box.replaceChildren(
      ...[r.reason && h('div', { class: 'tiny' }, r.reason)].filter(Boolean),
      ...found.map((f) => {
        const [st, cls] = skillStatus(f);
        return h('div', { class: 'rec-row' }, h('span', { class: `badge ${cls}` }, st), h('b', {}, f.s.labelEs || f.s.name), h('span', { class: 'muted tiny' }, state.recommended.get(f.s.id) || ''));
      }),
      h('div', { class: 'row wrap rec-actions' },
        h('button', { class: 'primary small', onclick: () => apply(true) }, needsWork ? '⇣ Instalar y usar estas' : '✔ Usar estas en el pipeline'),
        needsWork && h('button', { class: 'ghost small', onclick: () => apply(false) }, 'Sólo marcarlas'),
        h('button', { class: 'ghost small', onclick: () => { state.recommended = null; box.classList.add('hidden'); renderPipeline(); } }, 'Descartar')));
    renderPipeline();
  } catch (err) { box.classList.add('hidden'); fail(err); } finally { btn.disabled = false; }
};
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
    ['Renderizar', async () => {
      if (!confirm(`Renderizar ahora (${quality}, ${format})?`)) return { status: 'cancelled' };
      await persistVoice(dir);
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
// The voice-over of Contenido is saved before rendering, so the render uses exactly what is on screen.
function voiceFromForm() {
  const [vp, vv] = ($('#vo-voice').value || '|').split('|');
  return { text: $('#vo-text').value.trim(), provider: vp || '', voice: vv || '', enabled: $('#vo-enabled').checked };
}
async function persistVoice(d) {
  if (d) await call('project:save', d, { voiceOver: voiceFromForm() }, false);
}
$('#r-render').onclick = async () => {
  await persistVoice(dir());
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
  state.ownSkills = await call('skills:own').catch(() => []);
  renderSkills();
}
$('#skills-search').oninput = () => renderSkills();
function renderSkills() {
  const q = $('#skills-search').value.toLowerCase();
  const list = $('#skills-list');
  const own = (state.ownSkills || []).filter((s) => !q || `${s.name} ${s.labelEs} ${s.category}`.toLowerCase().includes(q));
  const ownBox = own.length ? h('div', { class: 'repo' },
    h('div', { class: 'repo-head' }, h('b', {}, 'ReelForge · skills propias'), h('span', { class: 'badge ok' }, 'integradas')),
    ...own.map((s) => h('div', { class: 'skill-row' },
      h('span', { class: 'n' }, s.labelEs, ' ', h('span', { class: 'muted tiny' }, s.name)),
      h('span', { class: 'c' }, s.category),
      h('button', { class: 'ghost small', onclick: () => describeSkill(s) }, 'Info'),
      h('span', { class: `badge ${s.on ? 'ok' : 'no'}` }, s.state)))) : null;
  list.replaceChildren(...[ownBox].filter(Boolean), ...state.skills.map((r) => {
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
  $('#suggest-note').textContent = 'La IA está eligiendo…';
  try {
    const r = await call('project:suggest', state.current.dir);
    await openProject(state.current.dir);
    $('#suggest-note').textContent = r.reason || '';
    toast('✔ Estilo y elementos sugeridos');
  } catch (err) { $('#suggest-note').textContent = ''; fail(err); } finally { btn.disabled = false; }
};
// Redraws the reel in the chosen style from its saved scenes: no AI, and the previous animation can come back.
$('#apply-style').onclick = async () => {
  if (!state.current) return;
  const btn = $('#apply-style');
  const d = state.current.dir;
  btn.disabled = true;
  try {
    const style = $('#e-style').value;
    await saveProject(false);
    const r = await task('run:restyle', d, style);
    if (state.current?.dir === d) await openProject(d);
    toast(r?.status === 'ok' ? '✔ Estilo aplicado' : '⚠ Revisa el registro: el estilo no pasó todos los controles');
  } finally { btn.disabled = false; }
};
$('#undo-style').onclick = async () => {
  if (!state.current) return;
  try { await call('project:undoStyle', state.current.dir); loadFrame(); toast('✔ Animación anterior recuperada (púlsalo otra vez para volver)'); } catch (e) { fail(e); }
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
  } else if (a.type === 'publish') {
    card.append(h('div', { class: 'q' }, '🚀 Preparar publicación'), h('div', { class: 'muted tiny' }, 'Escribe los textos y abre la pestaña Publicar. Nada se publica hasta que lo confirmes.'),
      doneNote('preparada') || h('div', { class: 'row' }, btn('🤖 Preparar', 'primary small', async () => {
        selectTab('publish');
        await loadPublish();
        if (Array.isArray(a.networks) && a.networks.length) $$('#pub-nets input').forEach((i) => (i.checked = !i.disabled && a.networks.includes(i.value)));
        $('#pub-idea').value = a.idea || '';
        if (await preparePublish()) await finish('preparada');
      })));
  }
  return card;
}

// ── publish ──
const pub = { dir: null, data: null };
const pubNets = () => $$('#pub-nets input:checked').map((i) => i.value);
function pubPosts() {
  const posts = { ...(pub.data?.posts || {}) };
  for (const box of $$('#pub-posts [data-net]')) posts[box.dataset.net] = Object.fromEntries($$('[name]', box).map((i) => [i.name, i.value]));
  return posts;
}
async function loadPublish() {
  if (!state.current) return;
  const d = state.current.dir;
  const sameProject = pub.dir === d;
  const keep = sameProject ? pubNets() : null;
  const keepSkills = sameProject ? $$('#pub-skills input:checked').map((i) => i.value) : null;
  const video = sameProject ? $('#pub-video').value : '';
  const [data, info] = await Promise.all([call('publish:get', d), call('project:get', d)]);
  if (state.current?.dir !== d) return; // another project was opened meanwhile
  pub.dir = d; pub.data = data;
  if (!sameProject) { $('#pub-idea').value = ''; $('#pub-posts').replaceChildren(); } // never mix texts of two projects
  const vids = info.renders.filter((r) => /\.(mp4|mov|webm)$/i.test(r.name));
  fillSelect($('#pub-video'), vids.length ? vids.map((r) => [r.name, r.name]) : [['', 'Aún no hay video renderizado']], vids.some((r) => r.name === video) ? video : vids[0]?.name || '');
  $('#pub-nets').replaceChildren(...Object.entries(data.networks).map(([n, label]) => {
    const a = data.accounts[n];
    return h('label', { class: 'inline' }, h('input', { type: 'checkbox', value: n, disabled: !a.ready, checked: a.ready && (!keep || keep.includes(n)), onchange: renderPosts }), `${label} · ${a.ready ? a.name : 'sin conectar (🔗 Redes)'}`);
  }));
  $('#pub-skills').replaceChildren(...data.skills.map((s) => h('label', { class: 'inline' }, h('input', { type: 'checkbox', value: s.id, checked: keepSkills ? keepSkills.includes(s.id) : /viral-hooks|papercut-strategy/.test(s.id) }), s.labelEs || s.name)));
  renderPosts();
  $('#pub-history').replaceChildren(...(data.history.length ? data.history.map((x) => h('li', {},
    h('span', { class: 'n', title: x.error || '' }, `${{ ok: '✔', error: '✖', incierto: '⚠' }[x.status]} ${data.networks[x.network]} · ${x.video}${x.status === 'incierto' ? ' · comprueba si se publicó' : ''}`),
    h('span', { class: 'muted tiny' }, new Date(x.at).toLocaleString('es')),
    x.url && h('a', { href: x.url, target: '_blank' }, 'Ver'))) : [h('li', { class: 'muted' }, 'Nada publicado todavía.')]));
}
function renderPosts() {
  const posts = pub.data.posts = pubPosts();
  const save = () => { pub.data.posts = pubPosts(); call('publish:savePosts', pub.dir, pub.data.posts).catch(fail); };
  $('#pub-posts').replaceChildren(...pubNets().map((n) => {
    const p = posts[n] || {};
    const title = h('input', { name: 'title', maxlength: 100, onchange: save });
    const desc = h('textarea', { name: 'description', rows: 4, onchange: save });
    const tags = h('input', { name: 'hashtags', onchange: save });
    title.value = p.title || ''; desc.value = p.description || ''; tags.value = p.hashtags || '';
    return h('div', { class: 'tool', 'data-net': n }, h('b', {}, pub.data.networks[n]),
      h('label', { class: n === 'instagram' ? 'hidden' : '' }, 'Título', title), h('label', {}, 'Texto', desc), h('label', {}, 'Hashtags', tags));
  }));
}
// Everything up to the last click: final render if there is none, then the texts.
async function preparePublish() {
  const d = pub.dir;
  const btn = $('#pub-prepare');
  if (btn.disabled) return false;
  const networks = pubNets();
  if (!networks.length) { toast('Conecta una cuenta en 🔗 Redes y marca al menos una red.'); return false; }
  const req = { networks, skills: $$('#pub-skills input:checked').map((i) => i.value), idea: $('#pub-idea').value };
  btn.disabled = true;
  try {
    if (!$('#pub-video').value) {
      await persistVoice(d);
      const r = await task('run:render', d, { quality: 'delivery', format: 'mp4' });
      if (r.status !== 'ok') throw new Error('El render no terminó bien: mira el registro.');
    }
    logLine('La IA está escribiendo los textos de publicación…');
    const posts = await call('publish:write', d, req);
    if (state.current?.dir === d) {
      $('#pub-posts').replaceChildren(); // the new texts replace what was on screen
      pub.data.posts = posts;
      await loadPublish();
      toast('✔ Textos listos: revísalos y pulsa Publicar ahora');
    }
    return true;
  } catch (e) { fail(e); return false; } finally { btn.disabled = false; }
}
$('#pub-prepare').onclick = preparePublish;
$('#pub-run').onclick = async () => {
  const d = pub.dir;
  const btn = $('#pub-run');
  const networks = pubNets();
  const video = $('#pub-video').value;
  if (!video || !networks.length) return toast('Elige un video y al menos una red.');
  const posts = pubPosts();
  const opts = { privacy: $('#pub-privacy').value, fbDraft: $('#pub-fb').value === 'draft', ai: $('#pub-ai').checked, madeForKids: $('#pub-kids').checked };
  btn.disabled = true;
  try {
    const empty = networks.filter((n) => !posts[n]?.description?.trim());
    if (empty.length) throw new Error(`Falta el texto de: ${empty.map((n) => pub.data.networks[n]).join(', ')}.`);
    const c = await call('publish:check', d, { video, networks });
    if (c.problems.length) throw new Error(c.problems.join(' '));
    const how = { youtube: $('#pub-privacy').selectedOptions[0].text.toLowerCase(), instagram: 'público', facebook: opts.fbDraft ? 'borrador' : 'público' };
    const lines = networks.map((n) => `• ${pub.data.networks[n]}: ${pub.data.accounts[n].name} (${how[n]})`);
    const again = c.repeated.length ? `\n\n⚠ Este video ya se publicó (o pudo publicarse) en: ${c.repeated.map((n) => pub.data.networks[n]).join(', ')}. Saldría repetido.` : '';
    const mute = c.info.hasAudio ? '' : '\n\n⚠ Este video no tiene audio.';
    const draft = /-draft\b/.test(video) ? '\n\n⚠ Es un render en calidad borrador.' : '';
    if (!confirm(`¿Publicar "${video}" ahora?\n\n${lines.join('\n')}${mute}${draft}${again}`)) return;
    await task('run:publish', d, { video, networks, posts, opts, repeat: c.repeated.length > 0 });
    if (state.current?.dir === d) await loadPublish();
  } catch (e) { fail(e); } finally { btn.disabled = false; }
};

// ── Configuración › Redes ──
async function initSocial(acc) {
  const a = acc || await call('publish:accounts');
  $('#yt-status').textContent = a.youtube.ready ? `✔ Canal: ${a.youtube.name}` : 'Sin conectar';
  $('#yt-id').value = a.youtube.clientId;
  $('#meta-status').textContent = a.facebook.ready ? `✔ Página: ${a.facebook.name} · Instagram: ${a.instagram.ready ? a.instagram.name : 'sin cuenta profesional vinculada'}` : 'Sin conectar';
  $('#meta-page-wrap').classList.toggle('hidden', !a.pages.length);
  fillSelect($('#meta-page'), a.pages.map((p) => [p.id, `${p.name}${p.igName ? ` · @${p.igName}` : ''}`]), a.pageId);
  for (const id of ['#yt-secret', '#meta-token', '#meta-secret']) $(id).value = '';
}
const socialAction = (sel, ev, fn) => ($(sel)[ev] = async () => {
  $(sel).disabled = true;
  try { await initSocial(await fn()); } catch (e) { fail(e); } finally { $(sel).disabled = false; }
});
socialAction('#yt-connect', 'onclick', async () => { await task('publish:connectYoutube', { clientId: $('#yt-id').value, clientSecret: $('#yt-secret').value }); });
socialAction('#yt-off', 'onclick', () => call('publish:disconnect', 'youtube'));
socialAction('#meta-connect', 'onclick', () => call('publish:connectMeta', { token: $('#meta-token').value, appId: $('#meta-app').value, appSecret: $('#meta-secret').value }));
socialAction('#meta-off', 'onclick', () => call('publish:disconnect', 'meta'));
socialAction('#meta-page', 'onchange', () => call('publish:selectPage', $('#meta-page').value));

// ── bot ──
const BOT_STATUS = { creating: ['⚙ creando', 'warn'], analyzing: ['🔎 analizando', 'warn'], ready: ['✋ espera tu aprobación', 'warn'], publishing: ['⬆ publicando', 'warn'], published: ['✔ publicado', 'ok'], queued: ['📅 en cola', 'no'], scheduled: ['🗓 programado', 'no'], failed: ['✖ falló', 'no'], rejected: ['⨯ descartado', 'no'] };
async function initBot() {
  try {
    const d = await call('bot:get');
    const s = d.settings;
    $('#bot-niche').value = s.niche; $('#bot-audience').value = s.audience; $('#bot-topics').value = s.topics;
    fillSelect($('#bot-template'), [['', '(estilo por defecto)'], ...d.projects.map((p) => [p.slug, p.title || p.slug])], s.template);
    $('#bot-duration').value = s.duration; $('#bot-min').value = s.minScore; $('#bot-privacy').value = s.privacy; $('#bot-retries').value = s.retries;
    for (const n of ['youtube', 'instagram', 'facebook']) $(`#bot-net-${n}`).checked = s.networks.includes(n);
    $('#bot-approval').checked = s.approval; $('#bot-ai').checked = s.ai; $('#bot-voicestrict').checked = s.voiceStrict !== false;
    $('#bot-auto').checked = s.auto.enabled; $('#bot-every').value = s.auto.everyHours; $('#bot-max').value = s.auto.maxPerDay;
    $('#bot-next').textContent = s.auto.enabled && s.auto.nextAt ? `Próximo: ${new Date(s.auto.nextAt).toLocaleString()}` : '';
    const a = d.accounts;
    $('#bot-acc').textContent = `YouTube: ${a.youtube.ready ? `✔ ${a.youtube.name}` : 'sin conectar'} · Facebook: ${a.facebook.ready ? '✔' : 'sin conectar'} · Instagram: ${a.instagram.ready ? '✔' : 'sin conectar'} (se conectan en 🔗 Redes)`;
    const q = s.queue;
    $('#q-on').checked = q.enabled; $('#q-privacy').value = q.privacy; $('#q-hours').value = q.hours;
    $('#q-min').value = q.minHours; $('#q-max').value = q.maxHours; $('#q-drop').value = q.drop;
    fillSelect($('#q-add-sel'), d.projects.map((p) => [p.slug, p.title ? `${p.title} · ${p.slug}` : p.slug]));
    fillSelect($('#s-add-sel'), d.projects.map((p) => [p.slug, p.title ? `${p.title} · ${p.slug}` : p.slug]));
    const g = d.guide;
    state.guide = g; state.botRuns = d.runs; renderProjectList();
    $('#g-refs').value = g.refs; $('#g-style').value = g.style; $('#g-count').value = g.count; $('#g-slots').value = g.slots;
    renderBotRuns({ ...d, queue: q });
    renderWatch(d.watch);
  } catch (e) { fail(e); }
}
// The always-on switch and what the watchdog last saw.
function renderWatch(w) {
  if (!w) return;
  state.watch = w;
  const box = $('#bot-power');
  box.classList.toggle('on', w.active); box.classList.toggle('off', !w.active);
  $('#bot-power-title').textContent = w.active ? 'Bot activo · vigilando' : 'Bot en pausa';
  $('#bot-active').textContent = w.active ? '⏸ Pausar bot' : '⏻ Activar bot';
  const hm = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  const next = w.next ? `Próxima publicación: ${new Date(w.next.at).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · «${w.next.title}»` : 'No hay publicaciones programadas.';
  $('#bot-watch').textContent = w.active
    ? [w.lastTickAt && `Último latido ${hm(w.lastTickAt)}`, w.lastWatchAt && `vigilante ${hm(w.lastWatchAt)}`, w.awake && 'Windows no lo suspende', next, w.note].filter(Boolean).join(' · ')
    : 'No crea ni publica nada mientras esté en pausa. Actívalo y, con la app abierta, trabaja y publica solo.';
}
$('#bot-active').onclick = async () => {
  try { renderWatch(await call('bot:active', !state.watch?.active)); toast(state.watch.active ? '✔ Bot activo: publicará solo mientras la app esté abierta' : '⏸ Bot en pausa'); } catch (e) { fail(e); }
};

// ── AI guide ──
const GUIDE_STATUS = { proposed: ['💡 propuesta', 'no'], todo: ['⏳ en espera de crear', 'warn'], building: ['⚙ creando', 'warn'], scheduled: ['🗓 programado', 'ok'], queued: ['📥 en la cola', 'ok'], published: ['✔ publicado', 'ok'], failed: ['✖ falló', 'no'] };
const guideSel = new Set();
function guideForm() {
  return { refs: $('#g-refs').value, style: $('#g-style').value, count: Number($('#g-count').value), slots: $('#g-slots').value };
}
// datetime-local wants local time without zone
const localInput = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16); };
function renderGuide(g) {
  if (!g) return;
  const finished = ['scheduled', 'queued', 'published'];
  const open = g.plan.filter((x) => !finished.includes(x.status));
  const done = g.plan.filter((x) => finished.includes(x.status));
  const active = g.plan.filter((x) => ['todo', 'building'].includes(x.status)).length;
  $('#g-badge').textContent = g.note && active ? '⏸ esperando voz' : active ? `⚙ ${active} en producción` : done.length ? `📥 ${done.length} en cola o programado(s)` : g.plan.length ? `💡 ${g.plan.length} propuesta(s)` : 'sin plan';
  $('#g-badge').className = `badge ${active ? 'warn' : done.length ? 'ok' : 'no'}`;
  $('#g-analysis').textContent = [g.note ? `⏸ ${g.note}` : '', g.analysis ? `📊 ${g.analysis}` : ''].filter(Boolean).join('\n');
  for (const id of [...guideSel]) if (!g.plan.some((x) => x.id === id && ['proposed', 'failed'].includes(x.status))) guideSel.delete(id);
  const edit = (it, key) => async (e) => { try { await call('bot:guide:item', it.id, { [key]: key === 'at' ? (e.target.value ? new Date(e.target.value).toISOString() : '') : e.target.value }); } catch (err) { fail(err); } };
  const item = (it) => {
    const [word, cls] = GUIDE_STATUS[it.status] || [it.status, 'no'];
    const editable = ['proposed', 'failed'].includes(it.status);
    const run = it.runId ? it.runId : '';
    return h('div', { class: `guide-item ${it.status}` },
      h('div', { class: 'row between', style: 'gap:8px;align-items:flex-start' },
        h('label', { class: 'row', style: 'gap:8px;align-items:flex-start;flex:1;cursor:pointer' },
          editable ? h('input', { type: 'checkbox', style: 'width:auto;margin-top:4px', checked: guideSel.has(it.id), onchange: (e) => { e.target.checked ? guideSel.add(it.id) : guideSel.delete(it.id); } }) : null,
          h('div', { style: 'flex:1' }, h('b', {}, it.title || it.topic), ' ', h('span', { class: `badge ${cls}` }, word),
            h('div', { class: 'tiny' }, `🎣 "${it.hook}"`, it.hookFormula ? h('span', { class: 'muted' }, ` · ${it.hookFormula}`) : null))),
        h('div', { class: 'row', style: 'gap:4px' },
          editable ? h('button', { class: 'ghost small', onclick: async () => { try { await call('bot:guide:accept', [it.id]); toast('✔ En producción: al terminar entra en la cola'); } catch (e) { fail(e); } } }, '📅 Crear') : null,
          it.status !== 'building' ? h('button', { class: 'ghost small danger', onclick: async () => { try { await call('bot:guide:remove', it.id); } catch (e) { fail(e); } } }, 'Quitar') : null)),
      h('div', { class: 'tiny muted', style: 'margin:4px 0 0 26px' },
        it.topic && it.topic !== it.title ? h('div', {}, `🧪 ${it.topic}`) : null,
        it.angle ? h('div', {}, `🎨 ${it.angle}`) : null,
        it.why ? h('div', {}, `📈 ${it.why}`) : null),
      h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;margin:6px 0 0 26px;align-items:center' },
        it.status === 'scheduled'
          ? h('input', { type: 'datetime-local', value: localInput(it.at), disabled: true, style: 'width:auto' })
          : h('span', { class: 'tiny muted' }, it.status === 'published' ? `✔ subido ${new Date(it.at).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '📥 la cola sincronizada elige la hora (cuando el anterior pase su pico, en la franja que mejor funcionó)'),
        h('input', { placeholder: 'Fuente fiable (verifícala): revista, autores, año, DOI', value: it.reference, disabled: !editable, onchange: edit(it, 'reference'), style: 'flex:1;min-width:260px' })),
      it.error ? h('div', { class: 'tiny', style: 'color:#ff8080;margin:4px 0 0 26px' }, it.error) : null,
      run && it.status === 'building' ? h('div', { class: 'tiny muted', style: 'margin:4px 0 0 26px' }, 'Mira el avance en el registro de abajo.') : null);
  };
  $('#g-plan').replaceChildren(...(g.plan.length ? [...open, ...done].map(item)
    : [h('p', { class: 'muted tiny' }, 'Sin propuestas. Pulsa “✨ Generar con IA”.')]));
}
$('#g-generate').onclick = async () => {
  try { await call('bot:save', botForm()); } catch (e) { return fail(e); }
  $('#g-generate').disabled = true;
  try { await task('bot:guide:generate', guideForm()); } finally { $('#g-generate').disabled = false; initBot(); }
};
$('#g-accept').onclick = async () => {
  try {
    if (!guideSel.size) throw new Error('Marca las propuestas que quieres crear.');
    await call('bot:guide:save', guideForm());
    const n = await call('bot:guide:accept', [...guideSel]);
    guideSel.clear();
    toast(`✔ ${n} reel(s) en producción: el bot los crea uno por uno y los programa.`);
  } catch (e) { fail(e); }
};
$('#g-clear').onclick = async () => { try { await call('bot:guide:clear'); } catch (e) { fail(e); } };
for (const id of ['#g-refs', '#g-style', '#g-count', '#g-slots']) $(id).addEventListener('change', () => call('bot:guide:save', guideForm()).catch(fail));
function botForm() {
  return {
    niche: $('#bot-niche').value, audience: $('#bot-audience').value, topics: $('#bot-topics').value, template: $('#bot-template').value,
    duration: Number($('#bot-duration').value), minScore: Number($('#bot-min').value), privacy: $('#bot-privacy').value, retries: Number($('#bot-retries').value),
    networks: ['youtube', 'instagram', 'facebook'].filter((n) => $(`#bot-net-${n}`).checked),
    approval: $('#bot-approval').checked, ai: $('#bot-ai').checked, voiceStrict: $('#bot-voicestrict').checked,
    auto: { enabled: $('#bot-auto').checked, everyHours: Number($('#bot-every').value), maxPerDay: Number($('#bot-max').value) },
  };
}
function renderQueue(runs, q) {
  if (!q) return;
  const list = runs.filter((r) => r.queued).sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0));
  $('#q-badge').textContent = q.enabled ? '▶ activa' : '⏸ en pausa';
  $('#q-badge').className = `badge ${q.enabled ? 'ok' : 'no'}`;
  $('#q-note').textContent = q.note ? `🤖 ${q.note}` : '';
  const perHour = (r) => {
    const hs = (r.history || []).slice(-2);
    return hs.length === 2 && hs[1].t > hs[0].t ? Math.round(((hs[1].v - hs[0].v) / ((hs[1].t - hs[0].t) / 3600e3)) * 10) / 10 : null;
  };
  $('#q-list').replaceChildren(...(list.length ? list.map((r, i) => {
    const [word, cls] = BOT_STATUS[r.status] || [r.status, 'no'];
    const st = r.stats?.youtube; const ev = r.evaluation; const ph = perHour(r);
    const yt = r.youtubeId ? `https://youtu.be/${r.youtubeId}` : '';
    return h('div', { class: 'row between', style: 'padding:8px 0;border-top:1px solid #2a2d33;gap:8px;align-items:flex-start' },
      h('div', { style: 'flex:1' },
        h('b', {}, `${i + 1}. ${r.title}`), ' ', h('span', { class: `badge ${ev ? 'ok' : cls}` }, ev ? '✔ evaluado' : word),
        r.privacyNow && r.privacyNow !== 'public' && r.status === 'published' ? h('span', { class: 'badge warn', style: 'margin-left:6px' }, r.privacyNow === 'private' ? '🔒 privado' : 'oculto') : null,
        st ? h('div', { class: 'tiny' }, `👁 ${st.views} · 👍 ${st.likes} · 💬 ${st.comments}${ph != null && !ev ? ` · ${ph} vistas/h ahora` : ''}${r.publishedAt ? ` · subido ${new Date(r.publishedAt).toLocaleString()}` : ''}`) : null,
        ev ? h('div', { class: 'tiny muted' }, `${ev.views} vistas en ${ev.hours} h · ${ev.perHour}/h · pico ${ev.peakPerHour}/h · interacción ${ev.engagement} % · ${ev.verdict}`) : null,
        r.error ? h('div', { class: 'tiny', style: 'color:#ff8080' }, r.error) : null),
      h('div', { class: 'row', style: 'gap:4px' },
        r.status === 'queued' ? h('button', { class: 'ghost small', title: 'Subir', onclick: () => call('bot:queue:move', r.id, -1) }, '↑') : null,
        r.status === 'queued' ? h('button', { class: 'ghost small', title: 'Bajar', onclick: () => call('bot:queue:move', r.id, 1) }, '↓') : null,
        r.status === 'queued' ? h('button', { class: 'ghost small', onclick: async () => { try { await task('bot:queue:now', r.id); } catch (e) { fail(e); } } }, '⬆ Publicar ya') : null,
        r.status === 'queued' ? h('button', { class: 'ghost small danger', onclick: () => call('bot:queue:remove', r.id) }, 'Quitar') : null,
        yt ? h('button', { class: 'ghost small', onclick: () => window.open(yt) }, 'Ver') : null));
  }) : [h('p', { class: 'muted tiny' }, 'La cola está vacía: agrega proyectos con video renderizado.')]));
}
function renderScheduled(runs) {
  const list = runs.filter((r) => r.scheduled).sort((a, b) => Date.parse(a.scheduleAt) - Date.parse(b.scheduleAt));
  const when = (iso) => new Date(iso).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  $('#s-list').replaceChildren(...(list.length ? list.map((r) => {
    const [word, cls] = BOT_STATUS[r.status] || [r.status, 'no'];
    const st = r.stats?.youtube;
    const yt = r.youtubeId ? `https://youtu.be/${r.youtubeId}` : '';
    return h('div', { class: 'row between', style: 'padding:8px 0;border-top:1px solid #2a2d33;gap:8px;align-items:flex-start' },
      h('div', { style: 'flex:1' },
        h('b', {}, `${when(r.scheduleAt)} · ${r.title}`), ' ', h('span', { class: `badge ${cls}` }, word),
        st ? h('div', { class: 'tiny' }, `👁 ${st.views} · 👍 ${st.likes} · 💬 ${st.comments}${r.publishedAt ? ` · subido ${new Date(r.publishedAt).toLocaleString()}` : ''}`) : null,
        r.error ? h('div', { class: 'tiny', style: 'color:#ff8080' }, r.error) : null),
      h('div', { class: 'row', style: 'gap:4px' },
        r.status === 'scheduled' ? h('button', { class: 'ghost small', onclick: async () => { try { await task('bot:queue:now', r.id); } catch (e) { fail(e); } } }, '⬆ Publicar ya') : null,
        r.status === 'scheduled' ? h('button', { class: 'ghost small danger', onclick: () => call('bot:schedule:remove', r.id) }, 'Cancelar') : null,
        yt ? h('button', { class: 'ghost small', onclick: () => window.open(yt) }, 'Ver') : null));
  }) : [h('p', { class: 'muted tiny' }, 'No hay videos programados.')]));
}
$('#s-add').onclick = async () => {
  try {
    if (!$('#s-at').value) throw new Error('Elige fecha y hora.');
    const n = await call('bot:schedule:add', [{ slug: $('#s-add-sel').value, at: new Date($('#s-at').value).toISOString() }]);
    toast(n ? '✔ Programado' : 'Ese video ya está en la cola o programado'); initBot();
  } catch (e) { fail(e); }
};
function queueForm() {
  return { queue: { enabled: $('#q-on').checked, privacy: $('#q-privacy').value, hours: $('#q-hours').value,
    minHours: Number($('#q-min').value), maxHours: Number($('#q-max').value), drop: Number($('#q-drop').value) } };
}
$('#q-save').onclick = async () => { try { await call('bot:save', queueForm()); toast('✔ Cola guardada'); await call('bot:queue:check'); initBot(); } catch (e) { fail(e); } };
$('#q-check').onclick = async () => { try { await call('bot:queue:check'); initBot(); } catch (e) { fail(e); } };
$('#q-add').onclick = async () => { try { const n = await call('bot:queue:add', [{ slug: $('#q-add-sel').value }]); toast(n ? '✔ Agregado a la cola' : 'Ya estaba en la cola'); initBot(); } catch (e) { fail(e); } };
function renderBotRuns({ runs, busy, queue, guide }) {
  renderGuide(guide);
  renderQueue(runs, queue);
  renderScheduled(runs);
  runs = runs.filter((r) => !r.queued && !r.scheduled);
  $('#bot-busy').textContent = busy ? '⚙ trabajando…' : 'en espera';
  $('#bot-busy').className = `badge ${busy ? 'warn' : 'no'}`;
  $('#bot-run').disabled = !!busy;
  $('#bot-count').textContent = runs.length ? `${runs.length} en total · ${runs.filter((r) => r.status === 'published').length} publicados` : '';
  $('#bot-runs').replaceChildren(...(runs.length ? runs.slice(0, 40).map((r) => {
    const [word, cls] = BOT_STATUS[r.status] || [r.status, 'no'];
    const slug = r.dir ? r.dir.split(/[\\/]/).pop() : '';
    const yt = (r.results || []).find((x) => x.network === 'youtube' && x.url);
    const st = r.stats?.youtube;
    const bad = (r.checks || []).filter((c) => !c.ok);
    return h('div', { class: 'card', style: 'margin-top:10px' },
      h('div', { class: 'row between' },
        h('div', {}, h('b', {}, r.title || r.topic || 'Idea en camino…'), ' ', h('span', { class: `badge ${cls}` }, word), r.score != null ? h('span', { class: `badge ${r.score >= 70 ? 'ok' : 'warn'}`, style: 'margin-left:6px' }, `${r.score}/100`) : null),
        h('span', { class: 'tiny muted' }, new Date(r.at).toLocaleString())),
      r.hook ? h('p', { class: 'tiny' }, `Hook: ${r.hook}`) : null,
      r.reference ? h('p', { class: 'tiny muted' }, `Fuente: ${r.reference}`) : null,
      r.step && ['creating', 'analyzing', 'publishing'].includes(r.status) ? h('p', { class: 'tiny muted' }, `Paso: ${r.step}`) : null,
      r.error ? h('p', { class: 'tiny', style: 'color:#ff8080' }, r.error) : null,
      bad.length ? h('p', { class: 'tiny muted' }, `A mejorar: ${bad.map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ''}`).join(' · ')}`) : null,
      st ? h('p', { class: 'tiny' }, `👁 ${st.views} · 👍 ${st.likes} · 💬 ${st.comments}`) : null,
      slug && r.video ? h('video', { src: `rf://app/proj/${encodeURIComponent(slug)}/renders/${encodeURIComponent(r.video)}`, controls: true, preload: 'none', style: 'max-height:360px;border-radius:10px;margin-top:6px' }) : null,
      h('div', { class: 'row', style: 'margin-top:6px;gap:6px' },
        r.status === 'ready' ? h('button', { class: 'primary small', onclick: async () => { await task('bot:approve', r.id); } }, '⬆ Publicar') : null,
        r.status === 'ready' ? h('button', { class: 'ghost small', onclick: async () => { await call('bot:reject', r.id); } }, 'Descartar') : null,
        r.dir && ['ready', 'failed', 'rejected'].includes(r.status) ? h('button', { class: 'ghost small', title: 'Rehace la animación con el motor y la potencia de 🧠 IA (mismo texto y voz). Queda como borrador.', onclick: () => task('bot:remake', r.id) }, '🎬 Rehacer animación') : null,
        r.dir ? h('button', { class: 'ghost small', onclick: () => openProject(r.dir) }, 'Abrir proyecto') : null,
        yt ? h('button', { class: 'ghost small', onclick: () => window.open(yt.url) }, 'Ver en YouTube') : null));
  }) : [h('p', { class: 'muted tiny' }, 'Aún no hay videos. Escribe de qué trata el canal y pulsa “Crear un Short ahora”.')]));
}
window.rf.onBot?.((d) => {
  // The column of reels: guide items in production, and the projects the bot just created.
  const dirs = new Set(state.projects.map((p) => p.dir));
  state.guide = d.guide; state.botRuns = d.runs;
  if (d.runs.some((r) => r.dir && !dirs.has(r.dir))) loadProjects(); else renderProjectList();
  if (!$('#view-bot').classList.contains('hidden')) renderBotRuns(d);
  if (d.watch) renderWatch(d.watch);
});
$('#bot-save').onclick = async () => { try { await call('bot:save', botForm()); toast('✔ Bot guardado'); initBot(); } catch (e) { fail(e); } };
$('#bot-run').onclick = async () => { try { await call('bot:save', botForm()); task('bot:run', {}); } catch (e) { fail(e); } };
$('#bot-draft').onclick = async () => { try { await call('bot:save', botForm()); task('bot:run', { draft: true }); } catch (e) { fail(e); } };
$('#bot-stats').onclick = async () => { await task('bot:stats'); initBot(); };

// ── boot ──
(async () => {
  try {
    state.info = await call('app:info');
    call('bot:get').then((d) => { state.guide = d.guide; state.botRuns = d.runs; renderProjectList(); }).catch(() => {});
    fillSelect($('#new-preset'), presetEntries(), 'reels');
    fillSelect($('#new-theme'), themeEntries(), 'noche');
    fillStyles($('#new-style'), 'limpio');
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
  if (!state.voiceList) state.voiceList = await call('voice:list').catch(() => ({ groups: [] }));
  const rows = cfg.providers.length ? cfg.providers : [];
  $('#voice-rows').replaceChildren(...rows.map(voiceRow));
  if (!rows.length) $('#voice-rows').replaceChildren(h('p', { class: 'muted' }, 'Aún no hay voces. Agrega una API para narrar.'));
}
// Voice dropdown for one provider: only the Spanish voices (female / male) that voice:list returns.
function fillVoiceOptions(provider, voiceSel, current) {
  const g = (state.voiceList?.groups || []).find((x) => x.provider === provider);
  const list = g?.voices || [];
  const opts = list.map((v) => h('option', { value: v.id }, v.name));
  if (current && !list.some((v) => v.id === current)) opts.unshift(h('option', { value: current }, `${current} (no encontrada: elige otra)`));
  voiceSel.replaceChildren(...opts);
  voiceSel.value = current && list.some((v) => v.id === current) ? current : (current || list[0]?.id || '');
}
function voiceRow(p) {
  const sel = h('select', {}, ...voiceCatalog.map((c) => h('option', { value: c.id }, c.label)));
  sel.value = p.provider;
  const key = h('input', { type: 'password', placeholder: p.hasKey ? p.apiKey : 'API key', title: VOICE_KEY_NOTE, 'data-k': 'apiKey' });
  const voice = h('select', { 'data-k': 'voice' });
  fillVoiceOptions(p.provider, voice, p.voice || '');
  sel.onchange = () => fillVoiceOptions(sel.value, voice, voiceCatalog.find((c) => c.id === sel.value)?.defaultVoice || '');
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

// Text generation engine: Claude Code or an OpenAI-compatible server (FreeLLMAPI, your own server).
let llmCfg = null;
const DIRECT_HELP = {
  anthropic: 'Se paga por uso en platform.claude.com. La suscripción de Claude no incluye la clave API: si tienes suscripción, elige «Claude Code». La clave viaja sólo a Anthropic y se guarda en llm.json.',
  chatgpt: 'Se paga por uso en platform.openai.com. ChatGPT Plus no incluye la clave API. La clave viaja sólo a OpenAI y se guarda en llm.json. El chat del proyecto sigue usando Claude Code.',
};
// Shows only the fields of the chosen engine.
function renderLlmEngine() {
  const id = $('#llm-provider').value, info = llmCfg.directInfo[id];
  $('#llm-server').classList.toggle('hidden', id !== 'openai');
  $('#llm-max').classList.toggle('hidden', id !== 'openai');
  $('#llm-agent').classList.toggle('hidden', id !== 'openai');
  $('#llm-direct').classList.toggle('hidden', !info);
  if (!info) return;
  const row = llmCfg.direct[id];
  $('#llm-direct-title').textContent = `Conectar ${info.label}`;
  $('#llm-direct-help').textContent = DIRECT_HELP[id];
  $('#llm-direct-key').value = '';
  $('#llm-direct-key').placeholder = row.hasKey ? `Guardada (${row.apiKey}) · escribe para cambiarla` : info.hint;
  const opts = info.models.slice();
  if (row.model && !opts.some(([m]) => m === row.model)) opts.unshift([row.model, row.model]);
  fillSelect($('#llm-direct-model'), opts.length ? opts : [['', 'Toca «Conectar» para ver tus modelos']], row.model);
}
async function initLlm() {
  const cfg = await call('llm:get');
  fillSelect($('#llm-provider'), Object.entries(cfg.providers).map(([k, v]) => [k, v.label]), cfg.provider);
  llmCfg = cfg;
  $('#llm-url').value = cfg.baseUrl;
  $('#llm-key').value = '';
  $('#llm-key').placeholder = cfg.hasKey ? `Guardada (${cfg.apiKey}) · escribe para cambiarla` : 'freellmapi-… (vacío = sin clave)';
  $('#llm-model').value = cfg.model;
  fillSelect($('#llm-engine'), Object.entries(cfg.engines), cfg.engine);
  fillSelect($('#llm-power'), Object.entries(cfg.powers), cfg.power);
  $('#llm-closer').value = cfg.closer;
  $('#llm-budget').value = cfg.budget;
  $('#llm-fusion').checked = cfg.fusion;
  $('#llm-note').textContent = `Motor actual: ${cfg.providers[cfg.provider].label}${cfg.direct[cfg.provider] ? ` · ${cfg.direct[cfg.provider].model}` : ''}.`;
  renderLlmEngine();
  renderFl();
  const cc = await call('llm:claude').catch(() => null);
  if (cc) {
    $('#llm-claude-note').textContent = !cc.installed
      ? 'Claude Code no está instalado en este equipo. Instálalo para usar este motor.'
      : cc.loggedIn
        ? `Claude Code: sesión iniciada${cc.method ? ` (${cc.method})` : ''}. No necesita nada más aquí.`
        : 'Claude Code: sin sesión. Abre una terminal, ejecuta `claude` y sigue el inicio de sesión; después vuelve aquí.';
  }
}
const llmSettings = () => ({ baseUrl: $('#llm-url').value, apiKey: $('#llm-key').value, model: $('#llm-model').value,
  engine: $('#llm-engine').value, power: $('#llm-power').value, closer: $('#llm-closer').value, budget: $('#llm-budget').value, fusion: $('#llm-fusion').checked });
$('#llm-save').onclick = async () => {
  try {
    const id = $('#llm-provider').value;
    const direct = llmCfg.directInfo[id] ? { [id]: { apiKey: $('#llm-direct-key').value, model: $('#llm-direct-model').value } } : {};
    await call('llm:save', { ...llmSettings(), provider: id, direct });
    await initLlm();
    $('#llm-note').textContent = '✔ Configuración de IA guardada.';
  } catch (e) { $('#llm-note').textContent = `✖ ${e.message}`; }
};
$('#llm-provider').onchange = renderLlmEngine;
$('#llm-direct-get').onclick = () => call('llm:direct-key-page', $('#llm-provider').value);
// Checks the key with the service, saves it and makes it the engine in use.
$('#llm-direct-go').onclick = async () => {
  const id = $('#llm-provider').value, apiKey = $('#llm-direct-key').value, info = llmCfg.directInfo[id];
  $('#llm-note').textContent = `Conectando con ${info.label}…`;
  try {
    const models = await call('llm:direct-models', id, apiKey);
    const keep = llmCfg.direct[id].model;
    info.models = models;
    await call('llm:save', { ...llmSettings(), provider: id, direct: { [id]: { apiKey, model: models.some(([m]) => m === keep) ? keep : models[0][0] } } });
    await initLlm();
    fillSelect($('#llm-direct-model'), models, llmCfg.direct[id].model);
    $('#llm-note').textContent = `✔ ${info.label} conectado. Ya es el motor de tus textos y reels.`;
  } catch (e) { $('#llm-note').textContent = `✖ ${e.message}`; }
};
$('#llm-max').onclick = async () => {
  $('#llm-note').textContent = '⚡ Buscando los modelos más fuertes disponibles…';
  try {
    const r = await call('llm:max');
    await initLlm();
    $('#llm-note').textContent = `✔ Máxima potencia: agente Claude · Opus (fusion) y ${r.model} · escenas · ${r.budget} s de espera.${r.restarted ? ' FreeLLMAPI se reinició con la nueva espera.' : ''}`;
  } catch (e) { $('#llm-note').textContent = `✖ ${e.message}`; }
};
async function renderFl() {
  const st = await call('fl:status').catch(() => null);
  if (!st) return;
  const hasModels = st.models > 0;
  const steps = [
    [st.installed, st.installed ? 'Instalado' : 'Sin instalar'],
    [st.running, st.running ? `Servidor encendido · puerto ${st.port}` : 'Servidor apagado'],
    [st.linked, st.linked ? 'Conectado con ReelForge' : 'Sin conectar con ReelForge'],
    [hasModels, st.models == null ? 'Proveedores: enciéndelo y conéctalo para revisar' : hasModels ? `Proveedores listos · ${st.models} modelos` : 'Faltan claves de proveedores (0 modelos)'],
  ];
  // The first missing step is the one to act on.
  const firstTodo = steps.findIndex(([ok]) => !ok);
  $('#fl-steps').replaceChildren(...steps.map(([ok, label], i) => {
    const li = document.createElement('li');
    li.className = ok ? 'ok' : i === firstTodo ? 'todo' : '';
    li.textContent = `${ok ? '✔' : i === firstTodo ? '➜' : '○'} ${label}`;
    return li;
  }));
  const ready = st.installed && st.running && st.linked && hasModels;
  $('#fl-status').textContent = ready ? `🟢 Listo: ReelForge trabaja con FreeLLMAPI en ${st.baseUrl}` : `${st.running ? '🟢 Encendido' : '⚪ Apagado'} · ${st.baseUrl}`;
  $('#fl-setup').textContent = ready ? '🔄 Volver a configurar' : st.installed ? '⚡ Dejar listo FreeLLMAPI' : '⚡ Instalar y dejar listo FreeLLMAPI';
  $('#fl-setup').className = ready || (st.linked && st.running && !hasModels) ? 'ghost' : 'primary';
  // Once linked, adding provider keys is the step that matters: make it the main button.
  $('#fl-keys').className = st.linked && st.running && !hasModels ? 'primary' : 'ghost';
  $('#fl-keys').disabled = !st.installed;
  $('#fl-start').disabled = !st.installed || st.running;
  $('#fl-start').hidden = st.running;
  $('#fl-test').disabled = !st.linked;
}
const flTask = async (ch) => {
  $('#fl-status').textContent = 'Trabajando… (mira el registro de abajo)';
  $('#fl-note').textContent = '';
  const id = await call(ch);
  state.taskEnd[id] = () => initLlm();
};
$('#fl-setup').onclick = () => flTask('fl:setup');
$('#fl-start').onclick = () => flTask('fl:start');
$('#fl-keys').onclick = async () => {
  const st = await call('fl:status').catch(() => null);
  if (st && !st.running) { $('#fl-note').textContent = '▶ Encendiendo FreeLLMAPI para abrir su panel…'; await call('fl:test').catch(() => {}); }
  call('fl:dashboard');
  $('#fl-note').textContent = '🔑 En el panel ve a «Keys» y pega una clave gratis (Groq: console.groq.com/keys · Google: aistudio.google.com/apikey). Luego vuelve y pulsa «🔌 Probar conexión».';
};
$('#fl-test').onclick = async () => {
  $('#fl-note').textContent = '🔌 Probando…';
  const r = await call('fl:test').catch((e) => ({ ok: false, detail: e.message }));
  $('#fl-note').textContent = r.ok ? `✔ ${r.detail}` : `✖ ${r.detail}`;
  renderFl();
};
function renderPhone(st) {
  const addr = (st.addresses || []).map((a) => `http://${a.address}:${st.port}/v1`);
  $('#phone-status').textContent = st.running
    ? `🟢 Relevo encendido · ${addr[0] || 'sin Wi-Fi detectada'}${st.paired ? ' · celular emparejado ✔' : ''}`
    : '⚪ Apagado (los celulares emparejados no podrán usar esta PC).';
  $('#phone-stop').disabled = !st.running;
  $('#web-ip').textContent = st.addresses?.[0]?.address || '127.0.0.1';
  $('#phone-addr').textContent = addr.join('  ·  ') || 'No se detectó una red Wi-Fi o Ethernet.';
}
let phoneTimer = null;
$('#phone-pair').onclick = async () => {
  $('#phone-status').textContent = 'Abriendo el relevo…';
  try {
    const st = await call('phone:pair');
    renderPhone(st);
    $('#phone-qr').src = st.qr;
    $('#phone-code').textContent = st.code.replace(/(\d{3})(\d{3})/, '$1 $2');
    $('#phone-box').classList.remove('hidden');
    clearInterval(phoneTimer);
    phoneTimer = setInterval(async () => {
      const s = await call('phone:status').catch(() => null);
      if (!s) return;
      renderPhone(s);
      const left = Math.max(0, Math.round((st.until - Date.now()) / 1000));
      if (s.paired && s.paired > Date.now() - 15000 && !s.code) { $('#phone-box').classList.add('hidden'); $('#phone-status').textContent = '✔ Celular emparejado. Ya puede crear reels con el FreeLLMAPI de esta PC.'; clearInterval(phoneTimer); return; }
      $('#phone-until').textContent = s.code ? `Vence en ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Código vencido o usado. Toca «📱 Conectar celular» para otro.';
      if (!s.code) { $('#phone-code').textContent = '······'; clearInterval(phoneTimer); }
    }, 2000);
  } catch (e) { $('#phone-status').textContent = `✖ ${e.message}`; }
};
$('#web-ip-copy').onclick = async () => { try { await call('phone:copy-ip', $('#web-ip').textContent); toast('IP copiada.'); } catch (e) { fail(e); } };
$('#web-key-copy').onclick = async () => { try { renderPhone(await call('phone:copy-key')); toast('Clave copiada. Pégala en la página web y no la compartas.'); } catch (e) { fail(e); } };
$('#phone-stop').onclick = async () => { clearInterval(phoneTimer); $('#phone-box').classList.add('hidden'); renderPhone(await call('phone:stop')); };
call('phone:status').then(renderPhone).catch(() => {});
$('#llm-test').onclick = async () => {
  $('#llm-note').textContent = 'Probando…';
  const r = await call('llm:test');
  $('#llm-note').textContent = r.ok ? `✔ ${r.detail}` : `✖ ${r.detail}`;
};

// ── video largo ──
const lg = { id: null, state: null };
async function initLong(pick) {
  const list = await call('long:list');
  lg.id = pick || (list.some((p) => p.id === lg.id) ? lg.id : list[0]?.id || null);
  $('#lg-pick').replaceChildren(h('option', { value: '' }, list.length ? '— proyectos —' : 'Sin videos largos aún'), ...list.map((p) => h('option', { value: p.id }, `${p.done ? '✔ ' : ''}${p.title}`)));
  $('#lg-pick').value = lg.id || '';
  lg.state = lg.id ? await call('long:get', lg.id) : null;
  const st = lg.state;
  if (!$('#lg-look').options.length || (st?.looks && $('#lg-look').options.length !== Object.keys(st.looks).length)) {
    const looks = st?.looks || { pizarra: 'Pizarra (oscuro, cuadrícula)', plano: 'Plano técnico (azul)', noche: 'Noche (espacio, tecnología)', papel: 'Papel (claro)' };
    $('#lg-look').replaceChildren(...Object.entries(looks).map(([k, v]) => h('option', { value: k }, v)));
  }
  if (!$('#lg-anim').options.length) { fillStyles($('#lg-anim'), 'limpio'); renderElementChecks('#lg-elements', []); }
  if (st) { fillStyles($('#lg-anim'), st.guion.anim); renderElementChecks('#lg-elements', st.guion.elements); }
  $('#lg-edit-card').classList.toggle('hidden', !st);
  $('#lg-voice-card').classList.toggle('hidden', !st);
  $('#lg-out-card').classList.toggle('hidden', !st?.video);
  if (!st) { if (!lgc.loaded) initLongChat(null); return; }
  const g = st.guion;
  $('#lg-title').value = g.title; $('#lg-thumbtxt').value = g.thumb;
  $('#lg-json').value = JSON.stringify({ hook: g.hook, look: g.look, channel: g.channel, tags: g.tags, refs: g.refs, chapters: g.chapters }, null, 2);
  renderLongLint(st.lint);
  initLongVoice();
  initLongEdit();
  if (!lgc.loaded) initLongChat(lg.id);
  for (const b of ['#lg-save', '#lg-verify', '#lg-build', '#lg-publish']) $(b).disabled = st.busy;
  if (st.video) {
    if ($('#lg-video').dataset.src !== st.video) { $('#lg-video').src = st.video; $('#lg-video').dataset.src = st.video; }
    $('#lg-thumb').src = st.thumb || '';
    $('#lg-desc').value = st.description;
    $('#lg-qa').replaceChildren(...(st.qa?.checks || []).map((c) => h('li', { class: c.ok ? 'ok' : 'err' }, `${c.ok ? '✔' : '⚠'} ${c.label}${c.detail ? ` · ${c.detail}` : ''}`)));
    const pub = st.published[0];
    $('#lg-pub').replaceChildren(pub ? h('a', { href: pub.url, target: '_blank' }, `Subido (${pub.privacy}): ${pub.url}`) : '');
    $('#lg-publish').disabled = st.busy || !!pub;
  }
}
// 💬 chat por capas
const LG_LAYERS = [['idea', 'Idea'], ['indice', 'Índice'], ['fuentes', 'Fuentes'], ['capitulos', 'Capítulos'], ['estilo', 'Estilo'], ['video', 'Video']];
const lgc = { id: null, chat: { layer: 'idea', messages: [] }, loaded: false, busy: false, live: null };
async function initLongChat(id) {
  lgc.id = id || null; lgc.loaded = true;
  lgc.chat = await call('long:chatGet', lgc.id).catch(() => ({ layer: 'idea', messages: [] }));
  renderLongChat();
}
function renderLongChat() {
  const at = LG_LAYERS.findIndex((l) => l[0] === lgc.chat.layer);
  $('#lg-layers').replaceChildren(...LG_LAYERS.map(([, n], i) => h('span', { class: 'badge', style: i === at ? 'background:var(--accent);color:#fff' : i < at ? 'opacity:.85' : 'opacity:.45' }, `${i < at ? '✔' : i + 1} ${n}`)));
  $('#lg-chat-who').textContent = lgc.id ? `Proyecto: ${lg.state?.guion?.title || lgc.id}`.slice(0, 60) : 'Video nuevo';
  const msgs = lgc.chat.messages.map((m) => h('div', { class: `msg ${m.role}` }, m.role === 'user' ? h('div', { class: 'plain' }, m.text) : [md(m.text), ...(m.log?.length ? [h('div', { class: 'tiny muted' }, m.log.join(' · '))] : [])]));
  if (!msgs.length) msgs.push(h('div', { class: 'msg assistant' }, md('¿De qué quieres hacer tu video largo? Dime el tema, para quién es y cuántos minutos te imaginas.')));
  if (lgc.busy) msgs.push(h('div', { class: 'msg assistant' }, [h('div', { class: 'status' }, lgc.live || 'Pensando…')]));
  $('#lg-chat-msgs').replaceChildren(...msgs);
  $('#lg-chat-msgs').scrollTop = 1e9;
  $('#lg-chat-send').disabled = lgc.busy;
}
async function longChatSend() {
  const text = $('#lg-chat-in').value.trim();
  if (!text || lgc.busy) return;
  lgc.busy = true; lgc.live = null;
  lgc.chat.messages.push({ role: 'user', text }); $('#lg-chat-in').value = ''; renderLongChat();
  try {
    const r = await call('long:chat', lgc.id, text);
    lgc.chat = r.chat;
    if (r.id) { lgc.id = r.id; lgc.busy = false; await initLong(r.id); }
  } catch (e) { lgc.chat.messages.pop(); $('#lg-chat-in').value = text; fail(e); }
  lgc.busy = false; renderLongChat();
}
window.rf.onLongLog?.((l) => { lgc.live = l; if (lgc.busy) renderLongChat(); });
$('#lg-chat-send').onclick = longChatSend;
$('#lg-chat-in').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); longChatSend(); } };
$('#lg-chat-new').onclick = () => { if (!lgc.busy) initLongChat(null); };

// 🎙 tu voz: teleprompter de una frase a la vez
const lv = { takes: [], i: 0, rec: null, stream: null, chunks: [] };
async function initLongVoice() {
  $('#lg-voice-card').classList.toggle('hidden', !lg.id);
  if (!lg.id) return;
  lv.takes = await call('long:takes', lg.id);
  lv.i = Math.min(lv.i, Math.max(0, lv.takes.length - 1));
  if (!$('#lg-method').options.length) {
    try {
      const e = await call('vrec:engine');
      $('#lg-method').replaceChildren(...Object.entries(e.methods).filter(([k]) => !k.startsWith('el-')).map(([k, v]) => h('option', { value: k }, v)));
      $('#lg-install').classList.toggle('hidden', !!e.ready?.dereverb);
    } catch { $('#lg-method').replaceChildren(h('option', { value: 'dereverb' }, 'IA local · quitar eco de la habitación')); }
  }
  renderLongVoice();
}
function renderLongVoice() {
  const t = lv.takes[lv.i], n = lv.takes.filter((x) => x.rec).length;
  $('#lg-vcount').textContent = `${n}/${lv.takes.length} grabadas`;
  $('#lg-pos').textContent = t ? `${lv.i + 1}/${lv.takes.length} · ${t.ch}${t.rec ? (t.better ? ' · ✔ mejorada' : ' · ✔ grabada') : ''}` : '';
  $('#lg-prompt').textContent = t ? t.say : 'El guion no tiene frases todavía.';
  $('#lg-rec').textContent = lv.rec ? '⏹ Parar' : (t?.rec ? '⏺ Grabar otra vez' : '⏺ Grabar');
  $('#lg-play').disabled = $('#lg-del').disabled = !t?.rec || !!lv.rec;
  $('#lg-enhance').disabled = !n || !!lv.rec;
}
async function longRecToggle() {
  const t = lv.takes[lv.i];
  if (!t) return;
  if (lv.rec) { lv.rec.stop(); return; }
  try { lv.stream ||= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
  catch { return fail(new Error('No pude usar el micrófono: revisa el permiso de Windows.')); }
  const mime = ['audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  lv.chunks = [];
  lv.rec = new MediaRecorder(lv.stream, mime ? { mimeType: mime, audioBitsPerSecond: 160000 } : {});
  lv.rec.ondataavailable = (e) => e.data.size && lv.chunks.push(e.data);
  lv.rec.onstop = async () => {
    lv.rec = null;
    const blob = new Blob(lv.chunks, { type: mime || 'audio/webm' });
    try {
      lv.takes = await call('long:take', lg.id, t.key, new Uint8Array(await blob.arrayBuffer()));
      if (lv.i < lv.takes.length - 1) lv.i++;
    } catch (e) { fail(e); }
    renderLongVoice();
  };
  lv.rec.start();
  renderLongVoice();
}
$('#lg-rec').onclick = longRecToggle;
$('#lg-prev').onclick = () => { if (!lv.rec && lv.i > 0) { lv.i--; renderLongVoice(); } };
$('#lg-next').onclick = () => { if (!lv.rec && lv.i < lv.takes.length - 1) { lv.i++; renderLongVoice(); } };
$('#lg-play').onclick = () => { const t = lv.takes[lv.i]; if (t?.rec) new Audio(`rf://app/largo/${lg.id}/voz/${t.key}${t.better ? '-mejorada.mp3' : '.webm'}?t=${Date.now()}`).play(); };
$('#lg-del').onclick = async () => { const t = lv.takes[lv.i]; if (t && confirm('¿Borrar la toma de esta frase?')) { lv.takes = await call('long:untake', lg.id, t.key).catch(fail) || lv.takes; renderLongVoice(); } };
$('#lg-enhance').onclick = async () => { try { await task('long:enhance', lg.id, $('#lg-method').value); } catch (e) { fail(e); } initLongVoice(); };
$('#lg-install').onclick = async () => { try { await task('vrec:install'); $('#lg-method').replaceChildren(); } catch (e) { fail(e); } initLongVoice(); };
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || $('#view-long').classList.contains('hidden') || /INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName)) return;
  e.preventDefault(); longRecToggle();
});
async function initLongEdit() {
  const chs = lg.id ? await call('long:chapters', lg.id).catch(() => []) : [];
  $('#lg-edit2-card').classList.toggle('hidden', !chs.some((c) => c.ready));
  const keep = $('#lg-chap').value;
  $('#lg-chap').replaceChildren(...chs.filter((c) => c.ready).map((c) => h('option', { value: c.id }, `${c.edited ? '✏ ' : ''}${c.name}`)));
  if (chs.some((c) => c.id === keep)) $('#lg-chap').value = keep;
}
$('#lg-hf').onclick = async () => { try { await call('long:edit', lg.id, $('#lg-chap').value); toast('Abriendo el estudio de HyperFrames…'); } catch (e) { fail(e); } };
$('#lg-hfstop').onclick = () => lg.id && call('run:stopPreview', `${lg.state.dir}/caps/${$('#lg-chap').value}`).catch(fail);
$('#lg-unedit').onclick = async () => { if (confirm('¿Borrar tu edición de este capítulo? Se regenerará al volver a generar el video.')) { await call('long:unedit', lg.id, $('#lg-chap').value).catch(fail); initLongEdit(); } };
function renderLongLint(l) {
  $('#lg-dur').textContent = `~${(l.seconds / 60).toFixed(1)} min · ${l.words} palabras`;
  $('#lg-dur').className = `badge ${l.errors.length ? 'no' : 'ok'}`;
  $('#lg-lint').replaceChildren(...l.errors.map((e) => h('div', { class: 'err' }, `✖ ${e}`)), ...l.warnings.slice(0, 10).map((w) => h('div', { class: 'muted' }, `⚠ ${w}`)));
}
function longForm() {
  const body = JSON.parse($('#lg-json').value);
  return { ...lg.state.guion, ...body, id: lg.id, title: $('#lg-title').value, thumb: $('#lg-thumbtxt').value, anim: $('#lg-anim').value, elements: selectedElements('#lg-elements') };
}
async function saveLong() {
  try { lg.state = await call('long:save', longForm()); renderLongLint(lg.state.lint); return true; } catch (e) { fail(e); return false; }
}
$('#lg-pick').onchange = async () => { await initLong($('#lg-pick').value || null); if (!lgc.busy) initLongChat(lg.id); };
$('#lg-open').onclick = () => lg.id && call('long:open', lg.id);
$('#lg-write').onclick = async () => {
  $('#lg-write').disabled = true;
  try { await task('long:write', { topic: $('#lg-topic').value, minutes: $('#lg-min').value, look: $('#lg-look').value, anim: $('#lg-anim').value, elements: selectedElements('#lg-elements'), dois: $('#lg-dois').value, notes: $('#lg-notes').value }); } finally { $('#lg-write').disabled = false; lg.id = null; initLong(); }
};
$('#lg-save').onclick = async () => { if (await saveLong()) toast('✔ Guion guardado'); };
$('#lg-verify').onclick = async () => { if (await saveLong()) { await task('long:verify', lg.id); initLong(lg.id); } };
$('#lg-build').onclick = async () => {
  if (!(await saveLong())) return;
  if (lg.state.lint.errors.length) return toast('✖ Corrige los errores del guion primero');
  initLong(lg.id); await task('long:build', lg.id); initLong(lg.id);
};
$('#lg-publish').onclick = async () => {
  const privacy = $('#lg-privacy').value;
  if (!confirm(`¿Subir "${$('#lg-title').value}" a YouTube como ${$('#lg-privacy').selectedOptions[0].text}?`)) return;
  await task('long:publish', lg.id, { privacy, title: $('#lg-title').value, description: $('#lg-desc').value, tags: lg.state.guion.tags });
  initLong(lg.id);
};
