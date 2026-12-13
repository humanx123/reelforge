// How each animation style is DRAWN by the scene engine: palette, living background, line treatment, motion,
// camera and transition. Everything is original, deterministic SVG/CSS animated from the paused GSAP timeline,
// so any frame can be rendered in any order. The art direction follows the style skills named in styles.mjs.
// A style without a look here ("limpio") keeps the engine's classic drawing.

const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Fonts already on Windows, by full name (the composition never uses the network).
const FONT = {
  hand: ['Segoe Print Bold', 'Segoe Print', 'Ink Free', 'Comic Sans MS Bold'],
  comic: ['Comic Sans MS Bold', 'Segoe Print Bold'],
  mono: ['Consolas Bold', 'Courier New Bold'],
  impact: ['Impact', 'Arial Black'],
  serif: ['Georgia Bold', 'Times New Roman Bold'],
  round: ['Arial Rounded MT Bold', 'Segoe UI Black', 'Arial Black'],
  light: ['Segoe UI Light', 'Segoe UI', 'Arial'],
  black: ['Segoe UI Black', 'Arial Black', 'Arial Bold'],
};

// ── SVG helpers (1080×1920 space) ──
const svg = (body, attrs = '') => `<svg class="world" viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice" ${attrs}>${body}</svg>`;
const circ = (x, y, r, a = '') => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" ${a}/>`;
const rect = (x, y, w, h, a = '') => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" ${a}/>`;
const path = (d, a = '') => `<path d="${d}" ${a}/>`;
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');

// A ridge across the screen. rough > 0 gives torn or faceted edges instead of a smooth curve.
function ridge(rand, y, amp, n, { smooth = true, bottom = 1980 } = {}) {
  const pts = Array.from({ length: n + 1 }, (_, i) => [-200 + (i * 1600) / n, y + (rand() - 0.5) * amp * 2]);
  let d = `M-200 ${bottom}L${pts[0].map(r1).join(' ')}`;
  for (let i = 1; i < pts.length; i++) {
    const [x, yy] = pts[i], [px, py] = pts[i - 1];
    d += smooth ? `C${r1(px + (x - px) / 2)} ${r1(py)} ${r1(px + (x - px) / 2)} ${r1(yy)} ${r1(x)} ${r1(yy)}` : `L${r1(x)} ${r1(yy)}`;
  }
  return `${d}L1400 ${bottom}Z`;
}
const isoBox = (x, y, s, h, top, left, right) =>
  path(`M${x} ${y - h}l${s} ${s / 2}l${-s} ${s / 2}l${-s} ${-s / 2}z`, `fill="${top}"`) +
  path(`M${x - s} ${y - h + s / 2}l${s} ${s / 2}v${h}l${-s} ${-s / 2}z`, `fill="${left}"`) +
  path(`M${x + s} ${y - h + s / 2}l${-s} ${s / 2}v${h}l${s} ${-s / 2}z`, `fill="${right}"`);

