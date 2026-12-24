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
  const document = {
    getElementById: getElement,
    createElement: () => createElement('created'),
    documentElement: createElement('root'),
    addEventListener() {},
    querySelectorAll() { return []; },
  };
  const window = { addEventListener() {} };
  const disconnectListeners = [];
  const port = {
    onMessage: { addListener() {} },
    onDisconnect: { addListener: (listener) => disconnectListeners.push(listener) },
    postMessage() {},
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
  return { context, getElement, port, storageSets };
}

function bottom(element) {
  return element.scrollHeight - element.clientHeight;
}

describe('Sidebar - retour au dernier message', () => {
  it('replace le fil tout en bas après la réouverture d’une conversation', () => {
    const { context, getElement } = loadSidebar();
    const chat = getElement('chatMessages');
    const container = getElement('chatContainer');
    const button = getElement('scrollToBottomBtn');
    container.hidden = true;
    chat.scrollTop = 0;
    button.hidden = true;

    context.openConversation({ id: 'conversation-1', messages: [] });

    assert.strictEqual(container.hidden, false);
    assert.strictEqual(chat.scrollTop, bottom(chat));
    assert.strictEqual(button.hidden, true);
  });

  it('affiche le bouton en lecture haute et suspend le scroll automatique', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const chat = getElement('chatMessages');
    const button = getElement('scrollToBottomBtn');
    assert.strictEqual(chat.handlers.scroll?.length, 1);

    chat.scrollTop = 0;
    chat.dispatch('scroll');
    assert.strictEqual(button.hidden, false);

    chat.scrollHeight = 1400;
    context.scrollToBottom();
    assert.strictEqual(chat.scrollTop, 0);

    chat.scrollTop = bottom(chat);
    chat.dispatch('scroll');
    assert.strictEqual(button.hidden, true);
    context.scrollToBottom();
    assert.strictEqual(chat.scrollTop, bottom(chat));
  });

  it('ramène tout le fil en bas au clic sur le bouton', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const chat = getElement('chatMessages');
    const button = getElement('scrollToBottomBtn');
    assert.strictEqual(button.handlers.click?.length, 1);

    chat.scrollTop = 0;
    button.hidden = false;
    button.dispatch('click');

    assert.strictEqual(chat.scrollTop, bottom(chat));
    assert.strictEqual(button.hidden, true);
  });

  it('joint l’identifiant de la conversation au message envoyé', async () => {
    const { context } = loadSidebar();
    context.sent = [];
    vm.runInContext(`
      chatPort = { postMessage: (message) => sent.push(message) };
      currentConversationId = 'conversation-A';
      conversationHistory = [{ role: 'user', content: 'Message précédent' }];
      appendMessage = () => {};
      addQuestionActions = () => {};
      resizeInput = () => {};
      enableInput = () => {};
      updateLoadingIndicator = () => {};
      elements.messageInput.value = 'Liste les onglets';
    `, context);

    await context.sendMessage();

    assert.strictEqual(context.sent.length, 1);
    assert.strictEqual(context.sent[0].conversationId, 'conversation-A');
  });
});

