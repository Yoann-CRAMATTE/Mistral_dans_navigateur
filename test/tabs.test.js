/**
 * Tests unitaires pour le multi-onglets (F10)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

const { MAX_TABS, canAddTab } = await import('../src/shared/tabs.js');

describe('F10 - limite d\'onglets par tâche', () => {
  it('accepte les onglets jusqu\'à la limite', () => {
    const tabIds = new Set();
    for (let id = 1; id <= MAX_TABS; id++) {
      const r = canAddTab(tabIds, id);
      assert.strictEqual(r.allowed, true);
      tabIds.add(id);
    }
    assert.strictEqual(tabIds.size, MAX_TABS);
  });

  it('refuse un onglet au-delà de la limite (5 max)', () => {
    const tabIds = new Set([1, 2, 3, 4, 5]);
    const r = canAddTab(tabIds, 6);
    assert.strictEqual(r.allowed, false);
    assert.match(r.reason, /Limite de 5 onglets/);
  });

  it('réautorise un onglet déjà impliqué (pas de double compte)', () => {
    const tabIds = new Set([1, 2, 3, 4, 5]);
    assert.strictEqual(canAddTab(tabIds, 3).allowed, true);
  });

  it('la limite est bien de 5 onglets (CDC F10)', () => {
    assert.strictEqual(MAX_TABS, 5);
  });
});
