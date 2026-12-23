import assert from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';

import { installBrowserMock } from './helpers/browser-mock.js';
import { stopAllWorkIndicators } from '../src/background/work-indicator.js';

let onConnect = null;
let current = null;
const nativePorts = [];

function createChatPort() {
  const messageListeners = [];
  const disconnectListeners = [];
  return {
    name: 'chat',
    messages: [],
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
    onDisconnect: { addListener: (listener) => disconnectListeners.push(listener) },
    postMessage(message) { this.messages.push(message); },
    async emit(message) {
      for (const listener of messageListeners) await listener(message);
    },
    emitDisconnect() {
      for (const listener of disconnectListeners) listener();
    },
  };
}

function useNativePort() {
  const messageListeners = [];
  const disconnectListeners = [];
  const port = {
    sent: [],
    postMessage(message) { this.sent.push(message); },
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
    onDisconnect: { addListener: (listener) => disconnectListeners.push(listener) },
    emit(message) {
      const turnId = [...port.sent].reverse().find((item) => item.type === 'prompt')?.turnId;
      for (const listener of messageListeners) listener({ ...message, turnId: message.turnId ?? turnId });
    },
    emitDisconnect() {
      for (const listener of disconnectListeners) listener();
    },
  };
  nativePorts.push(port);
  globalThis.chrome.runtime.connectNative = () => port;
  return port;
}

function installServiceWorkerMock() {
  const base = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true, windowId: 1 }]);
  const port = createChatPort();
  Object.assign(globalThis.chrome, {
    alarms: { onAlarm: { addListener() {} }, create() {}, async clear() {} },
    runtime: {
      onMessage: { addListener() {} },
      onConnect: { addListener: (listener) => { onConnect = listener; } },
    },
    sidePanel: { setPanelBehavior() {} },
    notifications: { async create() {} },
  });
  return { ...base, port };
}

installServiceWorkerMock();
await import('../src/background/service-worker.js');
assert.strictEqual(typeof onConnect, 'function');

beforeEach(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  for (const port of nativePorts.splice(0)) port.emitDisconnect();
  current = installServiceWorkerMock();
  onConnect(current.port);
});

after(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  delete globalThis.chrome;
});

function flushMessages() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitFor(predicate, message = 'Condition non atteinte') {
  const deadline = Date.now() + 1000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushMessages();
  }
  throw new Error(message);
}

function finalResponse(content) {
  return {
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] }),
  };
}

