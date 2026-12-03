/**
 * Vibe Browser - Popup JavaScript
 * Gère l'interface du popup
 */

// ============================================
// Éléments DOM
// ============================================

const elements = {
  connectionDot: document.getElementById('connectionDot'),
  connectionText: document.getElementById('connectionText'),
  tabTitle: document.getElementById('tabTitle'),
  tabUrl: document.getElementById('tabUrl'),
  activeTabSection: document.getElementById('activeTabSection'),
  connectionSection: document.getElementById('connectionSection'),
  sensitiveSection: document.getElementById('sensitiveSection'),
  openSidebarBtn: document.getElementById('openSidebarBtn'),
  usePageBtn: document.getElementById('usePageBtn'),
  openOptionsBtn: document.getElementById('openOptionsBtn')
};

// ============================================
// Initialisation
// ============================================

async function init() {
  // Vérifier la connexion
  await updateConnectionStatus();
  
  // Mettre à jour les infos de l'onglet actif
  await updateActiveTabInfo();
  
  // Vérifier si c'est un site sensible
  await updateSensitiveStatus();
  
  // Configurer les écouteurs
  setupEventListeners();
}

// ============================================
// Statut de connexion
// ============================================

async function updateConnectionStatus() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  
  if (response.error || !response.settings) {
    elements.connectionDot.classList.add('disconnected');
    elements.connectionText.textContent = 'Non connecté';
    return false;
  }
  
  const settings = response.settings;
  
  if (!settings.apiKey) {
    elements.connectionDot.classList.add('disconnected');
    elements.connectionText.textContent = 'Non connecté';
    return false;
  }
  
  // Valider la clé API
  const validateResponse = await chrome.runtime.sendMessage({
    type: 'VALIDATE_API_KEY',
    apiKey: settings.apiKey
  });
  
  if (validateResponse.valid) {
    elements.connectionDot.classList.remove('disconnected');
    elements.connectionDot.classList.add('connected');
    elements.connectionText.textContent = `Connecté (${settings.model})`;
    return true;
  } else {
    elements.connectionDot.classList.add('disconnected');
    elements.connectionText.textContent = 'Clé invalide';
    return false;
  }
}

// ============================================
// Onglet actif
// ============================================

async function updateActiveTabInfo() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  
  if (tabs[0]) {
    const tab = tabs[0];
    elements.tabTitle.textContent = tab.title || 'Sans titre';
    elements.tabUrl.textContent = new URL(tab.url).hostname || tab.url;
  } else {
    elements.tabTitle.textContent = 'Aucun onglet actif';
    elements.tabUrl.textContent = '';
  }
}

// ============================================
// Site sensible
// ============================================

async function updateSensitiveStatus() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  
  if (tabs[0]) {
    const response = await chrome.runtime.sendMessage({
      type: 'IS_SENSITIVE_URL',
      url: tabs[0].url
    });
    
    if (response.sensitive) {
      elements.sensitiveSection.classList.add('show');
      elements.usePageBtn.disabled = true;
      elements.openSidebarBtn.disabled = true;
    } else {
      elements.sensitiveSection.classList.remove('show');
      elements.usePageBtn.disabled = false;
      elements.openSidebarBtn.disabled = false;
    }
  }
}

// ============================================
// Écouteurs d'événements
// ============================================

function setupEventListeners() {
  // Ouvrir le sidebar
  elements.openSidebarBtn.addEventListener('click', () => {
    chrome.sidePanel.setOptions({ enabled: true });
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
  });
  
  // Utiliser cette page
  elements.usePageBtn.addEventListener('click', () => {
    chrome.sidePanel.setOptions({ enabled: true });
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
    
    // Envoyer un message au service worker pour utiliser le contexte
    chrome.runtime.sendMessage({
      type: 'USE_PAGE_CONTEXT'
    });
  });
  
  // Ouvrir les options
  elements.openOptionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
}

// ============================================
// Initialisation au chargement
// ============================================

document.addEventListener('DOMContentLoaded', init);