// ── Living backgrounds. k = { rand, A, dur, cuts, c } · A(selector, from, to, at) adds a tween ──
// The ones called "worlds" advance one step per scene, so the reel reads as one continuous place.
const step = (k, i) => k.cuts[Math.min(i, k.cuts.length - 1)];
const BG = {
  plain: () => '',
  glow: ({ A, dur, c }) => {
    A('#w-g1', { x: -120, y: -80 }, { x: 160, y: 220, duration: dur, ease: 'sine.inOut' }, 0);
    A('#w-g2', { x: 140, y: 120 }, { x: -160, y: -200, duration: dur, ease: 'sine.inOut' }, 0);
    return `<div id="w-g1" class="w-glow" style="left:-200px;top:120px;background:${c.a}"></div><div id="w-g2" class="w-glow" style="right:-260px;bottom:200px;background:${c.b}"></div>`;
  },
  studio: ({ A, dur, c }) => {
    A('#w-sweep', { x: -1300 }, { x: 1300, duration: 4.5, repeat: Math.max(0, Math.ceil(dur / 4.5) - 1), ease: 'sine.inOut' }, 0);
    return `<div class="w-full" style="background:radial-gradient(ellipse 80% 45% at 50% 40%, ${c.b}55, transparent 70%),linear-gradient(180deg, transparent 62%, ${c.b}30 66%, transparent 92%)"></div>
      <div id="w-sweep" class="w-full" style="background:linear-gradient(105deg, transparent 40%, ${c.k}22 50%, transparent 60%)"></div>`;
  },
  stars: ({ rand, A, dur, c }) => {
    const dots = [0, 1, 2].map((g) => `<g id="w-st${g}">${times(34, () => circ(rand() * 1080, rand() * 1920, 1.5 + rand() * 3.5, `fill="${g ? '#fff' : c.b}"`))}</g>`).join('');
    [0, 1, 2].forEach((g) => A(`#w-st${g}`, { opacity: 0.25 + g * 0.1 }, { opacity: 1, duration: 1.1 + g * 0.5, repeat: Math.ceil(dur / (1.1 + g * 0.5)), yoyo: true, ease: 'sine.inOut' }, 0));
    const planet = (id, x, y, r, col, dark) => `<clipPath id="${id}c">${circ(x, y, r)}</clipPath><g id="${id}">${circ(x, y, r + 34, `fill="${col}" opacity=".12"`)}${circ(x, y, r + 14, `fill="${col}" opacity=".18"`)}
      <g clip-path="url(#${id}c)">${circ(x, y, r, `fill="${col}"`)}${times(4, (i) => circ(x - r * 0.5 + rand() * r, y - r * 0.5 + rand() * r, r * (0.1 + rand() * 0.12), `fill="${dark}" opacity="${0.35 + i * 0.05}"`))}${path(`M${x} ${y - r}a${r} ${r} 0 0 1 0 ${2 * r}a${r * 1.35} ${r * 1.35} 0 0 0 0 ${-2 * r}`, `fill="${dark}" opacity=".85"`)}</g></g>`;
    A('#w-p1', { y: 0 }, { y: -90, x: 40, duration: dur, ease: 'none' }, 0);
    A('#w-p2', { y: 0 }, { y: 70, x: -60, duration: dur, ease: 'none' }, 0);
    A('#w-p3', { x: 0 }, { x: 120, duration: dur, ease: 'none' }, 0);
    return svg(`${dots}${planet('w-p1', 900, 250, 120, c.a, '#2a1250')}${planet('w-p2', 130, 1130, 78, '#3cf2a0', '#0c3a52')}${planet('w-p3', 400, 1900, 260, c.b, '#2a1250')}`);
  },
  paper: ({ rand, A, dur, cuts, c, opt }) => {
    const cols = opt.layers || [c.b, c.a, c.k];
    const smooth = !opt.torn;
    const l = cols.map((col, i) => `<g id="w-l${i}" style="filter:drop-shadow(0 -10px 12px rgba(0,0,0,.28))">${path(ridge(rand, 1560 + i * 120, 60, smooth ? 5 : 34, { smooth }), `fill="${col}"`)}</g>`).join('');
    cols.forEach((_, i) => A(`#w-l${i}`, { x: -30 * (i + 1), y: 320 }, { x: -30 * (i + 1), y: 0, duration: 0.9, ease: 'steps(8)' }, 0.1 * i));
    cuts.forEach((t, j) => j && cols.forEach((_, i) => A(`#w-l${i}`, { x: -30 * (i + 1) + ((j - 1) % 2 ? 1 : -1) * 18 * (i + 1) }, { x: -30 * (i + 1) + (j % 2 ? 1 : -1) * 18 * (i + 1), duration: 0.8, ease: 'steps(8)', immediateRender: false }, t)));
    A('#w-sun', { rotation: 0, transformOrigin: '50% 50%' }, { rotation: 90, duration: dur, ease: `steps(${Math.round(dur * 4)})` }, 0);
    const sun = `<g transform="translate(262 -60) scale(.75)"><g id="w-sun" style="filter:drop-shadow(0 8px 10px rgba(0,0,0,.25))">${times(12, (i) => `<rect x="874" y="70" width="32" height="60" rx="6" fill="${c.a}" transform="rotate(${i * 30} 890 240)"/>`)}${circ(890, 240, 92, `fill="${c.a}"`)}</g></g>`;
    return svg(`${opt.sun === false ? '' : sun}${l}`) + '<div class="w-full w-grain"></div>';
  },
  collage: ({ rand, A, cuts, c }) => {
    const n = Math.min(9, Math.max(5, cuts.length));
    const shapes = Array.from({ length: n }, (_, i) => {
      const x = i % 2 ? 700 + rand() * 260 : -60 + rand() * 260, y = 60 + i * (1700 / n), w = 260 + rand() * 180, h = 180 + rand() * 170;
      const q = () => rand() * 26 - 13;
      const col = [c.a, c.b, '#f3e7cf', '#1f2430', '#e6cfa0'][i % 5];
      A(`#w-c${i}`, { scale: 0, rotation: -30 + rand() * 60, transformOrigin: '50% 50%' }, { scale: 1, rotation: -9 + rand() * 18, duration: 0.45, ease: 'steps(5)' }, i < 3 ? i * 0.15 : step({ cuts }, i - 2));
      return `<g id="w-c${i}" style="filter:drop-shadow(6px 12px 8px rgba(0,0,0,.3))">${path(`M${r1(x + q())} ${r1(y + q())}L${r1(x + w / 3)} ${r1(y + q())}L${r1(x + w + q())} ${r1(y + q())}L${r1(x + w + q())} ${r1(y + h / 2)}L${r1(x + w + q())} ${r1(y + h + q())}L${r1(x + w / 2)} ${r1(y + h + q())}L${r1(x + q())} ${r1(y + h + q())}Z`, `fill="${col}"`)}${i % 3 === 0 ? times(5, (j) => rect(x + 24, y + 34 + j * 26, w - 70 - j * 12, 7, 'fill="#00000022"')) : ''}${rect(x + w / 2 - 50, y - 18, 100, 34, 'fill="#fff6c8" opacity=".75"')}</g>`;
    }).join('');
    return svg(shapes) + '<div class="w-full w-grain"></div>';
  },
  ruled: ({ c, A, cuts }) => {
    cuts.forEach((t, i) => A(`#w-d${i}`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.9, ease: 'power1.inOut' }, r3(t + 0.5)));
    const doodle = [
      'M70 130c40-50 90 40 130-10s70 20 80 40', 'M930 110l20 50 54 4-42 34 14 52-46-30-46 30 14-52-42-34 54-4z', 'M60 1620c60-30 60 60 0 40s40-90 110-40',
      'M900 1640h110v90H900zM900 1640l40-40h110l-40 40M1010 1730l40-40v-90', 'M80 1780q60-80 120 0t120 0', 'M860 1800c50-60 120-60 170 0M1000 1770l34 34-46 8', 'M480 1760l60 60 60-60M540 1680v140', 'M60 900c-30 40 50 60 20 110'];
    return `<div class="w-full" style="background:repeating-linear-gradient(0deg, transparent 0 75px, ${c.b}55 75px 78px)"></div><div class="w-full" style="background:linear-gradient(90deg, transparent 88px, ${c.a}66 88px 92px, transparent 92px)"></div>` +
      svg(`<g fill="none" stroke="${c.b}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" filter="url(#rf-boil)">${cuts.map((_, i) => path(doodle[i % doodle.length], `id="w-d${i}" pathLength="1" stroke-dasharray="1"`)).join('')}</g>`);
  },
  board: ({ rand, A, cuts, c, opt }) => {
    // Chalk or marker doodles that stay on the board as the reel advances.
    const marks = ['M90 150h170M90 190h120', 'M830 130c90-40 170 60 80 110s-150-50-80-110z', 'M80 1680l90-60 80 70 110-120 90 40', 'M780 1600h220v160H780zM780 1650h220M850 1600v160', 'M70 1830q80-70 160 0t160 0 160 0', 'M520 1640c0-50 90-50 90 0s-90 90-90 130h90', 'M430 110l60 60-60 60M360 170h130', 'M620 1780a70 70 0 10140 0 70 70 0 10-140 0M690 1710v140M620 1780h140'];
    cuts.forEach((t, i) => A(`#w-d${i}`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.1, ease: 'power1.inOut' }, r3(t + 0.35)));
    return (opt.dark ? `<div class="w-full" style="background:radial-gradient(ellipse at 30% 20%, #ffffff14, transparent 50%),radial-gradient(ellipse at 80% 80%, #ffffff10, transparent 45%)"></div>` : '') +
      svg(`<g fill="none" stroke-width="${opt.dark ? 6 : 9}" stroke-linecap="round" stroke-linejoin="round" opacity="${opt.dark ? 0.6 : 0.75}" filter="url(#rf-boil)">${cuts.map((_, i) => path(marks[i % marks.length], `id="w-d${i}" pathLength="1" stroke-dasharray="1" stroke="${[c.b, c.a, c.k][i % 3]}"`)).join('')}</g>`) +
      `<div class="w-frame" style="border-color:${opt.frame || '#8a5a34'}"></div>`;
  },
  crayon: ({ rand, A, dur, c }) => {
    const scribble = (x, y, w, h, n) => { let d = `M${x} ${y}`; for (let i = 1; i <= n; i++) d += `L${r1(i % 2 ? x + w + rand() * 14 : x - rand() * 14)} ${r1(y + (h * i) / n)}`; return d; };
    A('#w-sun', { rotation: -8, transformOrigin: '50% 50%' }, { rotation: 12, duration: dur, ease: `steps(${Math.round(dur * 3)})` }, 0);
    ['#w-h1', '#w-h2'].forEach((s, i) => A(s, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.6, ease: 'none' }, 0.1 + i * 0.5));
    return svg(`<g filter="url(#rf-boil)" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(262 -45) scale(.75)"><g id="w-sun">${circ(890, 220, 70, `stroke="${c.a}" stroke-width="26"`)}${path(scribble(835, 180, 110, 90, 9), `stroke="${c.a}" stroke-width="16"`)}${times(10, (i) => `<path d="M890 ${98}v-46" stroke="${c.a}" stroke-width="15" transform="rotate(${i * 36} 890 220)"/>`)}</g></g>
      ${path(scribble(-20, 1640, 1120, 280, 26), `id="w-h1" pathLength="1" stroke-dasharray="1" stroke="#8dbb78" stroke-width="30" opacity=".8"`)}${path(`M-20 1660c200-110 380-30 560-50s380-90 560 20`, `id="w-h2" pathLength="1" stroke-dasharray="1" stroke="${c.k}" stroke-width="10"`)}
      ${times(5, (i) => `<g transform="translate(${110 + i * 215} ${1650 + (i % 2) * 70})"><path d="M0 90V20" stroke="#4f7f46" stroke-width="10"/>${times(5, (j) => `<path d="M0 8v-24" stroke="${[c.a, c.b, '#ee8a6e'][i % 3]}" stroke-width="18" transform="rotate(${j * 72})"/>`)}</g>`)}</g>`) + '<div class="w-full w-grain strong"></div>';
  },
  wash: ({ rand, A, dur, c }) => {
    const cols = [c.a, c.b, '#e8aa38', '#34488a', c.a, c.b];
    const blots = cols.map((col, i) => { A(`#w-b${i}`, { scale: 0.3, opacity: 0, transformOrigin: '50% 50%' }, { scale: 1.15, opacity: 0.34, duration: Math.min(dur, 3 + i * 1.6), ease: 'power2.out' }, i * 0.5); return `<g id="w-b${i}">${circ(rand() * 1080, [140, 1720, 460, 1500, 1860, 1080][i], 190 + rand() * 170, `fill="${col}"`)}</g>`; }).join('');
    return svg(`<g filter="url(#rf-bleed)">${blots}</g>`) + '<div class="w-full w-grain strong"></div>';
  },
  rays: ({ A, dur, c, opt }) => {
    A('#w-rays', { rotation: 0 }, { rotation: opt.spin ?? 40, duration: dur, ease: opt.steps ? `steps(${Math.round(dur * 8)})` : 'none' }, 0);
    return `<div id="w-rays" style="position:absolute;left:-960px;top:-660px;width:3000px;height:3000px;background:repeating-conic-gradient(${c.b}${opt.alpha || ''} 0 9deg, transparent 9deg 18deg)"></div>` +
      (opt.dots ? `<div class="w-full" style="background:radial-gradient(circle, ${c.k}30 26%, transparent 28%) 0 0/34px 34px;-webkit-mask-image:linear-gradient(0deg,#000,transparent 45%);mask-image:linear-gradient(0deg,#000,transparent 45%)"></div>` : '');
  },
  speed: ({ rand, A, dur, cuts, c }) => {
    const sky = `<div class="w-full" style="background:linear-gradient(180deg, ${c.g} 0%, ${c.b} 70%, #ffd9c0 100%)"></div>`;
    const clouds = times(5, (i) => { A(`#w-k${i}`, { x: 0 }, { x: (i % 2 ? -1 : 1) * (120 + i * 40), duration: dur, ease: 'none' }, 0); const x = rand() * 900, y = 130 + i * 360; return `<g id="w-k${i}" fill="#fff" opacity=".8">${circ(x, y, 70)}${circ(x + 80, y - 30, 90)}${circ(x + 180, y, 66)}${rect(x - 10, y, 200, 66, 'rx="33"')}</g>`; });
    const lines = times(44, (i) => { const a = (i / 44) * 6.283 + rand() * 0.1, q = 560 + rand() * 170; const w = 0.012 + rand() * 0.016; const p = (an, r) => `${r1(540 + Math.cos(an) * r)} ${r1(760 + Math.sin(an) * r)}`; return path(`M${p(a, q)}L${p(a - w, 1500)}L${p(a + w, 1500)}Z`, 'fill="#fff"'); });
    cuts.forEach((t, j) => A('#w-sp', { opacity: 0.95, scale: 1, transformOrigin: '540px 760px' }, { opacity: 0, scale: 1.25, duration: 0.7, ease: 'steps(8)', immediateRender: j === 0 }, t));
    return sky + svg(`${clouds}<g id="w-sp">${lines}</g>`);
  },
  blocks: ({ rand, A, cuts, c, dur }) => {
    const n = 6, s = 92;
    const cols = [['#7cc254', '#8a5c37', '#6d4728'], ['#9aa0a6', '#7b8086', '#63686d'], ['#f2c94c', '#cf9f2b', '#a97e1e']];
    const items = [];
    for (let row = 0; row < 5; row++) for (let i = -1; i <= n; i++) items.push([(i + (row % 2 ? 0.5 : 0)) * s * 2 + 90, 1920 - row * s / 2 - 10 + (rand() > 0.8 ? -s : 0), row === 0 ? 0 : rand() > 0.86 ? 2 : rand() > 0.7 ? 1 : 0]);
    items.sort((p, q) => p[1] - q[1]);
    items.forEach((_, i) => A(`#w-x${i}`, { y: -2000 }, { y: 0, duration: 0.5, ease: 'bounce.out' }, r3(i * 0.035)));
    const extra = cuts.slice(1).map((t, i) => { A(`#w-e${i}`, { y: -2000 }, { y: 0, duration: 0.6, ease: 'bounce.out' }, r3(t + 0.1)); const col = cols[(i + 1) % 3]; return `<g id="w-e${i}">${isoBox(i % 2 ? 985 : 95, 1700 - (Math.floor(i / 2) % 3) * s, s * 0.8, s * 0.8, ...col)}</g>`; }).join('');
    const clouds = times(4, (i) => { A(`#w-k${i}`, { x: 0 }, { x: 160, duration: dur, ease: `steps(${Math.round(dur * 3)})` }, 0); return `<g id="w-k${i}" fill="#fff" opacity=".9">${rect(60 + i * 260, 110 + (i % 2) * 130, 180, 44)}${rect(100 + i * 260, 76 + (i % 2) * 130, 100, 44)}</g>`; });
    return svg(`${clouds}${rect(860, 60, 120, 120, 'fill="#fff6b0"')}${items.map((p, i) => `<g id="w-x${i}">${isoBox(p[0], p[1], s, s, ...cols[p[2]])}</g>`).join('')}${extra}`, 'shape-rendering="crispEdges"');
  },
  pixel: ({ rand, A, dur, c, cuts }) => {
    const px = 12, W = 90;
    const sky = ['#2a2350', '#3b2f6b', '#5a3f86', '#8a4f8f', '#c9627f', '#f08a6b'].map((col, i) => rect(0, i * 250, 1080, 252, `fill="${col}"`)).join('');
    const st = times(40, () => rect(Math.floor(rand() * W) * px, Math.floor(rand() * 70) * px, px * 0.6, px * 0.6, 'fill="#fff8e8"'));
    const hills = (id, y, col, amp) => { let d = `M0 1920V${y}`, h = y; for (let x = 0; x < 180; x += 3) { h = Math.max(y - amp, Math.min(y + amp, h + (Math.floor(rand() * 5) - 2) * px)); d += `H${x * px}V${h}`; } return `<g id="${id}">${path(`${d}V1920Z`, `fill="${col}"`)}</g>`; };
    ['#w-h0', '#w-h1', '#w-h2'].forEach((s, i) => A(s, { x: 0 }, { x: -(i + 1) * 204, duration: dur, ease: `steps(${Math.round((i + 1) * 17)})` }, 0));
    const coins = cuts.map((t, i) => { A(`#w-n${i}`, { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'steps(5)' }, r3(t + 0.2)); return `<g id="w-n${i}">${rect(48 + i * 60, 96, 36, 48, 'fill="#ffd35e"')}${rect(60 + i * 60, 108, 12, 24, 'fill="#c98a2b"')}</g>`; }).join('');
    return svg(`${sky}<g id="w-st">${st}</g>${rect(888, 60, 108, 108, 'fill="#ffe9a8"')}${hills('w-h0', 1500, '#4b3a72', 72)}${hills('w-h1', 1620, '#33275a', 60)}${hills('w-h2', 1760, '#1d1b2e', 48)}${coins}`, 'shape-rendering="crispEdges"');
  },
  synth: ({ A, dur, rand, c }) => {
    A('#w-road', { backgroundPosition: '0px 0px' }, { backgroundPosition: `0px ${Math.round(dur * 140)}px`, duration: dur, ease: 'none' }, 0);
    return `<div class="w-full" style="background:linear-gradient(180deg,#0b0221 0%,#2a0a4a 38%,#7a1c6e 60%,#ff5e7e 69%,#12041f 69.2%)"></div>` +
      svg(`<defs><linearGradient id="w-sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd35e"/><stop offset="1" stop-color="#ff2e88"/></linearGradient><mask id="w-sm">${rect(0, 0, 1080, 1920, 'fill="#fff"')}${times(7, (i) => rect(100, 1010 + i * 46, 880, 6 + i * 4, 'fill="#000"'))}</mask></defs>${times(60, () => circ(rand() * 1080, rand() * 900, 1 + rand() * 2.4, 'fill="#fff"'))}<g mask="url(#w-sm)"><path d="M180 1325a360 360 0 01720 0z" fill="url(#w-sg)" opacity=".7"/></g>${path('M-20 1326l190-150 110 90 150-170 130 180 120-110 160 130 130-160 130 190z', 'fill="#1a0833" stroke="#22d3ee" stroke-width="4"')}`) +
      `<div style="position:absolute;left:-700px;right:-700px;top:1326px;height:600px;perspective:420px;perspective-origin:50% 0;overflow:hidden"><div id="w-road" style="position:absolute;left:0;right:0;top:0;height:1900px;transform:rotateX(64deg);transform-origin:50% 0;background-image:linear-gradient(${c.a} 5px,transparent 5px),linear-gradient(90deg,${c.a} 5px,transparent 5px);background-size:140px 140px;opacity:.8"></div></div>`;
  },
  crt: ({ A, dur, rand, c, opt }) => {
    const col = opt.col || c.a;
    if (opt.code) {
      const rows = times(64, (i) => `<div data-layout-allow-occlusion>${times(1, () => Array.from({ length: 6 + Math.floor(rand() * 18) }, () => '01[]/{}=+#$%|'[Math.floor(rand() * 13)]).join(''))}</div>`);
      A('#w-code', { y: 0 }, { y: -900, duration: dur, ease: `steps(${Math.round(dur * 5)})` }, 0);
      return `<div id="w-code" aria-hidden="true" data-layout-allow-occlusion style="position:absolute;left:50px;top:30px;font:700 34px/46px Consolas,monospace;color:${col};opacity:.13;white-space:pre">${rows}</div>${'<div class="w-scan"></div>'}`;
    }
    A('#w-track', { y: -200 }, { y: 2100, duration: 5, repeat: Math.max(0, Math.ceil(dur / 5) - 1), ease: 'none' }, 0);
    return `<div class="w-full" style="background:linear-gradient(160deg,#1b1140,#0d2b4d 55%,#3a0f3d)"></div><div id="w-track" style="position:absolute;left:0;right:0;height:120px;background:linear-gradient(0deg,transparent,#ffffff22,transparent)"></div><div class="w-scan"></div>`;
  },
  lowpoly: ({ rand, A, dur, c }) => {
    const tone = (hex, f) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join('');
    const mesh = (id, y0, rows, col, peak) => {
      const cols = 8, P = [];
      for (let j = 0; j <= rows; j++) { P.push([]); for (let i = 0; i <= cols + 2; i++) P[j].push([-140 + i * 150 + (rand() - 0.5) * 70, y0 + j * 120 + (j === 0 ? -rand() * peak : (rand() - 0.5) * 50)]); }
      let o = '';
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols + 2; i++) { const [a, b, d, e] = [P[j][i], P[j][i + 1], P[j + 1][i], P[j + 1][i + 1]]; const f = (x, y, z, k) => `<path d="M${x.map(r1)}L${y.map(r1)}L${z.map(r1)}Z" fill="${tone(col, k)}" stroke="${tone(col, k)}"/>`; o += f(a, b, d, 0.75 + rand() * 0.5) + f(b, e, d, 0.55 + rand() * 0.45); }
      return `<g id="${id}">${o}</g>`;
    };
    A('#w-m0', { x: 0 }, { x: -50, duration: dur, ease: 'none' }, 0); A('#w-m1', { x: 0 }, { x: -120, duration: dur, ease: 'none' }, 0);
    return `<div class="w-full" style="background:linear-gradient(180deg,#f7b267 0%,#f4845f 45%,#7b3f61 80%)"></div>` + svg(`<g transform="translate(40 -190)"><path d="M780 300l90-60 90 40 30 100-70 80-110-10-60-70z" fill="#fff0c2"/><path d="M780 300l90-60 10 120z" fill="#ffe08a"/></g>${mesh('w-m0', 1380, 5, '#8d4a6b', 260)}${mesh('w-m1', 1600, 4, '#3f5a4a', 130)}`);
  },
  iso: ({ rand, A, cuts, c }) => {
    const s = 84; let o = ''; let n = 0;
    for (let j = 0; j < 9; j++) for (let i = -1; i < 8; i++) {
      const x = i * s * 2 + (j % 2 ? s : 0), y = 1560 + j * s / 2, h = rand() > 0.78 ? 40 + rand() * 120 : 18;
      const p = h > 30 ? [c.a, c.b, '#00000055'] : ['#ffffff20', '#ffffff10', '#ffffff08'];
      o += `<g id="w-i${n}">${isoBox(r1(x), y, s * 0.94, r1(h), ...p)}</g>`;
      if (h > 30) A(`#w-i${n}`, { y: 260, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'back.out(1.4)' }, r3(step({ cuts }, Math.floor(rand() * cuts.length)) + rand() * 0.4));
      n++;
    }
    return `<div class="w-full" style="background:radial-gradient(ellipse at 50% 35%, ${c.b}44, transparent 65%)"></div>` + svg(o);
  },
  blueprint: ({ c, A, cuts }) => {
    const m = ['M60 120h300M60 100v40M360 100v40', 'M760 90h260v180H760zM760 180h260M890 90v180', 'M70 1640a110 110 0 10220 0 110 110 0 10-220 0M180 1500v280M40 1640h280', 'M760 1610l130-70 130 70v130l-130 70-130-70zM890 1540v130M760 1610l130 60 130-60M890 1670v140', 'M380 1840h320M380 1820v40M700 1820v40', 'M50 620v380M30 620h40M30 1000h40', 'M1030 620v380M1010 620h40M1010 1000h40'];
    cuts.forEach((t, i) => i < m.length && A(`#w-d${i}`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.3, ease: 'power1.inOut' }, r3(t + 0.2)));
    return `<div class="w-full" style="background-image:linear-gradient(${c.k}1f 2px,transparent 2px),linear-gradient(90deg,${c.k}1f 2px,transparent 2px),linear-gradient(${c.k}12 1px,transparent 1px),linear-gradient(90deg,${c.k}12 1px,transparent 1px);background-size:180px 180px,180px 180px,36px 36px,36px 36px"></div>` +
      svg(`<g fill="none" stroke="${c.k}" stroke-width="4" opacity=".65">${m.slice(0, cuts.length).map((d, i) => path(d, `id="w-d${i}" pathLength="1" stroke-dasharray="1"`)).join('')}</g>`);
  },
  holo: ({ c, A, dur, rand }) => {
    const ring = (i) => { A(`#w-r${i}`, { rotation: 0, transformOrigin: '50% 50%' }, { rotation: (i % 2 ? -1 : 1) * (60 + i * 50), duration: dur, ease: 'none' }, 0); return `<g id="w-r${i}">${circ(540, 740, 380 + i * 70, `fill="none" stroke="${c.a}" stroke-width="${i % 2 ? 2 : 5}" stroke-dasharray="${[30, 220, 8, 120][i]} ${[14, 60, 22, 40][i]}" opacity=".${5 - i}"`)}</g>`; };
    A('#w-beam', { y: -300 }, { y: 1900, duration: 4, repeat: Math.max(0, Math.ceil(dur / 4) - 1), ease: 'none' }, 0);
    return `<div class="w-full" style="background:radial-gradient(ellipse at 50% 38%, ${c.a}2e, transparent 60%)"></div>` + svg(`${times(4, ring)}${times(18, (i) => rect(40, 120 + i * 26, 20 + rand() * 130, 6, `fill="${c.a}" opacity=".35"`))}${times(18, (i) => { const w = 20 + rand() * 130; return rect(1040 - w, 1480 + i * 22, w, 5, `fill="${c.a}" opacity=".3"`); })}`) + `<div id="w-beam" style="position:absolute;left:0;right:0;height:200px;background:linear-gradient(0deg,${c.a}30,transparent)"></div><div class="w-scan"></div>`;
  },
  scope: ({ rand, A, dur, c }) => {
    const cells = times(13, (i) => { const x = rand() * 1080, y = rand() * 1920, r = 60 + rand() * 120; A(`#w-c${i}`, { x: 0, y: 0, rotation: 0, scale: 0.94, transformOrigin: '50% 50%' }, { x: (rand() - 0.5) * 300, y: (rand() - 0.5) * 300, rotation: (rand() - 0.5) * 120, scale: 1.1, duration: dur, ease: 'sine.inOut' }, 0); const col = i % 3 ? c.b : c.a; return `<g id="w-c${i}" opacity=".${3 + (i % 4)}"><ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(r)}" ry="${r1(r * 0.8)}" fill="${col}44" stroke="${col}" stroke-width="5"/>${circ(x + r * 0.2, y - r * 0.1, r * 0.3, `fill="${col}aa"`)}${times(4, () => circ(x + (rand() - 0.5) * r, y + (rand() - 0.5) * r * 0.8, 5 + rand() * 6, `fill="${col}"`))}</g>`; });
    return svg(cells) + `<div class="w-full" style="background:radial-gradient(circle at 50% 42%, transparent 46%, ${c.g} 78%)"></div>`;
  },
  engraving: ({ c, A, cuts }) => {
    A('#w-fr', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 2.2, ease: 'power1.inOut' }, 0);
    cuts.forEach((t, i) => A(`#w-n${i}`, { opacity: 0 }, { opacity: 0.75, duration: 0.5 }, r3(t + 0.6)));
    return svg(`<g fill="none" stroke="${c.k}" stroke-width="4">${path('M50 50h980v1820H50zM70 70h940v1780H70z', 'id="w-fr" pathLength="1" stroke-dasharray="1"')}</g><g fill="none" stroke="${c.k}" stroke-width="2" opacity=".28">${times(22, (i) => path(`M${80 + i * 43} 1840q20-90 0-${130 + (i * 37) % 90}`))}</g><g font-family="Georgia,serif" font-style="italic" font-size="44" fill="${c.k}" aria-hidden="true">${cuts.map((_, i) => `<text id="w-n${i}" x="${i % 2 ? 940 : 100}" y="${150 + Math.floor(i / 2) * 64}">${i + 1}.</text>`).join('')}</g>`) + '<div class="w-full w-grain strong"></div><div class="w-full" style="background:radial-gradient(ellipse at 50% 45%, transparent 50%, #6b451f55)"></div>';
  },
  map: ({ rand, A, cuts, c }) => {
    const vs = [90, 300, 520, 750, 960], hs = [120, 360, 1480, 1640, 1820];
    const roads = vs.map((x) => rect(x - 16, 0, 32, 1920, 'fill="#fff"')).join('') + hs.map((y) => rect(0, y - 16, 1080, 32, 'fill="#fff"')).join('');
    const b = times(46, () => { const x = rand() * 1040, y = rand() > 0.35 ? 1500 + rand() * 400 : rand() * 340; return rect(x, y, 40 + rand() * 60, 40 + rand() * 50, 'rx="6" fill="#d9dde0"'); });
    const pts = [[90, 1820], [90, 1640], [300, 1640], [300, 1480], [750, 1480], [750, 1640], [960, 1640], [960, 360], [520, 360], [520, 120], [300, 120]];
    const n = Math.max(2, cuts.length); let o = '';
    cuts.forEach((t, i) => A('#w-route', { strokeDashoffset: r3(1 - i / n) }, { strokeDashoffset: r3(1 - (i + 1) / n), duration: 1.2, ease: 'power2.inOut', immediateRender: i === 0 }, r3(t + 0.1)));
    const last = pts[pts.length - 1];
    A('#w-pin', { y: -300, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'bounce.out' }, r3(cuts[cuts.length - 1] + 1.2));
    return svg(`${rect(0, 0, 1080, 1920, 'fill="#eef0f1"')}${b}${roads}${path('M-20 420c300 80 500-60 1120 30v90c-600-90-820 50-1120-30z', 'fill="#bcdcf5"')}${rect(560, 1500, 170, 120, 'rx="16" fill="#cfe8c6"')}${path(`M${pts.map((p) => p.join(' ')).join('L')}`, `id="w-route" pathLength="1" stroke-dasharray="1" fill="none" stroke="${c.a}" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"`)}${circ(pts[0][0], pts[0][1], 24, `fill="#fff" stroke="${c.a}" stroke-width="12"`)}<g id="w-pin">${path(`M${last[0]} ${last[1]}c-60-70-50-130 0-130s60 60 0 130z`, 'fill="#e8412f"')}${circ(last[0], last[1] - 84, 18, 'fill="#fff"')}</g>${o}`) + `<div class="w-full" style="background:linear-gradient(180deg,transparent 8%,#eef0f1e6 18%,#eef0f1f0 74%,transparent 84%)"></div>`;
  },
  chart: ({ rand, A, cuts, c }) => {
    const n = Math.max(2, cuts.length); const pts = Array.from({ length: n + 1 }, (_, i) => [40 + (i * 1000) / n, 1840 - (i / n) ** 1.7 * 260 - rand() * 24]);
    cuts.forEach((t, i) => A('#w-line', { strokeDashoffset: r3(1 - i / n) }, { strokeDashoffset: r3(1 - (i + 1) / n), duration: 1.4, ease: 'power2.inOut', immediateRender: i === 0 }, r3(t + 0.1)));
    cuts.forEach((t, i) => A(`#w-pt${i}`, { scale: 0, transformOrigin: '50% 50%' }, { scale: 1, duration: 0.4, ease: 'back.out(3)' }, r3(t + 1.2)));
    const d = `M${pts.map((p) => p.map(r1).join(' ')).join('L')}`;
    return svg(`${times(5, (i) => rect(40, 1580 + i * 65, 1000, 2, `fill="${c.k}" opacity=".16"`))}${path(d, `id="w-line" pathLength="1" stroke-dasharray="1" fill="none" stroke="${c.a}" stroke-width="12" stroke-linejoin="round" stroke-linecap="round"`)}${cuts.map((_, i) => `<g id="w-pt${i}">${circ(pts[i + 1][0], pts[i + 1][1], 17, `fill="${c.g}" stroke="${c.a}" stroke-width="9"`)}</g>`).join('')}`);
  },
  dash: ({ rand, A, cuts, c, dur }) => {
    const bars = times(16, (i) => { const h = 50 + rand() * 190; A(`#w-b${i}`, { scaleY: 0.1, transformOrigin: '50% 100%' }, { scaleY: 1, duration: 0.8, ease: 'power3.out' }, r3(step({ cuts }, i % cuts.length))); return `<g id="w-b${i}">${rect(60 + i * 61, 1860 - h, 42, h, `rx="8" fill="${i % 5 === 2 ? c.a : c.b}" opacity=".8"`)}</g>`; });
    A('#w-don', { rotation: 0, transformOrigin: '50% 50%' }, { rotation: 180, duration: dur, ease: 'none' }, 0);
    return `<div class="w-full" style="background-image:radial-gradient(${c.k}18 2px,transparent 2.5px);background-size:44px 44px"></div>` + svg(`${bars}<g id="w-don">${circ(930, 150, 70, `fill="none" stroke="${c.b}" stroke-width="26" opacity=".35"`)}${circ(930, 150, 70, `fill="none" stroke="${c.a}" stroke-width="26" stroke-dasharray="190 260"`)}</g>${times(3, (i) => rect(60, 110 + i * 40, [300, 210, 250][i], 16, `rx="8" fill="${c.k}" opacity=".${25 - i * 6}"`))}`);
  },
  podium: ({ A, cuts, c }) => {
    const steps = [[390, 300], [90, 210], [690, 140]];
    const o = steps.map(([x, h], i) => { A(`#w-q${i}`, { y: 400 }, { y: 0, duration: 0.8, ease: 'back.out(1.3)' }, 0.2 + i * 0.2); return `<g id="w-q${i}">${rect(x, 1920 - h, 300, h + 420, `fill="${i ? c.b : c.a}"`)}${rect(x, 1920 - h, 300, 18, 'fill="#ffffff66"')}<text x="${x + 150}" y="${1920 - h + 120}" font-family="Arial,sans-serif" font-size="110" text-anchor="middle" fill="${i ? c.k : c.g}" aria-hidden="true">${i + 1}</text></g>`; }).join('');
    cuts.forEach((t, j) => A('#w-flash', { opacity: 0.4 }, { opacity: 0, duration: 0.6, immediateRender: j === 0 }, t));
    return `<div class="w-full" style="background:conic-gradient(from 160deg at 50% -10%, transparent 0 4deg, ${c.b}55 8deg 14deg, transparent 18deg 24deg, ${c.a}44 28deg 34deg, transparent 38deg)"></div>` + svg(o) + `<div id="w-flash" class="w-full" style="background:radial-gradient(circle at 50% 35%, ${c.k}66, transparent 60%)"></div>`;
  },
  news: ({ A, dur, c }) => {
    A('#w-globe', { x: 0 }, { x: -400, duration: dur, ease: 'none' }, 0);
    A('#w-bar1', { x: -1200 }, { x: 0, duration: 0.6, ease: 'power3.out' }, 0.1); A('#w-bar2', { x: 1200 }, { x: 0, duration: 0.6, ease: 'power3.out' }, 0.25);
    return `<div class="w-full" style="background:linear-gradient(200deg,${c.b},${c.g} 60%)"></div>` + svg(`<g opacity=".2" fill="none" stroke="${c.k}" stroke-width="4">${circ(540, 740, 470)}<clipPath id="w-gc">${circ(540, 740, 470)}</clipPath><g clip-path="url(#w-gc)"><g id="w-globe">${times(12, (i) => `<ellipse cx="${540 + (i - 3) * 130}" cy="740" rx="120" ry="470"/>`)}</g>${times(6, (i) => path(`M60 ${400 + i * 136}h960`))}</g></g><g id="w-bar1">${rect(0, 1690, 1080, 110, `fill="${c.a}"`)}</g><g id="w-bar2">${rect(0, 1806, 1080, 26, `fill="${c.k}"`)}</g><g id="w-bar3">${rect(0, 110, 250, 18, `fill="${c.a}"`)}</g>`);
  },
  aurora: ({ A, dur, c }) => {
    const cols = [c.a, c.b, '#38bdf8', '#f472b6'];
    return `<div class="w-full" style="filter:blur(90px) saturate(1.3)">${cols.map((col, i) => { A(`#w-a${i}`, { x: [-200, 300, -100, 200][i], y: [0, 200, 900, 1200][i], scale: 1, rotation: 0 }, { x: [300, -250, 250, -200][i], y: [300, 800, 500, 700][i], scale: 1.4, rotation: 90, duration: dur, ease: 'sine.inOut' }, 0); return `<div id="w-a${i}" style="position:absolute;left:${i * 120}px;top:0;width:760px;height:620px;border-radius:46% 54% 60% 40%;background:${col};opacity:.6"></div>`; }).join('')}</div>`;
  },
  flow: ({ rand, A, cuts, c }) => {
    // Flow field: lines that follow a smooth vector field, revealed in bands as scenes advance.
    const n = 120, seeds = [rand() * 6, rand() * 6];
    const lines = Array.from({ length: n }, () => { let x = rand() * 1080, y = rand() * 1920, d = `M${r1(x)} ${r1(y)}`; for (let j = 0; j < 22; j++) { const a = Math.sin(x / 260 + seeds[0]) * 1.6 + Math.cos(y / 320 + seeds[1]) * 1.8; x += Math.cos(a) * 26; y += Math.sin(a) * 26; d += `L${r1(x)} ${r1(y)}`; } return d; });
    const g = 5;
    for (let i = 0; i < g; i++) A(`#w-f${i} path`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 2.6, stagger: 0.05, ease: 'power1.inOut' }, r3(i === 0 ? 0 : step({ cuts }, i)));
    return svg(times(g, (i) => `<g id="w-f${i}" fill="none" stroke="${[c.a, c.b, c.k, c.a, c.b][i]}" stroke-width="${2 + i}" opacity="${0.5 - i * 0.05}" stroke-linecap="round">${lines.filter((_, j) => j % g === i).map((d) => path(d, 'pathLength="1" stroke-dasharray="1"')).join('')}</g>`)) + `<div class="w-full" style="background:radial-gradient(ellipse at 50% 42%, ${c.g}d0 20%, transparent 70%)"></div>`;
  },
  tree: ({ rand, A, cuts, c }) => {
    const lv = [[[540, 1900, -Math.PI / 2, 150]]]; const n = 6;
    const g = [];
    for (let l = 0; l < n; l++) { const next = []; g.push(lv[l].map(([x, y, a, len]) => { const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len; const s = 0.42 + rand() * 0.16; next.push([x2, y2, a - s, len * 0.8], [x2, y2, a + s, len * 0.8]); return path(`M${r1(x)} ${r1(y)}L${r1(x2)} ${r1(y2)}`, 'pathLength="1" stroke-dasharray="1"') + (l === n - 1 ? circ(x2, y2, 4, `fill="${c.a}" stroke="none"`) : ''); }).join('')); lv.push(next); }
    const each = Math.max(1, (cuts.length - 1) / (n - 1));
    g.forEach((_, l) => A(`#w-t${l} path`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.4, ease: 'power2.inOut' }, r3(step({ cuts }, Math.round(l * each)) + 0.1)));
    A(`#w-t${n - 1} circle`, { opacity: 0 }, { opacity: 1, duration: 0.5, stagger: 0.02 }, r3(cuts[cuts.length - 1] + 1.2));
    return svg(g.map((x, l) => `<g id="w-t${l}" fill="none" stroke="${c.k}" stroke-width="${r1(4 - l * 0.45)}" opacity=".75">${x}</g>`).join(''));
  },
  stairs: ({ A, cuts, c }) => {
    const n = Math.max(3, cuts.length), w = 960 / n, h = Math.min(60, 320 / n);
    cuts.forEach((t, i) => { A(`#w-s${i}`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.8, ease: 'power2.inOut' }, r3(t + 0.1)); const at = (j) => ({ x: 60 + w * (j + 0.5), y: 1850 - h * (j + 1) - 22 }); const p = at(Math.max(0, i - 1)), q = at(i); A('#w-ball', { x: p.x }, { x: q.x, duration: 0.6, ease: 'none', immediateRender: i === 0 }, r3(t + 0.5)); A('#w-ball', { y: p.y }, { y: Math.min(p.y, q.y) - 90, duration: 0.3, ease: 'power2.out', immediateRender: i === 0 }, r3(t + 0.5)); A('#w-ball', { y: Math.min(p.y, q.y) - 90 }, { y: q.y, duration: 0.3, ease: 'power2.in', immediateRender: false }, r3(t + 0.8)); });
    return svg(`<g fill="none" stroke="${c.k}" stroke-width="4">${cuts.map((_, i) => path(`M${r1(60 + w * i)} ${r1(1850 - h * i)}v${-r1(h)}h${r1(w)}`, `id="w-s${i}" pathLength="1" stroke-dasharray="1"`)).join('')}</g><circle id="w-ball" cx="0" cy="0" r="18" fill="${c.a}"/>`);
  },
  mosaic: ({ rand, A, cuts, c }) => {
    const s = 180; let o = '', n = 0; const pal = [c.a, c.b, c.k + '2a', '#ffffff14'];
    for (let y = 0; y < 11; y++) for (let x = 0; x < 6; x++) {
      if (y > 1 && y < 9) continue;
      const X = x * s, Y = y * s - (y < 2 ? 130 : 30), col = pal[Math.floor(rand() * 4)], t = Math.floor(rand() * 4);
      const sh = [rect(X, Y, s, s, `fill="${col}"`), circ(X + s / 2, Y + s / 2, s / 2, `fill="${col}"`), path(`M${X} ${Y + s}A${s} ${s} 0 01${X + s} ${Y}V${Y + s}Z`, `fill="${col}"`), path(`M${X} ${Y}h${s}L${X} ${Y + s}Z`, `fill="${col}"`)][t];
      o += `<g id="w-m${n}">${sh}</g>`;
      A(`#w-m${n}`, { x: (rand() - 0.5) * 1600, y: (rand() - 0.5) * 900, rotation: rand() > 0.5 ? 180 : -180, scale: 0.2, transformOrigin: '50% 50%' }, { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.8, ease: 'power3.inOut' }, r3(rand() * 0.5));
      const j = 1 + Math.floor(rand() * Math.max(1, cuts.length - 1));
      if (cuts[j]) A(`#w-m${n}`, { rotation: 0 }, { rotation: 90 * (rand() > 0.5 ? 1 : -1), duration: 0.6, ease: 'back.inOut(1.6)', immediateRender: false }, r3(cuts[j] + rand() * 0.3));
      n++;
    }
    return svg(o);
  },
  swiss: ({ A, cuts, c }) => {
    cuts.forEach((t, i) => { const a = [[-260, 0], [300, 45], [-120, 90], [220, -30]][i % 4], b = [[300, 45], [-120, 90], [220, -30], [-260, 0]][i % 4]; A('#w-big', { x: a[0], rotation: a[1], transformOrigin: '50% 50%' }, { x: b[0], rotation: b[1], duration: 0.9, ease: 'expo.inOut', immediateRender: i === 0 }, r3(Math.max(0, t - 0.2))); });
    return svg(`<g id="w-big">${circ(540, 1890, 330, `fill="${c.a}"`)}${rect(200, 1550, 340, 680, `fill="${c.g}"`)}</g>${times(6, (i) => rect(60 + i * 165, 70, 130, 8, `fill="${c.k}"`))}`);
  },
  hud: ({ A, dur, cuts, c, rand }) => {
    A('#w-tick', { x: 0 }, { x: -1080, duration: dur, ease: 'none' }, 0);
    cuts.forEach((t, j) => A('#w-blk', { scaleX: 1, transformOrigin: j % 2 ? '100% 50%' : '0% 50%' }, { scaleX: 0, duration: 0.5, ease: 'expo.out', immediateRender: j === 0 }, t));
    return `<div class="w-full" style="background-image:radial-gradient(${c.k}22 2px,transparent 2.6px);background-size:54px 54px"></div>` +
      svg(`<g id="w-tick">${times(80, (i) => rect(i * 28, 1850, 4, i % 5 ? 22 : 48, `fill="${c.k}" opacity=".6"`))}</g><g stroke="${c.k}" stroke-width="5" fill="none">${path('M50 130V60h70M960 60h70v70M50 1770v70h70M960 1840h70v-70')}</g>${circ(540, 90, 12, `fill="${c.a}"`)}${rect(570, 86, 160, 8, `fill="${c.k}" opacity=".5"`)}`) + `<div id="w-blk" class="w-full" style="background:${c.a}"></div>`;
  },
  grid3d: ({ A, dur, c }) => {
    A('#w-fl', { backgroundPosition: '0px 0px' }, { backgroundPosition: `0px ${Math.round(dur * 40)}px`, duration: dur, ease: 'none' }, 0);
    return `<div class="w-full" style="background:radial-gradient(ellipse 75% 40% at 50% 38%, ${c.a}30, transparent 70%)"></div><div style="position:absolute;left:-600px;right:-600px;top:1380px;height:560px;perspective:500px;perspective-origin:50% 0;overflow:hidden"><div id="w-fl" style="position:absolute;inset:0 0 auto 0;height:1500px;transform:rotateX(62deg);transform-origin:50% 0;background-image:linear-gradient(${c.k}33 3px,transparent 3px),linear-gradient(90deg,${c.k}33 3px,transparent 3px);background-size:160px 160px;-webkit-mask-image:linear-gradient(180deg,transparent,#000 30%);mask-image:linear-gradient(180deg,transparent,#000 30%)"></div></div>`;
  },
  neon: ({ A, dur, c, rand }) => {
    const l = times(9, (i) => { const x = 60 + i * 120; A(`#w-n${i}`, { opacity: 0.15 }, { opacity: 0.9, duration: 0.5 + rand() * 0.9, repeat: Math.ceil(dur), yoyo: true, ease: 'steps(3)' }, r3(rand())); return `<g id="w-n${i}">${path(`M${x} ${i % 2 ? 0 : 1920}V${i % 2 ? 140 + rand() * 100 : 1600 + rand() * 120}l${i % 3 ? 50 : -50} ${i % 2 ? 50 : -50}`, `stroke="${i % 2 ? c.b : c.a}" stroke-width="7" fill="none" stroke-linecap="round" style="filter:drop-shadow(0 0 14px ${i % 2 ? c.b : c.a})"`)}</g>`; });
    return `<div class="w-full" style="background-image:linear-gradient(${c.b}1c 2px,transparent 2px),linear-gradient(90deg,${c.b}1c 2px,transparent 2px);background-size:108px 108px"></div>` + svg(l) + '<div class="w-scan"></div>';
  },
  halftone: ({ A, dur, c }) => {
    A('#w-ht', { backgroundPosition: '0px 0px' }, { backgroundPosition: '120px 240px', duration: dur, ease: 'none' }, 0);
    return `<div class="w-full" style="background:linear-gradient(160deg, ${c.b} 0 34%, transparent 34.2%)"></div><div id="w-ht" class="w-full" style="background-image:radial-gradient(circle, ${c.k} 38%, transparent 41%);background-size:30px 30px;opacity:.3;-webkit-mask-image:linear-gradient(0deg,#000,transparent 42%);mask-image:linear-gradient(0deg,#000,transparent 42%)"></div>`;
  },
  film: ({ A, dur, rand, c }) => {
    A('#w-fj', { x: -4, y: 3 }, { x: 4, y: -3, duration: 0.17, repeat: Math.ceil(dur / 0.17), yoyo: true, ease: 'steps(2)' }, 0);
    A('#w-sc', { x: 0 }, { x: 700, duration: dur, ease: `steps(${Math.round(dur * 3)})` }, 0);
    const holes = [10, 1022].map((x) => times(22, (i) => rect(x, 20 + i * 88, 48, 56, 'rx="10" fill="#f2e6cf"'))).join('');
    return `<div class="w-full" style="background:radial-gradient(ellipse at 50% 42%, ${c.b}55, transparent 72%)"></div>` + svg(`<g id="w-fj">${rect(0, -20, 68, 1960, 'fill="#0b0906"')}${rect(1012, -20, 68, 1960, 'fill="#0b0906"')}${holes}</g><g id="w-sc" stroke="#fff3d6" opacity=".22">${times(5, () => path(`M${r1(80 + rand() * 280)} 0v1920`, `stroke-width="${r1(1 + rand() * 2)}"`))}</g>`) + '<div class="w-full w-grain strong"></div>';
  },
  bokeh: ({ rand, A, dur, c }) => svg(times(22, (i) => { A(`#w-k${i}`, { y: 0, opacity: 0.1 + rand() * 0.3 }, { y: -120 - rand() * 300, opacity: 0.15 + rand() * 0.4, duration: dur, ease: 'none' }, 0); return `<g id="w-k${i}">${circ(rand() * 1080, 200 + rand() * 1800, 14 + rand() * 70, `fill="${i % 3 ? c.a : c.b}"`)}</g>`; }), 'style="filter:blur(6px)"'),
};

