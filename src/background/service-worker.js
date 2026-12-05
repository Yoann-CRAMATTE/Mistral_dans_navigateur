/**
 * Vibe Browser - Service Worker
 * Gère le routage des messages, les actions sur les pages,
 * le port de chat, la mémoire chiffrée et les modèles
 */

import { sendLocal, resetLocal } from './local-engine.js';
import { runBrowserTask } from './browser-agent.js';

// Modèle de l'assistant : doit accepter les images et les appels d'outils (à vérifier sur le compte)
const AGENT_MODEL = 'mistral-medium-latest';
// Dictée vocale, transcrite par Mistral (même clé que le chat)
const TRANSCRIPTION_MODEL = 'voxtral-mini-latest';
let agentStop = false;

// ============================================
// Configuration
// ============================================

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';
const DEFAULT_MODEL = 'mistral-tiny';
const MAX_CONTEXT_LENGTH = 8000;
const MAX_SELECTION_LENGTH = 2000;
const MAX_ACTIONS_PER_BATCH = 10;

// ============================================
// Sites sensibles (F4)
// ============================================

const SENSITIVE_SITES = [
  // Banques
  'bnpparibas',
  'societegenerale',
  'credit-agricole',
  'lcl',
  'bforbank',
  'hellobank',
  'fortuneo',
  'boursorama',
  'monabanq',
  'ca-cib',
  'creditmutuel',
  'cic',
  'hsbc',
  'barclays',
  'ing',
  'revolut',
  'n26',
  'paypal',
  'stripe',
  'squareup',
  
  // Webmails
  'gmail',
  'googlemail',
  'outlook',
  'hotmail',
  'live',
  'msn',
  'yahoo',
  'ymail',
  'protonmail',
  'proton.me',
  'icloud',
  'me.com',
  'mail.',
  'zoho',
  'aol',
  'fastmail',
  'tutanota',
  'gmx',
  'web.de',
  
  // Hébergeurs de code
  'github',
  'gitlab',
  'bitbucket',
  'azure',
  'amazonaws',
  'google.cloud',
  'heroku',
  'vercel',
  'netlify',
  'digitalocean',
  'linode',
  'vultr',
  'githubusercontent',
  'gitlab.io',
  'sourceforge',
  'codeberg',
  'gitea',
  
  // Gouvernement Français
  'adp',
  'ameli',
  'kRYS',
  'impots.gouv',
  'dgfip',
  'service-public',
  'pole-emploi',
  'caf',
  'msa',
  'ars',
  'sante.fr',
  'interieur.gouv',
  'education.gouv',
  'ecologie.gouv',
  'economie.gouv',
  'justice.gouv',
  'defense.gouv',
  'diplomatie.gouv',
  'legifrance',
  'data.gouv',
  
  // Santé
  'doctolib',
  'mondocteur',
  'qare',
  'medecindirect',
  'parlons-sante',
  'healthvine',
  
  // Réseaux sociaux
  'facebook',
  'fb',
  'instagram',
  'twitter',
  'x.com',
  'linkedin',
  'tiktok',
  'snapchat',
  'pinterest',
  'reddit',
  'tumblr',
  'mastodon',
  'threads',
  'bluesky',
  'discord',
  'slack',
  'whatsapp',
  'telegram',
  'signal',
  
  // Gestionnaires de mots de passe
  '1password',
  'lastpass',
  'bitwarden',
  'keepass',
  'dashlane',
  'nordpass',
  'kaspersky',
  'norton',
  'mcafee',
  'avast',
  'avg',
  'malwarebytes',
  
  // Autres services sensibles
  'stripe',
  'adyen',
  'worldpay',
  '2checkout',
  'authorize.net',
  'braintree',
  'skrill',
  'klarna',
  'afterpay',
  'payoneer',
  'ovh',
  'ovhcloud',
  'scaleway',
  'gandi',
  'namecheap',
  'godaddy',
  'cloudflare',
  'fastly',
  'akamai',
  '1and1'
];

// ============================================
// Utilitaires
// ============================================

/**
 * Vérifie si une URL est sensible
 */
