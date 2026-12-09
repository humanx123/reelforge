import { spawn } from 'node:child_process';
import { QUIET_ENV } from './config.mjs';

// Streams stdout/stderr lines to onLine; resolves with the exit code. No shell, so args are never re-parsed.
// The desktop session can export ANTHROPIC_MODEL=auto (and *_DEFAULT_*_MODEL=auto). Claude Code rejects
// "auto" in print mode, so those vars are dropped for child processes; an explicit `env` still wins.
function childEnv(env) {
  const out = { ...process.env, ...QUIET_ENV };
  for (const k of Object.keys(out)) if (/^ANTHROPIC_.*MODEL$/.test(k) && out[k] === 'auto') delete out[k];
  // Launched from inside a Claude Code session, the app inherits that session's gateway (ANTHROPIC_BASE_URL /
  // ANTHROPIC_AUTH_TOKEN) and its CLAUDE_CODE_* vars. `claude` must use the user's own login instead, so those go.
  if (out.CLAUDE_CODE_SESSION_ID || out.CLAUDE_CODE_ENTRYPOINT) {
    for (const k of Object.keys(out)) if (/^CLAUDE_CODE_|^CLAUDECODE$/.test(k)) delete out[k];
    delete out.ANTHROPIC_BASE_URL;
    delete out.ANTHROPIC_AUTH_TOKEN;
    for (const k of Object.keys(out)) if (/^ANTHROPIC_.*MODEL$/.test(k)) delete out[k];
  }
  return out;
}

export function runStreaming(cmd, args, { cwd, env, onLine = () => {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      // Inside Electron, process.execPath is electron.exe; this flag makes it run the script as plain Node.
      env: { ...childEnv(), ...(process.versions.electron && cmd === process.execPath ? { ELECTRON_RUN_AS_NODE: '1' } : {}), ...env },
      // stdin is closed: nothing here reads it, and an open pipe makes `claude -p` wait for input.
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      signal,
    });
    const pipe = (stream) => {
      let buf = '';
      stream.on('data', (d) => {
        buf += d.toString();
        const lines = buf.split(/\r?\n|\r/);
        buf = lines.pop();
        for (const l of lines) if (l.trim()) onLine(l);
      });
      stream.on('end', () => buf.trim() && onLine(buf));
    };
    pipe(child.stdout);
    pipe(child.stderr);
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

export async function which(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  let out = '';
  const code = await runStreaming(probe, [cmd], { onLine: (l) => (out ||= l) }).catch(() => 1);
  return code === 0 ? out.trim() : null;
}

// Explicit model for every `claude -p` call. The global settings export ANTHROPIC_MODEL=auto, which the CLI
// rejects in print mode; a --model flag takes precedence over that env var.
export const CLAUDE_MODEL = process.env.REELFORGE_CLAUDE_MODEL || 'claude-sonnet-5-5';
// The user-level settings may also route the CLI through a local gateway (ANTHROPIC_BASE_URL, e.g. FreeLLMAPI).
// "Claude Code" in ReelForge means the user's own Claude login (FreeLLMAPI is its own provider), so user-level
// settings are skipped.
export const MODEL_ARGS = ['--model', CLAUDE_MODEL, '--setting-sources', 'project,local'];