// ── Characters that act each scene (mood changes the face) ──
const FACE = {
  alerta: { eye: 9, brow: -10, mouth: 'M-22 34q22-26 44 0' }, asombro: { eye: 14, brow: -22, mouth: 'M-13 30a13 17 0 1026 0a13 17 0 10-26 0' },
  calma: { eye: 8, brow: -14, mouth: 'M-18 28q18 14 36 0' }, positivo: { eye: 10, brow: -18, mouth: 'M-28 20q28 44 56 0z' },
};
const ACTOR = {
  stick: (id, mood, i) => {
    const f = FACE[mood] || FACE.calma; const up = mood === 'asombro' || mood === 'positivo';
    return `<svg id="${id}-act" class="actor" viewBox="0 0 320 520" fill="none" stroke="#221c22" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path d="M160 210V360M160 360l-58 130M160 360l58 130"/><g id="${id}-arm"><path d="${up ? 'M160 245L70 170 48 96' : 'M160 245L92 300 70 366'}"/></g><path d="${mood === 'alerta' ? 'M160 245L236 220 282 176' : 'M160 245L240 236 296 200'}"/><g id="${id}-head"><circle cx="160" cy="118" r="92" fill="#fff"/><g transform="translate(160 118)"><g fill="#221c22" stroke="none"><ellipse cx="-30" cy="-4" rx="${f.eye * 0.8}" ry="${f.eye * 1.2}"/><ellipse cx="36" cy="-4" rx="${f.eye * 0.8}" ry="${f.eye * 1.2}"/></g><path stroke-width="8" d="M-46 ${f.brow - 18}l28 ${mood === 'alerta' ? 12 : -4}M52 ${f.brow - 18}l-28 ${mood === 'alerta' ? 12 : -4}"/><path stroke-width="8" fill="${mood === 'positivo' ? '#d9392b' : 'none'}" d="${f.mouth}"/></g></g></svg>`;
  },
  face: (id, mood, i, c) => {
    const f = FACE[mood] || FACE.calma; const col = { alerta: '#ff6b57', asombro: '#ffc93b', calma: '#6bc7ff', positivo: '#5fd38a' }[mood] || c.a;
    return `<svg id="${id}-act" class="actor" viewBox="0 0 360 420"><ellipse cx="180" cy="396" rx="110" ry="16" fill="#0003"/><g id="${id}-head"><path d="M180 40c110 0 150 70 150 170s-50 170-150 170S30 310 30 210 70 40 180 40z" fill="${col}"/><path d="M180 40c110 0 150 70 150 170s-50 170-150 170c90-30 100-100 100-170S260 70 180 40z" fill="#0002"/><g transform="translate(180 190) scale(1.5)"><g fill="#fff"><circle cx="-32" r="24"/><circle cx="32" r="24"/></g><g id="${id}-pup" fill="#1b1820"><circle cx="-30" cy="2" r="${f.eye}"/><circle cx="34" cy="2" r="${f.eye}"/></g><g stroke="#1b1820" stroke-width="7" fill="${mood === 'positivo' ? '#7a1f2b' : 'none'}" stroke-linecap="round" stroke-linejoin="round"><path fill="none" d="M-52 ${f.brow - 16}l34 ${mood === 'alerta' ? 13 : -5}M52 ${f.brow - 16}l-34 ${mood === 'alerta' ? 13 : -5}"/><path transform="translate(0 16)" d="${f.mouth}"/></g></g></g></svg>`;
  },
  anime: (id, mood) => {
    const m = { alerta: 'M-14 62q14-14 28 0', asombro: 'M-9 60a9 12 0 1018 0a9 12 0 10-18 0', calma: 'M-10 60q10 7 20 0', positivo: 'M-18 54q18 30 36 0z' }[mood] || 'M-10 60q10 7 20 0';
    const eye = (x) => `<g transform="translate(${x} 12)"><path d="M-25-30q25-20 50 0" fill="none" stroke="#1a1830" stroke-width="9" stroke-linecap="round"/><ellipse rx="20" ry="28" fill="#1a1830"/><ellipse cy="7" rx="15" ry="18" fill="#4b7bec"/><circle cx="-7" cy="-11" r="8" fill="#fff"/><circle cx="8" cy="11" r="4.5" fill="#fff"/></g>`;
    return `<svg id="${id}-act" class="actor" viewBox="0 0 400 480"><g stroke="#1a1830" stroke-width="7" stroke-linejoin="round"><path d="M70 210C40 60 130 10 205 12s170 60 130 210l20 120-60-30-190 0-60 34z" fill="#3a2a4d"/><path d="M120 400q80-44 160 0l34 90H86z" fill="#e0485f"/><path d="M170 340h60v62q-30 24-60 0z" fill="#eec0a6"/><path d="M92 190c0 110 60 172 108 172s108-62 108-172c-40-60-176-60-216 0z" fill="#ffe1cf"/><path d="M82 220C88 80 160 60 205 62s122 24 114 158l-34-84-24 46-22-64-40 66-26-62-30 78-26-30z" fill="#4c3868"/></g><path d="M120 108q80-50 166-2" stroke="#b9a3ff" stroke-width="13" fill="none" stroke-linecap="round" opacity=".7"/><g id="${id}-head" transform="translate(200 224)">${eye(-48)}${eye(48)}<path d="${m}" stroke="#1a1830" stroke-width="6" fill="${mood === 'positivo' ? '#e0485f' : 'none'}" stroke-linecap="round" stroke-linejoin="round"/><g fill="#ff9aa8" opacity=".7"><ellipse cx="-74" cy="46" rx="17" ry="9"/><ellipse cx="74" cy="46" rx="17" ry="9"/></g></g>${mood === 'alerta' ? '<path id="' + id + '-drop" d="M322 96c-26 44-30 70-2 74s26-32 2-74z" fill="#8fd0ff" stroke="#1a1830" stroke-width="6"/>' : ''}${mood === 'asombro' ? `<g stroke="#ffc93b" stroke-width="10" stroke-linecap="round"><path d="M352 60l26-30M366 106l32-8M324 34l8-32"/></g>` : ''}</svg>`;
  },
  mascot: (id, mood, i, c) => {
    const f = FACE[mood] || FACE.calma; const hats = ['<path d="M90 70h140l-26-58h-88z" fill="#2b3b5e"/><path d="M62 70h196v20H62z" fill="#1d2942"/>', '<path d="M92 76q68-100 136 0z" fill="#e8aa38"/><path d="M64 74h192v16H64z" fill="#c98a2b"/>', '<path d="M160-10l60 96H100z" fill="#3f8f6b"/><circle cx="160" cy="-8" r="15" fill="#f4f1e8"/>'];
    return `<svg id="${id}-act" class="actor paper" viewBox="0 -30 320 470"><g id="${id}-arm"><rect x="8" y="196" width="62" height="34" rx="8" fill="${c.a}"/></g><rect x="250" y="196" width="62" height="34" rx="8" fill="${c.a}"/><rect x="92" y="330" width="40" height="80" rx="8" fill="#a9553b"/><rect x="188" y="330" width="40" height="80" rx="8" fill="#a9553b"/><g id="${id}-head"><rect x="48" y="84" width="224" height="256" rx="22" fill="${c.a}"/><g transform="translate(160 196)"><g fill="#1b1714"><rect x="-52" y="-22" width="22" height="${f.eye * 4}" rx="5"/><rect x="30" y="-22" width="22" height="${f.eye * 4}" rx="5"/></g><path d="${f.mouth}" transform="translate(0 22)" stroke="#1b1714" stroke-width="8" fill="none" stroke-linecap="round"/></g>${hats[i % 3]}</g></svg>`;
  },
};
function actorMotion(id, kind, A, start, len, i) {
  const st = kind === 'mascot' || kind === 'anime';
  const rep = (d) => Math.max(1, Math.floor((len - 0.6) / d));
  A(`#${id}-act`, { y: 420, scaleY: 0.7, transformOrigin: '50% 100%' }, { y: 0, scaleY: 1, duration: 0.6, ease: st ? 'steps(7)' : 'back.out(1.7)' }, start);
  A(`#${id}-head`, { rotation: -4, transformOrigin: '50% 90%' }, { rotation: 5, duration: 0.55, repeat: rep(0.55), yoyo: true, ease: st ? 'steps(4)' : 'sine.inOut' }, r3(start + 0.5));
  if (kind === 'stick' || kind === 'mascot') A(`#${id}-arm`, { rotation: -14, transformOrigin: '100% 60%' }, { rotation: 20, duration: 0.35, repeat: rep(0.35), yoyo: true, ease: st ? 'steps(3)' : 'sine.inOut' }, r3(start + 0.5));
  if (kind === 'face') A(`#${id}-pup`, { x: -8 }, { x: 10, duration: 0.8, repeat: rep(0.8), yoyo: true, ease: 'power3.inOut' }, r3(start + 0.6));
}

