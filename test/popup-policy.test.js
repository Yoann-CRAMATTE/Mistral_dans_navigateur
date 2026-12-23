import assert from 'node:assert';
import { describe, it } from 'node:test';
import * as policy from '../src/shared/cookie-policy.js';

function choose(candidates) {
  assert.strictEqual(typeof policy.choosePopupCloseAction, 'function');
  return policy.choosePopupCloseAction(candidates);
}

function candidate(key, label, extra = {}) {
  return { key, label, text: label, className: '', id: '', testId: '', ...extra };
}

describe('Politique de fermeture des pop-ups', () => {
  it('autorise uniquement les fermetures et refus explicites', () => {
    for (const [index, label] of ['Fermer', 'Close', 'Non merci', 'No thanks', 'Plus tard', 'Maybe later', 'Refuser', 'Bloquer', 'Continuer sans accepter'].entries()) {
      const action = choose([candidate(String(index), label)]);
      assert.strictEqual(action.kind, 'click', label);
      assert.strictEqual(action.candidate.key, String(index));
    }
  });

  it('demande un arbitrage pour les acceptations et actions ambiguës', () => {
    for (const [index, label] of ['Tout accepter', 'Autoriser', 'S’abonner', 'OK', 'Got it', 'J’accepte les conditions', 'Oui, je suis majeur', 'Fermer et tout accepter'].entries()) {
      const action = choose([candidate(String(index), label)]);
      assert.strictEqual(action.kind, 'ask', label);
      assert.strictEqual(action.candidate.key, String(index));
    }
  });

  it('reconnaît une icône de fermeture sans confondre avec une action de suppression', () => {
    const close = choose([candidate('close', '', { text: String.fromCharCode(215), className: 'modal-close' })]);
    assert.strictEqual(close.kind, 'click');
    assert.strictEqual(close.candidate.key, 'close');

    const dangerous = choose([candidate('delete', 'Supprimer', { className: 'close-account' })]);
    assert.strictEqual(dangerous.kind, 'ask');
  });

  it('ne fait rien sans candidate et demande un arbitrage si aucun libellé est reconnu', () => {
    assert.strictEqual(choose([]).kind, 'none');
    assert.strictEqual(choose([candidate('unknown', 'Continuer')]).kind, 'ask');
  });
});