describe('Sidebar - chronomètre de réponse', () => {
  function installTimerClock(context, startAt = 1000) {
    const state = { now: startAt, tick: null, cleared: false };
    context.Date = { now: () => state.now };
    context.setInterval = (callback) => { state.tick = callback; return 17; };
    context.clearInterval = (id) => {
      assert.strictEqual(id, 17);
      state.cleared = true;
    };
    return state;
  }

  function createTimerMessage() {
    const content = {
      children: [],
      appendChild(child) { this.children.push(child); },
    };
    return {
      content,
      message: {
        querySelector: (selector) => selector === '.message-content' ? content : null,
      },
    };
  }

  it('utilise un style discret avec des chiffres à largeur fixe', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.response-timer\s*\{[^}]*font-size:\s*11px/s);
    assert.match(css, /\.response-timer\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
  });

  it('formate aussi les réponses de plusieurs minutes ou heures', () => {
    const { context } = loadSidebar();
    assert.strictEqual(typeof context.formatResponseDuration, 'function');
    assert.strictEqual(context.formatResponseDuration(65000), '1 min 05,0 s');
    assert.strictEqual(context.formatResponseDuration(3661000), '1 h 01 min');
  });

  it('affiche le temps écoulé puis masque le chronomètre à la fin', () => {
    const { context } = loadSidebar();
    assert.strictEqual(typeof context.startResponseTimer, 'function');
    assert.strictEqual(typeof context.stopResponseTimer, 'function');

    const clock = installTimerClock(context);
    const { content, message } = createTimerMessage();
    const timer = context.startResponseTimer(message);
    assert.strictEqual(content.children[0].className, 'message-meta');
    assert.strictEqual(timer.className, 'response-timer running');
    assert.strictEqual(timer.textContent, 'En cours : 0,0 s');

    clock.now = 2250;
    clock.tick();
    assert.strictEqual(timer.textContent, 'En cours : 1,3 s');

    clock.now = 4000;
    context.stopResponseTimer();
    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(timer.hidden, true);
    assert.strictEqual(timer.textContent, '');

    context.stopResponseTimer();
    assert.strictEqual(timer.hidden, true);
  });

  it('démarre à l’envoi et s’arrête sur la réponse finale', async () => {
    const { context } = loadSidebar();
    const clock = installTimerClock(context);
    const user = createTimerMessage();
    const assistant = createTimerMessage();
    context.sent = [];
    context.userMessage = user.message;
    context.assistantMessage = assistant.message;
    vm.runInContext(`
      chatPort = { postMessage: (message) => sent.push(message) };
      conversationHistory = [];
      appendMessage = () => {};
      addQuestionActions = () => {};
      resizeInput = () => {};
      enableInput = () => {};
      showPendingReply = () => {};
      clearPendingReply = () => {};
      saveCurrentConversation = async () => {};
      addReplyActions = () => {};
      setConnectionStatus = () => {};
      elements.messageInput.value = 'Liste les onglets';
      elements.chatMessages.querySelector = (selector) => (
        selector.includes('.message.user') ? userMessage : assistantMessage
      );
      elements.chatMessages.querySelectorAll = (selector) => (
        selector === '.message.user' ? [userMessage] : [assistantMessage]
      );
    `, context);

    await context.sendMessage();
    assert.strictEqual(user.content.children.length, 0);
    assert.strictEqual(assistant.content.children.length, 1);
    const timer = assistant.content.children[0].children[0];
    assert.strictEqual(timer.textContent, 'En cours : 0,0 s');

    clock.now = 5000;
    context.handleChatMessage({ type: 'COMPLETE', response: 'Terminé' });
    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(timer.hidden, true);
    assert.strictEqual(timer.textContent, '');
  });

  it('arrête le chronomètre sur une erreur', () => {
    const { context } = loadSidebar();
    const clock = installTimerClock(context);
    const { content, message } = createTimerMessage();
    vm.runInContext(`
      enableInput = () => {};
      clearPendingReply = () => {};
      showErrorMessage = () => {};
    `, context);
    context.startResponseTimer(message);
    const timer = content.children[0].children[0];

    clock.now = 3500;
    context.handleChatMessage({ type: 'ERROR', error: 'Échec' });
    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(timer.hidden, true);
  });

  it('arrête le chronomètre avec le bouton Arrêter', () => {
    const { context, getElement } = loadSidebar();
    const clock = installTimerClock(context);
    const { content, message } = createTimerMessage();
    context.setupEventListeners();
    context.startResponseTimer(message);
    const timer = content.children[0].children[0];

    clock.now = 2800;
    getElement('stopAgentBtn').dispatch('click');
    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(timer.hidden, true);
  });

  it('arrête le chronomètre lors d’une nouvelle conversation', () => {
    const { context, getElement } = loadSidebar();
    const clock = installTimerClock(context);
    const { content, message } = createTimerMessage();
    context.setupEventListeners();
    context.startResponseTimer(message);
    const timer = content.children[0].children[0];

    clock.now = 3200;
    getElement('clearChatBtn').dispatch('click');
    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(timer.hidden, true);
  });

  it('arrête le chronomètre lors de l’ouverture d’une autre conversation', () => {
    const { context } = loadSidebar();
    const clock = installTimerClock(context);
    const { content, message } = createTimerMessage();
    context.startResponseTimer(message);
    const timer = content.children[0].children[0];

    clock.now = 4200;
    context.openConversation({ id: 'conversation-2', messages: [] });
    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(timer.hidden, true);
  });

  it('arrête le chronomètre et réactive la saisie à la déconnexion', () => {
    const { context, getElement, port } = loadSidebar();
    const clock = installTimerClock(context);
    const { message } = createTimerMessage();
    context.connectToChatPort();
    context.startResponseTimer(message);
    vm.runInContext('isWaitingForResponse = true;', context);
    getElement('messageInput').disabled = true;
    getElement('permissionCard').hidden = false;

    clock.now = 5000;
    port.emitDisconnect();

    assert.strictEqual(clock.cleared, true);
    assert.strictEqual(getElement('messageInput').disabled, false);
    assert.strictEqual(getElement('permissionCard').hidden, true);
    assert.strictEqual(vm.runInContext('isWaitingForResponse', context), false);
  });
});

describe('Sidebar - bouton Stop', () => {
  it('reste visible pendant le streaming et se masque seulement à la fin', () => {
    const { context, getElement } = loadSidebar();
    const stop = getElement('stopAgentBtn');
    stop.hidden = false;

    context.clearPendingReply();
    assert.strictEqual(stop.hidden, false);

    context.updateLoadingIndicator(false);
    assert.strictEqual(stop.hidden, true);
  });

  it('préserve les écouteurs en ajoutant les fragments sans reconstruire la bulle', () => {
    assert.match(sidebarSource, /textDiv\.insertAdjacentHTML\('beforeend', formatMessageContent\(content\)\)/);
    assert.doesNotMatch(sidebarSource, /textDiv\.innerHTML \+=/);
  });

  it('conserve une référence stable au bouton après sa destruction dans le fil', () => {
    const { context, getElement } = loadSidebar();
    const loading = getElement('loadingIndicator');
    loading.appendChild = (node) => assert.ok(node, 'le bouton détaché doit être réutilisé');
    const getById = context.document.getElementById;
    context.document.getElementById = (id) => id === 'stopAgentBtn' ? null : getById(id);

    assert.doesNotThrow(() => context.updateLoadingIndicator(false));
  });

  it('réactive la saisie lors d’une nouvelle conversation', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    vm.runInContext('isWaitingForResponse = true;', context);
    getElement('messageInput').disabled = true;

    getElement('clearChatBtn').dispatch('click');
    assert.strictEqual(vm.runInContext('isWaitingForResponse', context), false);
    assert.strictEqual(getElement('messageInput').disabled, false);
  });

  it('ferme la demande de permission au clic sur Stop', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    context.showPermissionRequest('permission-1', {
      kind: 'action',
      reason: 'Confirmation requise',
      summary: 'Commander',
    });
    assert.strictEqual(getElement('permissionCard').hidden, false);

    getElement('stopAgentBtn').dispatch('click');

    assert.strictEqual(getElement('permissionCard').hidden, true);
  });
});