// ── Stage behind the illustration ──
const STAGE = {
  disc: (id, c) => `<i class="stage" style="width:600px;height:600px;border-radius:50%;background:${c.b}"></i>`,
  card: (id, c) => `<i class="stage" style="width:640px;height:600px;border-radius:44px;background:${c.k}12;border:3px solid ${c.k}30"></i>`,
  glass: () => '<i class="stage" style="width:660px;height:620px;border-radius:64px;background:linear-gradient(145deg,#ffffff55,#ffffff12 45%,#ffffff22);border:3px solid #ffffff88;box-shadow:0 40px 90px #0006,inset 0 2px 30px #ffffff55"></i>',
  polaroid: () => '<i class="stage" style="width:640px;height:680px;background:#fffdf6;box-shadow:0 26px 40px #0005;transform:rotate(-3deg)"></i>',
  lens: (id, c) => `<i class="stage" style="width:680px;height:680px;border-radius:50%;background:radial-gradient(circle at 40% 35%, #ffffff30, ${c.b}22 60%);border:22px solid ${c.k}26;box-shadow:0 0 0 6px ${c.a}88,inset 0 0 80px ${c.a}55"></i>`,
  burst: (id, c) => `<svg class="stage" viewBox="-320 -320 640 640" style="width:800px;height:800px"><path d="${Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * 6.2832, r = i % 2 ? 218 : 306; return `${i ? 'L' : 'M'}${r1(Math.cos(a) * r)} ${r1(Math.sin(a) * r)}`; }).join('')}Z" fill="#fff" stroke="${c.k}" stroke-width="13" stroke-linejoin="round"/></svg>`,
  plates: (id, c) => `<svg class="stage" viewBox="-400 -420 800 900" style="width:860px;height:960px">${[0, 1, 2].map((j) => `<g id="${id}-pl${j}"><path d="M0 ${60 + j * 12}l310 155-310 155-310-155z" fill="${['#23262b', c.b, '#33373f'][j]}" stroke="${c.k}55" stroke-width="3"/><path d="M-310 ${215 + j * 12}l310 155v26l-310-155zM310 ${215 + j * 12}l-310 155v26l310-155z" fill="#0b0c0e" stroke="${c.k}33" stroke-width="2"/><path d="M${j % 2 ? -310 : 310} ${215 + j * 12}h${j % 2 ? -70 : 70}" stroke="${c.a}" stroke-width="4"/><circle cx="${j % 2 ? -384 : 384}" cy="${215 + j * 12}" r="9" fill="${c.a}"/></g>`).reverse().join('')}</svg>`,
  pedestal: (id, c) => `<svg class="stage" viewBox="-400 -400 800 900" style="width:860px;height:960px"><ellipse cx="0" cy="330" rx="320" ry="92" fill="${c.b}"/><path d="M-320 330v56c0 50 143 92 320 92s320-42 320-92v-56c0 50-143 92-320 92s-320-42-320-92z" fill="#0006"/><ellipse cx="0" cy="322" rx="250" ry="66" fill="#ffffff22"/></svg>`,
  frame: (id, c) => `<i class="stage" style="width:700px;height:640px;border:5px solid ${c.k}"></i><i class="stage" style="width:660px;height:600px;border:2px solid ${c.k}"></i>`,
};

