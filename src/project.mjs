import { mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync, readdirSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECTS_DIR, PRESETS, GSAP_FILE, HOME } from './config.mjs';

// Fonts a theme may use. Custom themes store the key, never raw CSS, so nothing unsafe reaches index.html.
export const THEME_FONTS = {
  sans: { label: 'Sans moderna', css: '"Inter", "Segoe UI", sans-serif' },
  humanist: { label: 'Humanista', css: '"Segoe UI", Tahoma, Verdana, sans-serif' },
  serif: { label: 'Serif editorial', css: 'Georgia, "Times New Roman", serif' },
  mono: { label: 'Monoespaciada', css: '"Cascadia Mono", Consolas, "Courier New", monospace' },
  black: { label: 'Display pesada', css: '"Arial Black", Impact, sans-serif' },
  impact: { label: 'Impacto', css: 'Impact, "Arial Narrow", sans-serif' },
  script: { label: 'Cursiva', css: '"Segoe Script", "Brush Script MT", cursive' },
  rounded: { label: 'Redondeada', css: '"Trebuchet MS", "Segoe UI", sans-serif' },
};

const BUILTIN_THEMES = {
  noche: { ground: '#0b0b10', ink: '#f5f3ee', accent: '#ff4d2e', font: THEME_FONTS.sans.css },
  papel: { ground: '#f1ece1', ink: '#1b1a17', accent: '#2f5bff', font: THEME_FONTS.serif.css },
  neon: { ground: '#050014', ink: '#e9fffb', accent: '#00ffa3', font: THEME_FONTS.black.css },
  sol: { ground: '#fff4d6', ink: '#2a1a00', accent: '#ff8a00', font: THEME_FONTS.rounded.css },
  bosque: { ground: '#0f2418', ink: '#e8f5e4', accent: '#7bd389', font: THEME_FONTS.humanist.css },
  oceano: { ground: '#06213a', ink: '#e6f4ff', accent: '#2ec4ff', font: THEME_FONTS.sans.css },
  rosa: { ground: '#2a0f1f', ink: '#ffe9f3', accent: '#ff5fa2', font: THEME_FONTS.rounded.css },
  vino: { ground: '#2b0a14', ink: '#f7e7dc', accent: '#e0a458', font: THEME_FONTS.serif.css },
  menta: { ground: '#e9fbf4', ink: '#0d3b2e', accent: '#00a87e', font: THEME_FONTS.sans.css },
  terminal: { ground: '#000000', ink: '#33ff66', accent: '#33ff66', font: THEME_FONTS.mono.css },
  carbon: { ground: '#1a1a1a', ink: '#f0f0f0', accent: '#d4af37', font: THEME_FONTS.humanist.css },
  cielo: { ground: '#dff1ff', ink: '#0b2540', accent: '#ff6b6b', font: THEME_FONTS.rounded.css },
  brutal: { ground: '#ffe600', ink: '#000000', accent: '#ff0055', font: THEME_FONTS.impact.css },
  pastel: { ground: '#f6e7ff', ink: '#3b2456', accent: '#b57bff', font: THEME_FONTS.script.css },
};

export const THEMES = { ...BUILTIN_THEMES };
export const BUILTIN_THEME_KEYS = Object.keys(BUILTIN_THEMES);
const CUSTOM_FILE = join(HOME, 'themes.json');
const HEX = /^#[0-9a-f]{6}$/i;

