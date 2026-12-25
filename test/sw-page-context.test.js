import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { installBrowserMock } from './helpers/browser-mock.js';
import { stopAllWorkIndicators } from '../src/background/work-indicator.js';

// Fichier dédié : node --test exécute chaque fichier dans un processus séparé,
// donc le moteur local (état module-level) est neuf au chargement. À l'intérieur
// du fichier, on réutilise le même port natif et on termine chaque tour par un
// « done » pour ne pas fuiter d'état entre tests.

let onConnect = null;
let current = null;

const nativeListeners = [];
const nativePort = {
  sent: [],
  postMessage(message) { this.sent.push(message); },
  onMessage: { addListener: (listener) => nativeListeners.push(listener) },
  onDisconnect: { addListener() {} },
  emit(message) {
    const turnId = [...this.sent].reverse().find((item) => item.type === 'prompt')?.turnId;
    for (const listener of nativeListeners) listener({ ...message, turnId: message.turnId ?? turnId });
  },
};

function createChatPort() {
  const messageListeners = [];
  const port = {
    name: 'chat',
    messages: [],
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
    onDisconnect: { addListener() {} },
    postMessage(message) { port.messages.push(message); },
    async emit(message) {
      for (const listener of messageListeners) await listener(message);
    },
  };
  return port;
}

function installMock() {
  const base = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true, windowId: 1 }]);
  const port = createChatPort();
  Object.assign(globalThis.chrome, {
    alarms: {
      onAlarm: { addListener() {} },
      create() {},
      async clear() {},
    },
    runtime: {
      onMessage: { addListener() {} },
      onConnect: { addListener: (listener) => { onConnect = listener; } },
      connectNative: () => nativePort,
    },
    sidePanel: { setPanelBehavior() {} },
    notifications: { async create() {} },
  });
  return { ...base, port };
}

installMock();
await import('../src/background/service-worker.js');
assert.strictEqual(typeof onConnect, 'function');

beforeEach(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  current = installMock();
  nativePort.sent.length = 0;
  onConnect(current.port);
});

after(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  delete globalThis.chrome;
});

describe('SW - contexte de page automatique vers le moteur local', () => {
  it('transmet message.context au prompt natif', async () => {
    current.stores.local.engine = 'local';

    await current.port.emit({
      type: 'MESSAGE',
      conversationId: 'Ctx',
      content: 'Résume cette page',
      history: [],
      documents: [],
      context: { title: 'Page jointe', url: 'https://ex.fr', text: 'Texte de la page jointe' },
    });

    const prompt = nativePort.sent.find((m) => m.type === 'prompt');
    assert.ok(prompt, 'prompt natif envoyé');
    assert.match(prompt.text, /\[Page active/);
    assert.match(prompt.text, /Page jointe \(https:\/\/ex\.fr\)/);
    assert.match(prompt.text, /Texte de la page jointe/);
    assert.match(prompt.text, /Résume cette page/);

    nativePort.emit({ type: 'done' }); // termine le tour pour le test suivant
  });

  it('envoie sans bloc page quand le contexte est absent', async () => {
    current.stores.local.engine = 'local';

    await current.port.emit({
      type: 'MESSAGE',
      conversationId: 'Ctx2',
      content: 'Question sur l’application',
      history: [],
      documents: [],
    });

    const prompt = nativePort.sent.find((m) => m.type === 'prompt');
    assert.ok(prompt, 'prompt natif envoyé');
    assert.doesNotMatch(prompt.text, /Page active/);
    assert.match(prompt.text, /Question sur l’application/);

    nativePort.emit({ type: 'done' });
  });

  it('transmet le mode Question au prompt natif', async () => {
    current.stores.local.engine = 'local';

    await current.port.emit({
      type: 'MESSAGE',
      conversationId: 'CtxQ',
      content: 'Va sur un site et clique',
      history: [],
      documents: [],
      mode: 'question',
    });

    const prompt = nativePort.sent.find((m) => m.type === 'prompt');
    assert.ok(prompt, 'prompt natif envoyé');
    assert.match(prompt.text, /Mode Question/);
    assert.match(prompt.text, /ask_user/);
    assert.doesNotMatch(prompt.text, /aucun outil/i);

    nativePort.emit({ type: 'done' });
  });
});

describe('SW - ask_user vers le moteur local', () => {
  it('la question arrive sur le panneau et la réponse revient comme résultat d’outil', async () => {
    current.stores.local.engine = 'local';

    await current.port.emit({
      type: 'MESSAGE',
      conversationId: 'CtxAsk',
      content: 'Achète l’écharpe',
      history: [],
      documents: [],
      mode: 'question',
    });

    const prompt = nativePort.sent.find((m) => m.type === 'prompt');
    assert.ok(prompt, 'prompt natif envoyé');

    // Le modèle local appelle l'outil ask_user
    nativePort.emit({
      type: 'browser_tool',
      id: 'tool-1',
      name: 'ask_user',
      args: { question: 'Quelle couleur ?', options: ['Rouge', 'Bleu'] },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // La carte question est affichée sur le panneau
    const request = current.port.messages.find((m) => m.type === 'PERMISSION_REQUEST');
    assert.ok(request, 'PERMISSION_REQUEST envoyée au panneau');
    assert.strictEqual(request.request.kind, 'question');
    assert.strictEqual(request.request.question, 'Quelle couleur ?');
    assert.deepStrictEqual(request.request.options, ['Rouge', 'Bleu']);

    // L'utilisateur répond « Bleu »
    await current.port.emit({ type: 'PERMISSION_RESPONSE', id: request.id, approved: true, answer: 'Bleu' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Le résultat de l'outil retourne au moteur local avec la réponse
    const result = nativePort.sent.find((m) => m.type === 'browser_tool_result' && m.id === 'tool-1');
    assert.ok(result, 'browser_tool_result renvoyé au moteur local');
    assert.match(result.text, /Bleu/);
    assert.match(result.text, /Quelle couleur/);

    nativePort.emit({ type: 'done' }); // termine le tour pour le test suivant
  });
});
