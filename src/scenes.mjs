// Scene engine: the AI only plans each scene (a small JSON storyboard, which free models do well), and ReelForge
// draws it with a fixed, polished kit: line illustrations that draw themselves, counters, comparisons, lists,
// karaoke subtitles synced to the real voice timings, moving backgrounds and transitions.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRESETS } from './config.mjs';
import { THEMES, splitScript } from './project.mjs';
import { ICON_NAMES, iconSvg } from './icons.mjs';
import { buildLook, contrast } from './looks.mjs';

// The own skill that drives this engine. Its "Reglas de dirección" section goes into every plan and review,
// so the rules can be tuned by editing SKILL.md without touching code.
export const SKILL_FILE = fileURLToPath(new URL('./skills-propias/escenas-freellmapi/SKILL.md', import.meta.url));
export const SKILL_ID = 'own:escenas-freellmapi';
export function skillRules() {
  try {
    const md = readFileSync(SKILL_FILE, 'utf8');
    return (md.match(/## Reglas de dirección[^\n]*\n([\s\S]*?)(?=\n## |$)/) || [])[1]?.trim() || '';
  } catch { return ''; }
}
const rulesBlock = () => { const r = skillRules(); return r ? `\nReglas de dirección (skill escenas-freellmapi):\n${r}\n` : ''; };

export const KINDS = ['hook', 'stat', 'icon', 'compare', 'list', 'warning', 'process', 'cta'];
export const DEFAULT_CLOSER = 'Suscríbete para más ciencia viral';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const r3 = (n) => Math.round(n * 1000) / 1000;
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();

export function phrases(meta) {
  return [meta.hook, ...splitScript(meta.script || ''), meta.cta].map((p) => String(p || '').trim()).filter(Boolean);
}

// When each phrase is said: the recorded voice timings when they match the text, otherwise an even split.
export function phraseTimes(meta) {
  const list = phrases(meta);
  const vo = meta.voiceOver || {};
  const t = vo.timings;
  if (Array.isArray(t) && t.length === list.length && vo.audioText && vo.audioText === String(vo.text || '').trim()) {
    return list.map((text, i) => ({ text, start: Number(t[i].start) || 0, end: Number(t[i].end) || 0 }));
  }
  const dur = Number(meta.duration) || 30;
  const per = (dur - 2) / list.length;
  return list.map((text, i) => ({ text, start: r3(0.2 + i * per), end: r3(0.2 + (i + 1) * per - 0.3) }));
}

export function storyboardPrompt(meta, { brief = '', power = 'alta' } = {}) {
  const list = phrases(meta);
  return `Eres director de arte de un canal de divulgación científica en YouTube Shorts. Planea las escenas visuales de un Short vertical: una escena por frase. ReelForge dibuja cada escena con un kit fijo de animaciones; tú eliges qué mostrar.

Título: ${meta.title}
Frases (la voz las lee en este orden; la 1 es el hook y la última es el cierre):
${list.map((p, i) => `${i + 1}. ${p}`).join('\n')}
${brief ? `\nIndicaciones: ${brief}\n` : ''}
Tipos de escena ("kind"):
- "hook": frase 1. Gran impacto: palabra clave enorme + ilustración.
- "stat": hay un número o proporción en la frase. "value" = el número tal cual (ej. "100%", "3 de 4", "2×", "40"), "label" = qué mide (máx. 4 palabras).
- "icon": una idea concreta que se ilustra con un icono.
- "compare": la frase contrasta dos cosas. "a" y "b" = {"label": máx. 3 palabras, "icon", "level": 0 a 100 para una barra}.
- "list": la frase enumera 2 o 3 cosas. "items" = [{"label": máx. 3 palabras, "icon"}].
- "warning": riesgo, advertencia o aviso de salud.
- "process": causa → efecto o pasos. "items" = 3 pasos [{"label", "icon"}].
- "cta": la última frase.

Iconos disponibles (usa sólo estos nombres): ${ICON_NAMES.join(', ')}.
${rulesBlock()}
Reglas:
- "keyword": 1 a 3 palabras copiadas LITERALMENTE de la frase (las que más importan); se pintan en color.
- "headline": título grande de la escena, máx. 4 palabras, en español, sin inventar datos (puede ser igual a keyword).
- Varía los tipos: no repitas el mismo tipo en escenas seguidas si se puede evitar.
- No inventes cifras: "value" sólo si el número está en la frase.
- "mood": "alerta", "asombro", "calma" o "positivo".${power === 'maxima' ? '\n- Busca la metáfora visual más clara y memorable para cada frase; piensa como un editor de un canal con millones de vistas.' : ''}

Responde SOLO con JSON: {"scenes": [{"kind": "...", "keyword": "...", "headline": "...", "icon": "...", "value": "", "label": "", "a": null, "b": null, "items": [], "mood": "..."}, …]} con exactamente ${list.length} escenas.`;
}

export function reviewPrompt(meta, board) {
  const list = phrases(meta);
  return `Revisa como director creativo exigente este storyboard (los "headline" siguen siendo de máx. 4 palabras) de un YouTube Short de ciencia. Corrige lo que esté flojo: escenas repetitivas, iconos que no corresponden, keywords que no son literales de su frase, cifras inventadas, titulares aburridos. Mantén exactamente ${list.length} escenas, una por frase, y el mismo formato.

Frases:
${list.map((p, i) => `${i + 1}. ${p}`).join('\n')}

Iconos válidos: ${ICON_NAMES.join(', ')}.
${rulesBlock()}
Storyboard:
${JSON.stringify({ scenes: board })}

Responde SOLO con el JSON corregido: {"scenes": [...]}`;
}

const pickIcon = (name, text) => {
  const n = String(name || '').trim();
  if (ICON_NAMES.includes(n)) return n;
  const t = norm(`${n} ${text}`);
  const guess = [['virus', /virus|infecc|sarampion|gripe/], ['bacteria', /bacteri|microb|microbiota/], ['brain', /cerebr|neuron|mente/], ['heart', /corazon|cardi|sangre/],
    ['gut', /intestin|tripa|digest/], ['dna', /adn|gen|dna/], ['pill', /medic|pastill|farmac/], ['bottle', /plastic|botell/], ['male', /testic|esperm|fertil/],
    ['dog', /perro|canin/], ['warning', /riesgo|peligro|cuidado/], ['microscope', /estudio|investig|cientific/], ['earth', /planeta|tierra|mundo/]];
  return (guess.find(([, re]) => re.test(t)) || ['atom'])[0];
};

// Cleans whatever the model returned into one valid scene per phrase.
export function normalizeBoard(raw, meta) {
  const list = phrases(meta);
  const src = Array.isArray(raw?.scenes) ? raw.scenes : Array.isArray(raw) ? raw : [];
  return list.map((text, i) => {
    const s = src[i] && typeof src[i] === 'object' ? src[i] : {};
    let kind = KINDS.includes(s.kind) ? s.kind : 'icon';
    if (i === 0) kind = 'hook';
    else if (i === list.length - 1) kind = 'cta';
    else if (kind === 'hook' || kind === 'cta') kind = 'icon';
    // A keyword must be words of its phrase, or it would highlight nothing.
    const kw = String(s.keyword || '').trim();
    const keyword = kw && norm(text).includes(norm(kw)) ? kw : '';
    const value = String(s.value || '').trim().slice(0, 12);
    if (kind === 'stat' && (!value || !norm(text).includes(norm(value).split(' ')[0]))) kind = 'icon';
    const item = (x) => ({ label: String(x?.label || '').trim().slice(0, 28), icon: pickIcon(x?.icon, x?.label || text), level: Math.max(4, Math.min(100, Number(x?.level) || 50)) });
    const items = (Array.isArray(s.items) ? s.items : []).map(item).filter((x) => x.label).slice(0, 3);
    if ((kind === 'list' || kind === 'process') && items.length < 2) kind = 'icon';
    const a = s.a && s.a.label ? item(s.a) : null;
    const b = s.b && s.b.label ? item(s.b) : null;
    if (kind === 'compare' && !(a && b)) kind = 'icon';
    return {
      kind, text, keyword, value, items, a, b,
      // Big titles stay short: at most 5 words, or they run into the subtitle.
      headline: String(s.headline || keyword || '').trim().split(/\s+/).slice(0, 5).join(' ').replace(/[:,;]$/, '').slice(0, 42),
      label: String(s.label || '').trim().slice(0, 40),
      icon: pickIcon(s.icon, text),
      mood: ['alerta', 'asombro', 'calma', 'positivo'].includes(s.mood) ? s.mood : (kind === 'warning' ? 'alerta' : 'asombro'),
    };
  });
}

// Deterministic pseudo-random, so a project renders the same every time.
function rng(seed) {
  let x = 0; for (const c of String(seed)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const MOOD = { alerta: '#ff3b3b', asombro: null, calma: '#38bdf8', positivo: '#22c55e' };

// Words of a phrase as spans (the karaoke subtitle). Keyword words get the accent class.
function words(text, keyword, id) {
  const kw = new Set(norm(keyword).split(' ').filter(Boolean));
  return text.split(/\s+/).map((w, j) => `<span id="${id}-w${j}" class="w${kw.has(norm(w)) ? ' k' : ''}">${esc(w)}</span>`).join(' ');
}

function counter(value) {
  const m = String(value).match(/^(\D*?)(\d+(?:[.,]\d+)?)(.*)$/);
  if (!m || m[2].includes(',')) return null; // a decimal comma is shown as written
  const n = Number(m[2].replace(',', '.'));
  if (!Number.isFinite(n) || n > 1e7) return null;
  return { pre: m[1], n, post: m[3], dec: (m[2].split(/[.,]/)[1] || '').length };
}

const m2 = (c) => c.n.toFixed(c.dec);

export function renderScenes(meta, board, { closer = DEFAULT_CLOSER, power = 'alta' } = {}) {
  const preset = PRESETS[meta.preset] ?? PRESETS.shorts ?? PRESETS.reels;
  const W = preset.width, H = preset.height;
  const theme = THEMES[meta.theme] ?? THEMES.noche;
  const dur = Number(meta.duration) || 30;
  const times = phraseTimes(meta);
  const rand = rng(meta.slug || meta.title);
  const rich = power === 'maxima';
  const clips = [], tw = [];
  const T = (s) => tw.push(`      ${s}`);

  // The animation style decides palette, world, line, motion and transitions; without one, the classic drawing.
  const cuts = board.map((_, i) => (i === 0 ? 0 : r3(Math.max(0, (times[i]?.start ?? 0) - 0.15))));
  const L = buildLook(meta.style, { theme, themeKey: meta.theme in THEMES ? meta.theme : 'noche', dur, cuts, rand, T });
  const pal = L ? { ground: L.c.g, ink: L.c.k, accent: L.c.a } : theme;
  const readable = (hex) => !hex || !L || contrast(hex, pal.ground) >= 2.4;
  const ease = L ? L.ease : 'power3.out';

  // Background: slow drifting glows and particles for the whole reel.
  const nDots = L ? 0 : rich ? 34 : 22;
  const dots = Array.from({ length: nDots }, (_, i) => {
    const x = Math.round(rand() * W), y = Math.round(rand() * H), s = 3 + Math.round(rand() * 6);
    T(`tl.fromTo("#dot-${i}", { x: 0, y: 0 }, { x: ${Math.round((rand() - 0.5) * 160)}, y: ${Math.round(-80 - rand() * 260)}, duration: ${dur}, ease: "none" }, 0);`);
    return `<i id="dot-${i}" class="dot" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;opacity:${(0.15 + rand() * 0.45).toFixed(2)}"></i>`;
  }).join('');
  if (L) clips.push(`<div id="bg" data-hf-id="bg" class="clip" data-start="0" data-duration="${dur}" data-track-index="0">${L.bg}</div>`);
  else {
    clips.push(`<div id="bg" data-hf-id="bg" class="clip" data-start="0" data-duration="${dur}" data-track-index="0"><div id="glow-a" class="glow"></div><div id="glow-b" class="glow"></div>${rich ? '<div id="grid"></div>' : ''}${dots}</div>`);
    T(`tl.fromTo("#glow-a", { x: -120, y: -80, scale: 1 }, { x: 160, y: 220, scale: 1.25, duration: ${dur}, ease: "sine.inOut" }, 0);`);
    T(`tl.fromTo("#glow-b", { x: 140, y: 120, scale: 1.2 }, { x: -160, y: -200, scale: 0.9, duration: ${dur}, ease: "sine.inOut" }, 0);`);
  }

  board.forEach((sc, i) => {
    const id = `s${i}`;
    const t0 = times[i]?.start ?? 0;
    const t1 = times[i]?.end ?? t0 + 3;
    const start = i === 0 ? 0 : r3(Math.max(0, t0 - 0.15));
    const next = i < board.length - 1 ? times[i + 1].start - 0.15 : dur;
    const end = i === board.length - 1 ? dur : Math.max(start + 1, next);
    const len = r3(end - start);
    const tone = (readable(MOOD[sc.mood]) && MOOD[sc.mood]) || 'var(--accent)';
    const acted = !!L?.look.actor && sc.kind !== 'stat';
    const hero = (html) => (L ? `${L.loop(id)}${acted || !L.look.actor ? L.hero(id, sc, i, html) : html}` : html);
    const heroCls = acted ? 'hero acted' : 'hero';
    const icon = (name, cls = 'ico') => iconSvg(name, cls);
    let visual = '';
    const at = (dt) => r3(start + dt);

    if (sc.kind === 'hook') {
      visual = `<div class="${heroCls}" style="color:${tone}">${hero(icon(sc.icon, 'ico big'))}<div class="ring r1"></div><div class="ring r2"></div></div>
        <h1 class="headline xl">${esc(sc.headline || sc.keyword || '')}</h1>`;
      T(`tl.fromTo("#${id} .ring", { scale: 0.3, opacity: 0.9 }, { scale: 2.4, opacity: 0, duration: 1.4, stagger: 0.35, ease: "power2.out" }, ${at(0.1)});`);
    } else if (sc.kind === 'stat') {
      const c = counter(sc.value);
      visual = `<div class="hero" style="color:${tone}">${hero(icon(sc.icon, 'ico mid ghost'))}<div id="${id}-num" class="num">${c ? `${esc(c.pre)}<span id="${id}-n">${m2(c)}</span>${esc(c.post)}` : esc(sc.value)}</div></div>
        <div class="label">${esc(sc.label || sc.headline)}</div>`;
      // The figure itself is tweened (no callbacks), so it is right at any frame the renderer jumps to.
      if (c) T(`tl.fromTo("#${id}-n", { textContent: 0 }, { textContent: ${c.n}, duration: 1.2, snap: { textContent: ${c.dec ? 10 ** -c.dec : 1} }, ease: "power2.out" }, ${at(0.25)});`);
      T(`tl.fromTo("#${id}-num", { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: "back.out(1.8)" }, ${at(0.2)});`);
    } else if (sc.kind === 'compare') {
      const col = (x, k) => `<div class="col"><div class="mini" style="color:${k ? tone : 'var(--ink)'}">${icon(x.icon, 'ico sm')}</div><div class="bar"><div id="${id}-bar${k}" class="fill" style="height:${x.level}%;background:${k ? tone : 'var(--ink)'}"></div></div><div class="cap">${esc(x.label)}</div></div>`;
      visual = `<div class="compare">${col(sc.a, 0)}<div class="vs">vs</div>${col(sc.b, 1)}</div><h2 class="headline${sc.headline.length > 22 ? ' long' : ''}">${esc(sc.headline)}</h2>`;
      T(`tl.fromTo("#${id} .fill", { scaleY: 0 }, { scaleY: 1, duration: 1, stagger: 0.3, ease: "power3.out" }, ${at(0.4)});`);
      T(`tl.fromTo("#${id} .col", { y: 80, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, stagger: 0.2, ease: "power3.out" }, ${at(0.1)});`);
    } else if (sc.kind === 'list' || sc.kind === 'process') {
      const arrow = sc.kind === 'process' ? '<div class="arrow">↓</div>' : '';
      visual = `<div class="stack">${sc.items.map((x, k) => `${k && arrow ? arrow : ''}<div class="chip"><span class="mini" style="color:${tone}">${icon(x.icon, 'ico xs')}</span><span>${esc(x.label)}</span></div>`).join('')}</div>`;
      const gap = Math.min(0.7, Math.max(0.3, (t1 - t0 - 0.6) / Math.max(1, sc.items.length)));
      T(`tl.fromTo("#${id} .chip", { x: -140, opacity: 0 }, { x: 0, opacity: 1, duration: 0.45, stagger: ${r3(gap)}, ease: "back.out(1.6)" }, ${at(0.2)});`);
      if (arrow) T(`tl.fromTo("#${id} .arrow", { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.3, stagger: ${r3(gap)} }, ${at(0.2 + gap)});`);
    } else if (sc.kind === 'warning') {
      visual = `<div class="${heroCls} warn" style="color:${readable(MOOD.alerta) ? MOOD.alerta : 'var(--accent)'}">${hero(icon('warning', 'ico big'))}</div><h2 class="headline${sc.headline.length > 22 ? ' long' : ''}">${esc(sc.headline)}</h2>`;
      T(`tl.fromTo("#${id} .warn", { scale: 1 }, { scale: 1.08, duration: 0.35, repeat: ${Math.max(1, Math.floor(len / 0.7))}, yoyo: true, ease: "sine.inOut" }, ${at(0.9)});`);
    } else if (sc.kind === 'cta') {
      visual = `<div class="${heroCls}" style="color:var(--accent)">${hero(icon('star', 'ico mid'))}</div>
        <div id="${id}-pill" class="pill">${esc(closer)}</div><div class="handle">${esc(meta.handle || '')}</div>${meta.reference ? `<div class="ref">Fuente: ${esc(meta.reference)}</div>` : ''}`;
      T(`tl.fromTo("#${id}-pill", { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(2)" }, ${at(0.5)});`);
      T(`tl.fromTo("#${id}-pill", { boxShadow: "0 0 0px var(--accent)" }, { boxShadow: "0 0 60px var(--accent)", duration: 0.6, repeat: 3, yoyo: true }, ${at(1.1)});`);
      T(`tl.fromTo("#${id} .handle", { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4 }, ${at(0.8)});`);
    } else {
      visual = `<div class="${heroCls}" style="color:${tone}">${hero(icon(sc.icon, 'ico big'))}<div class="orbit">${[0, 1, 2].map((k) => `<i class="sat s${k}"></i>`).join('')}</div></div><h2 class="headline${sc.headline.length > 22 ? ' long' : ''}">${esc(sc.headline)}</h2>`;
      T(`tl.fromTo("#${id} .orbit", { rotation: 0 }, { rotation: ${rand() > 0.5 ? 200 : -200}, duration: ${len}, ease: "none" }, ${start});`);
    }

    clips.push(`<section id="${id}" data-hf-id="${id}" class="clip scene k-${sc.kind}" data-start="${start}" data-duration="${len}" data-track-index="${1 + (i % 2)}">
        <div class="visual">${L ? `<div class="cam">${visual}</div>` : visual}</div>
        <p id="${id}-sub" class="sub">${words(sc.text, sc.keyword, id)}</p>
      </section>`);

    // Entrance, illustration drawing, karaoke and exit.
    const from = L ? { opacity: 1, ...L.enter(i) } : [{ scale: 1.15, opacity: 0, filter: 'blur(18px)' }, { y: 160, opacity: 0 }, { x: 220, opacity: 0, rotation: 3 }, { scale: 0.8, opacity: 0 }][i % 4];
    T(`tl.fromTo("#${id} .visual", ${JSON.stringify(from)}, { scale: 1, x: 0, y: 0, rotation: 0, ${L ? 'rotationX: 0, rotationY: 0, ' : ''}opacity: 1, filter: "blur(0px)", duration: ${L ? 0.7 : 0.55}, ease: "${ease}" }, ${start});`);
    if (L) {
      L.scene(id, sc, i, start, len, acted || !['compare', 'list', 'process'].includes(sc.kind), acted);
      const seam = i > 0 && start > 0.4 && L.seam(i, start - 0.3);
      if (seam) clips.push(`<div id="seam-${i}" data-hf-id="seam-${i}" class="clip seam" data-start="${r3(start - 0.3)}" data-duration="0.8" data-track-index="6">${seam}</div>`);
    }
    T(`tl.fromTo("#${id} .d", { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: ${r3(Math.min(1.6, len * 0.5))}, stagger: 0.04, ease: "power2.inOut" }, ${at(0.1)});`);
    T(`tl.fromTo("#${id} .f", { scale: 0, opacity: 0, transformOrigin: "50% 50%" }, { scale: 1, opacity: 1, duration: 0.3, stagger: 0.05, ease: "back.out(2)" }, ${at(0.7)});`);
    T(`tl.fromTo("#${id} .headline", { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: "power3.out" }, ${at(0.3)});`);
    T(`tl.fromTo("#${id}-sub", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" }, ${start});`);
    const ws = sc.text.split(/\s+/);
    const per = Math.max(0.08, (t1 - t0) / ws.length);
    T(`tl.fromTo("#${id}-sub .w", { opacity: 0.35 }, { opacity: 1, duration: 0.12, stagger: ${r3(per)}, ease: "none" }, ${r3(t0)});`);
    T(`tl.fromTo("#${id}-sub .k", { scale: 1 }, { scale: 1.12, duration: 0.2, yoyo: true, repeat: 1, ease: "power2.out" }, ${r3(t0 + 0.2)});`);
    if (i < board.length - 1) T(`tl.fromTo("#${id} .visual", { opacity: 1 }, { opacity: 0, scale: 0.92, duration: 0.25, immediateRender: false, ease: "power2.in" }, ${r3(end - 0.25)});`);
  });

  clips.push(`<div id="progress" data-hf-id="progress" class="clip" data-start="0" data-duration="${dur}" data-track-index="5"></div>`);
  T(`tl.fromTo("#progress", { scaleX: 0 }, { scaleX: 1, duration: ${dur}, ease: "none" }, 0);`);

  return `<!doctype html>
<html lang="${esc(meta.lang || 'es')}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${esc(meta.title)}</title>
    <script src="assets/gsap.min.js"></script>
    <style>
      @font-face { font-family: "RF Display"; src: ${(L?.font || ['Segoe UI Black', 'Arial Black', 'Arial Bold']).map((f) => `local("${f}")`).join(', ')}; }
      @font-face { font-family: "RF Text"; src: local("Segoe UI Semibold"), local("Segoe UI"), local("Arial"); }
      :root { --ground: ${pal.ground}; --ink: ${pal.ink}; --accent: ${pal.accent}; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: var(--ground); }
      #root { position: relative; width: 100%; height: 100%; color: var(--ink); font-family: "RF Text", Arial, sans-serif; overflow: hidden; }
      #bg { position: absolute; inset: 0; overflow: hidden; }
      .glow { position: absolute; width: 900px; height: 900px; border-radius: 50%; filter: blur(140px); opacity: .32; }
      #glow-a { left: -200px; top: 120px; background: var(--accent); }
      #glow-b { right: -260px; bottom: 260px; background: color-mix(in srgb, var(--accent) 40%, #4f46e5); opacity: .22; }
      #grid { position: absolute; inset: 0; opacity: .07; background-image: linear-gradient(var(--ink) 1px, transparent 1px), linear-gradient(90deg, var(--ink) 1px, transparent 1px); background-size: 90px 90px; }
      .dot { position: absolute; border-radius: 50%; background: var(--ink); }
      .scene { position: absolute; inset: 0; }
      .visual { position: absolute; left: 80px; right: 80px; top: 230px; height: 1020px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 46px; text-align: center; }
      .hero { position: relative; display: flex; align-items: center; justify-content: center; }
      .ico { display: block; width: 520px; height: 520px; filter: drop-shadow(0 0 36px currentColor); }
      .ico.big { width: 560px; height: 560px; } .ico.mid { width: 380px; height: 380px; } .ico.sm { width: 230px; height: 230px; } .ico.xs { width: 92px; height: 92px; filter: none; }
      .ico.ghost { position: absolute; opacity: .25; }
      .ico .d { stroke-dasharray: 1; stroke-dashoffset: 0; }
      .ico .f { fill: currentColor; stroke: none; }
      .ring { position: absolute; width: 420px; height: 420px; border-radius: 50%; border: 6px solid currentColor; opacity: 0; }
      .orbit { position: absolute; width: 700px; height: 700px; }
      .sat { position: absolute; width: 22px; height: 22px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 24px var(--accent); }
      .sat.s0 { left: 339px; top: 0; } .sat.s1 { left: 0; top: 460px; width: 14px; height: 14px; } .sat.s2 { right: 30px; top: 520px; width: 16px; height: 16px; }
      .headline { font-family: "RF Display", Arial, sans-serif; font-size: 92px; line-height: 1; letter-spacing: -0.02em; text-transform: uppercase; }
      .headline.long { font-size: 74px; }
      .headline.xl { font-size: 118px; color: var(--accent); text-shadow: 0 0 40px color-mix(in srgb, var(--accent) 60%, transparent); }
      .num { font-family: "RF Display", Arial, sans-serif; font-size: 260px; line-height: 1; color: currentColor; text-shadow: 0 0 60px currentColor; }
      .label { font-family: "RF Display", Arial, sans-serif; font-size: 70px; text-transform: uppercase; }
      .compare { display: flex; align-items: flex-end; justify-content: center; gap: 70px; }
      .col { display: flex; flex-direction: column; align-items: center; gap: 22px; width: 300px; }
      .bar { position: relative; width: 150px; height: 420px; border-radius: 26px; background: color-mix(in srgb, var(--ink) 10%, transparent); overflow: hidden; }
      .fill { position: absolute; left: 0; right: 0; bottom: 0; border-radius: 26px; transform-origin: 50% 100%; }
      .cap { font-family: "RF Display", Arial, sans-serif; font-size: 50px; text-transform: uppercase; }
      .vs { font-family: "RF Display", Arial, sans-serif; font-size: 64px; opacity: .6; margin-bottom: 220px; }
      .stack { display: flex; flex-direction: column; align-items: center; gap: 30px; }
      .chip { display: flex; align-items: center; gap: 30px; padding: 26px 52px 26px 30px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 9%, transparent); border: 3px solid color-mix(in srgb, var(--accent) 60%, transparent); font-family: "RF Display", Arial, sans-serif; font-size: 62px; text-transform: uppercase; }
      .arrow { font-size: 70px; color: var(--accent); line-height: 1; }
      .pill { padding: 34px 60px; border-radius: 999px; background: var(--accent); color: var(--ground); font-family: "RF Display", Arial, sans-serif; font-size: 66px; line-height: 1.1; }
      .handle { font-family: "RF Display", Arial, sans-serif; font-size: 64px; }
      .ref { font-size: 34px; opacity: .7; max-width: 860px; }
      .sub { position: absolute; left: 90px; right: 90px; top: 1290px; text-align: center; font-family: "RF Display", Arial, sans-serif; font-size: 66px; line-height: 1.18; text-shadow: 0 4px 24px rgba(0,0,0,.6); }
      .sub .w { display: inline-block; margin: 0 .02em; }
      .sub .k { color: var(--accent); }
      #progress { position: absolute; left: 0; bottom: 0; height: 12px; width: 100%; background: var(--accent); transform-origin: left center; }${L ? L.baseCss + L.css : ''}
    </style>
  </head>
  <body>
    <div id="root" data-hf-id="root" data-composition-id="main" data-start="0" data-duration="${dur}" data-width="${W}" data-height="${H}">
      ${L ? L.defs : ''}${clips.join('\n      ')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      gsap.config({ nullTargetWarn: false }); // not every scene has fills or a headline
      const tl = gsap.timeline({ paused: true });
${tw.join('\n')}
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
}
