/**
 * Vibe Browser - Contrats de messages
 * Définition des types de messages échangés entre les différentes parties de l'extension
 */

// ============================================
// Types de messages
// ============================================

export const MessageTypes = {
  // Chat (F1)
  START_CHAT: 'START_CHAT',
  SEND_MESSAGE: 'SEND_MESSAGE',
  CHAT_CHUNK: 'CHAT_CHUNK',
  CHAT_COMPLETE: 'CHAT_COMPLETE',
  CHAT_ERROR: 'CHAT_ERROR',
  
  // Contexte de page (F2)
  GET_PAGE_CONTEXT: 'GET_PAGE_CONTEXT',
  USE_PAGE_CONTEXT: 'USE_PAGE_CONTEXT',
  
  // Actions sur la page (F3)
  VALIDATE_ACTIONS: 'VALIDATE_ACTIONS',
  EXECUTE_ACTIONS: 'EXECUTE_ACTIONS',
  CONFIRM_ACTIONS: 'CONFIRM_ACTIONS',
  
  // Sites sensibles et accès utilisateur (F4)
  IS_SENSITIVE_URL: 'IS_SENSITIVE_URL',
  GET_SENSITIVE_SITES: 'GET_SENSITIVE_SITES',
  SITE_ACCESS_LIST: 'SITE_ACCESS_LIST',
  SITE_ACCESS_SET: 'SITE_ACCESS_SET',
  SITE_ACCESS_REMOVE: 'SITE_ACCESS_REMOVE',
  SITE_ACCESS_CLEAR: 'SITE_ACCESS_CLEAR',
  PERMISSION_REQUEST: 'PERMISSION_REQUEST',
  PERMISSION_RESPONSE: 'PERMISSION_RESPONSE',
  
  // Popup (F5)
  // (Pas de types spécifiques, utilise les mêmes que les autres)
  
  // Options (F6)
  GET_SETTINGS: 'GET_SETTINGS',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  VALIDATE_API_KEY: 'VALIDATE_API_KEY',
  
  // Mémoire/Profil (F8)
  SAVE_PROFILE: 'SAVE_PROFILE',
  GET_PROFILE: 'GET_PROFILE',
  FILL_FORM: 'FILL_FORM',
  CLEAR_MEMORY: 'CLEAR_MEMORY',
  
  // Modèles & Publipostage (F9)
  SAVE_TEMPLATE: 'SAVE_TEMPLATE',
  GET_TEMPLATES: 'GET_TEMPLATES',
  DELETE_TEMPLATE: 'DELETE_TEMPLATE',
  APPLY_TEMPLATE: 'APPLY_TEMPLATE',
  CLEAR_ALL_TEMPLATES: 'CLEAR_ALL_TEMPLATES',

  // Workflows (F11, S7 révisée)
  WORKFLOW_LIST: 'WORKFLOW_LIST',
  WORKFLOW_APPROVE: 'WORKFLOW_APPROVE',
  WORKFLOW_DELETE: 'WORKFLOW_DELETE',
  WORKFLOW_RENAME: 'WORKFLOW_RENAME',
  WORKFLOW_RUN: 'WORKFLOW_RUN',
  WORKFLOW_STOP: 'WORKFLOW_STOP',
  WORKFLOW_RECORD_START: 'WORKFLOW_RECORD_START',
  WORKFLOW_RECORD_STOP: 'WORKFLOW_RECORD_STOP',
  WORKFLOW_RECORD_CANCEL: 'WORKFLOW_RECORD_CANCEL',
  WORKFLOW_RECORD_STATE: 'WORKFLOW_RECORD_STATE',

  // Planification (F12, S14)
  SCHEDULE_SAVE: 'SCHEDULE_SAVE',
  SCHEDULE_LIST: 'SCHEDULE_LIST',
  SCHEDULE_DELETE: 'SCHEDULE_DELETE',
  SCHEDULE_TOGGLE: 'SCHEDULE_TOGGLE',
  SCHEDULE_RUN_NOW: 'SCHEDULE_RUN_NOW',
  SCHEDULE_JOURNAL: 'SCHEDULE_JOURNAL',

  // Stratégies admin (F13)
  ADMIN_POLICIES_GET: 'ADMIN_POLICIES_GET'
};

// ============================================
// Types d'actions sur la page (F3)
// ============================================

export const ActionTypes = {
  NAVIGATE: 'navigate',
  CLICK: 'click',
  FILL: 'fill',
  SCROLL: 'scroll'
};