// ── Transitions over each cut (a clip of its own, centred on the cut) ──
const SEAM = {
  flash: (id, c, A, t) => { A(`#${id} i`, { opacity: 0 }, { opacity: 0.95, duration: 0.12, ease: 'power2.in' }, t); A(`#${id} i`, { opacity: 0.95 }, { opacity: 0, duration: 0.4, ease: 'power2.out', immediateRender: false }, r3(t + 0.12)); return `<i class="w-full" style="background:${c.k}"></i>`; },
  wipe: (id, c, A, t) => { A(`#${id} i`, { xPercent: -115, skewX: -14 }, { xPercent: 115, skewX: -14, duration: 0.6, stagger: 0.06, ease: 'power2.inOut' }, t); return `<i class="w-full" style="left:-240px;right:-240px;background:${c.b}"></i><i class="w-full" style="left:-240px;right:-240px;background:${c.a}"></i>`; },
  iris: (id, c, A, t) => { A(`#${id} i`, { scale: 1 }, { scale: 0, duration: 0.3, ease: 'power3.in' }, t); A(`#${id} i`, { scale: 0 }, { scale: 1, duration: 0.36, ease: 'power3.out', immediateRender: false }, r3(t + 0.3)); return `<i style="position:absolute;left:-660px;top:-260px;width:2400px;height:2400px;border-radius:50%;box-shadow:0 0 0 2600px ${c.seam || c.b}"></i>`; },
  bars: (id, c, A, t) => { A(`#${id} i`, { scaleY: 0, transformOrigin: '50% 0%' }, { scaleY: 1, duration: 0.26, stagger: 0.025, ease: 'power3.in' }, t); A(`#${id} i`, { scaleY: 1, transformOrigin: '50% 100%' }, { scaleY: 0, duration: 0.28, stagger: 0.025, ease: 'power3.out', immediateRender: false }, r3(t + 0.37)); return times(6, (i) => `<i style="position:absolute;top:0;bottom:0;left:${i * 16.667}%;width:16.9%;background:${i % 2 ? c.a : c.b}"></i>`); },
  tiles: (id, c, A, t, rand) => { const o = Array.from({ length: 60 }, (_, i) => i).sort(() => rand() - 0.5); A(`#${id} i`, { opacity: 0 }, { opacity: 1, duration: 0.01, stagger: 0.005, ease: 'none' }, t); A(`#${id} i`, { opacity: 1 }, { opacity: 0, duration: 0.01, stagger: 0.005, ease: 'none', immediateRender: false }, r3(t + 0.34)); return o.map((p) => `<i style="position:absolute;left:${(p % 6) * 16.667}%;top:${Math.floor(p / 6) * 10}%;width:17%;height:10.1%;background:${p % 3 ? c.seam || c.g : c.a}"></i>`).join(''); },
  page: (id, c, A, t) => { A(`#${id} i`, { xPercent: 112, rotation: 6 }, { xPercent: 0, rotation: 0, duration: 0.3, ease: 'steps(6)' }, t); A(`#${id} i`, { xPercent: 0, rotation: 0 }, { xPercent: -116, rotation: -6, duration: 0.34, ease: 'steps(7)', immediateRender: false }, r3(t + 0.31)); return `<i class="w-full" style="top:-160px;bottom:-160px;background:${c.seam || c.b};box-shadow:0 0 60px #0007"></i>`; },
  brush: (id, c, A, t) => { A(`#${id} path`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.34, ease: 'power1.in' }, t); A(`#${id} path`, { strokeDashoffset: 0 }, { strokeDashoffset: -1, duration: 0.36, ease: 'power1.out', immediateRender: false }, r3(t + 0.34)); return svg(`<path pathLength="1" stroke-dasharray="1 1" d="M-200 120L1280 420L-200 760L1280 1080L-200 1420L1280 1720L-200 2000" fill="none" stroke="${c.seam || c.a}" stroke-width="440" stroke-linejoin="round"/>`); },
  glitch: (id, c, A, t) => { A(`#${id} i`, { x: -1100, opacity: 1 }, { x: 1100, opacity: 1, duration: 0.34, stagger: 0.03, ease: 'steps(5)' }, t); return times(9, (i) => `<i style="position:absolute;left:-60px;width:1200px;top:${4 + i * 11}%;height:${3 + (i * 7) % 8}%;background:${[c.a, c.b, c.k][i % 3]};opacity:0;mix-blend-mode:screen"></i>`); },
};

// ── Entrances ──
const IN = {
  soft: [{ y: 120, opacity: 0 }, { scale: 0.86, opacity: 0 }],
  fade: [{ opacity: 0 }],
  whip: [{ x: 1100, filter: 'blur(24px)' }, { x: -1100, filter: 'blur(24px)' }, { y: 1200, filter: 'blur(24px)' }, { y: -1200, filter: 'blur(24px)' }],
  drop: [{ y: -1100, rotation: -7 }, { y: -1100, rotation: 6 }, { x: -1000, rotation: -9 }],
  pop: [{ scale: 0, rotation: -12 }, { scale: 0, rotation: 10 }],
  zoom: [{ scale: 2.8, opacity: 0, filter: 'blur(20px)' }, { scale: 0.25, opacity: 0, filter: 'blur(14px)' }],
  flip: [{ rotationY: 95, opacity: 0, transformPerspective: 1400 }, { rotationX: -85, opacity: 0, transformPerspective: 1400 }, { rotationY: -95, opacity: 0, transformPerspective: 1400 }],
  slide: [{ x: 1080 }, { y: 1000 }, { x: -1080 }],
};

// Subtitle treatments
const strip = (bg, ink, extra = '') => `.sub{left:70px;right:70px;padding:26px 34px;background:${bg};color:${ink};text-shadow:none;${extra}}`;
const extrude = (col, n, dir = 1) => Array.from({ length: n }, (_, i) => `${dir * (i + 1) * 2}px ${(i + 1) * 2}px 0 ${col}`).join(',');
const outline = (col, w = 5) => `paint-order:stroke fill;-webkit-text-stroke:${w * 2}px ${col};text-shadow:none;`;