describe('Sidebar - chat pixel', () => {
  function createCatMessage() {
    const classes = new Set();
    const content = {
      children: [],
      appendChild(child) {
        if (child.parentElement) {
          const siblings = child.parentElement.children;
          const index = siblings.indexOf(child);
          if (index >= 0) siblings.splice(index, 1);
        }
        child.parentElement = this;
        this.children.push(child);
      },
    };
    const text = {
      children: [],
      appendChild(child) {
        if (child.parentElement) {
          const siblings = child.parentElement.children;
          const index = siblings.indexOf(child);
          if (index >= 0) siblings.splice(index, 1);
        }
        child.parentElement = this;
        this.children.push(child);
      },
    };
    return {
      content,
      text,
      message: {
        classList: {
          add: (...names) => names.forEach((name) => classes.add(name)),
          remove: (...names) => names.forEach((name) => classes.delete(name)),
          contains: (name) => classes.has(name),
        },
        querySelector: (selector) => {
          if (selector === '.message-content') return content;
          if (selector === '.message-text') return text;
          return null;
        },
      },
    };
  }

  it('perche le même chat sur la case de saisie, le fait marcher puis dormir', () => {
    const { context, getElement } = loadSidebar();
    assert.strictEqual(typeof context.hostPixelCatOnInput, 'function');
    assert.strictEqual(typeof context.updatePixelCatState, 'function');
    assert.strictEqual(typeof context.sleepPixelCat, 'function');

    const cat = context.hostPixelCatOnInput();
    const container = getElement('inputContainer');
    assert.ok(container.children.includes(cat), 'le chat doit être dans le conteneur de saisie');
    assert.strictEqual(cat.hidden, false);

    vm.runInContext('isWaitingForResponse = true', context);
    context.updatePixelCatState();
    assert.match(cat.className, /^pixel-cat walking/);
    assert.match(cat.innerHTML, /pixel-cat-svg/);
    assert.match(cat.innerHTML, /data-eyes="open"/);

    vm.runInContext('isWaitingForResponse = false', context);
    context.updatePixelCatState();
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
    assert.match(cat.innerHTML, /data-eyes="closed"/);

    context.updatePixelCatState();
    assert.strictEqual(container.children.filter((c) => c === cat).length, 1, 'pas de duplication du chat');
  });

  it('fait marcher le chat sur la case pendant l’attente puis le couche à la fin', () => {
    const { context, getElement } = loadSidebar();
    const assistant = createCatMessage();
    context.assistant = assistant.message;
    vm.runInContext(`
      appendMessage = () => {};
      scrollToBottom = () => {};
      elements.chatMessages.querySelector = () => assistant;
      elements.chatMessages.querySelectorAll = () => [assistant];
      isWaitingForResponse = true;
    `, context);

    context.showPendingReply();
    const container = getElement('inputContainer');
    const cat = container.children.find((c) => String(c.className).startsWith('pixel-cat'));
    assert.ok(cat, 'le chat doit être sur la case de saisie pendant l’attente');
    assert.match(cat.className, /^pixel-cat walking/);
    assert.strictEqual(
      assistant.text.children.some((c) => String(c.className).startsWith('pixel-cat')),
      false,
      'le chat ne perchera plus sur la bulle'
    );

    vm.runInContext('isWaitingForResponse = false', context);
    context.updateLoadingIndicator(false);
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
  });

  it('dessine la bulle Vibe et prévoit le mouvement réduit', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.message\.assistant \.message-text\s*\{[^}]*background:\s*var\(--bg-secondary\)/s);
    assert.match(css, /\.message\.assistant \.message-text\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /@keyframes cat-legs-a/);
    assert.match(css, /@keyframes cat-legs-b/);
    assert.match(css, /@keyframes cat-tail-wag-side/);
    assert.match(css, /\.pixel-cat\.walking \.leg-fl[^{]*\{[^}]*animation:/s);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.pixel-cat/);
  });

  it('utilise la couleur du thème pour les parties sombres du chat', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    const svg = sidebarSource.match(/const PIXEL_CAT_WALK_SVG = `([\s\S]*?)`;/)?.[1] || '';
    assert.doesNotMatch(svg, /#17171E/i);
    assert.match(svg, /fill="currentColor"/);
    assert.match(css, /\.pixel-cat-svg\s*\{[^}]*color:\s*var\(--text-primary\)/s);
  });

  it('désactive aussi le spinner de la bulle pending en mouvement réduit', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    assert.match(reduced, /\.message\.pending \.message-avatar img\s*\{[^}]*animation:\s*none/s);
  });
});

