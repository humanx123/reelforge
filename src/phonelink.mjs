// "Conectar celular": lets ReelForge Móvil (Android) use the FreeLLMAPI that runs on this PC.
// FreeLLMAPI only listens on 127.0.0.1, so ReelForge opens a small relay on the local network
// (port 31416) that forwards /v1/* to it. The phone pairs once with a 6-digit code (or the QR, which
// carries the same code): the relay then hands it the address and FreeLLMAPI's unified key.
// Nothing else is exposed: no dashboard, no provider keys, and /v1 still needs FreeLLMAPI's key.
import http from 'node:http';
import { networkInterfaces, hostname } from 'node:os';
import { randomInt } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

export const _test = { handle, newCode: () => newCode(), get pair() { return pair; } };
