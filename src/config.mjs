import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';

export const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const HOME = process.env.REELFORGE_HOME || join(homedir(), 'ReelForge');
export const PROJECTS_DIR = join(HOME, 'projects');
// On a fresh PC the data folder does not exist yet: every settings file lives there, so create it up front.
try { mkdirSync(PROJECTS_DIR, { recursive: true }); } catch {}

// Saves a settings file in one step (temp file + rename), creating its folder if it is missing.
export function writeFileAtomic(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}
export const REPOS_DIR = process.env.REELFORGE_REPOS || join(homedir(), '.reelforge', 'repos');
export const CLAUDE_SKILLS_DIR = process.env.REELFORGE_SKILLS_DIR || join(homedir(), '.claude', 'skills');
export const HF_BIN = join(APP_ROOT, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
export const GSAP_FILE = join(APP_ROOT, 'node_modules', 'gsap', 'dist', 'gsap.min.js');

export const PRESETS = {
  reels: { label: 'Instagram Reels 9:16', width: 1080, height: 1920, fps: 30, maxSeconds: 90 },
  shorts: { label: 'YouTube Shorts 9:16', width: 1080, height: 1920, fps: 30, maxSeconds: 60 },
  tiktok: { label: 'TikTok 9:16', width: 1080, height: 1920, fps: 30, maxSeconds: 180 },
  feed45: { label: 'Feed 4:5', width: 1080, height: 1350, fps: 30, maxSeconds: 60 },
  square: { label: 'Cuadrado 1:1', width: 1080, height: 1080, fps: 30, maxSeconds: 60 },
};

export const QUIET_ENV = {
  HYPERFRAMES_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  HYPERFRAMES_SKIP_SKILLS: '1',
};

export function loadCatalog() {
  const raw = JSON.parse(readFileSync(join(APP_ROOT, 'src', 'catalog.json'), 'utf8'));
  for (const repo of raw.repos) {
    repo.dirName = repo.repo.replace('/', '__');
    for (const s of repo.skills) {
      s.repo = repo.repo;
      s.engine = repo.engine;
      s.dir = s.path.endsWith('SKILL.md') ? s.path.slice(0, -'SKILL.md'.length).replace(/\/$/, '') || '.' : s.path;
      s.id = `${repo.dirName}/${s.name}`;
    }
  }
  return raw.repos;
}
