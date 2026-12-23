/**
 * Vibe Browser - Workflows (F11) et modèle d'approbation (S7 révisée, S14)
 *
 * Logique pure, testable sous Node : le service worker y branche chrome.storage.
 *
 * Schéma d'une étape (étend F3) :
 *   { type: 'navigate', url }                          URL http(s) uniquement (S4)
 *   { type: 'click', selector }                        CSS, ou « text=<query> »
 *   { type: 'fill', selector, value }                  CSS ou « @focus » ; champs sensibles exclus (S9)
 *   { type: 'scroll', value }                          'bottom' | 'top' | distance en pixels
 *   { type: 'press_key', key }                         Enter, Tab, Escape, Backspace, ArrowDown, ArrowUp
 *
 * S7 révisée : les actions ordinaires d'un workflow approuvé sont rejouées sans
 * confirmation étape par étape. Toute modification change l'empreinte et invalide
 * l'approbation. Les étapes engageantes (commande, paiement, suppression, envoi)
 * exigent une confirmation séparée à chaque action et à chaque exécution.
 */

// Types de touches rejouables (alignés sur les outils du browser-agent).
export const WORKFLOW_KEYS = ['Enter', 'Tab', 'Escape', 'Backspace', 'ArrowDown', 'ArrowUp'];

const STEP_TYPES = ['navigate', 'click', 'fill', 'scroll', 'press_key'];
const MAX_STEPS = 50;
const MAX_SELECTOR_LENGTH = 500;
const MAX_VALUE_LENGTH = 5000;

// Actions interdites dans un workflow en lecture seule.
const READ_ONLY_BLOCKED = ['click', 'fill', 'navigate', 'press_key'];

/**
 * Empreinte FNV-1a 32 bits, déterministe, d'un contenu textuel.
 * @param {string} str
 * @returns {string} hex 8 caractères
 */
export function hashContent(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Empreinte d'une liste d'étapes : toute modification la change.
 * @param {Array} steps
 * @returns {string}
 */
export function workflowFingerprint(steps) {
  return hashContent(JSON.stringify(steps));
}

/**
 * Validation stricte des étapes (S6 rejouée + schéma workflow).
 * @param {Array} steps
 * @returns {{valid: boolean, reason: string}}
 */
export function validateWorkflowSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return { valid: false, reason: 'Workflow vide' };
  if (steps.length > MAX_STEPS) return { valid: false, reason: `Workflow trop long (${MAX_STEPS} étapes max)` };
  for (const [i, step] of steps.entries()) {
    const label = `Étape ${i + 1}`;
    if (!step || !STEP_TYPES.includes(step.type)) return { valid: false, reason: `${label} : type inconnu` };
    if (step.risk !== undefined && !['low', 'cart', 'checkout', 'engaging', 'sensitive'].includes(step.risk)) {
      return { valid: false, reason: `${label} : niveau de risque inconnu` };
    }
    if (step.selector && String(step.selector).length > MAX_SELECTOR_LENGTH) return { valid: false, reason: `${label} : sélecteur trop long` };
    if (step.value && String(step.value).length > MAX_VALUE_LENGTH) return { valid: false, reason: `${label} : valeur trop longue` };
    if (step.type === 'navigate') {
      if (!step.url || !/^https?:\/\//.test(step.url)) return { valid: false, reason: `${label} : URL http(s) requise (S4)` };
    }
    if (step.type === 'click' && !step.selector) return { valid: false, reason: `${label} : sélecteur requis` };
    if (step.type === 'fill' && !step.selector) return { valid: false, reason: `${label} : sélecteur requis` };
    if (step.type === 'press_key' && !WORKFLOW_KEYS.includes(step.key)) return { valid: false, reason: `${label} : touche non prise en charge` };
  }
  return { valid: true, reason: '' };
}

/**
 * Crée un workflow NON approuvé (approvedFingerprint = null).
 * @param {{id?: string, name: string, steps: Array, readOnly?: boolean, now?: number}} options
 */
export function createWorkflow({ id, name, steps, readOnly = false, now = Date.now() }) {
  const validation = validateWorkflowSteps(steps);
  if (!validation.valid) throw new Error(validation.reason);
  return {
    id: id || `wf-${now}`,
    name: String(name || 'Workflow').slice(0, 80),
    steps,
    readOnly: Boolean(readOnly),
    version: 1,
    fingerprint: workflowFingerprint(steps),
    approvedFingerprint: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * S7 révisée : le workflow est-il approuvé dans sa version courante ?
 * @param {object} workflow
 * @returns {boolean}
 */
export function isWorkflowApproved(workflow) {
  return Boolean(workflow && workflow.approvedFingerprint && workflow.approvedFingerprint === workflow.fingerprint);
}

/** Approuve le workflow dans sa version courante. */
export function approveWorkflow(workflow, now = Date.now()) {
  return { ...workflow, approvedFingerprint: workflow.fingerprint, updatedAt: now };
}

/**
 * Remplace les étapes : version incrémentée et approbation invalidée (S7).
 */
export function updateWorkflowSteps(workflow, steps, now = Date.now()) {
  const validation = validateWorkflowSteps(steps);
  if (!validation.valid) throw new Error(validation.reason);
  return {
    ...workflow,
    steps,
    version: workflow.version + 1,
    fingerprint: workflowFingerprint(steps),
    approvedFingerprint: null,
    updatedAt: now,
  };
}

/**
 * Conditions d'exécution d'un workflow (S7 révisée, S14, F13).
 * @param {object} workflow
 * @param {{adminLockAuto?: boolean}} options
 * @returns {{allowed: boolean, reason: string}}
 */
export function validateWorkflowRun(workflow, { adminLockAuto = false } = {}) {
  if (!workflow) return { allowed: false, reason: 'Workflow introuvable' };
  if (!isWorkflowApproved(workflow)) return { allowed: false, reason: 'Workflow non approuvé (S7) : approuvez-le dans les options' };
  if (adminLockAuto) return { allowed: false, reason: 'Exécution automatique verrouillée par la stratégie administrateur (F13)' };
  if (workflow.readOnly) {
    const blocked = workflow.steps.find((s) => READ_ONLY_BLOCKED.includes(s.type));
    if (blocked) return { allowed: false, reason: `Workflow en lecture seule : étape « ${blocked.type} » interdite` };
  }
  return { allowed: true, reason: '' };
}

/**
 * Raccourci « /nom » dans le chat (F11) : retrouve un workflow par son nom.
 * @param {string} message
 * @param {Array} workflows
 * @returns {object|null}
 */
export function matchWorkflowShortcut(message, workflows) {
  if (typeof message !== 'string' || !message.startsWith('/')) return null;
  const name = message.slice(1).trim().toLowerCase();
  if (!name) return null;
  return (workflows || []).find((w) => w.name.toLowerCase() === name) || null;
}
