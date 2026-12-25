/**
 * Vibe Browser - Service Worker
 * Gère le routage des messages, les actions sur les pages,
 * le port de chat, la mémoire chiffrée et les modèles
 */

import { sendLocal, resetLocal, stopLocal } from './local-engine.js';
import { runBrowserTask, configureLiveTools, groupLiveTabs } from './browser-agent.js';
import { formatPageContext } from '../shared/page-context.js';
import { startWorkIndicator, stopWorkIndicator, stopAllWorkIndicators } from './work-indicator.js';
import {
  createWorkflow,
  isWorkflowApproved,
  approveWorkflow,
  validateWorkflowSteps,
  validateWorkflowRun,
  matchWorkflowShortcut,
} from '../shared/workflows.js';
import { isHighRiskAction, classifyActionTarget } from '../shared/action-policy.js';
import { checkConnection } from '../shared/connection.js';
import { getAdminPolicies } from '../shared/admin-policies.js';
import { SENSITIVE_SITES } from '../shared/sensitive-sites.js';
import {
  getSiteAccessDecision,
  listSitePermissions,
  setSitePermission,
  removeSitePermission,
  clearSitePermissions,
} from '../shared/site-access.js';
import { createPermissionBroker } from '../shared/permission-broker.js';
import { ensureAssignment } from '../shared/tab-groups.js';
import {
  createSchedule,
  alarmName,
  scheduleIdFromAlarm,
  journalEntry,
  addJournalEntry,
  JOURNAL_MAX,
} from '../shared/scheduler.js';

// Modèle de l'assistant : doit accepter les images et les appels d'outils (à vérifier sur le compte)
const AGENT_MODEL = 'mistral-medium-latest';
// Dictée vocale, transcrite par Mistral (même clé que le chat)
const TRANSCRIPTION_MODEL = 'voxtral-mini-latest';
let agentStop = false;
let agentAbort = null;
let agentGeneration = 0;

function postAgentMessage(port, generation, message) {
  if (generation === agentGeneration) port.postMessage(message);
}

function stopPendingAgentMessage(port, generation) {
  if (generation !== agentGeneration) return true;
  if (!agentStop) return false;
  postAgentMessage(port, generation, { type: 'COMPLETE', response: 'Arrêté.' });
  return true;
}

// ============================================
// Configuration
// ============================================

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';
const DEFAULT_MODEL = 'mistral-tiny';
const MAX_CONTEXT_LENGTH = 8000;
const MAX_SELECTION_LENGTH = 2000;
const MAX_ACTIONS_PER_BATCH = 10;

// ============================================
// Utilitaires
// ============================================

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
 * Vérifie si l'API key est valide (délègue à checkConnection, qui détaille le statut)
 */
async function validateApiKey(apiKey) {
  const result = await checkConnection(apiKey);
  return result.status === 'ok';
}

// ============================================
// Gestion du chat (F1)
// ============================================

let chatPort = null;
let conversationHistory = [];
const permissionBroker = createPermissionBroker({ timeoutMs: 60000 });

function requestUserPermission(request) {
  if (!chatPort) return Promise.resolve({ approved: false, reason: 'disconnect' });
  // Une question utilisateur (carte à choix) attend plus longtemps qu'une permission.
  const timeoutMs = request?.kind === 'question' ? 300000 : undefined;
  return permissionBroker.request(chatPort, request, timeoutMs);
}

// Groupe d'onglets coloré par conversation : chaque discussion a sa couleur
// (orange, jaune, rouge…), mémorisée en session avec l'id de son groupe.
export async function conversationTabGroup(message) {
  const key = String(message?.conversationId ?? 'default');
  const stored = await chrome.storage.session.get('vibeConversationGroups');
  const { map, assignment, created } = ensureAssignment(stored.vibeConversationGroups ?? {}, key);
  if (created) await chrome.storage.session.set({ vibeConversationGroups: map });
  return { key, color: assignment.color, groupId: assignment.groupId ?? null };
}

export async function rememberGroupId(key, groupId) {
  const stored = await chrome.storage.session.get('vibeConversationGroups');
  const map = stored.vibeConversationGroups ?? {};
  if (!map[key]) return;
  map[key] = { ...map[key], groupId };
  await chrome.storage.session.set({ vibeConversationGroups: map });
}

