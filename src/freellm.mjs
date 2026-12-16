// FreeLLMAPI desktop app (https://github.com/tashfeenahmed/freellmapi) on this PC: install, start and link to ReelForge.
// The desktop app serves its API on 127.0.0.1:<port> (31415 by default) and, to programs on the same machine,
// hands out a dashboard session and the unified API key, so ReelForge configures itself with no copy-paste.
// The key is only ever sent back to that local server.
import { existsSync, readFileSync, createReadStream, createWriteStream, mkdirSync, unlinkSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { loadLlmConfig, saveLlmConfig, testLlm } from './llm.mjs';

const REPO = 'tashfeenahmed/freellmapi';
const APPDATA = process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
const LOCAL = process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local');
export const FL_DATA = join(APPDATA, 'FreeLLMAPI');
export const DEFAULT_PORT = 31415;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function flPort() {
  try { return Number(JSON.parse(readFileSync(join(FL_DATA, 'config.json'), 'utf8')).port) || DEFAULT_PORT; } catch { return DEFAULT_PORT; }
}
export const flBaseUrl = (port = flPort()) => `http://127.0.0.1:${port}/v1`;

// Is this base URL the FreeLLMAPI desktop app on this PC (so ReelForge may start it and read its key)?
export function isLocalDesktopUrl(baseUrl) {
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(String(baseUrl || '')) && Number(new URL(baseUrl).port) === flPort();
}

function regInstallDir() {
  return new Promise((res) => {
    if (process.platform !== 'win32') return res(null);
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', 'FreeLLMAPI', '/d'], { windowsHide: true }, (err, out) => {
      const m = !err && String(out).match(/InstallLocation\s+REG_\w+\s+(.+)/);
      res(m ? m[1].trim().replace(/^"|"$/g, '') : null);
    });
  });
}

export async function findExe() {
  const dirs = [await regInstallDir(), join(LOCAL, 'Programs', 'freellmapi-desktop'), join(LOCAL, 'Programs', 'FreeLLMAPI')].filter(Boolean);
  for (const d of dirs) { const f = join(d, 'FreeLLMAPI.exe'); if (existsSync(f)) return f; }
  return null;
}

export async function isUp(port = flPort(), ms = 2500) {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/auth/status`, { signal: AbortSignal.timeout(ms) }); return r.ok; } catch { return false; }
}

export async function flStatus() {
  const port = flPort();
  const [exe, running] = await Promise.all([findExe(), isUp(port)]);
  const cfg = loadLlmConfig();
  const linked = cfg.provider === 'openai' && cfg.baseUrl === flBaseUrl(port) && !!cfg.apiKey;
  // How many models the linked server offers right now (0 = no provider keys added yet).
  let models = null;
  if (running && linked) {
    try {
      const r = await fetch(`${cfg.baseUrl}/models`, { headers: { Authorization: `Bearer ${cfg.apiKey}` }, signal: AbortSignal.timeout(4000) });
      if (r.ok) { const j = await r.json(); models = Array.isArray(j?.data) ? j.data.length : null; }
    } catch {}
  }
  return { installed: !!exe, running, port, baseUrl: flBaseUrl(port), linked, models };
}

// Latest Windows installer published on the project's GitHub releases, with its size and sha256.
async function latestInstaller() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ReelForge' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status} al buscar la última versión de FreeLLMAPI.`);
  const j = await r.json();
  const a = (j.assets || []).find((x) => /^FreeLLMAPI-Setup-[\d.]+\.exe$/.test(x.name));
  if (!a) throw new Error(`La versión ${j.tag_name} de FreeLLMAPI no trae instalador de Windows.`);
  return { tag: j.tag_name, name: a.name, url: a.browser_download_url, size: a.size, sha256: String(a.digest || '').replace(/^sha256:/, '') };
}

async function download(asset, log, signal) {
  const dir = join(tmpdir(), 'reelforge-freellmapi');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, asset.name);
  if (existsSync(file) && statSync(file).size === asset.size && (!asset.sha256 || (await sha256(file)) === asset.sha256)) return file;
  const r = await fetch(asset.url, { headers: { 'User-Agent': 'ReelForge' }, signal });
  if (!r.ok || !r.body) throw new Error(`No se pudo descargar ${asset.name} (${r.status}).`);
  let got = 0, shown = 0;
  const body = Readable.fromWeb(r.body);
  body.on('data', (c) => { got += c.length; const pct = Math.floor((got / asset.size) * 100); if (pct >= shown + 10) { shown = pct - (pct % 10); log(`  descargando… ${shown}%`); } });
  await pipeline(body, createWriteStream(file), { signal });
  if (statSync(file).size !== asset.size) { unlinkSync(file); throw new Error('La descarga quedó incompleta; inténtalo de nuevo.'); }
  if (asset.sha256 && (await sha256(file)) !== asset.sha256) { unlinkSync(file); throw new Error('La huella SHA-256 del instalador no coincide con la publicada en GitHub; se descartó.'); }
  return file;
}