// Each look: p = palette [ground, ink, accent, accent2] (null = follows the theme), bg + o (options), font, in, ease,
// cam (camera inside the scene), seam, stage, actor, css, boil (hand-drawn line), hl (headline on the theme accent?)
export const LOOKS = {
  // ── Motion ──
  kinetic: { p: ['#0e0f0e', '#f1eee6', '#ddf53d', '#2f3cff'], bg: 'hud', font: 'impact', in: 'whip', ease: 'expo.out', cam: 'push', seam: null, css: '.bar{height:300px}.headline{font-size:150px;line-height:.92}.headline.long{font-size:112px}.headline.xl{font-size:176px;text-shadow:none}.ico{filter:none;stroke-width:11}.ico.big{width:430px;height:430px}.num{text-shadow:none;font-size:340px}' },
  showreel: { p: ['#0a0a0b', '#f4f4f0', '#ff3b30', '#d7ff00'], bg: 'hud', font: 'black', in: 'zoom', ease: 'expo.out', cam: 'orbit', seam: 'glitch', stage: 'frame', css: '.ico{filter:drop-shadow(5px 0 0 #ff003388) drop-shadow(-5px 0 0 #00e5ff88)}.headline{text-shadow:4px 0 0 #ff003377,-4px 0 0 #00e5ff77}' },
  suizo: { p: ['#f3f1ea', '#111111', '#e4002b', '#111111'], bg: 'swiss', font: 'black', in: 'slide', ease: 'expo.out', cam: 'push', seam: null, css: '.ico{filter:none;stroke-width:13;stroke-linecap:butt}.headline{font-size:120px;text-transform:none;letter-spacing:-.045em}.headline.long{font-size:96px}.headline.xl{font-size:150px;text-shadow:none}.num{text-shadow:none;font-size:360px;letter-spacing:-.06em}.sub{text-shadow:none}.ring,.orbit{display:none}' },
  camara: { p: null, bg: 'stars3d', alt: 'bokeh', font: 'black', in: 'zoom', ease: 'power4.out', cam: 'dive', seam: 'flash', css: '.ico{stroke-width:8}' },
  dan: { p: ['#000000', '#f4f4f4', '#ffffff', '#8a8a8a'], bg: 'tree', font: 'light', in: 'fade', ease: 'power2.out', cam: 'push', seam: null, css: '.ico{filter:none;stroke-width:2.6;width:420px;height:420px}.headline,.label,.cap,.chip,.handle,.pill{text-transform:lowercase;font-weight:300;letter-spacing:0}.headline{font-size:76px}.headline.xl{font-size:92px;text-shadow:none}.num{text-shadow:none;font-size:230px;font-weight:300}.sub{font-weight:300;font-size:56px;text-transform:lowercase}.ring{border-width:2px}.chip{background:none;border-width:2px;border-color:#fff6}.sat{box-shadow:none}' },
  linea: { p: ['#000000', '#f4f4f4', '#ffffff', '#bdbdbd'], bg: 'stairs', font: 'light', in: 'fade', ease: 'power2.out', cam: null, seam: null, css: '.ico{filter:none;stroke-width:3}.headline,.label,.cap,.chip,.handle,.pill,.sub{text-transform:lowercase;font-weight:300;letter-spacing:0}.headline.xl{text-shadow:none;font-size:96px}.num{text-shadow:none;font-weight:300}.ring{border-width:2px}.chip{background:none;border-width:2px;border-color:#fff6}.sat{box-shadow:none}' },
  iconos: { p: null, bg: 'glow', font: 'round', in: 'pop', ease: 'back.out(1.7)', cam: 'float', seam: 'wipe', stage: 'disc', rain: true, css: '.ico{filter:none;stroke-width:10}.stage{opacity:.28}' },
  figuras: { p: null, bg: 'glow', font: 'round', in: 'pop', ease: 'elastic.out(1,0.6)', cam: 'float', seam: 'iris', morph: true, css: '.ico{filter:none;stroke-width:10}' },
  mosaico: { p: ['#12263a', '#fff8e7', '#ff8552', '#06bcc1'], bg: 'mosaic', font: 'round', in: 'flip', ease: 'power3.out', cam: null, seam: 'tiles', stage: 'card', css: '.ico{filter:none;stroke-width:11}.headline.xl{text-shadow:none}.num{text-shadow:none}' },
  // ── Dibujo ──
  anime: { p: ['#5aa9f0', '#1a1830', '#e0485f', '#a9d8ff'], bg: 'speed', font: 'round', in: 'whip', ease: 'power4.out', cam: 'float', seam: 'wipe', actor: 'anime', css: `.ico{filter:none;stroke-width:12}.headline{color:#fff;${outline('#1a1830', 9)}}.num{color:#ffe14d;${outline('#1a1830', 12)}}.label,.cap,.vs,.arrow,.handle,.ref{color:#fff;${outline('#1a1830', 7)}opacity:1}.sub{color:#fff;${outline('#1a1830', 8)}}.sub .k{color:#ffe14d}.chip{background:#fff;border:7px solid #1a1830;color:#1a1830}.bar{background:#ffffffaa;border:7px solid #1a1830}.pill{color:#fff}` },
  crayon: { p: ['#f7efdd', '#4a3631', '#d2552f', '#5c6ba8'], bg: 'crayon', font: 'hand', in: 'soft', ease: 'steps(6)', cam: 'sway', seam: 'page', boil: true, tint: true, seamCol: '#f3d9a4', css: '.ico{filter:url(#rf-crayon);stroke-width:13}.headline{text-transform:none;line-height:1.2;letter-spacing:0}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none}.chip{background:#fff8;border:6px solid #4a3631;border-radius:40px 60px 36px 54px}.ring{filter:url(#rf-boil)}' },
  stick: { p: ['#7ed0ff', '#221c22', '#d9392b', '#ffe14d'], bg: 'rays', o: { alpha: '55' }, font: 'round', in: 'whip', ease: 'power4.out', cam: 'float', seam: 'wipe', actor: 'stick', css: `.ico{filter:none;stroke-width:13;color:#221c22}.headline{color:#fff;${outline('#221c22', 9)}}.num{color:#ffe14d;${outline('#221c22', 12)}}.label,.cap,.vs,.arrow,.handle,.ref{color:#fff;${outline('#221c22', 7)}opacity:1}.sub{color:#fff;${outline('#221c22', 8)}}.sub .k{color:#ffe14d}.chip{background:#fff;border:8px solid #221c22}.bar{background:#fff;border:8px solid #221c22}.pill{color:#fff;border:8px solid #221c22}` },
  pizarra: { p: ['#24443a', '#f4f1e4', '#ffd86b', '#9fd8ff'], bg: 'board', o: { dark: true }, font: 'hand', in: 'fade', ease: 'power1.out', cam: null, seam: 'brush', boil: true, seamCol: '#2f574a', css: '.ico{filter:url(#rf-chalk);stroke-width:7}.headline{text-transform:none;line-height:1.2;letter-spacing:0;filter:url(#rf-chalk)}.headline.xl,.num{text-shadow:none}.chip{background:none;border:5px solid #f4f1e4;border-radius:30px}.bar{border:4px solid #f4f1e4;background:none}' },
  marcador: { p: ['#ffffff', '#23262b', '#d9392b', '#1f5cc4'], bg: 'board', o: { frame: '#b9c0c7' }, font: 'hand', in: 'fade', ease: 'power1.out', cam: 'push', seam: 'brush', boil: true, hi: true, seamCol: '#eef1f4', css: '.ico{filter:url(#rf-boil);stroke-width:10}.headline{text-transform:none;line-height:1.25;letter-spacing:0}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none}.chip{background:#fff;border:6px solid #23262b;border-radius:30px 44px 26px 40px}.sub .k{background:linear-gradient(0deg,#ffe96b 46%,transparent 46%)}' },
  garabatos: { p: ['#fffdf6', '#1d1d24', '#e0355b', '#2a6df4'], bg: 'ruled', font: 'hand', in: 'soft', ease: 'steps(5)', cam: 'sway', seam: 'page', boil: true, circle: true, seamCol: '#fff3c4', css: '.ico{filter:url(#rf-boil);stroke-width:9}.headline{text-transform:none;line-height:1.25;letter-spacing:0}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none}.chip{background:#fff;border:5px solid #1d1d24;border-radius:26px 48px 30px 44px}' },
  acuarela: { p: ['#fbf5e9', '#2b2233', '#c8334f', '#4f86c6'], bg: 'wash', font: 'serif', in: 'soft', ease: 'power2.out', cam: 'sway', seam: 'brush', boil: true, tint: true, seamCol: '#f3dcc0', css: '.ico{filter:url(#rf-bleedline);stroke-width:8}.headline{text-transform:none;letter-spacing:-.01em;line-height:1.1}.headline.xl,.num{text-shadow:none}.sub{text-shadow:0 0 16px #fbf5e9,0 0 30px #fbf5e9}.chip{background:#ffffffa8;border:0;border-radius:50px}' },
  comic: { p: ['#ffd400', '#141414', '#e2231a', '#ff9d00'], bg: 'rays', o: { dots: true, alpha: 'aa' }, font: 'comic', in: 'pop', ease: 'back.out(2.2)', cam: 'float', seam: 'iris', stage: 'burst', css: `.ico{filter:none;stroke-width:13}.headline{color:#fff;transform:rotate(-3deg);${outline('#141414', 10)}}.headline.xl{color:#ffe600}.num{color:#fff;${outline('#141414', 14)}}.label,.vs,.arrow,.handle,.cap{color:#fff;${outline('#141414', 7)}opacity:1}${strip('#ffffff', '#141414', 'border:8px solid #141414;box-shadow:12px 12px 0 #141414;')}.chip{background:#fff;border:8px solid #141414;box-shadow:8px 8px 0 #141414}.bar{background:#fff;border:8px solid #141414}.pill{color:#fff;border:8px solid #141414;box-shadow:10px 10px 0 #141414!important}` },
  libreta: { p: ['#f4ecd8', '#2e2a39', '#a83b24', '#4a6fa5'], bg: 'ruled', font: 'hand', in: 'drop', ease: 'steps(7)', cam: 'sway', seam: 'page', stage: 'polaroid', boil: true, seamCol: '#e6d7b4', css: '.ico{filter:url(#rf-boil);stroke-width:8;width:430px;height:430px}.headline{text-transform:none;line-height:1.2;letter-spacing:0}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none}.chip{background:#fff9c9;border:0;border-radius:4px;box-shadow:6px 10px 14px #0003}' },
  reaccion: { p: ['#2b1e5c', '#ffffff', '#ffc93b', '#ff6b9a'], bg: 'rays', o: { alpha: '2e', spin: 60 }, font: 'round', in: 'pop', ease: 'elastic.out(1,0.65)', cam: 'float', seam: 'iris', actor: 'face', css: '.ico{filter:none;stroke-width:11}.headline.xl,.num{text-shadow:0 8px 0 #0004}' },
  // ── Papel ──
  papel: { p: ['#bfe3f2', '#3a2a30', '#c9442b', '#f0b84b'], bg: 'paper', o: { layers: ['#7fb069', '#4f8a5b', '#2f5d50'] }, font: 'round', in: 'drop', ease: 'steps(8)', cam: 'sway', seam: 'page', cut: true, css: `.ico{filter:drop-shadow(0 0 0 #fff) drop-shadow(0 10px 8px #0004);stroke-width:16}.headline.xl,.num{text-shadow:0 8px 8px #0003}${strip('#fffaf0', '#3a2a30', 'box-shadow:0 14px 18px #0004;transform:rotate(-.6deg);')}.chip{background:#fffaf0;border:0;border-radius:18px;box-shadow:0 12px 14px #0003}.pill{border-radius:18px}` },
  carton: { p: ['#d9b98a', '#2a1c14', '#c25a3c', '#2b3b5e'], bg: 'paper', o: { layers: ['#c79a5b', '#a97a43', '#6d4a2a'], sun: false, torn: true }, font: 'impact', in: 'drop', ease: 'steps(7)', cam: 'sway', seam: 'page', actor: 'mascot', seamCol: '#b98a52', css: `.ico{filter:drop-shadow(0 8px 6px #0005);stroke-width:14}.headline{color:#fffaf0;background:#2b3b5e;padding:22px 40px;box-shadow:0 14px 16px #0005}.headline.xl{color:#fffaf0;text-shadow:none}.num{text-shadow:0 8px 8px #0003}${strip('#efe5cf', '#2a1c14', 'box-shadow:0 12px 14px #0005;')}.chip{background:#efe5cf;border:0;border-radius:10px;box-shadow:0 12px 14px #0004}.pill{border-radius:10px;color:#fff}` },
  collage: { p: ['#e9e2d2', '#1f1c1a', '#d63a2f', '#2f7f86'], bg: 'collage', font: 'serif', in: 'drop', ease: 'steps(6)', cam: 'sway', seam: 'page', stage: 'polaroid', seamCol: '#d7c9a8', css: `.ico{filter:none;stroke-width:10;width:430px;height:430px}.headline{background:#1f1c1a;color:#fff;padding:14px 30px;transform:rotate(-2deg)}.headline.xl{background:#d63a2f;color:#fff;text-shadow:none}.num{text-shadow:none;background:#fffdf6;padding:0 40px}.label,.cap{background:#fffdf6;padding:4px 20px}${strip('#fffdf6', '#1f1c1a', 'box-shadow:0 12px 16px #0004;transform:rotate(.8deg);')}.chip{background:#fffdf6;border:0;border-radius:4px;box-shadow:0 10px 14px #0004}.pill{border-radius:4px;color:#fff}` },
  origami: { p: ['#f6e7e4', '#2d2a3a', '#d8394e', '#f3a683'], bg: 'lowfold', alt: 'paper', o: { layers: ['#f3a683', '#e77f67', '#cf6a87'], torn: true, sun: false }, font: 'black', in: 'flip', ease: 'power3.out', cam: 'orbit', seam: 'wipe', stage: 'disc', css: '.ico{filter:drop-shadow(0 12px 8px #0003);stroke-width:10;stroke-linejoin:miter;stroke-linecap:butt}.stage{clip-path:polygon(50% 0,100% 38%,82% 100%,18% 100%,0 38%);border-radius:0!important;background:linear-gradient(135deg,#fff 50%,#f3d3cc 50%)!important}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none;background:#f6e7e4e8;padding:18px 26px}.chip{border-radius:0;background:#fff;border:0;clip-path:polygon(4% 0,100% 0,96% 100%,0 100%)}' },
  // ── Retro ──
  pixel: { p: ['#1d1b2e', '#fff8e8', '#ffd35e', '#e24a5e'], bg: 'pixel', font: 'mono', in: 'drop', ease: 'steps(8)', cam: null, seam: 'tiles', pixel: true, css: `.visual .hero{filter:url(#rf-pixel);will-change:transform}.ico{filter:none;stroke-width:12}.headline,.num,.label,.cap,.chip,.pill{letter-spacing:-.03em}.headline.xl,.headline,.num{text-shadow:${extrude('#1d1b2e', 5)}}.sub{left:60px;right:60px;background:#1d1b2eee;border:8px solid #fff8e8;padding:26px 30px;font-size:56px;text-shadow:none}.chip,.pill,.bar,.fill{border-radius:0}.chip{background:#1d1b2e;border:6px solid #ffd35e}` },
  arcade: { p: ['#0b0b1e', '#ffffff', '#f7c531', '#2fa35b'], bg: 'arcade', alt: 'crt', o: { code: true, col: '#5aa8ff' }, font: 'mono', in: 'slide', ease: 'steps(9)', cam: null, seam: 'tiles', pixel: true, coins: true, css: `.visual .hero{filter:url(#rf-pixel);will-change:transform}.ico{filter:none;stroke-width:13}.headline{color:#fff;text-shadow:${extrude('#e8412f', 5)}}.headline.xl{color:#f7c531}.num{text-shadow:${extrude('#e8412f', 6)}}.sub{background:#000;border:6px solid #2fa35b;padding:26px 30px;font-size:54px;text-shadow:none}.chip,.pill,.bar,.fill{border-radius:0}.chip{background:#12122e;border:6px solid #5aa8ff}` },
  bloques: { p: ['#86b3f5', '#1f1a16', '#7a2f0c', '#ffd35e'], bg: 'blocks', font: 'mono', in: 'drop', ease: 'bounce.out', cam: 'orbit', seam: 'tiles', pixel: true, css: `.visual .hero{filter:url(#rf-pixel);will-change:transform}.ico{filter:drop-shadow(10px 10px 0 #0005);stroke-width:18}.headline{color:#fff;text-shadow:${extrude('#2f2a25', 5)}}.headline.xl{color:#ffe14d}.num{color:#fff;text-shadow:${extrude('#2f2a25', 7)}}.label,.cap,.vs,.arrow,.handle,.ref{color:#fff;opacity:1;text-shadow:${extrude('#2f2a25', 3)}}.sub{color:#fff;background:#2f2a25e0;padding:22px 28px;font-size:56px;text-shadow:none}.sub .k{color:#ffe14d}.chip,.pill,.bar,.fill{border-radius:0}.chip{color:#fff;background:#6e6e6e;border:6px solid #2f2a25;box-shadow:inset 6px 6px 0 #fff5,inset -6px -6px 0 #0005}.pill{color:#fff;background:#4c8631}` },
  vhs: { p: ['#140d2b', '#f7f2ff', '#ff4d8d', '#35e0ff'], bg: 'crt', font: 'mono', in: 'slide', ease: 'steps(7)', cam: 'jitter', seam: 'glitch', css: '.ico{filter:drop-shadow(7px 0 0 #ff004c99) drop-shadow(-7px 0 0 #00eaff99)}.headline,.num,.sub{text-shadow:5px 0 0 #ff004c88,-5px 0 0 #00eaff88}.chip{border-radius:0}' },
  terminal: { p: ['#020a05', '#c9ffd9', '#3dff7c', '#12a150'], bg: 'crt', o: { code: true }, font: 'mono', in: 'fade', ease: 'steps(4)', cam: null, seam: 'glitch', type: true, css: '.headline{text-transform:none;font-size:84px}.headline:before{content:"> "}.headline.xl{font-size:104px}.chip,.pill,.bar,.fill{border-radius:0}.chip{background:#04170b}.sub{font-size:56px}' },
  synthwave: { p: ['#0b0221', '#ffffff', '#ff6ac1', '#22d3ee'], bg: 'synth', font: 'impact', in: 'zoom', ease: 'power3.out', cam: 'push', seam: 'flash', css: '.headline,.num{background:linear-gradient(180deg,#fff 20%,#9be7ff 48%,#ff6ac1 52%,#ffd35e);-webkit-background-clip:text;background-clip:text;color:transparent!important;text-shadow:none!important;filter:drop-shadow(0 0 3px #0b0221) drop-shadow(0 0 6px #0b0221) drop-shadow(0 6px 10px #0b0221)}.sub{background:#0b0221b8;border-radius:24px;padding:18px 26px}' },
  lowpoly: { p: ['#7b3f61', '#fff6e0', '#fff21a', '#3f5a4a'], bg: 'lowpoly', font: 'black', in: 'flip', ease: 'steps(12)', cam: 'orbit', seam: null, d3: true, css: `.ico{stroke-width:20;stroke-linejoin:miter;stroke-linecap:butt;filter:url(#rf-3d) drop-shadow(0 26px 16px #0006)}.headline,.num,.label,.cap,.handle{${outline('#2a1a1f', 7)}}.headline.xl{text-shadow:none}.sub{color:#fff21a;${outline('#15100a', 7)}}.chip{background:#2a1a1fcc}` },
  // ── 3D ──
  explotada: { p: ['#101216', '#f3f1ed', '#f08a5d', '#3d424b'], bg: 'studio', font: 'black', in: 'soft', ease: 'power3.out', cam: 'tilt', seam: null, stage: 'plates', d3: true, css: '.ico{stroke-width:13;filter:url(#rf-3d) drop-shadow(0 40px 30px #000a);}.hero>.ico{width:380px;height:380px;margin-bottom:190px}.hero{margin-bottom:110px}.headline.xl{text-shadow:none}.ring{display:none}' },
  cine3d: { p: ['#0a0b0e', '#f4efe8', '#ffb43c', '#5aa8ff'], bg: 'grid3d', font: 'black', in: 'flip', ease: 'power3.out', cam: 'orbit', seam: 'flash', d3: true, css: '.ico{stroke-width:15;filter:url(#rf-3d) drop-shadow(0 0 44px currentColor)}.num{text-shadow:0 10px 0 #7a4a08,0 0 70px #ffb43c99}' },
  caricatura3d: { p: ['#2273bd', '#ffffff', '#ffe14d', '#174f8a'], bg: 'studio', font: 'round', in: 'whip', ease: 'power4.out', cam: 'orbit', seam: 'wipe', actor: 'face', actor3d: true, d3: true, css: `.ico{stroke-width:20;filter:url(#rf-3d) drop-shadow(0 26px 18px #0005)}.actor{filter:url(#rf-clay) drop-shadow(0 20px 18px #0004)}.headline,.num,.label,.cap,.handle,.sub{${outline('#0c2a4a', 7)}}.headline.xl{text-shadow:none}.chip{background:#0c2a4a99}.ring{border-color:#ff3b3b}.pill{color:#0c2a4a}` },
  producto: { p: ['#0b0b0d', '#f2fbff', '#5cc8e6', '#24424d'], bg: 'studio', font: 'light', in: 'soft', ease: 'power2.out', cam: 'orbit', seam: null, stage: 'pedestal', d3: true, css: '.ico{stroke-width:14;filter:url(#rf-metal) drop-shadow(0 30px 34px #000)}.ico.big{width:470px;height:470px;margin-bottom:70px}.hero{margin-bottom:90px}.headline{font-weight:300;text-transform:none;letter-spacing:-.02em}.headline.xl{color:#f2fbff;text-shadow:none}.ring,.orbit{display:none}.num{text-shadow:none;font-weight:300}' },
  isometrico: { p: ['#1c2541', '#f5f7ff', '#ffb703', '#3a86ff'], bg: 'iso', font: 'black', in: 'drop', ease: 'bounce.out', cam: 'float', seam: 'bars', iso: true, css: `.ico{stroke-width:15;filter:${[1, 2, 3, 4, 5].map(() => 'drop-shadow(-5px 5px 0 #0b1330)').join(' ')}}.hero>.ico{transform:rotateX(0) skewY(-12deg) scale(.95)}.headline,.num{text-shadow:${extrude('#0b1330', 6, -1)}}.chip{border-radius:14px;box-shadow:-10px 10px 0 #0b1330;background:#2a3560}.pill{border-radius:14px}` },
  arcilla: { p: ['#f7d9c4', '#4b2e39', '#c2410c', '#8ecae6'], bg: 'bokeh', font: 'round', in: 'pop', ease: 'steps(9)', cam: 'sway', seam: 'iris', stage: 'disc', d3: true, seamCol: '#f2b89a', css: '.ico{stroke-width:17;filter:url(#rf-clay) drop-shadow(0 20px 14px #0004)}.ico.xs,.ico.sm{stroke-width:20}.stage{filter:url(#rf-clay) drop-shadow(0 30px 24px #0003)}.headline{filter:url(#rf-clay)}.headline.xl,.num{text-shadow:none;filter:url(#rf-clay) drop-shadow(0 10px 8px #0003)}.sub{text-shadow:none}.chip{background:#fff3e8;border:0;box-shadow:inset 0 -10px 16px #0002,0 14px 18px #0002}.pill{box-shadow:inset 0 -10px 16px #0003}' },
  vidrio: { p: ['#101a3a', '#ffffff', '#7cf5ff', '#9b5cff'], bg: 'aurora', font: 'black', in: 'soft', ease: 'power3.out', cam: 'tilt', seam: 'flash', stage: 'glass', css: '.ico{filter:drop-shadow(0 10px 18px #0005);stroke-width:8;color:#fff}.headline.xl{color:#fff;text-shadow:0 6px 30px #0006}.num{color:#fff;text-shadow:0 8px 40px #0007}.ring,.orbit{display:none}.sub{background:#0b12308c;border:2px solid #ffffff55;border-radius:40px;padding:26px 34px}.chip{background:linear-gradient(145deg,#ffffff40,#ffffff14);border:2px solid #ffffff77}.bar{background:#ffffff26;border:2px solid #ffffff55}' },
  // ── Ciencia ──
  planetas: { p: ['#140c3f', '#ffffff', '#ffc93b', '#ff3d6e'], bg: 'stars', font: 'round', in: 'pop', ease: 'back.out(1.4)', cam: 'float', seam: 'iris', stage: 'disc', tint: true, seamCol: '#0c0830', css: '.ico{filter:none;stroke-width:10}.stage{background:#3a1f86!important;box-shadow:inset -60px -30px 0 #2a1250,0 0 0 26px #8d7dff22,0 0 0 60px #8d7dff14}.headline.xl,.num{text-shadow:none}.chip{border:0;background:#3a1f86}.sub{text-shadow:0 4px 0 #0c0830}' },
  microscopio: { p: ['#05141a', '#e8fbff', '#ff7ab6', '#35d0ba'], bg: 'scope', font: 'black', in: 'zoom', ease: 'power3.out', cam: 'breathe', seam: 'iris', stage: 'lens', tint: true, seamCol: '#02090c', css: '.ico{filter:drop-shadow(0 0 16px currentColor);stroke-width:7}.ico.big{width:440px;height:440px}.orbit{display:none}.chip{background:#0a2a33dd}.sub{background:#05141ab0;border-radius:30px;padding:18px 26px}' },
  plano: { p: ['#0d3b6e', '#eaf4ff', '#ffd166', '#8ecbff'], bg: 'blueprint', font: 'mono', in: 'fade', ease: 'power1.out', cam: 'push', seam: 'wipe', stage: 'frame', css: '.ico{filter:none;stroke-width:4}.headline.xl,.num{text-shadow:none}.chip{border-radius:0;background:none;border:3px dashed #eaf4ff}.bar,.fill,.pill{border-radius:0}.stage{border-style:dashed!important;opacity:.6}.sub{text-shadow:none;background:#0d3b6ed9;padding:14px 20px;font-size:58px}' },
  anatomia: { p: ['#f0dfbd', '#2f1f14', '#9c2f1f', '#5a6b3b'], bg: 'engraving', font: 'serif', in: 'fade', ease: 'power2.out', cam: 'push', seam: 'page', hatch: true, seamCol: '#dcc393', css: '.ico{filter:url(#rf-boil);stroke-width:5}.headline{text-transform:none;font-style:italic;letter-spacing:0}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none;font-size:62px}.chip{border-radius:0;background:none;border:0;border-bottom:4px solid #2f1f14}.pill{border-radius:0;color:#fff}.orbit{display:none}' },
  holograma: { p: ['#020b14', '#dffbff', '#31e8ff', '#1f7bff'], bg: 'holo', font: 'mono', in: 'flip', ease: 'power3.out', cam: 'spin', seam: 'glitch', css: '.ico{filter:drop-shadow(0 0 14px currentColor) drop-shadow(0 0 50px currentColor);stroke-width:4;opacity:.92}.hero:after{content:"";position:absolute;inset:-30px;background:repeating-linear-gradient(0deg,#020b1499 0 4px,transparent 4px 10px)}.orbit{display:none}.chip{border-radius:8px;background:#31e8ff14}.sub{font-size:58px}' },
  // ── Datos ──
  mapa: { p: ['#eef0f1', '#16181b', '#1f62d6', '#e8412f'], bg: 'map', font: 'black', in: 'drop', ease: 'bounce.out', cam: 'push', seam: null, stage: 'disc', css: '.ico{filter:none;stroke-width:11}.stage{background:#fff!important;box-shadow:0 30px 60px #0002}.headline.xl,.num{text-shadow:none}.sub{text-shadow:none;background:#fff;border-radius:34px;padding:26px 34px;box-shadow:0 20px 50px #0003}.chip{background:#fff;border:0;box-shadow:0 14px 34px #0002}.pill{color:#fff}.orbit,.ring{display:none}' },
  grafica: { p: ['#ffffff', '#16181b', '#0f7b4d', '#8c8c8c'], bg: 'chart', font: 'black', in: 'soft', ease: 'power3.out', cam: 'push', seam: null, css: '.ico{filter:none;stroke-width:8}.headline{text-transform:none;letter-spacing:-.04em}.headline.xl{text-shadow:none}.num{text-shadow:none;font-size:340px;letter-spacing:-.06em}.sub{text-shadow:none}.chip{background:#f3f4f5;border:0}.pill{color:#fff}.orbit,.ring{display:none}' },
  ranking: { p: ['#1a0f2e', '#ffffff', '#ffc93b', '#7c3aed'], bg: 'podium', font: 'impact', in: 'slide', ease: 'back.out(1.3)', cam: 'push', seam: 'bars', badge: true, css: '.ico{filter:drop-shadow(0 12px 0 #0004);stroke-width:11}.headline.xl{text-shadow:0 8px 0 #0006}.chip{border-radius:20px}' },
  noticiero: { p: ['#071a3a', '#ffffff', '#e4002b', '#0f4c9c'], bg: 'news', font: 'black', in: 'slide', ease: 'power4.out', cam: 'push', seam: 'wipe', css: '.ico{filter:none;stroke-width:9;color:#fff}.headline{background:#e4002b;color:#fff;padding:20px 40px}.headline.xl{color:#fff;text-shadow:none}.num{color:#fff;text-shadow:none}.sub{background:#fff;color:#071a3a;text-shadow:none;left:0;right:0;padding:28px 60px;border-left:26px solid #e4002b}.chip{border-radius:0;background:#fff;color:#071a3a;border:0;border-left:16px solid #e4002b}.pill{border-radius:0;color:#fff}.orbit{display:none}' },
  tablero: { p: ['#0c1222', '#eaf0ff', '#2ee6a6', '#4f7cff'], bg: 'dash', font: 'black', in: 'soft', ease: 'power3.out', cam: 'tilt', seam: null, stage: 'card', css: '.ico{filter:none;stroke-width:8}.headline{text-transform:none}.headline.xl{text-shadow:none}.num{text-shadow:none}.chip{border-radius:24px;background:#151d33;border:2px solid #2a3558}.sub{background:#151d33e6;border:2px solid #2a3558;border-radius:28px;padding:24px 30px}.orbit,.ring{display:none}' },
  // ── Efectos ──
  neon: { p: ['#07060f', '#ffffff', '#ff2bd6', '#22e6ff'], bg: 'neon', font: 'round', in: 'zoom', ease: 'power3.out', cam: 'push', seam: 'glitch', flicker: true, css: '.ico{filter:drop-shadow(0 0 6px #fff) drop-shadow(0 0 22px currentColor) drop-shadow(0 0 60px currentColor);stroke-width:6}.headline{color:#fff;text-shadow:0 0 8px #fff,0 0 26px #22e6ff,0 0 70px #22e6ff}.headline.xl{color:#fff;text-shadow:0 0 8px #fff,0 0 30px #ff2bd6,0 0 90px #ff2bd6}.chip{background:#07060fcc;box-shadow:0 0 34px #ff2bd666,inset 0 0 24px #ff2bd633}' },
  glitch: { p: ['#0a0a0a', '#f5f5f5', '#ff0044', '#00f0ff'], bg: 'hud', font: 'impact', in: 'slide', ease: 'steps(5)', cam: 'jitter', seam: 'glitch', css: '.ico{filter:drop-shadow(9px 0 0 #ff0044aa) drop-shadow(-9px 0 0 #00f0ffaa);stroke-width:9;color:#fff}.headline,.num{color:#fff;font-size:130px;text-shadow:7px 0 0 #ff0044,-7px 0 0 #00f0ff}.headline.long{font-size:100px}.num{font-size:300px}.chip,.pill{border-radius:0}' },
  fluido: { p: ['#12082b', '#ffffff', '#ff8a5c', '#7c5cff'], bg: 'aurora', font: 'light', in: 'soft', ease: 'sine.out', cam: 'breathe', seam: 'iris', morph: true, seamCol: '#1b0f3f', css: '.ico{filter:drop-shadow(0 0 30px #fff6);stroke-width:6;color:#fff}.headline{text-transform:none;font-weight:400;letter-spacing:-.02em}.headline.xl{color:#fff;text-shadow:none}.num{color:#fff;font-weight:300}.chip{background:#ffffff22;border:0}.sub{text-shadow:0 2px 20px #12082b}' },
  generativo: { p: ['#0f1115', '#f2efe9', '#ff6f3c', '#4dd0c8'], bg: 'flow', font: 'black', in: 'soft', ease: 'power3.out', cam: 'push', seam: null, css: '.ico{filter:none;stroke-width:6}.headline.xl,.num{text-shadow:none}.headline{text-transform:none}' },
  semitono: { p: ['#fdf3e1', '#1a1a1a', '#d6245b', '#00a3a3'], bg: 'halftone', font: 'impact', in: 'slide', ease: 'power4.out', cam: 'push', seam: 'bars', css: `.ico{stroke-width:13;filter:drop-shadow(12px 10px 0 #00a3a399)}.headline.xl,.num,.headline{text-shadow:8px 7px 0 #00a3a366}${strip('#1a1a1a', '#fdf3e1')}.sub .k{color:#ff8fb3}.chip{border-radius:0;background:#fff;border:6px solid #1a1a1a}.pill{border-radius:0;color:#fff}` },
  documental: { p: ['#17120c', '#f2e6cf', '#e3b261', '#6b4a24'], bg: 'film', font: 'serif', in: 'fade', ease: 'power1.out', cam: 'push', seam: 'flash', css: '.ico{filter:sepia(.5) drop-shadow(0 0 22px #0008);stroke-width:6}.headline{text-transform:none;font-size:84px}.headline.xl{font-size:108px;text-shadow:none}.num{text-shadow:none}.orbit{display:none}.sub{font-style:italic;font-size:60px}.chip{border-radius:6px;background:#0005}' },
};

