#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { PROJECTS_DIR, PRESETS } from '../src/config.mjs';
import { createProject, readProject } from '../src/project.mjs';
import * as hf from '../src/render.mjs';
import { MODES, generate } from '../src/generate.mjs';
import { allSkills, syncAll, installSkill, uninstallSkill, isInstalled, isCloned } from '../src/skills.mjs';
import { runDoctor } from '../src/doctor.mjs';

const HELP = `ReelForge — reels y shorts animados con HyperFrames + skills de Claude Code

Uso:
  reelforge                      abre la TUI
  reelforge setup [--install]    clona/actualiza los repos de skills (y las instala en Claude Code)
  reelforge new --title T [--preset ${Object.keys(PRESETS).join('|')}] [--theme noche|papel|neon]
                [--duration S] [--hook H] [--script G] [--cta C] [--handle @x]
  reelforge render <dir> [--quality ${hf.QUALITIES.join('|')}] [--format ${hf.FORMATS.join('|')}]
  reelforge generate <dir> [--mode ${Object.keys(MODES).join('|')}] [--instructions TXT] [--skills a,b]
  reelforge skills list | install <nombre|all> | uninstall <nombre|all>
  reelforge doctor`;

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', short: 'h' },
    install: { type: 'boolean' },
    title: { type: 'string' },
    preset: { type: 'string' },
    theme: { type: 'string' },
    duration: { type: 'string' },
    hook: { type: 'string' },
    script: { type: 'string' },
    cta: { type: 'string' },
    handle: { type: 'string' },
    quality: { type: 'string', default: 'draft' },
    format: { type: 'string', default: 'mp4' },
    mode: { type: 'string', default: 'enhance' },
    instructions: { type: 'string', default: '' },
    skills: { type: 'string' },
    model: { type: 'string' },
  },
});

const [cmd = 'tui', ...rest] = positionals;
const log = (l) => console.log(l);
const fail = (msg) => {
  console.error(`✖ ${msg}`);
  process.exit(1);
};

function pickSkills(names) {
  const skills = allSkills();
  if (names === 'all') return skills;
  return names.split(',').map((n) => skills.find((s) => s.name === n.trim() || s.id === n.trim()) ?? fail(`skill desconocida: ${n}`));
}

const commands = {
  async tui() {
    const [{ render }, React, { App }] = await Promise.all([import('ink'), import('react'), import('../src/ui/app.mjs')]);
    const { waitUntilExit } = render(React.createElement(App, { projectsRoot: PROJECTS_DIR }));
    await waitUntilExit();
    return 0;
  },

  async setup() {
    const res = await syncAll(log);
    const bad = Object.entries(res).filter(([, c]) => c !== 0);
    log(`${bad.length ? '⚠' : '✔'} ${Object.keys(res).length - bad.length}/${Object.keys(res).length} repos listos`);
    if (o.install) await commands.skills('install', 'all');
    return bad.length ? 1 : 0;
  },

  async new() {
    if (!o.title) fail('falta --title');
    const partial = Object.fromEntries(
      ['title', 'preset', 'theme', 'duration', 'hook', 'script', 'cta', 'handle'].filter((k) => o[k] != null).map((k) => [k, o[k]]),
    );
    const { dir, meta } = createProject(partial);
    log(`✔ ${meta.slug} → ${dir}`);
    return 0;
  },

  async render(dir = fail('falta <dir>')) {
    dir = resolve(dir);
    const meta = readProject(dir);
    return hf.render(dir, { name: meta.slug, quality: o.quality, format: o.format, fps: PRESETS[meta.preset]?.fps }, log);
  },

  async generate(dir = fail('falta <dir>')) {
    dir = resolve(dir);
    const meta = readProject(dir);
    if (!(o.mode in MODES)) fail(`modo desconocido: ${o.mode}`);
    const names = o.skills ?? meta.pipeline.join(',');
    const skills = names ? pickSkills(names) : [];
    return generate(dir, meta, skills, { mode: o.mode, instructions: o.instructions, model: o.model }, log);
  },

  async skills(sub = 'list', names) {
    if (sub === 'list') {
      for (const s of allSkills()) log(`${isInstalled(s) ? '●' : isCloned(s.repo) ? '○' : '·'} ${s.name.padEnd(32)} ${s.repo}`);
      log('● instalada · ○ clonada · · sin clonar');
      return 0;
    }
    if (!names) fail(`uso: reelforge skills ${sub} <nombre|all>`);
    let errors = 0;
    for (const s of pickSkills(names)) {
      try {
        if (sub === 'install') log(`✔ ${s.name} → ${installSkill(s)}`);
        else if (sub === 'uninstall') (uninstallSkill(s), log(`✔ ${s.name} desinstalada`));
        else fail(`subcomando desconocido: ${sub}`);
      } catch (e) {
        errors++;
        log(`⚠ ${s.name}: ${e.message}`);
      }
    }
    return errors ? 1 : 0;
  },

  doctor: () => runDoctor(log),
};

if (o.help || cmd === 'help') {
  console.log(HELP);
} else if (!commands[cmd]) {
  console.error(HELP);
  process.exit(1);
} else {
  process.exitCode = await commands[cmd](...rest);
}
