/**
 * Vibe Browser - Sidebar JavaScript
 * Gère l'interface du panneau latéral de chat
 */

// ============================================
// État
// ============================================

let chatPort = null;
let conversationHistory = [];
let isWaitingForResponse = false;
let currentTabId = null;
let currentContext = null;
let currentConversationId = null;
// Documents de contexte joints aux messages : { name, text }
let contextDocs = [];
const MAX_DOC_CHARS = 20000;

function renderContextChips() {
  elements.contextChips.hidden = contextDocs.length === 0;
  elements.contextChips.innerHTML = '';
  contextDocs.forEach((doc, i) => {
    const chip = document.createElement('span');
    chip.className = 'context-chip';
    chip.textContent = doc.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-tiny';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Retirer ${doc.name}`);
    remove.addEventListener('click', () => {
      contextDocs.splice(i, 1);
      renderContextChips();
    });
    chip.appendChild(remove);
    elements.contextChips.appendChild(chip);
  });
}

// Dictée : enregistrement du micro, transcription par Mistral (Voxtral), texte inséré pour relecture
let recorder = null;
let recordedChunks = [];

async function toggleDictation() {
  if (recorder) {
    recorder.stop();
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    showErrorMessage("Accès au micro refusé. Autorisez le micro pour cette extension.");
    return;
  }
  recordedChunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => { if (e.data.size) recordedChunks.push(e.data); };
  recorder.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(recordedChunks, { type: recorder.mimeType });
    recorder = null;
    document.getElementById('micBtn').classList.remove('recording');
    const audio = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(blob);
    });
    const response = await chrome.runtime.sendMessage({ type: 'TRANSCRIBE', audio, mime: blob.type });
    if (response?.text) {
      elements.messageInput.value = (elements.messageInput.value ? elements.messageInput.value + ' ' : '') + response.text.trim();
      resizeInput();
      enableInput(true);
      elements.messageInput.focus();
    } else {
      showErrorMessage(response?.error || 'Transcription impossible.');
    }
  };
  recorder.start();
  document.getElementById('micBtn').classList.add('recording');
}
let userInitials = 'U';

// Thème : 'auto' suit le navigateur, 'light' ou 'dark' forcent le mode
function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

chrome.storage.local.get('theme').then(({ theme }) => applyTheme(theme || 'auto'));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.theme) {
    applyTheme(changes.theme.newValue);
  }
});

// Initiales tirées du profil (Options → Profil) ; « U » si aucun profil
async function loadUserInitials() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_PROFILE' });
  const profile = response?.profile;
  const initials = [profile?.prénom, profile?.nom]
    .map(part => part?.trim()?.[0])
    .filter(Boolean)
    .join('')
    .toUpperCase();
  if (initials) {
    userInitials = initials;
  }
}

// ============================================
// Éléments DOM
// ============================================

