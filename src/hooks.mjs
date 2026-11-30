import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPOS_DIR } from './config.mjs';

export const HOOKS_FILE = join(REPOS_DIR, 'rediumvex__viral-hooks-skill', 'hooks-database.md');

export function parseHooks(markdown) {
  const categories = [];
  let current = null;
  for (const line of markdown.split(/\r?\n/)) {
    const cat = line.match(/^##\s+Category\s+(\d+)\s+[—-]\s+(.+)$/);
    if (cat) {
      current = { id: Number(cat[1]), name: cat[2].trim(), why: '', hooks: [] };
      categories.push(current);
      continue;
    }
    if (!current) continue;
    const why = line.match(/^\*\*Why it works:\*\*\s*(.+)$/);
    if (why) current.why = why[1].trim();
    const row = line.match(/^\|\s*(\d{3})\s*\|(.+)\|(.+)\|(.+)\|\s*$/);
    if (row) {
      current.hooks.push({
        id: row[1],
        formula: unquote(row[2]),
        example: unquote(row[3]),
        platform: row[4].trim(),
        category: current.name,
      });
    }
  }
  return categories;
}

const unquote = (s) => s.trim().replace(/^"|"$/g, '');

export function placeholders(formula) {
  return [...new Set([...formula.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]))];
}

export function fillHook(formula, values) {
  return formula.replace(/\[([^\]]+)\]/g, (all, key) => values[key]?.trim() || all);
}

export function loadHooks(file = HOOKS_FILE) {
  if (!existsSync(file)) return [];
  return parseHooks(readFileSync(file, 'utf8'));
}
