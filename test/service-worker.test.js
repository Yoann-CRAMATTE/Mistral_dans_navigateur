import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { installBrowserMock } from './helpers/browser-mock.js';
import { approveWorkflow, createWorkflow } from '../src/shared/workflows.js';
import { stopAllWorkIndicators } from '../src/background/work-indicator.js';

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
    async emit(message) {
      for (const listener of messageListeners) await listener(message);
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
const swModule = await import('../src/background/service-worker.js');
assert.strictEqual(typeof onRuntimeMessage, 'function');
assert.strictEqual(typeof onConnect, 'function');

beforeEach(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  current = installServiceWorkerMock();
  // Les listeners capturés à l'import restent les vraies fonctions du module ;
  // elles utilisent le chrome et le port neufs de ce test.
  onConnect(current.port);
});

after(async () => {
  if (globalThis.chrome) await stopAllWorkIndicators();
  delete globalThis.chrome;
});

function setWorkflowSteps(steps) {
  const workflow = approveWorkflow(createWorkflow({
    id: 'wf-test',
    name: 'Workflow test',
    steps,
    now: 1,
  }));
  current.stores.local.workflows = [workflow];
}

function setWorkflow(step) {
  setWorkflowSteps([step]);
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

// Émet depuis une page d'extension (sidebar, options) : pas de sender.tab,
// seul request.tabId porte l'onglet visé.
function dispatchFrom(request, sender = {}) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Réponse du service worker expirée')), 3000);
    const result = onRuntimeMessage(request, sender, (response) => {
      clearTimeout(timeout);
      resolve(response);
    });
    assert.strictEqual(result, true);
  });
}

function permissionRequests() {
  return current.port.messages.filter((message) => message.type === 'PERMISSION_REQUEST');
}

function pageScriptCalls() {
  return current.calls.scripting.filter((call) => (
    !call.source.includes('__vibe_work_border') && !call.source.includes('__vibe_cursor')
  ));
}

function borderCalls() {
  return current.calls.scripting.filter((call) => call.source.includes('__vibe_work_border'));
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
    assert.strictEqual(pageScriptCalls().length, 0);
  });

  it('exécute Commander seulement après approbation de cette étape', async () => {
    current.port.approved = true;
    setWorkflow({ type: 'click', selector: 'text=Commander', risk: 'checkout' });

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, true);
    assert.strictEqual(permissionRequests().length, 1);
    assert.strictEqual(pageScriptCalls().length, 1);
  });

  it('rejoue l’ajout au panier sans panneau de confirmation finale', async () => {
    current.port.approved = false;
    setWorkflow({ type: 'click', selector: 'text=Ajouter au panier', risk: 'cart' });

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, true);
    assert.strictEqual(permissionRequests().length, 0);
    assert.strictEqual(pageScriptCalls().length, 1);
  });

  it('affiche la bordure pendant le workflow et la retire à la fin', async () => {
    current.port.approved = true;
    setWorkflow({ type: 'click', selector: 'text=Ajouter au panier', risk: 'cart' });

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, true);
    assert.ok(borderCalls().length >= 2);
    assert.match(borderCalls().at(-1).source, /remove\(\)/);
  });

  it('réinstalle la bordure après une navigation de workflow', async () => {
    setWorkflowSteps([
      { type: 'navigate', url: 'https://example.com/' },
      { type: 'click', selector: 'text=Ajouter au panier', risk: 'cart' },
    ]);

    const response = await dispatch({ type: 'WORKFLOW_RUN', id: 'wf-test' });

    assert.strictEqual(response.success, true);
    const installations = borderCalls().filter((call) => call.source.includes('installWorkBorder'));
    assert.ok(installations.length >= 2);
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
    assert.strictEqual(pageScriptCalls().length, 0);
  });

  it('réinstalle la bordure après une navigation dans un lot', async () => {
    const response = await dispatch({
      type: 'EXECUTE_ACTIONS',
      actions: [
        { type: 'navigate', url: 'https://example.com/' },
        { type: 'scroll', value: 100 },
      ],
    });

    assert.strictEqual(response.success, true);
    const installations = borderCalls().filter((call) => call.source.includes('installWorkBorder'));
    assert.ok(installations.length >= 2);
  });
});

describe('Service worker - moteur local', () => {
  it('restaure le contexte au premier message sans le dupliquer ensuite', async () => {
    current.stores.local.engine = 'local';
    const sent = [];
    const nativeListeners = [];
    const nativePort = {
      postMessage: (message) => sent.push(message),
      onMessage: { addListener: (listener) => nativeListeners.push(listener) },
      onDisconnect: { addListener() {} },
      emit(message) {
        const turnId = [...sent].reverse().find((item) => item.type === 'prompt')?.turnId;
        for (const listener of nativeListeners) listener({ ...message, turnId: message.turnId ?? turnId });
      },
    };
    globalThis.chrome.runtime.connectNative = () => nativePort;
    const history = [
      { role: 'user', content: 'Compare les pneus 205/55 R16' },
      { role: 'assistant', content: 'Le Lanvigator est à 49,10 €' },
    ];

    await current.port.emit({
      type: 'MESSAGE',
      conversationId: 'A',
      content: 'Ouvre un nouvel onglet pour chaque nouveau site',
      history,
      documents: [{ name: 'recherche.txt', text: 'Sites à comparer' }],
    });
    nativePort.emit({ type: 'done' });
    await current.port.emit({ type: 'MESSAGE', conversationId: 'A', content: 'Liste les onglets', history, documents: [] });
    nativePort.emit({ type: 'done' });
    await current.port.emit({
      type: 'MESSAGE',
      conversationId: 'B',
      content: 'Résume cette discussion',
      history: [{ role: 'user', content: 'Recherche précédente B' }],
      documents: [],
    });

    assert.strictEqual(sent.length, 3);
    assert.strictEqual(sent[0].type, 'prompt');
    assert.match(sent[0].text, /\[Utilisateur\]\nCompare les pneus 205\/55 R16/);
    assert.match(sent[0].text, /\[Assistant\]\nLe Lanvigator est à 49,10 €/);
    assert.match(sent[0].text, /--- Document : recherche\.txt ---\nSites à comparer/);
    assert.match(sent[0].text, /Ouvre un nouvel onglet pour chaque nouveau site/);
    assert.doesNotMatch(sent[1].text, /Compare les pneus/);
    assert.match(sent[1].text, /Liste les onglets/);
    assert.match(sent[2].text, /Recherche précédente B/);
    assert.doesNotMatch(sent[2].text, /Compare les pneus/);
  });
});