describe('Sidebar - réponse arrêtée', () => {
  function completeStopped(displayed, { followedByDiv = false } = {}) {
    const { context } = loadSidebar();
    const inserted = [];
    const text = {
      innerText: displayed,
      textContent: displayed,
      insertAdjacentHTML(position, html) {
        inserted.push({ position, html });
        this.innerText += `${displayed ? '\n' : ''}Arrêté.`;
        this.textContent = this.innerText;
      },
    };
    const assistant = {
      querySelector: (selector) => selector === '.message-text' ? text : null,
    };
    context.assistant = assistant;
    context.followedByDiv = followedByDiv;
    context.saved = null;
    vm.runInContext(`
      conversationHistory = [{ role: 'user', content: 'Question' }];
      elements.chatMessages.querySelector = (selector) => (
        !followedByDiv && selector.includes('.message.assistant') ? assistant : null
      );
      elements.chatMessages.querySelectorAll = (selector) => (
        selector === '.message.assistant' ? [assistant] : []
      );
      saveCurrentConversation = async () => {
        saved = JSON.parse(JSON.stringify(conversationHistory));
      };
      addReplyActions = () => {};
      setConnectionStatus = () => {};
    `, context);

    context.handleChatMessage({ type: 'COMPLETE', response: 'Arrêté.' });
    return { context, inserted };
  }

  it('ajoute Arrêté après un fragment et persiste le texte réellement affiché', () => {
    const { context, inserted } = completeStopped('Fragment');
    assert.strictEqual(inserted.length, 1);
    assert.strictEqual(inserted[0].position, 'beforeend');
    assert.match(inserted[0].html, /Arrêté\./);
    assert.strictEqual(context.saved.at(-1).content, 'Fragment\nArrêté.');
  });

  it('affiche Arrêté dans une bulle qui n’a pas encore reçu de fragment', () => {
    const { context, inserted } = completeStopped('');
    assert.strictEqual(inserted.length, 1);
    assert.doesNotMatch(inserted[0].html, /<br>/);
    assert.match(inserted[0].html, /Arrêté\./);
    assert.strictEqual(context.saved.at(-1).content, 'Arrêté.');
  });

  it('retrouve la bulle et conserve le fragment quand un autre div suit la réponse', () => {
    const { context, inserted } = completeStopped('Fragment', { followedByDiv: true });
    assert.strictEqual(inserted.length, 1);
    assert.match(inserted[0].html, /Arrêté\./);
    assert.strictEqual(context.saved.at(-1).content, 'Fragment\nArrêté.');
  });
});

describe('Sidebar - chat noir sur la case de saisie', () => {
  function findPixelCat(getElement) {
    const container = getElement('inputContainer');
    return container.children.find((c) => String(c.className).startsWith('pixel-cat'));
  }

  it('installe le chat noir endormi sur la case dès l’initialisation', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const cat = findPixelCat(getElement);
    assert.ok(cat, 'le chat noir doit être créé dans le conteneur de saisie');
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
    assert.match(cat.innerHTML, /data-eyes="closed"/);
  });

  it('marche quand l’agent travaille et se rendort à la fin', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const cat = findPixelCat(getElement);

    vm.runInContext('isWaitingForResponse = true', context);
    context.updatePixelCatState();
    assert.match(cat.className, /^pixel-cat walking/);
    assert.match(cat.innerHTML, /data-eyes="open"/);

    vm.runInContext('isWaitingForResponse = false', context);
    context.updatePixelCatState();
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
    assert.match(cat.innerHTML, /data-eyes="closed"/);
  });

  it('dessine le chat noir perché à droite de la case, sans chat blanc', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.chat-input-container\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /\.chat-input-container\s*\{[^}]*border-top:\s*none/s);
    assert.match(css, /\.input-wrapper\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /\.pixel-cat\s*\{[^}]*position:\s*absolute/s);
    assert.match(css, /\.pixel-cat\s*\{[^}]*top:\s*-\d+px/s, 'chat perché au-dessus du bord');
    assert.match(css, /\.pixel-cat\s*\{[^}]*left:\s*calc/s, 'chat posé au coin droit via left');
    assert.match(css, /\.response-timer\[hidden\]\s*\{[^}]*display:\s*none/s);
    assert.doesNotMatch(css, /\.input-cat/, 'plus aucun style du chat blanc');
    assert.doesNotMatch(css, /cat-host/, 'plus de classe cat-host sur les bulles');
    assert.doesNotMatch(sidebarSource, /cat-sitting-white/, 'plus aucune référence au chat blanc');
    assert.doesNotMatch(sidebarSource, /input-cat/, 'plus aucun code du chat blanc');
  });
});

