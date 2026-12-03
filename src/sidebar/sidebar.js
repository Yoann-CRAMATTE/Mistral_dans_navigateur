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
let isConfigured = false;
let currentModel = 'mistral-tiny';

// ============================================
// Éléments DOM
// ============================================

const elements = {
  // Header
  modelSelector: document.getElementById('modelSelector'),
  newChatBtn: document.getElementById('newChatBtn'),
  historyBtn: document.getElementById('historyBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  
  // Sections
  onboardingSection: document.getElementById('onboardingSection'),
  chatSection: document.getElementById('chatSection'),
  
  // Onboarding
  onboardingForm: document.getElementById('onboardingForm'),
  apiKeyOnboarding: document.getElementById('apiKeyOnboarding'),
  toggleApiKeyOnboarding: document.getElementById('toggleApiKeyOnboarding'),
  startBtn: document.getElementById('startBtn'),
  skipOnboardingBtn: document.getElementById('skipOnboardingBtn'),
  onboardingError: document.getElementById('onboardingError'),
  
  // Chat
  chatMessages: document.getElementById('chatMessages'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  loadingIndicator: document.getElementById('loadingIndicator'),
  closeSidebarBtn: document.getElementById('closeSidebarBtn')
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
  
  // Charger les paramètres
  await loadSettings();
  
  // Vérifier si l'extension est configurée
  await checkConfiguration();
  
  // Configurer les écouteurs
  setupEventListeners();
  
  // Se connecter au port de chat
  connectToChatPort();
}

// ============================================
// Chargement des paramètres
// ============================================

async function loadSettings() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  
  if (response.error || !response.settings) {
    currentModel = 'mistral-tiny';
    return;
  }
  
  const settings = response.settings;
  currentModel = settings.model || 'mistral-tiny';
  
  // Mettre à jour le sélecteur de modèle
  if (elements.modelSelector) {
    elements.modelSelector.value = currentModel;
  }
}

// ============================================
// Vérification de la configuration
// ============================================

async function checkConfiguration() {
  const settings = await getSettings();
  
  // Si on a une clé API, l'extension est configurée
  if (settings.apiKey) {
    isConfigured = true;
    showChatSection();
  } else {
    isConfigured = false;
    showOnboardingSection();
  }
}

async function getSettings() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  
  if (response.error || !response.settings) {
    return {
      apiKey: '',
      model: 'mistral-tiny',
      maxTokens: 4096
    };
  }
  
  return {
    apiKey: response.settings.apiKey || '',
    model: response.settings.model || 'mistral-tiny',
    maxTokens: response.settings.maxTokens || 4096
  };
}

function showOnboardingSection() {
  elements.onboardingSection.style.display = 'flex';
  elements.chatSection.style.display = 'none';
}

function showChatSection() {
  elements.onboardingSection.style.display = 'none';
  elements.chatSection.style.display = 'flex';
  
  // Afficher le message de bienvenue
  const welcomeMessage = document.createElement('div');
  welcomeMessage.className = 'welcome-message';
  welcomeMessage.innerHTML = `
    <div class="welcome-icon">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
        <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
        <line x1="12" y1="22.08" x2="12" y2="12"/>
      </svg>
    </div>
    <h2>Bonjour !</h2>
    <p>Je suis Vibe, votre assistant Mistral intégré au navigateur.</p>
    <p class="subtle">Comment puis-je vous aider aujourd'hui ?</p>
  `;
  elements.chatMessages.innerHTML = '';
  elements.chatMessages.appendChild(welcomeMessage);
  
  // Focus sur l'input
  elements.messageInput.focus();
}

// ============================================
// Onboarding
// ============================================

function setupOnboarding() {
  // Toggle visibilité clé API
  elements.toggleApiKeyOnboarding.addEventListener('click', () => {
    const type = elements.apiKeyOnboarding.type === 'password' ? 'text' : 'password';
    elements.apiKeyOnboarding.type = type;
    elements.toggleApiKeyOnboarding.innerHTML = type === 'password' ? `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    ` : `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
        <line x1="1" y1="1" x2="23" y2="23"/>
      </svg>
    `;
  });
  
  // Soumission du formulaire
  elements.onboardingForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveConfiguration();
  });
  
  // Bouton "Plus tard"
  elements.skipOnboardingBtn.addEventListener('click', () => {
    showChatSection();
  });
}

