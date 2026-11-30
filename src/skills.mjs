import { existsSync, mkdirSync, symlinkSync, lstatSync, readlinkSync, unlinkSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { REPOS_DIR, CLAUDE_SKILLS_DIR, loadCatalog } from './config.mjs';
import { runStreaming } from './run.mjs';

export const PREFIX = 'rf-';

export function repoDir(repo) {
  return join(REPOS_DIR, repo.replace('/', '__'));
}

export function skillDir(skill) {
  return resolve(repoDir(skill.repo), skill.dir);
}

export function isCloned(repo) {
  return existsSync(join(repoDir(repo), '.git'));
}

// Cloning only fetches files: ReelForge never runs a cloned repo's install/setup scripts.
export async function syncRepo(repo, onLine = () => {}) {
  mkdirSync(REPOS_DIR, { recursive: true });
  const dir = repoDir(repo);
  if (isCloned(repo)) {
    onLine(`↻ ${repo}`);
    return runStreaming('git', ['-C', dir, 'pull', '--ff-only', '-q'], { onLine });
  }
  onLine(`⇣ ${repo}`);
  return runStreaming('git', ['clone', '--depth', '1', '-q', `https://github.com/${repo}.git`, dir], { onLine });
}

export async function syncAll(onLine = () => {}, repos = loadCatalog()) {
  const results = await Promise.all(repos.map(async (r) => [r.repo, await syncRepo(r.repo, onLine).catch(() => 1)]));
  return Object.fromEntries(results);
}

export function linkName(skill) {
  return PREFIX + skill.name;
}

export function isInstalled(skill) {
  const p = join(CLAUDE_SKILLS_DIR, linkName(skill));
  try {
    return lstatSync(p).isSymbolicLink() && resolve(readlinkSync(p)) === skillDir(skill);
  } catch {
    return false;
  }
}

// Junctions need no admin rights on Windows, unlike directory symlinks.
export function installSkill(skill) {
  const target = skillDir(skill);
  if (!existsSync(join(target, 'SKILL.md'))) throw new Error(`No existe ${target}/SKILL.md (¿clonaste ${skill.repo}?)`);
  mkdirSync(CLAUDE_SKILLS_DIR, { recursive: true });
  const link = join(CLAUDE_SKILLS_DIR, linkName(skill));
  if (existsSync(link) || isLink(link)) {
    if (!isLink(link)) throw new Error(`${link} existe y no es un enlace de ReelForge; no lo toco`);
    unlinkSync(link);
  }
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  return link;
}

export function uninstallSkill(skill) {
  const link = join(CLAUDE_SKILLS_DIR, linkName(skill));
  if (isLink(link)) {
    if (process.platform === 'win32') rmSync(link, { recursive: false, force: true });
    else unlinkSync(link);
  }
}

function isLink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

export function allSkills(repos = loadCatalog()) {
  return repos.flatMap((r) => r.skills);
}

export function byCategory(skills) {
  const groups = {};
  for (const s of skills) (groups[s.category || 'otros'] ||= []).push(s);
  return groups;
}

export function skillDescription(skill) {
  const file = join(skillDir(skill), 'SKILL.md');
  if (!existsSync(file)) return null;
  const fm = readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const d = fm?.[1].match(/description:\s*(?:>-?\s*)?([\s\S]*?)(?:\r?\n\w[\w-]*:|$)/);
  return d ? d[1].replace(/\s+/g, ' ').trim() : null;
}