const elements = {
  chatMessages: document.getElementById('chatMessages'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  contextChips: document.getElementById('contextChips'),
  addDocBtn: document.getElementById('addDocBtn'),
  docInput: document.getElementById('docInput'),
  modeSelect: document.getElementById('modeSelect'),
  modelSelect: document.getElementById('modelSelect'),
  loadingIndicator: document.getElementById('loadingIndicator'),
  connectionStatus: document.getElementById('connectionStatus'),
  usePageBtn: document.getElementById('usePageBtn'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  apiKeySetup: document.getElementById('apiKeySetup'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  apiKeySubmit: document.getElementById('apiKeySubmit'),
  apiKeyError: document.getElementById('apiKeyError'),
  inputContainer: document.getElementById('inputContainer'),
  chatContainer: document.getElementById('chatContainer'),
  historyBtn: document.getElementById('historyBtn'),
  historyPanel: document.getElementById('historyPanel'),
  historyList: document.getElementById('historyList'),
  historyEmpty: document.getElementById('historyEmpty'),
};

// ============================================
// Initialisation
// ============================================

async function init() {
  // Récupérer l'onglet actif
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tabs[0]) {
    currentTabId = tabs[0].id;
  }
  
  // Vérifier la connexion
  updateConnectionStatus();
  
  // Configurer les écouteurs
  setupEventListeners();
  
  // Se connecter au port de chat
  connectToChatPort();
  
  // Charger l'historique si nécessaire
  loadConversationHistory();
  loadUserInitials();
}

// ============================================
// Connexion au Service Worker
// ============================================

function connectToChatPort() {
  chatPort = chrome.runtime.connect({ name: 'chat' });
  
  chatPort.onMessage.addListener((message) => {
    handleChatMessage(message);
  });
  
  chatPort.onDisconnect.addListener(() => {
    chatPort = null;
    isWaitingForResponse = false;
    updateLoadingIndicator(false);
  });
}

// ============================================
// Gestion des messages du Service Worker
// ============================================

function handleChatMessage(message) {
  switch (message.type) {
    case 'READY':
      console.log('Chat port ready');
      break;
      
    case 'CHUNK':
      appendMessageChunk(message.chunk);
      break;
      
    case 'COMPLETE':
      isWaitingForResponse = false;
      updateLoadingIndicator(false);
      enableInput(true);
      {
        const question = conversationHistory.findLast(m => m.role === 'user')?.content ?? '';
        conversationHistory.push({
          role: 'assistant',
          content: message.response
        });
        addReplyActions(elements.chatMessages.querySelector('.message.assistant:last-of-type'), question);
      }
      saveCurrentConversation();
      setConnectionStatus('Connecté', 'ok');
      break;
      
    case 'ERROR':
      isWaitingForResponse = false;
      updateLoadingIndicator(false);
      enableInput(true);
      if (message.error.includes('abonnement')) {
        showErrorMessage(message.error, { url: 'https://console.mistral.ai', label: 'Ouvrir la console Mistral' });
        setConnectionStatus('Facturation inactive', 'billing');
      } else {
        showErrorMessage(message.error);
      }
      break;
  }
}

// ============================================
// Gestion de l'interface
// ============================================

async function updateConnectionStatus() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  const statusDot = elements.connectionStatus.querySelector('.status-dot');
  const statusText = elements.connectionStatus.querySelector('.status-text');
  // Moteur local (prototype) : pas de clé API, Vibe répond via l'hôte natif
  const { engine } = await chrome.storage.local.get('engine');
  const local = engine === 'local';
  const hasKey = local || Boolean(response?.settings?.apiKey);

  statusDot.classList.toggle('disconnected', !hasKey);
  statusText.textContent = local ? 'Vibe (local)' : hasKey ? 'Connecté' : 'Non connecté';

  // Sans clé API, la première chose proposée est la saisie de la clé
  elements.apiKeySetup.hidden = hasKey;
  elements.inputContainer.hidden = !hasKey;
  return hasKey;
}

// state : 'ok' (vert), 'billing' (orange : clé valide, facturation inactive), 'off' (gris)
function setConnectionStatus(label, state) {
  const dot = elements.connectionStatus.querySelector('.status-dot');
  dot.classList.toggle('disconnected', state === 'off');
  dot.classList.toggle('error', state === 'billing');
  elements.connectionStatus.querySelector('.status-text').textContent = label;
}

async function submitApiKey(event) {
  event.preventDefault();
  const apiKey = elements.apiKeyInput.value.trim();
  if (!apiKey) return;

  elements.apiKeySubmit.disabled = true;
  elements.apiKeyError.hidden = true;

  const response = await chrome.runtime.sendMessage({ type: 'VALIDATE_API_KEY', apiKey });
  if (!response?.valid) {
    elements.apiKeyError.textContent = 'Clé refusée par Mistral (ou réseau indisponible). Vérifiez-la et réessayez.';
    elements.apiKeyError.hidden = false;
    elements.apiKeySubmit.disabled = false;
    return;
  }

  await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { apiKey } });
  elements.apiKeyInput.value = '';
  elements.apiKeySubmit.disabled = false;
  await updateConnectionStatus();
  elements.messageInput.focus();
}

// ============================================
// Historique des discussions
// ============================================

async function saveCurrentConversation() {
  if (conversationHistory.length === 0) return;

  if (!currentConversationId) {
    currentConversationId = Date.now().toString();
  }

  const firstUserMessage = conversationHistory.find(m => m.role === 'user');
  await chrome.runtime.sendMessage({
    type: 'SAVE_CONVERSATION',
    conversation: {
      id: currentConversationId,
      title: (firstUserMessage?.content || 'Discussion').slice(0, 60),
      updatedAt: Date.now(),
      messages: conversationHistory
    }
  });
}

function openSettings() {
  const frame = document.getElementById('settingsFrame');
  if (!frame.src) {
    frame.src = chrome.runtime.getURL('src/options/options.html');
  }
  document.getElementById('settingsModal').hidden = false;
}

async function closeSettings() {
  document.getElementById('settingsModal').hidden = true;
  // La clé API a pu changer dans les paramètres : on rafraîchit l'état
  await updateConnectionStatus();
}

