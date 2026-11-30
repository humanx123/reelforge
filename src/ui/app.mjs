import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { writeFileSync, existsSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { html, Menu, Ask, MultiSelect, LogPanel, Header } from './components.mjs';
import { PRESETS, loadCatalog } from '../config.mjs';
import { THEMES, createProject, readProject, writeProject, regenerateIndex, listProjects, listRenders, buildSrt } from '../project.mjs';
import { loadHooks } from '../hooks.mjs';
import * as hf from '../render.mjs';
import * as ff from '../ffmpeg.mjs';
import { MODES, generate } from '../generate.mjs';
import { allSkills, isInstalled, installSkill, uninstallSkill, syncAll, isCloned, skillDescription } from '../skills.mjs';
import { runDoctor } from '../doctor.mjs';

const MODE_LABELS = { enhance: 'Mejorar animación (mantiene el texto)', rebuild: 'Reconstruir desde cero con el pipeline', captions: 'Añadir subtítulos karaoke', custom: 'Instrucción libre…' };

export function App({ projectsRoot }) {
  const { exit } = useApp();
  const [screen, setScreen] = useState({ name: 'home' });
  const [lines, setLines] = useState([]);
  const [busy, setBusy] = useState(null);
  const abort = useRef(null);

  const log = useCallback((l) => setLines((prev) => [...prev.slice(-200), String(l)]), []);

  // Runs one long task with the log panel; the task receives an AbortSignal so Esc can cancel it.
  const task = useCallback(async (label, fn) => {
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(label);
    log(`▶ ${label}`);
    try {
      const code = await fn(log, ctl.signal);
      if (typeof code === 'number') log(code === 0 ? `✔ ${label}: listo` : `✖ ${label}: salió con código ${code}`);
      return code;
    } catch (e) {
      log(ctl.signal.aborted ? `⚠ ${label}: cancelado` : `✖ ${label}: ${e.message}`);
      return 1;
    } finally {
      abort.current = null;
      setBusy(null);
    }
  }, [log]);

  useInput((_, key) => key.escape && busy && abort.current?.abort(), { isActive: Boolean(busy) });

  const go = (name, props = {}) => setScreen({ name, ...props });
  const ctx = { go, task, log, projectsRoot };
  const crumbs = { home: ['Inicio'], wizard: ['Nuevo proyecto'], open: ['Abrir'], project: ['Proyecto', screen.dir && basename(screen.dir)], skills: ['Skills'], doctor: ['Doctor'] }[screen.name] ?? [];

  let body = null;
  if (!busy) {
    if (screen.name === 'home') body = html`<${Home} ...${ctx} exit=${exit} />`;
    if (screen.name === 'wizard') body = html`<${Wizard} ...${ctx} />`;
    if (screen.name === 'open') body = html`<${OpenProject} ...${ctx} />`;
    if (screen.name === 'project') body = html`<${Project} key=${screen.dir} ...${ctx} dir=${screen.dir} />`;
    if (screen.name === 'skills') body = html`<${Skills} ...${ctx} />`;
    if (screen.name === 'doctor') body = html`<${Doctor} ...${ctx} />`;
  }

  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Header} crumbs=${crumbs.filter(Boolean)} />
    ${body}
    ${busy && html`<${Text} dimColor>Esc cancela la tarea en curso<//>`}
    <${LogPanel} lines=${lines} busy=${busy} />
  <//>`;
}

function Home({ go, exit }) {
  const items = [
    { label: '✚ Nuevo reel', value: 'wizard' },
    { label: '▤ Abrir proyecto', value: 'open' },
    { label: '✦ Skills (catálogo de 15 repos)', value: 'skills' },
    { label: '✚ Doctor (dependencias)', value: 'doctor' },
    { label: '⏻ Salir', value: 'exit' },
  ];
  return html`<${Menu} title="¿Qué hacemos?" hint="Reels, Shorts y TikTok animados con HyperFrames + skills de Claude Code" items=${items}
    onSelect=${(v) => (v === 'exit' ? exit() : go(v))} />`;
}

