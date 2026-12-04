/**
 * Vibe Browser - Popup JavaScript
 * Gère l'interface du popup
 */

// ============================================
// Éléments DOM
// ============================================

const elements = {
  connectionBadge: document.getElementById('connectionBadge'),
  connectionDot: document.getElementById('connectionDot'),
  connectionText: document.getElementById('connectionText'),
  tabTitle: document.getElementById('tabTitle'),
  activeTabSection: document.getElementById('activeTabSection'),
  alertSection: document.getElementById('alertSection'),
  sensitiveAlert: document.getElementById('sensitiveAlert'),
  openSidebarBtn: document.getElementById('openSidebarBtn'),
  usePageBtn: document.getElementById('usePageBtn'),
  openOptionsBtn: document.getElementById('openOptionsBtn')
};

// ============================================
// État
// ============================================

let currentTabId = null;
let isSensitive = false;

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
  await updateConnectionStatus();
  
  // Mettre à jour les infos de l'onglet actif
  await updateActiveTabInfo();
  
  // Vérifier si c'est un site sensible
  await updateSensitiveStatus();
  
  // Configurer les écouteurs
  setupEventListeners();
  
  // Mettre à jour les boutons
  updateButtons();
  
  // Ouvrir automatiquement la side panel et fermer le popup
  setTimeout(async () => {
    try {
      await chrome.sidePanel.setOptions({ enabled: true });
      await chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
      
      // Fermer le popup après que la side panel soit ouverte
      // Donner un peu de temps pour que la side panel s'affiche
      setTimeout(() => {
        try {
          window.close();
        } catch (e) {
          // window.close() peut échouer si le popup n'a pas été ouvert par script
          // C'est normal dans Chrome
          console.log('Popup ne peut pas être fermé automatiquement');
        }
      }, 300);
    } catch (error) {
      console.error('Erreur lors de l\'ouverture de la side panel:', error);
      // Si la side panel échoue, on garde le popup ouvert
    }
  }, 50);
}

// ============================================
// Statut de connexion
// ============================================

async function updateConnectionStatus() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  
  if (response.error || !response.settings) {
    setConnectionStatus(false, 'Non connecté');
    return false;
  }
  
  const settings = response.settings;
  
  if (!settings.apiKey) {
    setConnectionStatus(false, 'Non connecté');
    return false;
  }
  
  // Valider la clé API
  const validateResponse = await chrome.runtime.sendMessage({
    type: 'VALIDATE_API_KEY',
    apiKey: settings.apiKey
  });
  
  if (validateResponse.valid) {
    setConnectionStatus(true, `Connecté (${settings.model})`);
    return true;
  } else {
    setConnectionStatus(false, 'Clé invalide');
    return false;
  }
}

function setConnectionStatus(connected, text) {
  if (connected) {
    elements.connectionDot.classList.remove('disconnected');
    elements.connectionDot.classList.add('connected');
  } else {
    elements.connectionDot.classList.remove('connected');
    elements.connectionDot.classList.add('disconnected');
  }
  elements.connectionText.textContent = text;
}

// ============================================
// Onglet actif
// ============================================

async function updateActiveTabInfo() {
  if (!currentTabId) {
    elements.tabTitle.textContent = 'Aucun onglet actif';
    return;
  }
  
  const tab = await chrome.tabs.get(currentTabId);
  if (tab) {
    elements.tabTitle.textContent = tab.title || 'Sans titre';
  }
}

// ============================================
// Site sensible
// ============================================

async function updateSensitiveStatus() {
  if (!currentTabId) {
    isSensitive = false;
    return;
  }
  
  const tab = await chrome.tabs.get(currentTabId);
  if (!tab || !tab.url) {
    isSensitive = false;
    return;
  }
  
  const response = await chrome.runtime.sendMessage({
    type: 'IS_SENSITIVE_URL',
    url: tab.url
  });
  
  isSensitive = response.sensitive || false;
  
  if (isSensitive) {
    elements.alertSection.style.display = 'block';
    elements.sensitiveAlert.style.display = 'flex';
  } else {
    elements.alertSection.style.display = 'none';
    elements.sensitiveAlert.style.display = 'none';
  }
  
  updateButtons();
}

// ============================================
// Gestion des boutons
// ============================================

function updateButtons() {
  const isConnected = elements.connectionDot.classList.contains('connected');
  
  // Désactiver les boutons si non connecté ou site sensible
  const disableActions = !isConnected || isSensitive;
  
  elements.openSidebarBtn.disabled = disableActions;
  elements.usePageBtn.disabled = disableActions;
  
  // Mettre à jour les tooltips
  if (isSensitive) {
    elements.openSidebarBtn.title = 'Impossible sur un site sensible';
    elements.usePageBtn.title = 'Impossible sur un site sensible';
  } else if (!isConnected) {
    elements.openSidebarBtn.title = 'Connectez-vous d\'abord dans les options';
    elements.usePageBtn.title = 'Connectez-vous d\'abord dans les options';
  } else {
    elements.openSidebarBtn.title = 'Ouvrir le panneau de chat';
    elements.usePageBtn.title = 'Utiliser cette page comme contexte';
  }
}

// ============================================
// Écouteurs d'événements
// ============================================

function setupEventListeners() {
  // Ouvrir le sidebar
  elements.openSidebarBtn.addEventListener('click', async () => {
    try {
      // Activer la side panel
      await chrome.sidePanel.setOptions({ enabled: true });
      
      // Ouvrir la side panel
      await chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
    } catch (error) {
      console.error('Error opening sidebar:', error);
      // Fallback: ouvrir le popup de chat
      chrome.runtime.openOptionsPage();
    }
  });
  
  // Utiliser cette page
  elements.usePageBtn.addEventListener('click', async () => {
    if (!currentTabId) return;
    
    try {
      // Activer la side panel
      await chrome.sidePanel.setOptions({ enabled: true });
      
      // Ouvrir la side panel
      await chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
      
      // Envoyer un message pour utiliser le contexte
      setTimeout(() => {
        chrome.runtime.sendMessage({
          type: 'USE_PAGE_CONTEXT',
          tabId: currentTabId
        });
      }, 200);
    } catch (error) {
      console.error('Error:', error);
    }
  });
  
  // Ouvrir les options dans un nouvel onglet
  elements.openOptionsBtn.addEventListener('click', () => {
    chrome.tabs.create({
      url: chrome.runtime.getURL('src/options/options.html')
    });
  });
}

// ============================================
// Initialisation au chargement
// ============================================

document.addEventListener('DOMContentLoaded', init);
