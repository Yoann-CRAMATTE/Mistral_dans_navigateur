import assert from 'node:assert';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const sidebarSource = readFileSync(new URL('../src/sidebar/sidebar.js', import.meta.url), 'utf8');

function createElement(id) {
  const handlers = {};
  const element = {
    id,
    hidden: false,
    innerHTML: '',
    textContent: '',
    value: '',
    disabled: false,
    style: {},
    scrollHeight: 1200,
    clientHeight: 200,
    options: [],
    handlers,
    classList: {
      add(...cls) {
        const current = (element.className || '').split(/\s+/).filter(Boolean);
        element.className = [...new Set([...current, ...cls])].join(' ');
      },
      remove(...cls) {
        element.className = (element.className || '').split(/\s+/).filter((c) => c && !cls.includes(c)).join(' ');
      },
      toggle(cls, force) {
        const has = (element.className || '').split(/\s+/).includes(cls);
        const next = force === undefined ? !has : Boolean(force);
        if (next && !has) this.add(cls);
        if (!next && has) this.remove(cls);
        return next;
      },
      contains(cls) {
        return (element.className || '').split(/\s+/).includes(cls);
      },
    },
    addEventListener(type, handler) {
      (handlers[type] ||= []).push(handler);
    },
    dispatch(type) {
      for (const handler of handlers[type] || []) handler({ type, preventDefault() {} });
    },
    dispatchEvent(event) {
      this.dispatch(event && event.type ? event.type : event);
      return true;
    },
    setAttribute() {},
    removeAttribute() {},
    children: [],
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
    },
    remove() {
      if (this.parentElement) {
        const siblings = this.parentElement.children;
        const index = siblings.indexOf(this);
        if (index >= 0) siblings.splice(index, 1);
      }
      this.parentElement = null;
    },
    append() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    click() {},
  };
  let scrollTop = 0;
  Object.defineProperty(element, 'scrollTop', {
    get() { return scrollTop; },
    set(value) {
      const maximum = Math.max(0, element.scrollHeight - element.clientHeight);
      scrollTop = Math.max(0, Math.min(Number(value) || 0, maximum));
    },
  });
  return element;
}

class FakeRecognition {
  static instances = [];
  constructor() {
    this.started = 0;
    this.stopped = 0;
    FakeRecognition.instances.push(this);
  }
  start() { this.started += 1; }
  stop() { this.stopped += 1; }
}

function loadSidebar() {
  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) elements.set(id, createElement(id));
    return elements.get(id);
  };
  const document = {
    getElementById: getElement,
    createElement: (tag) => createElement(tag),
    documentElement: createElement('root'),
    addEventListener() {},
    querySelectorAll() { return []; },
  };
  const window = { addEventListener() {}, SpeechRecognition: FakeRecognition };
  const port = {
    messages: [],
    onMessage: { addListener() {} },
    onDisconnect: { addListener() {} },
    postMessage(message) { this.messages.push(message); },
  };
  const chrome = {
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener() {} },
    },
    runtime: {
      sendMessage: async (message) => {
        if (message.type === 'GET_SETTINGS') return { settings: {} };
        return { success: true };
      },
      connect: () => port,
      getURL: (value) => value,
    },
    tabs: { query: async () => [], create: async () => ({}) },
  };
  class EventShim {
    constructor(type) { this.type = type; }
  }
  const context = vm.createContext({
    console,
    document,
    window,
    chrome,
    navigator: { permissions: { query: async () => ({ state: 'granted' }) } },
    setTimeout,
    clearTimeout,
    Date,
    Event: EventShim,
  });
  vm.runInContext(sidebarSource, context);
  return { context, getElement };
}

function result(transcript, isFinal) {
  return { 0: { transcript }, isFinal, length: 1 };
}