// Same world under another name, so a look can say what it wants to be and still resolve.
const BG_ALIAS = { stars3d: 'bokeh', lowfold: 'paper', arcade: 'crt' };

// SVG filters used by the looks (only the ones a look names are written into the composition).
const FILTERS = {
  boil: '<filter id="rf-boil" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence class="rf-seed" type="fractalNoise" baseFrequency=".018" numOctaves="2" seed="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="11" xChannelSelector="R" yChannelSelector="G"/></filter>',
  crayon: '<filter id="rf-crayon" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence class="rf-seed" type="fractalNoise" baseFrequency=".02" numOctaves="2" seed="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G" result="l"/><feTurbulence type="fractalNoise" baseFrequency=".32" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 4.6" result="g"/><feComposite in="l" in2="g" operator="in"/></filter>',
  chalk: '<filter id="rf-chalk" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="2"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -5 3.9" result="g"/><feComposite in="SourceGraphic" in2="g" operator="in"/></filter>',
  bleedline: '<filter id="rf-bleedline" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence class="rf-seed" type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="14" xChannelSelector="R" yChannelSelector="G" result="l"/><feGaussianBlur in="l" stdDeviation="9" result="b"/><feComponentTransfer in="b" result="w"><feFuncA type="linear" slope=".55"/></feComponentTransfer><feMerge><feMergeNode in="w"/><feMergeNode in="l"/></feMerge></filter>',
  bleed: '<filter id="rf-bleed" x="-20%" y="-10%" width="140%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".007" numOctaves="4" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="230" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation="5"/></filter>',
  pixel: '<filter id="rf-pixel" x="0" y="0" width="100%" height="100%"><feFlood x="65" y="65" width="2" height="2"/><feComposite x="60" y="60" width="12" height="12"/><feTile result="t"/><feComposite in="SourceGraphic" in2="t" operator="in"/><feMorphology operator="dilate" radius="5"/></filter>',
  d3: '<filter id="rf-3d" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="7" result="b"/><feDiffuseLighting in="b" surfaceScale="9" diffuseConstant="1.15" lighting-color="#fff" result="d"><feDistantLight azimuth="235" elevation="52"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="d" operator="arithmetic" k1="1.05" k2=".12" result="c"/><feSpecularLighting in="b" surfaceScale="8" specularConstant="1" specularExponent="26" lighting-color="#fff" result="s"><feDistantLight azimuth="235" elevation="48"/></feSpecularLighting><feComposite in="s" in2="SourceAlpha" operator="in" result="s2"/><feMerge result="m"><feMergeNode in="c"/><feMergeNode in="s2"/></feMerge><feComposite in="m" in2="SourceAlpha" operator="in"/></filter>',
  clay: '<filter id="rf-clay" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence class="rf-seed" type="fractalNoise" baseFrequency=".025" numOctaves="2" seed="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G" result="g"/><feColorMatrix in="g" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="a"/><feGaussianBlur in="a" stdDeviation="9" result="b"/><feDiffuseLighting in="b" surfaceScale="8" diffuseConstant="1.2" lighting-color="#fff6ee" result="d"><feDistantLight azimuth="240" elevation="56"/></feDiffuseLighting><feComposite in="g" in2="d" operator="arithmetic" k1=".95" k2=".22" result="c"/><feComposite in="c" in2="a" operator="in"/></filter>',
  metal: '<filter id="rf-metal" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="6" result="b"/><feDiffuseLighting in="b" surfaceScale="11" diffuseConstant=".95" lighting-color="#dff6ff" result="d"><feDistantLight azimuth="250" elevation="40"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="d" operator="arithmetic" k1="1" k2=".05" result="c"/><feSpecularLighting in="b" surfaceScale="12" specularConstant="1.5" specularExponent="42" lighting-color="#fff" result="s"><feDistantLight azimuth="250" elevation="38"/></feSpecularLighting><feSpecularLighting in="b" surfaceScale="10" specularConstant=".7" specularExponent="18" lighting-color="#5cc8e6" result="r"><feDistantLight azimuth="60" elevation="26"/></feSpecularLighting><feMerge result="m"><feMergeNode in="c"/><feMergeNode in="r"/><feMergeNode in="s"/></feMerge><feComposite in="m" in2="SourceAlpha" operator="in"/></filter>',
};

