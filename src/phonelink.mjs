// "Conectar celular": lets ReelForge Móvil (Android) use the FreeLLMAPI that runs on this PC.
// FreeLLMAPI only listens on 127.0.0.1, so ReelForge opens a small relay on the local network
// (port 31416) that forwards /v1/* to it. The phone pairs once with a 6-digit code (or the QR, which
// carries the same code): the relay then hands it the address and FreeLLMAPI's unified key.
// Nothing else is exposed: no dashboard, no provider keys, and /v1 still needs FreeLLMAPI's key.
import http from 'node:http';
import { networkInterfaces, hostname } from 'node:os';
import { randomInt } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { enhanceVoice, engineStatus, METHODS } from './voiceenhance.mjs';
import { vsVoices, vsSpeak } from './vstudio.mjs';
import { HOME } from './config.mjs';
import { flPort, isUp, start, findExe, readKey } from './freellm.mjs';

export const RELAY_PORT = 31416;
const STATE_FILE = join(HOME, 'phonelink.json');
const CODE_MS = 10 * 60e3;
const MAX_FAILS = 5;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  'Access-Control-Expose-Headers': 'X-RF-Info',
  'Access-Control-Max-Age': '600',
};

let server = null;
let pair = { code: '', until: 0, fails: 0 };
let paired = 0;

const loadState = () => { try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } };
const saveState = (s) => { try { writeFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...s }, null, 2)); } catch {} };

// IPv4 addresses a phone on the same Wi-Fi can reach, real adapters first (no WSL/Hyper-V/VirtualBox/VPN).
export function lanAddresses() {
  const virt = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|Tailscale|ZeroTier|Radmin|Hamachi|TAP|tun|docker|br-/i;
  const out = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      const score = (virt.test(name) ? 100 : 0) + (/^192\.168\./.test(a.address) ? 0 : /^10\./.test(a.address) ? 1 : 2) - (/wi-?fi|wlan|inal[aá]mbrica/i.test(name) ? 1 : 0);
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((a, b) => a.score - b.score).filter((a) => a.score < 100).map(({ name, address }) => ({ name, address }));
}

function newCode() {
  pair = { code: String(randomInt(0, 1e6)).padStart(6, '0'), until: Date.now() + CODE_MS, fails: 0 };
  return pair;
}

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS });
  res.end(JSON.stringify(body));
};

async function ensureFl() {
  if (await isUp(flPort(), 1500)) return flPort();
  if (!(await findExe())) throw new Error('FreeLLMAPI no está instalado en la PC.');
  return start(() => {}, { timeoutMs: 45000 });
}

function readBody(req, max = 4096) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > max) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