// toggleDictation lance startBrowserDictation sans l'attendre : on laisse passer les microtâches.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Sidebar - dictée navigateur (micro)', () => {
  it('active le mode continu et les résultats provisoires', async () => {
    FakeRecognition.instances = [];
    const { context, getElement } = loadSidebar();
    await context.toggleDictation();
    await flush();
    const rec = FakeRecognition.instances[0];
    assert.ok(rec, 'reconnaissance créée');
    assert.strictEqual(rec.continuous, true, 'mode continu : les pauses ne coupent plus');
    assert.strictEqual(rec.interimResults, true, 'texte affiché au fur et à mesure');
    assert.strictEqual(rec.started, 1);
    assert.ok(getElement('micBtn').classList.contains('recording'), 'micro en recording');
  });

  it('une pause ne coupe pas la dictée : onend relance la reconnaissance', async () => {
    FakeRecognition.instances = [];
    const { context, getElement } = loadSidebar();
    await context.toggleDictation();
    await flush();
    const rec = FakeRecognition.instances[0];
    rec.onend(); // le navigateur termine (pause, silence long…)
    assert.strictEqual(rec.started, 2, 'reconnaissance relancée automatiquement');
    assert.ok(getElement('micBtn').classList.contains('recording'), 'micro toujours actif');
  });

  it('l’arrêt utilisateur ne relance pas et retire le recording', async () => {
    FakeRecognition.instances = [];
    const { context, getElement } = loadSidebar();
    await context.toggleDictation();
    await flush();
    const rec = FakeRecognition.instances[0];
    await context.toggleDictation(); // second clic : arrêt
    assert.strictEqual(rec.stopped, 1, 'stop demandé');
    rec.onend();
    assert.strictEqual(rec.started, 1, 'pas de relance après arrêt utilisateur');
    assert.ok(!getElement('micBtn').classList.contains('recording'), 'recording retiré');
  });

  it('affiche le texte au fur et à mesure puis le valide sans dupliquer', async () => {
    FakeRecognition.instances = [];
    const { context, getElement } = loadSidebar();
    await context.toggleDictation();
    await flush();
    const rec = FakeRecognition.instances[0];
    const input = getElement('messageInput');

    // Résultat provisoire : le texte apparaît en direct
    rec.onresult({ resultIndex: 0, results: [result('Bonjour', false)] });
    assert.strictEqual(input.value, 'Bonjour', 'interim affiché en direct');

    // Le premier segment devient final, un second commence en provisoire
    rec.onresult({ resultIndex: 0, results: [result('Bonjour', true), result('comment', false)] });
    assert.strictEqual(input.value, 'Bonjour comment', 'final + interim, sans duplication');

    // Tout devient final : le texte se stabilise
    rec.onresult({ resultIndex: 1, results: [result('Bonjour', true), result('comment', true)] });
    assert.strictEqual(input.value, 'Bonjour comment');
    rec.onresult({ resultIndex: 1, results: [result('Bonjour', true), result('comment', true)] });
    assert.strictEqual(input.value, 'Bonjour comment', 'pas de duplication entre résultats');
  });

  it('conserve le texte présent avant la dictée', async () => {
    FakeRecognition.instances = [];
    const { context, getElement } = loadSidebar();
    getElement('messageInput').value = 'Déjà là';
    await context.toggleDictation();
    await flush();
    const rec = FakeRecognition.instances[0];
    rec.onresult({ resultIndex: 0, results: [result('Bonjour', true)] });
    assert.strictEqual(getElement('messageInput').value, 'Déjà là Bonjour');
  });

  it('valide le texte provisoire restant à l’arrêt utilisateur', async () => {
    FakeRecognition.instances = [];
    const { context, getElement } = loadSidebar();
    await context.toggleDictation();
    await flush();
    const rec = FakeRecognition.instances[0];
    rec.onresult({ resultIndex: 0, results: [result('Bonjour', false)] });
    await context.toggleDictation(); // arrêt avec un interim en cours
    rec.onend();
    assert.strictEqual(getElement('messageInput').value, 'Bonjour', 'interim validé à l’arrêt');
  });
});