function Wizard({ go, log, projectsRoot }) {
  const [step, setStep] = useState('title');
  const [data, setData] = useState({});
  const [cat, setCat] = useState(null);
  const [hooks] = useState(() => loadHooks());
  const set = (patch, next) => {
    setData((d) => ({ ...d, ...patch }));
    setStep(next);
  };
  const cancel = () => go('home');

  if (step === 'title') return html`<${Ask} label="Título del reel" initial="Mi reel" onCancel=${cancel} onSubmit=${(v) => set({ title: v || 'Mi reel' }, 'preset')} />`;
  if (step === 'preset') {
    const items = Object.entries(PRESETS).map(([k, p]) => ({ label: `${p.label} · ${p.width}x${p.height} · máx ${p.maxSeconds}s`, value: k }));
    return html`<${Menu} title="Formato" items=${items} onBack=${cancel} onSelect=${(v) => set({ preset: v }, 'theme')} />`;
  }
  if (step === 'theme') {
    const items = Object.entries(THEMES).map(([k, t]) => ({ label: `${k} — fondo ${t.ground}, acento ${t.accent}`, value: k }));
    return html`<${Menu} title="Tema visual" items=${items} onBack=${cancel} onSelect=${(v) => set({ theme: v }, 'duration')} />`;
  }
  if (step === 'duration') return html`<${Ask} label="Duración en segundos" hint=${`Entre 6 y ${PRESETS[data.preset].maxSeconds}`} initial="15" onCancel=${cancel}
    onSubmit=${(v) => set({ duration: Number(v) || 15 }, 'hookSource')} />`;
  if (step === 'hookSource') {
    const items = [{ label: '✎ Escribir mi propio hook', value: 'own' }];
    if (hooks.length) items.push({ label: `★ Elegir de la base viral (${hooks.reduce((n, c) => n + c.hooks.length, 0)} fórmulas)`, value: 'db' });
    else items.push({ label: '(base viral no disponible: ejecuta `reelforge setup`)', value: 'own' });
    return html`<${Menu} title="Hook de los primeros 3 segundos" items=${items} onBack=${cancel} onSelect=${(v) => setStep(v === 'db' ? 'hookCat' : 'hook')} />`;
  }
  if (step === 'hookCat') {
    const items = hooks.map((c) => ({ label: `${c.name} (${c.hooks.length})`, value: c.id }));
    return html`<${Menu} title="Categoría de hook" hint="Fuente: rediumvex/viral-hooks-skill" items=${items} onBack=${() => setStep('hookSource')}
      onSelect=${(v) => { setCat(hooks.find((c) => c.id === v)); setStep('hookPick'); }} />`;
  }
  if (step === 'hookPick') {
    const items = cat.hooks.map((h) => ({ label: `${h.id} ${h.formula}`, value: h.id }));
    return html`<${Menu} title=${cat.name} hint=${cat.why} items=${items} onBack=${() => setStep('hookCat')}
      onSelect=${(v) => set({ hookFormula: cat.hooks.find((h) => h.id === v).formula }, 'hook')} />`;
  }
  if (step === 'hook') return html`<${Ask} label="Hook" hint=${data.hookFormula ? 'Reemplaza los [corchetes] por tu tema' : 'Una frase que detenga el scroll'}
    initial=${data.hookFormula || ''} onCancel=${cancel} onSubmit=${(v) => set({ hook: v }, 'script')} />`;
  if (step === 'script') return html`<${Ask} label="Guion" hint="Frases cortas; cada punto (.!?) se vuelve una escena" onCancel=${cancel} onSubmit=${(v) => set({ script: v }, 'cta')} />`;
  if (step === 'cta') return html`<${Ask} label="Llamada a la acción (CTA)" initial="Síguenos para más" onCancel=${cancel} onSubmit=${(v) => set({ cta: v }, 'handle')} />`;
  if (step === 'handle') return html`<${Ask} label="Usuario / handle" initial="@tucuenta" onCancel=${cancel}
    onSubmit=${(v) => {
      const { hookFormula, ...partial } = { ...data, handle: v };
      const { dir } = createProject(partial, { root: projectsRoot });
      log(`✔ Proyecto creado en ${dir}`);
      go('project', { dir });
    }} />`;
  return null;
}

