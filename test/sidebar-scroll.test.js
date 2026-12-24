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
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(type, handler) {
      (handlers[type] ||= []).push(handler);
    },
    dispatch(type) {
      for (const handler of handlers[type] || []) handler({ type, preventDefault() {} });
    },
    setAttribute() {},
    removeAttribute() {},
    children: [],
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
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

function loadSidebar() {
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
  const chrome = {
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: async () => ({}), connect: () => port },
    tabs: { query: async () => [] },
  };
  const context = vm.createContext({
    console,
    document,
    window,
    chrome,
    navigator: {},
    setTimeout,
    clearTimeout,
    Date,
  });
  vm.runInContext(sidebarSource, context);
  return { context, getElement, port };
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

  it('déplace le même chat, le fait dormir puis le masque', () => {
    const { context } = loadSidebar();
    assert.strictEqual(typeof context.movePixelCat, 'function');
    assert.strictEqual(typeof context.sleepPixelCat, 'function');
    assert.strictEqual(typeof context.hidePixelCat, 'function');
    const first = createCatMessage();
    const second = createCatMessage();

    const cat = context.movePixelCat(first.message);
    assert.strictEqual(cat.className, 'pixel-cat walking');
    assert.match(cat.innerHTML, /pixel-cat-svg/);
    assert.match(cat.innerHTML, /cat-z/);
    assert.match(cat.innerHTML, /data-eyes="open"/);
    assert.strictEqual(first.message.classList.contains('cat-host'), true);

    context.sleepPixelCat();
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
    assert.match(cat.innerHTML, /data-eyes="closed"/);

    const moved = context.movePixelCat(second.message);
    assert.strictEqual(moved, cat);
    assert.strictEqual(cat.className, 'pixel-cat walking');
    assert.match(cat.innerHTML, /data-eyes="open"/);
    assert.strictEqual(first.text.children.length, 0);
    assert.strictEqual(second.text.children.length, 1);
    assert.strictEqual(first.message.classList.contains('cat-host'), false);
    assert.strictEqual(second.message.classList.contains('cat-host'), true);

    context.hidePixelCat();
    assert.strictEqual(cat.hidden, true);
  });

  it('accroche le chat à la bulle pendant l’attente puis le couche à la fin', () => {
    const { context } = loadSidebar();
    const assistant = createCatMessage();
    context.assistant = assistant.message;
    vm.runInContext(`
      appendMessage = () => {};
      scrollToBottom = () => {};
      elements.chatMessages.querySelector = () => assistant;
      elements.chatMessages.querySelectorAll = () => [assistant];
    `, context);

    context.showPendingReply();
    const cat = assistant.text.children.find((child) => child.className === 'pixel-cat walking');
    assert.ok(cat, 'le chat doit être accroché à la bulle pendant l’attente');

    context.updateLoadingIndicator(false);
    assert.strictEqual(cat.className, 'pixel-cat sleeping');
  });

  it('dessine la bulle Vibe et prévoit le mouvement réduit', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.message\.assistant \.message-text\s*\{[^}]*background:\s*var\(--bg-secondary\)/s);
    assert.match(css, /\.message\.assistant \.message-text\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /@keyframes cat-paw-tap/);
    assert.match(css, /@keyframes cat-tail-wag/);
    assert.match(css, /\.pixel-cat\.walking \.cat-paw\s*\{[^}]*animation:/s);
    assert.match(css, /\.pixel-cat\.walking \.cat-tail\s*\{[^}]*animation:/s);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.pixel-cat/);
  });

  it('utilise la couleur du thème pour les parties sombres du chat', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    const svg = sidebarSource.match(/const PIXEL_CAT_SVG = `([\s\S]*?)`;/)?.[1] || '';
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

describe('Sidebar - chat de la zone de saisie', () => {
  function findInputCat(getElement) {
    const container = getElement('inputContainer');
    return container.children.find((c) => String(c.className).startsWith('input-cat'));
  }

  it('crée le chat endormi dans la zone de saisie, éveillé au focus puis rendormi au blur', () => {
    const { context, getElement } = loadSidebar();
    context.setupEventListeners();
    const cat = findInputCat(getElement);
    assert.ok(cat, 'le chat de saisie doit être créé dans le conteneur de saisie');
    assert.strictEqual(cat.className, 'input-cat asleep');
    assert.match(cat.innerHTML, /data-eyes="closed"/);

    getElement('messageInput').dispatch('focus');
    assert.strictEqual(cat.className, 'input-cat awake');
    assert.match(cat.innerHTML, /data-eyes="open"/);

    getElement('messageInput').dispatch('input');
    assert.strictEqual(cat.className, 'input-cat awake');

    getElement('messageInput').dispatch('blur');
    assert.strictEqual(cat.className, 'input-cat asleep');
    assert.match(cat.innerHTML, /data-eyes="closed"/);
  });

  it('dessine le chat de saisie posé sur l’encadré, sans barre de séparation', () => {
    const css = readFileSync(new URL('../src/sidebar/sidebar.css', import.meta.url), 'utf8');
    assert.match(css, /\.chat-input-container\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /\.chat-input-container\s*\{[^}]*border-top:\s*none/s);
    assert.match(css, /\.input-wrapper\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /\.input-cat\s*\{[^}]*position:\s*absolute/s);
    assert.match(css, /\.response-timer\[hidden\]\s*\{[^}]*display:\s*none/s);
  });
});