async function sha256(file) {
  const h = createHash('sha256');
  for await (const c of createReadStream(file)) h.update(c);
  return h.digest('hex');
}

export async function install(log = () => {}, signal) {
  const asset = await latestInstaller();
  log(`⬇ Descargando FreeLLMAPI ${asset.tag} desde GitHub (${Math.round(asset.size / 1e6)} MB)…`);
  const file = await download(asset, log, signal);
  log(asset.sha256 ? '✔ Descarga verificada con la huella SHA-256 de GitHub.' : '✔ Descarga completa.');
  log('⚙ Instalando (sin ventanas, solo para tu usuario)…');
  await new Promise((res, rej) => {
    const p = spawn(file, ['/S'], { windowsHide: true });
    p.on('error', rej);
    p.on('exit', (code) => (code === 0 ? res() : rej(new Error(`El instalador terminó con código ${code}.`))));
  });
  for (let i = 0; i < 30; i++) { const exe = await findExe(); if (exe) return exe; await sleep(1000); }
  throw new Error('El instalador terminó pero no se encontró FreeLLMAPI.exe.');
}

// Starts the tray app (it keeps running after ReelForge closes) and waits for its API.
export async function start(log = () => {}, { timeoutMs = 60000 } = {}) {
  const port = flPort();
  if (await isUp(port)) return port;
  const exe = await findExe();
  if (!exe) throw new Error('FreeLLMAPI no está instalado en este equipo.');
  log('▶ Encendiendo FreeLLMAPI…');
  // Free providers are slow: give FreeLLMAPI 2.5 min to fail over between them instead of its default 45 s
  // (applies when ReelForge starts it; a value set in its own settings still wins).
  spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false, env: { ...process.env, FALLBACK_TIME_BUDGET_MS: process.env.FALLBACK_TIME_BUDGET_MS || String(loadLlmConfig().budget * 1000) } }).unref();
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) { await sleep(1500); if (await isUp(flPort())) return flPort(); }
  throw new Error(`FreeLLMAPI no respondió en ${Math.round(timeoutMs / 1000)} s.`);
}

// The desktop app gives programs on this machine a session; with it, read the unified key.
export async function readKey(port = flPort()) {
  const base = `http://127.0.0.1:${port}`;
  const s = await fetch(`${base}/api/auth/desktop-session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000) });
  if (!s.ok) throw new Error(`FreeLLMAPI no dio acceso local (${s.status}). ¿Es la app de escritorio?`);
  const { token } = await s.json();
  const k = await fetch(`${base}/api/settings/api-key`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!k.ok) throw new Error(`No se pudo leer la clave de FreeLLMAPI (${k.status}).`);
  const { apiKey } = await k.json();
  if (!/^freellmapi-/.test(apiKey || '')) throw new Error('FreeLLMAPI devolvió una clave inesperada.');
  return apiKey;
}

// Points ReelForge at the local server with its current key (keeps the chosen model).
export async function link(port = flPort()) {
  const apiKey = await readKey(port);
  const prev = loadLlmConfig();
  saveLlmConfig({ provider: 'openai', baseUrl: flBaseUrl(port), apiKey, model: prev.provider === 'openai' ? prev.model : 'auto' });
  return apiKey;
}

// One click: install if missing, start, read the key, save it and test.
export async function setup(log = () => {}, signal) {
  if (!(await findExe())) { await install(log, signal); log('✔ FreeLLMAPI instalado.'); }
  else log('✔ FreeLLMAPI ya está instalado en este equipo.');
  const port = await start(log);
  log(`✔ FreeLLMAPI responde en http://127.0.0.1:${port}`);
  const key = await link(port);
  log(`✔ Clave propia leída y guardada (••••${key.slice(-4)}). ReelForge usa ahora FreeLLMAPI.`);
  const t = await testLlm().catch((e) => ({ ok: false, detail: e.message }));
  log(t.ok ? `✔ ${t.detail}` : `⚠ ${t.detail}`);
  if (!t.ok || /0 modelos/.test(t.detail)) log('ℹ Agrega tus claves de proveedores (Groq, Google, etc.) en el panel de FreeLLMAPI › Keys.');
  return t;
}

// Before a request: if ReelForge points at the local desktop app and it is off, start it and refresh the key.
export async function ensureLocal(log = () => {}) {
  const cfg = loadLlmConfig();
  if (cfg.provider !== 'openai' || !isLocalDesktopUrl(cfg.baseUrl)) return false;
  if (await isUp()) return true;
  if (!(await findExe())) return false;
  const port = await start(log, { timeoutMs: 45000 });
  const key = await readKey(port).catch(() => null);
  if (key && key !== cfg.apiKey) saveLlmConfig({ ...cfg, apiKey: key });
  return true;
}
