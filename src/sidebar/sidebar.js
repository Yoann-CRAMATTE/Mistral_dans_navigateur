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

// ============================================
// Éléments DOM
// ============================================

const elements = {
  chatMessages: document.getElementById('chatMessages'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  loadingIndicator: document.getElementById('loadingIndicator'),
  connectionStatus: document.getElementById('connectionStatus'),
  usePageBtn: document.getElementById('usePageBtn'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  closeSidebarBtn: document.getElementById('closeSidebarBtn'),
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
      conversationHistory.push({
        role: 'assistant',
        content: message.response
      });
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

function updateConnectionStatus() {
  chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (response) => {
    const statusDot = elements.connectionStatus.querySelector('.status-dot');
    const statusText = elements.connectionStatus.querySelector('.status-text');
    
    if (response.error || !response.settings || !response.settings.apiKey) {
      statusDot.classList.add('disconnected');
      statusText.textContent = 'Non connecté';
    } else {
      statusDot.classList.remove('disconnected');
      statusText.textContent = 'Connecté';
    }
  });
}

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
    // Envoyer le message via le port de chat
    if (chatPort) {
      chatPort.postMessage({
        type: 'MESSAGE',
        content: message,
        context: currentContext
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
  
  // Resize de l'input
  elements.messageInput.addEventListener('input', resizeInput);
  elements.messageInput.addEventListener('paste', resizeInput);
  
  // Utiliser la page comme contexte
  elements.usePageBtn.addEventListener('click', usePageContext);
  
  // Nouvelle conversation
  elements.clearChatBtn.addEventListener('click', () => {
    if (confirm('Voulez-vous commencer une nouvelle conversation ?')) {
      elements.chatMessages.innerHTML = '';
      conversationHistory = [];
      currentContext = null;
      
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
    }
  });
  
  // Fermer le sidebar
  elements.closeSidebarBtn.addEventListener('click', () => {
    chrome.sidePanel.setOptions({ enabled: false });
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
