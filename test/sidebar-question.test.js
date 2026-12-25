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

function loadSidebar(options = {}) {
  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) elements.set(id, createElement(id));
    return elements.get(id);
  };
  const created = [];
  const document = {
    getElementById: getElement,
    createElement: (tag) => {
      const element = createElement(tag);
      element.tagName = tag;
      created.push(element);
      return element;
    },
    documentElement: createElement('root'),
    addEventListener() {},
    querySelectorAll() { return []; },
  };
  const window = { addEventListener() {} };
  const disconnectListeners = [];
  const port = {
    messages: [],
    onMessage: { addListener() {} },
    onDisconnect: { addListener: (listener) => disconnectListeners.push(listener) },
    postMessage(message) { this.messages.push(message); },
    emitDisconnect() {
      for (const listener of disconnectListeners) listener();
    },
  };
  const storageSets = [];
  const chrome = {
    storage: {
      local: { get: async () => options.storage || {}, set: async (value) => { storageSets.push(value); } },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: async () => ({}), connect: () => port },
    tabs: { query: async () => [] },
  };
  class EventShim {
    constructor(type) {
      this.type = type;
    }
  }
  const context = vm.createContext({
    console,
    document,
    window,
    chrome,
    navigator: {},
    setTimeout,
    clearTimeout,
    Date,
    Event: EventShim,
  });
  vm.runInContext(sidebarSource, context);
  return { context, getElement, port, created, storageSets };
}

function showQuestion(context, request = {}) {
  context.connectToChatPort();
  context.setupEventListeners();
  context.handleChatMessage({
    type: 'PERMISSION_REQUEST',
    id: 'q1',
    request: { kind: 'question', question: 'Quelle couleur pour l’écharpe ?', options: ['Rouge', 'Bleu'], ...request },
  });
}

function questionRadios(created) {
  return created.filter((el) => el.tagName === 'input' && el.name === 'questionOption');
}

describe('Sidebar - carte question (ask_user)', () => {
  it('affiche la question, les choix et l’option Autre avec champ libre caché', () => {
    const { context, getElement, created } = loadSidebar();
    showQuestion(context);
    assert.strictEqual(getElement('questionCard').hidden, false);
    assert.strictEqual(getElement('questionText').textContent, 'Quelle couleur pour l’écharpe ?');
    const radios = questionRadios(created);
    assert.deepStrictEqual(radios.map((r) => r.value), ['Rouge', 'Bleu', '__other__']);
    assert.strictEqual(getElement('questionOtherInput').hidden, true);
    assert.strictEqual(getElement('permissionCard').hidden, true);
  });

  it('renvoie le choix sélectionné au service worker', () => {
    const { context, getElement, created, port } = loadSidebar();
    showQuestion(context);
    const bleu = questionRadios(created).find((r) => r.value === 'Bleu');
    bleu.dispatch('change');
    getElement('questionSubmit').dispatch('click');
    const response = port.messages.find((m) => m.type === 'PERMISSION_RESPONSE');
    assert.ok(response, 'PERMISSION_RESPONSE envoyée');
    assert.strictEqual(response.id, 'q1');
    assert.strictEqual(response.approved, true);
    assert.strictEqual(response.answer, 'Bleu');
    assert.strictEqual(getElement('questionCard').hidden, true);
  });

  it('renvoie le texte libre quand « Autre… » est choisi', () => {
    const { context, getElement, created, port } = loadSidebar();
    showQuestion(context);
    const autre = questionRadios(created).find((r) => r.value === '__other__');
    autre.dispatch('change');
    assert.strictEqual(getElement('questionOtherInput').hidden, false);
    getElement('questionOtherInput').value = 'Vert pomme';
    getElement('questionSubmit').dispatch('click');
    const response = port.messages.find((m) => m.type === 'PERMISSION_RESPONSE');
    assert.ok(response, 'PERMISSION_RESPONSE envoyée');
    assert.strictEqual(response.answer, 'Vert pomme');
  });

  it('n’envoie rien tant qu’aucun choix n’est sélectionné', () => {
    const { context, getElement, port } = loadSidebar();
    showQuestion(context);
    getElement('questionSubmit').dispatch('click');
    assert.strictEqual(port.messages.filter((m) => m.type === 'PERMISSION_RESPONSE').length, 0);
    assert.strictEqual(getElement('questionCard').hidden, false);
  });

  it('une demande de permission classique remplace la carte question', () => {
    const { context, getElement } = loadSidebar();
    showQuestion(context);
    context.handleChatMessage({ type: 'PERMISSION_REQUEST', id: 'p1', request: { kind: 'site', hostname: 'github.com' } });
    assert.strictEqual(getElement('questionCard').hidden, true);
    assert.strictEqual(getElement('permissionCard').hidden, false);
  });

  it('hidePermissionCard masque aussi la carte question', () => {
    const { context, getElement } = loadSidebar();
    showQuestion(context);
    context.hidePermissionCard();
    assert.strictEqual(getElement('questionCard').hidden, true);
  });
});