/** Onglet actif au moment de l'envoi : l'onglet de départ de la discussion. */
export async function activeSourceTabId() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id ?? null;
}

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
    // Vérifier si c'est un site sensible (liste + stratégies admin F13)
    const tab = await chrome.tabs.get(tabId);
    if (await isSensitiveWithPolicies(tab.url)) {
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

  const tab = await chrome.tabs.get(tabId);
  if (await isSensitiveWithPolicies(tab.url)) {
    throw new Error('Site non autorisé - exécution désactivée');
  }

  // Exécute chaque action après les mêmes contrôles que le chat et les workflows.
  await startWorkIndicator(tabId);
  const results = [];
  try {
    for (const action of actions) {
      if (action.type === 'navigate' && (await isSensitiveWithPolicies(action.url))) {
        results.push({ success: false, error: 'Navigation vers un site non autorisé bloquée' });
        continue;
      }
      const access = await authorizeWorkflowStep(action, tab);
      if (!access.allowed) {
        results.push({ success: false, error: access.error });
        break;
      }
      const result = await executeAction(tabId, action);
      results.push(result);
      if (action.type === 'navigate') {
        await new Promise((r) => setTimeout(r, 400)); // laisse la navigation remplacer le document
        await startWorkIndicator(tabId);
      }
    }
    return results;
  } finally {
    await stopWorkIndicator(tabId);
  }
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
    'chatHistory',
    'workflows',
    'schedules',
    'scheduleJournal'
  ]);
  await clearSitePermissions();
  conversationHistory = [];
  recordingDraft = null;
  workflowStop = false;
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
  
  // Vérifier si le site est autorisé (règles utilisateur et admin incluses)
  if (await isSensitiveWithPolicies(tab.url)) {
    throw new Error('Site non autorisé - remplissage désactivé');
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
// Workflows (F11) et approbation (S7 révisée, S14)
// ============================================

let recordingDraft = null; // { steps: [] } pendant un enregistrement
let workflowStop = false;

async function getWorkflows() {
  const { workflows = [] } = await chrome.storage.local.get('workflows');
  return workflows;
}

async function saveWorkflows(workflows) {
  await chrome.storage.local.set({ workflows });
}

/**
 * Une URL est indisponible tant qu’elle n’est pas explicitement autorisée :
 * sites ordinaires et règles utilisateur « allow » passent, les demandes
 * « ask » et les blocages admin/utilisateur restent fermés pour ce chemin.
 */
async function isSensitiveWithPolicies(url) {
  const decision = await getSiteAccessDecision(url);
  return decision.state !== 'allow';
}

/**
 * Exécute une étape de workflow dans la page (F11).
 * Fonction autonome : sérialisée par chrome.scripting, sans référence externe.
 * Sélecteurs étendus : CSS classique, « text=<query> » (clic par texte),
 * « @focus » (élément actif). Types : navigate, click, fill, scroll, press_key.
 */
function executeWorkflowStep(action) {
  const sensitiveKeywords = ['password', 'passwd', 'pwd', 'credit', 'card', 'cvv', 'cvc', 'security', 'code', 'pin', 'secret', 'token', 'api'];
  function isSensitive(el) {
    if (!el) return true;
    const type = (el.type || '').toLowerCase();
    const name = (el.name || '').toLowerCase();
    const id = (el.id || '').toLowerCase();
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    if (el.tagName === 'INPUT' && ['password', 'creditcard', 'cvv', 'cvc'].includes(type)) return true;
    return sensitiveKeywords.some((k) => name.includes(k) || id.includes(k) || cls.includes(k));
  }
  function findByText(query) {
    const needle = query.toLowerCase();
    const candidates = document.querySelectorAll('a, button, input, textarea, select, label, summary, [role=button], [role=link], [role=textbox], [role=combobox], [contenteditable=true]');
    for (const el of candidates) {
      const text = [el.innerText, el.value, el.placeholder, el.getAttribute('aria-label'), el.title, el.name]
        .filter(Boolean).join(' ').toLowerCase();
      if (text.includes(needle)) return el;
    }
    return null;
  }
  function resolveElement(selector) {
    if (!selector) return null;
    if (selector === '@focus') return document.activeElement;
    if (selector.startsWith('text=')) return findByText(selector.slice(5));
    return document.querySelector(selector);
  }
  switch (action.type) {
    case 'navigate':
      if (action.url && /^https?:\/\//.test(action.url)) window.location.href = action.url;
      break;
    case 'click': {
      const el = resolveElement(action.selector);
      if (el) {
        el.scrollIntoView({ block: 'center' });
        el.click();
      }
      break;
    }
    case 'fill': {
      const el = resolveElement(action.selector);
      if (el && !isSensitive(el)) {
        el.value = action.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      break;
    }
    case 'scroll': {
      const dy = Number(action.value);
      if (Number.isFinite(dy)) {
        window.scrollBy({ top: dy, behavior: 'smooth' });
      } else {
        window.scrollTo({ top: action.value === 'bottom' ? document.body.scrollHeight : 0, behavior: 'smooth' });
      }
      break;
    }
    case 'press_key': {
      const el = document.activeElement || document.body;
      const init = { key: action.key, bubbles: true, cancelable: true };
      el.dispatchEvent(new KeyboardEvent('keydown', init));
      el.dispatchEvent(new KeyboardEvent('keypress', init));
      el.dispatchEvent(new KeyboardEvent('keyup', init));
      break;
    }
  }
  return { success: true };
}

async function authorizeWorkflowStep(step, tab) {
  const risk = classifyActionTarget(step.type, step);
  if (!['checkout', 'engaging', 'sensitive'].includes(risk)) return { allowed: true };
  if (risk === 'sensitive') {
    return { allowed: false, error: 'Donnée sensible : saisie automatique interdite, même avec approbation.' };
  }

  const reason = risk === 'checkout'
    ? 'Cette étape finalise une commande ou un paiement : confirmation séparée requise.'
    : 'Cette étape est engageante ou irréversible : confirmation séparée requise.';
  const response = await requestUserPermission({
    kind: 'action',
    tool: step.type,
    risk,
    reason,
    summary: String(step.selector || step.url || step.key || step.type).slice(0, 160),
    url: tab.url || '',
  });
  if (response?.approved) return { allowed: true };
  return {
    allowed: false,
    error: response?.reason === 'disconnect'
      ? 'Confirmation utilisateur indisponible : étape non exécutée (fail-closed).'
      : 'Action non exécutée : confirmation refusée.',
  };
}

/**
 * Exécute un workflow approuvé (S7 révisée) : validation S6 rejouée, sites
 * autorisés vérifiés, bouton d'arrêt permanent. Les étapes engageantes redemandent
 * une confirmation à CHAQUE exécution et à CHAQUE action concernée.
 */
async function runWorkflow({ id, name, tabId }) {
  const workflows = await getWorkflows();
  const workflow = id
    ? workflows.find((w) => w.id === id)
    : matchWorkflowShortcut(`/${String(name || '')}`, workflows);
  const policies = await getAdminPolicies();
  const runCheck = validateWorkflowRun(workflow, { adminLockAuto: policies.lockWorkflowAuto });
  if (!runCheck.allowed) return { success: false, error: runCheck.reason };

  // S6 rejouée à chaque exécution (les pages et les workflows changent)
  const stepCheck = validateWorkflowSteps(workflow.steps);
  if (!stepCheck.valid) return { success: false, error: stepCheck.reason };

  const tab = await chrome.tabs.get(tabId);
  if (await isSensitiveWithPolicies(tab.url)) return { success: false, error: 'Site sensible - exécution désactivée' };

  await startWorkIndicator(tabId);
  workflowStop = false;
  const results = [];
  try {
    for (const [index, step] of workflow.steps.entries()) {
      if (workflowStop) return { success: false, error: 'Exécution arrêtée par l\'utilisateur', results };
      if (step.type === 'navigate' && (await isSensitiveWithPolicies(step.url))) {
        results.push({ step: index + 1, success: false, error: 'Navigation vers un site sensible bloquée (S5/F13)' });
        continue;
      }
      const actionAccess = await authorizeWorkflowStep(step, tab);
      if (!actionAccess.allowed) {
        results.push({ step: index + 1, success: false, error: actionAccess.error });
        return { success: false, error: actionAccess.error, results };
      }
      try {
        await chrome.scripting.executeScript({ target: { tabId }, func: executeWorkflowStep, args: [step] });
        results.push({ step: index + 1, success: true });
      } catch (e) {
        results.push({ step: index + 1, success: false, error: e.message });
      }
      await new Promise((r) => setTimeout(r, 400)); // laisse la page réagir entre les étapes
      if (step.type === 'navigate') await startWorkIndicator(tabId);
    }
    return { success: true, results };
  } finally {
    await stopWorkIndicator(tabId);
  }
}

// ============================================
// Tâches planifiées (F12, S14, NF7)
// ============================================

async function getSchedules() {
  const { schedules = [] } = await chrome.storage.local.get('schedules');
  return schedules;
}

async function saveSchedules(schedules) {
  await chrome.storage.local.set({ schedules });
}

/**
 * Exécute une planification (alarme ou « Exécuter maintenant »).
 * S14 : uniquement des workflows approuvés, avec toutes les validations.
 * S7 : les workflows à haut risque ne sont JAMAIS exécutés sans confirmation,
 * donc bloqués ici (personne ne peut confirmer au moment de l'alarme).
 */
async function runScheduledWorkflow(scheduleId, tabId = null) {
  const schedules = await getSchedules();
  const schedule = schedules.find((s) => s.id === scheduleId);
  if (!schedule) return { success: false, error: 'Planification introuvable' };
  if (!schedule.enabled) return { success: false, error: 'Planification désactivée' };

  const workflows = await getWorkflows();
  const workflow = workflows.find((w) => w.id === schedule.workflowId);
  const policies = await getAdminPolicies();
  const check = validateWorkflowRun(workflow, { adminLockAuto: policies.lockWorkflowAuto });

  let status = 'success';
  let error = null;
  let result = null;

  if (!check.allowed) {
    status = 'error'; error = check.reason;
  } else if (workflow.steps.some((s) => isHighRiskAction(s))) {
    status = 'error'; error = 'Workflow à haut risque : exécution planifiée interdite sans confirmation (S7)';
  } else {
    const targetTabId = tabId || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
    if (!targetTabId) {
      status = 'error'; error = 'Aucun onglet actif : le navigateur doit être ouvert (NF7)';
    } else {
      result = await runWorkflow({ id: workflow.id, tabId: targetTabId });
      if (!result.success) { status = 'error'; error = result.error; }
    }
  }

  // Journal local borné (NF7) + horodatage de la planification
  const { scheduleJournal = [] } = await chrome.storage.local.get('scheduleJournal');
  const entry = journalEntry(scheduleId, schedule.workflowId, status, error);
  await chrome.storage.local.set({ scheduleJournal: addJournalEntry(scheduleJournal, entry, JOURNAL_MAX) });
  await saveSchedules(schedules.map((s) => (s.id === scheduleId ? { ...s, lastRun: Date.now() } : s)));

  // Notification après chaque exécution (F12) ; le journal reste la source de vérité
  try {
    await chrome.notifications.create(`wf-notif-${Date.now()}`, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'Vibe Browser - Tâche planifiée',
      message: status === 'success'
        ? `Workflow « ${workflow.name} » exécuté avec succès.`
        : `Workflow « ${workflow?.name || schedule.workflowId} » en échec : ${error}`,
    });
  } catch { /* notifications indisponibles : le journal reste la source de vérité */ }

  return { success: status === 'success', error, result };
}

// Déclenchement par chrome.alarms (F12)
chrome.alarms.onAlarm.addListener((alarm) => {
  const scheduleId = scheduleIdFromAlarm(alarm.name);
  if (scheduleId) runScheduledWorkflow(scheduleId).catch((e) => console.error('Erreur tâche planifiée:', e));
});

// Réactive les alarmes des planifications actives au démarrage du service worker
async function restoreAlarms() {
  const schedules = await getSchedules();
  for (const s of schedules) {
    if (s.enabled) {
      try { chrome.alarms.create(alarmName(s.id), { periodInMinutes: s.periodInMinutes }); } catch { /* alarmes indisponibles */ }
    }
  }
}
restoreAlarms().catch(() => {});

// ============================================
// Gestion des messages
// ============================================

/**
 * Gère les messages des différentes parties de l'extension
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // sender.tab n'existe que pour les content scripts : les pages d'extension
  // (sidebar, options) passent l'onglet visé dans request.tabId.
  const tabId = sender.tab?.id ?? request.tabId;
  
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

          // F11 : capture des actions pendant un enregistrement de workflow
          if (recordingDraft && validateActionBatch(request.actions)) {
            recordingDraft.steps.push(...request.actions);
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

        case 'CHECK_CONNECTION': {
          // Clé fournie explicitement (formulaire Options) ou clé enregistrée
          const key = typeof request.apiKey === 'string'
            ? request.apiKey
            : (await getSettings()).apiKey;
          sendResponse(await checkConnection(key));
          break;
        }
          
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
        case 'IS_SENSITIVE_URL': {
          const decision = await getSiteAccessDecision(request.url);
          sendResponse({ success: true, sensitive: decision.state !== 'allow', access: decision.state, decision });
          break;
        }
          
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

        // Accès par site : panneau Options et autorisations persistantes
        case 'SITE_ACCESS_LIST':
          sendResponse({ success: true, permissions: await listSitePermissions() });
          break;

        case 'SITE_ACCESS_SET':
          await setSitePermission(request.hostname, request.decision, request.scope);
          sendResponse({ success: true, permissions: await listSitePermissions() });
          break;

        case 'SITE_ACCESS_REMOVE':
          await removeSitePermission(request.hostname);
          sendResponse({ success: true, permissions: await listSitePermissions() });
          break;

        case 'SITE_ACCESS_CLEAR':
          await clearSitePermissions();
          sendResponse({ success: true, permissions: [] });
          break;

        // F11 : Workflows (S7 révisée)
        case 'WORKFLOW_LIST': {
          const list = await getWorkflows();
          sendResponse({ success: true, workflows: list.map((w) => ({ ...w, approved: isWorkflowApproved(w) })) });
          break;
        }

        case 'WORKFLOW_APPROVE': {
          const list = await getWorkflows();
          const wf = list.find((w) => w.id === request.id);
          if (!wf) { sendResponse({ error: 'Workflow introuvable' }); break; }
          await saveWorkflows(list.map((w) => (w.id === request.id ? approveWorkflow(w) : w)));
          sendResponse({ success: true });
          break;
        }

        case 'WORKFLOW_DELETE': {
          const list = await getWorkflows();
          await saveWorkflows(list.filter((w) => w.id !== request.id));
          sendResponse({ success: true });
          break;
        }

        case 'WORKFLOW_RENAME': {
          const list = await getWorkflows();
          const name = String(request.name || '').trim().slice(0, 80);
          if (!name) { sendResponse({ error: 'Nom invalide' }); break; }
          await saveWorkflows(list.map((w) => (w.id === request.id ? { ...w, name, updatedAt: Date.now() } : w)));
          sendResponse({ success: true });
          break;
        }

        case 'WORKFLOW_RUN': {
          if (!tabId) { sendResponse({ error: 'No tab ID' }); break; }
          const result = await runWorkflow({
            id: request.id,
            name: request.name,
            tabId,
          });
          sendResponse(result);
          break;
        }

        case 'WORKFLOW_STOP':
          workflowStop = true;
          sendResponse({ success: true });
          break;

        case 'WORKFLOW_RECORD_START':
          recordingDraft = { steps: [] };
          sendResponse({ success: true });
          break;

        case 'WORKFLOW_RECORD_STOP': {
          if (!recordingDraft || recordingDraft.steps.length === 0) {
            recordingDraft = null;
            sendResponse({ error: 'Aucune action enregistrée' });
            break;
          }
          const wf = createWorkflow({
            name: request.name || `Workflow du ${new Date().toLocaleString('fr-FR')}`,
            steps: recordingDraft.steps,
            readOnly: Boolean(request.readOnly),
          });
          recordingDraft = null;
          const list = await getWorkflows();
          list.unshift(wf);
          await saveWorkflows(list);
          sendResponse({ success: true, workflow: { ...wf, approved: false } });
          break;
        }

        case 'WORKFLOW_RECORD_CANCEL':
          recordingDraft = null;
          sendResponse({ success: true });
          break;

        case 'WORKFLOW_RECORD_STATE':
          sendResponse({ success: true, recording: Boolean(recordingDraft), steps: recordingDraft?.steps.length || 0 });
          break;

        // F12 : tâches planifiées (S14)
        case 'SCHEDULE_SAVE': {
          const workflows = await getWorkflows();
          const workflow = workflows.find((w) => w.id === request.workflowId);
          // S14 : seuls les workflows approuvés sont planifiables
          const check = validateWorkflowRun(workflow, { adminLockAuto: (await getAdminPolicies()).lockWorkflowAuto });
          if (!check.allowed) { sendResponse({ error: check.reason }); break; }
          if (workflow.steps.some((s) => isHighRiskAction(s))) {
            sendResponse({ error: 'Workflow à haut risque : planification interdite (confirmation impossible à l\'exécution, S7).' });
            break;
          }
          const schedule = createSchedule({ workflowId: request.workflowId, interval: request.interval });
          const schedules = await getSchedules();
          schedules.unshift(schedule);
          await saveSchedules(schedules);
          try { chrome.alarms.create(alarmName(schedule.id), { periodInMinutes: schedule.periodInMinutes }); } catch { /* alarmes indisponibles */ }
          sendResponse({ success: true, schedule });
          break;
        }

        case 'SCHEDULE_LIST': {
          const schedules = await getSchedules();
          const workflows = await getWorkflows();
          sendResponse({
            success: true,
            schedules: schedules.map((s) => ({
              ...s,
              workflowName: workflows.find((w) => w.id === s.workflowId)?.name || '(workflow supprimé)',
            })),
          });
          break;
        }

        case 'SCHEDULE_DELETE': {
          const schedules = await getSchedules();
          await saveSchedules(schedules.filter((s) => s.id !== request.id));
          try { await chrome.alarms.clear(alarmName(request.id)); } catch { /* ignore */ }
          sendResponse({ success: true });
          break;
        }

        case 'SCHEDULE_TOGGLE': {
          const schedules = await getSchedules();
          const schedule = schedules.find((s) => s.id === request.id);
          if (!schedule) { sendResponse({ error: 'Planification introuvable' }); break; }
          const enabled = Boolean(request.enabled);
          await saveSchedules(schedules.map((s) => (s.id === request.id ? { ...s, enabled } : s)));
          try {
            if (enabled) chrome.alarms.create(alarmName(schedule.id), { periodInMinutes: schedule.periodInMinutes });
            else await chrome.alarms.clear(alarmName(schedule.id));
          } catch { /* ignore */ }
          sendResponse({ success: true });
          break;
        }

        case 'SCHEDULE_RUN_NOW': {
          if (!tabId) { sendResponse({ error: 'No tab ID' }); break; }
          const result = await runScheduledWorkflow(request.id, tabId);
          sendResponse(result);
          break;
        }

        case 'SCHEDULE_JOURNAL': {
          const { scheduleJournal = [] } = await chrome.storage.local.get('scheduleJournal');
          sendResponse({ success: true, journal: scheduleJournal });
          break;
        }

        // F13 : stratégies administrateur
        case 'ADMIN_POLICIES_GET':
          sendResponse({ success: true, policies: await getAdminPolicies() });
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

