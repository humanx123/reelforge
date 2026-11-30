import { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu } from 'electron';
import { existsSync, statSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve, sep, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GUI_DIR = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(GUI_DIR, '..');

// Children that reuse process.execPath (electron.exe here) get ELECTRON_RUN_AS_NODE from
// src/run.mjs. It must never be set on process.env: Chromium's own GPU/network helpers are
// spawned from the same exe and would boot as Node and crash.
// Dev checkouts keep the skill repos in ./vendor; prefer it when the user-level clone is absent.
if (!process.env.REELFORGE_REPOS && !existsSync(join(homedir(), '.reelforge', 'repos')) && existsSync(join(APP_ROOT, 'vendor'))) {
  process.env.REELFORGE_REPOS = join(APP_ROOT, 'vendor');
}

// src/ reads env at import time, so it has to load after the overrides above.
const { PROJECTS_DIR, PRESETS, REPOS_DIR, loadCatalog } = await import('../src/config.mjs');
const P = await import('../src/project.mjs');
const { HOOKS_FILE, loadHooks, placeholders, fillHook } = await import('../src/hooks.mjs');
const { hfArgs } = await import('../src/render.mjs');
const { MODES, generate } = await import('../src/generate.mjs');
const S = await import('../src/skills.mjs');
const ff = await import('../src/ffmpeg.mjs');
const VC = await import('../src/voice.mjs');
const { runStreaming, which } = await import('../src/run.mjs');
const C = await import('../src/chat.mjs');
const { runDoctor } = await import('../src/doctor.mjs');
const { HF_BIN } = await import('../src/config.mjs');
const ST = await import('../src/styles.mjs');
const AI = await import('../src/ai.mjs');

const themePrompt = (text) => `Diseña un tema de color y tipografía para un reel vertical (9:16) de redes sociales.
Pedido del usuario: "${text}"
Responde SOLO con un objeto JSON, sin texto alrededor, con esta forma:
{"name": "nombre corto", "ground": "#rrggbb", "ink": "#rrggbb", "accent": "#rrggbb", "fontKey": "una de: ${Object.keys(P.THEME_FONTS).join(', ')}"}
El contraste entre ground e ink debe ser alto y accent debe destacar sobre ground.`;

// Writes the hook, script and CTA the reel will carry. Runs before the composition is generated so the
// animation is built from the same text that ends up in the project.
const copyPrompt = (meta, instructions) => `Eres guionista de reels verticales. Escribe el texto de este reel.
Título: ${meta.title}
Duración aproximada: ${meta.duration} s
Idioma: ${meta.lang || 'es'}
Tema o intención del usuario: ${instructions || meta.title}
Reglas: el hook va en los primeros 3 segundos y engancha con una frase corta; el guion son 3 a 5 frases cortas, una idea por frase, que se puedan decir en ${meta.duration || 30} s; el CTA es una frase breve.
Responde SOLO con un objeto JSON: {"hook": "<hook>", "script": "<guion en frases separadas por punto>", "cta": "<cta>"}`;

const suggestPrompt = (meta) => `Elige el estilo de animación y los elementos visuales para este reel vertical.
Título: ${meta.title}
Hook: ${meta.hook || '-'}
Guion: ${meta.script || '-'}
CTA: ${meta.cta || '-'}
Tema de color: ${meta.theme}
Estilos posibles: ${Object.keys(ST.STYLES).join(', ')}
Elementos posibles: ${Object.keys(ST.ELEMENTS).join(', ')}
Responde SOLO con un objeto JSON: {"style": "<estilo>", "elements": ["<elemento>", ...], "reason": "por qué, en una frase"}`;

protocol.registerSchemesAsPrivileged([
  { scheme: 'rf', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

// rf://app/ui/*         → gui/ files
// rf://app/proj/<slug>/* → project files under PROJECTS_DIR
// One origin for both lets the UI reach into the preview iframe and drive its GSAP timeline.
function resolveRf(url) {
  const { pathname } = new URL(url);
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const [kind, ...rest] = parts;
  let base;
  if (kind === 'ui') base = GUI_DIR;
  else if (kind === 'proj') base = join(PROJECTS_DIR, rest.shift() || '');
  else return null;
  const file = resolve(base, ...rest);
  if (file !== base && !file.startsWith(base + sep)) return null;
  return file;
}

let win;
const tasks = new Map();
let nextTask = 1;
const send = (ch, payload) => win && !win.isDestroyed() && win.webContents.send(ch, payload);
const catalog = () => S.allSkills(loadCatalog());
const skillById = (id) => catalog().find((s) => s.id === id);

// Every long job is a "task": its output streams to the renderer line by line and it can be aborted.
function startTask(label, fn) {
  const id = nextTask++;
  const ctl = new AbortController();
  tasks.set(id, ctl);
  const log = (line) => send('task:line', { id, line });
  send('task:start', { id, label });
  (async () => {
    let code = 1;
    try {
      code = await fn(log, ctl.signal);
    } catch (e) {
      log(ctl.signal.aborted ? '⚠ cancelado' : `✖ ${e.message}`);
    }
    tasks.delete(id);
    const status = ctl.signal.aborted ? 'cancelled' : code === 0 ? 'ok' : 'error';
    send('task:end', { id, label, code, status });
  })();
  return id;
}

const node = (args, cwd, log, signal) => runStreaming(process.execPath, args, { cwd, onLine: log, signal });
const hf = (cmd, dir, opts, log, signal) => node(hfArgs(cmd, dir, opts), dir, log, signal);
const ffmpegRun = (args, log, signal) =>
  runStreaming('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-stats', ...args], { onLine: log, signal });

const latestVideo = (dir) =>
  P.listRenders(dir).filter((f) => /\.(mp4|mov|webm)$/i.test(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

function projectInfo(dir) {
  const meta = P.readProject(dir);
  const renders = P.listRenders(dir)
    .map((f) => ({ path: f, name: basename(f), size: statSync(f).size, mtime: statSync(f).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return { dir, slug: basename(dir), meta, renders, latestVideo: latestVideo(dir) || null };
}

const handlers = {
  'app:info': () => ({
    projectsDir: PROJECTS_DIR,
    reposDir: REPOS_DIR,
    hooksFile: existsSync(HOOKS_FILE),
    presets: PRESETS,
    themes: P.THEMES,
    customThemes: P.customThemeKeys(),
    styles: Object.fromEntries(Object.entries(ST.STYLES).map(([k, v]) => [k, { label: v.label, desc: v.desc }])),
    elements: Object.fromEntries(Object.entries(ST.ELEMENTS).map(([k, v]) => [k, { label: v.label, desc: v.desc }])),
    builtinThemes: P.BUILTIN_THEME_KEYS,
    fonts: P.THEME_FONTS,
    modes: Object.keys(MODES),
    exports: Object.fromEntries(Object.entries(ff.EXPORTS).map(([k, v]) => [k, v.label])),
  }),
  'themes:save': (t) => P.saveCustomTheme(t),
  'themes:delete': (key) => (P.deleteCustomTheme(key), true),
  'projects:list': () => P.listProjects(PROJECTS_DIR).map((p) => ({ dir: p.dir, slug: basename(p.dir), meta: p.meta, mtime: p.mtime })),
  'project:create': (partial) => P.createProject(partial, { root: PROJECTS_DIR }).dir,
  'project:get': (dir) => projectInfo(dir),
  // Logo or image that closes the reel: copied into the project's assets/ so the composition can load it.
  // src = null removes it. regen rewrites index.html (only for a brand-new project).
  'project:setEndImage': (dir, src, regen = false) => {
    const meta = P.readProject(dir);
    if (!src) {
      delete meta.endImage;
    } else {
      const ext = (src.match(/\.(png|jpe?g|webp|gif)$/i) || ['.png'])[0].toLowerCase();
      mkdirSync(join(dir, 'assets'), { recursive: true });
      copyFileSync(src, join(dir, 'assets', `end-logo${ext}`));
      meta.endImage = `assets/end-logo${ext}`;
    }
    P.writeProject(dir, meta);
    if (regen) P.regenerateIndex(dir, meta);
    return projectInfo(dir);
  },
  'project:save': (dir, patch, regen) => {
    const next = { ...P.readProject(dir), ...patch };
    if (patch.duration != null) next.duration = Math.min(Math.max(Number(next.duration) || 15, 6), PRESETS[next.preset].maxSeconds);
    P.writeProject(dir, next);
    if (regen) P.regenerateIndex(dir, next);
    return projectInfo(dir);
  },
  'hooks:list': () => loadHooks().map((c) => ({ ...c, hooks: c.hooks.map((h) => ({ ...h, placeholders: placeholders(h.formula) })) })),
  'hooks:fill': (formula, values) => fillHook(formula, values),
  'skills:list': () =>
    loadCatalog().map((r) => ({
      repo: r.repo,
      cloned: S.isCloned(r.repo),
      skills: r.skills.map((s) => ({ id: s.id, name: s.name, category: s.category, labelEs: s.labelEs, installed: S.isInstalled(s) })),
    })),
  'skills:describe': (id) => S.skillDescription(skillById(id)),
  'skills:install': (id) => S.installSkill(skillById(id)),
  'skills:uninstall': (id) => (S.uninstallSkill(skillById(id)), true),
  'task:cancel': (id) => (tasks.get(id)?.abort(), true),
  'shell:open': (p) => shell.openPath(p),
  'shell:reveal': (p) => (shell.showItemInFolder(p), true),
  // Sends a render to the Recycle Bin (reversible). Only files inside a project renders/ folder are allowed.
  // Undoes "Subtítulos quemados": the burned copy and its .srt go to the trash; the clean render stays.
  'run:removeSubs': (dir) => {
    const meta = P.readProject(dir);
    const targets = [join(dir, 'renders', `${meta.slug}-subs.mp4`), join(dir, 'renders', `${meta.slug}.srt`)];
    return startTask('Quitar subtítulos', async (log) => {
      const found = targets.filter((f) => existsSync(f));
      if (!found.length) {
        log('No hay subtítulos quemados que quitar.');
        return 1;
      }
      for (const f of found) {
        await shell.trashItem(f);
        log(`🗑 ${basename(f)}`);
      }
      log('✔ Render limpio restaurado como fuente.');
      return 0;
    });
  },
  'render:delete': (p) => {
    const abs = resolve(p);
    if (!abs.split(sep).includes('renders')) throw new Error('Ruta fuera de renders/');
    return shell.trashItem(abs).then(() => true);
  },
  'dialog:file': async (kind) => {
    const filters = kind === 'image'
      ? [{ name: 'Imagen', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
      : kind === 'audio'
      ? [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }]
      : [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi'] }];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
    return r.canceled ? null : r.filePaths[0];
  },

  // ── long-running tasks (return a task id) ──
  'run:validate': (dir) =>
    startTask('Validar (lint + check)', async (log, signal) => {
      const a = await hf('lint', dir, {}, log, signal);
      if (a !== 0) return a;
      return hf('check', dir, {}, log, signal);
    }),
  'run:snapshot': (dir) => startTask('Snapshot PNG', (log, signal) => hf('snapshot', dir, {}, log, signal)),
  'run:preview': (dir) => startTask('Vista previa en navegador', (log, signal) => hf('preview', dir, {}, log, signal)),
  'run:stopPreview': (dir) => startTask('Detener vista previa', (log, signal) => node([HF_BIN, 'preview', dir, '--stop'], dir, log, signal)),
  'run:render': (dir, { quality = 'draft', format = 'mp4' } = {}) => {
    const meta = P.readProject(dir);
    return startTask(`Render ${quality} · ${format}`, (log, signal) =>
      hf('render', dir, { name: meta.slug, quality, format, fps: PRESETS[meta.preset]?.fps }, log, signal));
  },
  'run:generate': (dir, { mode = 'enhance', instructions = '', creativity = 'equilibrado' } = {}) => {
    const meta = P.readProject(dir);
    const byId = Object.fromEntries(catalog().map((s) => [s.id, s]));
    const skills = (meta.pipeline || []).map((id) => byId[id]).filter(Boolean);
    return startTask(`Claude · ${mode}${skills.length ? ` · ${skills.length} skills` : ''}`, async (log, signal) => {
      log('✍ Escribiendo hook, guion y CTA…');
      const copy = await AI.askClaudeJson(copyPrompt(meta, instructions), { signal });
      const hook = String(copy.hook || '').trim();
      const script = String(copy.script || '').trim();
      const cta = String(copy.cta || '').trim();
      if (!hook && !script) throw new Error('Claude no devolvió hook ni guion.');
      const fresh = { ...P.readProject(dir), hook: hook || meta.hook, script: script || meta.script, cta: cta || meta.cta };
      P.writeProject(dir, fresh);
      log(`✔ hook: ${fresh.hook}`);
      return generate(dir, fresh, skills, { mode, instructions: ST.styleBrief(fresh) + ST.creativityBrief(creativity) + instructions, signal }, log);
    });
  },
  'themes:generate': async (description) => {
    const text = String(description || '').trim();
    if (!text) throw new Error('Describe el tema que quieres.');
    const data = await AI.askClaudeJson(themePrompt(text));
    return P.saveCustomTheme({ name: data.name, ground: data.ground, ink: data.ink, accent: data.accent, fontKey: data.fontKey });
  },
  'project:suggest': async (dir) => {
    const meta = P.readProject(dir);
    const data = await AI.askClaudeJson(suggestPrompt(meta));
    const style = ST.STYLES[data.style] ? data.style : meta.style || 'limpio';
    const elements = (Array.isArray(data.elements) ? data.elements : []).filter((k) => ST.ELEMENTS[k]);
    P.writeProject(dir, { ...meta, style, elements });
    return { style, elements, reason: String(data.reason || '').slice(0, 400) };
  },
  'run:syncSkills': () =>
    startTask('Sincronizar repos de skills', async (log) => {
      const res = await S.syncAll(log);
      const bad = Object.values(res).filter((c) => c !== 0).length;
      log(`${bad ? '⚠' : '✔'} ${Object.keys(res).length - bad}/${Object.keys(res).length} repos listos`);
      return bad ? 1 : 0;
    }),
  'run:doctor': () => startTask('Doctor', (log) => runDoctor(log)),
  'voice:get': () => ({ ...VC.maskedVoiceConfig(), catalog: Object.entries(VC.PROVIDERS).map(([id, p]) => ({ id, label: p.label, defaultVoice: p.defaultVoice, defaultModel: p.defaultModel, keyHint: p.keyHint })) }),
  'voice:save': (input) => { VC.saveVoiceConfig(input); return VC.maskedVoiceConfig(); },
  'voice:list': () => VC.listVoices(),
  'voice:test': (text, pick) => startTask('Prueba de voz', async (log, signal) => {
    const file = join(dirname(VC.VOICE_FILE), 'voice-test.mp3');
    try {
      const r = await VC.synthesize(String(text || 'Hola, esta es una prueba de voz de ReelForge.'), file, { log, pick: pick || null });
      log(`✔ voz lista con ${VC.PROVIDERS[r.provider].label}`);
      shell.openPath(file);
      return 0;
    } catch (e) { log(`✖ ${e.message}`); return 1; }
  }),
  'run:narrate': (dir) => {
    const meta = P.readProject(dir);
    const src = latestVideo(dir);
    return startTask('Narración con voz', async (log, signal) => {
      if (!src) { log('✖ Primero renderiza el reel: la narración se mezcla sobre el video más reciente.'); return 1; }
      // The voice-over text and voice chosen in Contenido win; without them, the reel's hook + guion + CTA is read.
      const vo = meta.voiceOver || {};
      const text = (vo.text || '').trim() || VC.narrationText(meta);
      if (!text) { log('✖ El reel no tiene guion, hook ni CTA que narrar.'); return 1; }
      const pick = vo.provider ? { provider: vo.provider, voice: vo.voice } : null;
      const stamp = Date.now();
      const audio = join(dir, 'renders', `narration-${stamp}.mp3`);
      const code = await VC.synthesize(text, audio, { log, pick }).then(() => 0, (e) => { log(`✖ ${e.message}`); return 1; });
      if (code !== 0) return code;
      const dest = join(dir, 'renders', `${basename(src).replace(/.[^.]+$/, '')}-voz-${stamp}.mp4`);
      const mix = await ffmpegRun(ff.narrateArgs(src, audio, dest), log, signal);
      if (mix === 0) log(`→ ${dest}`);
      return mix;
    });
  },
  'run:ffmpeg': (dir, tool, opts = {}) => {
    const meta = P.readProject(dir);
    const src = latestVideo(dir);
    const out = (name) => join(dir, 'renders', name);
    const labels = { export: `Exportar ${opts.platform}`, subs: 'Subtítulos quemados', thumb: 'Miniatura', music: 'Música de fondo', reframe: 'Reencuadre', trim: 'Recorte', edit: 'Edición del render' };
    return startTask(labels[tool] || tool, async (log, signal) => {
      if (tool !== 'reframe' && !src) {
        log('✖ No hay ningún video en renders/: renderiza primero.');
        return 1;
      }
      log(`fuente: ${tool === 'reframe' ? opts.input : basename(src)}`);
      switch (tool) {
        case 'export':
          return ffmpegRun(ff.exportArgs(src, out(`${meta.slug}-${opts.platform}.mp4`), opts.platform), log, signal);
        case 'subs': {
          const srt = out(`${meta.slug}.srt`);
          writeFileSync(srt, P.buildSrt(meta));
          return ffmpegRun(ff.subtitleArgs(src, srt, out(`${meta.slug}-subs.mp4`)), log, signal);
        }
        case 'thumb':
          return ffmpegRun(ff.thumbnailArgs(src, out(`${meta.slug}-thumb.jpg`), { at: Number(opts.at) || 1.5 }), log, signal);
        case 'music':
          return ffmpegRun(ff.musicArgs(src, opts.music, out(`${meta.slug}-music.mp4`), { duck: !!opts.duck, duration: meta.duration }), log, signal);
        case 'reframe': {
          const p = PRESETS[meta.preset];
          const dest = join(dir, 'assets', `reframed-${basename(opts.input).replace(/\.[^.]+$/, '')}.mp4`);
          const code = await ffmpegRun(ff.reframeArgs(opts.input, dest, { width: p.width, height: p.height }), log, signal);
          if (code === 0) log(`→ ${dest}`);
          return code;
        }
        case 'trim': {
          const end = Number(opts.end);
          return ffmpegRun(ff.trimArgs(src, out(`${meta.slug}-trim.mp4`), { start: Number(opts.start) || 0, end: Number.isFinite(end) && end > 0 ? end : undefined }), log, signal);
        }
        case 'edit': {
          const stem = basename(src).replace(/.[^.]+$/, '');
          const dest = out(`${stem}-edit-${Date.now()}.mp4`);
          let textFile;
          if (opts.text) { textFile = out(`edit-text-${Date.now()}.txt`); writeFileSync(textFile, String(opts.text)); }
          const args = ff.editArgs(src, dest, {
            image: opts.image || undefined,
            imgX: Number(opts.imgX ?? 0.5), imgY: Number(opts.imgY ?? 0.5), imgWidth: Number(opts.imgWidth ?? 0.4),
            imgStart: Number(opts.imgStart ?? 0), imgDur: Number(opts.imgDur ?? 3), move: opts.move || 'none',
            textFile, textY: Number(opts.textY ?? 0.8), textSize: Number(opts.textSize ?? 64),
            textColor: opts.textColor || 'white', textStart: Number(opts.textStart ?? 0), textDur: Number(opts.textDur ?? 3),
          });
          if (!args) { log('✖ Nada que editar: elige una imagen o escribe un texto.'); return 1; }
          const code = await ffmpegRun(args, log, signal);
          if (code === 0) log(`→ ${dest}`);
          return code;
        }
        default:
          log(`✖ herramienta desconocida: ${tool}`);
          return 1;
      }
    });
  },

  // ── guided chat ──
  'chat:get': (dir) => ({ ...C.loadChat(dir), stages: C.STAGES }),
  'chat:reset': (dir) => ({ ...C.saveChat(dir, C.emptyChat()), stages: C.STAGES }),
  'chat:mark': (dir, mi, ai, done) => {
    const chat = C.loadChat(dir);
    const a = chat.messages[mi]?.actions?.[ai];
    if (a) a.done = done || true;
    C.saveChat(dir, chat);
    return true;
  },
  'chat:applyScript': (dir, action) => {
    const meta = P.readProject(dir);
    const patch = C.scriptPatch(action, meta.preset);
    return handlers['project:save'](dir, patch, true);
  },
  'chat:send': (dir, text) => chatSend(dir, String(text || '').trim()),
  // Only repos from the bundled catalog can be cloned, so the chat can't point the app at arbitrary URLs.
  'skills:cloneRepo': (repo) => {
    if (!loadCatalog().some((r) => r.repo === repo)) throw new Error(`repo fuera del catálogo: ${repo}`);
    return startTask(`Clonar ${repo}`, (log) => S.syncRepo(repo, log));
  },
};

let claudeBin;
const claudePath = async () => (claudeBin ??= (await which('claude')) || 'claude');

// One chat turn = one `claude -p` run, resumed by session id so the conversation keeps its context.
function chatSend(dir, text) {
  const id = nextTask++;
  const ctl = new AbortController();
  tasks.set(id, ctl);
  const emit = (kind, extra = {}) => send('chat:event', { id, kind, ...extra });
  (async () => {
    try {
      const chat = C.loadChat(dir);
      const prior = chat.messages.slice();
      chat.messages.push({ role: 'user', text, ts: Date.now() });
      C.saveChat(dir, chat);
      const system = C.buildSystemPrompt(P.readProject(dir), handlers['skills:list'](), chat.stage);
      const bin = await claudePath();

      const runTurn = async (sessionId) => {
        const out = { deltas: '', current: '', texts: [], tools: 0, session: null, result: null, raw: [] };
        const message = sessionId ? text : C.historyPreamble(prior) + text;
        const code = await runStreaming(bin, C.chatArgs({ message, system, sessionId, addDirs: [REPOS_DIR] }), {
          cwd: dir,
          signal: ctl.signal,
          onLine: (line) => {
            const ev = C.parseChatEvent(line);
            if (!ev) return;
            if (ev.kind === 'session') out.session = ev.id;
            else if (ev.kind === 'delta') {
              out.current += ev.text;
              emit('delta', { text: ev.text });
            } else if (ev.kind === 'break') {
              if (out.current) out.deltas += (out.deltas ? '\n\n' : '') + out.current;
              out.current = '';
              emit('break');
            } else if (ev.kind === 'tool') {
              out.tools++;
              emit('tool', { tools: ev.tools });
            } else if (ev.kind === 'text') out.texts.push(ev.text);
            else if (ev.kind === 'result') out.result = ev;
            else if (ev.kind === 'raw') out.raw.push(ev.text);
          },
        });
        if (out.current) out.deltas += (out.deltas ? '\n\n' : '') + out.current;
        out.code = code;
        out.full = out.deltas || out.texts.join('\n\n') || out.result?.text || '';
        return out;
      };

      let r = await runTurn(chat.sessionId);
      // A stale/expired session fails before streaming anything: start fresh with the history preamble.
      if (chat.sessionId && !r.full && !ctl.signal.aborted) {
        emit('tool', { tools: [{ name: 'nueva sesión', hint: 'la sesión anterior no se pudo reanudar' }] });
        r = await runTurn(null);
      }
      if (!r.full) throw new Error(r.raw.slice(-3).join(' ') || `claude terminó con código ${r.code}`);

      const { text: clean, actions } = C.parseActions(r.full);
      const fresh = C.loadChat(dir);
      for (const a of actions) if (a.type === 'stage' && C.STAGES.some(([k]) => k === a.stage)) fresh.stage = a.stage;
      const message = { role: 'assistant', text: clean, actions: actions.filter((a) => a.type !== 'stage'), ts: Date.now(), cost: r.result?.cost };
      fresh.messages.push(message);
      fresh.sessionId = r.session || r.result?.id || fresh.sessionId;
      C.saveChat(dir, fresh);
      emit('done', { message, index: fresh.messages.length - 1, stage: fresh.stage });
    } catch (e) {
      emit('error', { text: ctl.signal.aborted ? 'cancelado' : e.message });
    } finally {
      tasks.delete(id);
    }
  })();
  return id;
}

for (const [ch, fn] of Object.entries(handlers)) ipcMain.handle(ch, (_e, ...args) => fn(...args));

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 480,
    minHeight: 560,
    title: 'ReelForge',
    icon: join(GUI_DIR, 'icon.ico'),
    backgroundColor: '#0d0d12',
    autoHideMenuBar: true,
    webPreferences: { preload: join(GUI_DIR, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadURL('rf://app/ui/index.html');
  // Links in project content must never navigate the app window itself.
  win.webContents.setWindowOpenHandler(({ url }) => (/^https?:/.test(url) && shell.openExternal(url), { action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => url.startsWith('rf://') || e.preventDefault());
  if (process.env.REELFORGE_SCREENSHOT) {
    win.webContents.once('did-finish-load', () =>
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        writeFileSync(process.env.REELFORGE_SCREENSHOT, img.toPNG());
      }, 2500));
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('rf', (req) => {
    const file = resolveRf(req.url);
    if (!file || !existsSync(file) || statSync(file).isDirectory()) return new Response('no encontrado', { status: 404 });
    return net.fetch(pathToFileURL(file).toString(), { headers: req.headers });
  });
  createWindow();
});

app.on('window-all-closed', () => {
  for (const ctl of tasks.values()) ctl.abort();
  app.quit();
});