function OpenProject({ go, projectsRoot }) {
  const projects = listProjects(projectsRoot);
  if (!projects.length) return html`<${Menu} title="No hay proyectos todavía" items=${[{ label: '✚ Crear uno', value: 'wizard' }, { label: '← Volver', value: 'home' }]} onSelect=${(v) => go(v)} onBack=${() => go('home')} />`;
  const items = projects.map((p) => ({ label: `${p.meta.title} · ${PRESETS[p.meta.preset]?.label ?? p.meta.preset} · ${p.meta.duration}s · ${new Date(p.mtime).toLocaleString()}`, value: p.dir }));
  return html`<${Menu} title="Proyectos" items=${items} onBack=${() => go('home')} onSelect=${(dir) => go('project', { dir })} />`;
}

const latestVideo = (dir) =>
  listRenders(dir).filter((f) => /\.(mp4|mov|webm)$/i.test(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

function Project({ dir, go, task, log }) {
  const [meta, setMeta] = useState(() => readProject(dir));
  const [view, setView] = useState('menu');
  const catalog = useRef(null);
  catalog.current ||= allSkills(loadCatalog());
  const skillsById = Object.fromEntries(catalog.current.map((s) => [s.id, s]));
  const pipeline = (meta.pipeline || []).map((id) => skillsById[id]).filter(Boolean);
  const out = (name) => join(dir, 'renders', name);
  const back = () => setView('menu');

  const save = (patch, { regen = false } = {}) => {
    const next = { ...meta, ...patch };
    writeProject(dir, next);
    if (regen) regenerateIndex(dir, next);
    setMeta(next);
    log(regen ? '✔ Guardado y plantilla regenerada' : '✔ Guardado');
    back();
  };

  const withVideo = (fn) => {
    const v = latestVideo(dir);
    if (!v) return log('✖ Primero renderiza el reel (Renderizar)');
    return fn(v);
  };

  const ffTask = (label, args) => task(label, (l) => ff.ffmpeg(args, l));

  if (view === 'hook' || view === 'script' || view === 'cta') {
    const labels = { hook: 'Hook', script: 'Guion', cta: 'CTA' };
    return html`<${Ask} label=${`Editar ${labels[view]}`} hint="Al guardar se regenera index.html (pierdes cambios manuales o de Claude)" initial=${meta[view] || ''}
      onCancel=${back} onSubmit=${(v) => save({ [view]: v }, { regen: true })} />`;
  }
  if (view === 'pipeline') {
    const items = catalog.current.map((s) => ({ value: s.id, label: `${s.name} — ${s.labelEs || s.category} (${s.repo})` }));
    return html`<${MultiSelect} title="Pipeline de skills para Claude" items=${items} initial=${meta.pipeline || []} onCancel=${back} onSubmit=${(ids) => save({ pipeline: ids })} />`;
  }
  if (view === 'mode') {
    const items = Object.keys(MODES).map((k) => ({ label: MODE_LABELS[k], value: k }));
    return html`<${Menu} title="¿Qué hará Claude?" hint=${`Pipeline: ${pipeline.map((s) => s.name).join(' → ') || '(vacío)'}`} items=${items} onBack=${back}
      onSelect=${(m) => (m === 'custom' ? setView('custom') : runGenerate(m, ''))} />`;
  }
  if (view === 'custom') return html`<${Ask} label="Instrucción para Claude" hint="p. ej. «haz el hook con zoom agresivo y añade partículas»" onCancel=${back} onSubmit=${(v) => runGenerate('custom', v)} />`;
  if (view === 'quality') {
    const items = hf.QUALITIES.flatMap((q) => [{ label: `${q} · mp4`, value: `${q}|mp4` }]).concat([{ label: 'draft · gif (vista rápida)', value: 'draft|gif' }, { label: 'delivery · mov', value: 'delivery|mov' }]);
    return html`<${Menu} title="Calidad de render" items=${items} onBack=${back} onSelect=${(v) => {
      const [quality, format] = v.split('|');
      back();
      task(`Render ${quality} ${format}`, (l) => hf.render(dir, { name: meta.slug, quality, format, fps: PRESETS[meta.preset]?.fps }, l));
    }} />`;
  }
  if (view === 'tools') {
    const items = [
      ...Object.entries(ff.EXPORTS).map(([k, p]) => ({ label: `⇪ Exportar ${p.label}`, value: `export:${k}` })),
      { label: '♪ Añadir música de fondo', value: 'music' },
      { label: '♪ Música con ducking (baja bajo la voz)', value: 'duck' },
      { label: '¶ Quemar subtítulos del guion (SRT)', value: 'subs' },
      { label: '▯ Reencuadrar un video horizontal a 9:16', value: 'reframe' },
      { label: '▣ Miniatura (portada)', value: 'thumb' },
      { label: '✂ Recortar', value: 'trim' },
      { label: '← Volver', value: 'back' },
    ];
    return html`<${Menu} title="Herramientas FFmpeg" hint=${`Fuente: ${latestVideo(dir) ? basename(latestVideo(dir)) : 'sin render aún'}`} items=${items} onBack=${back}
      onSelect=${(v) => {
        if (v === 'back') return back();
        if (v.startsWith('export:')) {
          const p = v.slice(7);
          back();
          return withVideo((src) => ffTask(`Exportar ${p}`, ff.exportArgs(src, out(`${meta.slug}-${p}.mp4`), p)));
        }
        if (v === 'subs') {
          back();
          return withVideo((src) => {
            const srt = out(`${meta.slug}.srt`);
            writeFileSync(srt, buildSrt(meta));
            return ffTask('Subtítulos', ff.subtitleArgs(src, srt, out(`${meta.slug}-subs.mp4`)));
          });
        }
        if (v === 'thumb') {
          back();
          return withVideo((src) => ffTask('Miniatura', ff.thumbnailArgs(src, out(`${meta.slug}-thumb.jpg`), { at: 1.5 })));
        }
        setView(v);
      }} />`;
  }
  if (view === 'music' || view === 'duck') return html`<${Ask} label="Ruta del archivo de música" hint="mp3/wav/m4a; se repite en bucle y entra/sale con fundido" onCancel=${back}
    onSubmit=${(p) => {
      const music = p.replace(/^"|"$/g, '');
      back();
      if (!existsSync(music)) return log(`✖ No existe ${music}`);
      withVideo((src) => ffTask('Música', ff.musicArgs(src, music, out(`${meta.slug}-music.mp4`), { duck: view === 'duck', duration: meta.duration })));
    }} />`;
  if (view === 'reframe') return html`<${Ask} label="Ruta del video horizontal" hint="Se centra sobre un fondo desenfocado del propio clip" onCancel=${back}
    onSubmit=${(p) => {
      const src = p.replace(/^"|"$/g, '');
      back();
      if (!existsSync(src)) return log(`✖ No existe ${src}`);
      const preset = PRESETS[meta.preset];
      ffTask('Reencuadre', ff.reframeArgs(src, join(dir, 'assets', `reframed-${basename(src).replace(/\.\w+$/, '')}.mp4`), preset));
    }} />`;
  if (view === 'trim') return html`<${Ask} label="Recortar: inicio-fin en segundos" initial=${`0-${meta.duration}`} onCancel=${back}
    onSubmit=${(v) => {
      const [start, end] = v.split('-').map(Number);
      back();
      withVideo((src) => ffTask('Recorte', ff.trimArgs(src, out(`${meta.slug}-trim.mp4`), { start: start || 0, end: Number.isFinite(end) ? end : undefined })));
    }} />`;

  function runGenerate(mode, instructions) {
    back();
    task(`Claude (${mode})`, (l, signal) => generate(dir, meta, pipeline, { mode, instructions, signal }, l));
  }

  const renders = listRenders(dir);
  const items = [
    { label: '✦ Generar / editar con Claude + skills', value: 'mode' },
    { label: `☰ Pipeline de skills (${pipeline.length})`, value: 'pipeline' },
    { label: '✎ Editar hook', value: 'hook' },
    { label: '✎ Editar guion', value: 'script' },
    { label: '✎ Editar CTA', value: 'cta' },
    { label: '✓ Validar (lint + check)', value: 'validate' },
    { label: '◉ Vista previa en navegador', value: 'preview' },
    { label: '◎ Detener vista previa', value: 'stop' },
    { label: '▣ Snapshot (fotogramas PNG)', value: 'snapshot' },
    { label: '▶ Renderizar', value: 'quality' },
    { label: '⚒ Herramientas FFmpeg', value: 'tools' },
    { label: '← Volver al inicio', value: 'home' },
  ];
  return html`<${Box} flexDirection="column">
    <${Box} flexDirection="column" marginBottom=${1}>
      <${Text} bold>${meta.title} <${Text} dimColor>· ${PRESETS[meta.preset]?.label} · ${meta.duration}s · tema ${meta.theme}<//><//>
      <${Text} wrap="truncate-end"><${Text} color="#ff4d2e">Hook <//>${meta.hook || '—'}<//>
      <${Text} wrap="truncate-end"><${Text} color="#ff4d2e">Guion <//>${meta.script || '—'}<//>
      <${Text} wrap="truncate-end"><${Text} color="#ff4d2e">CTA <//>${meta.cta} · ${meta.handle}<//>
      <${Text} wrap="truncate-end"><${Text} color="#ff4d2e">Skills <//>${pipeline.map((s) => s.name).join(' → ') || '—'}<//>
      <${Text} dimColor wrap="truncate-end">${dir} · ${renders.length} archivo(s) en renders/<//>
    <//>
    <${Menu} items=${items} onBack=${() => go('home')} onSelect=${(v) => {
      if (v === 'home') return go('home');
      if (v === 'validate') return task('Validar', async (l) => (await hf.lint(dir, l)) || hf.check(dir, l));
      if (v === 'preview') return task('Vista previa', (l) => hf.preview(dir, {}, l));
      if (v === 'stop') return task('Detener vista previa', (l) => hf.stopPreview(dir, l));
      if (v === 'snapshot') return task('Snapshot', (l) => hf.snapshot(dir, {}, l));
      setView(v);
    }} />
  <//>`;
}

function Skills({ go, task, log }) {
  const [, refresh] = useState(0);
  const [view, setView] = useState('menu');
  const [focus, setFocus] = useState(null);
  const repos = loadCatalog();

  if (view === 'detail' && focus) {
    const s = focus;
    const installed = isInstalled(s);
    return html`<${Box} flexDirection="column">
      <${Text} bold>${s.name} <${Text} dimColor>(${s.repo} · ${s.engine})<//><//>
      <${Text} wrap="wrap">${skillDescription(s) || s.labelEs || '(sin descripción; clona el repo)'}<//>
      <${Menu} items=${[
        { label: installed ? '✖ Desinstalar de Claude Code' : '✔ Instalar en Claude Code (/rf-' + s.name + ')', value: 'toggle' },
        { label: '← Volver', value: 'back' },
      ]} onBack=${() => setView('menu')} onSelect=${(v) => {
        if (v === 'toggle') {
          try {
            installed ? uninstallSkill(s) : log(`✔ Enlazada en ${installSkill(s)}`);
            if (installed) log(`✔ ${s.name} desinstalada`);
          } catch (e) {
            log(`✖ ${e.message}`);
          }
          refresh((n) => n + 1);
        }
        setView('menu');
      }} />
    <//>`;
  }

  const items = [{ label: `⇣ Clonar / actualizar los ${repos.length} repos`, value: '__sync' }, { label: '← Volver', value: '__back' }];
  for (const r of repos) {
    const cloned = isCloned(r.repo);
    for (const s of r.skills) items.push({ label: `${isInstalled(s) ? '●' : cloned ? '○' : '·'} ${s.name} — ${s.labelEs || s.category} [${r.repo}]`, value: s.id, skill: s });
  }
  return html`<${Menu} title="Skills" hint="● instalada · ○ clonada · · sin clonar — Enter para ver/instalar" items=${items} limit=${16} onBack=${() => go('home')}
    onSelect=${(v, it) => {
      if (v === '__back') return go('home');
      if (v === '__sync') return task('Sincronizar repos', async (l) => {
        const res = await syncAll(l, repos);
        const bad = Object.entries(res).filter(([, c]) => c !== 0);
        bad.forEach(([r]) => l(`✖ ${r}`));
        return bad.length ? 1 : 0;
      });
      setFocus(it.skill);
      setView('detail');
    }} />`;
}

function Doctor({ go, task }) {
  const ran = useRef(false);
  useEffect(() => {
    if (!ran.current) {
      ran.current = true;
      task('Doctor', (l) => runDoctor(l));
    }
  }, []);
  return html`<${Menu} title="Diagnóstico" items=${[{ label: '↻ Repetir', value: 'again' }, { label: '← Volver', value: 'home' }]} onBack=${() => go('home')}
    onSelect=${(v) => (v === 'again' ? task('Doctor', (l) => runDoctor(l)) : go('home'))} />`;
}