function hideHistory() {
  elements.historyPanel.hidden = true;
  elements.chatContainer.hidden = false;
}

async function showHistory() {
  const response = await chrome.runtime.sendMessage({ type: 'LIST_CONVERSATIONS' });
  const conversations = response?.conversations || [];

  elements.historyList.innerHTML = '';
  elements.historyEmpty.hidden = conversations.length > 0;

  for (const conversation of conversations) {
    const item = document.createElement('li');
    item.className = 'history-item';

    const openButton = document.createElement('button');
    openButton.className = 'history-item-open';
    openButton.addEventListener('click', () => openConversation(conversation));

    const title = document.createElement('span');
    title.className = 'history-item-title';
    title.textContent = conversation.title;

    const date = document.createElement('span');
    date.className = 'history-item-date';
    date.textContent = new Date(conversation.updatedAt).toLocaleString('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short'
    });

    openButton.append(title, date);

    const deleteButton = document.createElement('button');
    deleteButton.className = 'history-item-delete';
    deleteButton.title = 'Supprimer cette discussion';
    deleteButton.textContent = '✕';
    deleteButton.addEventListener('click', () => deleteConversation(conversation.id));

    item.append(openButton, deleteButton);
    elements.historyList.appendChild(item);
  }

  elements.chatContainer.hidden = true;
  elements.historyPanel.hidden = false;
}

function openConversation(conversation) {
  currentConversationId = conversation.id;
  conversationHistory = [...conversation.messages];
  elements.chatMessages.innerHTML = '';
  let lastQuestion = '';
  for (const message of conversation.messages) {
    appendMessage(message.role, message.content);
    if (message.role === 'user') {
      lastQuestion = message.content;
    } else {
      addReplyActions(elements.chatMessages.querySelector('.message.assistant:last-of-type'), lastQuestion);
    }
  }
  hideHistory();
}

// Sous chaque réponse : copier le texte, ou reprendre la question pour la modifier et la renvoyer
function addReplyActions(messageElement, question) {
  if (!messageElement) return;
  const actions = document.createElement('div');
  actions.className = 'message-actions';
  actions.innerHTML = `
    <button type="button" class="btn-tiny" data-action="copy" data-tip="Copier la réponse" aria-label="Copier la réponse">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="9" y="9" width="13" height="13" rx="2"/>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
      </svg>
    </button>
    <button type="button" class="btn-tiny" data-action="edit" data-tip="Reprendre la question" aria-label="Reprendre la question">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M12 20h9"/>
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>
      </svg>
    </button>`;
  actions.querySelector('[data-action="copy"]').addEventListener('click', () => {
    const text = messageElement.querySelector('.message-text').innerText;
    navigator.clipboard.writeText(text);
  });
  actions.querySelector('[data-action="edit"]').addEventListener('click', () => {
    elements.messageInput.value = question;
    resizeInput();
    enableInput(true);
    elements.messageInput.focus();
  });
  messageElement.querySelector('.message-content').appendChild(actions);
}

async function deleteConversation(id) {
  await chrome.runtime.sendMessage({ type: 'DELETE_CONVERSATION', id });
  if (id === currentConversationId) {
    currentConversationId = null;
  }
  showHistory();
}

function updateLoadingIndicator(show) {
  elements.loadingIndicator.classList.toggle('active', show);
  document.getElementById('stopAgentBtn').hidden = !show;
}

function enableInput(enable) {
  elements.messageInput.disabled = !enable;
  elements.sendBtn.disabled = !enable || !elements.messageInput.value.trim();
}

// ============================================
// Historique de conversation
// ============================================

function loadConversationHistory() {
  // L'historique est géré par le service worker
  // On pourrait le sauvegarder localement aussi
}

function addToConversation(role, content) {
  conversationHistory.push({ role, content });
}

// ============================================
// Affichage des messages
// ============================================

