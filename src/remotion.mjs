import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import { runStreaming } from './run.mjs';

// npx is a .cmd shim on Windows; calling npm's JS entry through node keeps spawn shell-free.
export const NPX_CLI = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');

export function isRemotionProject(dir) {
  return existsSync(join(dir, 'remotion.config.ts')) || existsSync(join(dir, 'remotion.config.js'));
}

export function remotionArgs({ entry = 'src/index.ts', composition, output, codec = 'h264', props }) {
  const a = [NPX_CLI, '--no-install', 'remotion', 'render', entry, composition, output, '--codec', codec];
  if (props) a.push('--props', JSON.stringify(props));
  return a;
}

export const remotionRender = (dir, opts, onLine) => runStreaming(process.execPath, remotionArgs(opts), { cwd: dir, onLine });