describe('Service worker - bouton Stop', () => {
  it('abandonne la requête Mistral et termine par « Arrêté »', async () => {
    current.stores.local.engine = 'api';
    current.stores.local.apiKey = 'test';
    const originalFetch = globalThis.fetch;
    let signal = null;
    let resolveFetch = null;
    let rejectFetch = null;
    globalThis.fetch = (url, options = {}) => {
      signal = options.signal;
      return new Promise((resolve, reject) => {
        resolveFetch = resolve;
        rejectFetch = reject;
      });
    };

    try {
      await current.port.emit({ type: 'MESSAGE', content: 'Réponds', history: [], documents: [] });
      assert.ok(signal, 'la requête Mistral doit recevoir un signal d’abandon');

      await current.port.emit({ type: 'STOP' });
      assert.strictEqual(signal.aborted, true);
      rejectFetch(Object.assign(new Error('Requête abandonnée'), { name: 'AbortError' }));
      await flushMessages();
      await flushMessages();

      const completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
      assert.strictEqual(completions.at(-1)?.response, 'Arrêté.');
    } finally {
      if (!signal?.aborted) resolveFetch?.(finalResponse('Réponse trop tardive'));
      globalThis.fetch = originalFetch;
      await flushMessages();
    }
  });

  it('envoie cancel à l’hôte local et ignore sa fin tardive', async () => {
    current.stores.local.engine = 'local';
    const nativePort = useNativePort();
    const sent = nativePort.sent;

    await current.port.emit({ type: 'MESSAGE', content: 'Travaille', history: [], documents: [] });
    assert.strictEqual(sent[0]?.type, 'prompt');
    assert.ok(sent[0]?.turnId !== undefined, 'le prompt doit porter un identifiant de tour');

    await current.port.emit({ type: 'STOP' });
    await flushMessages();
    await flushMessages();
    assert.strictEqual(sent[1]?.type, 'cancel');
    assert.strictEqual(sent[1]?.turnId, sent[0]?.turnId);
    let completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
    assert.strictEqual(completions.at(-1)?.response, 'Arrêté.');

    nativePort.emit({ type: 'done' });
    await flushMessages();
    completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
    assert.strictEqual(completions.length, 1);
  });

  it('annule et ignore l’ancienne tâche Mistral sur END', async () => {
    current.stores.local.engine = 'api';
    current.stores.local.apiKey = 'test';
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = (url, options = {}) => new Promise((resolve, reject) => {
      requests.push({ signal: options.signal, resolve, reject });
    });

    try {
      await current.port.emit({ type: 'MESSAGE', content: 'Ancienne', history: [], documents: [] });
      assert.strictEqual(requests.length, 1);
      await current.port.emit({ type: 'END' });
      assert.strictEqual(requests[0].signal.aborted, true);

      await current.port.emit({ type: 'MESSAGE', content: 'Nouvelle', history: [], documents: [] });
      assert.strictEqual(requests.length, 2);
      requests[0].reject(Object.assign(new Error('Ancienne abandonnée'), { name: 'AbortError' }));
      await flushMessages();
      await flushMessages();
      let completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
      assert.strictEqual(completions.length, 0);

      requests[1].resolve(finalResponse('Nouvelle réponse'));
      await flushMessages();
      await flushMessages();
      completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
      assert.deepStrictEqual(completions.map((message) => message.response), ['Nouvelle réponse']);
    } finally {
      for (const request of requests) {
        if (!request.signal?.aborted) request.resolve(finalResponse('Nettoyage'));
      }
      globalThis.fetch = originalFetch;
      await flushMessages();
    }
  });

  it('annule le flux local sur END sans afficher son ancienne fin', async () => {
    current.stores.local.engine = 'local';
    const nativePort = useNativePort();
    const sent = nativePort.sent;

    await current.port.emit({ type: 'MESSAGE', content: 'Ancienne', history: [], documents: [] });
    await current.port.emit({ type: 'END' });
    assert.strictEqual(sent[1]?.type, 'cancel');
    assert.strictEqual(sent[1]?.turnId, sent[0]?.turnId);
    assert.deepStrictEqual(sent[2], { type: 'reset' });

    nativePort.emit({ type: 'done' });
    await flushMessages();
    const completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
    assert.strictEqual(completions.length, 0);
  });

  it('abandonne Mistral et filtre sa fin lors de la déconnexion de la sidebar', async () => {
    current.stores.local.engine = 'api';
    current.stores.local.apiKey = 'test';
    const originalFetch = globalThis.fetch;
    let request = null;
    globalThis.fetch = (url, options = {}) => new Promise((resolve, reject) => {
      request = { signal: options.signal, resolve, reject };
    });

    try {
      await current.port.emit({ type: 'MESSAGE', content: 'Travaille', history: [], documents: [] });
      assert.ok(request);
      current.port.emitDisconnect();
      assert.strictEqual(request.signal.aborted, true);
      request.reject(Object.assign(new Error('Déconnecté'), { name: 'AbortError' }));
      await flushMessages();
      await flushMessages();
      assert.strictEqual(current.port.messages.some((message) => (
        message.type === 'COMPLETE' || message.type === 'ERROR'
      )), false);
    } finally {
      request?.reject(Object.assign(new Error('Nettoyage'), { name: 'AbortError' }));
      globalThis.fetch = originalFetch;
      await flushMessages();
    }
  });

  it('annule le flux local lors de la déconnexion de la sidebar', async () => {
    current.stores.local.engine = 'local';
    const nativePort = useNativePort();

    await current.port.emit({ type: 'MESSAGE', content: 'Travaille', history: [], documents: [] });
    current.port.emitDisconnect();

    assert.strictEqual(nativePort.sent[1]?.type, 'cancel');
    assert.strictEqual(nativePort.sent[1]?.turnId, nativePort.sent[0]?.turnId);
    assert.deepStrictEqual(nativePort.sent[2], { type: 'reset' });
    nativePort.emit({ type: 'done' });
    await flushMessages();
    assert.strictEqual(current.port.messages.some((message) => message.type === 'COMPLETE'), false);
  });

  it('ne démarre pas une tâche Mistral si STOP arrive pendant le chargement des réglages', async () => {
    current.stores.local.engine = 'api';
    current.stores.local.apiKey = 'test';
    const originalFetch = globalThis.fetch;
    const originalGet = globalThis.chrome.storage.local.get.bind(globalThis.chrome.storage.local);
    const requests = [];
    let releaseSettings = null;
    let blockSettings = true;
    globalThis.chrome.storage.local.get = async (keys) => {
      if (blockSettings) {
        blockSettings = false;
        await new Promise((resolve) => { releaseSettings = resolve; });
      }
      return originalGet(keys);
    };
    globalThis.fetch = (url, options = {}) => new Promise((resolve, reject) => {
      requests.push({ signal: options.signal, resolve, reject });
    });

    try {
      const messaging = current.port.emit({ type: 'MESSAGE', content: 'Travaille', history: [], documents: [] });
      await waitFor(() => releaseSettings !== null, 'Chargement des réglages non intercepté');
      await current.port.emit({ type: 'STOP' });
      releaseSettings();
      await messaging;

      assert.strictEqual(requests.length, 0);
      const completions = current.port.messages.filter((message) => message.type === 'COMPLETE');
      assert.deepStrictEqual(completions.map((message) => message.response), ['Arrêté.']);
    } finally {
      releaseSettings?.();
      for (const request of requests) {
        request.reject(Object.assign(new Error('Nettoyage'), { name: 'AbortError' }));
      }
      globalThis.chrome.storage.local.get = originalGet;
      globalThis.fetch = originalFetch;
      await flushMessages();
    }
  });

  it('termine rapidement par Arrêté quand STOP survient pendant une permission', async () => {
    current.stores.local.engine = 'api';
    current.stores.local.apiKey = 'test';
    const originalFetch = globalThis.fetch;
    let requestCount = 0;
    globalThis.fetch = async () => {
      requestCount += 1;
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: '',
              tool_calls: [{
                id: 'call-command',
                function: {
                  name: 'click_element',
                  arguments: JSON.stringify({ query: 'Commander' }),
                },
              }],
            },
          }],
        }),
      };
    };

    try {
      await current.port.emit({ type: 'MESSAGE', content: 'Commander', history: [], documents: [] });
      await waitFor(
        () => current.port.messages.some((message) => message.type === 'PERMISSION_REQUEST'),
        'Demande de permission non reçue',
      );
      const startedAt = Date.now();
      await current.port.emit({ type: 'STOP' });
      await waitFor(
        () => current.port.messages.some((message) => message.type === 'COMPLETE'),
        'Stop est resté bloqué derrière la permission',
      );

      const complete = current.port.messages.find((message) => message.type === 'COMPLETE');
      assert.strictEqual(complete?.response, 'Arrêté.');
      assert.strictEqual(requestCount, 1);
      assert.ok(Date.now() - startedAt < 1000);
    } finally {
      await current.port.emit({ type: 'END' });
      globalThis.fetch = originalFetch;
      await flushMessages();
      await flushMessages();
    }
  });
});