const MAX_AUDIO = 40 * 1024 * 1024;
function readBuffer(req, max = MAX_AUDIO) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(Object.assign(new Error('too big'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

// The voice endpoints use the same key the phone got when pairing (FreeLLMAPI's unified key).
async function authorized(req) {
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!got) return false;
  try { return got === (await readKey(await ensureFl())); } catch { return false; }
}

let enhancing = 0;
async function voiceRoute(req, res, url) {
  if (!(await authorized(req))) return json(res, 401, { error: 'Vuelve a conectar el celular con la PC.' });
  if (url.pathname === '/reelforge/voice' && req.method === 'GET') {
    const s = await engineStatus();
    return json(res, 200, { methods: { studio: true, isolate: s.ready.isolate, dereverb: s.ready.dereverb, 'el-isolate': s.elevenlabs, 'el-voice': s.elevenlabs }, labels: Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, v.label])), warnings: s.warnings });
  }
  // Voces de VoiceStudio de esta PC: el celular las lista y pide audio con ellas (texto → MP3 en base64).
  if (url.pathname === '/reelforge/voice/pc' && req.method === 'GET') {
    return json(res, 200, { voices: await vsVoices() });
  }
  if (url.pathname === '/reelforge/voice/pc/hablar' && req.method === 'POST') {
    let j;
    try { j = JSON.parse((await readBuffer(req, 64 * 1024)).toString('utf8')); } catch { return json(res, 400, { error: 'No llegó el texto.' }); }
    const voice = String(j.voice || '');
    const text = String(j.text || '').replace(/\s+/g, ' ').trim();
    if (!/^[\w.:-]{1,80}$/.test(voice)) return json(res, 400, { error: 'Elige una voz de VoiceStudio.' });
    if (!text || text.length > 2000) return json(res, 400, { error: 'El texto va de 1 a 2000 caracteres.' });
    try {
      const buf = await vsSpeak({ voice, text });
      return json(res, 200, { audio: buf.toString('base64'), mime: 'audio/mpeg' });
    } catch (e) {
      return json(res, 502, { error: e.message });
    }
  }
  if (url.pathname === '/reelforge/voice/enhance' && req.method === 'POST') {
    const method = url.searchParams.get('method') || '';
    if (!METHODS[method]) return json(res, 400, { error: 'Método desconocido.' });
    if (enhancing >= 2) return json(res, 429, { error: 'La PC ya está mejorando otra voz. Intenta en un momento.' });
    // Two shapes: raw audio bytes, or JSON {audio: base64, mime} (what the phone's native HTTP sends safely).
    // A JSON request gets a JSON answer with the audio in base64.
    const asJson = /json/.test(req.headers['content-type'] || '');
    let audio, mime = req.headers['content-type'] || '', voice = url.searchParams.get('voice') || '';
    try {
      const body = await readBuffer(req, asJson ? Math.ceil(MAX_AUDIO * 1.4) : MAX_AUDIO);
      if (asJson) { const j = JSON.parse(body.toString('utf8')); audio = Buffer.from(String(j.audio || ''), 'base64'); mime = String(j.mime || ''); voice = String(j.voice || voice); }
      else audio = body;
    } catch (e) { return json(res, e.status || 400, { error: e.status === 413 ? 'La grabación pesa más de 40 MB.' : 'No llegó la grabación.' }); }
    if (audio.length < 1000) return json(res, 400, { error: 'La grabación está vacía.' });
    if (voice && !/^[A-Za-z0-9]{8,40}$/.test(voice)) voice = '';
    const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'webm';
    const dir = join(tmpdir(), `reelforge-voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    mkdirSync(dir, { recursive: true });
    enhancing++;
    try {
      writeFileSync(join(dir, `in.${ext}`), audio);
      const r = await enhanceVoice(method, join(dir, `in.${ext}`), join(dir, 'out.mp3'), { voice });
      const out = readFileSync(r.file);
      if (asJson) return json(res, 200, { audio: out.toString('base64'), mime: 'audio/mpeg', label: r.label, warnings: r.warnings, attribution: r.attribution });
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': out.length, 'Cache-Control': 'no-store', 'X-RF-Info': encodeURIComponent(JSON.stringify({ label: r.label, warnings: r.warnings, attribution: r.attribution })), ...CORS });
      return res.end(out);
    } catch (e) {
      return json(res, e.code === 'ENGINE_UNAVAILABLE' || e.code === 'NO_ELEVENLABS' ? 409 : 502, { error: e.message, code: e.code || '' });
    } finally { enhancing--; rmSync(dir, { recursive: true, force: true }); }
  }
  return json(res, 404, { error: 'No encontrado.' });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }

  // Discovery: the phone scans the Wi-Fi for this. No secrets here.
  if (url.pathname === '/reelforge' && req.method === 'GET') {
    return json(res, 200, { app: 'ReelForge', relay: 1, pc: hostname(), pairing: Date.now() < pair.until });
  }

  if (url.pathname === '/reelforge/pair' && req.method === 'POST') {
    let code = '';
    try { code = String(JSON.parse((await readBody(req)) || '{}').code || '').replace(/\D/g, ''); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
    if (!pair.code || Date.now() > pair.until) return json(res, 410, { error: 'El código venció. En la PC toca «📱 Conectar celular» para generar otro.' });
    if (code !== pair.code) {
      if (++pair.fails >= MAX_FAILS) { pair = { code: '', until: 0, fails: 0 }; return json(res, 429, { error: 'Demasiados intentos. Genera un código nuevo en la PC.' }); }
      return json(res, 403, { error: 'Código incorrecto.' });
    }
    try {
      const port = await ensureFl();
      const apiKey = await readKey(port);
      pair = { code: '', until: 0, fails: 0 }; // single use
      paired = Date.now();
      return json(res, 200, { baseUrl: `http://${req.headers.host}/v1`, apiKey, pc: hostname() });
    } catch (e) { return json(res, 503, { error: e.message }); }
  }

  if (url.pathname === '/reelforge/voice' || url.pathname.startsWith('/reelforge/voice/')) return voiceRoute(req, res, url);

  if (url.pathname.startsWith('/v1/') || url.pathname === '/v1') {
    let port;
    try { port = await ensureFl(); } catch (e) { return json(res, 503, { error: { message: e.message } }); }
    const headers = { ...req.headers, host: `127.0.0.1:${port}` };
    delete headers.origin; delete headers.referer;
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: url.pathname + url.search, headers }, (r) => {
      res.writeHead(r.statusCode || 502, { ...r.headers, ...CORS });
      r.pipe(res);
    });
    up.setTimeout(10 * 60e3, () => up.destroy(new Error('timeout')));
    up.on('error', (e) => { if (!res.headersSent) json(res, 502, { error: { message: `FreeLLMAPI no respondió: ${e.message}` } }); else res.destroy(); });
    req.pipe(up);
    res.on('close', () => up.destroy());
    return;
  }
  json(res, 404, { error: 'No encontrado.' });
}

