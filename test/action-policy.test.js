import { describe, it } from 'node:test';
import assert from 'node:assert';

const {
  classifyTaskIntent,
  classifyActionTarget,
  evaluateActionPolicy,
  isHighRiskAction,
} = await import('../src/shared/action-policy.js');

describe('Politique d’action - intention de la demande', () => {
  it('distingue recherche, panier et commande finale', () => {
    assert.strictEqual(classifyTaskIntent('Compare les téléviseurs LED 57 cm'), 'general');
    assert.strictEqual(classifyTaskIntent('Ajoute ce modèle au panier'), 'cart');
    assert.strictEqual(classifyTaskIntent('Ajoute au panier et commande'), 'checkout');
    assert.strictEqual(classifyTaskIntent('Paye la commande'), 'checkout');
    assert.strictEqual(classifyTaskIntent('Commande ce téléviseur'), 'checkout');
    assert.strictEqual(classifyTaskIntent('Regarde le suivi de ma commande'), 'general');
  });
});

describe('Politique d’action - cible de l’action', () => {
  it('distingue ajout au panier et finalisation', () => {
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Ajouter au panier' }), 'cart');
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Commander' }), 'checkout');
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Payer 49,99 €' }), 'checkout');
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Voir les détails' }), 'low');
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Voir ma commande' }), 'low');
  });

  it('repère les actions engageantes et les données sensibles', () => {
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Supprimer le fichier' }), 'engaging');
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Envoyer le message' }), 'engaging');
    assert.strictEqual(classifyActionTarget('type_text', { text: '4111 1111 1111 1111', selector: '#card-number' }), 'sensitive');
  });
});

describe('Politique d’action - autorisation', () => {
  it('laisse la recherche et les clics ordinaires sans confirmation', () => {
    const decision = evaluateActionPolicy('click_element', { query: 'Voir les détails' }, 'Compare les téléviseurs');
    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.requiresApproval, false);
  });

  it('autorise l’ajout au panier explicitement demandé sans confirmation finale', () => {
    const decision = evaluateActionPolicy('click_element', { query: 'Ajouter au panier' }, 'Ajoute ce modèle au panier');
    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.risk, 'cart');
  });

  it('demande une confirmation pour un panier non demandé', () => {
    const decision = evaluateActionPolicy('click_element', { query: 'Ajouter au panier' }, 'Compare les téléviseurs');
    assert.strictEqual(decision.allowed, false);
    assert.strictEqual(decision.requiresApproval, true);
    assert.strictEqual(decision.risk, 'cart');
  });

  it('exige une confirmation séparée pour commander même si la demande initiale le mentionnait', () => {
    const decision = evaluateActionPolicy('click_element', { query: 'Commander' }, 'Ajoute au panier et commande');
    assert.strictEqual(decision.allowed, false);
    assert.strictEqual(decision.requiresApproval, true);
    assert.strictEqual(decision.risk, 'checkout');
    assert.match(decision.reason, /confirmation séparée/i);
  });

  it('n’autorise la commande qu’après approbation de cette action précise', () => {
    const decision = evaluateActionPolicy('click_element', { query: 'Commander' }, 'Ajoute au panier et commande', { approved: true });
    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.risk, 'checkout');
  });

  it('demande confirmation pour les suppressions et envois même explicites au départ', () => {
    for (const query of ['Supprimer le fichier', 'Envoyer le message']) {
      const decision = evaluateActionPolicy('click_element', { query }, query);
      assert.strictEqual(decision.requiresApproval, true);
      assert.strictEqual(decision.risk, 'engaging');
    }
  });

  it('reste prudent pour un clic sans cible sémantique pendant une commande', () => {
    const decision = evaluateActionPolicy('click', { x: 20, y: 30 }, 'Commander ce téléviseur');
    assert.strictEqual(decision.requiresApproval, true);
    assert.strictEqual(decision.risk, 'checkout');
    const ambiguous = evaluateActionPolicy('click_element', { query: 'OK' }, 'Commander ce téléviseur');
    assert.strictEqual(ambiguous.requiresApproval, true);
    assert.strictEqual(ambiguous.risk, 'checkout');
  });

  it('bloque les données sensibles même avec approbation', () => {
    const decision = evaluateActionPolicy('type_text', { selector: '#card-number', text: '4111111111111111' }, 'Paie', { approved: true });
    assert.strictEqual(decision.allowed, false);
    assert.strictEqual(decision.requiresApproval, false);
    assert.strictEqual(decision.risk, 'sensitive');
  });

  it('ne classe pas l’ajout au panier parmi les actions à haut risque des workflows', () => {
    assert.strictEqual(isHighRiskAction({ type: 'click', selector: 'text=Ajouter au panier' }), false);
    assert.strictEqual(isHighRiskAction({ type: 'click', selector: 'text=Commander' }), true);
  });

  it('conserve le risque enregistré sans permettre de l’abaisser', () => {
    assert.strictEqual(isHighRiskAction({ type: 'press_key', key: 'Enter', risk: 'checkout' }), true);
    assert.strictEqual(isHighRiskAction({ type: 'press_key', key: 'Enter', risk: 'low' }), false);
    assert.strictEqual(classifyActionTarget('click_element', { query: 'Commander', risk: 'low' }), 'checkout');
  });
});