function isSensitiveUrl(url) {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    
    // Vérifier contre la liste des sites sensibles
    for (const pattern of SENSITIVE_SITES) {
      if (hostname.includes(pattern)) {
        return true;
      }
    }
    
    // URL malformée ou inconnue -> fail-closed (S5)
    return true;
  } catch (e) {
    // URL invalide -> traitée comme sensible (S5)
    return true;
  }
}

/**
 * Récupère les réglages de l'extension
 */
async function getSettings() {
  const result = await chrome.storage.local.get([
    'apiKey',
    'model',
    'maxTokens',
    'additionalBlockedSites'
  ]);
  
  return {
    apiKey: result.apiKey || '',
    model: result.model || DEFAULT_MODEL,
    maxTokens: result.maxTokens || 4096,
    additionalBlockedSites: result.additionalBlockedSites || []
  };
}

/**
 * Vérifie si l'API key est valide
 */
async function validateApiKey(apiKey) {
  if (!apiKey) return false;
  
  try {
    const response = await fetch(`${MISTRAL_API_URL}/models`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    });
    
    return response.ok;
  } catch (e) {
    console.error('Error validating API key:', e);
    return false;
  }
}

// ============================================
// Gestion du chat (F1)
// ============================================

let chatPort = null;
let conversationHistory = [];

/**
 * Envoie un message à l'API Mistral avec streaming SSE
 */