export function relayStatus() {
  return {
    running: !!server,
    port: RELAY_PORT,
    addresses: lanAddresses(),
    code: Date.now() < pair.until ? pair.code : '',
    until: pair.until,
    paired,
    enabled: !!loadState().enabled,
  };
}

export function startRelay() {
  if (server) return Promise.resolve(relayStatus());
  return new Promise((resolve, reject) => {
    const s = http.createServer((req, res) => { handle(req, res).catch((e) => { if (!res.headersSent) json(res, 500, { error: e.message }); }); });
    s.requestTimeout = 0; s.headersTimeout = 20000;
    s.once('error', (e) => reject(new Error(e.code === 'EADDRINUSE' ? `El puerto ${RELAY_PORT} ya está en uso en esta PC.` : e.message)));
    s.listen(RELAY_PORT, '0.0.0.0', () => { server = s; saveState({ enabled: true }); resolve(relayStatus()); });
  });
}

export function stopRelay() {
  pair = { code: '', until: 0, fails: 0 };
  saveState({ enabled: false });
  if (!server) return relayStatus();
  server.close(); server.closeAllConnections?.(); server = null;
  return relayStatus();
}

// Opens the relay (if needed) and makes a fresh pairing code. The QR carries every LAN address + the code.
export async function pairPhone() {
  await startRelay();
  newCode();
  const st = relayStatus();
  const hosts = st.addresses.map((a) => `${a.address}:${RELAY_PORT}`).join(',');
  return { ...st, qrText: `reelforge://pair?h=${hosts}&c=${st.code}` };
}

// On app start: reopen the relay if the user left it on, so paired phones keep working.
export async function resume() {
  if (loadState().enabled && !server) await startRelay().catch(() => {});
}

// Lo que pide la página web: la dirección y la clave. Enciende el relevo porque sin él la página no llega.
export async function webKey() {
  await startRelay();
  return readKey(await ensureFl());
}

export const _test = { handle, newCode: () => newCode(), get pair() { return pair; } };
