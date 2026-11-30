import { existsSync } from 'node:fs';
import { which } from './run.mjs';
import { doctor as hfDoctor } from './render.mjs';
import { loadCatalog, REPOS_DIR, CLAUDE_SKILLS_DIR, HOME } from './config.mjs';
import { isCloned, allSkills, isInstalled } from './skills.mjs';
import { HOOKS_FILE } from './hooks.mjs';

export async function runDoctor(onLine = console.log) {
  onLine(`Node ${process.version}`);
  for (const bin of ['git', 'ffmpeg', 'claude']) {
    const p = await which(bin);
    onLine(`${p ? '✔' : '✖'} ${bin}${p ? ` → ${p}` : ' no encontrado'}`);
  }
  const repos = loadCatalog();
  const cloned = repos.filter((r) => isCloned(r.repo)).length;
  onLine(`${cloned === repos.length ? '✔' : '•'} repos de skills: ${cloned}/${repos.length} en ${REPOS_DIR}`);
  const skills = allSkills(repos);
  onLine(`• skills instaladas en Claude Code: ${skills.filter(isInstalled).length}/${skills.length} (${CLAUDE_SKILLS_DIR})`);
  onLine(`${existsSync(HOOKS_FILE) ? '✔' : '•'} base de hooks virales${existsSync(HOOKS_FILE) ? '' : ' (ejecuta setup)'}`);
  onLine(`• proyectos en ${HOME}`);
  onLine('— hyperframes doctor —');
  return hfDoctor(onLine);
}
