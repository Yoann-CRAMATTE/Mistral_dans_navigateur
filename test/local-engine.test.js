import assert from 'node:assert';
import { afterEach, describe, it } from 'node:test';

import { installBrowserMock } from './helpers/browser-mock.js';

let moduleSequence = 0;

function createNativePort() {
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
  return port;
}

async function loadEngine() {
  const browser = installBrowserMock([]);
  const ports = [];
  globalThis.chrome.runtime = {
    connectNative() {
      const port = createNativePort();
      ports.push(port);
      return port;
    },
  };
  const engine = await import(`../src/background/local-engine.js?test=${++moduleSequence}`);
  return { engine, ports, browser };
}

function callbacks() {
  const chunks = [];
  const done = [];
  const errors = [];
  return {
    chunks,
    done,
    errors,
    onChunk: (text) => chunks.push(text),
    onDone: (text) => done.push(text),
    onError: (error) => errors.push(error),
  };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  delete globalThis.chrome;
});

describe('Moteur local - courses à l’annulation', () => {
  it('ignore les anciens messages et bloque le nouvel envoi jusqu’au done', async () => {
    const { engine, ports } = await loadEngine();
    const first = callbacks();
    const second = callbacks();
    engine.sendLocal('Ancienne', first);
    const native = ports[0];
    const firstTurnId = native.sent[0]?.turnId;
    native.emit({ type: 'chunk', text: 'Avant' });

    assert.strictEqual(engine.stopLocal(), true);
    assert.deepStrictEqual(first.done, ['Arrêté.']);
    native.emit({ type: 'browser_tool', id: 'old-tool', name: 'unknown', args: {} });
    native.emit({ type: 'chunk', text: 'ANCIEN-TARDIF' });
    engine.sendLocal('Trop tôt', second);
    assert.match(second.errors[0]?.message || '', /réessayez/i);
    assert.strictEqual(native.sent.filter((message) => message.type === 'prompt').length, 1);
    native.emit({ type: 'done', turnId: 'mauvais-tour' });
    engine.sendLocal('Toujours trop tôt', second);
    assert.strictEqual(native.sent.filter((message) => message.type === 'prompt').length, 1);

    await flush();
    const dropped = native.sent.filter((message) => message.type === 'browser_tool_result');
    assert.strictEqual(dropped.length, 1);
    assert.strictEqual(dropped[0]?.id, 'old-tool');
    assert.strictEqual(dropped[0]?.error, 'Arrêté.');
    native.emit({ type: 'done' });
    native.emit({ type: 'chunk', text: 'ENCORE-ANCIEN' });

    engine.sendLocal('Nouvelle', second);
    assert.strictEqual(native.sent.filter((message) => message.type === 'prompt').length, 2);
    const secondTurnId = native.sent.filter((message) => message.type === 'prompt').at(-1)?.turnId;
    assert.notStrictEqual(secondTurnId, firstTurnId);
    native.emit({ type: 'chunk', text: 'ANCIEN-APRÈS-NOUVEAU', turnId: firstTurnId });
    native.emit({ type: 'chunk', text: 'NOUVEAU' });
    native.emit({ type: 'done' });

    assert.deepStrictEqual(first.chunks, ['Avant']);
    assert.deepStrictEqual(second.chunks, ['NOUVEAU']);
    assert.deepStrictEqual(second.done, ['NOUVEAU']);
  });

  it('bloque la nouvelle réponse jusqu’à la fin d’un outil en vol et ignore son résultat', async () => {
    const { engine, ports, browser } = await loadEngine();
    let resolveTabs = null;
    globalThis.chrome.tabs.query = () => new Promise((resolve) => { resolveTabs = resolve; });
    const first = callbacks();
    const second = callbacks();
    engine.sendLocal('Ancienne', first);
    const native = ports[0];
    native.emit({ type: 'browser_tool', id: 'old-tool', name: 'list_tabs', args: {} });
    assert.strictEqual(typeof resolveTabs, 'function');

    engine.stopLocal();
    const cancellation = native.sent.find((message) => (
      message.type === 'browser_tool_result' && message.id === 'old-tool'
    ));
    assert.strictEqual(cancellation?.error, 'Arrêté.');
    native.emit({ type: 'done' });
    engine.sendLocal('Trop tôt', second);
    assert.match(second.errors[0]?.message || '', /réessayez/i);
    assert.strictEqual(native.sent.filter((message) => message.type === 'prompt').length, 1);

    resolveTabs([]);
    await flush();
    await flush();
    engine.sendLocal('Nouvelle', second);
    assert.strictEqual(native.sent.filter((message) => message.type === 'prompt').length, 2);
    const results = native.sent.filter((message) => (
      message.type === 'browser_tool_result' && message.id === 'old-tool'
    ));
    assert.strictEqual(results.length, 1);
    assert.strictEqual(results[0]?.error, 'Arrêté.');
    assert.strictEqual(browser.calls.create.length, 0);
    native.emit({ type: 'done' });
  });

  it('répond Arrêté. à un outil en transit pendant l’annulation sans l’exécuter', async () => {
    const { engine, ports } = await loadEngine();
    let queried = false;
    globalThis.chrome.tabs.query = () => { queried = true; return Promise.resolve([]); };
    const first = callbacks();
    engine.sendLocal('Ancienne', first);
    const native = ports[0];
    const turnId = native.sent[0]?.turnId;
    engine.stopLocal();
    // L'hôte a émis l'outil et l'a enregistré, mais le message arrive après le Stop :
    // pendingTools est vide, stopLocal n'a rien pu acquitter.
    native.emit({ type: 'browser_tool', id: 'late-tool', name: 'list_tabs', args: {} });
    const replies = native.sent.filter((message) => (
      message.type === 'browser_tool_result' && message.id === 'late-tool'
    ));
    assert.strictEqual(replies.length, 1);
    assert.strictEqual(replies[0]?.error, 'Arrêté.');
    assert.strictEqual(replies[0]?.turnId, turnId);
    assert.strictEqual(queried, false);
    native.emit({ type: 'done' });
  });

  it('accepte un nouvel envoi après une erreur de fin d’annulation', async () => {
    const { engine, ports } = await loadEngine();
    const first = callbacks();
    const second = callbacks();
    engine.sendLocal('Ancienne', first);
    const native = ports[0];
    engine.stopLocal();

    engine.sendLocal('Trop tôt', second);
    assert.match(second.errors[0]?.message || '', /réessayez/i);
    native.emit({ type: 'error', error: 'cancelled' });
    engine.sendLocal('Nouvelle', second);

    assert.strictEqual(native.sent.filter((message) => message.type === 'prompt').length, 2);
    native.emit({ type: 'done' });
  });

  it('réinitialise l’annulation pendant une déconnexion native', async () => {
    const { engine, ports } = await loadEngine();
    const first = callbacks();
    const blocked = callbacks();
    const after = callbacks();
    engine.sendLocal('Ancienne', first);
    const native = ports[0];
    engine.stopLocal();

    engine.sendLocal('Trop tôt', blocked);
    assert.match(blocked.errors[0]?.message || '', /réessayez/i);
    native.emitDisconnect();
    engine.sendLocal('Après déconnexion', after);

    assert.strictEqual(ports.length, 2);
    assert.strictEqual(ports[1].sent[0]?.type, 'prompt');
    ports[1].emit({ type: 'chunk', text: 'Nouvelle connexion' });
    ports[1].emit({ type: 'done' });
    assert.deepStrictEqual(after.done, ['Nouvelle connexion']);
  });

  it('garde le blocage après déconnexion tant que l’ancien outil n’est pas terminé', async () => {
    const { engine, ports } = await loadEngine();
    let resolveTabs = null;
    globalThis.chrome.tabs.query = () => new Promise((resolve) => { resolveTabs = resolve; });
    const first = callbacks();
    const after = callbacks();
    engine.sendLocal('Ancienne', first);
    const native = ports[0];
    native.emit({ type: 'browser_tool', id: 'old-tool', name: 'list_tabs', args: {} });
    engine.stopLocal();
    native.emitDisconnect();

    engine.sendLocal('Trop tôt', after);
    assert.match(after.errors[0]?.message || '', /réessayez/i);
    assert.strictEqual(ports.length, 1);

    resolveTabs([]);
    await flush();
    await flush();
    engine.sendLocal('Après la fin de l’outil', after);
    assert.strictEqual(ports.length, 2);
    assert.strictEqual(ports[1].sent[0]?.type, 'prompt');
    ports[1].emit({ type: 'done' });
  });
});

