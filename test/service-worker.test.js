import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { installBrowserMock } from './helpers/browser-mock.js';
import { approveWorkflow, createWorkflow } from '../src/shared/workflows.js';

let onRuntimeMessage = null;
let onConnect = null;
let current = null;

function createChatPort() {
  const messageListeners = [];
  const disconnectListeners = [];
  const port = {
    name: 'chat',
    approved: false,
    messages: [],
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
    onDisconnect: { addListener: (listener) => disconnectListeners.push(listener) },
    postMessage(message) {
      port.messages.push(message);
      if (message.type !== 'PERMISSION_REQUEST') return;
      queueMicrotask(() => {
        for (const listener of messageListeners) {
          listener({ type: 'PERMISSION_RESPONSE', id: message.id, approved: port.approved, scope: 'once' });
        }
      });
    },
  };
  return port;
}

function installServiceWorkerMock() {
  const base = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/panier', active: true, windowId: 1 }]);
  const port = createChatPort();
  Object.assign(globalThis.chrome, {
    alarms: {
      onAlarm: { addListener() {} },
      create() {},
      async clear() {},
    },
    runtime: {
      onMessage: { addListener: (listener) => { onRuntimeMessage = listener; } },
      onConnect: { addListener: (listener) => { onConnect = listener; } },
    },
    sidePanel: { setPanelBehavior() {} },
    notifications: { async create() {} },
  });
  return { ...base, port };
}

// Importe une fois le vrai service worker avec les API Chrome simulées.
installServiceWorkerMock();
await import('../src/background/service-worker.js');
assert.strictEqual(typeof onRuntimeMessage, 'function');
assert.strictEqual(typeof onConnect, 'function');

beforeEach(() => {
  current = installServiceWorkerMock();
  // Les listeners capturés à l'import restent les vraies fonctions du module ;
  // elles utilisent le chrome et le port neufs de ce test.
  onConnect(current.port);
});

after(() => {
  delete globalThis.chrome;
});

function setWorkflow(step) {
  const workflow = approveWorkflow(createWorkflow({
    id: 'wf-test',
    name: 'Workflow test',
    steps: [step],
    now: 1,
  }));
  current.stores.local.workflows = [workflow];
}

function dispatch(request) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Réponse du service worker expirée')), 3000);
    const result = onRuntimeMessage(request, { tab: { id: 1 } }, (response) => {
      clearTimeout(timeout);
      resolve(response);
    });
    assert.strictEqual(result, true);
  });
}

function permissionRequests() {
  return current.port.messages.filter((message) => message.type === 'PERMISSION_REQUEST');
}

describe('Service worker - confirmation des workflows', () => {
  it('ne clique pas sur Commander sans approbation et arrête le workflow', async () => {
    current.port.approved = false;
    setWorkflow({ type: 'click', selector: 'text=Commander', risk: 'checkout' });

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, false);
    assert.match(response.error, /confirmation refusée/i);
    assert.strictEqual(permissionRequests().length, 1);
    assert.strictEqual(permissionRequests()[0].request.risk, 'checkout');
    assert.strictEqual(current.calls.scripting.length, 0);
  });

  it('exécute Commander seulement après approbation de cette étape', async () => {
    current.port.approved = true;
    setWorkflow({ type: 'click', selector: 'text=Commander', risk: 'checkout' });

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, true);
    assert.strictEqual(permissionRequests().length, 1);
    assert.strictEqual(current.calls.scripting.length, 1);
  });

  it('rejoue l’ajout au panier sans panneau de confirmation finale', async () => {
    current.port.approved = false;
    setWorkflow({ type: 'click', selector: 'text=Ajouter au panier', risk: 'cart' });

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, true);
    assert.strictEqual(permissionRequests().length, 0);
    assert.strictEqual(current.calls.scripting.length, 1);
  });
});

describe('Service worker - lots d’actions', () => {
  it('applique aussi la confirmation séparée à EXECUTE_ACTIONS', async () => {
    current.port.approved = false;

    const response = await dispatch({
      type: 'EXECUTE_ACTIONS',
      actions: [{ type: 'click', selector: 'text=Commander' }],
    });

    assert.strictEqual(response.success, true);
    assert.strictEqual(response.results[0].success, false);
    assert.match(response.results[0].error, /confirmation refusée/i);
    assert.strictEqual(permissionRequests().length, 1);
    assert.strictEqual(current.calls.scripting.length, 0);
  });
});
