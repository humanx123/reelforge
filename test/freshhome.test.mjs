// A new PC: the ReelForge data folder does not exist yet. Saving settings must create it, not fail with ENOENT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'rf-fresh-'));
const HOME = join(root, 'Usuario Nuevo', 'ReelForge');
process.env.REELFORGE_HOME = HOME;

test('guardar la configuración de IA en una PC nueva crea la carpeta', async () => {
  assert.equal(existsSync(join(root, 'Usuario Nuevo')), false);
  const { saveLlmConfig } = await import('../src/llm.mjs');
  saveLlmConfig({ provider: 'openai', baseUrl: 'http://127.0.0.1:31415/v1', apiKey: 'freellmapi-prueba', model: 'auto' });
  const saved = JSON.parse(readFileSync(join(HOME, 'llm.json'), 'utf8'));
  assert.equal(saved.baseUrl, 'http://127.0.0.1:31415/v1');
  assert.equal(existsSync(join(HOME, 'projects')), true);
});

test('writeFileAtomic crea la carpeta si alguien la borró', async () => {
  const { writeFileAtomic } = await import('../src/config.mjs');
  rmSync(HOME, { recursive: true, force: true });
  writeFileAtomic(join(HOME, 'bot.json'), '{"ok":true}');
  assert.equal(JSON.parse(readFileSync(join(HOME, 'bot.json'), 'utf8')).ok, true);
  rmSync(root, { recursive: true, force: true });
});