describe('Sidebar - chat noir : patrouille, décor et tête levée', () => {
  function findCat(getElement) {
    const container = getElement('inputContainer');
    return container.children.find((c) => String(c.className).startsWith('pixel-cat'));
  }

  function findScenery(getElement) {
    const container = getElement('inputContainer');
    return container.children.find((c) => String(c.className).startsWith('cat-scenery'));
  }

  it('lève la tête pendant la frappe puis se rendort au repos', async () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    vm.runInContext('catIdleMs = 30', context);
    const input = getElement('messageInput');
    input.value = 'Bonjour';
    input.dispatch('input');
    const cat = findCat(getElement);
    assert.strictEqual(cat.className, 'pixel-cat attentive');
    assert.match(cat.innerHTML, /data-head="up"/);
    assert.match(cat.innerHTML, /data-eyes="open"/);

    input.value = '';
    input.dispatch('input');
    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
  });

  it('se rendort immédiatement au blur', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const input = getElement('messageInput');
    input.value = 'Bonjour';
    input.dispatch('input');
    const cat = findCat(getElement);
    assert.strictEqual(cat.className, 'pixel-cat attentive');
    input.dispatch('blur');
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
  });

  it('reste attentif tant que le champ contient du texte', async () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    vm.runInContext('catIdleMs = 30', context);
    const input = getElement('messageInput');
    input.value = 'Bonjour';
    input.dispatch('input');
    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.strictEqual(findCat(getElement).className, 'pixel-cat attentive');
  });

  it('patrouille avec un décor tiré au sort pendant le travail, puis range tout à la fin', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    vm.runInContext('Math.random = () => 0.99', context);
    vm.runInContext('isWaitingForResponse = true', context);
    context.updatePixelCatState();
    const cat = findCat(getElement);
    assert.match(cat.className, /^pixel-cat walking/);
    const scenery = findScenery(getElement);
    assert.ok(scenery, 'le décor doit être créé');
    assert.strictEqual(scenery.hidden, false);
    assert.match(scenery.innerHTML, /scenery-flowers/, 'variante tirée au sort (0.99 → flowers)');

    vm.runInContext('isWaitingForResponse = false', context);
    context.updatePixelCatState();
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
    assert.strictEqual(scenery.hidden, true, 'décor rangé à la fin');
  });

  it('ignore la frappe pendant que l’agent travaille', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    vm.runInContext('isWaitingForResponse = true', context);
    context.updatePixelCatState();
    getElement('messageInput').dispatch('input');
    assert.match(findCat(getElement).className, /^pixel-cat walking/);
  });

  it('tire une activité au sort à chaque mission, avec accessoire si prévu', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    // 0.45 → index 4 → « souris » (activité avec accessoire).
    vm.runInContext('Math.random = () => 0.45', context);
    vm.runInContext('isWaitingForResponse = true', context);
    context.updatePixelCatState();
    const cat = findCat(getElement);
    assert.match(cat.className, /act-souris/);
    const prop = cat.children.find((c) => String(c.className).startsWith('cat-prop'));
    assert.ok(prop, 'accessoire souris présent');
    assert.match(prop.className, /prop-souris/);
    assert.match(prop.innerHTML, /cat-prop-svg/);

    // Nouvelle mission : activité re-tirée, ancien accessoire retiré.
    vm.runInContext('isWaitingForResponse = false', context);
    context.updatePixelCatState();
    vm.runInContext('Math.random = () => 0.05', context); // index 0 → « marche »
    vm.runInContext('isWaitingForResponse = true', context);
    context.updatePixelCatState();
    assert.match(cat.className, /act-marche/);
    assert.doesNotMatch(cat.className, /act-souris/);
    assert.strictEqual(
      cat.children.some((c) => String(c.className).startsWith('cat-prop')),
      false,
      'accessoire de la mission précédente retiré'
    );
  });

  it('dessine la patrouille, le décor et le mouvement réduit', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /@keyframes cat-patrol\s*\{\s*0%\s*\{[^}]*calc\(100% - 54px\)/s, 'patrouille qui part du coin droit');
    assert.match(css, /@keyframes scenery-pass/);
    assert.match(css, /\.cat-scenery\s*\{[^}]*overflow:\s*hidden/s);
    assert.match(css, /\.pixel-cat\s*\{[^}]*left:\s*calc/s, 'position de repos au coin droit via left');
    assert.match(css, /\.pixel-cat\.walking\.act-course/, 'activité course');
    assert.match(css, /\.pixel-cat\.walking\.act-creuse/, 'activité creuse');
    assert.match(css, /\.prop-souris/, 'accessoire souris');
    assert.match(css, /\.pixel-cat\.returning\s*\{[^}]*transition:/s, 'retour en douceur');
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    assert.match(reduced, /\.pixel-cat\.walking\s*\{[^}]*animation:\s*none/s);
    assert.match(reduced, /\.scenery-item\s*\{[^}]*animation:\s*none/s);
  });
});