// Construit la tâche envoyée au moteur API : page active automatique,
// documents joints, puis question de l'utilisateur.
export function buildTaskWithContext(content, documents = [], pageContext = null) {
  const blocks = [
    formatPageContext(pageContext),
    (Array.isArray(documents) ? documents : [])
      .map((d) => `--- Document : ${d.name} ---\n${d.text}`)
      .join('\n\n'),
  ].filter(Boolean);
  const prefix = blocks.join('\n\n');
  return prefix ? `${prefix}\n\n${content}` : content;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'chat') {
    chatPort = port;
    
    port.onMessage.addListener(async (message) => {
      try {
        switch (message.type) {
          case 'INIT':
            port.postMessage({ type: 'READY' });
            break;

          case 'PERMISSION_RESPONSE':
            permissionBroker.resolve(message);
            break;
            
          case 'MESSAGE': {
            const generation = ++agentGeneration;
            agentStop = false;
            // Groupe d'onglets coloré par conversation (onglet de départ inclus)
            const tabGroup = await conversationTabGroup(message);
            const sourceTabId = await activeSourceTabId();
            // Moteur local (prototype) : pas de clé API, la réponse vient de Vibe via l'hôte natif
            const { engine } = await chrome.storage.local.get('engine');
            if (stopPendingAgentMessage(port, generation)) break;
            if (engine === 'local') {
              configureLiveTools({
                requestPermission: requestUserPermission,
                originalTask: message.content,
                tabGroup,
                sourceTabId,
                onGroupId: (groupId) => rememberGroupId(tabGroup.key, groupId),
              });
              sendLocal(message.content, {
                conversationId: message.conversationId ?? null,
                history: message.history ?? [],
                documents: message.documents ?? [],
                pageContext: message.context ?? null,
                mode: message.mode ?? null,
                onChunk: (chunk) => postAgentMessage(port, generation, { type: 'CHUNK', chunk }),
                onDone: (full) => {
                  void groupLiveTabs().catch(() => {}).finally(() => {
                    stopAllWorkIndicators().then(() => postAgentMessage(port, generation, { type: 'COMPLETE', response: full }));
                  });
                },
                onError: (e) => {
                  void groupLiveTabs().catch(() => {}).finally(() => {
                    stopAllWorkIndicators().then(() => postAgentMessage(port, generation, { type: 'ERROR', error: e.message }));
                  });
                },
              });
              break;
            }
            // Moteur Mistral : l'assistant répond, ou agit sur la page si la demande le demande
            const { apiKey } = await getSettings();
            if (stopPendingAgentMessage(port, generation)) break;
            if (!apiKey) {
              port.postMessage({ type: 'ERROR', error: 'Clé API Mistral requise (Paramètres).' });
              break;
            }
            const abort = new AbortController();
            agentAbort = abort;
            runBrowserTask({
              task: buildTaskWithContext(message.content, message.documents, message.context),
              history: message.history ?? [],
              apiKey,
              model: message.model || AGENT_MODEL,
              allowTools: true,
              mode: message.mode ?? null,
              tabGroup,
              sourceTabId,
              onGroupId: (groupId) => rememberGroupId(tabGroup.key, groupId),
              emit: (text) => postAgentMessage(port, generation, { type: 'CHUNK', chunk: text + '\n' }),
              shouldStop: () => agentStop,
              signal: abort.signal,
              requestPermission: requestUserPermission,
              // F11 : enregistrement des actions rejouables pendant un workflow
              onRecord: (step) => { if (recordingDraft && step) recordingDraft.steps.push(step); },
              // Plan numéroté : transmis au panneau pour la checklist
              onPlan: (items) => postAgentMessage(port, generation, { type: 'PLAN', items }),
              onPlanStep: (index) => postAgentMessage(port, generation, { type: 'PLAN_STEP', index }),
            })
              .then((final) => postAgentMessage(port, generation, { type: 'COMPLETE', response: final }))
              .catch((e) => postAgentMessage(port, generation, { type: 'ERROR', error: e.message }))
              .finally(() => { if (agentAbort === abort) agentAbort = null; });
            break;
          }

          case 'STOP':
            agentStop = true;
            agentAbort?.abort();
            stopLocal();
            void groupLiveTabs().catch(() => {});
            permissionBroker.disconnect(port);
            void stopAllWorkIndicators();
            break;

          case 'END':
            agentGeneration += 1;
            agentStop = true;
            agentAbort?.abort();
            stopLocal();
            permissionBroker.disconnect(port);
            void stopAllWorkIndicators();
            conversationHistory = [];
            resetLocal();
            break;
        }
      } catch (error) {
        port.postMessage({ type: 'ERROR', error: error.message });
      }
    });
    
    port.onDisconnect.addListener(() => {
      agentGeneration += 1;
      agentStop = true;
      agentAbort?.abort();
      stopLocal();
      resetLocal();
      void stopAllWorkIndicators();
      permissionBroker.disconnect(port);
      if (chatPort === port) chatPort = null;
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
