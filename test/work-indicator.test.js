import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';

import {
  CURSOR_SIZE,
  CURSOR_COLOR,
  BORDER_WIDTH,
  BORDER_COLOR,
  showWorkCursor,
  startWorkIndicator,
  stopWorkIndicator,
  stopAllWorkIndicators,
} from '../src/background/work-indicator.js';

function installScriptingMock() {
  const calls = [];
  globalThis.chrome = {
    scripting: {
      async executeScript(request) {
        calls.push(request);
        return [{ result: true }];
      },
    },
  };
  return calls;
}

afterEach(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  delete globalThis.chrome;
});

describe('Indicateurs visuels de travail', () => {
  it('utilise un curseur orange au moins deux fois plus grand et une bordure visible', () => {
    assert.ok(CURSOR_SIZE >= 48);
    assert.strictEqual(CURSOR_COLOR.toUpperCase(), '#FA500F');
    assert.ok(BORDER_WIDTH >= 3);
    assert.strictEqual(BORDER_COLOR.toUpperCase(), '#FA500F');
  });

  it('injecte le curseur avec sa taille et sa couleur', async () => {
    const calls = installScriptingMock();

    await showWorkCursor(7, 10, 20);

    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(calls[0].target, { tabId: 7 });
    assert.deepStrictEqual(calls[0].args, [10, 20, CURSOR_SIZE, CURSOR_COLOR]);
    assert.match(calls[0].func.toString(), /__vibe_cursor/);
    assert.match(calls[0].func.toString(), /svg/);
  });

  it('injecte puis retire la bordure orange sans capturer les clics', async () => {
    const calls = installScriptingMock();

    await startWorkIndicator(3);
    await stopWorkIndicator(3);

    assert.strictEqual(calls.length, 2);
    assert.match(calls[0].func.toString(), /__vibe_work_border/);
    assert.match(calls[0].func.toString(), /pointerEvents/);
    assert.deepStrictEqual(calls[0].args, [BORDER_WIDTH, BORDER_COLOR]);
    assert.match(calls[1].func.toString(), /__vibe_work_border/);
  });

  it('déplace la bordure vers le nouvel onglet traité et tout nettoie à la fin', async () => {
    const calls = installScriptingMock();

    await startWorkIndicator(1);
    await startWorkIndicator(2);
    await stopAllWorkIndicators();

    const removals = calls.filter((call) => call.func.toString().includes('remove()'));
    assert.deepStrictEqual(removals.map((call) => call.target.tabId), [1, 2]);
  });
});