// ============================================
// Structure des messages
// ============================================

/**
 * Message pour démarrer une nouvelle conversation
 */
export function startChatMessage() {
  return { type: MessageTypes.START_CHAT };
}

/**
 * Message pour envoyer un message au chat
 */
export function sendMessageMessage(message, context = null, tabId = null) {
  return {
    type: MessageTypes.SEND_MESSAGE,
    message,
    context,
    tabId
  };
}

/**
 * Message pour récupérer le contexte de la page
 */
export function getPageContextMessage(tabId) {
  return {
    type: MessageTypes.GET_PAGE_CONTEXT,
    tabId
  };
}

/**
 * Message pour valider des actions
 */
export function validateActionsMessage(actions) {
  return {
    type: MessageTypes.VALIDATE_ACTIONS,
    actions
  };
}

/**
 * Message pour exécuter des actions
 */
export function executeActionsMessage(tabId, actions) {
  return {
    type: MessageTypes.EXECUTE_ACTIONS,
    tabId,
    actions
  };
}

/**
 * Message pour vérifier si une URL est sensible
 */
export function isSensitiveUrlMessage(url) {
  return {
    type: MessageTypes.IS_SENSITIVE_URL,
    url
  };
}

/**
 * Message pour récupérer les paramètres
 */
export function getSettingsMessage() {
  return { type: MessageTypes.GET_SETTINGS };
}

/**
 * Message pour sauvegarder les paramètres
 */
export function saveSettingsMessage(settings) {
  return {
    type: MessageTypes.SAVE_SETTINGS,
    settings
  };
}

/**
 * Message pour valider une clé API
 */
export function validateApiKeyMessage(apiKey) {
  return {
    type: MessageTypes.VALIDATE_API_KEY,
    apiKey
  };
}

/**
 * Message pour sauvegarder un profil
 */
export function saveProfileMessage(profile) {
  return {
    type: MessageTypes.SAVE_PROFILE,
    profile
  };
}

/**
 * Message pour récupérer un profil
 */
export function getProfileMessage() {
  return { type: MessageTypes.GET_PROFILE };
}

/**
 * Message pour remplir un formulaire
 */
export function fillFormMessage(tabId, profile, options = {}) {
  return {
    type: MessageTypes.FILL_FORM,
    tabId,
    profile,
    options
  };
}

/**
 * Message pour effacer la mémoire
 */
export function clearMemoryMessage() {
  return { type: MessageTypes.CLEAR_MEMORY };
}

/**
 * Message pour sauvegarder un modèle
 */
export function saveTemplateMessage(template) {
  return {
    type: MessageTypes.SAVE_TEMPLATE,
    template
  };
}

/**
 * Message pour récupérer tous les modèles
 */
export function getTemplatesMessage() {
  return { type: MessageTypes.GET_TEMPLATES };
}

/**
 * Message pour supprimer un modèle
 */
export function deleteTemplateMessage(id) {
  return {
    type: MessageTypes.DELETE_TEMPLATE,
    id
  };
}

/**
 * Message pour appliquer un modèle
 */
export function applyTemplateMessage(template, variables = {}) {
  return {
    type: MessageTypes.APPLY_TEMPLATE,
    template,
    variables
  };
}

// ============================================
// Structure des actions
// ============================================

/**
 * Action de navigation
 */
export function navigateAction(url) {
  return {
    type: ActionTypes.NAVIGATE,
    url
  };
}

/**
 * Action de clic
 */
export function clickAction(selector) {
  return {
    type: ActionTypes.CLICK,
    selector
  };
}

/**
 * Action de remplissage
 */
export function fillAction(selector, value) {
  return {
    type: ActionTypes.FILL,
    selector,
    value
  };
}

/**
 * Action de scroll
 */
export function scrollAction(selector, direction = 'bottom') {
  return {
    type: ActionTypes.SCROLL,
    selector,
    value: direction
  };
}

// ============================================
// Structure du profil
// ============================================

export const ProfileFields = {
  NOM: 'nom',
  PRENOM: 'prénom',
  EMAIL: 'email',
  TELEPHONE: 'téléphone',
  ADRESSE: 'adresse'
};

// ============================================
// Structure des modèles
// ============================================

export function createTemplate(id, name, content, createdAt = new Date().toISOString()) {
  return {
    id,
    name,
    content,
    createdAt
  };
}

// ============================================
// Structure du contexte de page
// ============================================

export function createPageContext(title, url, text, selection) {
  return {
    title,
    url,
    text,
    selection
  };
}
