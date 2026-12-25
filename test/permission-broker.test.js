import { describe, it } from 'node:test';
import assert from 'node:assert';

const { createPermissionBroker } = await import('../src/shared/permission-broker.js');

function fakePort() {
  return { messages: [], postMessage(message) { this.messages.push(message); } };
}

describe('Courtier de permissions utilisateur', () => {
  it('envoie une demande et résout une approbation avec sa portée', async () => {
    const broker = createPermissionBroker();
    const port = fakePort();
    const pending = broker.request(port, { kind: 'site', hostname: 'github.com' });

    assert.strictEqual(port.messages.length, 1);
    assert.strictEqual(port.messages[0].type, 'PERMISSION_REQUEST');
    assert.strictEqual(port.messages[0].request.hostname, 'github.com');
    const id = port.messages[0].id;

    assert.strictEqual(broker.resolve({ id, approved: true, scope: 'always' }), true);
    assert.deepStrictEqual(await pending, { approved: true, scope: 'always', reason: '' });
  });

  it('ignore une réponse inconnue et refuse après timeout', async () => {
    const broker = createPermissionBroker({ timeoutMs: 10 });
    const port = fakePort();
    assert.strictEqual(broker.resolve({ id: 'inconnu', approved: true }), false);

    const pending = broker.request(port, { kind: 'action', risk: 'checkout' });
    const result = await pending;
    assert.strictEqual(result.approved, false);
    assert.strictEqual(result.reason, 'timeout');
  });

  it('refuse les demandes pendantes quand le panneau se déconnecte', async () => {
    const broker = createPermissionBroker();
    const port = fakePort();
    const pending = broker.request(port, { kind: 'action', risk: 'engaging' });
    broker.disconnect(port);
    const result = await pending;
    assert.strictEqual(result.approved, false);
    assert.strictEqual(result.reason, 'disconnect');
  });

  it('transmet la réponse libre (answer) au demandeur', async () => {
    const broker = createPermissionBroker();
    const port = fakePort();
    const pending = broker.request(port, { kind: 'question', question: 'Quelle couleur ?', options: ['Rouge', 'Bleu'] });
    const id = port.messages[0].id;
    assert.strictEqual(broker.resolve({ id, approved: true, answer: 'Bleu' }), true);
    const result = await pending;
    assert.strictEqual(result.approved, true);
    assert.strictEqual(result.answer, 'Bleu');
  });

  it('accepte un délai propre à une demande (question : plus long)', async () => {
    const broker = createPermissionBroker({ timeoutMs: 10 });
    const port = fakePort();
    const slow = broker.request(port, { kind: 'question', question: 'Q ?' }, 10000);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.strictEqual(broker.pendingCount, 1, 'le délai propre à la demande prime sur le défaut');
    broker.disconnect(port);
    assert.strictEqual((await slow).reason, 'disconnect');
  });
});
