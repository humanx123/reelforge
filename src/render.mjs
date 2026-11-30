import { join } from 'node:path';
import { HF_BIN } from './config.mjs';
import { runStreaming } from './run.mjs';

export const QUALITIES = ['draft', 'looks', 'delivery'];
export const FORMATS = ['mp4', 'webm', 'mov', 'gif'];

export function hfArgs(cmd, dir, opts = {}) {
  const a = [HF_BIN, cmd, dir];
  if (cmd === 'render') {
    const out = opts.output || join(dir, 'renders', `${opts.name || 'reel'}-${opts.quality || 'draft'}.${opts.format || 'mp4'}`);
    a.push('-o', out, '-f', String(opts.fps || 30), '-q', opts.quality || 'draft', '--format', opts.format || 'mp4');
    if (opts.crf != null) a.push('--crf', String(opts.crf));
  }
  if (cmd === 'preview') a.push('--port', String(opts.port || 3002), '--background');
  if (cmd === 'snapshot' && opts.at != null) a.push('--at', String(opts.at));
  return a;
}

export function hyperframes(cmd, dir, opts = {}, onLine) {
  return runStreaming(process.execPath, hfArgs(cmd, dir, opts), { cwd: dir, onLine });
}

export const lint = (dir, onLine) => hyperframes('lint', dir, {}, onLine);
export const check = (dir, onLine) => hyperframes('check', dir, {}, onLine);
export const render = (dir, opts, onLine) => hyperframes('render', dir, opts, onLine);
export const preview = (dir, opts, onLine) => hyperframes('preview', dir, opts, onLine);
export const stopPreview = (dir, onLine) => runStreaming(process.execPath, [HF_BIN, 'preview', dir, '--stop'], { cwd: dir, onLine });
export const snapshot = (dir, opts, onLine) => hyperframes('snapshot', dir, opts, onLine);
export const doctor = (onLine) => runStreaming(process.execPath, [HF_BIN, 'doctor'], { onLine });
