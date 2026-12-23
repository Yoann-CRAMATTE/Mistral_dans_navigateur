/**
 * Vibe Browser - Stratégies administrateur (F13)
 *
 * Lecture de chrome.storage.managed (politiques Chrome/Edge déployées par un
 * administrateur) et fusion avec les réglages utilisateur.
 * Priorité admin > utilisateur ; valeurs par défaut fail-closed (S5).
 *
 * Clés de politique reconnues (toutes optionnelles) :
 *   blockedSites    : string[] - patterns de domains bloqués en plus de la liste sensible
 *   allowedSites    : string[] - si non vide, SEUL ce périmètre est autorisé (allowlist)
 *   lockWorkflowAuto: boolean  - interdit l'exécution automatique des workflows (S7/S14)
 *   lockSettings    : boolean  - verrouille la page d'options en lecture seule
 */

export const DEFAULT_POLICIES = {
  blockedSites: [],
  allowedSites: [],
  lockWorkflowAuto: false,
  lockSettings: false,
};

function sanitizeStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim().toLowerCase());
}

/** Ne conserve que les clés reconnues, avec les bons types. Null/undefined = défaut. */
export function sanitizePolicies(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    blockedSites: sanitizeStringArray(source.blockedSites),
    allowedSites: sanitizeStringArray(source.allowedSites),
    lockWorkflowAuto: source.lockWorkflowAuto === true,
    lockSettings: source.lockSettings === true,
  };
}

/**
 * Fusionne politiques admin et réglages utilisateur (admin prioritaire).
 * @param {object} managed - politiques lues dans chrome.storage.managed
 * @param {object} userSettings - réglages utilisateur
 */
export function mergePolicies(managed = {}, userSettings = {}) {
  const policies = sanitizePolicies(managed);
  return {
    ...policies,
    additionalBlockedSites: [...new Set([
      ...(userSettings.additionalBlockedSites || []),
      ...policies.blockedSites,
    ])],
  };
}

/**
 * Une URL est-elle autorisée par les politiques admin ?
 * Fail-closed : URL invalide refusée ; allowlist non vide = périmètre restrictif.
 * @param {string} url
 * @param {object} policies - sortie de sanitizePolicies
 * @returns {boolean}
 */
export function isUrlAllowedByPolicies(url, policies) {
  if (!policies) return true;
  let hostname;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false; // fail-closed (S5)
  }
  if (policies.allowedSites && policies.allowedSites.length > 0) {
    return policies.allowedSites.some((p) => hostname.includes(p));
  }
  if ((policies.blockedSites || []).some((p) => hostname.includes(p))) return false;
  return true;
}

/**
 * Lecture des politiques dans le service worker.
 * Sans API chrome (tests Node) ou sans politique déployée : valeurs par défaut.
 * @returns {Promise<object>}
 */
export async function getAdminPolicies() {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.managed) {
      return { ...DEFAULT_POLICIES };
    }
    const managed = await chrome.storage.managed.get(null);
    return sanitizePolicies(managed || {});
  } catch {
    return { ...DEFAULT_POLICIES };
  }
}