describe('Sidebar - rendu markdown', () => {
  it('convertit le gras et l’italique', () => {
    const { context } = loadSidebar();
    const html = context.applyMarkdown('**Gras** et *italique*');
    assert.match(html, /<strong>Gras<\/strong>/);
    assert.match(html, /<em>italique<\/em>/);
  });

  it('convertit un tableau markdown en tableau HTML', () => {
    const { context } = loadSidebar();
    const html = context.applyMarkdown('| Site | Prix |\n| --- | --- |\n| A | 10 € |\n| B | 20 € |');
    assert.match(html, /<table class="md-table">/);
    assert.match(html, /<th>Site<\/th>/);
    assert.match(html, /<th>Prix<\/th>/);
    assert.match(html, /<td>A<\/td>/);
    assert.match(html, /<td>10 €<\/td>/);
    assert.match(html, /<td>20 €<\/td>/);
  });

  it('garde le gras dans les cellules du tableau', () => {
    const { context } = loadSidebar();
    const html = context.applyMarkdown('| Site |\n| --- |\n| **123neus.fr** |');
    assert.match(html, /<td><strong>123neus\.fr<\/strong><\/td>/);
  });

  it('ne touche pas au code en ligne', () => {
    const { context } = loadSidebar();
    const html = context.applyMarkdown('Utilise `**pas gras**` ici');
    assert.match(html, /<code>\*\*pas gras\*\*<\/code>/);
    assert.doesNotMatch(html, /<strong>/);
  });

  it('transforme les sauts de ligne en <br>', () => {
    const { context } = loadSidebar();
    assert.match(context.applyMarkdown('Bonjour\nmonde'), /Bonjour<br>monde/);
  });

  it('re-rend le message complet accumulé à la fin du streaming', () => {
    assert.match(sidebarSource, /pendingRawText \+= chunk/);
    assert.match(sidebarSource, /textDiv\.innerHTML = formatMessageContent\(raw\)/);
    assert.match(sidebarSource, /agent-plan'\)\?\.outerHTML/, 'la checklist du plan est préservée');
  });

  it('dessine les tableaux markdown dans la bulle', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.md-table\s*\{[^}]*border-collapse:\s*collapse/s);
    assert.match(css, /\.md-table th[^{]*\{/);
    assert.match(css, /\.md-table td[^{]*\{/);
  });
});

describe('Sidebar - menus mode et modèle', () => {
  function findMenu(getElement, cls) {
    const container = getElement('inputContainer');
    return container.children.find((c) => String(c.className).includes(cls));
  }
  function findItem(menu, value) {
    return menu.children.find((c) => c.value === value);
  }
  function pillPart(btn, cls) {
    return btn.children.find((c) => String(c.className).includes(cls));
  }

  it('ouvre le menu mode au clic, sélectionne Question et mémorise', () => {
    const { context, getElement, storageSets } = loadSidebar();
    context.setupEventListeners();
    const modeBtn = getElement('modeBtn');
    const modeMenu = findMenu(getElement, 'tool-menu-mode');
    const modelMenu = findMenu(getElement, 'tool-menu-model');
    assert.ok(modeMenu && modelMenu, 'les deux menus doivent être créés');
    assert.strictEqual(modeMenu.hidden, true);
    assert.strictEqual(modelMenu.hidden, true);

    modeBtn.dispatch('click');
    assert.strictEqual(modeMenu.hidden, false, 'menu mode ouvert');
    assert.strictEqual(modelMenu.hidden, true);

    modeBtn.dispatch('click');
    assert.strictEqual(modeMenu.hidden, true, 'second clic referme le menu');

    modeBtn.dispatch('click');
    const question = findItem(modeMenu, 'question');
    assert.ok(question, 'item Question présent');
    question.dispatch('click');
    assert.strictEqual(getElement('modeSelect').value, 'question');
    assert.strictEqual(modeMenu.hidden, true, 'menu refermé après sélection');
    assert.match(modeBtn.title, /Question/);
    assert.ok(storageSets.some((s) => s.chatMode === 'question'), 'mode persisté');
  });

  it('ouvre le menu modèle (ferme l’autre), sélectionne Large et met à jour la pilule', () => {
    const { context, getElement, storageSets } = loadSidebar();
    context.setupEventListeners();
    const modeBtn = getElement('modeBtn');
    const modelBtn = getElement('modelBtn');
    const modeMenu = findMenu(getElement, 'tool-menu-mode');
    const modelMenu = findMenu(getElement, 'tool-menu-model');

    modeBtn.dispatch('click');
    assert.strictEqual(modeMenu.hidden, false);
    modelBtn.dispatch('click');
    assert.strictEqual(modelMenu.hidden, false, 'menu modèle ouvert');
    assert.strictEqual(modeMenu.hidden, true, 'un seul menu ouvert à la fois');

    const large = findItem(modelMenu, 'mistral-large-latest');
    assert.ok(large, 'item Mistral Large présent');
    large.dispatch('click');
    assert.strictEqual(getElement('modelSelect').value, 'mistral-large-latest');
    assert.strictEqual(modelMenu.hidden, true);
    assert.strictEqual(pillPart(modelBtn, 'model-btn-label').textContent, 'Mistral Large');
    assert.match(pillPart(modelBtn, 'model-btn-icon').src, /icon-model-large\.svg/);
    assert.match(modelBtn.title, /Mistral Large/);
    assert.ok(storageSets.some((s) => s.model === 'mistral-large-latest'), 'modèle persisté');
  });

  it('affiche les icônes officielles des trois modèles dans le menu', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const modelMenu = findMenu(getElement, 'tool-menu-model');
    const icons = modelMenu.children.map((item) => {
      const icon = item.children.find((c) => String(c.className).includes('tool-menu-icon'));
      const img = icon && icon.children.find((c) => String(c.tagName) === 'IMG' || c.src);
      return img ? img.src : (icon ? icon.innerHTML : '');
    });
    assert.ok(icons.some((s) => /icon-model-medium\.svg/.test(s)), 'icône Medium officielle');
    assert.ok(icons.some((s) => /icon-model-small\.svg/.test(s)), 'icône Small officielle');
    assert.ok(icons.some((s) => /icon-model-large\.svg/.test(s)), 'icône Large officielle');
  });

  it('restaure mode et modèle depuis le stockage et synchronise les boutons', async () => {
    const { context, getElement } = loadSidebar({ storage: { chatMode: 'question', model: 'mistral-small-latest' } });
    context.setupEventListeners();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(getElement('modeSelect').value, 'question');
    assert.strictEqual(getElement('modelSelect').value, 'mistral-small-latest');
    assert.match(getElement('modeBtn').title, /Question/);
    assert.strictEqual(pillPart(getElement('modelBtn'), 'model-btn-label').textContent, 'Mistral Small');
    assert.match(pillPart(getElement('modelBtn'), 'model-btn-icon').src, /icon-model-small\.svg/);
  });

  it('referme les menus via closeToolMenus', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    getElement('modeBtn').dispatch('click');
    const modeMenu = findMenu(getElement, 'tool-menu-mode');
    assert.strictEqual(modeMenu.hidden, false);
    context.closeToolMenus();
    assert.strictEqual(modeMenu.hidden, true);
  });

  it('prévoit les styles des menus, de la pilule et le correctif de débordement', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.input-tools\s*\{[^}]*min-width:\s*0/s, 'correctif débordement du bouton +');
    assert.match(css, /\.model-btn\s*\{/, 'style de la pilule modèle');
    assert.match(css, /\.tool-menu\s*\{[^}]*position:\s*absolute/s, 'menu en superposition');
    assert.match(css, /\.tool-menu\[hidden\]\s*\{[^}]*display:\s*none/s);
    const html = readFileSync(new URL('../src/sidebar/sidebar.html', import.meta.url), 'utf8');
    assert.match(html, /id="modeBtn"/);
    assert.match(html, /id="modelBtn"/);
    assert.match(html, /id="modeSelect"[^>]*hidden/, 'select mode conservé mais masqué');
    assert.match(html, /id="modelSelect"[^>]*hidden/, 'select modèle conservé mais masqué');
  });
});

