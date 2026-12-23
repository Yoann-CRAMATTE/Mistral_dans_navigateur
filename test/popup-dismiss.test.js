import assert from 'node:assert';
import { describe, it, afterEach } from 'node:test';
import * as consent from '../src/background/cookie-consent.js';

function root(id, candidates) {
  return { id, candidates };
}

function candidate(key, label) {
  return { key, label, text: label, className: '', id: '', testId: '' };
}

function installPopupMock(reads) {
  const calls = [];
  globalThis.chrome = {
    scripting: {
      async executeScript(request) {
        calls.push(request);
        const source = request.func.toString();
        if (source.includes('collectPopupCandidates')) {
          return reads.shift() || [];
        }
        if (source.includes('findPopupTarget')) {
          return [{ result: { found: true, x: 10, y: 20, rootId: request.args[0], key: request.args[1], label: request.args[1] } }];
        }
        if (source.includes('clickPopupDom')) {
          return [{ result: { found: true, rootId: request.args[0], key: request.args[1] } }];
        }
        throw new Error(`Script inattendu : ${source.slice(0, 80)}`);
      },
    },
  };
  return calls;
}

async function handle(tabId, options) {
  assert.strictEqual(typeof consent.handlePagePopups, 'function');
  return consent.handlePagePopups(tabId, options);
}

afterEach(() => {
  delete globalThis.chrome;
});

describe('Fermeture des pop-ups', () => {
  it('ferme une pop-in sûre puis vérifie sa disparition', async () => {
    installPopupMock([
      [{ frameId: 0, result: { roots: [root('r1', [candidate('c1', 'Non merci')])] } }],
      [],
    ]);
    const clicks = [];

    const result = await handle(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.closed, true);
    assert.strictEqual(clicks.length, 1);
    assert.strictEqual(clicks[0].domain, 'popup');
    assert.strictEqual(clicks[0].rootId, 'r1');
    assert.strictEqual(clicks[0].key, 'c1');
  });

  it('demande un arbitrage avant une action ambiguë', async () => {
    installPopupMock([
      [{ frameId: 0, result: { roots: [root('r1', [candidate('c1', 'S’abonner')])] } }],
    ]);
    const requests = [];
    const clicks = [];

    const result = await handle(1, {
      onClick: async (target) => clicks.push(target),
      requestApproval: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'popup');
    assert.strictEqual(clicks.length, 0);
  });

  it('cible une pop-up dans une iframe', async () => {
    installPopupMock([
      [{ frameId: 7, result: { roots: [root('r7', [candidate('c7', 'Fermer')])] } }],
      [],
    ]);
    const clicks = [];

    const result = await handle(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.closed, true);
    assert.strictEqual(clicks[0].frameId, 7);
    assert.strictEqual(clicks[0].rootId, 'r7');
    assert.strictEqual(clicks[0].key, 'c7');
  });

  it('ne déclare jamais fermée une pop-up persistante', async () => {
    const persistent = [{ frameId: 0, result: { roots: [root('r1', [candidate('c1', 'Fermer')])] } }];
    installPopupMock(Array.from({ length: 9 }, () => persistent));
    const clicks = [];

    const result = await handle(1, {
      onClick: async (target) => clicks.push(target),
      requestApproval: async () => ({ approved: false }),
    });

    assert.notStrictEqual(result.closed, true);
    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(clicks.length, 1);
  });
});