async function sendChatMessage(message, context = null, history = null) {
  const settings = await getSettings();
  
  if (!settings.apiKey) {
    throw new Error('API key not configured');
  }
  
  // Construire le prompt avec le contexte si disponible
  let prompt = message;
  
  if (context) {
    prompt = `Contexte de la page actuelle:\n${context}\n\n${message}`;
  }
  
  // Ajouter l'historique (dernières N messages)
  const past = (history ?? conversationHistory).slice(-10);
  
  const messages = [
    {
      role: 'system',
      content: 'Tu es Vibe, un assistant IA basé sur Mistral. Tu aides l\'utilisateur avec ses tâches dans le navigateur. Sois concis et utile.'
    },
    ...past,
    {
      role: 'user',
      content: prompt
    }
  ];
  
  const response = await fetch(`${MISTRAL_API_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${settings.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: settings.model,
      messages: messages,
      max_tokens: settings.maxTokens,
      stream: true,
      temperature: 0.7
    })
  });
  
  if (!response.ok) {
    // 402 : clé valide mais aucun abonnement ou budget API (le test de clé ne le détecte pas)
    if (response.status === 402) {
      throw new Error('Ce compte Mistral n\'a pas d\'abonnement ou de budget API actif. Activez la facturation dans la console Mistral, puis réessayez.');
    }
    const error = await response.text();
    throw new Error(`API Error: ${response.status} - ${error}`);
  }
  
  return response.body;
}

/**
 * Gère le streaming SSE pour le chat
 */
async function handleChatStream(stream, onChunk, onComplete, onError) {
  const reader = stream.getReader();
  let fullResponse = '';
  
  try {
    while (true) {
      const { done, value } = await reader.read();
      
      if (done) {
        onComplete(fullResponse);
        break;
      }
      
      const text = new TextDecoder().decode(value);
      const lines = text.split('\n').filter(line => line.trim() !== '');
      
      for (const line of lines) {
        if (line.startsWith('data:')) {
          const data = line.slice(5).trim();
          if (data === '[DONE]') {
            onComplete(fullResponse);
            continue;
          }
          
          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content || '';
            
            if (content) {
              fullResponse += content;
              onChunk(content);
            }
          } catch (e) {
            console.error('Error parsing SSE data:', e);
          }
        }
      }
    }
  } catch (e) {
    onError(e);
  }
}

// ============================================
// Gestion du contexte de page (F2)
// ============================================

/**
 * Extrait le contexte de la page active
 */
async function getPageContext(tabId) {
  try {
    // Vérifier si c'est un site sensible
    const tab = await chrome.tabs.get(tabId);
    if (isSensitiveUrl(tab.url)) {
      throw new Error('Site sensible - lecture désactivée');
    }
    
    // Exécuter du code dans l'onglet pour extraire le contexte
    const results = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      func: extractPageContext
    });
    
    const context = results[0].result;
    
    // Appliquer les limites (NF3)
    context.text = context.text.slice(0, MAX_CONTEXT_LENGTH);
    context.selection = context.selection.slice(0, MAX_SELECTION_LENGTH);
    
    return {
      title: tab.title,
      url: tab.url,
      ...context
    };
  } catch (e) {
    console.error('Error getting page context:', e);
    throw e;
  }
}

/**
 * Fonction exécutée dans la page pour extraire le contexte
 */
function extractPageContext() {
  return {
    text: document.body?.innerText || '',
    selection: window.getSelection()?.toString() || '',
    title: document.title
  };
}

// ============================================
// Gestion des actions sur la page (F3)
// ============================================

/**
 * Valide une action avant exécution (S6)
 */
function validateAction(action) {
  // Type connu
  const validTypes = ['navigate', 'click', 'fill', 'scroll'];
  if (!validTypes.includes(action.type)) {
    return false;
  }
  
  // Sélecteur ≤ 500 caractères
  if (action.selector && action.selector.length > 500) {
    return false;
  }
  
  // Valeur ≤ 5000 caractères
  if (action.value && action.value.length > 5000) {
    return false;
  }
  
  return true;
}

/**
 * Valide un lot d'actions (S6, S7)
 */
function validateActionBatch(actions) {
  // Lot ≤ 10 actions
  if (actions.length > MAX_ACTIONS_PER_BATCH) {
    return false;
  }
  
  // Chaque action doit être valide
  for (const action of actions) {
    if (!validateAction(action)) {
      return false;
    }
  }
  
  return true;
}

/**
 * Exécute une action sur la page
 */
async function executeAction(tabId, action) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      func: executeSingleAction,
      args: [action]
    });
    return { success: true };
  } catch (e) {
    console.error('Error executing action:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Exécute un lot d'actions après confirmation (S7)
 */
async function executeActionBatch(tabId, actions) {
  // Vérifier que le lot est valide
  if (!validateActionBatch(actions)) {
    throw new Error('Invalid action batch');
  }
  
  // Exécuter chaque action
  const results = [];
  for (const action of actions) {
    const result = await executeAction(tabId, action);
    results.push(result);
  }
  
  return results;
}

/**
 * Fonction exécutée dans la page pour une action
 */
function executeSingleAction(action) {
  switch (action.type) {
    case 'navigate':
      // S4: limité à http:/https:
      if (action.url && (action.url.startsWith('http://') || action.url.startsWith('https://'))) {
        window.location.href = action.url;
      }
      break;
    
    case 'click':
      const element = document.querySelector(action.selector);
      if (element) {
        element.click();
      }
      break;
    
    case 'fill':
      const fillElement = document.querySelector(action.selector);
      if (fillElement && !isSensitiveField(fillElement)) {
        fillElement.value = action.value;
        // Déclencher les événements
        fillElement.dispatchEvent(new Event('input', { bubbles: true }));
        fillElement.dispatchEvent(new Event('change', { bubbles: true }));
      }
      break;
    
    case 'scroll':
      const scrollElement = document.querySelector(action.selector) || window;
      if (scrollElement === window) {
        window.scrollTo({
          top: action.value === 'bottom' ? document.body.scrollHeight : 0,
          behavior: 'smooth'
        });
      } else if (scrollElement) {
        scrollElement.scrollIntoView({ behavior: 'smooth' });
      }
      break;
  }
}

/**
 * Vérifie si un champ est sensible (S9)
 */
function isSensitiveField(element) {
  const tagName = element.tagName.toLowerCase();
  const type = element.type?.toLowerCase();
  const name = element.name?.toLowerCase();
  const id = element.id?.toLowerCase();
  const className = element.className?.toLowerCase();
  
  const sensitiveKeywords = [
    'password', 'passwd', 'pwd',
    'credit', 'card', 'cvv', 'cvc',
    'security', 'code', 'pin',
    'secret', 'token', 'api'
  ];
  
  // Vérifier par type
  if (tagName === 'input' && [
    'password',
    'creditcard',
    'cvv',
    'cvc'
  ].includes(type)) {
    return true;
  }
  
  // Vérifier par nom/id/classe
  for (const keyword of sensitiveKeywords) {
    if (name?.includes(keyword) || 
        id?.includes(keyword) || 
        className?.includes(keyword)) {
      return true;
    }
  }
  
  return false;
}

// ============================================
// Gestion de la mémoire (F8)
// ============================================

const ENCRYPTION_KEY_STORAGE = 'vibe-encryption-key';

/**
 * Génère une clé de chiffrement
 */
async function generateEncryptionKey() {
  const keyMaterial = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  
  const exportedKey = await crypto.subtle.exportKey('jwk', keyMaterial);
  return exportedKey;
}

/**
 * Chiffre des données (S8)
 */
async function encryptData(data, keyJwk) {
  const key = await crypto.subtle.importKey(
    'jwk',
    keyJwk,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encodedData = new TextEncoder().encode(JSON.stringify(data));
  
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encodedData
  );
  
  return {
    iv: Array.from(iv),
    data: Array.from(new Uint8Array(encrypted))
  };
}

/**
 * Déchiffre des données (S8)
 */
async function decryptData(encrypted, keyJwk) {
  const key = await crypto.subtle.importKey(
    'jwk',
    keyJwk,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
  
  const iv = new Uint8Array(encrypted.iv);
  const encryptedData = new Uint8Array(encrypted.data);
  
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    encryptedData
  );
  
  return JSON.parse(new TextDecoder().decode(decrypted));
}

/**
 * Sauvegarde le profil chiffré
 */
async function saveEncryptedProfile(profile) {
  let keyJwk = await chrome.storage.local.get(ENCRYPTION_KEY_STORAGE);
  keyJwk = keyJwk[ENCRYPTION_KEY_STORAGE];
  
  if (!keyJwk) {
    keyJwk = await generateEncryptionKey();
    await chrome.storage.local.set({ [ENCRYPTION_KEY_STORAGE]: keyJwk });
  }
  
  const encrypted = await encryptData(profile, keyJwk);
  await chrome.storage.local.set({ encryptedProfile: encrypted });
}

/**
 * Récupère le profil chiffré
 */
async function getEncryptedProfile() {
  const { encryptedProfile, [ENCRYPTION_KEY_STORAGE]: keyJwk } = await chrome.storage.local.get([
    'encryptedProfile',
    ENCRYPTION_KEY_STORAGE
  ]);
  
  if (!encryptedProfile || !keyJwk) {
    return null;
  }
  
  return await decryptData(encryptedProfile, keyJwk);
}

/**
 * Efface toute la mémoire (S11)
 */
async function clearAllMemory() {
  await chrome.storage.local.remove([
    'encryptedProfile',
    ENCRYPTION_KEY_STORAGE,
    'consentCache',
    'chatHistory'
  ]);
  conversationHistory = [];
}

/**
 * Gère le pré-remplissage de formulaire (F6, F8, NF6)
 */
async function fillFormFields(tabId, profile, options = {}) {
  const { confirm = true, rememberConsent = false } = options;
  
  // Vérifier si le site a déjà donné son consentement
  const tab = await chrome.tabs.get(tabId);
  const { consentCache = {} } = await chrome.storage.local.get('consentCache');
  const domain = new URL(tab.url).hostname;
  
  if (consentCache[domain] === false && confirm) {
    // Consentement refusé précédemment - ne pas demander
    return { success: false, reason: 'consent_refused' };
  }
  
  // Vérifier si c'est un site sensible
  if (isSensitiveUrl(tab.url)) {
    throw new Error('Site sensible - remplissage désactivé');
  }
  
  // Si confirmation requise et pas de consentement automatique
  if (confirm && consentCache[domain] !== true) {
    // Demander confirmation à l'utilisateur via message
    const response = await chrome.tabs.sendMessage(tabId, {
      type: 'CONFIRM_FILL_FORM',
      profile: profile
    });
    
    if (!response || !response.confirmed) {
      if (rememberConsent) {
        consentCache[domain] = false;
        await chrome.storage.local.set({ consentCache });
      }
      throw new Error('Remplissage annulé par l\'utilisateur');
    }
  }
  
  // Trouver les champs à remplir
  const results = await chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: findAndFillFormFields,
    args: [profile, consentCache[domain] === true]
  });
  
  if (rememberConsent) {
    consentCache[domain] = true;
    await chrome.storage.local.set({ consentCache });
  }
  
  return results[0].result;
}

/**
 * Trouve et remplit les champs de formulaire (NF5)
 */
function findAndFillFormFields(profile, autoConsent) {
  const inputs = document.querySelectorAll('input, textarea, select');
  const filledFields = [];
  
  const fieldMappings = {
    'nom': ['nom', 'name', 'lastname', 'familyname'],
    'prénom': ['prénom', 'prenom', 'firstname', 'givenname'],
    'email': ['email', 'mail', 'e-mail'],
    'téléphone': ['tel', 'phone', 'telephone', 'mobile'],
    'adresse': ['address', 'adresse', 'street']
  };
  
  // Parcourir tous les champs
  inputs.forEach((input) => {
    // Ignorer les champs sensibles (S9)
    if (isSensitiveField(input)) {
      return;
    }
    
    // Trouver la correspondance avec le profil
    for (const [profileKey, fieldKeywords] of Object.entries(fieldMappings)) {
      const profileValue = profile[profileKey];
      if (!profileValue) continue;
      
      const name = input.name?.toLowerCase() || '';
      const id = input.id?.toLowerCase() || '';
      const placeholder = input.placeholder?.toLowerCase() || '';
      const type = input.type?.toLowerCase() || '';
      
      for (const keyword of fieldKeywords) {
        if (name.includes(keyword) || 
            id.includes(keyword) || 
            placeholder.includes(keyword) ||
            type.includes(keyword)) {
          
          // Ne pas écraser les champs déjà remplis
          if (!input.value) {
            input.value = profileValue;
            filledFields.push({
              field: name || id || type,
              value: profileValue
            });
          }
          break;
        }
      }
    }
  });
  
  return { success: true, filledFields };
}

// ============================================
// Gestion des modèles et publipostage (F9)
// ============================================

const TEMPLATES_DB_NAME = 'VibeTemplates';
const TEMPLATES_STORE_NAME = 'templates';

/**
 * Ouvre la base de données IndexedDB pour les modèles
 */
async function openTemplatesDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(TEMPLATES_DB_NAME, 1);
    
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(TEMPLATES_STORE_NAME)) {
        db.createObjectStore(TEMPLATES_STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

/**
 * Sauvegarde un modèle
 */
async function saveTemplate(template) {
  const db = await openTemplatesDb();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TEMPLATES_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(TEMPLATES_STORE_NAME);
    
    const request = store.put({ ...template, id: template.id || Date.now().toString() });
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Récupère tous les modèles
 */
async function getAllTemplates() {
  const db = await openTemplatesDb();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TEMPLATES_STORE_NAME, 'readonly');
    const store = transaction.objectStore(TEMPLATES_STORE_NAME);
    
    const request = store.getAll();
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Supprime un modèle
 */
async function deleteTemplate(id) {
  const db = await openTemplatesDb();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TEMPLATES_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(TEMPLATES_STORE_NAME);
    
    const request = store.delete(id);
    
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Applique un modèle avec publipostage
 */
async function applyTemplate(template, variables = {}) {
  // Remplacer les variables {{...}}
  let content = template.content;
  
  for (const [key, value] of Object.entries(variables)) {
    const placeholder = `{{${key}}}`;
    content = content.replace(new RegExp(placeholder, 'g'), value || '');
  }
  
  return content;
}

// ============================================
// Historique des discussions (stockage local, effacé par S11)
// ============================================

const MAX_CONVERSATIONS = 50;

async function getConversations() {
  const { chatHistory = [] } = await chrome.storage.local.get('chatHistory');
  return chatHistory;
}

async function saveConversation(conversation) {
  const list = (await getConversations()).filter(c => c.id !== conversation.id);
  list.unshift(conversation);
  list.sort((a, b) => b.updatedAt - a.updatedAt);
  await chrome.storage.local.set({ chatHistory: list.slice(0, MAX_CONVERSATIONS) });
}

async function deleteConversation(id) {
  const list = (await getConversations()).filter(c => c.id !== id);
  await chrome.storage.local.set({ chatHistory: list });
}

// ============================================
// Gestion des messages
// ============================================

/**
 * Gère les messages des différentes parties de l'extension
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  
  (async () => {
    try {
      switch (request.type) {
        // F1: Chat
        case 'START_CHAT':
          conversationHistory = [];
          sendResponse({ success: true });
          break;
          
        case 'SEND_MESSAGE':
          if (!tabId) {
            sendResponse({ error: 'No tab ID' });
            break;
          }
          
          const stream = await sendChatMessage(request.message, request.context);
          
          handleChatStream(
            stream,
            (chunk) => {
              chrome.runtime.sendMessage({
                type: 'CHAT_CHUNK',
                chunk: chunk,
                tabId: tabId
              });
            },
            (fullResponse) => {
              conversationHistory.push({
                role: 'user',
                content: request.message
              });
              conversationHistory.push({
                role: 'assistant',
                content: fullResponse
              });
              
              chrome.runtime.sendMessage({
                type: 'CHAT_COMPLETE',
                response: fullResponse,
                tabId: tabId
              });
            },
            (error) => {
              chrome.runtime.sendMessage({
                type: 'CHAT_ERROR',
                error: error.message,
                tabId: tabId
              });
            }
          );
          
          sendResponse({ success: true, streaming: true });
          break;
          
        // F2: Contexte de page
        case 'GET_PAGE_CONTEXT':
          if (!tabId) {
            sendResponse({ error: 'No tab ID' });
            break;
          }
          
          const context = await getPageContext(tabId);
          sendResponse({ success: true, context });
          break;
          
        // F3: Actions sur la page
        case 'VALIDATE_ACTIONS':
          const isValid = validateActionBatch(request.actions);
          sendResponse({ success: true, valid: isValid });
          break;
          
        case 'EXECUTE_ACTIONS':
          if (!tabId) {
            sendResponse({ error: 'No tab ID' });
            break;
          }
          
          const results = await executeActionBatch(tabId, request.actions);
          sendResponse({ success: true, results });
          break;
          
        // F6: Options
        case 'TRANSCRIBE': {
          const { apiKey } = await getSettings();
          if (!apiKey) {
            sendResponse({ error: 'Clé API Mistral requise pour la dictée.' });
            break;
          }
          const bytes = Uint8Array.from(atob(request.audio), (c) => c.charCodeAt(0));
          const form = new FormData();
          form.append('file', new Blob([bytes], { type: request.mime || 'audio/webm' }), 'dictee.webm');
          form.append('model', TRANSCRIPTION_MODEL);
          const r = await fetch(`${MISTRAL_API_URL}/audio/transcriptions`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${apiKey}` },
            body: form
          });
          if (!r.ok) {
            sendResponse({ error: `Transcription impossible (erreur ${r.status}).` });
            break;
          }
          const data = await r.json();
          sendResponse({ text: data.text ?? '' });
          break;
        }

        case 'GET_SETTINGS':
          const settings = await getSettings();
          sendResponse({ success: true, settings });
          break;
          
        case 'SAVE_SETTINGS':
          await chrome.storage.local.set(request.settings);
          sendResponse({ success: true });
          break;
          
        case 'VALIDATE_API_KEY':
          const isValidKey = await validateApiKey(request.apiKey);
          sendResponse({ success: true, valid: isValidKey });
          break;
          
        // F8: Mémoire
        case 'SAVE_PROFILE':
          await saveEncryptedProfile(request.profile);
          sendResponse({ success: true });
          break;
          
        case 'GET_PROFILE':
          const profile = await getEncryptedProfile();
          sendResponse({ success: true, profile });
          break;
          
        case 'FILL_FORM':
          if (!tabId) {
            sendResponse({ error: 'No tab ID' });
            break;
          }
          
          const fillResult = await fillFormFields(tabId, request.profile, request.options);
          sendResponse(fillResult);
          break;
          
        case 'CLEAR_MEMORY':
          await clearAllMemory();
          sendResponse({ success: true });
          break;
          
        // F9: Modèles
        case 'SAVE_TEMPLATE':
          await saveTemplate(request.template);
          sendResponse({ success: true });
          break;
          
        case 'GET_TEMPLATES':
          const templates = await getAllTemplates();
          sendResponse({ success: true, templates });
          break;
          
        case 'DELETE_TEMPLATE':
          await deleteTemplate(request.id);
          sendResponse({ success: true });
          break;
          
        case 'APPLY_TEMPLATE':
          const applied = await applyTemplate(request.template, request.variables);
          sendResponse({ success: true, content: applied });
          break;
          
        // Autres
        case 'IS_SENSITIVE_URL':
          const isSensitive = isSensitiveUrl(request.url);
          sendResponse({ success: true, sensitive: isSensitive });
          break;
          
        case 'LIST_CONVERSATIONS':
          sendResponse({ success: true, conversations: await getConversations() });
          break;

        case 'SAVE_CONVERSATION':
          await saveConversation(request.conversation);
          sendResponse({ success: true });
          break;

        case 'DELETE_CONVERSATION':
          await deleteConversation(request.id);
          sendResponse({ success: true });
          break;

        case 'GET_SENSITIVE_SITES':
          sendResponse({ success: true, sites: SENSITIVE_SITES });
          break;
          
        default:
          sendResponse({ error: 'Unknown message type' });
      }
    } catch (error) {
      console.error('Error handling message:', error);
      sendResponse({ error: error.message });
    }
  })();
  
  return true; // Required for async response
});

