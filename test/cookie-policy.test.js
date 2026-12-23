import { describe, it } from 'node:test';
import assert from 'node:assert';

import {
  classifyConsentLabel,
  chooseConsentAction,
  chooseConsentSaveAction,
  getCookieToggleDecision,
} from '../src/shared/cookie-policy.js';

describe('Politique de cookies - classification des libellés', () => {
  it('reconnaît le refus, l’essentiel, les paramètres et l’acceptation globale', () => {
    assert.strictEqual(classifyConsentLabel('Tout refuser'), 'reject');
    assert.strictEqual(classifyConsentLabel('Refuser'), 'reject');
    assert.strictEqual(classifyConsentLabel('Decline'), 'reject');
    assert.strictEqual(classifyConsentLabel('Refuse all'), 'reject');
    assert.strictEqual(classifyConsentLabel('Cookies essentiels uniquement'), 'essential');
    assert.strictEqual(classifyConsentLabel('Strictly necessary only'), 'essential');
    assert.strictEqual(classifyConsentLabel('Paramètres'), 'settings');
    assert.strictEqual(classifyConsentLabel('Enregistrer mes choix'), 'save');
    assert.strictEqual(classifyConsentLabel('Tout accepter'), 'accept-all');
    assert.strictEqual(classifyConsentLabel('Accept all'), 'accept-all');
    assert.strictEqual(classifyConsentLabel('Valider'), 'save');
    assert.strictEqual(classifyConsentLabel('OK'), 'save');
    assert.strictEqual(classifyConsentLabel('Fermer'), 'close');
    assert.strictEqual(classifyConsentLabel('Enregistrer et tout accepter'), 'accept-all');
    assert.strictEqual(classifyConsentLabel('Voir le produit'), 'ignore');
  });
});

describe('Politique de cookies - choix automatique', () => {
  it('préfère le refus à tous les autres choix', () => {
    const decision = chooseConsentAction(['Tout accepter', 'Paramètres', 'Tout refuser']);
    assert.strictEqual(decision.kind, 'click');
    assert.strictEqual(decision.action, 'reject');
    assert.strictEqual(decision.label, 'Tout refuser');
  });

  it('choisit les cookies essentiels si le refus global est absent', () => {
    const decision = chooseConsentAction(['Tout accepter', 'Cookies essentiels uniquement']);
    assert.strictEqual(decision.kind, 'click');
    assert.strictEqual(decision.action, 'essential');
  });

  it('ouvre les paramètres quand ils permettent de limiter les cookies', () => {
    const decision = chooseConsentAction(['Tout accepter', 'Paramètres']);
    assert.strictEqual(decision.kind, 'settings');
    assert.strictEqual(decision.label, 'Paramètres');
  });

  it('demande un arbitrage plutôt que de cliquer sur Tout accepter', () => {
    const decision = chooseConsentAction(['Tout accepter']);
    assert.strictEqual(decision.kind, 'ask');
    assert.strictEqual(decision.action, 'ask');
    assert.strictEqual(decision.label, 'Tout accepter');
    assert.match(decision.reason, /arbitrage|autorisation/i);
  });

  it('ne fait rien quand aucune bannière est détectée', () => {
    assert.strictEqual(chooseConsentAction([]).kind, 'none');
  });

  it('enregistre les choix dans les paramètres sans accepter les options', () => {
    const decision = chooseConsentSaveAction(['Tout accepter', 'Enregistrer mes choix']);
    assert.strictEqual(decision.kind, 'click');
    assert.strictEqual(decision.action, 'save');
    assert.strictEqual(decision.label, 'Enregistrer mes choix');
    assert.strictEqual(chooseConsentSaveAction(['Tout accepter']).kind, 'ask');
  });
});

describe('Politique de cookies - toggles dans les paramètres', () => {
  it('désactive uniquement les options non essentielles déjà actives', () => {
    assert.strictEqual(getCookieToggleDecision({ label: 'Cookies marketing', checked: true }), 'disable');
    assert.strictEqual(getCookieToggleDecision({ label: 'Mesure d’audience', checked: true }), 'disable');
    assert.strictEqual(getCookieToggleDecision({ label: 'Cookies essentiels', checked: true }), 'keep');
    assert.strictEqual(getCookieToggleDecision({ label: 'Marketing', checked: false }), 'keep');
  });
});