describe('Moteur local - contexte de page automatique', () => {
  it('buildLocalPrompt inclut la page active quand elle est fournie', async () => {
    const { engine } = await loadEngine();
    const prompt = engine.buildLocalPrompt('Résume cette page', {
      pageContext: { title: 'Ma page', url: 'https://ex.fr', text: 'Contenu de la page', selection: 'un passage' },
    });
    assert.match(prompt, /\[Page active/);
    assert.match(prompt, /Ma page \(https:\/\/ex\.fr\)/);
    assert.match(prompt, /Contenu de la page/);
    assert.match(prompt, /un passage/);
    assert.match(prompt, /Résume cette page/);
  });

  it('buildLocalPrompt sans pageContext reste inchangé', async () => {
    const { engine } = await loadEngine();
    const prompt = engine.buildLocalPrompt('Bonjour', {});
    assert.doesNotMatch(prompt, /Page active/);
    assert.match(prompt, /Bonjour/);
  });

  it('sendLocal transmet le contexte de page dans le prompt natif', async () => {
    const { engine, ports } = await loadEngine();
    const cb = callbacks();
    engine.sendLocal('Résume', { pageContext: { title: 'P', url: 'https://ex.fr', text: 'T' }, ...cb });
    const prompt = ports[0].sent.find((m) => m.type === 'prompt');
    assert.ok(prompt, 'prompt natif envoyé');
    assert.match(prompt.text, /\[Page active/);
    assert.match(prompt.text, /Résume/);
  });
});

describe('Moteur local - mode Question', () => {
  it('buildLocalPrompt exige ask_user avant d’agir en mode Question', async () => {
    const { engine } = await loadEngine();
    const prompt = engine.buildLocalPrompt('Va sur amazon et achète', { mode: 'question' });
    assert.match(prompt, /Mode Question/);
    assert.match(prompt, /ask_user/);
    assert.doesNotMatch(prompt, /aucun outil/i);
    assert.match(prompt, /Va sur amazon et achète/);
  });

  it('buildLocalPrompt en mode automatique ne contient pas la restriction', async () => {
    const { engine } = await loadEngine();
    const prompt = engine.buildLocalPrompt('Bonjour', { mode: 'auto' });
    assert.doesNotMatch(prompt, /Mode Question/);
  });

  it('sendLocal transmet le mode Question dans le prompt natif même sans contexte', async () => {
    const { engine, ports } = await loadEngine();
    const cb = callbacks();
    engine.sendLocal('Ouvre un onglet', { mode: 'question', ...cb });
    const prompt = ports[0].sent.find((m) => m.type === 'prompt');
    assert.ok(prompt, 'prompt natif envoyé');
    assert.match(prompt.text, /Mode Question/);
    assert.match(prompt.text, /ask_user/);
    assert.match(prompt.text, /Ouvre un onglet/);
  });
});
