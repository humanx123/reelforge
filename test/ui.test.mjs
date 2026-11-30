import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import React from 'react';
import { render } from 'ink-testing-library';
import { App } from '../src/ui/app.mjs';
import { createProject } from '../src/project.mjs';

const tick = () => new Promise((r) => setTimeout(r, 60));
const DOWN = '\u001B[B';

test('TUI: inicio, abrir proyecto y ver su panel', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rf-ui-'));
  createProject({ title: 'Prueba UI', hook: 'Hook de prueba' }, { root });
  const app = render(React.createElement(App, { projectsRoot: root }));
  try {
    await tick();
    assert.match(app.lastFrame(), /REELFORGE/);
    assert.match(app.lastFrame(), /Nuevo reel/i);
    app.stdin.write(DOWN);
    await tick();
    app.stdin.write('\r');
    await tick();
    assert.match(app.lastFrame(), /Prueba UI/);
    app.stdin.write('\r');
    await tick();
    assert.match(app.lastFrame(), /Hook de prueba/);
    assert.match(app.lastFrame(), /Renderizar/i);
  } finally {
    app.unmount();
    rmSync(root, { recursive: true, force: true });
  }
});