function appendMessage(role, content, isStreaming = false) {
  // Supprimer le message de bienvenue
  const welcomeMessage = elements.chatMessages.querySelector('.welcome-message');
  if (welcomeMessage) {
    welcomeMessage.remove();
  }
  
  let messageElement = elements.chatMessages.querySelector(`.message.${role}:last-of-type`);
  
  if (!messageElement || !isStreaming) {
    messageElement = document.createElement('div');
    messageElement.className = `message ${role}`;
    
    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    if (role === 'user') {
      avatar.textContent = userInitials;
    } else {
      // L'IA est identifiée par le logo de l'application
      const logo = document.createElement('img');
      logo.src = '../../icons/logo.svg';
      logo.alt = 'Vibe';
      avatar.appendChild(logo);
    }
    messageElement.appendChild(avatar);
    
    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    
    const textDiv = document.createElement('div');
    textDiv.className = 'message-text';
    contentDiv.appendChild(textDiv);
    
    const timeSpan = document.createElement('span');
    timeSpan.className = 'message-time';
    timeSpan.textContent = new Date().toLocaleTimeString('fr-FR', { 
      hour: '2-digit', 
      minute: '2-digit' 
    });
    contentDiv.appendChild(timeSpan);
    
    messageElement.appendChild(contentDiv);
    elements.chatMessages.appendChild(messageElement);
  }
  
  const textDiv = messageElement.querySelector('.message-text');
  
  if (isStreaming) {
    // Ajouter le chunk
    textDiv.innerHTML += formatMessageContent(content);
  } else {
    textDiv.innerHTML = formatMessageContent(content);
  }
  
  // Scroll vers le bas
  scrollToBottom();
}

function appendMessageChunk(chunk) {
  appendMessage('assistant', chunk, true);
}