// ============================================
// Gestion du port de chat (F1)
// ============================================

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'chat') {
    chatPort = port;
    
    port.onMessage.addListener(async (message) => {
      try {
        switch (message.type) {
          case 'INIT':
            port.postMessage({ type: 'READY' });
            break;
            
          case 'MESSAGE': {
            // Moteur local (prototype) : pas de clé API, la réponse vient de Vibe via l'hôte natif
            const { engine } = await chrome.storage.local.get('engine');
            if (engine === 'local') {
              sendLocal(message.content, {
                onChunk: (chunk) => port.postMessage({ type: 'CHUNK', chunk }),
                onDone: (full) => port.postMessage({ type: 'COMPLETE', response: full }),
                onError: (e) => port.postMessage({ type: 'ERROR', error: e.message }),
              });
              break;
            }
            // Moteur Mistral : l'assistant répond, ou agit sur la page si la demande le demande
            const { apiKey } = await getSettings();
            if (!apiKey) {
              port.postMessage({ type: 'ERROR', error: 'Clé API Mistral requise (Paramètres).' });
              break;
            }
            agentStop = false;
            // Documents de contexte joints au message (texte uniquement)
            const docs = (message.documents ?? []).map(d => `--- Document : ${d.name} ---\n${d.text}`).join('\n\n');
            runBrowserTask({
              task: docs ? `${docs}\n\n${message.content}` : message.content,
              history: message.history ?? [],
              apiKey,
              model: message.model || AGENT_MODEL,
              allowTools: message.mode !== 'question',
              emit: (text) => port.postMessage({ type: 'CHUNK', chunk: text + '\n' }),
              shouldStop: () => agentStop,
            })
              .then((final) => port.postMessage({ type: 'COMPLETE', response: final }))
              .catch((e) => port.postMessage({ type: 'ERROR', error: e.message }));
            break;
          }

          case 'STOP':
            agentStop = true;
            break;

          case 'END':
            chatPort = null;
            conversationHistory = [];
            resetLocal();
            break;
        }
      } catch (error) {
        port.postMessage({ type: 'ERROR', error: error.message });
      }
    });
    
    port.onDisconnect.addListener(() => {
      chatPort = null;
      conversationHistory = [];
    });
  }
});

// ============================================
// Initialisation
// Initialisation
// ============================================

console.log('Vibe Browser Service Worker loaded');

// Clic sur l'icône de la barre d'outils : ouvre directement le panneau latéral
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Vérifier si la clé API est configurée
getSettings().then(settings => {
  if (!settings.apiKey) {
    console.warn('No API key configured. Please set it in options.');
  } else {
    validateApiKey(settings.apiKey).then(valid => {
      if (!valid) {
        console.warn('Invalid API key. Please check in options.');
      }
    });
  }
});