describe('Sidebar - indicateur de connexion validé', () => {
  function installStatusDom(getElement) {
    const status = getElement('connectionStatus');
    const dot = createElement('dot');
    dot.className = 'status-dot';
    const label = createElement('label');
    label.className = 'status-text';
    status.querySelector = (selector) => (
      selector === '.status-dot' ? dot : selector === '.status-text' ? label : null
    );
    return { status, dot, label };
  }

  function mockConnectionResponse(context, handler) {
    vm.runInContext(`
      chrome.runtime.sendMessage = async (message) => {
        if (message.type === 'GET_SETTINGS') return { settings: { apiKey: 'cle-test-1234' } };
        if (message.type === 'CHECK_CONNECTION') return (${handler})(message);
        return {};
      };
    `, context);
  }

  it('affiche « Connecté · N modèles » avec infobulle quand la clé est valide', async () => {
    const { context, getElement } = loadSidebar();
    const { status, dot, label } = installStatusDom(getElement);
    mockConnectionResponse(context, '() => ({ status: "ok", count: 24, models: [] })');

    await context.updateConnectionStatus();

    assert.strictEqual(label.textContent, 'Connecté · 24 modèles');
    assert.strictEqual(dot.classList.contains('disconnected'), false);
    assert.strictEqual(dot.classList.contains('error'), false);
    assert.match(status.title, /•••• 1234/, 'infobulle avec la clé masquée');
  });

  it('affiche « Clé invalide » en rouge quand Mistral refuse la clé', async () => {
    const { context, getElement } = loadSidebar();
    const { dot, label } = installStatusDom(getElement);
    mockConnectionResponse(context, '() => ({ status: "invalid", httpStatus: 401 })');

    await context.updateConnectionStatus();

    assert.strictEqual(label.textContent, 'Clé invalide');
    assert.strictEqual(dot.classList.contains('error'), true);
  });

  it('affiche « Non configuré » sans clé, avec le formulaire de saisie visible', async () => {
    const { context, getElement } = loadSidebar();
    const { dot, label } = installStatusDom(getElement);
    vm.runInContext(`
      chrome.runtime.sendMessage = async (message) => {
        if (message.type === 'GET_SETTINGS') return { settings: {} };
        return {};
      };
    `, context);

    await context.updateConnectionStatus();

    assert.strictEqual(label.textContent, 'Non configuré');
    assert.strictEqual(dot.classList.contains('disconnected'), true);
    assert.strictEqual(getElement('apiKeySetup').hidden, false);
    assert.strictEqual(getElement('inputContainer').hidden, true);
  });

  it('affiche « Vérification impossible » sans bloquer sur une erreur réseau', async () => {
    const { context, getElement } = loadSidebar();
    const { label } = installStatusDom(getElement);
    mockConnectionResponse(context, '() => ({ status: "error", error: "réseau coupé" })');

    await context.updateConnectionStatus();

    assert.strictEqual(label.textContent, 'Vérification impossible');
    assert.strictEqual(getElement('inputContainer').hidden, false, 'la saisie reste utilisable');
  });
});

