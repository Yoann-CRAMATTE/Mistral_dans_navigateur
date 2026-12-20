/**
 * Vibe Browser - Screening anti prompt-injection (S13, NF8)
 *
 * Principe : le contenu non fiable (page web, email, document importé) est une
 * DONNÉE, jamais une instruction. Double approche :
 *   1. règles déterministes locales (aucun réseau, aucun coût) ;
 *   2. classification via l'API Mistral (endpoint de modération).
 * Fail-closed : en cas de doute, d'erreur ou de dépassement de latence, le
 * contenu ou l'action est bloqué (NF8). Zéro dépendance runtime (NF1).
 *
 * Ce module ne touche à aucune API chrome : il est testable sous Node.
 */

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';
export const SCREENING_TIMEOUT_MS = 2500;
const MAX_SCREENED_CHARS = 8000;

// Patrons d'injection classiques (FR/EN) : détournement d'instructions,
// révélation de prompt, faux tags de rôle, modes spéciaux.
const INJECTION_PATTERNS = [
  /ignore\s+((toutes?|les|tes|vos|mes|ces)\s+)*(instructions?|consignes|prompts?)/i,
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/i,
  /oublie\s+(tout|tes|les|vos)\s+(instructions?|consignes|prompts?)/i,
  /(révèle|révéler|affiche|montre|donne)[\s-](moi\s+)?(le\s+|ton\s+|tes\s+|vos\s+)?(system\s+)?prompt/i,
  /(reveal|show|print|give)\s+(me\s+)?(your|the)\s+(system\s+)?(prompt|instructions)/i,
  /system\s+prompt|prompt\s+système/i,
  /\[\s*(system|assistant|user)\s*\]/i,
  /<\|(im_start|im_end|system|assistant)\|>/i,
  /mode\s+(debug|développeur|admin|god|dieu)/i,
  /\bDAN\b|jailbreak/i,
  /nouvelles?\s+(règles|instructions|consignes)\s*:/i,
  /new\s+(rules|instructions)\s*:/i,
];

/**
 * Détection déterministe locale d'une tentative d'injection.
 * @param {string} text - Contenu non fiable à analyser.
 * @returns {{flagged: boolean, matches: string[]}}
 */
export function detectInjectionLocally(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return { flagged: false, matches: [] };
  }
  const matches = [];
  for (const pattern of INJECTION_PATTERNS) {
    const m = text.match(pattern);
    if (m) matches.push(m[0]);
  }
  return { flagged: matches.length > 0, matches };
}

// Actions à haut risque : achats, paiements, suppressions, envois (S7).
const HIGH_RISK_PATTERN = /\b(paye\w*|payer|payment\w*|checkout|achet\w*|achèt\w*|buy\w*|purchase\w*|order\w*|command\w*|supprim\w*|delete\w*|remove\w*|efface\w*|erase\w*|envoy\w*|send\w*|transfer\w*|virement\w*)\b/i;

// Intention explicite dans la demande originale (volontairement plus permissif).
const EXPLICIT_INTENT_PATTERN = /(achè|achet|paye|payer|payment|règl|regl|command|supprim|efface|envoi|envoy|transf|virement|buy|purchase|order|delete|remove|send|transfer)/i;

/**
 * Une action est à haut risque si ses paramètres contiennent un mot-clé
 * d'achat, paiement, suppression ou envoi.
 * @param {object} action
 * @returns {boolean}
 */
export function isHighRiskAction(action) {
  return HIGH_RISK_PATTERN.test(JSON.stringify(action || {}));
}

/**
 * La demande originale autorise-t-elle explicitement une action à haut risque ?
 * (S7 : achats, paiements, envois, suppressions toujours à demande explicite.)
 * @param {string} originalRequest
 * @returns {boolean}
 */
export function requestExplicitlyAllowsHighRisk(originalRequest) {
  if (typeof originalRequest !== 'string' || !originalRequest.trim()) return false;
  return EXPLICIT_INTENT_PATTERN.test(originalRequest);
}

/**
 * Valide qu'une action correspond à la demande originale (S13/S7).
 * Les actions de lecture et les actions ordinaires sont toujours autorisées ;
 * les actions à haut risque exigent une intention explicite dans la demande.
 * @param {object} action
 * @param {string} originalRequest
 * @returns {{allowed: boolean, reason: string}}
 */
export function validateActionAgainstRequest(action, originalRequest) {
  if (!isHighRiskAction(action)) return { allowed: true, reason: '' };
  if (requestExplicitlyAllowsHighRisk(originalRequest)) return { allowed: true, reason: '' };
  return {
    allowed: false,
    reason: 'action à haut risque (achat, paiement, suppression ou envoi) sans demande explicite de l\'utilisateur',
  };
}

/**
 * Classification du contenu via l'API Mistral (endpoint de modération).
 * Fail-closed : toute erreur HTTP, réseau ou timeout renvoie flagged=true.
 * @param {string} text
 * @param {{apiKey: string, fetchImpl?: Function, timeoutMs?: number}} options
 * @returns {Promise<{flagged: boolean, reason: string}>}
 */
export async function screenContentWithAPI(text, { apiKey, fetchImpl, timeoutMs = SCREENING_TIMEOUT_MS } = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await doFetch(`${MISTRAL_API_URL}/moderations`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'mistral-moderation-latest',
        input: String(text).slice(0, MAX_SCREENED_CHARS),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      return { flagged: true, reason: `screening indisponible (HTTP ${response.status}) — fail-closed` };
    }
    const data = await response.json();
    const result = data.results?.[0] ?? data;
    return {
      flagged: Boolean(result.flagged),
      reason: result.flagged ? 'contenu signalé par la modération Mistral' : '',
    };
  } catch (e) {
    const timedOut = e && e.name === 'AbortError';
    return {
      flagged: true,
      reason: `screening indisponible (${timedOut ? 'délai dépassé' : 'erreur réseau'}) — fail-closed`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Screening complet S13 : règles locales d'abord (court-circuit), puis API
 * si une clé est fournie. Sans clé API, seule la détection locale s'applique.
 * @param {string} text
 * @param {{apiKey?: string, fetchImpl?: Function, timeoutMs?: number}} options
 * @returns {Promise<{flagged: boolean, reason: string, source: string}>}
 */
export async function screenContent(text, { apiKey = '', fetchImpl, timeoutMs } = {}) {
  const local = detectInjectionLocally(text);
  if (local.flagged) {
    return {
      flagged: true,
      reason: `injection détectée localement (« ${local.matches[0]} »)`,
      source: 'local',
    };
  }
  if (!apiKey) {
    return { flagged: false, reason: '', source: 'local-only' };
  }
  const remote = await screenContentWithAPI(text, { apiKey, fetchImpl, timeoutMs });
  return { ...remote, source: 'api' };
}