async function saveConfiguration() {
  const apiKey = elements.apiKeyOnboarding.value.trim();
  const model = elements.modelSelector ? elements.modelSelector.value : 'mistral-tiny';
  
  if (!apiKey) {
    elements.onboardingError.textContent = 'Veuillez entrer une clé API';
    return;
  }
  
  // Valider la clé API
  const validateResponse = await chrome.runtime.sendMessage({
    type: 'VALIDATE_API_KEY',
    apiKey: apiKey
  });
  
  if (!validateResponse.valid) {
    elements.onboardingError.textContent = 'Clé API invalide. Vérifiez votre clé sur console.mistral.ai';
    return;
  }
  
  // Sauvegarder les paramètres
  await chrome.storage.local.set({
    apiKey: apiKey,
    model: model
  });
  
  // Marquer comme configuré
  isConfigured = true;
  currentModel = model;
  elements.onboardingError.textContent = '';
  
  // Afficher le chat
  showChatSection();
  
  // Connecter le port de chat
  connectToChatPort();
}

// ============================================
// Connexion au Service Worker
// ============================================

function connectToChatPort() {
  if (chatPort) {
    chatPort.disconnect();
  }
  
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
      break;
      
    case 'ERROR':
      isWaitingForResponse = false;
      updateLoadingIndicator(false);
      showErrorMessage(message.error);
      break;
  }
}

// ============================================
// Gestion de l'interface
// ============================================

function updateLoadingIndicator(show) {
  elements.loadingIndicator.classList.toggle('active', show);
}

function enableInput(enable) {
  elements.messageInput.disabled = !enable;
  elements.sendBtn.disabled = !enable;
}

// ============================================
// Historique de conversation
// ============================================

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
    avatar.textContent = role === 'user' ? 'U' : 'V';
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

function showErrorMessage(error) {
  const errorDiv = document.createElement('div');
  errorDiv.className = 'error-message';
  errorDiv.textContent = `Erreur: ${error}`;
  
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
    // Envoyer le message avec le modèle actuel
    if (chatPort) {
      chatPort.postMessage({
        type: 'MESSAGE',
        content: message,
        context: currentContext,
        model: currentModel
      });
    } else {
      // Fallback: utiliser onMessage
      chrome.runtime.sendMessage({
        type: 'SEND_MESSAGE',
        message: message,
        context: currentContext,
        tabId: currentTabId,
        model: currentModel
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
  input.style.height = `${Math.min(input.scrollHeight, 150)}px`;
}

// ============================================
// Gestion du sélecteur de modèle
// ============================================

async function setupModelSelector() {
  if (elements.modelSelector) {
    elements.modelSelector.addEventListener('change', async (e) => {
      const newModel = e.target.value;
      currentModel = newModel;
      
      // Sauvegarder le modèle
      const settings = await getSettings();
      await chrome.storage.local.set({
        model: newModel
      });
    });
  }
}

// ============================================
// Gestion des boutons du header
// ============================================

async function setupHeaderButtons() {
  // Nouvelle discussion
  if (elements.newChatBtn) {
    elements.newChatBtn.addEventListener('click', () => {
      if (confirm('Voulez-vous commencer une nouvelle conversation ?')) {
        elements.chatMessages.innerHTML = '';
        conversationHistory = [];
        currentContext = null;
        
        if (chatPort) {
          chatPort.postMessage({ type: 'END' });
        }
        
        // Réafficher le message de bienvenue
        showChatSection();
      }
    });
  }
  
  // Historique
  if (elements.historyBtn) {
    elements.historyBtn.addEventListener('click', () => {
      alert('Historique des discussions - Fonctionnalité à venir');
    });
  }
  
  // Paramètres
  if (elements.settingsBtn) {
    elements.settingsBtn.addEventListener('click', () => {
      // Ouvrir les options dans un nouvel onglet
      chrome.tabs.create({
        url: chrome.runtime.getURL('src/options/options.html')
      });
    });
  }
}

// ============================================
// Écouteurs d'événements
// ============================================

function setupEventListeners() {
  // Onboarding
  setupOnboarding();
  
  // Sélecteur de modèle
  setupModelSelector();
  
  // Boutons du header
  setupHeaderButtons();
  
  // Envoyer avec le bouton
  elements.sendBtn.addEventListener('click', sendMessage);
  
  // Envoyer avec Entrée (sans Shift)
  elements.messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  
  // Resize de l'input
  elements.messageInput.addEventListener('input', resizeInput);
  elements.messageInput.addEventListener('paste', resizeInput);
  
  // Fermer le sidebar
  elements.closeSidebarBtn.addEventListener('click', () => {
    chrome.sidePanel.setOptions({ enabled: false });
  });
}

// ============================================
// Initialisation au chargement
// ============================================

document.addEventListener('DOMContentLoaded', init);

// Gérer le focus sur l'input
window.addEventListener('load', () => {
  setTimeout(() => {
    if (isConfigured) {
      elements.messageInput.focus();
    } else {
      elements.apiKeyOnboarding.focus();
    }
  }, 100);
});