describe('Sidebar - plan numéroté de l’agent', () => {
  function fakeAssistantMessage(getElement) {
    const chat = getElement('chatMessages');
    const msg = createElement('msg');
    msg.className = 'message assistant';
    const textDiv = createElement('text');
    textDiv.className = 'message-text';
    msg.querySelector = (selector) => (selector === '.message-text' ? textDiv : null);
    chat.querySelectorAll = (selector) => (selector === '.message.assistant' ? [msg] : []);
    return { msg, textDiv };
  }

  function planSteps(textDiv) {
    const plan = textDiv.children.find((c) => String(c.className).includes('agent-plan'));
    const list = plan && plan.children.find((c) => String(c.className).includes('agent-plan-list'));
    return list ? list.children : [];
  }

  it('affiche le plan en checklist dans la bulle en attente', () => {
    const { context, getElement } = loadSidebar();
    const { textDiv } = fakeAssistantMessage(getElement);

    context.handleChatMessage({ type: 'PLAN', items: ['Ouvrir le site A', 'Lire le texte'] });

    const steps = planSteps(textDiv);
    assert.strictEqual(steps.length, 2, 'deux étapes affichées');
    assert.strictEqual(steps[0].textContent, 'Ouvrir le site A');
    assert.strictEqual(steps[1].textContent, 'Lire le texte');
    assert.strictEqual(steps[0].classList.contains('done'), false, 'aucune étape cochée au départ');
  });

  it('coche les étapes au fur et à mesure des PLAN_STEP', () => {
    const { context, getElement } = loadSidebar();
    const { textDiv } = fakeAssistantMessage(getElement);
    context.handleChatMessage({ type: 'PLAN', items: ['Étape A', 'Étape B', 'Étape C'] });
    const steps = planSteps(textDiv);

    context.handleChatMessage({ type: 'PLAN_STEP', index: 1 });
    assert.strictEqual(steps[0].classList.contains('done'), true);
    assert.strictEqual(steps[1].classList.contains('done'), false);

    context.handleChatMessage({ type: 'PLAN_STEP', index: 3 });
    assert.strictEqual(steps[2].classList.contains('done'), true);
    assert.strictEqual(steps[1].classList.contains('done'), false);
  });

  it('ignore PLAN_STEP hors limites et PLAN sans bulle sans planter', () => {
    const { context, getElement } = loadSidebar();
    // Aucun message assistant : ne doit pas lever d’erreur
    context.handleChatMessage({ type: 'PLAN', items: ['A', 'B'] });
    context.handleChatMessage({ type: 'PLAN_STEP', index: 99 });

    const { textDiv } = fakeAssistantMessage(getElement);
    context.handleChatMessage({ type: 'PLAN', items: ['A', 'B'] });
    context.handleChatMessage({ type: 'PLAN_STEP', index: 99 });

    const steps = planSteps(textDiv);
    assert.strictEqual(steps.length, 2);
    assert.strictEqual(steps[0].classList.contains('done'), false, 'index hors limites ignoré');
  });
});

describe('Sidebar - contexte de page automatique', () => {
  function setupSend(context) {
    context.sent = [];
    vm.runInContext(`
      chatPort = { postMessage: (message) => sent.push(message) };
      appendMessage = () => {};
      addQuestionActions = () => {};
      resizeInput = () => {};
      enableInput = () => {};
      updateLoadingIndicator = () => {};
      startResponseTimer = () => {};
      elements.messageInput.value = 'Résume cette page';
    `, context);
  }

  it('joint le contexte de la fenêtre active à chaque envoi, sans bouton', async () => {
    const { context } = loadSidebar();
    vm.runInContext(`
      chrome.tabs.query = async () => [{ id: 7 }];
      chrome.runtime.sendMessage = async (message) => {
        if (message.type === 'GET_PAGE_CONTEXT') {
          return { success: true, context: { title: 'Page test', url: 'https://ex.fr', text: 'Texte de la page', selection: '' } };
        }
        return {};
      };
    `, context);
    setupSend(context);

    await context.sendMessage();

    assert.strictEqual(context.sent.length, 1);
    assert.strictEqual(context.sent[0].type, 'MESSAGE');
    assert.strictEqual(context.sent[0].context.title, 'Page test');
    assert.strictEqual(context.sent[0].context.text, 'Texte de la page');
  });

  it('interroge l’onglet actif à chaque envoi (pas un onglet périmé)', async () => {
    const { context } = loadSidebar();
    vm.runInContext(`
      globalThis.__queries = 0;
      chrome.tabs.query = async () => { globalThis.__queries += 1; return [{ id: 7 }]; };
      chrome.runtime.sendMessage = async () => ({ success: true, context: { title: 'P', url: 'u', text: 'T' } });
    `, context);
    setupSend(context);

    await context.sendMessage();
    vm.runInContext(`isWaitingForResponse = false; elements.messageInput.value = 'Autre question';`, context);
    await context.sendMessage();

    assert.strictEqual(context.__queries, 2, 'un query par envoi');
  });

  it('envoie sans contexte quand la page est illisible (site sensible, chrome://)', async () => {
    const { context } = loadSidebar();
    vm.runInContext(`
      chrome.tabs.query = async () => [{ id: 7 }];
      chrome.runtime.sendMessage = async () => ({ error: 'Site sensible - lecture désactivée' });
    `, context);
    setupSend(context);

    await context.sendMessage();

    assert.strictEqual(context.sent.length, 1);
    assert.strictEqual(context.sent[0].context, null);
  });

  it('envoie sans contexte quand aucun onglet actif', async () => {
    const { context } = loadSidebar();
    vm.runInContext(`chrome.tabs.query = async () => [];`, context);
    setupSend(context);

    await context.sendMessage();

    assert.strictEqual(context.sent.length, 1);
    assert.strictEqual(context.sent[0].context, null);
  });

  it('le bouton manuel de contexte est supprimé (contexte automatique)', () => {
    const html = readFileSync(new URL('../src/sidebar/sidebar.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /usePageBtn/, 'bouton retiré du HTML');
    assert.doesNotMatch(sidebarSource, /usePageContext/, 'fonction manuelle retirée');
    assert.doesNotMatch(sidebarSource, /context-indicator/, 'indicateur manuel retiré');
  });
});