function formatMessageContent(content) {
  // Échapper le HTML
  let formatted = escapeHtml(content);
  
  // Formater le code
  formatted = formatted.replace(/```(\w*)\n?([\s\S]*?)```/g, (match, lang, code) => {
    return `<pre><code class="language-${lang}">${escapeHtml(code.trim())}</code></pre>`;
  });
  
  // Formater les lignes de code
  formatted = formatted.replace(/`([^`]+)`/g, '<code>$1</code>');
  
  // Formater les séparateurs
  formatted = formatted.replace(/\n\n\n/g, '<br><br>');
  formatted = formatted.replace(/\n\n/g, '<br>');
  formatted = formatted.replace(/\n/g, '<br>');
  
  return formatted;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showErrorMessage(error, link = null) {
  const errorDiv = document.createElement('div');
  errorDiv.className = 'error-message';
  errorDiv.textContent = `Erreur: ${error}`;
  if (link) {
    const anchor = document.createElement('a');
    anchor.href = link.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.className = 'error-link';
    anchor.textContent = link.label;
    errorDiv.append(document.createElement('br'), anchor);
  }
  
  elements.chatMessages.appendChild(errorDiv);
  scrollToBottom();
}

function scrollToBottom() {
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

// ============================================
// Gestion du contexte de page
// ============================================

async function usePageContext() {
  if (!currentTabId) {
    showErrorMessage('Aucun onglet actif');
    return;
  }
  
  const response = await chrome.runtime.sendMessage({ 
    type: 'GET_PAGE_CONTEXT', 
    tabId: currentTabId 
  });
  
  if (response.error) {
    showErrorMessage(response.error);
    return;
  }
  
  currentContext = response.context;
  
  // Afficher un indicateur de contexte
  const contextIndicator = document.createElement('div');
  contextIndicator.className = 'context-indicator';
  contextIndicator.innerHTML = `
    <svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14,2 14,8 20,8"/>
      <line x1="16" y1="13" x2="8" y2="13"/>
      <line x1="16" y1="17" x2="8" y2="17"/>
    </svg>
    Contexte: ${response.context.title || 'Page actuelle'}
  `;
  
  elements.chatMessages.appendChild(contextIndicator);
  scrollToBottom();
}

// ============================================
// Envoi de message
// ============================================

async function sendMessage() {
  const message = elements.messageInput.value.trim();
  
  if (!message || isWaitingForResponse) {
    return;
  }
  
  // Afficher le message de l'utilisateur
  appendMessage('user', message);
  
  // Réinitialiser l'input
  elements.messageInput.value = '';
  resizeInput();
  
  // Désactiver l'input pendant l'attente
  enableInput(false);
  isWaitingForResponse = true;
  updateLoadingIndicator(true);
  
  try {
    // Envoyer le message via le port de chat
    if (chatPort) {
      chatPort.postMessage({
        type: 'MESSAGE',
        content: message,
        context: currentContext,
        history: conversationHistory.slice(-10),
        mode: elements.modeSelect.value,
        model: elements.modelSelect.value,
        documents: contextDocs
      });
    } else {
      // Fallback: utiliser onMessage
      chrome.runtime.sendMessage({
        type: 'SEND_MESSAGE',
        message: message,
        context: currentContext,
        tabId: currentTabId
      });
    }
    
    addToConversation('user', message);
  } catch (error) {
    showErrorMessage(error.message);
    isWaitingForResponse = false;
    enableInput(true);
    updateLoadingIndicator(false);
  }
}

// ============================================
// Gestion de l'input
// ============================================

function resizeInput() {
  const input = elements.messageInput;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

// ============================================
// Écouteurs d'événements
// ============================================

function setupEventListeners() {
  // Envoyer avec le bouton
  elements.sendBtn.addEventListener('click', sendMessage);
  
  // Envoyer avec Entrée (sans Shift)
  elements.messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  
  // Saisie de la clé API
  elements.apiKeySetup.addEventListener('submit', submitApiKey);

  // Paramètres : modale dans le volet
  document.getElementById('openOptionsBtn').addEventListener('click', openSettings);

  // Arrêter la tâche en cours
  document.getElementById('stopAgentBtn').addEventListener('click', () => {
    if (chatPort) chatPort.postMessage({ type: 'STOP' });
  });

  // Dictée : enregistre, transcrit via Mistral, insère le texte pour relecture
  document.getElementById('micBtn').addEventListener('click', toggleDictation);

  // Mode et modèle : mémorisés, pris en compte à l'envoi suivant
  chrome.storage.local.get(['chatMode', 'model']).then(({ chatMode, model }) => {
    if (chatMode) elements.modeSelect.value = chatMode;
    if (model && [...elements.modelSelect.options].some(o => o.value === model)) elements.modelSelect.value = model;
  });
  elements.modeSelect.addEventListener('change', () => chrome.storage.local.set({ chatMode: elements.modeSelect.value }));
  elements.modelSelect.addEventListener('change', () => chrome.storage.local.set({ model: elements.modelSelect.value }));

  // Documents de contexte : ajoutés en texte, joints à chaque message
  elements.addDocBtn.addEventListener('click', () => elements.docInput.click());
  elements.docInput.addEventListener('change', async () => {
    for (const file of elements.docInput.files) {
      const text = (await file.text()).slice(0, MAX_DOC_CHARS);
      contextDocs.push({ name: file.name, text });
    }
    elements.docInput.value = '';
    renderContextChips();
  });
  // La fenêtre se ferme seulement par « Enregistrer » ou « Annuler » (pas de croix, pas de clic à côté)
  window.addEventListener('message', (e) => {
    if (e.source === document.getElementById('settingsFrame').contentWindow && e.data?.type === 'vibe-settings-close') {
      closeSettings();
    }
  });

  // Bouton d'envoi actif seulement s'il y a du texte
  elements.messageInput.addEventListener('input', () => {
    elements.sendBtn.disabled = !elements.messageInput.value.trim() || isWaitingForResponse;
  });

  // Resize de l'input
  elements.messageInput.addEventListener('input', resizeInput);
  elements.messageInput.addEventListener('paste', resizeInput);
  
  // Utiliser la page comme contexte
  elements.usePageBtn.addEventListener('click', usePageContext);

  // Historique : bascule entre la liste et la conversation
  elements.historyBtn.addEventListener('click', () => {
    if (elements.historyPanel.hidden) {
      showHistory();
    } else {
      hideHistory();
    }
  });
  
  // Nouvelle conversation
  // Pas de confirm() : il ne s'affiche pas toujours dans le panneau, et chaque discussion est déjà dans l'historique
  elements.clearChatBtn.addEventListener('click', () => {
      elements.chatMessages.innerHTML = '';
      conversationHistory = [];
      currentConversationId = null;
      currentContext = null;
      hideHistory();
      
      if (chatPort) {
        chatPort.postMessage({ type: 'END' });
      }
      
      // Réafficher le message de bienvenue
      const welcomeHtml = `
        <div class="welcome-message">
          <div class="welcome-icon">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
              <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
              <line x1="12" y1="22.08" x2="12" y2="12"/>
            </svg>
          </div>
          <h2>Bonjour !</h2>
          <p>Je suis Vibe, votre assistant Mistral intégré au navigateur.</p>
        </div>
      `;
      elements.chatMessages.innerHTML = welcomeHtml;
  });
}

// ============================================
// Détection des actions dans les messages
// ============================================

// Cette fonction pourrait être étendue pour détecter et afficher
// des boutons d'action dans les messages de l'assistant

// ============================================
// Initialisation au chargement
// ============================================

document.addEventListener('DOMContentLoaded', init);

// Gérer le focus sur l'input
window.addEventListener('load', () => {
  setTimeout(() => {
    elements.messageInput.focus();
  }, 100);
});
