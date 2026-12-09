// Text as it must be read aloud in Mexican Spanish: numbers, percentages, years and symbols in words, so a voice
// trained in English never says "twenty percent". Only the narration changes; the screen keeps the digits.

const UNITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés',
  'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function below1000(n) {
  if (n === 100) return 'cien';
  const h = Math.floor(n / 100), r = n % 100;
  let s = HUNDREDS[h];
  if (r) {
    const t = r < 30 ? UNITS[r] : TENS[Math.floor(r / 10)] + (r % 10 ? ' y ' + UNITS[r % 10] : '');
    s = s ? `${s} ${t}` : t;
  }
  return s;
}

// Whole number in words (up to 999 999 999 999).
export function numberEs(n) {
  n = Math.floor(Math.abs(n));
  if (n < 1000) return n === 0 ? 'cero' : below1000(n);
  const parts = [];
  const billions = Math.floor(n / 1e9), millions = Math.floor((n % 1e9) / 1e6), thousands = Math.floor((n % 1e6) / 1000), rest = n % 1000;
  if (billions) parts.push(billions === 1 ? 'mil millones' : `${apocope(numberEs(billions))} mil millones`);
  if (millions) parts.push(millions === 1 ? 'un millón' : `${apocope(numberEs(millions))} millones`);
  if (thousands) parts.push(thousands === 1 ? 'mil' : `${apocope(below1000(thousands))} mil`);
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
}
// "uno" before a noun: "veintiún años", "treinta y un días", "un millón".
const apocope = (w) => w.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');

function decimalEs(int, frac) {
  const f = frac.replace(/0+$/, '');
  if (!f) return numberEs(+int);
  // "0.5" -> "cero punto cinco"; leading zeros of the decimals are said one by one.
  const lead = f.match(/^0*/)[0].length;
  return `${numberEs(+int)} punto ${'cero '.repeat(lead)}${numberEs(+f.slice(lead))}`;
}

const UNIT_WORDS = { km: 'kilómetros', m: 'metros', cm: 'centímetros', mm: 'milímetros', kg: 'kilos', g: 'gramos', mg: 'miligramos',
  µm: 'micras', um: 'micras', nm: 'nanómetros', h: 'horas', min: 'minutos', s: 'segundos', ml: 'mililitros', l: 'litros' };

export function spokenEs(text = '') {
  let t = String(text);
  t = t.replace(/(\d)\s*[x×](?=\s|$|[.,;:!?])/gi, '$1 veces').replace(/(^|\s)[x×]\s*(\d)/gi, '$1por $2');
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*(km|cm|mm|kg|mg|µm|um|nm|ml|min|m|g|h|s|l)\b/g, (_, n, u) => `${n} ${/^1$/.test(n) ? UNIT_WORDS[u].replace(/s$/, '') : UNIT_WORDS[u]}`);
  t = t.replace(/\b(\d+)\s*D\b/g, (_, n) => `${numberEs(+n)} de`); // 3D
  t = t.replace(/(\d)\s*°\s*C\b/g, '$1 grados').replace(/(\d)\s*°/g, '$1 grados');
  t = t.replace(/(^|[\s(])\+\s*(?=\d)/g, '$1más ').replace(/(^|[\s(])[−-]\s*(?=\d)/g, '$1menos ');
  t = t.replace(/\b(\d{1,3}(?:[ ,.]\d{3})+)(?![\d])/g, (m) => (/^\d{1,3}([ ,.])\d{3}(\1\d{3})*$/.test(m) ? m.replace(/[ ,.]/g, '') : m));
  t = t.replace(/(\d+)[.,](\d+)/g, (_, a, b) => decimalEs(a, b));
  t = t.replace(/\d+/g, (n, i, all) => {
    const next = all.slice(i + n.length);
    const w = numberEs(+n);
    return /^\s+[a-záéíóúñ]/i.test(next) && !/^\s+(por\s+ciento|punto)/i.test(next) ? apocope(w) : w;
  });
  t = t.replace(/\s*%/g, ' por ciento').replace(/\s*&\s*/g, ' y ').replace(/\s*=\s*/g, ' igual a ');
  return t.replace(/\s{2,}/g, ' ').trim();
}
