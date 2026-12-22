import { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu, safeStorage, powerSaveBlocker, clipboard } from 'electron';
import { existsSync, statSync, writeFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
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
const { PROJECTS_DIR, PRESETS, REPOS_DIR, CLAUDE_SKILLS_DIR, loadCatalog } = await import('../src/config.mjs');
const P = await import('../src/project.mjs');
const { HOOKS_FILE, loadHooks, placeholders, fillHook } = await import('../src/hooks.mjs');
const { hfArgs } = await import('../src/render.mjs');
const { MODES, generate, generateViaApi, generateScenes, restyle, swapPrevious, missingPhrases, screenPhrases } = await import('../src/generate.mjs');
const LLM = await import('../src/llm.mjs');
const FL = await import('../src/freellm.mjs');
const { DIRECT } = await import('../src/direct.mjs');
const PL = await import('../src/phonelink.mjs');
const VE = await import('../src/voiceenhance.mjs');
const { vsVoices, vsSpeak, vsDeleteProfile, VS_URL, CLONE_MIN_S, CLONE_MAX_S } = await import('../src/vstudio.mjs');
const VCL = await import('../src/voiceclone.mjs');
const VT = await import('../src/voicetakes.mjs');
const QR = (await import('qrcode')).default;
const S = await import('../src/skills.mjs');
const ff = await import('../src/ffmpeg.mjs');
const VC = await import('../src/voice.mjs');
const SND = await import('../src/soundtrack.mjs');
const { runStreaming, which } = await import('../src/run.mjs');
const C = await import('../src/chat.mjs');
const PUB = await import('../src/publish.mjs');
const BOT = await import('../src/bot.mjs');
const LF = await import('../src/longform.mjs');
const { runDoctor } = await import('../src/doctor.mjs');
const { HF_BIN } = await import('../src/config.mjs');
const ST = await import('../src/styles.mjs');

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

// Last turns of the project's guided chat, so the AI buttons know what was already decided there.
function chatContext(dir, limit = 10) {
  const msgs = C.loadChat(dir).messages.filter((m) => m.text).slice(-limit);
  if (!msgs.length) return '(sin conversación)';
  return msgs.map((m) => `${m.role === 'user' ? 'Usuario' : 'Guía'}: ${m.text.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n');
}

// Writes hook, script and CTA from the project and its chat. The voice reads exactly this text.
const writeCopyPrompt = (meta, idea, chat) => `Eres guionista de reels verticales en español. Escribe el texto de este reel.
Título: ${meta.title || '-'}
Idea o petición del usuario: ${idea || '(usa el título y la conversación)'}
Duración: ${meta.duration || 30} s · Usuario: ${meta.handle || '-'}
Texto actual (mejóralo si existe, no lo ignores): hook "${meta.hook || ''}" · guion "${meta.script || ''}" · CTA "${meta.cta || ''}"
Conversación del proyecto (lo ya decidido manda):
${chat}

Reglas:
- Este mismo texto aparece en pantalla y lo lee la voz en off, palabra por palabra: escribe frases que suenen naturales dichas en voz alta.
- Hook: una frase corta que pare el scroll (se dice en 2–3 s).
- Guion: de 3 a 6 frases cortas, una idea por frase, una frase por línea. Sin emojis, sin hashtags, sin acotaciones ni indicaciones entre paréntesis.
- Longitud total (hook + guion + CTA): unas ${Math.round((meta.duration || 30) * 2.5)} palabras, para que la voz quepa en ${meta.duration || 30} s.
- CTA: una frase breve.
- No inventes cifras: si no estás seguro de un dato, dilo sin número.
Responde SOLO con un objeto JSON: {"hook": "…", "script": "frase 1\\nfrase 2\\nfrase 3", "cta": "…"}`;

// Picks the skills from the catalog that fit this reel.
const skillsPrompt = (meta, repos, chat) => `Eres director de un estudio de reels verticales animados (HTML + GSAP, render con HyperFrames).
Elige las skills del catálogo que mejor encajan con este reel: normalmente de 2 a 5 que se complementen
(una de estilo o motion, una de hook o ritmo, una de subtítulos o texto si hace falta). No elijas dos que hagan lo mismo.
Título: ${meta.title || '-'}
Hook: ${meta.hook || '-'}
Guion: ${meta.script || '-'}
CTA: ${meta.cta || '-'}
Estilo de animación: ${meta.style || '-'} · Tema: ${meta.theme || '-'} · Duración: ${meta.duration || 30} s
Pipeline actual: ${(meta.pipeline || []).join(', ') || '(vacío)'}
Conversación del proyecto:
${chat}

Catálogo (id · nombre [categoría]):
${repos.flatMap((r) => r.skills.map((s) => `- ${s.id} · ${s.labelEs || s.name}${s.category ? ` [${s.category}]` : ''}`)).join('\n')}

Responde SOLO con un objeto JSON, usando ids exactos del catálogo:
{"skills": [{"id": "<id>", "why": "por qué encaja, en una frase"}], "reason": "la idea general, en una frase"}`;

const suggestPrompt = (meta) => `Elige el estilo de animación y los elementos visuales para este reel vertical.
Título: ${meta.title}
Hook: ${meta.hook || '-'}
Guion: ${meta.script || '-'}
CTA: ${meta.cta || '-'}
Tema de color: ${meta.theme}
Estilos posibles (clave: qué es):
${Object.entries(ST.STYLES).map(([k, v]) => `- ${k}: ${v.desc}`).join('\n')}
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
  else if (kind === 'largo') base = join(LF.LONG_DIR, rest.shift() || '');
  else return null;
  const file = resolve(base, ...rest);
  if (file !== base && !file.startsWith(base + sep)) return null;
  return file;
}

let win;
const tasks = new Map();
const taskInfo = new Map(); // id → { label, since }: lets the bot watchdog see a hung task
let nextTask = 1;
const send = (ch, payload) => win && !win.isDestroyed() && win.webContents.send(ch, payload);
const catalog = () => S.allSkills(loadCatalog());
const skillById = (id) => catalog().find((s) => s.id === id);

// Every long job is a "task": its output streams to the renderer line by line and it can be aborted.
function startTask(label, fn) {
  const id = nextTask++;
  const ctl = new AbortController();
  tasks.set(id, ctl);
  taskInfo.set(id, { label, since: Date.now() });
  const log = (line) => send('task:line', { id, line });
  send('task:start', { id, label });
  (async () => {
    let code = 1;
    try {
      code = await fn(log, ctl.signal);
    } catch (e) {
      log(ctl.signal.aborted ? '⚠ cancelado' : `✖ ${e.message}`);
    }
    tasks.delete(id); taskInfo.delete(id);
    const status = ctl.signal.aborted ? 'cancelled' : code === 0 ? 'ok' : 'error';
    send('task:end', { id, label, code, status });
  })();
  return id;
}

const node = (args, cwd, log, signal) => runStreaming(process.execPath, args, { cwd, onLine: log, signal });
const hf = (cmd, dir, opts, log, signal) => node(hfArgs(cmd, dir, opts), dir, log, signal);
const ffmpegRun = (args, log, signal) =>
  runStreaming('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-stats', ...args], { onLine: log, signal });

// Mixes the voice-over of Contenido onto a video. Text and voice chosen there win; otherwise hook + guion + CTA is read.
async function narrateVideo(dir, src, meta, log, signal) {
  const vo = meta.voiceOver || {};
  const text = (vo.text || '').trim() || VC.narrationText(meta);
  if (!text) { log('✖ El reel no tiene guion, hook ni CTA que narrar.'); return 1; }
  const pick = vo.provider ? { provider: vo.provider, voice: vo.voice } : null;
  const stamp = Date.now();
  // A narration recorded before the animation (with its timings) is reused as is: the animation was timed to it.
  const ready = vo.audio && vo.audioText === text && existsSync(join(dir, 'renders', vo.audio)) ? join(dir, 'renders', vo.audio) : null;
  const audio = ready || join(dir, 'renders', `narration-${stamp}.mp3`);
  if (ready) log(`🎙 Usando la voz ya grabada (${vo.audioProvider || 'voz'}), con la que se sincronizó la animación.`);
  else {
    const code = await VC.synthesize(text, audio, { log, pick, strict: !!vo.strict }).then(() => 0, (e) => { log(`✖ ${e.message}`); return 1; });
    if (code !== 0) return code;
  }
  const dest = join(dir, 'renders', `${basename(src).replace(/.[^.]+$/, '')}-voz-${stamp}.mp4`);
  const info = await probeVideo(src).catch((e) => { log(`✖ ${e.message}`); return null; });
  if (!info) return 1;
  const spoken = await audioSeconds(audio);
  if (spoken > info.duration + 0.2) log(`⚠ La voz dura ${spoken.toFixed(1)} s y el video ${info.duration.toFixed(1)} s: el final de la voz queda cortado. Acorta el texto o alarga el reel.`);
  // Original music and sound effects, placed on the voice's phrase times (the scene changes of the animation).
  let soundtrack = null;
  if (meta.soundtrack !== false) {
    try {
      const timings = ready && Array.isArray(vo.timings) ? vo.timings : [];
      const mood = SND.moodFor([meta.title, meta.hook, text].join(' '));
      soundtrack = SND.buildSoundtrack(join(dir, 'renders', `soundtrack-${stamp}.wav`), { seconds: info.duration, timings, seed: meta.slug || meta.title, mood });
      log(`🎵 Música original (${mood}) y ${SND.cuePlan(timings, info.duration).length} efectos de sonido sobre los cambios de escena.`);
    } catch (e) { log(`⚠ No se pudo hacer la música: ${e.message}`); }
  }
  log(info.hasAudio ? '→ mezclando la voz con la música y los efectos del video' : '→ mezclando la voz con la música y los efectos');
  const mix = await ffmpegRun(ff.narrateArgs(src, audio, dest, { ...info, soundtrack }), log, signal);
  if (soundtrack) rmSync(soundtrack, { force: true });
  if (mix === 0) log(`→ ${dest}`);
  return mix;
}

const latestVideo = (dir) =>
  P.listRenders(dir).filter((f) => /\.(mp4|mov|webm)$/i.test(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

// ── publishing ──
// Skills whose SKILL.md guides the post texts. Only their text is read; nothing from the repos runs.
const POST_SKILLS = ['viral-hooks', 'papercut-hook', 'papercut-strategy', 'hook-variations', 'trial-reels'];
const postSkills = () => catalog().filter((s) => POST_SKILLS.includes(s.name) && existsSync(join(S.skillDir(s), 'SKILL.md')));
const OWN_POST_SKILL = join(APP_ROOT, 'src', 'skills-propias', 'publicar-redes', 'SKILL.md');
const publishing = new Set(); // projects with a publication running

// The renderer sends names, never free paths: only a video of this project's renders/ can be uploaded.
function publishSource(dir, name) {
  const root = resolve(dir);
  if (!root.startsWith(resolve(PROJECTS_DIR) + sep)) throw new Error('Proyecto fuera de la carpeta de ReelForge.');
  const file = P.listRenders(root).find((f) => basename(f) === name && /\.(mp4|mov|webm)$/i.test(f));
  if (!file) throw new Error('Ese video ya no está en renders/. Elige otro.');
  return file;
}
async function audioSeconds(file) {
  const out = [];
  await runStreaming('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { onLine: (l) => out.push(l) }).catch(() => {});
  return Number(out[0]) || 0;
}
async function probeVideo(file) {
  const out = [];
  const code = await runStreaming('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { onLine: (l) => out.push(l) })
    .catch(() => { throw new Error('No encuentro ffprobe (viene con FFmpeg). Instálalo y vuelve a intentarlo.'); });
  if (code !== 0) throw new Error('No se pudo leer el video: ' + out.join(' ').slice(0, 160));
  const j = JSON.parse(out.join('\n'));
  const v = j.streams.find((s) => s.codec_type === 'video');
  const a = j.streams.find((s) => s.codec_type === 'audio');
  if (!v) throw new Error('El archivo no tiene imagen.');
  return {
    width: v.width, height: v.height, duration: Number(j.format.duration) || 0, hasAudio: !!a,
    videoOk: v.codec_name === 'h264' && v.pix_fmt === 'yuv420p',
    audioOk: !a || (a.codec_name === 'aac' && a.sample_rate === '48000' && a.channels === 2),
  };
}

function projectInfo(dir) {
  const meta = P.readProject(dir);
  const renders = P.listRenders(dir)
    .map((f) => ({ path: f, name: basename(f), size: statSync(f).size, mtime: statSync(f).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return { dir, slug: basename(dir), meta, renders, latestVideo: latestVideo(dir) || null };
}

// Records the narration of the reel's phrases before the animation is made, and keeps the second where each phrase
// starts and ends. The composition is then timed to the voice instead of the voice being laid over a guess.
async function recordVoice(dir, log, { pick = null, strict = false } = {}) {
  const meta = P.readProject(dir);
  mkdirSync(join(dir, 'renders'), { recursive: true });
  const name = `narration-${Date.now()}.mp3`;
  const r = await VC.synthesizeTimed(screenPhrases(meta), join(dir, 'renders', name), { log, pick, strict, lang: meta.lang || 'es' });
  if (r.seconds > 57) log(`⚠ La voz dura ${r.seconds} s: pasa del límite de un Short. Acorta el guion.`);
  const duration = Math.min(60, Math.max(10, Math.ceil(r.seconds + 2.5)));
  P.writeProject(dir, { ...P.readProject(dir), duration, voiceOver: { ...(meta.voiceOver || {}), enabled: true, text: r.text, audioText: r.text, audio: name,
    audioProvider: r.provider, timings: r.timings, seconds: r.seconds, strict, provider: r.provider, voice: r.voice } });
  log(`🎙 Voz grabada con ${VC.PROVIDERS[r.provider].label}: ${r.seconds} s, ${r.timings.length} frases con su tiempo. El reel dura ${duration} s.`);
  return r;
}
// The timings of the recorded voice, as orders for the animation.
function timingBrief(meta) {
  const vo = meta.voiceOver || {};
  const t = vo.timings;
  if (!Array.isArray(t) || !t.length || !vo.audioText || vo.audioText !== String(vo.text || '').trim()) return '';
  const f = (x) => Number(x).toFixed(2);
  return `\n\nSINCRONÍA CON LA VOZ (obligatoria): la narración ya está grabada, dura ${vo.seconds} s y empieza en el segundo 0; la composición dura ${meta.duration} s. Cada frase entra en pantalla (su data-start y su animación de entrada en la timeline) en el segundo exacto en que la voz empieza a decirla y sigue visible al menos hasta que la voz la termina; ninguna frase aparece antes de su tiempo ni se queda la pantalla sin la frase que se está diciendo. La metáfora visual de cada frase se anima dentro de su intervalo:\n${t.map((x, i) => `${i + 1}. ${f(x.start)}–${f(x.end)} s · ${x.text}`).join('\n')}\nDespués de la última frase quedan ${Math.max(0, meta.duration - vo.seconds).toFixed(1)} s de cierre sin voz.`;
}

// ── steps shared by the buttons and the bot ──
// Writes the copy if the project has none, then builds the animation with Claude or the configured AI server.
async function generateProject(dir, { mode = 'enhance', instructions = '', creativity = 'equilibrado' } = {}, log, signal) {
  const meta = P.readProject(dir);
  const byId = Object.fromEntries(catalog().map((s) => [s.id, s]));
  const skills = (meta.pipeline || []).map((id) => byId[id]).filter(Boolean);
  // A project that already has its hook and script keeps them, so the animation uses the approved text.
  const keep = !!(String(meta.hook || '').trim() && String(meta.script || '').trim());
  log(keep ? '✍ Usando el hook y el guion ya guardados en el proyecto.' : '✍ Escribiendo hook, guion y CTA…');
  // Some free models answer with JSON under other keys; ask again once before giving up.
  let copy = {};
  if (!keep) {
    for (let i = 0; i < 2; i++) {
      copy = await LLM.askJson(copyPrompt(meta, instructions), { signal, log, agent: true });
      if (String(copy.hook || '').trim() || String(copy.script || '').trim()) break;
      log(`⚠ La respuesta no traía hook ni guion (claves: ${Object.keys(copy).join(', ') || 'ninguna'}). Reintentando…`);
    }
  }
  const hook = keep ? String(meta.hook).trim() : String(copy.hook || '').trim();
  const script = keep ? String(meta.script).trim() : String(copy.script || '').trim();
  const cta = keep ? String(meta.cta || '').trim() : String(copy.cta || '').trim();
  if (!hook && !script) throw new Error('La IA no devolvió hook ni guion.');
  const next = { ...P.readProject(dir), hook: hook || meta.hook, script: script || meta.script, cta: cta || meta.cta };
  // The voice-over reads exactly the text the animation shows, so it follows the new copy.
  const fresh = { ...next, voiceOver: { ...(next.voiceOver || {}), text: keep && next.voiceOver?.audioText ? next.voiceOver.audioText : VC.narrationText(next) } };
  P.writeProject(dir, fresh);
  log(`✔ hook: ${fresh.hook}`);
  const opts = { mode, instructions: ST.styleBrief(fresh) + ST.creativityBrief(creativity) + instructions + timingBrief(fresh), signal };
  const ai = LLM.loadLlmConfig();
  const extra = ST.styleSkills(fresh, S.allSkills(), (s) => existsSync(join(S.skillDir(s), 'SKILL.md')));
  if (extra.length && !(ai.provider !== 'claude' && ai.engine !== 'libre')) log(`🎨 Estilo ${ST.STYLES[fresh.style].label}: sigue ${extra.map((s) => s.name).join(', ')}`);
  if (ai.provider !== 'claude') return ai.engine === 'libre' ? generateViaApi(dir, fresh, { ...opts, styleGuide: styleGuide(extra) }, log) : generateScenes(dir, fresh, opts, log);
  return generate(dir, fresh, [...skills, ...extra], opts, log);
}

// Art direction of the style's skills for the engine that gets no file access: the start of each SKILL.md.
const styleGuide = (skills) => skills.map((s) => `# ${s.name}\n${readFileSync(join(S.skillDir(s), 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?\n---\n/, '').slice(0, 3000)}`).join('\n\n');

// Renders and, when "Incluir voz" is on, adds the voice: the narrated copy is the final output.
async function renderProject(dir, { quality = 'draft', format = 'mp4' } = {}, log, signal) {
  const meta = P.readProject(dir);
  const done = (code) => ({ code, video: code === 0 ? latestVideo(dir) || null : null });
  // A placeholder account name ("@tucuenta") never goes out in a video.
  const index = join(dir, 'index.html');
  if (existsSync(index)) {
    const html = readFileSync(index, 'utf8');
    const clean = P.ensureHandle(html, meta.handle, meta.duration || 30);
    if (clean !== html) { writeFileSync(index, clean); log(meta.handle ? `🏷 Cuenta ${meta.handle} en el cierre del video.` : '🧹 Quitado un nombre de cuenta de relleno (@tucuenta).'); }
  }
  const code = await hf('render', dir, { name: meta.slug, quality, format, fps: PRESETS[meta.preset]?.fps }, log, signal);
  if (code !== 0 || meta.voiceOver?.enabled === false) return done(code);
  if (format === 'gif') { log('⚠ Con GIF no se puede añadir voz: el render queda sin voz.'); return done(0); }
  if (ff.hasOwnVoice(readFileSync(join(dir, 'index.html'), 'utf8'))) {
    log('🎙 La composición ya lleva su propia voz: no se añade otra encima.');
    return done(0);
  }
  if (!VC.usableProviders().length) {
    log('⚠ No hay voz configurada en 🎙 Voz: el render queda sin voz.');
    return done(0);
  }
  const src = latestVideo(dir);
  if (!src) return done(code);
  log('🎙 Añadiendo la voz de Contenido al render final…');
  return done(await narrateVideo(dir, src, meta, log, signal));
}

// Adapts the video if a network needs it (temporary copy) and uploads it. Returns the results, or null.
async function publishVideo(dir, source, nets, posts, opts, log, signal) {
  let tmp = null;
  try {
    const info = await probeVideo(source);
    const problems = PUB.videoProblems(info, nets);
    if (problems.length) { problems.forEach((p) => log(`✖ ${p}`)); return null; }
    let file = source;
    if (!info.videoOk || !info.audioOk || !/\.mp4$/i.test(source)) {
      log('Adaptando el video a lo que piden las redes (copia temporal)…');
      tmp = join(tmpdir(), `reelforge-${Date.now()}.mp4`);
      const code = await ffmpegRun(ff.publishArgs(source, tmp, { copyVideo: info.videoOk, hasAudio: info.hasAudio }), log, signal);
      if (code !== 0) return null;
      file = tmp;
    }
    return await PUB.publishAll({ dir, source, file, networks: nets, posts, opts, log, signal });
  } finally {
    if (tmp) rmSync(tmp, { force: true });
  }
}

// ── the bot: idea → reel → quality check → posts → (approval) → upload ──
let botTask = null; // id of the running bot task
const botSend = () => send('bot:changed', { runs: BOT.listRuns(), busy: botTask != null, queue: BOT.loadSettings().queue, guide: BOT.loadGuide(), watch: watchState() });

// One ffmpeg pass that measures loudness, silences, black frames and frozen image.
async function measureVideo(file, info, signal) {
  const lines = [];
  const vf = 'blackdetect=d=0.5:pix_th=0.10,freezedetect=n=0.003:d=3';
  const args = ['-hide_banner', '-nostats', '-i', file, '-vf', vf];
  if (info.hasAudio) args.push('-af', 'silencedetect=n=-45dB:d=2.5,ebur128=peak=true');
  args.push('-f', 'null', '-');
  await runStreaming('ffmpeg', args, { onLine: (l) => lines.push(l), signal }).catch(() => 1);
  return BOT.parseMeasures(lines);
}
async function lintErrors(dir, signal) {
  const lines = [];
  await hf('lint', dir, {}, (l) => lines.push(l), signal).catch(() => 1);
  return lines.filter((l) => l.includes('✗')).length;
}

async function analyzeVideo(dir, video, log, signal) {
  const meta = P.readProject(dir);
  const info = await probeVideo(video);
  log('🔎 Midiendo volumen, silencios, negros y congelados…');
  const measures = await measureVideo(video, info, signal);
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const missing = missingPhrases(html, meta);
  const lint = await lintErrors(dir, signal);
  let review = null;
  try {
    log('🧠 La IA revisa hook, retención y claridad…');
    review = await LLM.askJson(BOT.reviewPrompt(meta, BOT.factsText(info, measures)), { signal, log });
  } catch (e) { log(`⚠ Sin revisión de la IA: ${e.message.slice(0, 160)}`); }
  const result = BOT.scoreVideo({ info, measures, lintErrors: lint, missing, review, maxSeconds: PRESETS[meta.preset]?.maxSeconds || 60, wantsAudio: meta.voiceOver?.enabled !== false });
  for (const c of result.checks) log(`${c.ok ? '✔' : c.critical ? '✖' : '⚠'} ${c.label}${c.detail ? ` · ${c.detail}` : ''}`);
  log(`📊 Puntuación: ${result.score}/100`);
  return { ...result, review, info };
}

// Base look of the bot's reels: copied from the template project when there is one.
function botBase(settings) {
  const t = settings.template && P.listProjects(PROJECTS_DIR).find((p) => basename(p.dir) === settings.template)?.meta;
  const pick = (k) => (t && t[k] != null ? { [k]: t[k] } : {});
  return { ...pick('theme'), ...pick('style'), ...pick('elements'), ...pick('handle'), ...(settings.handle && { handle: settings.handle }), ...pick('pipeline'), ...pick('endImage'),
    voiceOver: { ...(t?.voiceOver || {}), enabled: true, text: '' } };
}

async function botPipeline(run, settings, log, signal) {
  const step = (s, extra = {}) => { run = BOT.saveRun({ ...run, step: s, ...extra }); botSend(); log(`── ${s} ──`); };
  try {
    // 1 · idea
    step('idea');
    const runs = BOT.listRuns();
    const recent = runs.filter((r) => r.title && r.id !== run.id).slice(0, 25).map((r) => r.title);
    const base = botBase(settings);
    const idea = await LLM.askJson(BOT.ideaPrompt(settings, { topic: run.topic, source: run.source, recent, learned: BOT.insights(runs), handle: base.handle, extra: run.brief || '' }), { signal, log, agent: true });
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const lines = (Array.isArray(idea.script) ? idea.script : String(idea.script || '').split(/\n+/)).map(clean).filter(Boolean);
    if (!clean(idea.hook) || !lines.length) throw new Error('La IA no devolvió hook y guion para la idea.');
    log(`💡 ${clean(idea.title)} — ${clean(idea.why)}`);
    const { dir } = P.createProject({
      ...base, title: clean(idea.title) || run.topic || 'Short del bot', hook: clean(idea.hook), script: lines.join('\n'), cta: clean(idea.cta),
      duration: settings.duration, preset: 'shorts', ...(run.reference && { reference: run.reference }),
    }, { root: PROJECTS_DIR });
    const meta0 = P.readProject(dir);
    P.writeProject(dir, { ...meta0, voiceOver: { ...meta0.voiceOver, text: VC.narrationText(meta0) } });
    step('animación', { dir, title: meta0.title, hook: meta0.hook, why: clean(idea.why) });
    try { await handlers['project:suggest'](dir); } catch (e) { log(`⚠ Estilo por defecto: ${e.message.slice(0, 120)}`); }
    // The voice goes first, so the animation is built on its real timings. With "Solo ElevenLabs" on, no other voice is used.
    step('voz');
    const vp = VC.preferredVoice();
    await recordVoice(dir, log, { pick: vp, strict: !!vp && settings.voiceStrict !== false });

    // 2 · build, render and check; a low score gets one more build with the problems found
    let mode = 'rebuild', fix = '', analysis = null, video = null;
    const refLine = run.reference ? `\nAl final muestra la referencia en pantalla, pequeña y legible: ${run.reference}` : '';
    for (let attempt = 0; attempt <= settings.retries; attempt++) {
      if (attempt) log(`🔁 Intento ${attempt + 1}: la puntuación quedó baja, se corrige la animación.`);
      const g = await generateProject(dir, { mode, instructions: `Es un YouTube Short: el hook debe verse en el primer segundo.${refLine}${run.styleRules ? `\nReglas de estilo del canal: ${run.styleRules}` : ''}\n${fix}`, creativity: 'atrevido' }, log, signal);
      if (g !== 0) log('⚠ La generación terminó con avisos; se renderiza igual y el control de calidad decide.');
      step('render');
      const r = await renderProject(dir, { quality: 'standard' }, log, signal);
      if (r.code !== 0 || !r.video) throw new Error('El render falló.');
      video = r.video;
      step('análisis', { status: 'analyzing', video: basename(video) });
      analysis = await analyzeVideo(dir, video, log, signal);
      if (analysis.score >= settings.minScore && !analysis.critical) break;
      mode = 'enhance';
      fix = BOT.fixInstructions(analysis, analysis.review);
    }
    run = BOT.saveRun({ ...run, score: analysis.score, checks: analysis.checks, notes: analysis.review?.notes || [], video: basename(video) });
    if (analysis.critical || analysis.score < settings.minScore) {
      step('descartado', { status: 'rejected', error: `Puntuación ${analysis.score} < ${settings.minScore}: no se publica.` });
      return 1;
    }

    // 3 · posts
    step('textos');
    const posts = await handlers['publish:write'](dir, { networks: settings.networks, idea: run.reference ? `Incluye en la descripción la fuente: ${run.reference}` : '' });
    if (posts.youtube) posts.youtube = BOT.shortsPost(posts.youtube);
    PUB.savePosts(dir, posts);
    if (run.draft) {
      // Draft: built and checked, never published on its own.
      step('borrador · esperando aprobación', { status: 'ready' });
      log('📝 Borrador listo: no se publica. Revísalo en 🤖 Bot y pulsa Publicar solo si te gusta.');
      return 0;
    }
    if (run.toQueue || (settings.queue.enabled && !run.scheduleAt)) {
      // Into the synced queue: it goes up when the previous Short has passed its peak, in the hours that did best.
      const all = BOT.listRuns();
      const order = Math.max(0, ...BOT.queueRuns(all).map((r) => r.queueOrder ?? 0)) + 1;
      const waiting = BOT.queueRuns(all).filter((r) => r.status === 'queued').length;
      step('en cola', { status: 'queued', queued: true, queueOrder: order, scheduled: false, scheduleAt: undefined });
      log(`📥 En la cola sincronizada (puesto ${waiting + 1}): sale cuando el anterior pase su pico, en la franja que mejor funcionó (${BOT.bestHours(BOT.listRuns(), settings.queue)} h).`);
      return 0;
    }
    if (run.scheduleAt) {
      // Made from the AI guide: the plan was already approved, so it is left scheduled for its date and time.
      const at = Math.max(Date.parse(run.scheduleAt) || 0, Date.now() + 10 * 60e3);
      step('programado', { status: 'scheduled', scheduled: true, scheduleAt: new Date(at).toISOString() });
      log(`🗓 Programado para ${new Date(at).toLocaleString('es-MX', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`);
      return 0;
    }
    if (settings.approval) {
      step('esperando aprobación', { status: 'ready' });
      log('✋ Listo para publicar: revísalo en 🤖 Bot y pulsa Publicar.');
      return 0;
    }
    return await botPublish(run.id, log, signal);
  } catch (e) {
    if (!signal.aborted) BOT.saveRun({ ...run, status: 'failed', error: e.message.slice(0, 400) });
    else BOT.saveRun({ ...run, status: 'failed', error: 'Cancelado.' });
    botSend();
    throw e;
  }
}

async function botPublish(id, log, signal) {
  let run = BOT.getRun(id);
  const settings = BOT.loadSettings();
  const acc = PUB.accounts();
  const nets = settings.networks.filter((n) => acc[n]?.ready);
  const missing = settings.networks.filter((n) => !acc[n]?.ready);
  if (missing.length) log(`⚠ Sin conectar en 🔗 Redes: ${missing.map((n) => PUB.NETWORKS[n]).join(', ')}.`);
  if (!nets.length) { BOT.saveRun({ ...run, status: 'ready', error: 'Conecta YouTube en 🔗 Redes para publicar.' }); botSend(); return 1; }
  const source = publishSource(run.dir, run.video);
  const again = PUB.projectPublished(run.dir, nets);
  const todo = nets.filter((n) => !again.includes(n));
  if (!todo.length) { log('Ya estaba publicado.'); return 0; }
  run = BOT.saveRun({ ...run, status: 'publishing', step: 'publicando', error: '' }); botSend();
  const posts = PUB.loadPublish(run.dir).posts || {};
  const res = await publishVideo(run.dir, source, todo, posts, { privacy: settings.privacy, ai: settings.ai, madeForKids: false }, log, signal);
  const ok = (res || []).filter((r) => r.status === 'ok');
  const yt = ok.find((r) => r.network === 'youtube');
  BOT.saveRun({ ...run, status: ok.length ? 'published' : 'ready', step: ok.length ? 'publicado' : 'error al publicar',
    publishedAt: ok.length ? new Date().toISOString() : undefined, results: res || [], youtubeId: yt?.id || run.youtubeId,
    error: ok.length === (res || []).length ? '' : 'Alguna red falló: mira el registro.' });
  botSend();
  return ok.length && ok.length === res.length ? 0 : 1;
}

function startBot({ topic = '', source = '', reference = '', auto = false, brief = '', styleRules = '', scheduleAt = '', guideId = '', title = '', toQueue = false, draft = false } = {}) {
  if (botTask != null) throw new Error('El bot ya está trabajando en un video.');
  const settings = BOT.loadSettings();
  if (!settings.niche.trim()) throw new Error('Escribe de qué trata el canal en 🤖 Bot.');
  const t = String(topic).trim() || BOT.nextTopic(settings, BOT.listRuns());
  const run = BOT.newRun(t, { auto, source: String(source).slice(0, 3000), reference: String(reference).slice(0, 400),
    ...(brief && { brief: String(brief).slice(0, 1500) }), ...(styleRules && { styleRules: String(styleRules).slice(0, 1500) }),
    ...(scheduleAt && { scheduleAt }), ...(guideId && { guideId }), ...(title && { title }), ...(toQueue && { toQueue: true }), ...(draft && { draft: true }) });
  if (auto) BOT.setNextAt(Date.now() + settings.auto.everyHours * 3600e3);
  botTask = startTask(`🤖 Bot · ${t || 'tema libre'}`, async (log, signal) => {
    try { return await botPipeline(run, settings, log, signal); } finally { botTask = null; guideSync(); botSend(); }
  });
  botSend();
  return botTask;
}

// ── AI guide ──
// The skills the guide works with: the 100 hook formulas of viral-hooks and what the strategy/storytelling
// skills are for (their description). The channel's own style rules travel in the guide settings.
function guideSkills() {
  const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
  const hooksDb = read(join(CLAUDE_SKILLS_DIR, 'rf-viral-hooks', 'hooks-database.md'));
  const formulas = [...hooksDb.matchAll(/^\|\s*(\d{3})\s*\|\s*"([^"]+)"/gm)].map((m) => `${m[1]} ${m[2]}`);
  const cats = [...hooksDb.matchAll(/^## (Category \d+ — .+?)\s*$/gm)].map((m) => m[1]);
  const desc = (name) => {
    const t = read(join(CLAUDE_SKILLS_DIR, name, 'SKILL.md'));
    const d = t.match(/^description:\s*(.+)$/m)?.[1] || t.replace(/^---[\s\S]*?---/, '').split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) || '';
    return d ? `- ${name}: ${d.replace(/^["']|["']$/g, '').trim().slice(0, 300)}` : '';
  };
  const notes = ['rf-papercut-strategy', 'rf-storytelling', 'rf-papercut-hook', 'rf-short-form-video'].map(desc).filter(Boolean);
  return [
    formulas.length
      ? `- viral-hooks: 100 fórmulas en 10 categorías (${cats.join('; ')}). Mezcla una que pare el scroll (negación, especificidad, pregunta) con una de retención (historia, confesión, emoción); hooks de menos de 12 palabras, nativos de YouTube Shorts y en español. Fórmulas:\n${formulas.join('\n')}`
      : '- viral-hooks: hooks de menos de 12 palabras que paren el scroll.',
    ...notes,
  ].join('\n');
}
// Keeps plan items in step with their runs (built and scheduled, or failed).
function guideSync() {
  for (const it of BOT.loadGuide().plan.filter((x) => x.status === 'building')) {
    const r = it.runId && BOT.getRun(it.runId);
    if (!r) BOT.updateGuideItem(it.id, { status: 'failed', error: 'No se encontró el video del bot.' });
    else if (r.status === 'scheduled') BOT.updateGuideItem(it.id, { status: 'scheduled', at: r.scheduleAt, error: '' });
    else if (['queued', 'publishing'].includes(r.status)) BOT.updateGuideItem(it.id, { status: 'queued', error: '' });
    else if (r.status === 'failed' && /quota_exceeded|sin créditos/.test(r.error || '')) { voiceFailAt = Date.now(); BOT.updateGuideItem(it.id, { status: 'todo', runId: '', error: 'Esperando créditos de ElevenLabs.' }); }
    else if (['failed', 'rejected', 'ready'].includes(r.status)) BOT.updateGuideItem(it.id, { status: 'failed', error: r.error || 'No pasó el control de calidad.' });
  }
  // Queued items follow their run until it is on YouTube.
  for (const it of BOT.loadGuide().plan.filter((x) => x.status === 'queued')) {
    const r = it.runId && BOT.getRun(it.runId);
    if (r?.status === 'published') BOT.updateGuideItem(it.id, { status: 'published', at: r.publishedAt || it.at, error: '' });
  }
}
// ElevenLabs credits, checked every 30 min: with "Solo ElevenLabs" on, the bot does not start a reel it cannot voice.
let voiceCredits = null, voiceCreditsAt = 0, voiceFailAt = 0;
async function refreshVoiceCredits(force = false) {
  if (!force && Date.now() - voiceCreditsAt < 30 * 60e3) return voiceCredits;
  voiceCreditsAt = Date.now();
  try { voiceCredits = await VC.elevenCredits(); } catch { /* network: keep the last answer */ }
  return voiceCredits;
}
// Why the bot must wait for the voice, or '' when it can build.
function voiceBlock(settings = BOT.loadSettings()) {
  if (settings.voiceStrict === false || !VC.preferredVoice()) return '';
  if (!voiceCredits) return 'Comprobando los créditos de ElevenLabs…';
  if (voiceCredits.left >= 1200) return '';
  // Some key cannot tell its credits: try it, but wait 1 h after a reel stopped for lack of credits.
  if (voiceCredits.unknown && Date.now() - voiceFailAt > 3600e3) return '';
  const when = voiceCredits.resetAt ? new Date(voiceCredits.resetAt).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'el próximo ciclo';
  return `ElevenLabs sin créditos (${voiceCredits.left} de ${voiceCredits.limit} caracteres): los reels esperan hasta ${when}, o hasta que mejores el plan.`;
}
// Starts the next accepted plan item when the bot is free and no scheduled upload is due.
function guideTick() {
  guideSync();
  if (botTask != null || BOT.scheduleStep(BOT.listRuns()).action === 'publish') return;
  const g = BOT.loadGuide();
  const it = BOT.nextGuideItem(g);
  const wait = it ? voiceBlock() : '';
  if (g.note !== wait) { BOT.saveGuide({ note: wait }); botSend(); }
  if (!it || wait) return;
  const brief = [
    'Propuesta de la Guía IA para este video (respétala):', `- Título sugerido: ${it.title}`,
    `- Hook sugerido (${it.hookFormula || 'viral-hooks'}): ${it.hook}`, it.angle && `- Metáfora visual: ${it.angle}`,
    g.style && `Reglas de estilo del canal (obligatorias):\n${g.style}`,
  ].filter(Boolean).join('\n');
  try {
    startBot({ topic: it.topic || it.title, reference: it.reference, brief, styleRules: g.style, guideId: it.id, title: it.title, toQueue: true });
    const run = BOT.listRuns().find((r) => r.guideId === it.id && r.status === 'creating');
    BOT.updateGuideItem(it.id, { status: 'building', runId: run?.id || '', error: '' });
  } catch (e) { BOT.updateGuideItem(it.id, { status: 'failed', error: e.message }); }
  botSend();
}
// Studies the channel and the reference channels, then asks the AI for a plan with a date and time per reel.
async function guideGenerate(log, signal) {
  const settings = BOT.loadSettings();
  if (!settings.niche.trim()) throw new Error('Escribe de qué trata el canal (arriba, en Canal) y guarda.');
  const g = BOT.loadGuide();
  let mine = '';
  const refs = [];
  if (PUB.accounts().youtube?.ready) {
    log('📊 Analizando tu canal en YouTube…');
    try { const c = await PUB.youtubeChannelTop('mine', { signal }); mine = PUB.channelText(c); log(`✔ ${c.name}: ${c.videos} videos recientes, promedio ${c.avgViews} vistas`); } catch (e) { log(`⚠ Tu canal: ${e.message.slice(0, 160)}`); }
    for (const ref of g.refs.split(/\r?\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 5)) {
      log(`🔭 Canal de referencia: ${ref}`);
      try { const c = await PUB.youtubeChannelTop(ref, { max: 6, signal }); refs.push(PUB.channelText(c)); log(`✔ ${c.name}: promedio ${c.avgViews} vistas`); } catch (e) { log(`⚠ ${ref}: ${e.message.slice(0, 160)}`); }
    }
  } else log('⚠ YouTube sin conectar: la guía usa solo el historial del bot.');
  const runs = BOT.listRuns();
  const recent = [...new Set([...runs.map((r) => r.title), ...g.plan.map((x) => x.title)].filter(Boolean))].slice(0, 40);
  log('🧠 La IA aplica las skills de hooks y estrategia y arma el plan…');
  const data = await LLM.askJson(BOT.guidePrompt(settings, g, { recent, learned: BOT.insights(runs), mine, refs: refs.join('\n\n'), skills: guideSkills() }), { signal, log, agent: true });
  const items = (Array.isArray(data.items) ? data.items : []).filter((x) => x && (x.title || x.topic)).slice(0, g.count);
  if (!items.length) throw new Error('La IA no devolvió propuestas. Prueba otra vez.');
  const cur = BOT.loadGuide();
  const keep = cur.plan.filter((x) => x.status !== 'proposed');
  const taken = [...BOT.scheduledRuns(runs).filter((r) => r.status === 'scheduled').map((r) => r.scheduleAt), ...keep.filter((x) => x.status !== 'failed').map((x) => x.at)];
  const slots = BOT.planSlots(items.length, cur.slots, taken);
  const fresh = items.map((x, i) => ({ ...x, id: '', status: 'proposed', at: slots[i] || '' }));
  BOT.saveGuide({ analysis: String(data.analysis || '').slice(0, 2000), plan: [...keep, ...fresh] });
  for (const x of fresh) log(`💡 ${x.title} · "${x.hook}"`);
  log(`✔ ${fresh.length} propuesta(s). Revísalas en 🤖 Bot › Guía IA y pulsa "Crear y poner en cola".`);
  botSend();
  return 0;
}

// Views of the published Shorts, saved on each run so the next ideas learn from them.
async function refreshBotStats(signal) {
  const runs = BOT.listRuns().filter((r) => r.youtubeId);
  if (!runs.length || !PUB.accounts().youtube?.ready) return 0;
  const stats = await PUB.youtubeStats(runs.map((r) => r.youtubeId), { signal });
  for (const r of runs) if (stats[r.youtubeId]) BOT.saveRun({ ...r, stats: { youtube: stats[r.youtubeId] }, statsAt: new Date().toISOString() });
  botSend();
  return Object.keys(stats).length;
}


// ── publishing queue: one Short at a time; the next waits until the previous one had its audience ──
const queueLog = (line) => send('task:line', { id: 0, line: `🤖 Cola · ${line}` });
function queueNote(note) {
  const s = BOT.loadSettings();
  if (s.queue.note !== note) { BOT.saveSettings({ queue: { note } }); botSend(); }
}
// Adds finished projects (slug + video in renders/) to the end of the queue, in the order given.
function queueAdd(items = []) {
  const runs = BOT.listRuns();
  let order = Math.max(0, ...BOT.queueRuns(runs).map((r) => r.queueOrder ?? 0));
  const added = [];
  for (const it of items) {
    const proj = P.listProjects(PROJECTS_DIR).find((p) => basename(p.dir) === it.slug);
    if (!proj) throw new Error(`No encuentro el proyecto ${it.slug}.`);
    const video = it.video || 'final.mp4';
    publishSource(proj.dir, video);
    if (runs.some((r) => r.queued && r.dir === proj.dir && ['queued', 'publishing'].includes(r.status))) continue;
    const m = proj.meta;
    added.push(BOT.newRun(m.title, { queued: true, queueOrder: ++order, status: 'queued', step: 'en cola', dir: proj.dir, video,
      title: m.title, hook: m.hook || '', reference: String(m.reference || '').slice(0, 400) }));
  }
  botSend();
  return added.length;
}
// Programs finished projects for a set date and time each ({slug, at, video?}).
function scheduleAdd(items = []) {
  const runs = BOT.listRuns();
  const added = [];
  for (const it of items) {
    const t = Date.parse(it.at);
    if (!Number.isFinite(t)) throw new Error(`Fecha no válida para ${it.slug}.`);
    const proj = P.listProjects(PROJECTS_DIR).find((p) => basename(p.dir) === it.slug);
    if (!proj) throw new Error(`No encuentro el proyecto ${it.slug}.`);
    const video = it.video || 'final.mp4';
    publishSource(proj.dir, video);
    if (runs.some((r) => r.dir === proj.dir && ['queued', 'scheduled', 'publishing'].includes(r.status))) continue;
    const m = proj.meta;
    added.push(BOT.newRun(m.title, { scheduled: true, scheduleAt: new Date(t).toISOString(), status: 'scheduled', step: 'programado', dir: proj.dir, video,
      title: m.title, hook: m.hook || '', reference: String(m.reference || '').slice(0, 400) }));
  }
  botSend();
  return added.length;
}
function queueMove(id, dir) {
  const list = BOT.queueRuns(BOT.listRuns()).filter((r) => r.status === 'queued');
  const i = list.findIndex((r) => r.id === id), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return false;
  const [a, b] = [list[i], list[j]];
  BOT.saveRun({ ...a, queueOrder: b.queueOrder }); BOT.saveRun({ ...b, queueOrder: a.queueOrder });
  botSend();
  return true;
}

// Texts (skills-based publish:write) if missing, then the upload as public Short, category Science & Technology.
async function publishQueued(id, log, signal) {
  let run = BOT.getRun(id);
  const idle = run.scheduled ? { status: 'scheduled', step: 'programado' } : { status: 'queued', step: 'en cola' };
  const settings = BOT.loadSettings();
  const q = settings.queue;
  if (!PUB.accounts().youtube?.ready) { queueNote('Conecta YouTube en 🔗 Redes para que la cola publique.'); return 1; }
  const source = publishSource(run.dir, run.video);
  if (PUB.projectPublished(run.dir, ['youtube']).length) {
    // Keep its YouTube id and real upload time, so the queue can measure it like any other.
    const prev = PUB.loadPublish(run.dir).history.filter((x) => x.network === 'youtube' && x.id).at(-1);
    log(`Ya estaba publicado en YouTube${prev?.url ? ` (${prev.url})` : ''}: se marca como publicado.`);
    const at = run.publishedAt || prev?.at || new Date().toISOString();
    BOT.saveRun({ ...run, status: 'published', step: 'publicado', publishedAt: at,
      ...(prev && { youtubeId: prev.id, privacyNow: prev.privacy || '', ...(prev.privacy === 'public' && { publicSince: at }) }) }); botSend();
    return 0;
  }
  run = BOT.saveRun({ ...run, status: 'publishing', step: 'escribiendo textos', error: '' }); botSend();
  try {
    let posts = PUB.loadPublish(run.dir).posts || {};
    if (!posts.youtube?.title) {
      log('── textos con las skills de publicación ──');
      const idea = [run.reference && `Incluye en la descripción la fuente: ${run.reference}`, 'Es un YouTube Short de divulgación científica en español.'].filter(Boolean).join(' ');
      const w = await handlers['publish:write'](run.dir, { networks: ['youtube'], idea });
      posts = { ...posts, ...w };
    }
    if (posts.youtube) {
      posts.youtube = BOT.shortsPost(posts.youtube);
      const desc = String(posts.youtube.description || '');
      if (run.reference && !desc.includes(run.reference.slice(0, 30))) posts.youtube.description = `${desc}\n\nFuente: ${run.reference}`.slice(0, 4400);
    }
    PUB.savePosts(run.dir, posts);
    run = BOT.saveRun({ ...run, step: 'subiendo' }); botSend();
    const res = await publishVideo(run.dir, source, ['youtube'], posts, { privacy: q.privacy, category: q.category, ai: settings.ai, madeForKids: false }, log, signal);
    const yt = (res || []).find((r) => r.network === 'youtube' && r.status === 'ok');
    if (!yt) {
      BOT.saveRun({ ...run, ...idle, error: 'No se pudo subir: mira el registro. Se reintenta en la siguiente vuelta.' }); botSend();
      return 1;
    }
    const now = new Date().toISOString();
    const privacyNow = yt.privacy || q.privacy;
    BOT.saveRun({ ...run, status: 'published', step: 'publicado', publishedAt: now, youtubeId: yt.id, results: res, privacyNow,
      history: [], ...(privacyNow === 'public' && { publicSince: now }) });
    if (q.privacy === 'public' && privacyNow !== 'public') {
      queueNote(`YouTube dejó "${run.title}" como ${privacyNow}: tu proyecto de API aún no está verificado. Hazlo público en YouTube Studio; la cola lo detecta sola.`);
      log(`⚠ YouTube lo dejó ${privacyNow}.`);
    } else log(`✔ Publicado: ${yt.url}`);
    botSend();
    return 0;
  } catch (e) {
    BOT.saveRun({ ...BOT.getRun(id), ...idle, error: e.message.slice(0, 400) }); botSend();
    throw e;
  }
}

// Counters of the Short on air (every 30 min), so the queue sees when its audience peaks.
async function queueSnapshot(signal) {
  const runs = BOT.listRuns();
  const fresh = (r) => Date.now() - Date.parse(r.publishedAt || 0) < 72 * 3600e3;
  const live = [...BOT.queueRuns(runs).filter((r) => !r.evaluation), ...BOT.scheduledRuns(runs).filter(fresh)].filter((r) => r.status === 'published' && r.youtubeId);
  if (!live.length || !PUB.accounts().youtube?.ready) return 0;
  const stats = await PUB.youtubeStats(live.map((r) => r.youtubeId), { signal });
  for (const r of live) if (stats[r.youtubeId]) BOT.saveRun(BOT.addSnapshot(r, stats[r.youtubeId]));
  botSend();
  return live.length;
}

let lastSnap = 0, queueBusy = false, queueFailAt = 0;
async function queueTick({ force = false } = {}) {
  if (queueBusy) return;
  queueBusy = true;
  let again = false;
  try {
    if (force || Date.now() - lastSnap >= 30 * 60e3) { lastSnap = Date.now(); await queueSnapshot().catch((e) => queueLog(`estadísticas: ${e.message}`)); }
    const settings = BOT.loadSettings();
    // Videos programmed for a set time go first: their time is a promise.
    const sched = BOT.scheduleStep(BOT.listRuns());
    if (sched.action === 'publish') {
      if (botTask != null || Date.now() - queueFailAt < 15 * 60e3) return;
      const run = BOT.getRun(sched.id);
      queueLog(`publicando "${run.title}" (programado).`);
      botTask = startTask(`🤖 Programado · ${run.title}`, async (log, signal) => {
        try { log(sched.reason); const c = await publishQueued(sched.id, log, signal); if (c) queueFailAt = Date.now(); return c; } catch (e) { queueFailAt = Date.now(); throw e; } finally { botTask = null; botSend(); }
      });
      return;
    }
    const step = BOT.queueStep(settings, BOT.listRuns());
    if (step.action === 'evaluate') {
      const run = BOT.getRun(step.id);
      const evaluation = BOT.evaluateRun(run, BOT.listRuns(), settings.queue);
      BOT.saveRun({ ...run, evaluation, step: 'evaluado' });
      queueLog(`"${run.title}" evaluado: ${evaluation.views} vistas en ${evaluation.hours} h. ${evaluation.verdict}`);
      queueNote(`"${run.title}" evaluado. ${evaluation.verdict}`);
      again = true;
      return;
    }
    if (step.action === 'publish') {
      if (botTask != null) { queueNote('Esperando a que el bot termine su tarea para publicar el siguiente.'); return; }
      if (BOT.scheduleNear(BOT.listRuns())) { queueNote('Hay un video programado a menos de 2 h: la cola espera para no competir por la misma audiencia.'); return; }
      if (Date.now() - queueFailAt < 15 * 60e3) { queueNote('La última subida falló: se reintenta en unos minutos (mira el registro).'); return; }
      const run = BOT.getRun(step.id);
      queueNote(`Publicando "${run.title}". ${step.reason}`);
      botTask = startTask(`🤖 Cola · ${run.title}`, async (log, signal) => {
        try { log(step.reason); const c = await publishQueued(step.id, log, signal); if (c) queueFailAt = Date.now(); return c; } catch (e) { queueFailAt = Date.now(); throw e; } finally { botTask = null; botSend(); }
      });
      return;
    }
    queueNote(step.reason);
  } catch (e) { queueLog(e.message); }
  finally { queueBusy = false; if (again) setTimeout(() => queueTick(), 0); }
}

let lastStats = 0;
// ── always-on bot + watchdog ──
// While "Bot activo" is on and the app is open: the loop beats every minute, Windows is kept from suspending the
// app, and a watchdog checks every 2 min that the loop beats, no task hangs and no upload is left half-way.
let lastTickAt = 0, lastWatchAt = 0, watchNote = '', awakeId = null;
function applyActive(on = BOT.loadSettings().active) {
  if (on && awakeId == null) awakeId = powerSaveBlocker.start('prevent-app-suspension');
  if (!on && awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
}
function watchState() {
  const s = BOT.loadSettings();
  const next = BOT.nextScheduled(BOT.listRuns());
  return { active: s.active, lastTickAt, lastWatchAt, note: watchNote, awake: awakeId != null,
    next: next && { title: next.title, at: next.scheduleAt } };
}
function watchdog() {
  if (!BOT.loadSettings().active) return;
  lastWatchAt = Date.now();
  const t = botTask != null ? taskInfo.get(botTask) : null;
  const runs = BOT.listRuns();
  const w = BOT.watchdogCheck({ lastTickAt, task: t, busy: tasks.size > 0, runs });
  const notes = [];
  const say = (m) => { notes.push(m); send('task:line', { id: 0, line: `🐕 ${m}` }); };
  if (w.abort && t) {
    say(`"${t.label}" lleva ${Math.round((Date.now() - t.since) / 60e3)} min: se cancela y se reintenta.`);
    tasks.get(botTask)?.abort(); // its own finally frees the bot; the next minute's tick starts again
  }
  for (const id of w.reset) {
    const r = BOT.getRun(id);
    if (!r || !(r.scheduled || r.queued)) continue;
    BOT.saveRun({ ...r, status: r.scheduled ? 'scheduled' : 'queued', step: r.scheduled ? 'programado' : 'en cola',
      error: 'La subida se quedó a medias: comprueba en YouTube Studio que no esté ya publicado.' });
    say(`"${r.title}" se quedó subiendo sin tarea: vuelve a su lugar.`);
  }
  if (w.late.length) notes.push(`${w.late.length} programado(s) con retraso: se publican en cuanto el bot quede libre.`);
  if (w.tick) say('El ciclo del bot no respondía: se reanuda.');
  watchNote = notes.join(' ');
  if (w.tick || w.reset.length) botTick();
  botSend();
}

function botTick() {
  lastTickAt = Date.now();
  applyActive();
  if (!BOT.loadSettings().active) return;
  refreshVoiceCredits().catch(() => {});
  try {
    if (!voiceBlock() && BOT.isDue(BOT.loadSettings(), BOT.listRuns(), { busy: botTask != null })) startBot({ auto: true });
  } catch (e) { send('task:line', { id: 0, line: `🤖 ${e.message}` }); }
  if (Date.now() - lastStats > 6 * 3600e3) { lastStats = Date.now(); refreshBotStats().catch(() => {}); }
  queueTick();
  try { guideTick(); } catch (e) { send('task:line', { id: 0, line: `🧭 ${e.message}` }); }
}

function botHandlers() {
  return {
    'bot:get': () => ({ watch: watchState(), settings: BOT.loadSettings(), guide: BOT.loadGuide(), runs: BOT.listRuns(), busy: botTask != null, ranking: BOT.ranking(BOT.listRuns()),
      accounts: PUB.accounts(), projects: P.listProjects(PROJECTS_DIR).map((p) => ({ slug: basename(p.dir), title: p.meta.title })) }),
    'bot:save': (s) => BOT.saveSettings(s || {}),
    'bot:active': (on) => {
      const s = BOT.saveSettings({ active: !!on });
      applyActive(s.active);
      watchNote = '';
      if (s.active) { botTick(); watchdog(); }
      botSend();
      return watchState();
    },
    'bot:guide:save': (g) => { const out = BOT.saveGuide(g || {}); botSend(); return out; },
    'bot:guide:generate': (g) => { if (g) BOT.saveGuide(g); return startTask('🧭 Guía IA · plan de reels', (log, signal) => guideGenerate(log, signal)); },
    'bot:guide:item': (id, patch) => {
      const it = BOT.loadGuide().plan.find((x) => x.id === id);
      if (!it) throw new Error('Esa propuesta ya no existe.');
      if (!['proposed', 'failed', 'todo'].includes(it.status)) throw new Error('Esa propuesta ya se está creando.');
      const allowed = ['title', 'topic', 'hook', 'angle', 'reference', 'at'];
      const out = BOT.updateGuideItem(id, Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k))));
      botSend(); return out;
    },
    'bot:guide:accept': (ids) => {
      const list = BOT.loadGuide().plan.filter((x) => (ids || []).includes(x.id) && ['proposed', 'failed'].includes(x.status));
      const noDate = list.find((x) => !x.at);
      if (noDate) throw new Error(`Ponle fecha y hora a "${noDate.title}".`);
      for (const it of list) BOT.updateGuideItem(it.id, { status: 'todo', error: '' });
      guideTick(); botSend();
      return list.length;
    },
    'bot:guide:remove': (id) => {
      const it = BOT.loadGuide().plan.find((x) => x.id === id);
      if (it?.status === 'building') throw new Error('Se está creando: cancélalo en la lista de tareas.');
      BOT.saveGuide({ plan: BOT.loadGuide().plan.filter((x) => x.id !== id) }); botSend(); return true;
    },
    'bot:guide:clear': () => { BOT.saveGuide({ plan: BOT.loadGuide().plan.filter((x) => ['todo', 'building'].includes(x.status)) }); botSend(); return true; },
    'bot:run': (opts) => startBot(opts || {}),
    // Rebuilds the animation of a video the bot already made (same text and voice), renders and checks it again.
    // It comes back as a draft: it is never published without your OK.
    'bot:remake': (id) => {
      const run0 = BOT.getRun(id);
      if (!run0?.dir || !existsSync(run0.dir)) throw new Error('Ese video ya no tiene su proyecto.');
      if (!['ready', 'failed', 'rejected'].includes(run0.status)) throw new Error('Sólo se rehacen borradores, fallidos o descartados.');
      if (botTask != null) throw new Error('El bot ya está trabajando en un video.');
      botTask = startTask(`🎬 Rehacer · ${run0.title || run0.topic}`, async (log, signal) => {
        let run = BOT.saveRun({ ...run0, status: 'creating', step: 'rehaciendo animación', error: '', draft: true });
        botSend();
        try {
          const dir = run.dir;
          const meta = P.readProject(dir);
          const vo = meta.voiceOver || {};
          if (!vo.audio || vo.audioText !== String(vo.text || '').trim()) await recordVoice(dir, log, { pick: VC.preferredVoice() });
          const g = await generateProject(dir, { mode: 'rebuild', instructions: run.reference ? `
Al final muestra la referencia: ${run.reference}` : '' }, log, signal);
          if (g !== 0) log('⚠ La animación terminó con avisos; se renderiza igual.');
          run = BOT.saveRun({ ...run, step: 'render' }); botSend();
          const r = await renderProject(dir, { quality: 'standard' }, log, signal);
          if (r.code !== 0 || !r.video) throw new Error('El render falló.');
          run = BOT.saveRun({ ...run, status: 'analyzing', step: 'análisis', video: basename(r.video) }); botSend();
          const a = await analyzeVideo(dir, r.video, log, signal);
          BOT.saveRun({ ...run, status: 'ready', step: 'borrador rehecho · esperando aprobación', score: a.score, checks: a.checks, notes: a.review?.notes || [], video: basename(r.video) });
          log(`📝 Rehecho: ${a.score}/100. No se publica: revísalo y pulsa Publicar sólo si te gusta.`);
          return 0;
        } catch (e) {
          if (!signal.aborted) BOT.saveRun({ ...BOT.getRun(id), status: 'failed', error: e.message.slice(0, 400) });
          throw e;
        } finally { botTask = null; botSend(); }
      });
      botSend();
      return botTask;
    },
    'bot:approve': (id) => {
      const run = BOT.getRun(id);
      if (!run || !['ready'].includes(run.status)) throw new Error('Ese video no está esperando aprobación.');
      return startTask(`🤖 Publicar · ${run.title}`, (log, signal) => botPublish(id, log, signal));
    },
    'bot:reject': (id) => { const r = BOT.getRun(id); if (r) BOT.saveRun({ ...r, status: 'rejected', step: 'descartado por ti' }); botSend(); return true; },
    'bot:queue:add': (items) => queueAdd(items || []),
    'bot:queue:remove': (id) => { const r = BOT.getRun(id); if (r?.status === 'queued') BOT.saveRun({ ...r, queued: false, status: 'rejected', step: 'quitado de la cola' }); botSend(); return true; },
    'bot:queue:move': (id, dir) => queueMove(id, dir),
    'bot:queue:check': () => queueTick({ force: true }).then(() => BOT.loadSettings().queue.note),
    'bot:schedule:add': (items) => scheduleAdd(items || []),
    'bot:schedule:remove': (id) => { const r = BOT.getRun(id); if (r?.status === 'scheduled') BOT.saveRun({ ...r, scheduled: false, status: 'rejected', step: 'programación cancelada' }); botSend(); return true; },
    'bot:schedule:set': (id, at) => { const r = BOT.getRun(id); const t = Date.parse(at); if (r?.status !== 'scheduled' || !Number.isFinite(t)) throw new Error('No se puede reprogramar.'); BOT.saveRun({ ...r, scheduleAt: new Date(t).toISOString() }); botSend(); return true; },
    'bot:queue:now': (id) => {
      const r = BOT.getRun(id);
      if (!r || !['queued', 'scheduled'].includes(r.status)) throw new Error('Ese video no está en la cola.');
      if (botTask != null) throw new Error('El bot ya está trabajando.');
      botTask = startTask(`🤖 Cola · ${r.title}`, async (log, signal) => {
        try { return await publishQueued(id, log, signal); } finally { botTask = null; botSend(); }
      });
      return botTask;
    },
    'bot:stats': () => startTask('🤖 Estadísticas de YouTube', async (log, signal) => {
      const n = await refreshBotStats(signal);
      log(n ? `✔ ${n} video(s) actualizados` : 'Aún no hay Shorts publicados por el bot (o YouTube no está conectado).');
      return 0;
    }),
  };
}

// ── videos largos (16:9, más de 10 min, por capítulos) ──
let longBusy = null;
const LONG_DRAFT = () => join(LF.LONG_DIR, 'chat-nuevo.json');
async function captureThumb(id) {
  const dir = LF.projectDir(id);
  writeFileSync(join(dir, 'miniatura.html'), LF.thumbHtml(LF.loadGuion(id)));
  const w = new BrowserWindow({ show: false, width: 1280, height: 720, useContentSize: true, webPreferences: { offscreen: true, javascript: false } });
  try {
    await w.loadFile(join(dir, 'miniatura.html'));
    await new Promise((r) => setTimeout(r, 400));
    writeFileSync(join(dir, 'miniatura.jpg'), (await w.webContents.capturePage()).resize({ width: 1280, height: 720 }).toJPEG(90));
  } finally { w.destroy(); }
}
function longState(id) {
  const g = LF.loadGuion(id), dir = LF.projectDir(id);
  const has = (f) => existsSync(join(dir, f));
  return {
    guion: g, lint: LF.lintGuion(g), looks: Object.fromEntries(Object.entries(LF.LOOKS).map(([k, v]) => [k, v.label])),
    video: has('final.mp4') ? `rf://app/largo/${id}/final.mp4?t=${statSync(join(dir, 'final.mp4')).mtimeMs}` : null,
    thumb: has('miniatura.jpg') ? `rf://app/largo/${id}/miniatura.jpg?t=${statSync(join(dir, 'miniatura.jpg')).mtimeMs}` : null,
    description: has('descripcion.txt') ? readFileSync(join(dir, 'descripcion.txt'), 'utf8') : '',
    qa: has('qa.json') ? JSON.parse(readFileSync(join(dir, 'qa.json'), 'utf8')) : null,
    published: PUB.loadPublish(dir).history.filter((h) => h.status === 'ok'),
    busy: longBusy === id, dir,
  };
}
function longHandlers() {
  const guard = (id, label, fn) => {
    if (longBusy) throw new Error('Ya hay un video largo en proceso.');
    longBusy = id;
    return startTask(label, async (log, signal) => { try { return await fn(log, signal); } finally { longBusy = null; } });
  };
  return {
    'long:list': () => LF.listLong(),
    'long:get': (id) => longState(id),
    'long:save': (g) => longState(LF.saveGuion(g).id),
    'long:write': (form) => {
      if (!String(form?.topic || '').trim()) throw new Error('Escribe el tema del video.');
      return guard('…', `Guion largo: ${String(form.topic).slice(0, 40)}`, async (log, signal) => {
        const g = await LF.writeGuion(form, { askJson: LLM.askJson, signal, log });
        const l = LF.lintGuion(g);
        log(`✔ Guion "${g.title}" · ${g.chapters.length} capítulos · ~${(l.seconds / 60).toFixed(1)} min`);
        for (const e of l.errors) log(`✖ ${e}`);
        for (const w of l.warnings.slice(0, 8)) log(`⚠ ${w}`);
        send('long:changed', { id: g.id });
        return 0;
      });
    },
    'long:verify': (id) => guard(id, 'Comprobar fuentes en Crossref', async (log, signal) => {
      const g = LF.loadGuion(id);
      g.refs = await LF.verifyRefs(g.refs, { signal, log });
      LF.saveGuion(g);
      send('long:changed', { id });
      return Object.values(g.refs).every((r) => r.verified) ? 0 : 1;
    }),
    // 🎙 tu voz: una toma por frase y su mejora con IA (mismo motor que las tomas de los reels)
    'long:takes': (id) => LF.takesList(id),
    'long:take': (id, key, bytes) => {
      if (!LF.TAKE_KEY.test(key) || !LF.takesList(id).some((t) => t.key === key)) throw new Error('Esa frase ya no está en el guion.');
      const v = join(LF.projectDir(id), 'voz');
      mkdirSync(v, { recursive: true });
      for (const f of [`${key}-mejorada.mp3`, `${key}-mejorada.trim.wav`, `${key}.trim.wav`]) rmSync(join(v, f), { force: true });
      writeFileSync(join(v, `${key}.webm`), Buffer.from(bytes));
      return LF.takesList(id);
    },
    'long:untake': (id, key) => {
      if (!LF.TAKE_KEY.test(key)) throw new Error('Toma no válida.');
      const v = join(LF.projectDir(id), 'voz');
      if (existsSync(v)) for (const f of readdirSync(v)) if (f.startsWith(key)) rmSync(join(v, f), { force: true });
      return LF.takesList(id);
    },
    'long:enhance': (id, method) => {
      if (!VE.METHODS[method]) throw new Error('Método desconocido.');
      const todo = LF.takesList(id).filter((t) => t.rec);
      if (!todo.length) throw new Error('Graba al menos una frase primero.');
      return guard(id, `Mejorar tu voz · ${VE.METHODS[method].label}`, async (log) => {
        const v = join(LF.projectDir(id), 'voz');
        let ok = 0;
        for (const [i, t] of todo.entries()) {
          log(`(${i + 1}/${todo.length}) ${t.say.slice(0, 60)}`);
          const out = join(v, `${t.key}-mejorada.mp3`);
          rmSync(out, { force: true });
          try { const r = await VE.enhanceVoice(method, join(v, `${t.key}.webm`), out, { text: t.say }, log); for (const w of r.warnings || []) log(`⚠ ${w}`); ok++; } catch (e) { log(`⚠ ${e.message}`); }
        }
        log(`✔ ${ok} de ${todo.length} frases mejoradas. Escúchalas: si alguna suena peor, vuelve a grabarla.`);
        return ok ? 0 : 1;
      });
    },
    'long:build': (id) => guard(id, `Video largo: ${LF.loadGuion(id).title.slice(0, 40)}`, async (log, signal) => {
      const res = await LF.buildLong(id, { log, signal });
      log('🖼 Miniatura…');
      await captureThumb(id).catch((e) => log(`⚠ Sin miniatura: ${e.message}`));
      log('🔎 Revisión de calidad…');
      const info = await probeVideo(res.file);
      const qa = LF.scoreLong({ info, measures: await measureVideo(res.file, info, signal) });
      writeFileSync(join(LF.projectDir(id), 'qa.json'), JSON.stringify(qa, null, 2));
      for (const c of qa.checks) log(`${c.ok ? '✔' : '⚠'} ${c.label}${c.detail ? ` · ${c.detail}` : ''}`);
      send('long:changed', { id });
      return 0;
    }),
    'long:publish': (id, { privacy, title, description, tags = [], category = '27' } = {}) => {
      const dir = LF.projectDir(id), file = join(dir, 'final.mp4');
      if (!existsSync(file)) throw new Error('Primero genera el video.');
      if (!['private', 'unlisted', 'public'].includes(privacy)) throw new Error('Elige la visibilidad.');
      if (!PUB.accounts().youtube.ready) throw new Error('YouTube no está conectado: hazlo en 🔗 Redes.');
      if (PUB.alreadyPublished(dir, 'final.mp4', ['youtube']).length) throw new Error('Este video ya se subió a YouTube.');
      return guard(id, 'Subir video largo a YouTube', async (log, signal) => {
        const posts = { youtube: { title, description, hashtags: tags } };
        const [r] = await PUB.publishAll({ dir, source: file, file, networks: ['youtube'], posts, opts: { privacy, category, ai: true }, log, signal });
        if (r.status === 'ok' && existsSync(join(dir, 'miniatura.jpg'))) {
          await PUB.youtubeThumbnail(r.id, join(dir, 'miniatura.jpg'), { signal }).then(() => log('✔ Miniatura puesta'), (e) => log(`⚠ YouTube no aceptó la miniatura (el canal debe estar verificado): ${e.message.slice(0, 120)}. Súbela a mano en Studio.`));
        }
        send('long:changed', { id });
        return r.status === 'ok' ? 0 : 1;
      });
    },
    'long:open': (id) => shell.openPath(LF.projectDir(id)),
    // 💬 chat por capas (id vacío = video nuevo; el borrador vive en chat-nuevo.json hasta que existe el índice)
    'long:chatGet': (id) => (id ? LF.loadLongChat(id) : existsSync(LONG_DRAFT()) ? JSON.parse(readFileSync(LONG_DRAFT(), 'utf8')) : { layer: 'idea', messages: [] }),
    'long:chatReset': (id) => { if (id) rmSync(LF.chatPath(id), { force: true }); else rmSync(LONG_DRAFT(), { force: true }); return true; },
    'long:chat': async (id, message) => {
      message = String(message || '').trim().slice(0, 4000);
      if (!message) throw new Error('Escribe un mensaje.');
      if (longBusy) throw new Error('Ya hay un video largo en proceso; espera a que termine.');
      longBusy = id || '…';
      const lines = [];
      try {
        const chat = handlers['long:chatGet'](id);
        let g = id ? LF.loadGuion(id) : null;
        const r = await LLM.askJson(LF.longChatPrompt({ g, layer: chat.layer, messages: chat.messages, message, minutes: 12 }), { log: () => {}, agent: true });
        const out = await LF.applyLongChat(g, r.do, { askJson: LLM.askJson, log: (l) => { lines.push(l); send('long:chatLog', l); } });
        g = out.g;
        chat.messages.push({ role: 'user', text: message }, { role: 'assistant', text: String(r.reply || '…'), log: lines });
        chat.layer = out.layer || chat.layer;
        if (g) { LF.saveLongChat(g.id, chat); if (!id) rmSync(LONG_DRAFT(), { force: true }); }
        else { mkdirSync(LF.LONG_DIR, { recursive: true }); writeFileSync(LONG_DRAFT(), JSON.stringify(chat, null, 2)); }
        return { id: g?.id || null, chat };
      } finally { longBusy = null; }
    },
    // ✏ editar un capítulo en el estudio de HyperFrames (hace falta generarlo una vez)
    'long:chapters': (id) => LF.loadGuion(id).chapters.map((c) => { const d = join(LF.projectDir(id), 'caps', c.id); return { id: c.id, name: c.name, ready: existsSync(join(d, 'index.html')), edited: LF.isEdited(d) }; }),
    'long:edit': (id, chId) => {
      const d = join(LF.projectDir(id), 'caps', String(chId));
      if (!LF.loadGuion(id).chapters.some((c) => c.id === chId) || !existsSync(join(d, 'index.html'))) throw new Error('Genera el video una vez antes de editar ese capítulo.');
      return handlers['run:preview'](d);
    },
    'long:unedit': (id, chId) => {
      if (!LF.loadGuion(id).chapters.some((c) => c.id === chId)) throw new Error('Capítulo desconocido.');
      rmSync(join(LF.projectDir(id), 'caps', chId, 'index.html'), { force: true });
      return true;
    },
  };
}

const handlers = {
  'app:info': () => ({
    projectsDir: PROJECTS_DIR,
    reposDir: REPOS_DIR,
    hooksFile: existsSync(HOOKS_FILE),
    presets: PRESETS,
    themes: P.THEMES,
    customThemes: P.customThemeKeys(),
    styles: Object.fromEntries(Object.entries(ST.STYLES).map(([k, v]) => [k, { label: v.label, desc: v.desc, group: v.group, skills: v.skills }])),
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
  // ReelForge's own skills: built in, always on, nothing to clone or install.
  'skills:own': async () => {
    const ai = LLM.loadLlmConfig();
    const on = ai.provider !== 'claude' && ai.engine === 'escenas';
    const vs = await vsVoices();
    return [
      { id: 'own:escenas-freellmapi', name: 'escenas-freellmapi', labelEs: 'Escenas animadas con tu IA', category: 'freellmapi',
        state: on ? `activa · potencia ${ai.power}` : 'se activa con FreeLLMAPI, Claude API o ChatGPT + motor Escenas (🧠 IA)', on },
      { id: 'own:voz-estudio', name: 'voz-estudio', labelEs: 'Estudio de voz con IA', category: 'voz', state: 'activa en 🎙 Voz', on: true },
      { id: 'own:voz-clonada', name: 'voz-clonada', labelEs: 'Voz clonada con VoiceStudio', category: 'voz',
        state: vs.length ? `activa · ${vs.length} voz${vs.length === 1 ? '' : 'es'} en VoiceStudio` : 'abre VoiceStudio y clona tu voz en 🎙 Voz › 🧬 Clonar mi voz', on: vs.length > 0 },
      { id: 'own:publicar-redes', name: 'publicar-redes', labelEs: 'Textos para publicar en redes', category: 'publicar', state: 'activa', on: true },
    ];
  },
  'skills:describe': (id) => {
    const own = { 'own:escenas-freellmapi': 'escenas-freellmapi', 'own:publicar-redes': 'publicar-redes', 'own:voz-estudio': 'voz-estudio', 'own:voz-clonada': 'voz-clonada' }[id];
    if (own) return readFileSync(join(APP_ROOT, 'src', 'skills-propias', own, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '');
    return S.skillDescription(skillById(id));
  },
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
  // Render with the voice of Contenido: when "Incluir voz" is on, the narrated copy is the final output.
  'run:render': (dir, { quality = 'draft', format = 'mp4' } = {}) =>
    startTask(`Render ${quality} · ${format}`, async (log, signal) => (await renderProject(dir, { quality, format }, log, signal)).code),
  // Changes the animation style and redraws the reel right away, with no AI call.
  'project:undoStyle': (dir) => { swapPrevious(dir); return true; },
  'run:restyle': (dir, style) => {
    if (!ST.STYLES[style]) throw new Error('Estilo desconocido.');
    return startTask(`Estilo: ${ST.STYLES[style].label}`, (log, signal) => {
      const meta = { ...P.readProject(dir), style };
      P.writeProject(dir, meta);
      return restyle(dir, meta, { signal }, log);
    });
  },
  'run:generate': (dir, { mode = 'enhance', instructions = '', creativity = 'equilibrado' } = {}) => {
    const n = (P.readProject(dir).pipeline || []).length;
    return startTask(`Claude · ${mode}${n ? ` · ${n} skills` : ''}`, (log, signal) => generateProject(dir, { mode, instructions, creativity }, log, signal));
  },
  'themes:generate': async (description) => {
    const text = String(description || '').trim();
    if (!text) throw new Error('Describe el tema que quieres.');
    const data = await LLM.askJson(themePrompt(text));
    return P.saveCustomTheme({ name: data.name, ground: data.ground, ink: data.ink, accent: data.accent, fontKey: data.fontKey });
  },
  // Hook + script + CTA from the AI; the voice text is built from exactly the same words.
  'project:writeCopy': async (dir, form = {}) => {
    const meta = { ...P.readProject(dir), ...form };
    const data = await LLM.askJson(writeCopyPrompt(meta, String(form.idea || '').trim(), chatContext(dir)), { agent: true });
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const hook = clean(data.hook);
    const lines = Array.isArray(data.script) ? data.script : String(data.script || '').split(/\n+/);
    const script = lines.map(clean).filter(Boolean).join('\n');
    const cta = clean(data.cta);
    if (!hook && !script) throw new Error('La IA no devolvió hook ni guion. Prueba otra vez.');
    return { hook, script, cta, voice: VC.narrationText({ hook, script, cta }) };
  },
  // Skills the AI recommends for this reel. Nothing is installed here: the GUI shows them and the user applies them.
  'project:recommendSkills': async (dir) => {
    const meta = P.readProject(dir);
    const repos = handlers['skills:list']();
    const data = await LLM.askJson(skillsPrompt(meta, repos, chatContext(dir)));
    const byId = new Map(repos.flatMap((r) => r.skills.map((s) => [s.id, { ...s, repo: r.repo, cloned: r.cloned }])));
    const seen = new Set();
    const skills = (Array.isArray(data.skills) ? data.skills : [])
      .map((x) => (typeof x === 'string' ? { id: x } : x))
      .filter((x) => byId.has(x?.id) && !seen.has(x.id) && seen.add(x.id))
      .map((x) => ({ ...byId.get(x.id), why: String(x.why || '').slice(0, 200) }));
    if (!skills.length) throw new Error('La IA no eligió skills del catálogo. Prueba otra vez.');
    return { skills, reason: String(data.reason || '').slice(0, 300) };
  },
  'project:suggest': async (dir) => {
    const meta = P.readProject(dir);
    const data = await LLM.askJson(suggestPrompt(meta));
    const style = ST.STYLES[data.style] ? data.style : meta.style || 'limpio';
    const elements = (Array.isArray(data.elements) ? data.elements : []).filter((k) => ST.ELEMENTS[k]);
    P.writeProject(dir, { ...meta, style, elements });
    return { style, elements, reason: String(data.reason || '').slice(0, 400) };
  },
  'publish:accounts': () => PUB.accounts(),
  'publish:selectPage': (id) => (PUB.selectPage(id), PUB.accounts()),
  'publish:disconnect': (which) => (PUB.disconnect(which), PUB.accounts()),
  'publish:connectMeta': async (input) => { await PUB.connectMeta(input || {}); return PUB.accounts(); },
  'publish:connectYoutube': (input) => startTask('Conectar YouTube', async (log, signal) => {
    log('Se abrió tu navegador: inicia sesión en Google y elige el canal.');
    log(`✔ Canal conectado: ${await PUB.connectYoutube(input || {}, (u) => shell.openExternal(u), { signal })}`);
    return 0;
  }),
  'publish:get': (dir) => ({
    ...PUB.loadPublish(dir), accounts: PUB.accounts(), networks: PUB.NETWORKS,
    skills: postSkills().map((s) => ({ id: s.id, name: s.name, labelEs: s.labelEs })),
  }),
  'publish:savePosts': (dir, posts) => (PUB.savePosts(dir, posts), true),
  // Texts for each network, guided by ReelForge's own publicar-redes skill plus the ones the user ticked.
  'publish:write': async (dir, { networks = [], skills = [], idea = '' } = {}) => {
    const nets = networks.filter((n) => PUB.NETWORKS[n]);
    if (!nets.length) throw new Error('Elige al menos una red.');
    // Claude gets the prompt as a command-line argument, which Windows limits to 32k characters.
    const picked = postSkills().filter((s) => skills.includes(s.id)).slice(0, 4);
    const guides = [{ name: 'publicar-redes', text: readFileSync(OWN_POST_SKILL, 'utf8') },
      ...picked.map((s) => ({ name: s.name, text: readFileSync(join(S.skillDir(s), 'SKILL.md'), 'utf8').slice(0, 3500) }))];
    const data = await LLM.askJson(PUB.postsPrompt(P.readProject(dir), nets, chatContext(dir), guides, String(idea).slice(0, 1000)));
    const posts = { ...PUB.loadPublish(dir).posts };
    for (const n of nets) {
      const d = data[n];
      if (!d?.description && !d?.title) throw new Error(`La IA no escribió el texto de ${PUB.NETWORKS[n]}. Prueba otra vez.`);
      posts[n] = { title: String(d.title || ''), description: String(d.description || ''), hashtags: PUB.cleanPost(n, d).tags.map((t) => `#${t}`).join(' ') };
    }
    PUB.savePosts(dir, posts);
    return posts;
  },
  // Called before the confirmation, so the user sees problems and repeats before anything is uploaded.
  'publish:check': async (dir, { video, networks = [] }) => {
    const info = await probeVideo(publishSource(dir, video));
    return { info, problems: PUB.videoProblems(info, networks), repeated: PUB.alreadyPublished(dir, video, networks) };
  },
  'run:publish': (dir, { video, networks = [], posts = {}, opts = {}, repeat = false } = {}) => {
    const source = publishSource(dir, video);
    const nets = [...new Set(networks)].filter((n) => PUB.NETWORKS[n]);
    const acc = PUB.accounts();
    if (!nets.length) throw new Error('Elige al menos una red.');
    for (const n of nets) {
      if (!acc[n].ready) throw new Error(`${PUB.NETWORKS[n]} no está conectado: hazlo en 🔗 Redes.`);
      if (n === 'youtube' && !PUB.cleanPost(n, posts[n]).title) throw new Error('YouTube necesita un título.');
    }
    if (!['private', 'unlisted', 'public'].includes(opts.privacy)) throw new Error('Elige la visibilidad de YouTube.');
    const again = PUB.alreadyPublished(dir, video, nets);
    if (again.length && !repeat) throw new Error(`Este video ya se publicó en: ${again.map((n) => PUB.NETWORKS[n]).join(', ')}.`);
    const key = resolve(dir);
    if (publishing.has(key)) throw new Error('Ya hay una publicación en marcha para este proyecto.');
    publishing.add(key);
    return startTask(`Publicar en ${nets.map((n) => PUB.NETWORKS[n]).join(', ')}`, async (log, signal) => {
      try {
        const res = await publishVideo(dir, source, nets, posts, opts, log, signal);
        return res && res.every((r) => r.status === 'ok') ? 0 : 1;
      } finally {
        publishing.delete(key);
      }
    });
  },
  ...botHandlers(),
  ...longHandlers(),
  'run:syncSkills': () =>
    startTask('Sincronizar repos de skills', async (log) => {
      const res = await S.syncAll(log);
      const bad = Object.values(res).filter((c) => c !== 0).length;
      log(`${bad ? '⚠' : '✔'} ${Object.keys(res).length - bad}/${Object.keys(res).length} repos listos`);
      return bad ? 1 : 0;
    }),
  'run:doctor': () => startTask('Doctor', (log) => runDoctor(log)),
  'llm:get': () => ({ ...LLM.maskedLlmConfig(), providers: LLM.LLM_PROVIDERS, directInfo: Object.fromEntries(Object.entries(DIRECT).map(([id, d]) => [id, { label: d.label, hint: d.hint, models: d.models }])), engines: LLM.ENGINES, powers: LLM.POWERS }),
  'llm:max': async () => {
    await FL.ensureLocal();
    const cfg = LLM.loadLlmConfig();
    if (cfg.provider !== 'openai') throw new Error('Elige primero FreeLLMAPI como motor y guarda.');
    const model = await LLM.bestModels();
    LLM.saveLlmConfig({ ...cfg, model, engine: 'escenas', power: 'maxima', budget: 300, fusion: true });
    return { model, budget: 300, restarted: false };
  },
  'llm:direct-models': (id, key) => { if (!DIRECT[id]) throw new Error('Motor desconocido.'); return LLM.listDirect(id, key); },
  'llm:direct-key-page': (id) => shell.openExternal(DIRECT[id].keyUrl),
  'llm:save': (input) => { LLM.saveLlmConfig(input); return LLM.maskedLlmConfig(); },
  'llm:test': () => FL.ensureLocal().catch(() => {}).then(() => LLM.testLlm()).then((r) => r, (e) => ({ ok: false, detail: e.message })),
  // FreeLLMAPI desktop app on this PC: status, one-click install + link, start, and its dashboard.
  'fl:status': () => FL.flStatus(),
  'fl:setup': () => startTask('FreeLLMAPI', async (log, signal) => {
    try {
      const t = await FL.setup(log, signal);
      // Linked but empty: open its panel so the user can add a free provider key right away.
      if (!t.ok || /0 modelos/.test(t.detail || '')) { log('🔑 Abriendo el panel de FreeLLMAPI: agrega al menos una clave gratis (Groq o Google) en «Keys».'); shell.openExternal(`http://127.0.0.1:${FL.flPort()}`); }
      return t.ok ? 0 : 1;
    } catch (e) { log(`✖ ${e.message}`); return 1; }
  }),
  'fl:start': () => startTask('FreeLLMAPI', async (log) => {
    try { const port = await FL.start(log); await FL.link(port); log('✔ FreeLLMAPI encendido y vinculado.'); return 0; } catch (e) { log(`✖ ${e.message}`); return 1; }
  }),
  'fl:dashboard': () => shell.openExternal(`http://127.0.0.1:${FL.flPort()}`),
  'fl:test': async () => { await FL.ensureLocal().catch(() => {}); return LLM.testLlm().then((r) => r, (e) => ({ ok: false, detail: e.message })); },
  // ReelForge Móvil: relay on the Wi-Fi + one-time pairing code (and a QR with the same data).
  'phone:status': () => PL.relayStatus(),
  'phone:pair': async () => { const st = await PL.pairPhone(); return { ...st, qr: await QR.toDataURL(st.qrText, { margin: 1, width: 260, color: { dark: '#0b0709', light: '#ffffff' } }) }; },
  // The key goes straight to the clipboard: it is never shown in the window.
  'phone:copy-key': async () => { clipboard.writeText(await PL.webKey()); return PL.relayStatus(); },
  'phone:copy-ip': (ip) => { if (!/^[\d.]{7,15}$/.test(String(ip))) throw new Error('IP inválida.'); clipboard.writeText(ip); return true; },
  'phone:stop': () => PL.stopRelay(),
  // Claude Code uses the login of the `claude` CLI on this PC; this reports whether that login exists.
  'llm:claude': async () => {
    const bin = await which('claude');
    if (!bin) return { installed: false, loggedIn: false, method: '' };
    const out = [];
    await runStreaming(bin, ['auth', 'status'], { onLine: (l) => out.push(l) }).catch(() => 1);
    const txt = out.join('\n');
    return { installed: true, loggedIn: /"loggedIn":\s*true/.test(txt), method: (txt.match(/"authMethod":\s*"([^"]+)"/) || [])[1] || '' };
  },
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
  // 🧬 Clonar voz en VoiceStudio (src/voiceclone.mjs). El audio sólo va a VoiceStudio en esta PC.
  'vclone:status': async () => {
    const voices = await vsVoices();
    let online = voices.length > 0;
    if (!online) { try { online = (await fetch(`${VS_URL}/v1/audio/voices`, { signal: AbortSignal.timeout(2500) })).ok; } catch {} }
    return { online, url: VS_URL, voices, script: VCL.CLONE_SCRIPT, min: CLONE_MIN_S, max: CLONE_MAX_S };
  },
  'vclone:create': (bytes, opts = {}) => VCL.cloneVoice({ ...opts, bytes }),
  'vclone:fromTake': async (dir, name, opts = {}) => VCL.cloneVoice({ ...opts, bytes: readFileSync(VT.takeFile(dir, name)), mime: name.replace(/^.*\./, 'audio/') }),
  'vclone:test': async (voice, text) => new Uint8Array(await vsSpeak({ voice, text: String(text || '').slice(0, 300) || 'Hola, así suena mi voz clonada en ReelForge.' })),
  'vclone:delete': (id) => vsDeleteProfile(id),
  'vclone:site': () => shell.openExternal('https://github.com/hyqskevin/VoiceStudio'),
  // 🎙 Voz: teleprompter, tomas grabadas y su mejora (src/voicetakes.mjs).
  'vrec:info': (dir) => VT.takesInfo(dir),
  'vrec:save': (dir, bytes, opts) => VT.saveTake(dir, bytes, opts),
  'vrec:delete': (dir, name) => VT.deleteTake(dir, name),
  'vrec:use': (dir, name) => VT.useTake(dir, name),
  'vrec:engine': async () => ({ ...(await VE.engineStatus()), plan: VE.INSTALL_PLAN, methods: Object.fromEntries(Object.entries(VE.METHODS).map(([k, v]) => [k, v.label])) }),
  'vrec:install': () => startTask('Instalar motor de mejora de voz', async (log) => {
    for (const x of VE.INSTALL_PLAN) log(`• ${x}`);
    const st = await VE.installEngine(log);
    log(st.ready.dereverb ? '✔ Listo: «Quitar eco» funciona sin internet.' : '⚠ Instalado a medias: revisa los mensajes de arriba.');
    for (const w of st.warnings) log(`⚠ ${w}`);
    return st.ready.dereverb ? 0 : 1;
  }),
  'vrec:enhance': (dir, name, method, opts = {}) => {
    VT.takeFile(dir, name);
    return startTask(`Mejorar voz · ${VE.METHODS[method]?.label || method}`, async (log) => {
      const r = await VT.enhanceTake(dir, name, method, opts, log);
      for (const w of r.warnings) log(`⚠ ${w}`);
      log(`✔ ${r.name} · ${r.attribution}`);
      log('El resultado es automático: escúchalo y compáralo con la original antes de usarlo.');
      return 0;
    });
  },
  // Narrates a finished video with the voice-over of Contenido (text and voice chosen there).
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
      const route = LLM.claudeCliRoute();
      // The CLI retries a dead gateway for minutes; check FreeLLMAPI first so a stopped server fails right away.
      if (route.model && !route.env.ANTHROPIC_API_KEY) {
        await FL.ensureLocal().catch(() => {});
        Object.assign(route, LLM.claudeCliRoute());
        await LLM.testLlm().catch((e) => {
          throw new Error(`${route.label} no responde (${e.cause?.code || e.message}). Enciende FreeLLMAPI o elige Claude en Configuración › IA generativa.`);
        });
      }

      const runTurn = async (sessionId) => {
        const out = { deltas: '', current: '', texts: [], tools: 0, session: null, result: null, raw: [] };
        const message = sessionId ? text : C.historyPreamble(prior) + text;
        const code = await runStreaming(bin, C.chatArgs({ message, system, sessionId, addDirs: [REPOS_DIR], model: route.model }), {
          cwd: dir,
          env: route.env,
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
      if (!r.full) throw new Error(`${route.label}: ${r.raw.slice(-3).join(' ') || `terminó con código ${r.code}`}`);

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
  // ReelForge works with FreeLLMAPI: if it is linked, start its local server now so the first request does not wait.
  FL.ensureLocal().catch(() => {});
  // Tokens that can post in the user's name are stored encrypted with the Windows account (DPAPI).
  if (safeStorage.isEncryptionAvailable()) PUB.setVault({
    encrypt: (s) => safeStorage.encryptString(s).toString('base64'),
    decrypt: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')),
  });
  Menu.setApplicationMenu(null);
  // The bot: runs left half-way are closed, and the schedule is checked every minute while the app is open.
  BOT.closeStaleRuns();
  setInterval(botTick, 60e3);
  setInterval(watchdog, 2 * 60e3);
  setTimeout(botTick, 15e3);
  protocol.handle('rf', (req) => {
    const file = resolveRf(req.url);
    if (!file || !existsSync(file) || statSync(file).isDirectory()) return new Response('no encontrado', { status: 404 });
    return net.fetch(pathToFileURL(file).toString(), { headers: req.headers });
  });
  createWindow();
  PL.resume();
});

app.on('window-all-closed', () => {
  for (const ctl of tasks.values()) ctl.abort();
  app.quit();
});
