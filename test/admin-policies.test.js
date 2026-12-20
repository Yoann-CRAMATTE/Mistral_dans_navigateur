/**
 * Tests unitaires pour les stratégies administrateur (F13)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

const {
  DEFAULT_POLICIES,
  sanitizePolicies,
  mergePolicies,
  isUrlAllowedByPolicies,
  getAdminPolicies,
} = await import('../src/shared/admin-policies.js');

describe('F13 - sanitizePolicies', () => {
  it('conserve les clés reconnues avec les bons types', () => {
    const p = sanitizePolicies({
      blockedSites: ['Example.COM', 42, '', 'bank.evil'],
      allowedSites: 'pas-un-tableau',
      lockWorkflowAuto: true,
      lockSettings: 'oui',
      cleInconnue: 'ignoree',
    });
    assert.deepStrictEqual(p.blockedSites, ['example.com', 'bank.evil']);
    assert.deepStrictEqual(p.allowedSites, []);
    assert.strictEqual(p.lockWorkflowAuto, true);
    assert.strictEqual(p.lockSettings, false);
    assert.strictEqual(p.cleInconnue, undefined);
  });

  it('valeurs par défaut sûres', () => {
    assert.deepStrictEqual(sanitizePolicies(), DEFAULT_POLICIES);
    assert.deepStrictEqual(sanitizePolicies(null), DEFAULT_POLICIES);
  });
});

describe('F13 - mergePolicies (admin prioritaire)', () => {
  it('combine les sites bloqués admin et utilisateur sans doublon', () => {
    const merged = mergePolicies(
      { blockedSites: ['admin.example'] },
      { additionalBlockedSites: ['user.example', 'admin.example'] }
    );
    assert.deepStrictEqual(merged.additionalBlockedSites.sort(), ['admin.example', 'user.example']);
  });

  it('transmet les verrous admin', () => {
    const merged = mergePolicies({ lockWorkflowAuto: true, lockSettings: true }, {});
    assert.strictEqual(merged.lockWorkflowAuto, true);
    assert.strictEqual(merged.lockSettings, true);
  });
});

describe('F13 - isUrlAllowedByPolicies', () => {
  it('autorise tout sans politique', () => {
    assert.strictEqual(isUrlAllowedByPolicies('https://example.com', null), true);
    assert.strictEqual(isUrlAllowedByPolicies('https://example.com', DEFAULT_POLICIES), true);
  });

  it('bloque les sites de la blocklist admin', () => {
    const p = sanitizePolicies({ blockedSites: ['bank.example'] });
    assert.strictEqual(isUrlAllowedByPolicies('https://bank.example/login', p), false);
    assert.strictEqual(isUrlAllowedByPolicies('https://other.example', p), true);
  });

  it('allowlist non vide = périmètre restrictif (fail-closed)', () => {
    const p = sanitizePolicies({ allowedSites: ['intranet.example'] });
    assert.strictEqual(isUrlAllowedByPolicies('https://intranet.example/app', p), true);
    assert.strictEqual(isUrlAllowedByPolicies('https://internet.example', p), false);
  });

  it('URL invalide refusée (fail-closed, S5)', () => {
    assert.strictEqual(isUrlAllowedByPolicies('pas une url', DEFAULT_POLICIES), false);
  });
});

describe('F13 - getAdminPolicies sans chrome (Node)', () => {
  it('retourne les valeurs par défaut hors navigateur', async () => {
    assert.deepStrictEqual(await getAdminPolicies(), DEFAULT_POLICIES);
  });
});