describe('Service worker - CHECK_CONNECTION', () => {
  it('répond ok avec le nombre de modèles quand la clé est valide', async () => {
    current.stores.local.apiKey = 'cle-test';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({ data: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] }),
    });
    try {
      const response = await dispatch({ type: 'CHECK_CONNECTION' });
      assert.strictEqual(response.status, 'ok');
      assert.strictEqual(response.count, 3);
      assert.deepStrictEqual(response.models, ['m1', 'm2', 'm3']);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('répond missing quand aucune clé n’est configurée', async () => {
    const response = await dispatch({ type: 'CHECK_CONNECTION' });
    assert.strictEqual(response.status, 'missing');
  });

  it('accepte une clé fournie explicitement (formulaire Options)', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      assert.strictEqual(options.headers.Authorization, 'Bearer cle-formulaire');
      return { ok: false, status: 401 };
    };
    try {
      const response = await dispatch({ type: 'CHECK_CONNECTION', apiKey: 'cle-formulaire' });
      assert.strictEqual(response.status, 'invalid');
      assert.strictEqual(response.httpStatus, 401);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Service worker - messages depuis une page d’extension', () => {
  it('GET_PAGE_CONTEXT honore request.tabId quand le sender n’a pas d’onglet', async () => {
    // La sidebar envoie { type, tabId } avec un sender sans tab : sender.tab
    // n'existe que pour les content scripts. Le SW doit utiliser request.tabId.
    const response = await dispatchFrom({ type: 'GET_PAGE_CONTEXT', tabId: 1 }, {});
    assert.strictEqual(response.error, undefined, `erreur inattendue : ${response.error}`);
    assert.strictEqual(response.success, true);
    assert.ok(response.context, 'contexte de page retourné');
    assert.strictEqual(response.context.text, 'Page ordinaire');
  });

  it('GET_PAGE_CONTEXT refuse toujours sans aucun tabId', async () => {
    const response = await dispatchFrom({ type: 'GET_PAGE_CONTEXT' }, {});
    assert.strictEqual(response.error, 'No tab ID');
  });
});

describe('Service worker - contexte de page automatique', () => {
  it('buildTaskWithContext préfixe la page active avant la question', () => {
    const task = swModule.buildTaskWithContext('Ma question', [], { title: 'P', url: 'https://ex.fr', text: 'Texte page' });
    assert.match(task, /--- Page active : P \(https:\/\/ex\.fr\) ---/);
    assert.match(task, /Texte page/);
    assert.ok(task.endsWith('Ma question'), 'la question reste à la fin');
  });

  it('buildTaskWithContext combine page et documents, et reste identique sans contexte', () => {
    const withDocs = swModule.buildTaskWithContext('Q', [{ name: 'doc.txt', text: 'D' }], { title: 'P', url: 'u', text: 'T' });
    assert.match(withDocs, /--- Page active/);
    assert.match(withDocs, /--- Document : doc\.txt ---/);
    assert.strictEqual(swModule.buildTaskWithContext('Q', [], null), 'Q');
    assert.strictEqual(swModule.buildTaskWithContext('Q', [], { title: 'Seul un titre' }), 'Q');
  });
});

describe('Service worker - groupes d’onglets par conversation', () => {
  it('attribue une couleur différente à chaque conversation et la mémorise', async () => {
    const first = await swModule.conversationTabGroup({ conversationId: 'conv-A' });
    assert.strictEqual(first.key, 'conv-A');
    assert.strictEqual(first.color, 'orange');
    assert.strictEqual(first.groupId, null);

    const second = await swModule.conversationTabGroup({ conversationId: 'conv-B' });
    assert.strictEqual(second.color, 'yellow', 'deuxième conversation : couleur suivante');

    const again = await swModule.conversationTabGroup({ conversationId: 'conv-A' });
    assert.strictEqual(again.color, 'orange', 'même couleur retrouvée');
    assert.strictEqual(again.groupId, null);
  });

  it('rememberGroupId mémorise le groupe pour les tours suivants', async () => {
    await swModule.conversationTabGroup({ conversationId: 'conv-C' });
    await swModule.rememberGroupId('conv-C', 77);
    const result = await swModule.conversationTabGroup({ conversationId: 'conv-C' });
    assert.strictEqual(result.groupId, 77);
  });

  it('activeSourceTabId renvoie l’onglet actif', async () => {
    assert.strictEqual(await swModule.activeSourceTabId(), 1);
  });
});
