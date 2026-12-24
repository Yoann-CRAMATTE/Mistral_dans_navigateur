import { describe, it } from 'node:test';
import assert from 'node:assert';

import { checkConnection, maskApiKey } from '../src/shared/connection.js';

describe('Connexion Mistral - checkConnection', () => {
  it('signale une clé manquante sans appel réseau', async () => {
    let called = false;
    const result = await checkConnection('', async () => { called = true; });
    assert.strictEqual(result.status, 'missing');
    assert.strictEqual(called, false);
  });

  it('retourne ok avec le nombre et la liste des modèles accessibles', async () => {
    const result = await checkConnection('cle-test', async (url, options) => {
      assert.match(url, /\/models$/);
      assert.strictEqual(options.headers.Authorization, 'Bearer cle-test');
      return {
        ok: true,
        json: async () => ({ data: [{ id: 'mistral-small-latest' }, { id: 'mistral-medium-latest' }] }),
      };
    });
    assert.strictEqual(result.status, 'ok');
    assert.strictEqual(result.count, 2);
    assert.deepStrictEqual(result.models, ['mistral-small-latest', 'mistral-medium-latest']);
  });

  it('signale une clé invalide avec le code HTTP', async () => {
    const result = await checkConnection('cle-test', async () => ({ ok: false, status: 401 }));
    assert.strictEqual(result.status, 'invalid');
    assert.strictEqual(result.httpStatus, 401);
  });

  it('signale une erreur réseau sans faire planter l’interface', async () => {
    const result = await checkConnection('cle-test', async () => { throw new Error('réseau coupé'); });
    assert.strictEqual(result.status, 'error');
    assert.match(result.error, /réseau coupé/);
  });
});

describe('Connexion Mistral - maskApiKey', () => {
  it('ne garde que les 4 derniers caractères', () => {
    assert.strictEqual(maskApiKey('abcdefghijklmnop'), '•••• mnop');
    assert.strictEqual(maskApiKey('abc'), '•••• abc');
    assert.strictEqual(maskApiKey(''), '');
    assert.strictEqual(maskApiKey(null), '');
  });
});
