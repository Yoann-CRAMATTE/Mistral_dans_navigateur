import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { handleCookieConsent } from '../src/background/cookie-consent.js';

function installConsentMock(reads) {
  const calls = [];
  globalThis.chrome = {
    scripting: {
      async executeScript(request) {
        calls.push(request);
        const source = request.func.toString();
        if (source.includes('collectConsentCandidates')) {
          return [{ result: reads.shift() || { labels: [], toggles: [] } }];
        }
        if (source.includes('findConsentTarget')) {
          return [{ result: { found: true, x: 15, y: 25, label: request.args[0] } }];
        }
        if (source.includes('setConsentToggle')) return [{ result: { found: true } }];
        throw new Error('Script inattendu');
      },
    },
  };
  return calls;
}

afterEach(() => {
  delete globalThis.chrome;
});

describe('Gestion automatique des cookies', () => {
  it('clique sur Tout refuser avant toute autre action', async () => {
    installConsentMock([{ labels: ['Tout accepter', 'Tout refuser'], toggles: [] }]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.kind, 'reject');
    assert.strictEqual(clicks.length, 1);
    assert.strictEqual(clicks[0].label, 'Tout refuser');
    assert.strictEqual(clicks[0].action, 'reject');
  });

  it('choisit les cookies essentiels quand le refus global est absent', async () => {
    installConsentMock([{ labels: ['Tout accepter', 'Cookies essentiels uniquement'], toggles: [] }]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.kind, 'essential');
    assert.strictEqual(clicks[0].action, 'essential');
  });

  it('désactive les options actives dans Paramètres puis enregistre les choix', async () => {
    installConsentMock([
      { labels: ['Tout accepter', 'Paramètres'], toggles: [] },
      {
        labels: ['Tout accepter', 'Enregistrer mes choix'],
        toggles: [
          { label: 'Cookies marketing', checked: true },
          { label: 'Cookies essentiels', checked: true },
        ],
      },
    ]);
    const clicks = [];
    const toggles = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
      onToggle: async (toggle) => toggles.push(toggle),
    });

    assert.strictEqual(result.kind, 'essential');
    assert.deepStrictEqual(clicks.map((click) => click.action), ['settings', 'save']);
    assert.deepStrictEqual(toggles.map((toggle) => toggle.label), ['Cookies marketing']);
  });

  it('attend que les paramètres soient visibles avant l’enregistrement', async () => {
    const initial = { labels: ['Tout accepter', 'Paramètres'], toggles: [] };
    installConsentMock([
      initial,
      initial,
      {
        labels: ['Tout accepter', 'Enregistrer mes choix'],
        toggles: [{ label: 'Cookies marketing', checked: true }],
      },
    ]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.kind, 'essential');
    assert.deepStrictEqual(clicks.map((click) => click.action), ['settings', 'save']);
  });

  it('ne clique pas sur Tout accepter sans approbation explicite', async () => {
    installConsentMock([{ labels: ['Tout accepter'], toggles: [] }]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
      requestApproval: async () => ({ approved: false }),
    });

    assert.strictEqual(result.kind, 'denied');
    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(clicks.length, 0);
  });

  it('n’accepte tout qu’après une approbation explicite', async () => {
    installConsentMock([{ labels: ['Tout accepter'], toggles: [] }]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
      requestApproval: async () => ({ approved: true }),
    });

    assert.strictEqual(result.kind, 'accepted-all-approved');
    assert.strictEqual(clicks.length, 1);
    assert.strictEqual(clicks[0].label, 'Tout accepter');
  });

  it('détecte le refus dans une iframe et cible la bonne frame', async () => {
    const calls = [];
    let frames = [
      { frameId: 0, result: { labels: ['Tout accepter'], toggles: [] } },
      { frameId: 7, result: { labels: ['Tout refuser'], toggles: [] } },
    ];
    globalThis.chrome = {
      scripting: {
        async executeScript(request) {
          calls.push(request);
          const source = request.func.toString();
          if (source.includes('collectConsentCandidates')) return frames;
          if (source.includes('findConsentTarget')) {
            return [{ frameId: 7, result: { found: true, x: 15, y: 25, label: request.args[0] } }];
          }
          throw new Error('Script inattendu');
        },
      },
    };
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => {
        clicks.push(target);
        frames = [];
      },
    });

    assert.strictEqual(result.kind, 'reject');
    assert.strictEqual(clicks[0].frameId, 7);
    const collectCall = calls.find((call) => call.func.toString().includes('collectConsentCandidates'));
    assert.strictEqual(collectCall.allFrames, true);
    const targetCall = calls.find((call) => call.func.toString().includes('findConsentTarget'));
    assert.deepStrictEqual(targetCall.target.frameIds, [7]);
  });

  it('valide puis ferme une bannière encore visible après le refus', async () => {
    installConsentMock([
      { labels: ['Tout accepter', 'Tout refuser'], toggles: [] },
      { labels: ['Tout refuser', 'Valider'], toggles: [] },
      { labels: ['Fermer'], toggles: [] },
      { labels: [], toggles: [] },
    ]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.closed, true);
    assert.deepStrictEqual(clicks.map((click) => click.label), ['Tout refuser', 'Valider', 'Fermer']);
  });

  it('privilégie la validation puis ferme si les deux actions restent visibles', async () => {
    installConsentMock([
      { labels: ['Tout refuser'], toggles: [] },
      { labels: ['Fermer', 'Valider'], toggles: [] },
      { labels: ['Fermer', 'Valider'], toggles: [] },
      { labels: [], toggles: [] },
    ]);
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.closed, true);
    assert.deepStrictEqual(clicks.map((click) => click.label), ['Tout refuser', 'Valider', 'Fermer']);
  });

  it('demande un arbitrage si la bannière reste visible sans action de fermeture sûre', async () => {
    installConsentMock(Array.from({ length: 9 }, () => ({ labels: ['Tout refuser'], toggles: [] })));
    const clicks = [];

    const result = await handleCookieConsent(1, {
      onClick: async (target) => clicks.push(target),
    });

    assert.strictEqual(result.kind, 'ask');
    assert.strictEqual(result.requiresApproval, true);
    assert.deepStrictEqual(clicks.map((click) => click.label), ['Tout refuser']);
  });

  it('ne fait rien sans bannière détectée', async () => {
    installConsentMock([{ labels: [], toggles: [] }]);
    const result = await handleCookieConsent(1, {});
    assert.strictEqual(result.kind, 'none');
  });
});