export const hasLook = (style) => Object.hasOwn(LOOKS, style);

// Palette of a look: its own colours; a theme other than the default lends its accent when it reads well.
export function lookPalette(look, theme, themeKey) {
  if (!look.p) return { g: theme.ground, k: theme.ink, a: theme.accent, b: lum(theme.ground) > 0.4 ? '#4f86c6' : '#6d5cff', seam: look.seamCol };
  const [g, k, a, b] = look.p;
  const own = themeKey && themeKey !== 'noche' && contrast(theme.accent, g) >= 3.2;
  return { g, k, a: own ? theme.accent : a, b, seam: look.seamCol };
}

// Everything renderScenes needs to draw a reel in this style.
export function buildLook(style, { theme, themeKey, dur, cuts, rand, T }) {
  const look = LOOKS[style];
  if (!look) return null;
  const c = lookPalette(look, theme, themeKey);
  const A = (sel, from, to, at) => T(`tl.fromTo(${JSON.stringify(sel)}, ${JSON.stringify(from)}, ${JSON.stringify(to)}, ${r3(at)});`);
  const bgKey = BG[look.bg] ? look.bg : (look.alt && BG[look.alt] ? look.alt : BG_ALIAS[look.bg]) || 'glow';
  const k = { rand, A, dur, cuts, c, opt: look.o || {} };
  let bg = BG[bgKey](k);
  if (look.rain) { // small shapes that fall behind the icons
    bg += svg(times(16, (i) => { const x = rand() * 1080, s = 16 + rand() * 26; A(`#w-z${i}`, { y: -200, rotation: 0, transformOrigin: '50% 50%' }, { y: 2100, rotation: 360, duration: 6 + rand() * 6, repeat: Math.ceil(dur / 6), ease: 'none' }, r3(rand() * 4)); return `<g id="w-z${i}" opacity=".2">${[circ(x, 0, s, `fill="${c.a}"`), rect(x, 0, s * 2, s * 2, `rx="8" fill="${c.b}"`), path(`M${r1(x)} 0l${r1(s)} ${r1(s * 1.8)}h${r1(-s * 2)}z`, `fill="${c.k}"`)][i % 3]}</g>`; }));
  }
  const css = [look.css, look.tint ? '.hero>.ico .d{fill:color-mix(in srgb, currentColor 20%, transparent)}' : ''].join('\n');
  const need = Object.keys(FILTERS).filter((f) => `${css}${bg}`.includes(`#rf-${f === 'd3' ? '3d' : f})`));
  const defs = need.length ? `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${need.map((f) => FILTERS[f]).join('')}</defs></svg>` : '';
  // Hand-drawn lines "boil": the noise changes 8 times a second, as if every drawing were redone.
  if (defs.includes('rf-seed') && (look.boil || bg.includes('rf-boil') || /rf-(clay|boil)/.test(css))) {
    const n = Math.max(2, Math.round(dur * (look.d3 ? 4 : 8)));
    A('.rf-seed', { attr: { seed: 1 } }, { attr: { seed: n + 1 }, duration: dur, ease: `steps(${n})` }, 0);
  }
  return {
    look, c, A, defs, bg, css, font: FONT[look.font] || FONT.black,
    hero: (id, sc, i, icon) => {
      const st = look.stage ? STAGE[look.stage](id, c) : look.morph ? `<i id="${id}-blob" class="stage" style="width:620px;height:620px;background:linear-gradient(135deg,${c.a}66,${c.b}88)"></i>` : '';
      const act = look.actor ? ACTOR[look.actor](id, sc.mood, i, c) : '';
      const badge = look.badge ? `<b class="badge">${i + 1}</b>` : '';
      return `${st}${act}${icon}${badge}`;
    },
    // Extra life for one scene, after its markup exists.
    scene: (id, sc, i, start, len, heroScene, acted) => {
      if (acted) actorMotion(id, look.actor, A, start, len, i);
      if (heroScene && look.morph) A(`#${id}-blob`, { borderRadius: '62% 38% 45% 55% / 50% 60% 40% 50%', rotation: 0, scale: 0.8 }, { borderRadius: '38% 62% 58% 42% / 60% 42% 58% 40%', rotation: 70, scale: 1.08, duration: len, ease: 'sine.inOut' }, start);
      if (heroScene && look.stage === 'plates') [0, 1, 2].forEach((j) => A(`#${id}-pl${j}`, { y: 0 }, { y: j * 92, duration: Math.min(1.6, len * 0.6), ease: 'power3.inOut' }, r3(start + 0.35)));
      const cam = { push: [{ scale: 1 }, { scale: 1.07 }, 'none'], dive: [{ scale: 0.9, rotation: i % 2 ? 2 : -2 }, { scale: 1.14, rotation: 0 }, 'power1.inOut'], float: [{ y: 16, rotation: i % 2 ? 1.4 : -1.4 }, { y: -18, rotation: i % 2 ? -1.4 : 1.4 }, 'sine.inOut'], sway: [{ rotation: -1.2 }, { rotation: 1.2 }, `steps(${Math.max(3, Math.round(len * 5))})`],
        orbit: [{ rotationY: i % 2 ? 24 : -24, rotationX: 5, transformPerspective: 1500 }, { rotationY: i % 2 ? -16 : 16, rotationX: -3, transformPerspective: 1500 }, 'sine.inOut'], tilt: [{ rotationX: 12, rotationY: i % 2 ? 9 : -9, transformPerspective: 1600 }, { rotationX: -2, rotationY: i % 2 ? -7 : 7, transformPerspective: 1600 }, 'power1.out'], spin: [{ rotationY: -34, transformPerspective: 1500 }, { rotationY: 34, transformPerspective: 1500 }, 'none'], breathe: [{ scale: 0.97 }, { scale: 1.05 }, 'sine.inOut'], jitter: [{ x: -5, skewX: -0.8 }, { x: 6, skewX: 0.8 }, `steps(${Math.max(4, Math.round(len * 7))})`] }[look.cam];
      if (cam) A(`#${id} .cam`, cam[0], { ...cam[1], duration: r3(len), ease: cam[2] }, start);
      if (look.flicker) A(`#${id} .headline`, { filter: 'brightness(.35)' }, { filter: 'brightness(1)', duration: 0.07, repeat: 6, yoyo: true, ease: 'steps(1)' }, r3(start + 0.35));
      if (look.circle && heroScene) A(`#${id}-loop`, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.7, ease: 'power1.inOut' }, r3(start + Math.min(1.2, len * 0.5)));
    },
    loop: (id) => (look.circle ? `<svg class="stage" viewBox="0 0 700 640" style="width:760px;height:690px;filter:url(#rf-boil)"><path id="${id}-loop" pathLength="1" stroke-dasharray="1" d="M120 120C260 10 560 20 640 200S560 610 330 610 10 470 50 280 250 40 430 60" fill="none" stroke="${c.a}" stroke-width="9" stroke-linecap="round"/></svg>` : ''),
    enter: (i) => { const list = IN[look.in] || IN.soft; return list[i % list.length]; },
    ease: look.ease,
    seam: (i, at) => (look.seam ? SEAM[look.seam](`seam-${i}`, c, A, r3(at), rand) : ''),
    baseCss: `
      .world { position: absolute; inset: 0; width: 100%; height: 100%; }
      .w-full { position: absolute; inset: 0; display: block; }
      .w-glow { position: absolute; width: 900px; height: 900px; border-radius: 50%; filter: blur(140px); opacity: .34; }
      .w-frame { position: absolute; inset: 0; border: 22px solid; box-shadow: inset 0 0 40px #0006; }
      .w-scan { position: absolute; inset: 0; background: repeating-linear-gradient(0deg, #0000 0 5px, #0000002e 5px 8px); }
      .w-grain { opacity: .16; mix-blend-mode: multiply; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='360' height='360'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.75' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='360' height='360' filter='url(%23g)'/%3E%3C/svg%3E"); }
      .w-grain.strong { opacity: .3; }
      .cam { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 46px; width: 100%; }
      .hero > .ico, .hero > .actor, .hero > .num { position: relative; z-index: 1; }
      .hero > .ico.ghost { position: absolute; }
      .stage { position: absolute; display: block; }
      .cam > :not(.hero) { position: relative; z-index: 2; }
      ${look.stage || look.circle || look.morph ? '.k-stat .hero { min-height: 600px; }' : ''}
      .bar { height: 360px; }
      ${style === 'planetas' ? '' : '.orbit { display: none; }'}
      .actor { width: 350px; height: 520px; flex: none; overflow: visible; }
      .hero.acted { gap: 36px; } .hero.acted > .ico.big { width: 400px; height: 400px; } .hero.acted > .ico.mid:not(.ghost) { width: 300px; height: 300px; }
      .badge { position: absolute; z-index: 2; left: -40px; top: -30px; width: 150px; height: 150px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: var(--accent); color: var(--ground); font: 900 92px/1 "RF Display", Arial, sans-serif; }
      .k-stat .badge { left: 50%; margin-left: -75px; top: -120px; }
      .seam { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
      .headline { overflow-wrap: break-word; max-width: 940px; font-weight: 400; }
    `,
  };
}