const readCustomFile = () => {
  try {
    const data = JSON.parse(readFileSync(CUSTOM_FILE, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
};

// Custom themes live in ~/ReelForge/themes.json and are merged into THEMES on load.
function applyCustomThemes() {
  for (const k of Object.keys(THEMES)) if (!BUILTIN_THEME_KEYS.includes(k)) delete THEMES[k];
  for (const [k, t] of Object.entries(readCustomFile())) {
    if (BUILTIN_THEME_KEYS.includes(k) || !HEX.test(t.ground) || !HEX.test(t.ink) || !HEX.test(t.accent)) continue;
    THEMES[k] = { ground: t.ground, ink: t.ink, accent: t.accent, font: THEME_FONTS[t.fontKey]?.css ?? THEME_FONTS.sans.css };
  }
}
applyCustomThemes();

export const customThemeKeys = () => Object.keys(THEMES).filter((k) => !BUILTIN_THEME_KEYS.includes(k));

export function saveCustomTheme({ name, ground, ink, accent, fontKey }) {
  const key = slugify(String(name || ''));
  if (!key || key === 'reel') throw new Error('Pon un nombre para el tema.');
  if (BUILTIN_THEME_KEYS.includes(key)) throw new Error(`“${key}” es un tema integrado; elige otro nombre.`);
  if (![ground, ink, accent].every((c) => HEX.test(c))) throw new Error('Colores no válidos.');
  if (!THEME_FONTS[fontKey]) throw new Error('Fuente no válida.');
  const all = readCustomFile();
  all[key] = { ground, ink, accent, fontKey };
  mkdirSync(HOME, { recursive: true });
  const tmp = CUSTOM_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
  renameSync(tmp, CUSTOM_FILE);
  applyCustomThemes();
  return key;
}

export function deleteCustomTheme(key) {
  if (BUILTIN_THEME_KEYS.includes(key)) throw new Error('Los temas integrados no se pueden borrar.');
  const all = readCustomFile();
  delete all[key];
  writeFileSync(CUSTOM_FILE, JSON.stringify(all, null, 2) + '\n');
  applyCustomThemes();
}

export function slugify(text) {
  const s = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || 'reel';
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function splitScript(script) {
  return script
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter(Boolean);
}

// Hook / body / CTA timing: hook 3s, CTA 2.5s, body gets the rest split evenly per line.
export function buildTimeline({ duration, lines }) {
  const hook = { start: 0, duration: 3 };
  const cta = { start: Math.max(duration - 2.5, 3.5), duration: 2.5 };
  const bodyStart = hook.duration;
  const bodyLen = Math.max(cta.start - bodyStart, 0.5);
  const per = bodyLen / Math.max(lines.length, 1);
  const body = lines.map((text, i) => ({ text, start: round(bodyStart + i * per), duration: round(per) }));
  return { hook, body, cta };
}

const round = (n) => Math.round(n * 1000) / 1000;

export function renderIndexHtml(meta) {
  const preset = PRESETS[meta.preset] ?? PRESETS.reels;
  const theme = THEMES[meta.theme] ?? THEMES.noche;
  const lines = splitScript(meta.script || '');
  const t = buildTimeline({ duration: meta.duration, lines });
  const bodyClips = t.body
    .map(
      (b, i) =>
        `      <p id="line-${i}" data-hf-id="line-${i}" class="clip line" data-start="${b.start}" data-duration="${b.duration}" data-track-index="1">${esc(b.text)}</p>`,
    )
    .join('\n');
  const bodyTweens = t.body
    .map(
      (b, i) =>
        `      tl.fromTo("#line-${i}", { opacity: 0, y: 60, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: "power3.out" }, ${b.start});`,
    )
    .join('\n');
  // Logo/image that closes the reel: fills the last 3 s (or less on very short reels) and fades in.
  const endStart = round(Math.max(0, (Number(meta.duration) || 15) - 3));
  const endDur = round((Number(meta.duration) || 15) - endStart);
  const endLogo = meta.endImage
    ? `      <section id="end-logo" data-hf-id="end-logo" class="clip scene" data-start="${endStart}" data-duration="${endDur}" data-track-index="4"><img src="${esc(meta.endImage)}" alt="" /></section>\n`
    : '';
  const endLogoTween = meta.endImage
    ? `      tl.fromTo("#end-logo img", { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.5, ease: "power3.out" }, ${endStart});\n`
    : '';

  return `<!doctype html>
<html lang="${esc(meta.lang || 'es')}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${preset.width}, height=${preset.height}" />
    <title>${esc(meta.title)}</title>
    <script src="assets/gsap.min.js"></script>
    <style>
      :root {
        --ground: ${theme.ground};
        --ink: ${theme.ink};
        --accent: ${theme.accent};
        --font-display: ${theme.font};
      }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${preset.width}px; height: ${preset.height}px; overflow: hidden; background: var(--ground); }
      #root { position: relative; width: 100%; height: 100%; font-family: var(--font-display); color: var(--ink); }
      .scene { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 0 90px; text-align: center; }
      #hook-text { font-size: ${Math.round(preset.width / 11)}px; font-weight: 800; line-height: 1.05; letter-spacing: -0.03em; }
      #hook-bar { width: 0; height: 14px; margin-top: 48px; background: var(--accent); border-radius: 7px; }
      .line { position: absolute; left: 90px; right: 90px; top: 50%; transform: translateY(-50%); font-size: ${Math.round(preset.width / 16)}px; font-weight: 700; line-height: 1.15; text-align: center; }
      #cta-text { font-size: ${Math.round(preset.width / 13)}px; font-weight: 800; }
      #cta-pill { margin-top: 40px; padding: 22px 54px; border-radius: 999px; background: var(--accent); color: var(--ground); font-size: ${Math.round(preset.width / 24)}px; font-weight: 800; }
      #progress { position: absolute; left: 0; bottom: 0; height: 10px; width: 100%; background: var(--accent); transform-origin: left center; }
      #end-logo { background: var(--ground); z-index: 10; }
      #end-logo img { max-width: 60%; max-height: 40%; object-fit: contain; }
    </style>
  </head>
  <body>
    <div id="root" data-hf-id="root" data-composition-id="main" data-start="0" data-duration="${meta.duration}" data-width="${preset.width}" data-height="${preset.height}">
      <section id="hook" data-hf-id="hook" class="clip scene" data-start="${t.hook.start}" data-duration="${t.hook.duration}" data-track-index="0">
        <h1 id="hook-text" data-hf-id="hook-text">${esc(meta.hook || meta.title)}</h1>
        <div id="hook-bar" data-hf-id="hook-bar"></div>
      </section>
${bodyClips}
      <section id="cta" data-hf-id="cta" class="clip scene" data-start="${t.cta.start}" data-duration="${t.cta.duration}" data-track-index="2">
        <h2 id="cta-text" data-hf-id="cta-text">${esc(meta.cta || 'Síguenos para más')}</h2>
        <div id="cta-pill" data-hf-id="cta-pill">${esc(meta.handle || '')}</div>
      </section>
${endLogo}      <div id="progress" data-hf-id="progress" class="clip" data-start="0" data-duration="${meta.duration}" data-track-index="3"></div>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      tl.fromTo("#hook-text", { opacity: 0, y: 80, filter: "blur(10px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.5, ease: "power4.out" }, 0);
      tl.fromTo("#hook-bar", { width: 0 }, { width: 360, duration: 0.6, ease: "power2.inOut" }, 0.35);
${bodyTweens}
      tl.fromTo("#cta-text", { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)" }, ${t.cta.start});
      tl.fromTo("#cta-pill", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.4, ease: "power3.out" }, ${round(t.cta.start + 0.2)});
${endLogoTween}      tl.fromTo("#progress", { scaleX: 0 }, { scaleX: 1, duration: ${meta.duration}, ease: "none" }, 0);
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
}

const HF_JSON = {
  $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
  registry: 'https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry',
  paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' },
  media: { autoProxy: true },
};

export function defaultMeta(partial = {}) {
  const preset = PRESETS[partial.preset] ? partial.preset : 'reels';
  return {
    title: 'Mi reel',
    hook: '',
    script: '',
    cta: 'Síguenos para más',
    handle: '',
    preset,
    theme: 'noche',
    style: 'limpio',
    elements: [],
    duration: 15,
    lang: 'es',
    pipeline: [],
    music: null,
    captions: null,
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

export function createProject(partial, { root = PROJECTS_DIR } = {}) {
  const meta = defaultMeta(partial);
  meta.duration = Math.min(Math.max(Number(meta.duration) || 15, 6), PRESETS[meta.preset].maxSeconds);
  let slug = slugify(meta.title);
  let dir = join(root, slug);
  for (let n = 2; existsSync(dir); n++) dir = join(root, `${slug}-${n}`);
  meta.slug = dir.split(/[\\/]/).pop();
  mkdirSync(join(dir, 'assets'), { recursive: true });
  mkdirSync(join(dir, 'compositions'), { recursive: true });
  mkdirSync(join(dir, 'renders'), { recursive: true });
  copyFileSync(GSAP_FILE, join(dir, 'assets', 'gsap.min.js'));
  writeFileSync(join(dir, 'hyperframes.json'), JSON.stringify(HF_JSON, null, 2) + '\n');
  writeProject(dir, meta);
  regenerateIndex(dir, meta);
  writeFileSync(join(dir, 'CLAUDE.md'), CLAUDE_MD);
  return { dir, meta };
}

export function writeProject(dir, meta) {
  writeFileSync(join(dir, 'reelforge.json'), JSON.stringify(meta, null, 2) + '\n');
}

// Re-renders the scaffold from reelforge.json. Only safe while the user has not hand-edited index.html.
export function regenerateIndex(dir, meta) {
  writeFileSync(join(dir, 'index.html'), renderIndexHtml(meta));
}

export function readProject(dir) {
  return JSON.parse(readFileSync(join(dir, 'reelforge.json'), 'utf8'));
}

export function listProjects(root = PROJECTS_DIR) {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .map((name) => join(root, name))
    .filter((d) => existsSync(join(d, 'reelforge.json')))
    .map((dir) => ({ dir, meta: readProject(dir), mtime: statSync(join(dir, 'reelforge.json')).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

// Voice recordings (take-*.webm) also live in renders/, but they are not videos.
export function listRenders(dir) {
  const r = join(dir, 'renders');
  if (!existsSync(r)) return [];
  return readdirSync(r).filter((f) => /\.(mp4|webm|mov|gif|png|jpg)$/i.test(f) && !/^take-\d/.test(f)).map((f) => join(r, f));
}

const srtTime = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

// Uses the scaffold's own timeline, so burned-in subtitles line up with the template.
export function buildSrt(meta) {
  const duration = Number(meta.duration) || 15;
  const { hook, body, cta } = buildTimeline({ duration, lines: splitScript(meta.script || '') });
  const cues = [meta.hook && { ...hook, text: meta.hook }, ...body, meta.cta && { ...cta, text: meta.cta }].filter(Boolean);
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.start + c.duration)}\n${c.text}\n`).join('\n');
}

const CLAUDE_MD = `# Proyecto ReelForge (HyperFrames)

Composición vertical HTML + GSAP que HyperFrames renderiza a MP4.

Reglas:
- index.html es la composición raíz (\`data-composition-id="main"\`). Cada elemento animado lleva \`class="clip"\`, \`data-start\`, \`data-duration\`, \`data-track-index\` y un \`data-hf-id\` único.
- Animaciones sólo en la timeline pausada \`window.__timelines["main"]\` con \`fromTo\`. Nada de \`setTimeout\`, \`requestAnimationFrame\` ni \`.play()\`.
- GSAP se carga desde \`assets/gsap.min.js\` (sin CDN). Los medios van en \`assets/\`.
- Video: \`<video muted playsinline>\`; con sonido propio añade \`data-has-audio="true"\`. Música/voz: \`<audio data-volume="0.5">\`.
- Las sub-composiciones van en \`compositions/*.html\` como \`<template>\` y se montan con \`data-composition-src\`.
- Verifica con \`hyperframes lint\` y \`hyperframes check\` antes de terminar.
- reelforge.json guarda título, hook, guion, preset y pipeline de skills: mantenlo al día si cambias el texto.
`;

// The channel's account goes on the closing frames of every reel. Placeholders are replaced; an empty slot meant
// for the account is filled; when the composition has neither, a centred line is added for the last seconds.
export function ensureHandle(html, handle, duration = 30) {
  const h = String(handle || '').trim();
  let out = html.replace(/@(tu_?cuenta|tuusuario|tu_?usuario|usuario|handle)\b/gi, h);
  if (!h || out.includes(h)) return out;
  const slot = /(<(div|p|span|h\d)\b[^>]*\bid="[^"]*handle[^"]*"[^>]*>)\s*(<\/\2>)/i;
  if (slot.test(out)) return out.replace(slot, `$1${h}$3`);
  const from = Math.max(0, duration - 4);
  const line = `<div id="rf-handle" class="clip" data-start="${from}" data-duration="${(duration - from).toFixed(2)}" data-track-index="99" `
    + `style="position:absolute;left:0;right:0;bottom:250px;text-align:center;font:800 54px/1.2 system-ui,sans-serif;color:#fff;`
    + `text-shadow:0 0 18px rgba(0,0,0,.85),0 2px 4px rgba(0,0,0,.9);z-index:99">${h}</div>`;
  const root = /(<div\b[^>]*data-composition-id="[^"]*"[^>]*>)/i;
  return root.test(out) ? out.replace(root, `$1\n      ${line}`) : out;
}
